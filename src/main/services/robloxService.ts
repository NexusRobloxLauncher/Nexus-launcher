import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { app, shell } from 'electron';
import { LaunchResult, RobloxInstallInfo } from '../../shared/contracts';
import { mutexManager } from '../mutexManager';

interface CandidateExecutable {
  versionName: string;
  executablePath: string;
  mtimeMs: number;
}

export type FastFlagValue = string | number | boolean;
export type FastFlagMap = Record<string, FastFlagValue>;

export interface FastFlagState {
  installed: boolean;
  versionName: string | null;
  filePath: string | null;
  flags: FastFlagMap;
}

export interface FastFlagSaveResult {
  success: boolean;
  message: string;
  filePath: string | null;
  count: number;
}

export class RobloxService {
  private getRobloxRootDirectory(): string {
    const localAppData =
      process.env.LOCALAPPDATA ||
      path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
    return path.join(localAppData, 'Roblox');
  }

  public getVersionsDirectory(): string {
    return path.join(this.getRobloxRootDirectory(), 'Versions');
  }

  private getGlobalSettingsPath(): string {
    return path.join(this.getRobloxRootDirectory(), 'GlobalBasicSettings_13.xml');
  }

  private readGlobalFramerateCap(): number {
    const xmlPath = this.getGlobalSettingsPath();
    if (!fs.existsSync(xmlPath)) return 0;
    try {
      const xml = fs.readFileSync(xmlPath, 'utf-8');
      const match = xml.match(/<int\s+name="FramerateCap">(\d+)<\/int>/i);
      return match ? Number(match[1]) : 0;
    } catch {
      return 0;
    }
  }

  private writeGlobalFramerateCap(fps: number): boolean {
    const xmlPath = this.getGlobalSettingsPath();
    if (!fs.existsSync(xmlPath)) return false;

    try {
      const safeFps = Number.isFinite(fps) && fps >= 0 ? Math.min(9999, Math.round(fps)) : 0;
      const xml = fs.readFileSync(xmlPath, 'utf-8');
      const tag = `<int name="FramerateCap">${safeFps}</int>`;
      let updated = xml;

      if (/<int\s+name="FramerateCap">[^<]*<\/int>/i.test(xml)) {
        updated = xml.replace(/<int\s+name="FramerateCap">[^<]*<\/int>/i, tag);
      } else if (/<Item\s+class="UserGameSettings"[^>]*>[\s\S]*?<Properties>/i.test(xml)) {
        updated = xml.replace(
          /(<Item\s+class="UserGameSettings"[^>]*>[\s\S]*?<Properties>)/i,
          `$1\n\t\t\t${tag}`
        );
      } else {
        return false;
      }

      if (updated !== xml) {
        fs.writeFileSync(xmlPath, updated, 'utf-8');
      }
      return true;
    } catch {
      return false;
    }
  }

  public findLatestInstallation(): CandidateExecutable | null {
    const versionsDir = this.getVersionsDirectory();
    if (!fs.existsSync(versionsDir)) {
      return null;
    }

    const entries = fs.readdirSync(versionsDir, { withFileTypes: true });
    const candidates: CandidateExecutable[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const exePath = path.join(versionsDir, entry.name, 'RobloxPlayerBeta.exe');
      if (!fs.existsSync(exePath)) continue;

      try {
        const stat = fs.statSync(exePath);
        candidates.push({
          versionName: entry.name,
          executablePath: exePath,
          mtimeMs: stat.mtimeMs
        });
      } catch {
        // Erişilemeyen sürüm klasörünü atla
      }
    }

    if (candidates.length === 0) {
      return null;
    }

    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return candidates[0];
  }

  public getInstallInfo(): RobloxInstallInfo {
    const versionsDirectory = this.getVersionsDirectory();
    const latest = this.findLatestInstallation();

    if (!latest) {
      return {
        installed: false,
        versionName: null,
        executablePath: null,
        versionsDirectory,
        updatedAt: null
      };
    }

    return {
      installed: true,
      versionName: latest.versionName,
      executablePath: latest.executablePath,
      versionsDirectory,
      updatedAt: new Date(latest.mtimeMs).toISOString()
    };
  }

  private getBackupFlagsPath(): string {
    return path.join(app.getPath('userData'), 'fastflags.json');
  }

  private sanitizeFlags(input: unknown): FastFlagMap {
    const clean: FastFlagMap = {};
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return clean;
    }
    for (const [rawKey, val] of Object.entries(input as Record<string, unknown>)) {
      const key = rawKey.trim();
      if (!key) continue;
      if (typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') {
        clean[key] = val;
      }
    }
    return clean;
  }

  private readJsonFile(filePath: string): FastFlagMap | null {
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      return this.sanitizeFlags(parsed);
    } catch {
      return null;
    }
  }

  public getFastFlags(): FastFlagState {
    const latest = this.findLatestInstallation();
    const backupFlags = this.readJsonFile(this.getBackupFlagsPath());
    const globalFps = this.readGlobalFramerateCap();

    if (!latest) {
      const flags: FastFlagMap = { ...(backupFlags || {}) };
      if (!flags.DFIntTaskSchedulerTargetFps && globalFps > 0) {
        flags.DFIntTaskSchedulerTargetFps = globalFps;
      }
      return {
        installed: false,
        versionName: null,
        filePath: null,
        flags
      };
    }

    const settingsPath = path.join(
      path.dirname(latest.executablePath),
      'ClientSettings',
      'ClientAppSettings.json'
    );
    const liveFlags = this.readJsonFile(settingsPath);
    const merged: FastFlagMap = { ...(liveFlags ?? backupFlags ?? {}) };

    if (!merged.DFIntTaskSchedulerTargetFps && globalFps > 0) {
      merged.DFIntTaskSchedulerTargetFps = globalFps;
    }

    return {
      installed: true,
      versionName: latest.versionName,
      filePath: settingsPath,
      flags: merged
    };
  }

  public saveFastFlags(rawFlags: unknown): FastFlagSaveResult {
    const cleanFlags = this.sanitizeFlags(rawFlags);
    const count = Object.keys(cleanFlags).length;

    try {
      fs.writeFileSync(this.getBackupFlagsPath(), JSON.stringify(cleanFlags, null, 2), 'utf-8');
    } catch {}

    // FPS limitini Roblox'un yerel XML ayarına doğrudan yaz
    const targetFps = Number(cleanFlags.DFIntTaskSchedulerTargetFps || 0);
    const xmlUpdated = this.writeGlobalFramerateCap(targetFps > 0 ? targetFps : 0);

    const latest = this.findLatestInstallation();
    if (!latest) {
      return {
        success: xmlUpdated,
        message: xmlUpdated
          ? 'FPS limiti yerel Roblox ayarına yazıldı.'
          : 'Roblox kurulumu bulunamadı; ayarlar yedeklendi.',
        filePath: null,
        count
      };
    }

    const clientSettingsDir = path.join(path.dirname(latest.executablePath), 'ClientSettings');
    const settingsPath = path.join(clientSettingsDir, 'ClientAppSettings.json');

    try {
      fs.mkdirSync(clientSettingsDir, { recursive: true });
      fs.writeFileSync(settingsPath, JSON.stringify(cleanFlags, null, 2), 'utf-8');
      const fpsText = targetFps >= 999 ? 'Sınırsız FPS' : targetFps > 0 ? `${targetFps} FPS` : 'Varsayılan FPS';
      return {
        success: true,
        message: `Kaydedildi (${fpsText}) — yeni açılan oyunda aktif olur.`,
        filePath: settingsPath,
        count
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        message: `Ayarlar yazılamadı: ${reason}`,
        filePath: settingsPath,
        count
      };
    }
  }

  public resetFastFlags(): FastFlagSaveResult {
    try {
      if (fs.existsSync(this.getBackupFlagsPath())) {
        fs.unlinkSync(this.getBackupFlagsPath());
      }
    } catch {}

    this.writeGlobalFramerateCap(0);

    const latest = this.findLatestInstallation();
    if (!latest) {
      return {
        success: true,
        message: 'Tüm ayarlar varsayılana sıfırlandı.',
        filePath: null,
        count: 0
      };
    }

    const settingsPath = path.join(
      path.dirname(latest.executablePath),
      'ClientSettings',
      'ClientAppSettings.json'
    );

    try {
      if (fs.existsSync(settingsPath)) {
        fs.unlinkSync(settingsPath);
      }
      return {
        success: true,
        message: 'Tüm Roblox ayarları varsayılana sıfırlandı.',
        filePath: settingsPath,
        count: 0
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        message: `Ayarlar sıfırlanamadı: ${reason}`,
        filePath: settingsPath,
        count: 0
      };
    }
  }

  public syncSavedFlags(): void {
    const backupFlags = this.readJsonFile(this.getBackupFlagsPath());
    if (!backupFlags) return;

    const targetFps = Number(backupFlags.DFIntTaskSchedulerTargetFps || 0);
    if (targetFps > 0) {
      this.writeGlobalFramerateCap(targetFps);
    }

    if (Object.keys(backupFlags).length === 0) return;

    const latest = this.findLatestInstallation();
    if (!latest) return;

    const clientSettingsDir = path.join(path.dirname(latest.executablePath), 'ClientSettings');
    const settingsPath = path.join(clientSettingsDir, 'ClientAppSettings.json');

    try {
      fs.mkdirSync(clientSettingsDir, { recursive: true });
      fs.writeFileSync(settingsPath, JSON.stringify(backupFlags, null, 2), 'utf-8');
    } catch {}
  }

  public async launchRoblox(): Promise<LaunchResult> {
    const latest = this.findLatestInstallation();

    if (latest) {
      try {
        this.syncSavedFlags();
        await mutexManager.prepareBeforeLaunch();

        const child = spawn(latest.executablePath, ['--app'], {
          cwd: path.dirname(latest.executablePath),
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        });
        child.unref();

        return {
          success: true,
          method: 'executable',
          versionName: latest.versionName,
          executablePath: latest.executablePath,
          message: mutexManager.isMutexActive()
            ? `Roblox çoklu oturum modunda başlatıldı (${latest.versionName})`
            : `Roblox başlatıldı (${latest.versionName})`
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        try {
          await shell.openExternal('roblox-player:');
          return {
            success: true,
            method: 'protocol',
            message: `Exe başlatılamadı (${reason}), roblox-player: protokolü ile başlatıldı.`
          };
        } catch (protoErr) {
          const protoReason = protoErr instanceof Error ? protoErr.message : String(protoErr);
          return {
            success: false,
            method: 'none',
            message: `Roblox başlatılamadı: ${protoReason}`
          };
        }
      }
    }

    try {
      await shell.openExternal('roblox-player:');
      return {
        success: true,
        method: 'protocol',
        message: 'Yerel exe bulunamadı, roblox-player: protokolü üzerinden başlatılıyor.'
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        method: 'none',
        message: `Roblox bulunamadı veya başlatılamadı: ${reason}`
      };
    }
  }
}