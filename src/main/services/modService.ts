import { app, BrowserWindow, dialog, nativeImage, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { consoleService } from './consoleService';

export type ModSlotKey = 'deathSound' | 'jumpSound' | 'cursor' | 'shiftLock' | 'customFont' | 'skybox';
export type SplashTheme = 'modern' | 'classic2013' | 'christmas';
export type AppLanguage = 'tr' | 'en';

export interface ModSlotRecord {
  fileName: string;
  storedFile: string;
  isFolder?: boolean;
  updatedAt: string;
}

export interface ModPackRecord {
  id: string;
  name: string;
  createdAt: string;
  splashTheme?: SplashTheme;
  slots: Partial<Record<ModSlotKey, ModSlotRecord>>;
  hasCustomFolder?: boolean;
  customFolderFileCount?: number;
}

export interface CreateModPackInput {
  name: string;
  splashTheme?: SplashTheme;
  transparentShiftLock?: boolean;
  slotPaths: Partial<Record<ModSlotKey, { path: string; isFolder?: boolean }>>;
  folderPath?: string;
  extraFilePaths?: string[];
}

interface ModConfigFile {
  splashTheme: SplashTheme;
  language: AppLanguage;
  activePackId: string | null;
  slots: Partial<Record<ModSlotKey, ModSlotRecord>>;
  packs: ModPackRecord[];
}

export interface ModStateResponse {
  installed: boolean;
  versionName: string | null;
  splashTheme: SplashTheme;
  language: AppLanguage;
  activePackId: string | null;
  slots: Partial<Record<ModSlotKey, ModSlotRecord & { previewUrl?: string }>>;
  packs: ModPackRecord[];
  customFolderPath: string;
  customFileCount: number;
}

export interface ModActionResult {
  success: boolean;
  message: string;
  state?: ModStateResponse;
}

const TRANSPARENT_1X1_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const SKYBOX_FACES = ['bk', 'dn', 'ft', 'lf', 'rt', 'up'] as const;

const SKYBOX_FACE_REGEX: Record<string, RegExp> = {
  bk: /(^|[_\-\s])(bk|back|nz|negz|-z)(?=\.|[_\-\s]|$)/i,
  dn: /(^|[_\-\s])(dn|down|bottom|ny|negy|-y)(?=\.|[_\-\s]|$)/i,
  ft: /(^|[_\-\s])(ft|front|pz|posz|\+z)(?=\.|[_\-\s]|$)/i,
  lf: /(^|[_\-\s])(lf|left|nx|negx|-x)(?=\.|[_\-\s]|$)/i,
  rt: /(^|[_\-\s])(rt|right|px|posx|\+x)(?=\.|[_\-\s]|$)/i,
  up: /(^|[_\-\s])(up|top|py|posy|\+y)(?=\.|[_\-\s]|$)/i
};

const SKYBOX_FACE_ALIASES: Record<string, string[]> = {
  bk: ['_bk', 'bk.', 'back'],
  dn: ['_dn', 'dn.', 'down', 'bottom'],
  ft: ['_ft', 'ft.', 'front'],
  lf: ['_lf', 'lf.', 'left'],
  rt: ['_rt', 'rt.', 'right'],
  up: ['_up', 'up.', 'top']
};

const ROBLOX_MATERIAL_DIRS = new Set<string>([
  'plastic',
  'smoothplastic',
  'wood',
  'woodplanks',
  'concrete',
  'metal',
  'corrodedmetal',
  'diamondplate',
  'fabric',
  'foil',
  'granite',
  'grass',
  'ice',
  'marble',
  'pebble',
  'sand',
  'slate',
  'brick',
  'cobblestone',
  'glass',
  'forcefield',
  'neon',
  'terrain',
  'water'
]);

class ModService {
  private splashWin: BrowserWindow | null = null;
  private splashTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSyncSignature = '';
  private customWatcher: fs.FSWatcher | null = null;
  private customWatchDebounce: ReturnType<typeof setTimeout> | null = null;

  private get vaultDir(): string {
    return path.join(app.getPath('userData'), 'mods-vault');
  }
  private get filesDir(): string {
    return path.join(this.vaultDir, 'files');
  }
  private get packsDir(): string {
    return path.join(this.vaultDir, 'packs');
  }
  private get backupDir(): string {
    return path.join(this.vaultDir, 'backups');
  }
  private get customDir(): string {
    return path.join(this.vaultDir, 'custom-mods');
  }
  private get configPath(): string {
    return path.join(this.vaultDir, 'config.json');
  }

  private ensureDirs(): void {
    fs.mkdirSync(this.filesDir, { recursive: true });
    fs.mkdirSync(this.packsDir, { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });
    fs.mkdirSync(this.customDir, { recursive: true });
    this.ensureCustomFolderWatcher();
  }

  private ensureCustomFolderWatcher(): void {
    if (this.customWatcher) return;
    try {
      this.customWatcher = fs.watch(this.customDir, { recursive: true }, () => {
        this.lastSyncSignature = '';
        if (this.customWatchDebounce) clearTimeout(this.customWatchDebounce);
        this.customWatchDebounce = setTimeout(() => {
          try {
            this.syncMods();
          } catch {}
        }, 650);
      });
      this.customWatcher.on('error', () => {
        try { this.customWatcher?.close(); } catch {}
        this.customWatcher = null;
      });
    } catch {}
  }

  private normalizeSplashTheme(val: unknown): SplashTheme {
    if (val === 'classic2013') return 'classic2013';
    if (val === 'christmas') return 'christmas';
    return 'modern';
  }

  private readConfig(): ModConfigFile {
    this.ensureDirs();
    try {
      if (fs.existsSync(this.configPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.configPath, 'utf-8'));
        return {
          splashTheme: this.normalizeSplashTheme(parsed?.splashTheme),
          language: parsed?.language === 'en' ? 'en' : 'tr',
          activePackId: typeof parsed?.activePackId === 'string' ? parsed.activePackId : null,
          slots: parsed?.slots && typeof parsed.slots === 'object' ? parsed.slots : {},
          packs: Array.isArray(parsed?.packs) ? parsed.packs : []
        };
      }
    } catch {}
    return { splashTheme: 'modern', language: 'tr', activePackId: null, slots: {}, packs: [] };
  }

  private writeConfig(cfg: ModConfigFile): void {
    this.ensureDirs();
    this.lastSyncSignature = '';
    fs.writeFileSync(this.configPath, JSON.stringify(cfg, null, 2), 'utf-8');
  }

  public setLanguage(lang: AppLanguage): { success: boolean; language: AppLanguage } {
    const cfg = this.readConfig();
    cfg.language = lang === 'en' ? 'en' : 'tr';
    this.writeConfig(cfg);
    return { success: true, language: cfg.language };
  }

  public getLanguage(): AppLanguage {
    return this.readConfig().language;
  }

  private findAllRobloxVersions(): Array<{ versionName: string; versionDir: string; mtime: number }> {
    const localAppData = process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local');
    const candidateRoots = [
      path.join(localAppData, 'Roblox', 'Versions'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Roblox', 'Versions'),
      path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Roblox', 'Versions'),
      path.join(localAppData, 'Bloxstrap', 'Versions'),
      path.join(localAppData, 'Fishstrap', 'Versions'),
      path.join(localAppData, 'Voidstrap', 'Versions')
    ];

    const found: Array<{ versionName: string; versionDir: string; mtime: number }> = [];
    const seen = new Set<string>();

    for (const root of candidateRoots) {
      if (!fs.existsSync(root)) continue;
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(root, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || !entry.name.startsWith('version-')) continue;
        const dirPath = path.join(root, entry.name);
        const key = dirPath.toLowerCase();
        if (seen.has(key)) continue;
        const exePath = path.join(dirPath, 'RobloxPlayerBeta.exe');
        if (!fs.existsSync(exePath)) continue;
        try {
          const mtime = fs.statSync(exePath).mtimeMs;
          seen.add(key);
          found.push({ versionName: entry.name, versionDir: dirPath, mtime });
        } catch {}
      }
    }

    found.sort((a, b) => b.mtime - a.mtime);
    return found;
  }

  private disableGraySkyFlag(versionDir: string, logIfChanged: boolean): void {
    const cleanFile = (jsonPath: string): boolean => {
      try {
        if (!fs.existsSync(jsonPath)) return false;
        const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
        if (
          parsed.FFlagDebugSkyGray === true ||
          parsed.FFlagDebugSkyGray === 'True' ||
          parsed.FFlagDebugSkyGray === 'true'
        ) {
          delete parsed.FFlagDebugSkyGray;
          fs.writeFileSync(jsonPath, JSON.stringify(parsed, null, 2), 'utf-8');
          return true;
        }
      } catch {}
      return false;
    };

    const changedClient = cleanFile(path.join(versionDir, 'ClientSettings', 'ClientAppSettings.json'));
    const userDataDir = app.getPath('userData');
    let changedSaved = false;
    for (const name of ['fastflags.json', 'fast-flags.json', 'roblox-fastflags.json', 'client-app-settings.json']) {
      if (cleanFile(path.join(userDataDir, name))) changedSaved = true;
    }

    if (logIfChanged && (changedClient || changedSaved)) {
      consoleService.log(
        'info',
        'MODS',
        'Özel Skybox aktif olduğu için Sade Gökyüzü (FFlagDebugSkyGray) otomatik kapatıldı.'
      );
    }
  }

  private inspectDeathSoundCodec(filePath: string): string | null {
    try {
      const fd = fs.openSync(filePath, 'r');
      const buf = Buffer.alloc(64);
      fs.readSync(fd, buf, 0, 64, 0);
      fs.closeSync(fd);
      const header = buf.toString('latin1');
      if (header.includes('OpusHead')) {
        return 'Ölüm sesi Opus kodekli (.ogg). Roblox yalnızca Ogg Vorbis veya WAV çalar.';
      }
      if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
        return 'Ölüm sesi MP3 formatında. Roblox ölüm sesi için Ogg Vorbis (.ogg) veya WAV gerekir.';
      }
      if (header.startsWith('RIFF') && header.includes('WAVE')) {
        return null;
      }
      if (!header.startsWith('OggS') || !header.includes('vorbis')) {
        return 'Ölüm sesi standart Ogg Vorbis değil; Roblox çalmayabilir.';
      }
      return null;
    } catch {
      return null;
    }
  }

  private forceCopyFile(src: string, target: string): void {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (fs.existsSync(target)) {
      try {
        fs.chmodSync(target, 0o666);
      } catch {}
    }
    fs.copyFileSync(src, target);
  }

  private backupIfNeeded(versionDir: string, relativeTarget: string): void {
    const src = path.join(versionDir, relativeTarget);
    const dest = path.join(this.backupDir, relativeTarget);
    if (!fs.existsSync(src) || fs.existsSync(dest)) return;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }

  private restoreBackup(versionDir: string, relativeTarget: string): void {
    const backup = path.join(this.backupDir, relativeTarget);
    const target = path.join(versionDir, relativeTarget);
    if (!fs.existsSync(backup)) return;
    this.forceCopyFile(backup, target);
  }

  private countFilesRecursive(dir: string): number {
    if (!fs.existsSync(dir)) return 0;
    let total = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      total += entry.isDirectory() ? this.countFilesRecursive(full) : 1;
    }
    return total;
  }

  private computeFolderSignature(dir: string, depth = 0): string {
    if (!fs.existsSync(dir) || depth > 5) return '';
    const parts: string[] = [];
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          parts.push(`d:${entry.name}[${this.computeFolderSignature(full, depth + 1)}]`);
        } else {
          try {
            const st = fs.statSync(full);
            parts.push(`f:${entry.name}:${st.size}:${Math.floor(st.mtimeMs)}`);
          } catch {}
        }
      }
    } catch {}
    return parts.join('|');
  }

  private copyRecursive(srcDir: string, destDir: string): number {
    if (!fs.existsSync(srcDir)) return 0;
    let copied = 0;
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(destPath, { recursive: true });
        copied += this.copyRecursive(srcPath, destPath);
      } else {
        this.forceCopyFile(srcPath, destPath);
        copied += 1;
      }
    }
    return copied;
  }

  private removePathSafe(targetPath: string): void {
    if (!fs.existsSync(targetPath)) return;
    try {
      fs.rmSync(targetPath, { recursive: true, force: true });
    } catch {}
  }

  private applySmartCustomFolder(
    srcDir: string,
    versionDir: string,
    logDetails = false,
    depth = 0
  ): { copied: number; appliedSky: boolean } {
    if (!fs.existsSync(srcDir) || depth > 4) return { copied: 0, appliedSky: false };
    const entries = fs.readdirSync(srcDir, { withFileTypes: true });
    if (entries.length === 0) return { copied: 0, appliedSky: false };

    let copied = 0;
    let appliedSky = false;
    const dirs = entries.filter((e) => e.isDirectory());
    const files = entries.filter((e) => e.isFile());

    const rootFolderNames = new Set(['content', 'platformcontent', 'extracontent', 'clientsettings']);
    const contentSubNames = new Set(['sounds', 'textures', 'fonts']);

    let handledKnownDir = false;
    for (const d of dirs) {
      const lower = d.name.toLowerCase();
      const full = path.join(srcDir, d.name);

      if (rootFolderNames.has(lower)) {
        const destName =
          lower === 'platformcontent'
            ? 'PlatformContent'
            : lower === 'extracontent'
              ? 'ExtraContent'
              : lower === 'clientsettings'
                ? 'ClientSettings'
                : 'content';
        copied += this.copyRecursive(full, path.join(versionDir, destName));
        if (lower === 'platformcontent') {
          const pcSky = path.join(full, 'pc', 'textures', 'sky');
          if (fs.existsSync(pcSky) && this.applySkyboxToVersion(versionDir, pcSky, true, logDetails)) {
            appliedSky = true;
          }
        }
        handledKnownDir = true;
      } else if (contentSubNames.has(lower)) {
        copied += this.copyRecursive(full, path.join(versionDir, 'content', lower));
        if (lower === 'textures') {
          const innerSky = path.join(full, 'sky');
          if (fs.existsSync(innerSky) && this.applySkyboxToVersion(versionDir, innerSky, true, logDetails)) {
            appliedSky = true;
          }
        }
        handledKnownDir = true;
      } else if (lower === 'sky') {
        if (this.applySkyboxToVersion(versionDir, full, true, logDetails)) {
          copied += 6;
          appliedSky = true;
        }
        handledKnownDir = true;
      } else if (ROBLOX_MATERIAL_DIRS.has(lower)) {
        // Dark Textures vb. doğrudan materyal klasörleri → PlatformContent/pc/textures/<materyal>
        copied += this.copyRecursive(full, path.join(versionDir, 'PlatformContent', 'pc', 'textures', d.name));
        handledKnownDir = true;
      } else {
        const sub = this.applySmartCustomFolder(full, versionDir, logDetails, depth + 1);
        if (sub.copied > 0 || sub.appliedSky) {
          copied += sub.copied;
          if (sub.appliedSky) appliedSky = true;
          handledKnownDir = true;
        }
      }
    }

    const imgFiles = files
      .map((f) => f.name)
      .filter((name) => /\.(png|jpg|jpeg|tex|dds|bmp)$/i.test(name));

    if (imgFiles.length > 0) {
      let skyMatches = 0;
      for (const face of SKYBOX_FACES) {
        if (this.matchSkyboxFace(imgFiles, face)) skyMatches++;
      }
      if (skyMatches >= 3 || imgFiles.some((f) => /^sky512_/i.test(f))) {
        if (this.applySkyboxToVersion(versionDir, srcDir, true, logDetails)) {
          copied += 6;
          appliedSky = true;
          handledKnownDir = true;
        }
      }
    }

    for (const f of files) {
      const lower = f.name.toLowerCase();
      const full = path.join(srcDir, f.name);
      if (lower === 'ouch.ogg' || lower === 'oof.ogg' || lower === 'uuhhh.wav') {
        this.forceCopyFile(full, path.join(versionDir, 'content', 'sounds', f.name));
        copied += 1;
        handledKnownDir = true;
      } else if (lower === 'action_jump.mp3') {
        this.forceCopyFile(full, path.join(versionDir, 'content', 'sounds', 'action_jump.mp3'));
        copied += 1;
        handledKnownDir = true;
      } else if (lower === 'mouselockedcursor.png') {
        this.forceCopyFile(full, path.join(versionDir, 'content', 'textures', 'MouseLockedCursor.png'));
        copied += 1;
        handledKnownDir = true;
      } else if (lower === 'arrowcursor.png' || lower === 'arrowfarcursor.png') {
        this.forceCopyFile(full, path.join(versionDir, 'content', 'textures', 'Cursors', 'KeyboardMouse', f.name));
        this.forceCopyFile(full, path.join(versionDir, 'content', 'textures', f.name));
        copied += 1;
        handledKnownDir = true;
      } else if (lower.endsWith('.ttf') || lower.endsWith('.otf')) {
        const fontFileName = `NexusCustomFont${path.extname(lower)}`;
        this.forceCopyFile(full, path.join(versionDir, 'content', 'fonts', fontFileName));
        this.applyFontToFamilies(versionDir, `rbxasset://fonts/${fontFileName}`);
        copied += 1;
        handledKnownDir = true;
      }
    }

    if (!handledKnownDir && depth === 0) {
      copied += this.copyRecursive(srcDir, versionDir);
    }

    return { copied, appliedSky };
  }

  private matchSkyboxFace(files: string[], face: string): string | null {
    const rx = SKYBOX_FACE_REGEX[face];
    if (rx) {
      const exact = files.find((f) => rx.test(f));
      if (exact) return exact;
    }
    const aliases = SKYBOX_FACE_ALIASES[face] || [face];
    const loose = files.find((f) => {
      const lower = f.toLowerCase();
      return aliases.some((a) => lower.includes(a));
    });
    return loose || null;
  }

  private resolveSkyboxImageFolder(rootDir: string): { dir: string; files: string[] } | null {
    if (!fs.existsSync(rootDir)) return null;
    const candidates: Array<{ dir: string; files: string[]; score: number }> = [];

    const walk = (dir: string, depth: number): void => {
      if (depth > 4) return;
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      const imgs = entries
        .filter((e) => e.isFile() && /\.(png|jpg|jpeg|tex|dds|bmp)$/i.test(e.name))
        .map((e) => e.name);

      if (imgs.length > 0) {
        let matchedFaces = 0;
        for (const face of SKYBOX_FACES) {
          if (this.matchSkyboxFace(imgs, face)) matchedFaces++;
        }
        const lowerDir = dir.toLowerCase();
        let score = matchedFaces * 20 + Math.min(imgs.length, 6);
        if (lowerDir.includes('unity') || lowerDir.includes('roblox') || lowerDir.includes('sky')) {
          score += 15;
        }
        if (lowerDir.includes('panorama') || lowerDir.includes('equirect')) {
          score -= 25;
        }
        candidates.push({ dir, files: imgs, score });
      }

      for (const e of entries) {
        if (e.isDirectory()) walk(path.join(dir, e.name), depth + 1);
      }
    };

    walk(rootDir, 0);
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    return { dir: candidates[0].dir, files: candidates[0].files };
  }

  private downsampleBgra(
    src: Uint8Array,
    w: number,
    h: number
  ): { data: Uint8Array; w: number; h: number } {
    const nw = Math.max(1, w >> 1);
    const nh = Math.max(1, h >> 1);
    const dst = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) {
      const sy0 = Math.min(h - 1, y * 2);
      const sy1 = Math.min(h - 1, y * 2 + 1);
      for (let x = 0; x < nw; x++) {
        const sx0 = Math.min(w - 1, x * 2);
        const sx1 = Math.min(w - 1, x * 2 + 1);
        const i00 = (sy0 * w + sx0) * 4;
        const i10 = (sy0 * w + sx1) * 4;
        const i01 = (sy1 * w + sx0) * 4;
        const i11 = (sy1 * w + sx1) * 4;
        const di = (y * nw + x) * 4;
        dst[di] = (src[i00] + src[i10] + src[i01] + src[i11] + 2) >> 2;
        dst[di + 1] = (src[i00 + 1] + src[i10 + 1] + src[i01 + 1] + src[i11 + 1] + 2) >> 2;
        dst[di + 2] = (src[i00 + 2] + src[i10 + 2] + src[i01 + 2] + src[i11 + 2] + 2) >> 2;
        dst[di + 3] = 255;
      }
    }
    return { data: dst, w: nw, h: nh };
  }

  private encodeDxt1MipLevel(bgra: Uint8Array, width: number, height: number): Buffer {
    const bw = Math.max(1, Math.ceil(width / 4));
    const bh = Math.max(1, Math.ceil(height / 4));
    const out = Buffer.alloc(bw * bh * 8);

    const to565 = (r: number, g: number, b: number): number =>
      ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);

    const rBlock = new Uint8Array(16);
    const gBlock = new Uint8Array(16);
    const bBlock = new Uint8Array(16);
    let pos = 0;

    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let minR = 255, minG = 255, minB = 255;
        let maxR = 0, maxG = 0, maxB = 0;

        for (let py = 0; py < 4; py++) {
          const sy = Math.min(height - 1, by * 4 + py);
          const rowOff = sy * width;
          for (let px = 0; px < 4; px++) {
            const sx = Math.min(width - 1, bx * 4 + px);
            const srcOff = (rowOff + sx) * 4;
            const b = bgra[srcOff];
            const g = bgra[srcOff + 1];
            const r = bgra[srcOff + 2];
            const i = py * 4 + px;
            rBlock[i] = r;
            gBlock[i] = g;
            bBlock[i] = b;
            if (r < minR) minR = r;
            if (g < minG) minG = g;
            if (b < minB) minB = b;
            if (r > maxR) maxR = r;
            if (g > maxG) maxG = g;
            if (b > maxB) maxB = b;
          }
        }

        let c0 = to565(maxR, maxG, maxB);
        let c1 = to565(minR, minG, minB);
        if (c0 < c1) {
          const tmp = c0;
          c0 = c1;
          c1 = tmp;
        }

        let bits = 0;
        if (c0 !== c1) {
          const r5_0 = (c0 >> 11) & 31;
          const g6_0 = (c0 >> 5) & 63;
          const b5_0 = c0 & 31;
          const r5_1 = (c1 >> 11) & 31;
          const g6_1 = (c1 >> 5) & 63;
          const b5_1 = c1 & 31;

          const r0 = (r5_0 << 3) | (r5_0 >> 2);
          const g0 = (g6_0 << 2) | (g6_0 >> 4);
          const b0 = (b5_0 << 3) | (b5_0 >> 2);
          const r1 = (r5_1 << 3) | (r5_1 >> 2);
          const g1 = (g6_1 << 2) | (g6_1 >> 4);
          const b1 = (b5_1 << 3) | (b5_1 >> 2);

          const pr = [r0, r1, (2 * r0 + r1) / 3, (r0 + 2 * r1) / 3];
          const pg = [g0, g1, (2 * g0 + g1) / 3, (g0 + 2 * g1) / 3];
          const pb = [b0, b1, (2 * b0 + b1) / 3, (b0 + 2 * b1) / 3];

          for (let i = 0; i < 16; i++) {
            let best = 0;
            let bestDist = Infinity;
            for (let p = 0; p < 4; p++) {
              const dr = rBlock[i] - pr[p];
              const dg = gBlock[i] - pg[p];
              const db = bBlock[i] - pb[p];
              const d = dr * dr + dg * dg + db * db;
              if (d < bestDist) {
                bestDist = d;
                best = p;
              }
            }
            bits = (bits | (best << (i * 2))) >>> 0;
          }
        }

        out.writeUInt16LE(c0, pos);
        out.writeUInt16LE(c1, pos + 2);
        out.writeUInt32LE(bits >>> 0, pos + 4);
        pos += 8;
      }
    }

    return out;
  }

  private convertImageToDxt1Tex(srcFile: string): Buffer | null {
    try {
      const raw = fs.readFileSync(srcFile);
      if (raw.length >= 128 && raw.subarray(0, 4).toString('ascii') === 'DDS ') {
        return raw;
      }

      // Türkçe karakterli yol sorunlarını önlemek için doğrudan Buffer'dan oku
      let img = nativeImage.createFromBuffer(raw);
      if (img.isEmpty()) img = nativeImage.createFromPath(srcFile);
      if (img.isEmpty()) return null;

      const size = 512;
      const resized = img.resize({ width: size, height: size, quality: 'good' });
      let curData: Uint8Array = resized.toBitmap();
      if (curData.length < size * size * 4) return null;

      const mipBuffers: Buffer[] = [];
      let cw = size;
      let ch = size;
      while (true) {
        mipBuffers.push(this.encodeDxt1MipLevel(curData, cw, ch));
        if (cw === 1 && ch === 1) break;
        const next = this.downsampleBgra(curData, cw, ch);
        curData = next.data;
        cw = next.w;
        ch = next.h;
      }

      const header = Buffer.alloc(128);
      header.write('DDS ', 0, 'ascii');
      header.writeUInt32LE(124, 4);
      header.writeUInt32LE(0x1 | 0x2 | 0x4 | 0x1000 | 0x20000 | 0x80000, 8);
      header.writeUInt32LE(size, 12);
      header.writeUInt32LE(size, 16);
      header.writeUInt32LE(mipBuffers[0].length, 20);
      header.writeUInt32LE(mipBuffers.length, 28);
      header.writeUInt32LE(32, 76);
      header.writeUInt32LE(0x4, 80);
      header.write('DXT1', 84, 'ascii');
      header.writeUInt32LE(0x8 | 0x1000 | 0x400000, 108);

      return Buffer.concat([header, ...mipBuffers]);
    } catch {
      return null;
    }
  }

  private applySkyboxToVersion(
    versionDir: string,
    sourcePath: string,
    isFolder: boolean,
    logDetails = false
  ): boolean {
    const skyRoots = [
      path.join('PlatformContent', 'pc', 'textures', 'sky'),
      path.join('content', 'textures', 'sky'),
      path.join('content', 'sky')
    ];

    let sampleSize = 0;
    const faceMapLog: string[] = [];

    const writeFaceTex = (srcFile: string, face: string): boolean => {
      const texBuf = this.convertImageToDxt1Tex(srcFile);
      if (!texBuf) {
        if (logDetails) {
          consoleService.log('error', 'MODS', `Skybox yüzü dönüştürülemedi: ${path.basename(srcFile)}`);
        }
        return false;
      }
      sampleSize = texBuf.length;
      faceMapLog.push(`${face}=${path.basename(srcFile)}`);

      let ok = true;
      for (const rootRel of skyRoots) {
        const relTex = path.join(rootRel, `sky512_${face}.tex`);
        try {
          this.backupIfNeeded(versionDir, relTex);
          const target = path.join(versionDir, relTex);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          if (fs.existsSync(target)) {
            try { fs.chmodSync(target, 0o666); } catch {}
          }
          fs.writeFileSync(target, texBuf);
        } catch (err: any) {
          if (logDetails) {
            consoleService.log('error', 'MODS', `${relTex} yazılamadı (${err?.code || 'HATA'})`);
          }
          ok = false;
        }
      }
      return ok;
    };

    if (!isFolder) {
      if (!fs.existsSync(sourcePath)) return false;
      let allOk = true;
      for (const face of SKYBOX_FACES) {
        if (!writeFaceTex(sourcePath, face)) allOk = false;
      }
      if (allOk && logDetails) {
        consoleService.log(
          'ok',
          'MODS',
          `Skybox tek görselden yazıldı (${sampleSize} B) → ${path.basename(sourcePath)}`
        );
      }
      return allOk;
    }

    const resolved = this.resolveSkyboxImageFolder(sourcePath);
    if (!resolved || resolved.files.length === 0) {
      if (logDetails) {
        consoleService.log(
          'warn',
          'MODS',
          'Skybox klasöründe görsel bulunamadı — 6 PNG dosyasının bulunduğu alt klasörü seç.'
        );
      }
      return false;
    }

    const fallbackFile = path.join(resolved.dir, resolved.files[0]);
    let allOk = true;
    for (const face of SKYBOX_FACES) {
      const matched = this.matchSkyboxFace(resolved.files, face);
      const faceSrc = matched ? path.join(resolved.dir, matched) : fallbackFile;
      if (!writeFaceTex(faceSrc, face)) allOk = false;
    }

    if (allOk && logDetails) {
      consoleService.log(
        'ok',
        'MODS',
        `Skybox 512x512 DXT1 (${sampleSize} B) yazıldı: ${faceMapLog.join(', ')}`
      );
    }
    return allOk;
  }

  private restoreSkyboxInVersion(versionDir: string): void {
    const skyRoots = [
      path.join('PlatformContent', 'pc', 'textures', 'sky'),
      path.join('content', 'textures', 'sky'),
      path.join('content', 'sky')
    ];
    for (const rootRel of skyRoots) {
      for (const face of SKYBOX_FACES) {
        this.restoreBackup(versionDir, path.join(rootRel, `sky512_${face}.tex`));
      }
    }
  }

  private applyFontToFamilies(versionDir: string, fontAssetPath: string): void {
    const familiesDir = path.join(versionDir, 'content', 'fonts', 'families');
    if (!fs.existsSync(familiesDir)) return;
    for (const file of fs.readdirSync(familiesDir)) {
      if (!file.endsWith('.json')) continue;
      this.backupIfNeeded(versionDir, path.join('content', 'fonts', 'families', file));
      const full = path.join(familiesDir, file);
      try {
        const parsed = JSON.parse(fs.readFileSync(full, 'utf-8'));
        if (Array.isArray(parsed.faces)) {
          for (const face of parsed.faces) {
            if (face && typeof face === 'object') face.assetId = fontAssetPath;
          }
          fs.writeFileSync(full, JSON.stringify(parsed, null, 2), 'utf-8');
        }
      } catch {}
    }
  }

  private restoreFontFamilies(versionDir: string): void {
    const backupFamilies = path.join(this.backupDir, 'content', 'fonts', 'families');
    if (fs.existsSync(backupFamilies)) {
      this.copyRecursive(backupFamilies, path.join(versionDir, 'content', 'fonts', 'families'));
    }
    for (const name of ['NexusCustomFont.ttf', 'NexusCustomFont.otf']) {
      const f = path.join(versionDir, 'content', 'fonts', name);
      if (fs.existsSync(f)) {
        try { fs.unlinkSync(f); } catch {}
      }
    }
  }

  private buildPreviewUrl(slot: ModSlotKey, storedPath: string, isFolder?: boolean): string | undefined {
    if (!fs.existsSync(storedPath)) return undefined;
    try {
      let targetFile = storedPath;
      if (isFolder) {
        const resolved = this.resolveSkyboxImageFolder(storedPath);
        if (!resolved) return undefined;
        const pngOrJpg = resolved.files.find((f) => /\.(png|jpg|jpeg)$/i.test(f));
        if (!pngOrJpg) return undefined;
        targetFile = path.join(resolved.dir, pngOrJpg);
      }

      if (fs.statSync(targetFile).size > 5 * 1024 * 1024) return undefined;
      const b64 = fs.readFileSync(targetFile).toString('base64');
      const ext = path.extname(targetFile).toLowerCase();

      if (slot === 'cursor' || slot === 'shiftLock' || slot === 'skybox') {
        const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
        if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
          return `data:${mime};base64,${b64}`;
        }
      }
      if (slot === 'deathSound' || slot === 'jumpSound') {
        const mime = ext === '.mp3' ? 'audio/mpeg' : ext === '.wav' ? 'audio/wav' : 'audio/ogg';
        return `data:${mime};base64,${b64}`;
      }
    } catch {}
    return undefined;
  }

  public getState(): ModStateResponse {
    this.ensureDirs();
    const cfg = this.readConfig();
    const versions = this.findAllRobloxVersions();
    const latest = versions[0] || null;
    const slots: ModStateResponse['slots'] = {};

    (Object.keys(cfg.slots) as ModSlotKey[]).forEach((key) => {
      const rec = cfg.slots[key];
      if (!rec) return;
      const fullPath = path.join(this.filesDir, rec.storedFile);
      if (!fs.existsSync(fullPath)) return;
      slots[key] = { ...rec, previewUrl: this.buildPreviewUrl(key, fullPath, rec.isFolder) };
    });

    return {
      installed: Boolean(latest),
      versionName: latest?.versionName || null,
      splashTheme: cfg.splashTheme,
      language: cfg.language,
      activePackId: cfg.activePackId,
      slots,
      packs: cfg.packs,
      customFolderPath: this.customDir,
      customFileCount: this.countFilesRecursive(this.customDir)
    };
  }

  public setSplashTheme(theme: SplashTheme): ModActionResult {
    const cfg = this.readConfig();
    cfg.splashTheme = this.normalizeSplashTheme(theme);
    this.writeConfig(cfg);
    consoleService.log('ok', 'MODS', `Giriş ekranı teması güncellendi: ${cfg.splashTheme}`);
    return {
      success: true,
      message: `Giriş ekranı kaydedildi: ${cfg.splashTheme}`,
      state: this.getState()
    };
  }

  private getLauncherLogoDataUrl(): string | null {
    const candidates = [
      path.join(__dirname, '..', '..', 'renderer', 'icon.png'),
      path.join(app.getAppPath(), 'dist', 'renderer', 'icon.png'),
      path.join(app.getAppPath(), 'src', 'renderer', 'icon.png')
    ];
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) {
          return `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
        }
      } catch {}
    }
    return null;
  }

  public showLaunchSplash(gameName?: string, overrideTheme?: SplashTheme, autoCloseMs = 8000): void {
    this.ensureDirs();
    const cfg = this.readConfig();
    const theme = overrideTheme ? this.normalizeSplashTheme(overrideTheme) : cfg.splashTheme;
    const isEn = cfg.language === 'en';

    this.closeLaunchSplash();

    const title = String(gameName || 'Roblox').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const logoUrl = this.getLauncherLogoDataUrl();
    const logoHtml = logoUrl
      ? `<img class="logo-img" src="${logoUrl}" alt="Nexus" />`
      : `<div class="logo-fallback">N</div>`;

    const txt = isEn
      ? {
          badgeModern: 'LAUNCHING',
          badgeXmas: 'CHRISTMAS EDITION',
          step1: 'Preparing mods...',
          step2: 'Verifying FastFlags...',
          step3: 'Connecting to game server...',
          stepDone: 'Launching Roblox...',
          c13Title: 'Starting Roblox...',
          c13Sub: `Connecting to ${title}`,
          c13S1: 'Loading client...',
          c13S2: 'Connecting to server...',
          c13Done: 'Launching Roblox...'
        }
      : {
          badgeModern: 'BAŞLATILIYOR',
          badgeXmas: 'CHRISTMAS ÖZEL',
          step1: 'Modlar hazırlanıyor...',
          step2: 'FastFlag ayarları doğrulanıyor...',
          step3: 'Oyun sunucusuna bağlanılıyor...',
          stepDone: 'Roblox başlatılıyor...',
          c13Title: 'Roblox Başlatılıyor...',
          c13Sub: `${title} sunucusuna bağlanılıyor`,
          c13S1: 'İstemci yükleniyor...',
          c13S2: 'Sunucuya bağlanılıyor...',
          c13Done: 'Roblox başlatılıyor...'
        };

    let html = '';

    if (theme === 'classic2013') {
      html = `<!doctype html><html><head><meta charset="utf-8"><style>
        html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#ece9d8;font-family:Tahoma,Segoe UI,sans-serif;}
        body{border:2px solid #808080;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;padding:18px 22px;user-select:none;}
        .top{display:flex;align-items:center;gap:14px;}
        .logo{width:46px;height:46px;background:linear-gradient(180deg,#e52d27,#a3120e);border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#fff;font-size:28px;font-weight:900;border-radius:4px;}
        .txt h1{margin:0;font-size:15px;color:#111;font-weight:700;}
        .txt p{margin:3px 0 0;font-size:11.5px;color:#444;}
        .bar-wrap{height:18px;background:#fff;border:1px solid #7f9db9;padding:2px;box-sizing:border-box;overflow:hidden;}
        .bar{height:100%;width:0%;background:repeating-linear-gradient(90deg,#2ecc40 0 10px,#25a835 10px 12px);transition:width 0.14s linear;}
        .foot{font-size:10.5px;color:#555;display:flex;justify-content:space-between;}
      </style></head><body>
        <div class="top">
          <div class="logo">R</div>
          <div class="txt"><h1>${txt.c13Title}</h1><p>${txt.c13Sub}</p></div>
        </div>
        <div class="bar-wrap"><div id="bar" class="bar"></div></div>
        <div class="foot"><span id="status">${txt.c13S1}</span><span id="pct">0%</span></div>
        <script>
          const bar = document.getElementById('bar');
          const pctEl = document.getElementById('pct');
          const stEl = document.getElementById('status');
          let done = false;
          const start = performance.now();
          function tick(now) {
            if (done) return;
            const t = Math.min(1, (now - start) / 2600);
            const p = Math.round((1 - Math.pow(1 - t, 2.2)) * 90);
            bar.style.width = p + '%';
            pctEl.textContent = p + '%';
            if (p >= 45) stEl.textContent = ${JSON.stringify(txt.c13S2)};
            if (t < 1) requestAnimationFrame(tick);
          }
          window.__nxFinishSplash = () => { done = true; bar.style.width = '100%'; pctEl.textContent = '100%'; stEl.textContent = ${JSON.stringify(txt.c13Done)}; };
          requestAnimationFrame(tick);
        </script>
      </body></html>`;
    } else if (theme === 'christmas') {
      html = `<!doctype html><html><head><meta charset="utf-8"><style>
        html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#080d0b;color:#f8fafc;font-family:'Segoe UI',system-ui,sans-serif;}
        body{
          position:relative;box-sizing:border-box;
          border:1px solid rgba(251,191,36,0.38);
          background:
            radial-gradient(circle at 14% 18%, rgba(220,38,38,0.26), transparent 50%),
            radial-gradient(circle at 86% 84%, rgba(16,185,129,0.22), transparent 52%),
            radial-gradient(circle at 55% 0%, rgba(251,191,36,0.14), transparent 40%),
            #080d0b;
          display:flex;flex-direction:column;justify-content:space-between;
          padding:22px 24px 20px;user-select:none;
        }
        #snow{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;}
        .content{position:relative;z-index:2;display:flex;flex-direction:column;justify-content:space-between;height:100%;}
        .top{display:flex;align-items:center;gap:16px;}
        .logo-wrap{width:56px;height:56px;border-radius:14px;overflow:hidden;flex-shrink:0;background:#0b1310;border:1px solid rgba(251,191,36,0.48);box-shadow:0 0 22px rgba(220,38,38,0.34);display:flex;align-items:center;justify-content:center;}
        .logo-img{width:100%;height:100%;object-fit:cover;display:block;}
        .logo-fallback{font-size:26px;font-weight:900;color:#fbbf24;}
        .meta{min-width:0;flex:1;display:flex;flex-direction:column;gap:4px;}
        .brand-row{display:flex;align-items:center;justify-content:space-between;gap:8px;}
        .brand{font-size:15px;font-weight:800;letter-spacing:0.06em;color:#fffbeb;}
        .badge{font-size:9.5px;font-weight:800;letter-spacing:0.06em;color:#fde68a;background:rgba(220,38,38,0.26);border:1px solid rgba(251,191,36,0.44);padding:2px 9px;border-radius:999px;}
        .game{font-size:12.5px;color:rgba(241,245,249,0.72);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
        .progress-area{display:flex;flex-direction:column;gap:8px;}
        .progress-meta{display:flex;align-items:center;justify-content:space-between;font-size:11.5px;}
        .status{color:rgba(241,245,249,0.76);font-weight:500;}
        .pct{color:#fbbf24;font-weight:700;font-variant-numeric:tabular-nums;}
        .track{width:100%;height:7px;border-radius:999px;background:rgba(255,255,255,0.08);border:1px solid rgba(251,191,36,0.18);overflow:hidden;}
        .fill{height:100%;width:0%;border-radius:999px;background:linear-gradient(90deg,#dc2626 0%,#ef4444 48%,#fbbf24 100%);box-shadow:0 0 14px rgba(251,191,36,0.55);transition:width 0.14s linear;}
      </style></head><body>
        <canvas id="snow" width="440" height="184"></canvas>
        <div class="content">
          <div class="top">
            <div class="logo-wrap">${logoHtml}</div>
            <div class="meta">
              <div class="brand-row"><span class="brand">NEXUS LAUNCHER</span><span class="badge">${txt.badgeXmas}</span></div>
              <span class="game">${title}</span>
            </div>
          </div>
          <div class="progress-area">
            <div class="progress-meta"><span id="status" class="status">${txt.step1}</span><span id="pct" class="pct">0%</span></div>
            <div class="track"><div id="fill" class="fill"></div></div>
          </div>
        </div>
        <script>
          const fill = document.getElementById('fill');
          const pctEl = document.getElementById('pct');
          const statusEl = document.getElementById('status');
          const canvas = document.getElementById('snow');
          const ctx = canvas.getContext('2d');
          const flakes = Array.from({ length: 28 }, () => ({
            x: Math.random() * 440, y: Math.random() * 184, r: 0.9 + Math.random() * 1.7,
            vy: 0.45 + Math.random() * 0.75, vx: (Math.random() - 0.5) * 0.4, p: Math.random() * Math.PI * 2, a: 0.28 + Math.random() * 0.52
          }));
          let done = false;
          let lastDraw = 0;
          const start = performance.now();
          function tick(now) {
            if (!done) {
              const t = Math.min(1, (now - start) / 2600);
              const p = Math.min(90, Math.round((1 - Math.pow(1 - t, 2)) * 90));
              fill.style.width = p + '%';
              pctEl.textContent = p + '%';
              if (p >= 55) statusEl.textContent = ${JSON.stringify(txt.step3)};
              else if (p >= 22) statusEl.textContent = ${JSON.stringify(txt.step2)};
            }
            if (ctx && now - lastDraw >= 33) {
              lastDraw = now;
              ctx.clearRect(0, 0, 440, 184);
              for (const f of flakes) {
                f.p += 0.04; f.y += f.vy; f.x += f.vx + Math.sin(f.p) * 0.22;
                if (f.y > 186) { f.y = -2; f.x = Math.random() * 440; }
                ctx.fillStyle = 'rgba(255, 250, 238, ' + f.a + ')';
                ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
              }
            }
            requestAnimationFrame(tick);
          }
          window.__nxFinishSplash = () => { done = true; fill.style.width = '100%'; pctEl.textContent = '100%'; statusEl.textContent = ${JSON.stringify(txt.stepDone)}; };
          requestAnimationFrame(tick);
        </script>
      </body></html>`;
    } else {
      html = `<!doctype html><html><head><meta charset="utf-8"><style>
        html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#070a13;color:#f3f4f6;font-family:'Segoe UI',system-ui,sans-serif;}
        body{position:relative;box-sizing:border-box;border:1px solid rgba(59,130,246,0.28);background:radial-gradient(circle at 18% 22%, rgba(0,180,255,0.18), transparent 48%),radial-gradient(circle at 88% 85%, rgba(37,99,235,0.14), transparent 50%),#070a13;display:flex;flex-direction:column;justify-content:space-between;padding:22px 24px 20px;user-select:none;}
        #snow{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;}
        .content{position:relative;z-index:2;display:flex;flex-direction:column;justify-content:space-between;height:100%;}
        .top{display:flex;align-items:center;gap:16px;}
        .logo-wrap{width:56px;height:56px;border-radius:14px;overflow:hidden;flex-shrink:0;background:#060a14;border:1px solid rgba(56,189,248,0.32);box-shadow:0 0 24px rgba(0,162,255,0.28);display:flex;align-items:center;justify-content:center;}
        .logo-img{width:100%;height:100%;object-fit:cover;display:block;}
        .logo-fallback{font-size:26px;font-weight:900;color:#38bdf8;}
        .meta{min-width:0;flex:1;display:flex;flex-direction:column;gap:4px;}
        .brand-row{display:flex;align-items:center;justify-content:space-between;gap:8px;}
        .brand{font-size:15px;font-weight:800;letter-spacing:0.06em;color:#ffffff;}
        .badge{font-size:10px;font-weight:700;letter-spacing:0.05em;color:#60a5fa;background:rgba(59,130,246,0.12);border:1px solid rgba(59,130,246,0.28);padding:2px 8px;border-radius:999px;}
        .game{font-size:12.5px;color:rgba(255,255,255,0.62);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
        .progress-area{display:flex;flex-direction:column;gap:8px;}
        .progress-meta{display:flex;align-items:center;justify-content:space-between;font-size:11.5px;}
        .status{color:rgba(255,255,255,0.68);font-weight:500;}
        .pct{color:#38bdf8;font-weight:700;font-variant-numeric:tabular-nums;}
        .track{width:100%;height:7px;border-radius:999px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.05);overflow:hidden;}
        .fill{height:100%;width:0%;border-radius:999px;background:linear-gradient(90deg,#2563eb 0%,#0ea5e9 55%,#38bdf8 100%);box-shadow:0 0 14px rgba(56,189,248,0.65);transition:width 0.14s linear;}
      </style></head><body>
        <canvas id="snow" width="440" height="184"></canvas>
        <div class="content">
          <div class="top">
            <div class="logo-wrap">${logoHtml}</div>
            <div class="meta">
              <div class="brand-row"><span class="brand">NEXUS LAUNCHER</span><span class="badge">${txt.badgeModern}</span></div>
              <span class="game">${title}</span>
            </div>
          </div>
          <div class="progress-area">
            <div class="progress-meta"><span id="status" class="status">${txt.step1}</span><span id="pct" class="pct">0%</span></div>
            <div class="track"><div id="fill" class="fill"></div></div>
          </div>
        </div>
        <script>
          const fill = document.getElementById('fill');
          const pctEl = document.getElementById('pct');
          const statusEl = document.getElementById('status');
          const canvas = document.getElementById('snow');
          const ctx = canvas.getContext('2d');
          const flakes = Array.from({ length: 22 }, () => ({
            x: Math.random() * 440, y: Math.random() * 184, r: 0.8 + Math.random() * 1.5,
            vy: 0.4 + Math.random() * 0.7, vx: (Math.random() - 0.5) * 0.35, p: Math.random() * Math.PI * 2, a: 0.22 + Math.random() * 0.42
          }));
          let done = false;
          let lastDraw = 0;
          const start = performance.now();
          function tick(now) {
            if (!done) {
              const t = Math.min(1, (now - start) / 2600);
              const p = Math.min(90, Math.round((1 - Math.pow(1 - t, 2)) * 90));
              fill.style.width = p + '%';
              pctEl.textContent = p + '%';
              if (p >= 55) statusEl.textContent = ${JSON.stringify(txt.step3)};
              else if (p >= 22) statusEl.textContent = ${JSON.stringify(txt.step2)};
            }
            if (ctx && now - lastDraw >= 33) {
              lastDraw = now;
              ctx.clearRect(0, 0, 440, 184);
              for (const f of flakes) {
                f.p += 0.035; f.y += f.vy; f.x += f.vx + Math.sin(f.p) * 0.2;
                if (f.y > 186) { f.y = -2; f.x = Math.random() * 440; }
                ctx.fillStyle = 'rgba(215, 238, 255, ' + f.a + ')';
                ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
              }
            }
            requestAnimationFrame(tick);
          }
          window.__nxFinishSplash = () => { done = true; fill.style.width = '100%'; pctEl.textContent = '100%'; statusEl.textContent = ${JSON.stringify(txt.stepDone)}; };
          requestAnimationFrame(tick);
        </script>
      </body></html>`;
    }

    const splashHtmlPath = path.join(this.vaultDir, 'splash-preview.html');
    fs.writeFileSync(splashHtmlPath, html, 'utf-8');

    const bgColor =
      theme === 'classic2013' ? '#ece9d8' : theme === 'christmas' ? '#080d0b' : '#070a13';

    this.splashWin = new BrowserWindow({
      width: 440,
      height: theme === 'classic2013' ? 168 : 184,
      title: 'Nexus Launcher',
      icon: path.join(__dirname, '..', '..', 'renderer', 'icon.png'),
      frame: false,
      resizable: false,
      roundedCorners: true,
      center: true,
      alwaysOnTop: true,
      skipTaskbar: false,
      show: true,
      backgroundColor: bgColor,
      webPreferences: { nodeIntegration: false, contextIsolation: true }
    });

    this.splashWin.setAlwaysOnTop(true, 'screen-saver');
    void this.splashWin.loadFile(splashHtmlPath);
    this.splashWin.focus();

    this.splashTimer = setTimeout(() => this.closeLaunchSplash(), autoCloseMs);
  }

  public closeLaunchSplash(): void {
    if (this.splashTimer) {
      clearTimeout(this.splashTimer);
      this.splashTimer = null;
    }
    if (this.splashWin && !this.splashWin.isDestroyed()) {
      this.splashWin.close();
      this.splashWin = null;
    }
  }

  public finishLaunchSplash(success: boolean): void {
    if (!this.splashWin || this.splashWin.isDestroyed()) return;
    if (!success) {
      this.closeLaunchSplash();
      return;
    }
    try {
      void this.splashWin.webContents.executeJavaScript('window.__nxFinishSplash && window.__nxFinishSplash();');
    } catch {}
    if (this.splashTimer) clearTimeout(this.splashTimer);
    this.splashTimer = setTimeout(() => this.closeLaunchSplash(), 220);
  }

  private resolveEffectiveSource(
    cfg: ModConfigFile,
    slot: ModSlotKey
  ): { fullPath: string; isFolder: boolean } | null {
    const activePack = cfg.activePackId ? cfg.packs.find((p) => p.id === cfg.activePackId) : null;
    const packRec = activePack?.slots?.[slot];
    const directRec = cfg.slots?.[slot];

    const packPath = packRec && activePack ? path.join(this.packsDir, activePack.id, packRec.storedFile) : '';
    const directPath = directRec ? path.join(this.filesDir, directRec.storedFile) : '';

    const hasPack = Boolean(packPath && fs.existsSync(packPath));
    const hasDirect = Boolean(directPath && fs.existsSync(directPath));

    if (hasPack && hasDirect) {
      const packTime = Date.parse(packRec!.updatedAt || activePack!.createdAt || '') || 0;
      const directTime = Date.parse(directRec!.updatedAt || '') || 0;
      if (directTime >= packTime) {
        return { fullPath: directPath, isFolder: Boolean(directRec!.isFolder) };
      }
      return { fullPath: packPath, isFolder: Boolean(packRec!.isFolder) };
    }
    if (hasDirect) return { fullPath: directPath, isFolder: Boolean(directRec!.isFolder) };
    if (hasPack) return { fullPath: packPath, isFolder: Boolean(packRec!.isFolder) };
    return null;
  }

  private buildSyncSignature(latestVersionName: string): string {
    let cfgMtime = 0;
    try {
      cfgMtime = fs.statSync(this.configPath).mtimeMs;
    } catch {}
    return `${latestVersionName}|${cfgMtime}|${this.computeFolderSignature(this.customDir)}`;
  }

  public syncModsIfNeeded(): void {
    const versions = this.findAllRobloxVersions();
    if (versions.length === 0) return;
    const sig = this.buildSyncSignature(versions[0].versionName);
    if (sig === this.lastSyncSignature) return;
    const res = this.syncMods();
    if (res.success) this.lastSyncSignature = sig;
  }

  public syncMods(): ModActionResult {
    this.ensureDirs();
    const versions = this.findAllRobloxVersions();
    if (versions.length === 0) {
      consoleService.log('warn', 'MODS', 'Roblox kurulum klasörü bulunamadı (Versions/version-*).');
      return { success: false, message: 'Roblox kurulum klasörü bulunamadı.', state: this.getState() };
    }

    const cfg = this.readConfig();
    const activePack = cfg.activePackId ? cfg.packs.find((p) => p.id === cfg.activePackId) : null;
    let appliedSlots = 0;
    let customAppliedCount = 0;
    let lockedError = false;
    let permissionError = false;
    let codecWarning: string | null = null;

    const deathCheckSrc = this.resolveEffectiveSource(cfg, 'deathSound');
    if (deathCheckSrc) {
      codecWarning = this.inspectDeathSoundCodec(deathCheckSrc.fullPath);
      if (codecWarning) consoleService.log('warn', 'MODS', codecWarning);
    }

    for (const v of versions) {
      const { versionDir } = v;
      const isPrimary = v === versions[0];
      let countForThisVersion = 0;
      let anySkyboxApplied = false;

      const recordErr = (err: any, rel: string) => {
        const code = String(err?.code || '');
        if (code === 'EACCES' || code === 'EPERM') permissionError = true;
        else lockedError = true;
        if (isPrimary) consoleService.log('error', 'MODS', `${rel} yazılamadı (${code || 'HATA'})`);
      };

      const safeCopy = (src: string, rel: string): boolean => {
        try {
          this.backupIfNeeded(versionDir, rel);
          this.forceCopyFile(src, path.join(versionDir, rel));
          return true;
        } catch (err) {
          recordErr(err, rel);
          return false;
        }
      };

      const safeRestore = (rel: string): void => {
        try {
          this.restoreBackup(versionDir, rel);
        } catch (err) {
          recordErr(err, rel);
        }
      };

      // 1. Ölüm Sesi
      const deathSrc = this.resolveEffectiveSource(cfg, 'deathSound');
      const deathTargets = [
        path.join('content', 'sounds', 'uuhhh.wav'),
        path.join('content', 'sounds', 'OOF.ogg'),
        path.join('content', 'sounds', 'ouch.ogg'),
        path.join('content', 'sounds', 'uuhhh.mp3')
      ];
      if (deathSrc) {
        let okAny = false;
        for (const rel of deathTargets) {
          if (
            fs.existsSync(path.join(versionDir, rel)) ||
            rel.endsWith('uuhhh.wav') ||
            rel.endsWith('OOF.ogg') ||
            rel.endsWith('ouch.ogg')
          ) {
            if (safeCopy(deathSrc.fullPath, rel)) okAny = true;
          }
        }
        if (okAny) countForThisVersion++;
      } else {
        for (const rel of deathTargets) safeRestore(rel);
      }

      // 2. Zıplama Sesi
      const jumpSrc = this.resolveEffectiveSource(cfg, 'jumpSound');
      const jumpRel = path.join('content', 'sounds', 'action_jump.mp3');
      if (jumpSrc) {
        if (safeCopy(jumpSrc.fullPath, jumpRel)) countForThisVersion++;
      } else safeRestore(jumpRel);

      // 3. Normal İmleç
      const cursorSrc = this.resolveEffectiveSource(cfg, 'cursor');
      const cursorTargets = [
        path.join('content', 'textures', 'Cursors', 'KeyboardMouse', 'ArrowCursor.png'),
        path.join('content', 'textures', 'Cursors', 'KeyboardMouse', 'ArrowFarCursor.png'),
        path.join('content', 'textures', 'Cursors', 'KeyboardMouse', 'ArrowCursorDecalDrag.png'),
        path.join('content', 'textures', 'ArrowCursor.png'),
        path.join('content', 'textures', 'ArrowFarCursor.png')
      ];
      if (cursorSrc) {
        let okAny = false;
        for (const rel of cursorTargets) {
          if (safeCopy(cursorSrc.fullPath, rel)) okAny = true;
        }
        if (okAny) countForThisVersion++;
      } else {
        for (const rel of cursorTargets) safeRestore(rel);
      }

      // 4. ShiftLock İmleci
      const shiftSrc = this.resolveEffectiveSource(cfg, 'shiftLock');
      const shiftRel = path.join('content', 'textures', 'MouseLockedCursor.png');
      if (shiftSrc) {
        if (safeCopy(shiftSrc.fullPath, shiftRel)) countForThisVersion++;
      } else safeRestore(shiftRel);

      // 5. Yazı Tipi
      const fontSrc = this.resolveEffectiveSource(cfg, 'customFont');
      if (fontSrc) {
        try {
          const ext = path.extname(fontSrc.fullPath).toLowerCase() || '.ttf';
          const fontFileName = `NexusCustomFont${ext}`;
          this.forceCopyFile(fontSrc.fullPath, path.join(versionDir, 'content', 'fonts', fontFileName));
          this.applyFontToFamilies(versionDir, `rbxasset://fonts/${fontFileName}`);
          countForThisVersion++;
        } catch (err) {
          recordErr(err, 'content/fonts');
        }
      } else {
        try {
          this.restoreFontFamilies(versionDir);
        } catch (err) {
          recordErr(err, 'content/fonts');
        }
      }

      // 6. Gökyüzü (10 mipmap katmanlı 512x512 DXT1 .tex)
      const skySrc = this.resolveEffectiveSource(cfg, 'skybox');
      if (skySrc) {
        if (this.applySkyboxToVersion(versionDir, skySrc.fullPath, skySrc.isFolder, isPrimary)) {
          countForThisVersion++;
          anySkyboxApplied = true;
        } else {
          lockedError = true;
        }
      } else {
        try {
          this.restoreSkyboxInVersion(versionDir);
        } catch (err) {
          recordErr(err, 'skybox');
        }
      }

      // 7. Gelişmiş Özel Mod Klasörü (custom-mods) + Aktif Paket Klasörü
      try {
        const r1 = this.applySmartCustomFolder(this.customDir, versionDir, isPrimary);
        let c2 = 0;
        let sky2 = false;
        if (activePack?.hasCustomFolder) {
          const packCustomDir = path.join(this.packsDir, activePack.id, 'custom-folder');
          if (fs.existsSync(packCustomDir)) {
            const r2 = this.applySmartCustomFolder(packCustomDir, versionDir, isPrimary);
            c2 = r2.copied;
            sky2 = r2.appliedSky;
          }
        }
        if (r1.appliedSky || sky2) anySkyboxApplied = true;
        if (isPrimary) customAppliedCount = r1.copied + c2;
      } catch (err) {
        recordErr(err, 'custom-mods');
      }

      if (anySkyboxApplied) {
        this.disableGraySkyFlag(versionDir, isPrimary);
      }

      if (isPrimary) appliedSlots = countForThisVersion;
    }

    if (permissionError) {
      consoleService.log('error', 'MODS', 'Program Files yazma izni reddedildi — Yönetici olarak çalıştır.');
      return {
        success: false,
        message: 'Yazma izni reddedildi (Program Files).',
        state: this.getState()
      };
    }

    if (lockedError) {
      consoleService.log('warn', 'MODS', 'Roblox açık olduğu için bazı dosyalar kilitli.');
      return {
        success: false,
        message: 'Roblox açık olduğu için dosya kilitli.',
        state: this.getState()
      };
    }

    const packNote = activePack ? ` • Paket: ${activePack.name}` : '';
    const customNote = customAppliedCount > 0 ? ` • Özel klasör: ${customAppliedCount} dosya` : '';
    consoleService.log(
      'ok',
      'MODS',
      `Modlar eşitlendi → ${versions[0].versionDir} (${appliedSlots} aktif mod${customNote}${packNote})`
    );
    if (!codecWarning) {
      this.lastSyncSignature = this.buildSyncSignature(versions[0].versionName);
    }
    return {
      success: !codecWarning,
      message: codecWarning || `Uygulandı (${versions[0].versionName})`,
      state: this.getState()
    };
  }

  public async pickModFile(slot: ModSlotKey): Promise<ModActionResult> {
    this.ensureDirs();
    const filterMap: Record<ModSlotKey, { name: string; extensions: string[] }> = {
      deathSound: { name: 'Ses Dosyası (.ogg / .wav)', extensions: ['ogg', 'wav', 'mp3'] },
      jumpSound: { name: 'Ses Dosyası (.mp3 / .ogg / .wav)', extensions: ['mp3', 'ogg', 'wav'] },
      cursor: { name: 'PNG Görsel', extensions: ['png'] },
      shiftLock: { name: 'PNG Görsel', extensions: ['png'] },
      customFont: { name: 'Yazı Tipi (TTF / OTF)', extensions: ['ttf', 'otf'] },
      skybox: { name: 'Gökyüzü Görseli (PNG / JPG / TEX)', extensions: ['png', 'jpg', 'jpeg', 'tex'] }
    };

    const result = await dialog.showOpenDialog({
      title: 'Mod Dosyası Seç',
      properties: ['openFile'],
      filters: [filterMap[slot]]
    });

    if (result.canceled || !result.filePaths[0]) {
      return { success: false, message: 'İptal edildi.', state: this.getState() };
    }

    const pickedPath = result.filePaths[0];
    const ext = path.extname(pickedPath).toLowerCase();
    const storedFile = `${slot}${ext}`;

    const cfg = this.readConfig();
    if (cfg.slots[slot]) {
      this.removePathSafe(path.join(this.filesDir, cfg.slots[slot]!.storedFile));
    }
    fs.copyFileSync(pickedPath, path.join(this.filesDir, storedFile));

    cfg.slots[slot] = {
      fileName: path.basename(pickedPath),
      storedFile,
      isFolder: false,
      updatedAt: new Date().toISOString()
    };
    this.writeConfig(cfg);
    return this.syncMods();
  }

  public async pickSkybox(mode: 'file' | 'folder'): Promise<ModActionResult> {
    this.ensureDirs();
    if (mode === 'file') return this.pickModFile('skybox');

    const result = await dialog.showOpenDialog({
      title: '6 Yüzlü Skybox Klasörü Seç (bk, dn, ft, lf, rt, up)',
      properties: ['openDirectory']
    });

    if (result.canceled || !result.filePaths[0]) {
      return { success: false, message: 'İptal edildi.', state: this.getState() };
    }

    const pickedDir = result.filePaths[0];
    const resolved = this.resolveSkyboxImageFolder(pickedDir);
    if (!resolved || resolved.files.length === 0) {
      return { success: false, message: 'Klasörde gökyüzü görseli bulunamadı.', state: this.getState() };
    }

    const cfg = this.readConfig();
    if (cfg.slots.skybox) {
      this.removePathSafe(path.join(this.filesDir, cfg.slots.skybox.storedFile));
    }

    const storedFolder = 'skybox-folder';
    const destDir = path.join(this.filesDir, storedFolder);
    this.removePathSafe(destDir);
    fs.mkdirSync(destDir, { recursive: true });

    let copied = 0;
    for (const file of resolved.files) {
      try {
        this.forceCopyFile(path.join(resolved.dir, file), path.join(destDir, file));
        copied++;
      } catch {}
    }

    if (copied === 0) {
      return { success: false, message: 'Klasörde gökyüzü dosyası bulunamadı.', state: this.getState() };
    }

    cfg.slots.skybox = {
      fileName: `${path.basename(resolved.dir)} (${copied} dosya)`,
      storedFile: storedFolder,
      isFolder: true,
      updatedAt: new Date().toISOString()
    };
    this.writeConfig(cfg);
    return this.syncMods();
  }

  public async pickPackAsset(
    kind: ModSlotKey | 'skyboxFolder' | 'customFolder' | 'extraFiles'
  ): Promise<{
    canceled: boolean;
    path?: string;
    paths?: Array<{ path: string; fileName: string }>;
    fileName?: string;
    isFolder?: boolean;
    previewUrl?: string;
  }> {
    if (kind === 'extraFiles') {
      const res = await dialog.showOpenDialog({
        title: 'Pakete Ek Dosya Seç',
        properties: ['openFile', 'multiSelections']
      });
      if (res.canceled || res.filePaths.length === 0) return { canceled: true };
      return {
        canceled: false,
        paths: res.filePaths.map((p) => ({ path: p, fileName: path.basename(p) }))
      };
    }

    if (kind === 'skyboxFolder' || kind === 'customFolder') {
      const res = await dialog.showOpenDialog({
        title: kind === 'skyboxFolder' ? 'Skybox Klasörü Seç' : 'Mod Klasörü Seç',
        properties: ['openDirectory']
      });
      if (res.canceled || !res.filePaths[0]) return { canceled: true };
      const picked = res.filePaths[0];
      return {
        canceled: false,
        path: picked,
        fileName: path.basename(picked),
        isFolder: true,
        previewUrl: kind === 'skyboxFolder' ? this.buildPreviewUrl('skybox', picked, true) : undefined
      };
    }

    const filterMap: Record<ModSlotKey, { name: string; extensions: string[] }> = {
      deathSound: { name: 'Ses Dosyası (.ogg / .wav)', extensions: ['ogg', 'wav', 'mp3'] },
      jumpSound: { name: 'Ses Dosyası (.mp3 / .ogg / .wav)', extensions: ['mp3', 'ogg', 'wav'] },
      cursor: { name: 'PNG Görsel', extensions: ['png'] },
      shiftLock: { name: 'PNG Görsel', extensions: ['png'] },
      customFont: { name: 'Yazı Tipi (TTF / OTF)', extensions: ['ttf', 'otf'] },
      skybox: { name: 'Gökyüzü Görseli (PNG / JPG / TEX)', extensions: ['png', 'jpg', 'jpeg', 'tex'] }
    };

    const res = await dialog.showOpenDialog({
      title: 'Paket Dosyası Seç',
      properties: ['openFile'],
      filters: [filterMap[kind]]
    });

    if (res.canceled || !res.filePaths[0]) return { canceled: true };
    const picked = res.filePaths[0];
    return {
      canceled: false,
      path: picked,
      fileName: path.basename(picked),
      isFolder: false,
      previewUrl: this.buildPreviewUrl(kind, picked, false)
    };
  }

  public savePack(input: CreateModPackInput): ModActionResult {
    this.ensureDirs();
    const cleanName = String(input?.name || '').trim();
    if (!cleanName) {
      return { success: false, message: 'Paket adı gerekli.', state: this.getState() };
    }

    const packId = `pack_${Date.now()}`;
    const packRoot = path.join(this.packsDir, packId);
    const packSlotsDir = path.join(packRoot, 'slots');
    fs.mkdirSync(packSlotsDir, { recursive: true });

    const nowIso = new Date().toISOString();
    const savedSlots: Partial<Record<ModSlotKey, ModSlotRecord>> = {};
    const slotKeys: ModSlotKey[] = ['deathSound', 'jumpSound', 'cursor', 'shiftLock', 'customFont', 'skybox'];

    for (const key of slotKeys) {
      const entry = input.slotPaths?.[key];
      if (!entry || !entry.path || !fs.existsSync(entry.path)) continue;

      if (entry.isFolder) {
        const relDir = path.join('slots', `${key}-folder`);
        const destDir = path.join(packRoot, relDir);
        fs.mkdirSync(destDir, { recursive: true });
        const cnt = this.copyRecursive(entry.path, destDir);
        if (cnt > 0) {
          savedSlots[key] = {
            fileName: `${path.basename(entry.path)} (${cnt} dosya)`,
            storedFile: relDir,
            isFolder: true,
            updatedAt: nowIso
          };
        }
      } else {
        const ext = path.extname(entry.path).toLowerCase();
        const relFile = path.join('slots', `${key}${ext}`);
        fs.copyFileSync(entry.path, path.join(packRoot, relFile));
        savedSlots[key] = {
          fileName: path.basename(entry.path),
          storedFile: relFile,
          isFolder: false,
          updatedAt: nowIso
        };
      }
    }

    if (input.transparentShiftLock && !savedSlots.shiftLock) {
      const relFile = path.join('slots', 'shiftLock.png');
      fs.writeFileSync(path.join(packRoot, relFile), Buffer.from(TRANSPARENT_1X1_PNG_BASE64, 'base64'));
      savedSlots.shiftLock = {
        fileName: 'Şeffaf ShiftLock',
        storedFile: relFile,
        isFolder: false,
        updatedAt: nowIso
      };
    }

    let customFolderFileCount = 0;
    const destCustom = path.join(packRoot, 'custom-folder');

    if (input.folderPath && fs.existsSync(input.folderPath)) {
      fs.mkdirSync(destCustom, { recursive: true });
      customFolderFileCount += this.copyRecursive(input.folderPath, destCustom);
    }

    if (Array.isArray(input.extraFilePaths) && input.extraFilePaths.length > 0) {
      fs.mkdirSync(destCustom, { recursive: true });
      for (const filePath of input.extraFilePaths) {
        if (!filePath || !fs.existsSync(filePath)) continue;
        try {
          fs.copyFileSync(filePath, path.join(destCustom, path.basename(filePath)));
          customFolderFileCount += 1;
        } catch {}
      }
    }

    const pack: ModPackRecord = {
      id: packId,
      name: cleanName,
      createdAt: nowIso,
      splashTheme: input.splashTheme ? this.normalizeSplashTheme(input.splashTheme) : undefined,
      slots: savedSlots,
      hasCustomFolder: customFolderFileCount > 0,
      customFolderFileCount
    };

    const cfg = this.readConfig();
    cfg.packs.push(pack);
    cfg.activePackId = pack.id;
    if (pack.splashTheme) cfg.splashTheme = pack.splashTheme;
    this.writeConfig(cfg);

    return this.syncMods();
  }

  public activatePack(packId: string | null): ModActionResult {
    const cfg = this.readConfig();
    if (!packId || cfg.activePackId === packId) {
      cfg.activePackId = null;
      this.writeConfig(cfg);
      return this.syncMods();
    }

    const target = cfg.packs.find((p) => p.id === packId);
    if (!target) {
      return { success: false, message: 'Mod paketi bulunamadı.', state: this.getState() };
    }

    const nowIso = new Date().toISOString();
    for (const k of Object.keys(target.slots || {}) as ModSlotKey[]) {
      if (target.slots[k]) target.slots[k]!.updatedAt = nowIso;
    }

    cfg.activePackId = target.id;
    if (target.splashTheme) cfg.splashTheme = this.normalizeSplashTheme(target.splashTheme);
    this.writeConfig(cfg);
    return this.syncMods();
  }

  public deletePack(packId: string): ModActionResult {
    const cfg = this.readConfig();
    cfg.packs = cfg.packs.filter((p) => p.id !== packId);
    if (cfg.activePackId === packId) cfg.activePackId = null;
    this.writeConfig(cfg);
    this.removePathSafe(path.join(this.packsDir, packId));
    return this.syncMods();
  }

  public applyTransparentShiftLock(): ModActionResult {
    this.ensureDirs();
    const storedFile = 'shiftLock.png';
    fs.writeFileSync(path.join(this.filesDir, storedFile), Buffer.from(TRANSPARENT_1X1_PNG_BASE64, 'base64'));
    const cfg = this.readConfig();
    cfg.slots.shiftLock = {
      fileName: 'Şeffaf (Gizli ShiftLock)',
      storedFile,
      isFolder: false,
      updatedAt: new Date().toISOString()
    };
    this.writeConfig(cfg);
    return this.syncMods();
  }

  public clearSlot(slot: ModSlotKey): ModActionResult {
    this.ensureDirs();
    const cfg = this.readConfig();
    const existing = cfg.slots[slot];
    if (existing) {
      this.removePathSafe(path.join(this.filesDir, existing.storedFile));
      delete cfg.slots[slot];
      this.writeConfig(cfg);
    }
    return this.syncMods();
  }

  public resetAllMods(): ModActionResult {
    this.ensureDirs();
    const cfg = this.readConfig();
    for (const key of Object.keys(cfg.slots) as ModSlotKey[]) {
      const rec = cfg.slots[key];
      if (rec) this.removePathSafe(path.join(this.filesDir, rec.storedFile));
    }
    cfg.slots = {};
    cfg.activePackId = null;
    cfg.splashTheme = 'modern';
    this.writeConfig(cfg);
    consoleService.log('info', 'MODS', 'Tüm modlar sıfırlandı ve yedekler geri yüklendi.');
    return this.syncMods();
  }

  public async openCustomFolder(): Promise<ModActionResult> {
    this.ensureDirs();
    await shell.openPath(this.customDir);
    return this.syncMods();
  }
}

export const modService = new ModService();