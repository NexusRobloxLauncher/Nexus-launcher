import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { app } from 'electron';
import { APP_CONFIG } from '../../shared/appConfig';

const NEXUS_DISCORD_CLIENT_ID = APP_CONFIG.DISCORD_APP_ID;

const PAGE_LABELS: Record<string, { details: string; state: string }> = {
  play: { details: 'Browsing Games', state: 'In Nexus Hub' },
  friends: { details: 'Checking Friends', state: 'Friends & Social' },
  'roblox-settings': { details: 'Configuring Roblox', state: 'FPS & Graphics Settings' },
  fastflag: { details: 'Editing FastFlags', state: 'FastFlag Editor' },
  accounts: { details: 'Managing Accounts', state: 'Account Vault' },
  settings: { details: 'Adjusting Settings', state: 'Launcher Preferences' }
};

export interface RpcConfig {
  rpcEnabled: boolean;
  notificationsEnabled: boolean;
}

export interface RpcActivityPayload {
  details: string;
  state: string;
  startTimestamp?: number;
  largeImage?: string;
  largeText?: string;
  placeId?: string;
}

export interface RpcStatusInfo {
  connected: boolean;
  message: string;
  currentGame: string | null;
  currentServer: string | null;
}

export class DiscordRpcService {
  private socket: net.Socket | null = null;
  private readBuffer = Buffer.alloc(0);
  private connected = false;
  private connecting = false;
  private reconnectTimer: ReturnType<typeof setInterval> | null = null;
  private statusMessage = 'Discord bağlantısı bekleniyor...';

  private isInGame = false;
  private currentPageId = 'play';
  private launcherStartTimestamp = Date.now();
  private currentGameName: string | null = null;
  private currentServerLabel: string | null = null;

  private config: RpcConfig = {
    rpcEnabled: true,
    notificationsEnabled: true
  };

  private currentActivity: RpcActivityPayload = {
    details: PAGE_LABELS.play.details,
    state: PAGE_LABELS.play.state,
    startTimestamp: this.launcherStartTimestamp
  };

  private hasValidClientId(): boolean {
    return /^\d{17,20}$/.test(NEXUS_DISCORD_CLIENT_ID.trim());
  }

  private getConfigPath(): string {
    return path.join(app.getPath('userData'), 'rpc-config.json');
  }

  public init(): void {
    this.loadConfig();
    this.startReconnectLoop();
    if (!this.hasValidClientId()) {
      this.statusMessage = 'Geliştirici Discord App ID tanımlanmamış';
      return;
    }
    if (this.config.rpcEnabled) {
      this.connect();
    }
  }

  private loadConfig(): void {
    const filePath = this.getConfigPath();
    if (!fs.existsSync(filePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      this.config = {
        rpcEnabled: parsed.rpcEnabled !== false,
        notificationsEnabled: parsed.notificationsEnabled !== false
      };
    } catch {}
  }

  private saveConfig(): void {
    try {
      fs.writeFileSync(this.getConfigPath(), JSON.stringify(this.config, null, 2), 'utf-8');
    } catch {}
  }

  public getConfig(): RpcConfig {
    return { ...this.config };
  }

  public getStatus(): RpcStatusInfo {
    return {
      connected: this.connected,
      message: this.statusMessage,
      currentGame: this.currentGameName,
      currentServer: this.currentServerLabel
    };
  }

  public updateConfig(partial: Partial<RpcConfig>): RpcConfig {
    if (typeof partial.rpcEnabled === 'boolean') {
      this.config.rpcEnabled = partial.rpcEnabled;
    }
    if (typeof partial.notificationsEnabled === 'boolean') {
      this.config.notificationsEnabled = partial.notificationsEnabled;
    }

    this.saveConfig();

    if (!this.config.rpcEnabled) {
      this.clearActivity();
      this.disconnect();
      this.statusMessage = 'Discord RPC kapalı';
    } else if (!this.hasValidClientId()) {
      this.statusMessage = 'Geliştirici Discord App ID tanımlanmamış';
    } else if (!this.connected) {
      this.connect();
    } else {
      this.pushActivity();
    }

    return this.getConfig();
  }

  private startReconnectLoop(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setInterval(() => {
      if (this.config.rpcEnabled && this.hasValidClientId() && !this.connected && !this.connecting) {
        this.connect();
      }
    }, 10000);
  }

  private connect(pipeIndex = 0): void {
    if (!this.config.rpcEnabled || !this.hasValidClientId()) return;

    if (pipeIndex > 9) {
      this.connecting = false;
      this.connected = false;
      this.statusMessage = 'Discord masaüstü uygulaması açık değil';
      return;
    }

    this.connecting = true;
    const pipePath = `\\\\?\\pipe\\discord-ipc-${pipeIndex}`;
    const sock = net.createConnection(pipePath);

    sock.once('connect', () => {
      this.socket = sock;
      this.readBuffer = Buffer.alloc(0);
      this.statusMessage = 'Discord bağlantısı kuruluyor...';

      sock.on('data', (chunk: Buffer) => this.handleIncomingData(chunk));
      sock.on('close', () => {
        this.connected = false;
        this.connecting = false;
        if (this.socket === sock) this.socket = null;
        if (this.config.rpcEnabled) {
          this.statusMessage = 'Discord bağlantısı kesildi, yeniden deneniyor...';
        }
      });
      sock.on('error', () => {
        sock.destroy();
      });

      this.sendPacket(0, { v: 1, client_id: NEXUS_DISCORD_CLIENT_ID.trim() });
    });

    sock.once('error', () => {
      sock.destroy();
      this.connect(pipeIndex + 1);
    });
  }

  private handleIncomingData(chunk: Buffer): void {
    this.readBuffer = Buffer.concat([this.readBuffer, chunk]);

    while (this.readBuffer.length >= 8) {
      const op = this.readBuffer.readInt32LE(0);
      const len = this.readBuffer.readInt32LE(4);
      if (len < 0 || len > 1024 * 1024) {
        this.disconnect();
        return;
      }
      if (this.readBuffer.length < 8 + len) break;

      const bodyRaw = this.readBuffer.subarray(8, 8 + len).toString('utf-8');
      this.readBuffer = this.readBuffer.subarray(8 + len);

      let payload: any = null;
      try {
        payload = JSON.parse(bodyRaw);
      } catch {
        continue;
      }

      if (op === 1 && payload?.evt === 'READY') {
        this.connected = true;
        this.connecting = false;
        const userTag = payload?.data?.user?.username ? ` (@${payload.data.user.username})` : '';
        this.statusMessage = `Discord'a bağlı${userTag}`;
        this.pushActivity();
      } else if (op === 1 && payload?.evt === 'ERROR') {
        this.statusMessage = `Discord RPC hatası: ${payload?.data?.message || 'Bağlantı reddedildi'}`;
      } else if (op === 3) {
        this.sendPacket(4, payload);
      } else if (op === 2) {
        this.disconnect();
      }
    }
  }

  private sendPacket(op: number, data: unknown): void {
    if (!this.socket || this.socket.destroyed) return;
    try {
      const jsonBuf = Buffer.from(JSON.stringify(data), 'utf-8');
      const header = Buffer.alloc(8);
      header.writeInt32LE(op, 0);
      header.writeInt32LE(jsonBuf.length, 4);
      this.socket.write(Buffer.concat([header, jsonBuf]));
    } catch {}
  }

  public setLauncherPage(pageId: string): void {
    this.currentPageId = pageId || 'play';
    if (this.isInGame) return;

    const pageInfo = PAGE_LABELS[this.currentPageId] || {
      details: 'In Nexus Launcher',
      state: 'Browsing'
    };

    this.currentActivity = {
      details: pageInfo.details,
      state: pageInfo.state,
      startTimestamp: this.launcherStartTimestamp
    };
    this.pushActivity();
  }

  public setIdleActivity(): void {
    this.isInGame = false;
    this.currentGameName = null;
    this.currentServerLabel = null;
    this.setLauncherPage(this.currentPageId);
  }

  public setPlayingActivity(info: {
    gameName: string;
    serverLocation: string;
    placeId: string;
    thumbnailUrl?: string;
    startTimestamp?: number;
  }): void {
    this.isInGame = true;
    this.currentGameName = info.gameName;
    this.currentServerLabel = info.serverLocation;
    this.currentActivity = {
      details: `Playing ${info.gameName}`,
      state: info.serverLocation,
      startTimestamp: info.startTimestamp || Date.now(),
      largeImage: info.thumbnailUrl && info.thumbnailUrl.startsWith('http') ? info.thumbnailUrl : undefined,
      largeText: info.gameName,
      placeId: info.placeId
    };
    this.pushActivity();
  }

  private pushActivity(): void {
    if (!this.connected || !this.config.rpcEnabled) return;

    const configuredLogoUrl =
      'DISCORD_LOGO_URL' in APP_CONFIG &&
      typeof (APP_CONFIG as { DISCORD_LOGO_URL?: string }).DISCORD_LOGO_URL === 'string'
        ? (APP_CONFIG as { DISCORD_LOGO_URL?: string }).DISCORD_LOGO_URL!.trim()
        : '';

    const logoAsset = configuredLogoUrl.startsWith('http') ? configuredLogoUrl : 'nexus_logo';

    const activity: Record<string, any> = {
      details: this.currentActivity.details.slice(0, 128),
      state: this.currentActivity.state.slice(0, 128),
      timestamps: {
        start: Math.floor((this.currentActivity.startTimestamp || Date.now()) / 1000)
      },
      assets: this.isInGame
        ? {
            large_image: this.currentActivity.largeImage || logoAsset,
            large_text: (this.currentActivity.largeText || 'Roblox').slice(0, 128),
            small_image: logoAsset,
            small_text: 'Nexus Launcher'
          }
        : {
            large_image: logoAsset,
            large_text: 'Nexus Launcher'
          }
    };

    if (this.currentActivity.placeId) {
      activity.buttons = [
        {
          label: 'Oyunu Aç (Roblox)',
          url: `https://www.roblox.com/games/${this.currentActivity.placeId}`
        }
      ];
    }

    this.sendPacket(1, {
      cmd: 'SET_ACTIVITY',
      args: {
        pid: process.pid,
        activity
      },
      nonce: crypto.randomUUID()
    });
  }

  public clearActivity(): void {
    if (!this.connected) return;
    this.sendPacket(1, {
      cmd: 'SET_ACTIVITY',
      args: {
        pid: process.pid,
        activity: null
      },
      nonce: crypto.randomUUID()
    });
  }

  public disconnect(): void {
    this.connected = false;
    this.connecting = false;
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {}
      this.socket = null;
    }
  }

  public dispose(): void {
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearActivity();
    this.disconnect();
  }
}

export const discordRpcService = new DiscordRpcService();