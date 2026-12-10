import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { app, Notification } from 'electron';
import { discordRpcService } from './discordRpcService';
import { consoleService } from './consoleService';
import { modService } from './modService';

interface GeoInfo {
  country: string;
  countryCode: string;
  city: string;
  regionName: string;
}

const PRIVATE_IP_REGEX =
  /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/;

const COUNTRY_TR: Record<string, string> = {
  TR: 'Türkiye',
  DE: 'Almanya',
  NL: 'Hollanda',
  GB: 'İngiltere',
  FR: 'Fransa',
  PL: 'Polonya',
  US: 'ABD',
  CA: 'Kanada',
  BR: 'Brezilya',
  SG: 'Singapur',
  JP: 'Japonya',
  AU: 'Avustralya',
  IN: 'Hindistan',
  IT: 'İtalya',
  ES: 'İspanya',
  SE: 'İsveç',
  FI: 'Finlandiya',
  RO: 'Romanya',
  BG: 'Bulgaristan',
  AT: 'Avusturya',
  CH: 'İsviçre',
  BE: 'Belçika',
  IE: 'İrlanda',
  KR: 'Güney Kore',
  HK: 'Hong Kong'
};

class GameActivityWatcher {
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private activeLogFile = '';
  private fileOffset = 0;
  private leftoverLine = '';

  private currentPlaceId = '';
  private currentJobId = '';
  private currentGameName = '';
  private lastNotifiedKey = '';
  private lastNotifiedAt = 0;

  private geoCache = new Map<string, GeoInfo>();
  private gameNameCache = new Map<string, string>();
  private activeNotifications = new Set<Notification>();

  private get robloxLogsDir(): string {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local');
    return path.join(localAppData, 'Roblox', 'logs');
  }

  private getIconPath(): string | undefined {
    const candidates = [
      path.join(__dirname, '..', '..', 'renderer', 'icon.png'),
      path.join(app.getAppPath(), 'dist', 'renderer', 'icon.png'),
      path.join(app.getAppPath(), 'src', 'renderer', 'icon.png')
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return undefined;
  }

  public start(): void {
    if (this.pollTimer) return;

    // Açılışta mevcut en yeni logun sonuna konumlan ki eski oturum için bildirim atmasın
    const latest = this.findLatestPlayerLog();
    if (latest) {
      try {
        this.activeLogFile = latest;
        this.fileOffset = fs.statSync(latest).size;
      } catch {}
    }

    this.pollTimer = setInterval(() => this.tick(), 1200);
  }

  public stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.activeNotifications.clear();
  }

  public sendTestNotification(): { success: boolean; message: string } {
    const isEn = modService.getLanguage() === 'en';
    const ok = this.showToast(
      isEn ? 'Nexus Launcher • Server Notification' : 'Nexus Launcher • Sunucu Bildirimi',
      isEn
        ? 'Connected to Frankfurt, Germany (Test Notification)'
        : 'Frankfurt, Almanya sunucusuna bağlanıldı (Test Bildirimi)'
    );

    if (!ok) {
      return {
        success: false,
        message: isEn
          ? 'Windows notifications are blocked or unsupported.'
          : 'Windows bildirimleri kapalı veya desteklenmiyor.'
      };
    }

    return {
      success: true,
      message: isEn ? 'Test notification sent.' : 'Test bildirimi gönderildi.'
    };
  }

  private showToast(title: string, body: string): boolean {
    try {
      if (!Notification.isSupported()) {
        consoleService.log('warn', 'NOTIF', 'Sistem bildirimleri desteklenmiyor.');
        return false;
      }

      const icon = this.getIconPath();
      const notif = new Notification({
        title,
        body,
        ...(icon ? { icon } : {}),
        silent: false,
        timeoutType: 'default'
      });

      this.activeNotifications.add(notif);
      notif.on('close', () => this.activeNotifications.delete(notif));
      notif.on('failed', (_e, err) => {
        this.activeNotifications.delete(notif);
        consoleService.log('warn', 'NOTIF', `Bildirim gösterilemedi: ${err || 'Windows engeli'}`);
      });

      notif.show();
      return true;
    } catch (err: any) {
      consoleService.log('error', 'NOTIF', `Bildirim hatası: ${err?.message || 'Bilinmeyen hata'}`);
      return false;
    }
  }

  private findLatestPlayerLog(): string | null {
    try {
      if (!fs.existsSync(this.robloxLogsDir)) return null;
      const files = fs
        .readdirSync(this.robloxLogsDir)
        .filter((f) => f.toLowerCase().endsWith('.log') && f.includes('Player'))
        .map((name) => {
          const full = path.join(this.robloxLogsDir, name);
          try {
            return { full, mtime: fs.statSync(full).mtimeMs };
          } catch {
            return null;
          }
        })
        .filter((x): x is { full: string; mtime: number } => x !== null)
        .sort((a, b) => b.mtime - a.mtime);

      return files[0]?.full || null;
    } catch {
      return null;
    }
  }

  private tick(): void {
    const latest = this.findLatestPlayerLog();
    if (!latest) return;

    try {
      const stat = fs.statSync(latest);

      // Yeni Roblox oturumu açıldıysa dosyanın EN BAŞINDAN (0) oku — ilk satırlar kaçmaz
      if (latest !== this.activeLogFile) {
        this.activeLogFile = latest;
        this.fileOffset = 0;
        this.leftoverLine = '';
        this.currentPlaceId = '';
        this.currentJobId = '';
        this.currentGameName = '';
        this.lastNotifiedKey = '';
      }

      if (stat.size < this.fileOffset) {
        this.fileOffset = 0;
        this.leftoverLine = '';
      }

      if (stat.size === this.fileOffset) return;

      const bytesToRead = Math.min(stat.size - this.fileOffset, 131072);
      const buf = Buffer.alloc(bytesToRead);
      const fd = fs.openSync(latest, 'r');
      fs.readSync(fd, buf, 0, bytesToRead, this.fileOffset);
      fs.closeSync(fd);
      this.fileOffset += bytesToRead;

      const chunk = this.leftoverLine + buf.toString('utf-8');
      const lines = chunk.split(/\r?\n/);
      this.leftoverLine = lines.pop() ?? '';

      for (const rawLine of lines) {
        if (rawLine) this.processLogLine(rawLine);
      }
    } catch {}
  }

  private isPublicIpv4(ip: string): boolean {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return false;
    const parts = ip.split('.').map(Number);
    if (parts.some((n) => n < 0 || n > 255)) return false;
    return !PRIVATE_IP_REGEX.test(ip);
  }

  private extractServerIp(line: string): string | null {
    const patterns = [
      /UDMUX\s+Address\s*=\s*(\d{1,3}(?:\.\d{1,3}){3})/i,
      /RCC\s+Server\s+Address\s*=\s*(\d{1,3}(?:\.\d{1,3}){3})/i,
      /Connection\s+accepted\s+from\s+(\d{1,3}(?:\.\d{1,3}){3})/i,
      /!\s*Joining\s+game\s+'[^']+'\s+place\s+\d+\s+at\s+(\d{1,3}(?:\.\d{1,3}){3})/i,
      /"MachineAddress"\s*:\s*"(\d{1,3}(?:\.\d{1,3}){3})"/i
    ];

    for (const rx of patterns) {
      const m = line.match(rx);
      if (m && m[1] && this.isPublicIpv4(m[1])) {
        return m[1];
      }
    }
    return null;
  }

  private processLogLine(line: string): void {
    // 1. Oyun & PlaceId / JobId yakala
    const joinMatch = line.match(
      /!\s*Joining\s+game\s+'([0-9a-f-]+)'\s+place\s+(\d+)\s+at\s+([0-9.]+)/i
    );
    if (joinMatch) {
      this.currentJobId = joinMatch[1];
      this.currentPlaceId = joinMatch[2];
      this.currentGameName = '';
      const inlineIp = joinMatch[3];
      if (this.isPublicIpv4(inlineIp)) {
        void this.handleServerConnected(inlineIp, this.currentPlaceId, this.currentJobId);
        return;
      }
    }

    const placeFallback = line.match(/\bplace(?:Id)?[=:\s]+(\d{5,})/i);
    if (placeFallback && placeFallback[1]) {
      this.currentPlaceId = placeFallback[1];
    }

    // 2. Çıkış / Kopma yakala (yeni sunucuya geçince bildirim tekrar tetiklenebilsin)
    if (
      /Time to disconnect replication data|Sending disconnect with reason|LeaveGame|ShutdownClient/i.test(
        line
      )
    ) {
      this.lastNotifiedKey = '';
      this.syncRpcClear();
      return;
    }

    // 3. Sunucu IP satırını yakala
    const ip = this.extractServerIp(line);
    if (ip) {
      void this.handleServerConnected(ip, this.currentPlaceId, this.currentJobId);
    }
  }

  private async handleServerConnected(
    ip: string,
    placeId: string,
    jobId: string
  ): Promise<void> {
    const key = `${placeId || '0'}|${jobId || ''}|${ip}`;
    const now = Date.now();
    if (key === this.lastNotifiedKey && now - this.lastNotifiedAt < 15000) {
      return;
    }
    this.lastNotifiedKey = key;
    this.lastNotifiedAt = now;

    const [geo, gameName] = await Promise.all([
      this.lookupGeo(ip),
      placeId ? this.fetchGameName(placeId) : Promise.resolve('')
    ]);

    if (gameName) this.currentGameName = gameName;

    const isEn = modService.getLanguage() === 'en';
    const countryLabel = geo
      ? isEn
        ? geo.country
        : COUNTRY_TR[geo.countryCode] || geo.country
      : '';

    const locationText = geo
      ? [geo.city, countryLabel].filter(Boolean).join(', ')
      : ip;

    consoleService.log(
      'ok',
      'SERVER',
      `${this.currentGameName ? `${this.currentGameName} • ` : ''}${locationText} (${ip})`
    );

    this.syncRpcGame(this.currentGameName || 'Roblox', placeId, locationText);

    const cfg = discordRpcService.getConfig?.();
    if (cfg && cfg.notificationsEnabled === false) return;

    const title = this.currentGameName
      ? `${this.currentGameName}`
      : isEn
        ? 'Connected to Server'
        : 'Sunucuya Bağlanıldı';

    const body = geo
      ? isEn
        ? `Server Location: ${locationText}`
        : `Sunucu Konumu: ${locationText}`
      : isEn
        ? `Connected to server (${ip})`
        : `Sunucuya bağlanıldı (${ip})`;

    this.showToast(title, body);
  }

  private syncRpcGame(gameName: string, placeId: string, locationText: string): void {
    const rpcAny = discordRpcService as any;
    try {
      if (typeof rpcAny.setGameActivity === 'function') {
        rpcAny.setGameActivity({ gameName, placeId, serverLocation: locationText });
      } else if (typeof rpcAny.setPlayingGame === 'function') {
        rpcAny.setPlayingGame(gameName, placeId, locationText);
      } else if (typeof rpcAny.setInGame === 'function') {
        rpcAny.setInGame(gameName, placeId, locationText);
      }
    } catch {}
  }

  private syncRpcClear(): void {
    const rpcAny = discordRpcService as any;
    try {
      if (typeof rpcAny.clearGameActivity === 'function') {
        rpcAny.clearGameActivity();
      } else if (typeof rpcAny.clearPlayingGame === 'function') {
        rpcAny.clearPlayingGame();
      }
    } catch {}
  }

  private httpGetJson(urlStr: string, timeoutMs = 2400): Promise<any> {
    return new Promise((resolve) => {
      try {
        const parsed = new URL(urlStr);
        const mod = parsed.protocol === 'https:' ? https : http;
        const req = mod.get(
          {
            hostname: parsed.hostname,
            path: parsed.pathname + parsed.search,
            timeout: timeoutMs,
            headers: {
              Accept: 'application/json',
              'User-Agent': 'NexusLauncher/1.0'
            }
          },
          (res) => {
            if ((res.statusCode || 0) < 200 || (res.statusCode || 0) >= 300) {
              res.resume();
              resolve(null);
              return;
            }
            let raw = '';
            res.on('data', (c) => (raw += c));
            res.on('end', () => {
              try {
                resolve(JSON.parse(raw));
              } catch {
                resolve(null);
              }
            });
          }
        );
        req.on('timeout', () => {
          req.destroy();
          resolve(null);
        });
        req.on('error', () => resolve(null));
      } catch {
        resolve(null);
      }
    });
  }

  private async lookupGeo(ip: string): Promise<GeoInfo | null> {
    const cached = this.geoCache.get(ip);
    if (cached) return cached;

    // 1. Birincil: ip-api.com
    const primary = await this.httpGetJson(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,regionName,city`,
      2200
    );
    if (primary && primary.status === 'success' && primary.countryCode) {
      const info: GeoInfo = {
        country: String(primary.country || primary.countryCode),
        countryCode: String(primary.countryCode).toUpperCase(),
        city: String(primary.city || ''),
        regionName: String(primary.regionName || '')
      };
      this.geoCache.set(ip, info);
      return info;
    }

    // 2. Yedek: ipwho.is (rate limit / zaman aşımı olursa devreye girer)
    const fallback = await this.httpGetJson(
      `https://ipwho.is/${encodeURIComponent(ip)}`,
      2500
    );
    if (fallback && fallback.success && fallback.country_code) {
      const info: GeoInfo = {
        country: String(fallback.country || fallback.country_code),
        countryCode: String(fallback.country_code).toUpperCase(),
        city: String(fallback.city || ''),
        regionName: String(fallback.region || '')
      };
      this.geoCache.set(ip, info);
      return info;
    }

    return null;
  }

  private async fetchGameName(placeId: string): Promise<string> {
    if (!placeId) return '';
    const cached = this.gameNameCache.get(placeId);
    if (cached) return cached;

    const uRes = await this.httpGetJson(
      `https://apis.roblox.com/universes/v1/places/${encodeURIComponent(placeId)}/universe`,
      2000
    );
    const universeId = Number(uRes?.universeId || 0);
    if (!universeId) return '';

    const gRes = await this.httpGetJson(
      `https://games.roblox.com/v1/games?universeIds=${universeId}`,
      2000
    );
    const name = String(gRes?.data?.[0]?.name || '').trim();
    if (name) this.gameNameCache.set(placeId, name);
    return name;
  }
}

export const gameActivityWatcher = new GameActivityWatcher();