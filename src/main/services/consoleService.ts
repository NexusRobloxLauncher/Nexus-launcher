import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import { IPC_CHANNELS } from '../../shared/contracts';

export type LogLevel = 'info' | 'ok' | 'warn' | 'error' | 'roblox' | 'crash';

export interface ConsoleEntry {
  id: number;
  time: string;
  level: LogLevel;
  source: string;
  message: string;
}

export interface CrashDiagnosis {
  found: boolean;
  code: string;
  titleTr: string;
  titleEn: string;
  detailTr: string;
  detailEn: string;
  logFile: string;
  sampleLine: string;
}

const MAX_LOG_ENTRIES = 400;

class ConsoleService {
  private entries: ConsoleEntry[] = [];
  private nextId = 1;
  private getWindow: (() => BrowserWindow | null) | null = null;
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  private tailedFile = '';
  private tailedOffset = 0;

  private get robloxLogsDir(): string {
    const localAppData = process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local');
    return path.join(localAppData, 'Roblox', 'logs');
  }

  private sanitize(text: string): string {
    return String(text ?? '')
      .replace(/_\|WARNING:-DO-NOT-SHARE-THIS[^\s"']+/gi, '[HIDDEN_COOKIE]')
      .replace(/gameinfo:[^\s+]+/gi, 'gameinfo:[HIDDEN_TICKET]');
  }

  private formatTime(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  public init(getWindow: () => BrowserWindow | null): void {
    this.getWindow = getWindow;
    this.log('info', 'NEXUS', 'Nexus Launcher başlatıldı.');
    this.startRobloxLogWatcher();
  }

  public stop(): void {
    if (this.watchTimer) {
      clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
  }

  public log(level: LogLevel, source: string, message: string): void {
    const entry: ConsoleEntry = {
      id: this.nextId++,
      time: this.formatTime(),
      level,
      source: source.toUpperCase(),
      message: this.sanitize(message)
    };

    this.entries.push(entry);
    if (this.entries.length > MAX_LOG_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_LOG_ENTRIES);
    }

    const win = this.getWindow?.();
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send(IPC_CHANNELS.CONSOLE_LOG_EVENT, entry);
      } catch {}
    }
  }

  public getLogs(): ConsoleEntry[] {
    return [...this.entries];
  }

  public clearLogs(): void {
    this.entries = [];
    this.log('info', 'CONSOLE', 'Konsol temizlendi.');
  }

  public async openRobloxLogsFolder(): Promise<{ success: boolean }> {
    try {
      if (fs.existsSync(this.robloxLogsDir)) {
        await shell.openPath(this.robloxLogsDir);
        return { success: true };
      }
    } catch {}
    return { success: false };
  }

  private findLatestRobloxLog(): string | null {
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

  private startRobloxLogWatcher(): void {
    if (this.watchTimer) return;

    const latest = this.findLatestRobloxLog();
    if (latest) {
      try {
        this.tailedFile = latest;
        this.tailedOffset = fs.statSync(latest).size;
      } catch {}
    }

    this.watchTimer = setInterval(() => this.pollRobloxLog(), 1800);
  }

  private pollRobloxLog(): void {
    const latest = this.findLatestRobloxLog();
    if (!latest) return;

    try {
      const stat = fs.statSync(latest);
      if (latest !== this.tailedFile) {
        this.tailedFile = latest;
        this.tailedOffset = Math.max(0, stat.size - 8192);
        this.log('roblox', 'ROBLOX', `Yeni oturum günlüğü: ${path.basename(latest)}`);
      }

      if (stat.size <= this.tailedOffset) return;

      const bytesToRead = Math.min(stat.size - this.tailedOffset, 32768);
      const buf = Buffer.alloc(bytesToRead);
      const fd = fs.openSync(latest, 'r');
      fs.readSync(fd, buf, 0, bytesToRead, this.tailedOffset);
      fs.closeSync(fd);
      this.tailedOffset += bytesToRead;

      const lines = buf.toString('utf-8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        const lower = line.toLowerCase();
        if (
          lower.includes('crash') ||
          lower.includes('fatal') ||
          lower.includes('access violation') ||
          lower.includes('deviceremoved') ||
          lower.includes('out of memory') ||
          lower.includes('d3d11') && lower.includes('error')
        ) {
          this.log('crash', 'ROBLOX', line.slice(0, 260));
        } else if (
          lower.includes('error') ||
          lower.includes('disconnect') ||
          lower.includes('kicked') ||
          lower.includes('failed to connect') ||
          lower.includes('errorcode')
        ) {
          this.log('error', 'ROBLOX', line.slice(0, 260));
        } else if (
          lower.includes('joining game') ||
          lower.includes('udmux') ||
          lower.includes('server') && lower.includes('connected') ||
          lower.includes('fastflag')
        ) {
          this.log('roblox', 'ROBLOX', line.slice(0, 260));
        }
      }
    } catch {}
  }

  public scanLatestCrash(): CrashDiagnosis {
    const empty: CrashDiagnosis = {
      found: false,
      code: '',
      titleTr: '',
      titleEn: '',
      detailTr: '',
      detailEn: '',
      logFile: '',
      sampleLine: ''
    };

    const latest = this.findLatestRobloxLog();
    if (!latest) return empty;

    try {
      const stat = fs.statSync(latest);
      const readLen = Math.min(stat.size, 120_000);
      const buf = Buffer.alloc(readLen);
      const fd = fs.openSync(latest, 'r');
      fs.readSync(fd, buf, 0, readLen, Math.max(0, stat.size - readLen));
      fs.closeSync(fd);

      const lines = buf.toString('utf-8').split(/\r?\n/).reverse();
      const logFile = path.basename(latest);

      const patterns: Array<{
        test: (l: string) => boolean;
        code: string;
        titleTr: string;
        titleEn: string;
        detailTr: string;
        detailEn: string;
      }> = [
        {
          test: (l) => /deviceremoved|dxgi_error|d3d11.*fail|vulkan.*fail|gpu crash/i.test(l),
          code: 'GPU / RENDER',
          titleTr: 'Ekran Kartı / Grafik Motoru Çökmesi',
          titleEn: 'GPU / Graphics Renderer Crash',
          detailTr: 'Seçili grafik motoru (Vulkan/OpenGL) veya sürücü çöktü. Roblox Ayarları → Grafik Motoru kısmını Direct3D 11 veya Otomatik yap.',
          detailEn: 'The active renderer (Vulkan/OpenGL) or GPU driver crashed. Switch Rendering Mode to Direct3D 11 or Automatic in Roblox Settings.'
        },
        {
          test: (l) => /out of memory|bad_alloc|memory exhausted/i.test(l),
          code: 'OOM',
          titleTr: 'Yetersiz Bellek (RAM / VRAM) Çökmesi',
          titleEn: 'Out of Memory Crash',
          detailTr: 'Oyun sistem belleğini aştı. Arka plandaki ağır uygulamaları kapat veya Doku Kalitesini düşür.',
          detailEn: 'Roblox ran out of system/GPU memory. Close heavy background apps or lower Texture Quality.'
        },
        {
          test: (l) => /errorcode[:=\s]+268|unexpected client behavior/i.test(l),
          code: 'ERROR 268',
          titleTr: 'İstemci Davranış Hatası (268)',
          titleEn: 'Unexpected Client Behavior (268)',
          detailTr: 'Roblox istemci dosyaları veya izin dışı bir FastFlag nedeniyle bağlantıyı kesti. FastFlagleri sıfırlayıp tekrar dene.',
          detailEn: 'Roblox disconnected due to client files or an unsupported FastFlag. Reset FastFlags and try again.'
        },
        {
          test: (l) => /errorcode[:=\s]+277|lost connection to the game server/i.test(l),
          code: 'ERROR 277',
          titleTr: 'Sunucu Bağlantısı Koptu (277)',
          titleEn: 'Lost Connection to Server (277)',
          detailTr: 'İnternet bağlantısı anlık koptu veya seçilen bölge sunucusu kapandı.',
          detailEn: 'Your internet connection dropped briefly or the game server closed.'
        },
        {
          test: (l) => /errorcode[:=\s]+279|failed to connect to the game/i.test(l),
          code: 'ERROR 279',
          titleTr: 'Sunucuya Bağlanılamadı (279)',
          titleEn: 'Failed to Connect (279)',
          detailTr: 'Güvenlik duvarı, VPN/DNS veya dolu sunucu bağlantıyı engelledi.',
          detailEn: 'Firewall, VPN/DNS, or a full server blocked the connection.'
        },
        {
          test: (l) => /errorcode[:=\s]+267|kicked from/i.test(l),
          code: 'ERROR 267',
          titleTr: 'Oyundan Atıldın (267)',
          titleEn: 'Kicked by Game Experience (267)',
          detailTr: 'Bağlantı sorunu değil; oyunun kendi scripti karakterini sunucudan attı.',
          detailEn: 'Not a crash; the game experience itself kicked your session.'
        },
        {
          test: (l) => /errorcode[:=\s]+529|http.*503/i.test(l),
          code: 'ERROR 529',
          titleTr: 'Roblox Sunucularında Sorun Var (529)',
          titleEn: 'Roblox Service Outage (529)',
          detailTr: 'Roblox genel sunucularında geçici kesinti yaşanıyor.',
          detailEn: 'Roblox servers are experiencing a temporary outage.'
        },
        {
          test: (l) => /access violation|unhandled exception|crashdump|fatal error/i.test(l),
          code: 'CRASH',
          titleTr: 'Roblox İstemcisi Beklenmedik Şekilde Çöktü',
          titleEn: 'Roblox Client Crashed Unexpectedly',
          detailTr: 'Uyumsuz bir mod dosyası (bozuk .tex/.png/.ttf) veya allowlist dışı FastFlag buna yol açabilir. Modları veya FastFlagleri sıfırlayarak test et.',
          detailEn: 'A corrupted mod file or unsupported FastFlag can trigger this crash. Try resetting Mods or FastFlags.'
        }
      ];

      for (const line of lines) {
        for (const p of patterns) {
          if (p.test(line)) {
            return {
              found: true,
              code: p.code,
              titleTr: p.titleTr,
              titleEn: p.titleEn,
              detailTr: p.detailTr,
              detailEn: p.detailEn,
              logFile,
              sampleLine: this.sanitize(line.trim().slice(0, 260))
            };
          }
        }
      }
    } catch {}

    return empty;
  }
}

export const consoleService = new ConsoleService();