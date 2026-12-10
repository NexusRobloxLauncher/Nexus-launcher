import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { spawn } from 'node:child_process';
import { app, BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/contracts';

// KENDİ GITHUB BİLGİLERİNİ BURAYA YAZ (Repo "Public" olmalı)
const GITHUB_OWNER = 'KULLANICI_ADIN';
const GITHUB_REPO = 'nexus-launcher';

export interface UpdateStatusPayload {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'up-to-date' | 'error';
  currentVersion: string;
  latestVersion?: string;
  percent?: number;
  message: string;
}

class UpdateService {
  private getWindow: (() => BrowserWindow | null) | null = null;
  private downloadedExePath: string | null = null;
  private isBusy = false;

  public init(getWindow: () => BrowserWindow | null): void {
    this.getWindow = getWindow;
  }

  private emit(payload: UpdateStatusPayload): void {
    const win = this.getWindow?.();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.UPDATE_STATUS, payload);
    }
  }

  private normalizeVersion(v: string): number[] {
    return String(v || '0.0.0')
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  }

  private isNewerVersion(latest: string, current: string): boolean {
    const a = this.normalizeVersion(latest);
    const b = this.normalizeVersion(current);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const av = a[i] || 0;
      const bv = b[i] || 0;
      if (av > bv) return true;
      if (av < bv) return false;
    }
    return false;
  }

  private fetchJson(urlStr: string): Promise<any> {
    return new Promise((resolve) => {
      try {
        const parsed = new URL(urlStr);
        const req = https.get(
          {
            hostname: parsed.hostname,
            path: parsed.pathname + parsed.search,
            timeout: 8000,
            headers: {
              'User-Agent': 'Nexus-Launcher-Updater',
              Accept: 'application/vnd.github+json'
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

  private isTrustedDownloadHost(urlStr: string): boolean {
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== 'https:') return false;
      const h = parsed.hostname.toLowerCase();
      return (
        h === 'github.com' ||
        h.endsWith('.github.com') ||
        h === 'githubusercontent.com' ||
        h.endsWith('.githubusercontent.com')
      );
    } catch {
      return false;
    }
  }

  private downloadFile(
    urlStr: string,
    destPath: string,
    onProgress: (percent: number) => void,
    redirectsLeft = 5
  ): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.isTrustedDownloadHost(urlStr)) {
        resolve(false);
        return;
      }

      try {
        const parsed = new URL(urlStr);
        const req = https.get(
          {
            hostname: parsed.hostname,
            path: parsed.pathname + parsed.search,
            timeout: 30000,
            headers: { 'User-Agent': 'Nexus-Launcher-Updater' }
          },
          (res) => {
            const code = res.statusCode || 0;
            if ((code === 301 || code === 302 || code === 303 || code === 307 || code === 308) && res.headers.location && redirectsLeft > 0) {
              res.resume();
              const nextUrl = new URL(res.headers.location, urlStr).toString();
              void this.downloadFile(nextUrl, destPath, onProgress, redirectsLeft - 1).then(resolve);
              return;
            }

            if (code < 200 || code >= 300) {
              res.resume();
              resolve(false);
              return;
            }

            const total = Number(res.headers['content-length'] || 0);
            let received = 0;
            let lastEmitPct = -1;

            const fileStream = fs.createWriteStream(destPath);
            res.on('data', (chunk: Buffer) => {
              received += chunk.length;
              if (total > 0) {
                const pct = Math.min(100, Math.round((received / total) * 100));
                if (pct !== lastEmitPct) {
                  lastEmitPct = pct;
                  onProgress(pct);
                }
              }
            });

            res.pipe(fileStream);
            fileStream.on('finish', () => {
              fileStream.close(() => {
                // Bozuk / boş dosya indirildiyse mevcut exe'nin üstüne yazma (en az 5 MB olmalı)
                try {
                  const size = fs.statSync(destPath).size;
                  resolve(size > 5 * 1024 * 1024);
                } catch {
                  resolve(false);
                }
              });
            });
            fileStream.on('error', () => {
              try { fs.unlinkSync(destPath); } catch {}
              resolve(false);
            });
          }
        );

        req.on('timeout', () => {
          req.destroy();
          resolve(false);
        });
        req.on('error', () => resolve(false));
      } catch {
        resolve(false);
      }
    });
  }

  public async checkAndAutoUpdate(autoInstall = true): Promise<UpdateStatusPayload> {
    const currentVersion = app.getVersion();

    if (!app.isPackaged) {
      return {
        state: 'idle',
        currentVersion,
        message: 'Geliştirme modunda otomatik güncelleme kapalı.'
      };
    }

    if (this.isBusy || GITHUB_OWNER === 'KULLANICI_ADIN') {
      return { state: 'idle', currentVersion, message: 'Güncelleme hazır.' };
    }

    this.isBusy = true;
    this.emit({ state: 'checking', currentVersion, message: 'Güncellemeler kontrol ediliyor...' });

    try {
      const release = await this.fetchJson(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`
      );

      if (!release || !release.tag_name) {
        const res: UpdateStatusPayload = {
          state: 'up-to-date',
          currentVersion,
          message: 'Sürüm bilgisi alınamadı.'
        };
        return res;
      }

      const latestVersion = String(release.tag_name).replace(/^v/i, '');
      if (!this.isNewerVersion(latestVersion, currentVersion)) {
        const res: UpdateStatusPayload = {
          state: 'up-to-date',
          currentVersion,
          latestVersion,
          message: `Güncel (v${currentVersion})`
        };
        this.emit(res);
        return res;
      }

      const assets = Array.isArray(release.assets) ? release.assets : [];
      const exeAsset = assets.find(
        (a: any) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.exe') && a.browser_download_url
      );

      if (!exeAsset) {
        const res: UpdateStatusPayload = {
          state: 'error',
          currentVersion,
          latestVersion,
          message: `v${latestVersion} bulundu ancak .exe dosyası yok.`
        };
        this.emit(res);
        return res;
      }

      this.emit({
        state: 'downloading',
        currentVersion,
        latestVersion,
        percent: 0,
        message: `v${latestVersion} indiriliyor...`
      });

      const tempExePath = path.join(app.getPath('temp'), `NexusLauncher-v${latestVersion}.exe`);
      const ok = await this.downloadFile(exeAsset.browser_download_url, tempExePath, (percent) => {
        this.emit({
          state: 'downloading',
          currentVersion,
          latestVersion,
          percent,
          message: `v${latestVersion} indiriliyor (%${percent})`
        });
      });

      if (!ok) {
        const res: UpdateStatusPayload = {
          state: 'error',
          currentVersion,
          latestVersion,
          message: 'Güncelleme indirilemedi.'
        };
        this.emit(res);
        return res;
      }

      this.downloadedExePath = tempExePath;

      const readyPayload: UpdateStatusPayload = {
        state: 'ready',
        currentVersion,
        latestVersion,
        percent: 100,
        message: `v${latestVersion} indirildi, yeniden başlatılıyor...`
      };
      this.emit(readyPayload);

      if (autoInstall) {
        setTimeout(() => this.applyUpdateAndRestart(), 1500);
      }

      return readyPayload;
    } finally {
      this.isBusy = false;
    }
  }

  public applyUpdateAndRestart(): boolean {
    if (!this.downloadedExePath || !fs.existsSync(this.downloadedExePath)) return false;

    // Portable exe'nin gerçek konumu (electron-builder tarafından otomatik atanır)
    const targetExe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    const sourceExe = this.downloadedExePath;
    const batPath = path.join(app.getPath('temp'), `nexus-apply-update-${Date.now()}.bat`);

    const batContent = [
      '@echo off',
      'chcp 65001 >nul',
      'set /a tries=0',
      ':waitloop',
      'set /a tries+=1',
      'if %tries% GTR 30 exit /b 1',
      'timeout /t 1 /nobreak >nul',
      `copy /Y "${sourceExe}" "${targetExe}" >nul 2>&1`,
      'if errorlevel 1 goto waitloop',
      `del /F /Q "${sourceExe}" >nul 2>&1`,
      `start "" "${targetExe}"`,
      'del "%~f0"'
    ].join('\r\n');

    fs.writeFileSync(batPath, batContent, 'utf-8');

    const child = spawn('cmd.exe', ['/c', batPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();

    app.quit();
    return true;
  }
}

export const updateService = new UpdateService();