import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { app, BrowserWindow, safeStorage, session, shell } from 'electron';
import { mutexManager } from '../mutexManager';
import { RobloxService } from './robloxService';

export interface StoredAccount {
  id: string;
  userId: number;
  username: string;
  displayName: string;
  note: string;
  partition: string;
  addedAt: string;
  avatarUrl?: string;
  recentPlaceIds?: string[];
  encryptedCookie?: string;
}

export interface PublicAccount {
  id: string;
  userId: number;
  username: string;
  displayName: string;
  note: string;
  addedAt: string;
  avatarUrl?: string;
  isEncrypted: boolean;
}

export interface GameCard {
  universeId: number;
  placeId: string;
  name: string;
  playing: number;
  likeRatio: number;
  thumbnailUrl: string;
  remoteThumbnailUrl?: string;
  genre?: string;
}

export interface HomeFeedResult {
  continueGames: GameCard[];
  discoverGames: GameCard[];
}

interface ServerGeoInfo {
  countryCode: string;
  country: string;
  city: string;
}

interface ServerGeoCacheEntry extends ServerGeoInfo {
  expiresAt: number;
}

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ALLOWED_LOGIN_HOSTS = [
  'roblox.com',
  'rbxcdn.com',
  'rbx.com',
  'arkoselabs.com',
  'funcaptcha.com',
  'hcaptcha.com',
  'cloudflare.com',
  'google.com',
  'gstatic.com',
  'recaptcha.net'
];

const DEFAULT_DISCOVER_UNIVERSE_IDS: number[] = [
  994732206, 1686885941, 3808081382, 5750914919, 5203828273,
  66654135, 4777817887, 383310974, 2440500124, 2619619496,
  3634139746, 111958650, 6035872082, 3317771874, 3508322461,
  5361032378, 245662005, 703124385, 65241, 210851291,
  1008451066, 601130232, 47545, 1720936166, 2380077519,
  1511883870, 279565647, 140239261, 1451439645, 3183403065,
  4483381587, 2862098693, 292439477, 1202096104, 1650291138,
  405045802, 110181652, 1359573625, 212154879, 4984400432,
  2316994223, 1550233908, 3150475059, 2655311011, 4093155512,
  5166944221, 3475397644, 164051105, 13058, 113491250
];

const MAX_DISK_CACHE_FILES = 600;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function detectImageExt(buf: Buffer): '.png' | '.jpg' | '.webp' | '.gif' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') return '.gif';
  return null;
}

export class AccountService {
  private robloxService = new RobloxService();
  private httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 32 });

  private imageCacheReady = false;
  private imageCacheDir = '';
  private cachedImageIndex: Record<string, string> = {};
  private inFlightImageDownloads: Record<string, Promise<string> | undefined> = {};
  private inFlightHomeFeeds: Record<string, Promise<HomeFeedResult> | undefined> = {};
  private cachedJoinCsrf = '';
  private cachedAuthCsrf = '';
  private serverGeoCache: Record<string, ServerGeoCacheEntry | undefined> = {};

  private isAllowedLoginUrl(urlStr: string): boolean {
    if (!urlStr || urlStr === 'about:blank') return true;
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      return ALLOWED_LOGIN_HOSTS.some((d) => host === d || host.endsWith('.' + d));
    } catch {
      return false;
    }
  }

  private isOfficialRobloxUrl(parsed: URL): boolean {
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'roblox.com' || host.endsWith('.roblox.com');
  }

  private encryptSecret(raw: string): string | undefined {
    try {
      if (!raw || !safeStorage.isEncryptionAvailable()) return undefined;
      return safeStorage.encryptString(raw).toString('base64');
    } catch {
      return undefined;
    }
  }

  private decryptSecret(encoded?: string): string | null {
    try {
      if (!encoded || !safeStorage.isEncryptionAvailable()) return null;
      return safeStorage.decryptString(Buffer.from(encoded, 'base64'));
    } catch {
      return null;
    }
  }

  private async wipePartition(partition?: string): Promise<void> {
    if (!partition) return;
    try {
      const ses = session.fromPartition(partition);
      await ses.clearStorageData();
      await ses.clearCache();
    } catch {}
  }

  private toPublicAccount(acc: StoredAccount, resolvedAvatarUrl?: string): PublicAccount {
    return {
      id: acc.id,
      userId: acc.userId,
      username: acc.username,
      displayName: acc.displayName,
      note: acc.note,
      addedAt: acc.addedAt,
      avatarUrl: resolvedAvatarUrl ?? acc.avatarUrl ?? '',
      isEncrypted: Boolean(acc.encryptedCookie)
    };
  }

  private ensureImageCache(): void {
    if (this.imageCacheReady) return;
    this.imageCacheDir = path.join(app.getPath('userData'), 'image-cache');
    try {
      fs.mkdirSync(this.imageCacheDir, { recursive: true });
      for (const fileName of fs.readdirSync(this.imageCacheDir)) {
        const full = path.join(this.imageCacheDir, fileName);
        if (fileName.endsWith('.tmp')) {
          try { fs.unlinkSync(full); } catch {}
          continue;
        }
        try {
          const st = fs.statSync(full);
          if (st.size < 128) {
            fs.unlinkSync(full);
            continue;
          }
          // Bozuk / HTML kaydedilmiş eski görselleri başlık kontrolüyle temizle
          const fd = fs.openSync(full, 'r');
          const head = Buffer.alloc(12);
          fs.readSync(fd, head, 0, 12, 0);
          fs.closeSync(fd);
          if (!detectImageExt(head)) {
            fs.unlinkSync(full);
            continue;
          }
          const dotIdx = fileName.lastIndexOf('.');
          if (dotIdx > 0) {
            this.cachedImageIndex[fileName.slice(0, dotIdx)] = full;
          }
        } catch {}
      }
    } catch {}
    this.imageCacheReady = true;
  }

  private getExistingCachedFileUrl(remoteUrl: string): string | null {
    if (!remoteUrl || !remoteUrl.startsWith('http')) return null;
    this.ensureImageCache();
    const hash = this.hashUrl(remoteUrl);
    const existingPath = this.cachedImageIndex[hash];
    if (existingPath && fs.existsSync(existingPath)) {
      return pathToFileURL(existingPath).toString();
    }
    if (existingPath) delete this.cachedImageIndex[hash];
    return null;
  }

  private trimDiskCacheIfNeeded(): void {
    if (Object.keys(this.cachedImageIndex).length <= MAX_DISK_CACHE_FILES) return;
    try {
      const files = fs
        .readdirSync(this.imageCacheDir)
        .filter((name) => !name.endsWith('.tmp'))
        .map((name) => {
          const full = path.join(this.imageCacheDir, name);
          try {
            return { name, full, mtimeMs: fs.statSync(full).mtimeMs };
          } catch {
            return null;
          }
        })
        .filter((f): f is { name: string; full: string; mtimeMs: number } => f !== null)
        .sort((a, b) => a.mtimeMs - b.mtimeMs);

      const removeCount = files.length - Math.floor(MAX_DISK_CACHE_FILES * 0.8);
      for (let i = 0; i < removeCount; i++) {
        const target = files[i];
        try {
          fs.unlinkSync(target.full);
          const dotIdx = target.name.lastIndexOf('.');
          if (dotIdx > 0) delete this.cachedImageIndex[target.name.slice(0, dotIdx)];
        } catch {}
      }
    } catch {}
  }

  private pruneGeoCacheIfNeeded(): void {
    const keys = Object.keys(this.serverGeoCache);
    if (keys.length <= 200) return;
    const now = Date.now();
    for (const k of keys) {
      const entry = this.serverGeoCache[k];
      if (!entry || entry.expiresAt <= now) delete this.serverGeoCache[k];
    }
  }

  private hashUrl(urlStr: string): string {
    return crypto.createHash('sha1').update(urlStr).digest('hex');
  }

  private downloadBuffer(
    urlStr: string,
    redirectsLeft = 3
  ): Promise<{ buffer: Buffer; ext: '.png' | '.jpg' | '.webp' | '.gif' } | null> {
    return new Promise((resolve) => {
      try {
        const parsed = new URL(urlStr);
        const isHttps = parsed.protocol === 'https:';
        const mod = isHttps ? https : http;
        const req = mod.get(
          {
            hostname: parsed.hostname,
            path: parsed.pathname + parsed.search,
            agent: isHttps ? this.httpsAgent : undefined,
            timeout: 7000,
            headers: {
              Accept: 'image/png,image/webp,image/*;q=0.8',
              'User-Agent': CHROME_UA
            }
          },
          (res) => {
            const code = res.statusCode || 0;
            if (code >= 301 && code <= 308 && res.headers.location && redirectsLeft > 0) {
              res.resume();
              const nextUrl = new URL(res.headers.location, urlStr).toString();
              void this.downloadBuffer(nextUrl, redirectsLeft - 1).then(resolve);
              return;
            }
            if (code < 200 || code >= 300) {
              res.resume();
              resolve(null);
              return;
            }
            const chunks: Buffer[] = [];
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('end', () => {
              const buffer = Buffer.concat(chunks);
              if (buffer.length < 128) {
                resolve(null);
                return;
              }
              const ext = detectImageExt(buffer);
              if (!ext) {
                resolve(null);
                return;
              }
              resolve({ buffer, ext });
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

  private async cacheImageToDisk(remoteUrl: string): Promise<string> {
    if (!remoteUrl || !remoteUrl.startsWith('http')) return remoteUrl;
    this.ensureImageCache();
    const hash = this.hashUrl(remoteUrl);
    const existingPath = this.cachedImageIndex[hash];
    if (existingPath && fs.existsSync(existingPath)) {
      return pathToFileURL(existingPath).toString();
    }
    const active = this.inFlightImageDownloads[hash];
    if (active) return active;

    const promise = (async () => {
      try {
        let result = await this.downloadBuffer(remoteUrl);
        if (!result) {
          await sleep(250);
          result = await this.downloadBuffer(remoteUrl);
        }
        if (!result) return remoteUrl;

        const destPath = path.join(this.imageCacheDir, `${hash}${result.ext}`);
        const tmpPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
        await fs.promises.writeFile(tmpPath, result.buffer);
        try {
          await fs.promises.rename(tmpPath, destPath);
        } catch {
          await fs.promises.writeFile(destPath, result.buffer);
          try { await fs.promises.unlink(tmpPath); } catch {}
        }
        this.cachedImageIndex[hash] = destPath;
        this.trimDiskCacheIfNeeded();
        return pathToFileURL(destPath).toString();
      } catch {
        return remoteUrl;
      } finally {
        delete this.inFlightImageDownloads[hash];
      }
    })();

    this.inFlightImageDownloads[hash] = promise;
    return promise;
  }

  private async cacheImageUrlsBatch(
    urls: string[],
    concurrency = 8
  ): Promise<Record<string, string>> {
    const uniqueUrls = Array.from(new Set(urls.filter((u) => Boolean(u && u.startsWith('http')))));
    const resultMap: Record<string, string> = {};
    if (uniqueUrls.length === 0) return resultMap;

    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, uniqueUrls.length) }, async () => {
      while (cursor < uniqueUrls.length) {
        const currentUrl = uniqueUrls[cursor++];
        resultMap[currentUrl] = await this.cacheImageToDisk(currentUrl);
      }
    });
    await Promise.all(workers);
    return resultMap;
  }

  public async warmupCache(): Promise<void> {}

  public getStoragePath(): string {
    return path.join(app.getPath('userData'), 'accounts.json');
  }

  public getAccounts(): StoredAccount[] {
    const filePath = this.getStoragePath();
    if (!fs.existsSync(filePath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  public async getAccountsWithAvatars(): Promise<PublicAccount[]> {
    const accounts = this.getAccounts();
    if (accounts.length === 0) return [];

    let migrated = false;
    if (safeStorage.isEncryptionAvailable()) {
      for (const acc of accounts) {
        if (acc.partition) {
          if (!acc.encryptedCookie) {
            const legacyCookie = await this.readRawCookieFromPartition(acc.partition);
            if (legacyCookie) {
              const encrypted = this.encryptSecret(legacyCookie);
              if (encrypted) acc.encryptedCookie = encrypted;
            }
          }
          await this.wipePartition(acc.partition);
          acc.partition = '';
          migrated = true;
        }
      }
    }

    const missingIds = accounts
      .filter((a) => (!a.avatarUrl || a.avatarUrl.startsWith('file:')) && Number(a.userId) > 0)
      .map((a) => Number(a.userId));

    if (missingIds.length > 0) {
      const avatarMap = await this.fetchAvatarHeadshots(missingIds);
      for (const acc of accounts) {
        const foundUrl = avatarMap[Number(acc.userId)];
        if (foundUrl && acc.avatarUrl !== foundUrl) {
          acc.avatarUrl = foundUrl;
          migrated = true;
        }
      }
    }

    if (migrated) this.saveAccounts(accounts);

    const remoteUrls = accounts.map((a) => a.avatarUrl || '').filter((u) => u.startsWith('http'));
    const localMap = await this.cacheImageUrlsBatch(remoteUrls, 6);

    return accounts.map((acc) =>
      this.toPublicAccount(acc, acc.avatarUrl ? localMap[acc.avatarUrl] || acc.avatarUrl : '')
    );
  }

  public saveAccounts(accounts: StoredAccount[]): void {
    fs.writeFileSync(this.getStoragePath(), JSON.stringify(accounts, null, 2), 'utf-8');
  }

  public recordPlayedPlace(accountId: string, placeId: string): void {
    if (!placeId) return;
    const accounts = this.getAccounts();
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc) return;
    const existing = Array.isArray(acc.recentPlaceIds) ? acc.recentPlaceIds : [];
    acc.recentPlaceIds = [placeId, ...existing.filter((id) => id !== placeId)].slice(0, 14);
    this.saveAccounts(accounts);
  }

  public async removeAccount(accountId: string): Promise<boolean> {
    const accounts = this.getAccounts();
    const target = accounts.find((a) => a.id === accountId);
    if (!target) return false;
    await this.wipePartition(target.partition);
    this.saveAccounts(accounts.filter((a) => a.id !== accountId));
    return true;
  }

  private async readRawCookieFromPartition(partition: string): Promise<string | null> {
    if (!partition) return null;
    try {
      const cookies = await session.fromPartition(partition).cookies.get({ name: '.ROBLOSECURITY' });
      const valid = cookies.find((c) => c.value && c.value.length > 20);
      return valid ? valid.value : null;
    } catch {
      return null;
    }
  }

  public async getAccountSecurityCookie(account: StoredAccount): Promise<string | null> {
    if (account.encryptedCookie) {
      const decrypted = this.decryptSecret(account.encryptedCookie);
      if (decrypted) return decrypted;
    }

    if (account.partition) {
      const legacy = await this.readRawCookieFromPartition(account.partition);
      if (legacy) {
        const encrypted = this.encryptSecret(legacy);
        if (encrypted) {
          const accounts = this.getAccounts();
          const idx = accounts.findIndex((a) => a.id === account.id);
          if (idx >= 0) {
            accounts[idx].encryptedCookie = encrypted;
            accounts[idx].partition = '';
            this.saveAccounts(accounts);
          }
          await this.wipePartition(account.partition);
        }
        return legacy;
      }
    }

    return null;
  }

  public async addAccountViaLogin(
    note = ''
  ): Promise<{ success: boolean; message: string; account?: PublicAccount }> {
    if (!safeStorage.isEncryptionAvailable()) {
      return {
        success: false,
        message: 'Windows DPAPI şifrelemesi kullanılamıyor. Güvenlik nedeniyle hesap kaydedilmedi.'
      };
    }

    const tempId = `acc_${Date.now()}`;
    const partition = `roblox_login_${tempId}`;
    const loginSession = session.fromPartition(partition);
    loginSession.setUserAgent(CHROME_UA);

    await this.wipePartition(partition);

    return new Promise((resolve) => {
      let resolved = false;
      let isChecking = false;

      const cleanupListeners = () => {
        clearInterval(checkInterval);
        loginSession.cookies.removeListener('changed', onCookieChanged);
      };

      const finish = (result: { success: boolean; message: string; account?: PublicAccount }) => {
        if (!resolved) {
          resolved = true;
          cleanupListeners();
          void this.wipePartition(partition);
          resolve(result);
        }
      };

      const loginWin = new BrowserWindow({
        width: 520,
        height: 720,
        title: 'Nexus Launcher - Roblox Giriş',
        icon: path.join(__dirname, '..', '..', 'renderer', 'icon.png'),
        backgroundColor: '#0b0c10',
        autoHideMenuBar: true,
        webPreferences: {
          partition,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          devTools: false
        }
      });

      loginWin.webContents.setUserAgent(CHROME_UA);
      loginWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      loginWin.webContents.on('will-navigate', (event, url) => {
        if (!this.isAllowedLoginUrl(url)) event.preventDefault();
      });
      loginWin.webContents.on('will-redirect', (event, url) => {
        if (!this.isAllowedLoginUrl(url)) event.preventDefault();
      });

      const tryCaptureAccount = async (): Promise<void> => {
        if (resolved || isChecking || loginWin.isDestroyed()) return;
        isChecking = true;
        try {
          const rawCookie = await this.readRawCookieFromPartition(partition);
          if (!rawCookie) return;

          const userInfo = await this.httpJsonRequest(
            'https://users.roblox.com/v1/users/authenticated',
            'GET',
            rawCookie,
            undefined,
            4500,
            false
          );

          if (!userInfo || !userInfo.id || !userInfo.name) return;

          const encryptedCookie = this.encryptSecret(rawCookie);
          await this.wipePartition(partition);

          if (!encryptedCookie) {
            finish({
              success: false,
              message: 'Oturum şifrelenemediği için güvenlik amacıyla iptal edildi.'
            });
            if (!loginWin.isDestroyed()) loginWin.close();
            return;
          }

          const accounts = this.getAccounts();
          const existingIndex = accounts.findIndex((a) => Number(a.userId) === Number(userInfo.id));
          if (existingIndex >= 0 && accounts[existingIndex].partition) {
            await this.wipePartition(accounts[existingIndex].partition);
          }

          const avatarMap = await this.fetchAvatarHeadshots([Number(userInfo.id)]);
          const avatarUrl = avatarMap[Number(userInfo.id)] || '';

          const newAccount: StoredAccount = {
            id: existingIndex >= 0 ? accounts[existingIndex].id : tempId,
            userId: Number(userInfo.id),
            username: String(userInfo.name),
            displayName: String(userInfo.displayName || userInfo.name),
            note: note.trim() || (existingIndex >= 0 ? accounts[existingIndex].note : 'Standart Hesap'),
            partition: '',
            addedAt: new Date().toISOString(),
            avatarUrl,
            encryptedCookie,
            recentPlaceIds: existingIndex >= 0 ? accounts[existingIndex].recentPlaceIds || [] : []
          };

          if (existingIndex >= 0) accounts[existingIndex] = newAccount;
          else accounts.push(newAccount);

          this.saveAccounts(accounts);
          if (avatarUrl) void this.cacheImageToDisk(avatarUrl);

          finish({
            success: true,
            message: `${newAccount.username} DPAPI şifreli kasaya eklendi.`,
            account: this.toPublicAccount(newAccount)
          });

          if (!loginWin.isDestroyed()) loginWin.close();
        } catch {
          // Giriş henüz tamamlanmadı
        } finally {
          isChecking = false;
        }
      };

      const onCookieChanged = (
        _event: Electron.Event,
        cookie: Electron.Cookie,
        _cause: string,
        removed: boolean
      ) => {
        if (!removed && cookie.name === '.ROBLOSECURITY' && cookie.value && cookie.value.length > 20) {
          setTimeout(() => void tryCaptureAccount(), 350);
        }
      };

      loginSession.cookies.on('changed', onCookieChanged);
      const checkInterval = setInterval(() => void tryCaptureAccount(), 1200);

      loginWin.on('closed', () => {
        cleanupListeners();
        if (!resolved) finish({ success: false, message: 'Giriş iptal edildi.' });
      });

      void loginWin.loadURL('https://www.roblox.com/login', { userAgent: CHROME_UA });
    });
  }

  private httpJsonRequest(
    urlStr: string,
    method: 'GET' | 'POST' = 'GET',
    cookie?: string | null,
    bodyObj?: unknown,
    timeoutMs = 6000,
    useAgent = true,
    csrfToken?: string,
    allowCsrfRetry = true,
    retriesLeft = 2
  ): Promise<any> {
    return new Promise((resolve) => {
      try {
        const url = new URL(urlStr);
        const bodyData = bodyObj ? JSON.stringify(bodyObj) : '';
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'User-Agent': CHROME_UA,
          Referer: 'https://www.roblox.com/',
          Origin: 'https://www.roblox.com'
        };
        if (cookie && this.isOfficialRobloxUrl(url)) {
          headers.Cookie = `.ROBLOSECURITY=${cookie}`;
        }
        if (csrfToken) headers['X-CSRF-TOKEN'] = csrfToken;
        if (method === 'POST') {
          headers['Content-Type'] = 'application/json';
          headers['Content-Length'] = Buffer.byteLength(bodyData).toString();
        }

        const req = https.request(
          {
            hostname: url.hostname,
            path: url.pathname + url.search,
            method,
            headers,
            agent: useAgent ? this.httpsAgent : false,
            timeout: timeoutMs
          },
          (res) => {
            const status = res.statusCode || 0;
            const newCsrf = res.headers['x-csrf-token'];
            const csrfVal = Array.isArray(newCsrf) ? newCsrf[0] : newCsrf;

            if (status === 403 && method === 'POST' && allowCsrfRetry && csrfVal) {
              res.resume();
              void this.httpJsonRequest(
                urlStr,
                method,
                cookie,
                bodyObj,
                timeoutMs,
                useAgent,
                csrfVal,
                false,
                retriesLeft
              ).then(resolve);
              return;
            }

            if ((status === 429 || status >= 500) && retriesLeft > 0) {
              res.resume();
              const delay = (3 - retriesLeft) * 400;
              setTimeout(() => {
                void this.httpJsonRequest(
                  urlStr,
                  method,
                  cookie,
                  bodyObj,
                  timeoutMs,
                  useAgent,
                  csrfToken,
                  allowCsrfRetry,
                  retriesLeft - 1
                ).then(resolve);
              }, delay);
              return;
            }

            if (status < 200 || status >= 300) {
              res.resume();
              resolve(null);
              return;
            }

            let raw = '';
            res.on('data', (chunk) => (raw += chunk));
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
        if (method === 'POST' && bodyData) req.write(bodyData);
        req.end();
      } catch {
        resolve(null);
      }
    });
  }

  private async fetchAvatarHeadshots(userIds: number[]): Promise<Record<number, string>> {
    const avatarMap: Record<number, string> = {};
    const uniqueIds = Array.from(new Set(userIds.filter((id) => Number.isFinite(id) && id > 0)));
    if (uniqueIds.length === 0) return avatarMap;

    let res = await this.httpJsonRequest(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${uniqueIds.join(',')}&size=150x150&format=Png&isCircular=false`,
      'GET',
      null,
      undefined,
      4500
    );
    if (!res || !Array.isArray(res.data) || res.data.length === 0) {
      res = await this.httpJsonRequest(
        `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${uniqueIds.join(',')}&size=150x150&format=Webp&isCircular=false`,
        'GET',
        null,
        undefined,
        4500
      );
    }
    if (res && Array.isArray(res.data)) {
      for (const item of res.data) {
        if (item && item.targetId && typeof item.imageUrl === 'string' && item.imageUrl.startsWith('http')) {
          avatarMap[Number(item.targetId)] = item.imageUrl;
        }
      }
    }
    return avatarMap;
  }

  private async placeIdsToUniverseIds(placeIds: string[]): Promise<number[]> {
    const results = await Promise.all(
      placeIds.slice(0, 12).map(async (pid) => {
        const data = await this.httpJsonRequest(
          `https://apis.roblox.com/universes/v1/places/${encodeURIComponent(pid)}/universe`
        );
        return data && typeof data.universeId === 'number' ? data.universeId : null;
      })
    );
    return results.filter((id): id is number => id !== null && id > 0);
  }

  private async fetchGameIconsWithFallback(
    universeIds: number[],
    rootPlaceByUniverse: Record<number, string>
  ): Promise<Record<number, string>> {
    const rawThumbMap: Record<number, string> = {};
    if (universeIds.length === 0) return rawThumbMap;

    const collectFromResponse = (res: any) => {
      if (!res || !Array.isArray(res.data)) return;
      for (const t of res.data) {
        const id = Number(t?.targetId || 0);
        const url = typeof t?.imageUrl === 'string' ? t.imageUrl : '';
        if (id > 0 && url.startsWith('http') && t?.state !== 'Error' && t?.state !== 'Blocked') {
          rawThumbMap[id] = url;
        }
      }
    };

    // 1. Birincil istek (PNG, 256x256, max 100 ID tek istekte -> 429 önlenir)
    const primary = await this.httpJsonRequest(
      `https://thumbnails.roblox.com/v1/games/icons?universeIds=${universeIds.join(',')}&returnPolicy=PlaceHolder&size=256x256&format=Png&isCircular=false`,
      'GET',
      null,
      undefined,
      6500
    );
    collectFromResponse(primary);

    // 2. Pending/eksik kalanlar için kısa bekleme + 150x150 yedek
    let missing = universeIds.filter((id) => !rawThumbMap[id]);
    if (missing.length > 0) {
      await sleep(300);
      const retry = await this.httpJsonRequest(
        `https://thumbnails.roblox.com/v1/games/icons?universeIds=${missing.join(',')}&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false`,
        'GET',
        null,
        undefined,
        6500
      );
      collectFromResponse(retry);
    }

    // 3. Hâlâ eksik olanlar için placeId üzerinden gameicons yedeği
    missing = universeIds.filter((id) => !rawThumbMap[id]);
    if (missing.length > 0) {
      const placeToUniv: Record<string, number> = {};
      const missingPlaceIds: string[] = [];
      for (const uId of missing) {
        const pid = rootPlaceByUniverse[uId];
        if (pid) {
          placeToUniv[pid] = uId;
          missingPlaceIds.push(pid);
        }
      }
      if (missingPlaceIds.length > 0) {
        const placeRes = await this.httpJsonRequest(
          `https://thumbnails.roblox.com/v1/places/gameicons?placeIds=${missingPlaceIds.join(',')}&returnPolicy=PlaceHolder&size=256x256&format=Png&isCircular=false`,
          'GET',
          null,
          undefined,
          6500
        );
        if (placeRes && Array.isArray(placeRes.data)) {
          for (const t of placeRes.data) {
            const uId = placeToUniv[String(t?.targetId || '')];
            const url = typeof t?.imageUrl === 'string' ? t.imageUrl : '';
            if (uId && url.startsWith('http')) {
              rawThumbMap[uId] = url;
            }
          }
        }
      }
    }

    return rawThumbMap;
  }

  private async hydrateUniverseChunk(
    ids: number[],
    awaitDiskCache: boolean
  ): Promise<Record<number, GameCard>> {
    const cardsById: Record<number, GameCard> = {};
    if (ids.length === 0) return cardsById;

    const idsParam = ids.join(',');
    const [gamesRes, votesRes] = await Promise.all([
      this.httpJsonRequest(`https://games.roblox.com/v1/games?universeIds=${idsParam}`),
      this.httpJsonRequest(`https://games.roblox.com/v1/games/votes?universeIds=${idsParam}`)
    ]);

    const votesMap: Record<number, number> = {};
    if (votesRes && Array.isArray(votesRes.data)) {
      for (const v of votesRes.data) {
        const total = Number(v.upVotes || 0) + Number(v.downVotes || 0);
        votesMap[Number(v.id)] = total > 0 ? Math.round((Number(v.upVotes || 0) / total) * 100) : 90;
      }
    }

    const rootPlaceByUniverse: Record<number, string> = {};
    if (gamesRes && Array.isArray(gamesRes.data)) {
      for (const g of gamesRes.data) {
        if (g?.id && g?.rootPlaceId) {
          rootPlaceByUniverse[Number(g.id)] = String(g.rootPlaceId);
        }
      }
    }

    const rawThumbMap = await this.fetchGameIconsWithFallback(ids, rootPlaceByUniverse);
    const remoteUrls = Object.values(rawThumbMap);

    let cachedUrlMap: Record<string, string> = {};
    if (awaitDiskCache) {
      cachedUrlMap = await this.cacheImageUrlsBatch(remoteUrls, 8);
    } else {
      const uncached: string[] = [];
      for (const url of remoteUrls) {
        const existing = this.getExistingCachedFileUrl(url);
        if (existing) cachedUrlMap[url] = existing;
        else uncached.push(url);
      }
      if (uncached.length > 0) void this.cacheImageUrlsBatch(uncached, 6);
    }

    if (gamesRes && Array.isArray(gamesRes.data)) {
      for (const g of gamesRes.data) {
        const uId = Number(g.id);
        const remote = rawThumbMap[uId] || '';
        cardsById[uId] = {
          universeId: uId,
          placeId: String(g.rootPlaceId),
          name: String(g.name || 'Roblox Oyunu'),
          playing: Number(g.playing || 0),
          likeRatio: votesMap[uId] ?? 90,
          thumbnailUrl: remote ? cachedUrlMap[remote] || remote : '',
          remoteThumbnailUrl: remote,
          genre: String(g.genre_l1 || g.genre || 'Genel')
        };
      }
    }
    return cardsById;
  }

  private async hydrateUniverseCards(universeIds: number[], maxCount = 150): Promise<GameCard[]> {
    const uniqueIds = Array.from(new Set(universeIds.filter((id) => Number.isFinite(id) && id > 0))).slice(0, maxCount);
    if (uniqueIds.length === 0) return [];

    // 50'lik parçalar + sıralı işleme: thumbnails.roblox.com 429 rate-limit hatasını tamamen engeller
    const chunks: number[][] = [];
    for (let i = 0; i < uniqueIds.length; i += 50) chunks.push(uniqueIds.slice(i, i + 50));

    const combined: Record<number, GameCard> = {};
    for (let idx = 0; idx < chunks.length; idx++) {
      const chunkObj = await this.hydrateUniverseChunk(chunks[idx], idx === 0);
      Object.assign(combined, chunkObj);
    }

    return uniqueIds.map((id) => combined[id]).filter((c): c is GameCard => Boolean(c));
  }

  private async fetchLiveExploreUniverseIds(cookie?: string | null): Promise<number[]> {
    const sessionId = crypto.randomUUID();
    const collected: number[] = [];
    const sortsRes = await this.httpJsonRequest(
      `https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=${sessionId}`,
      'GET',
      cookie
    );
    if (!sortsRes || !Array.isArray(sortsRes.sorts)) return collected;

    const sortIds: string[] = [];
    for (const sort of sortsRes.sorts) {
      if (Array.isArray(sort.games)) {
        for (const g of sort.games) {
          const uId = Number(g.universeId);
          if (Number.isFinite(uId) && uId > 0) collected.push(uId);
        }
      }
      if (typeof sort.sortId === 'string' && sortIds.length < 10) sortIds.push(sort.sortId);
    }

    if (collected.length < 150 && sortIds.length > 0) {
      const responses = await Promise.all(
        sortIds.map((sortId) =>
          this.httpJsonRequest(
            `https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=${sessionId}&sortId=${encodeURIComponent(sortId)}`,
            'GET',
            cookie
          )
        )
      );
      for (const res of responses) {
        if (res && Array.isArray(res.games)) {
          for (const g of res.games) {
            const uId = Number(g.universeId);
            if (Number.isFinite(uId) && uId > 0) collected.push(uId);
          }
        }
      }
    }
    return collected;
  }

  public async searchGames(query: string, accountId?: string): Promise<GameCard[]> {
    const trimmed = String(query || '').trim();
    if (!trimmed) return [];

    if (/^\d{5,}$/.test(trimmed)) {
      const univIds = await this.placeIdsToUniverseIds([trimmed]);
      if (univIds.length > 0) return this.hydrateUniverseCards(univIds, 4);
    }

    const accounts = this.getAccounts();
    const activeAcc = accountId ? accounts.find((a) => a.id === accountId) : accounts[0];
    const cookie = activeAcc ? await this.getAccountSecurityCookie(activeAcc) : null;

    const omniRes = await this.httpJsonRequest(
      `https://apis.roblox.com/search-api/omni-search?searchQuery=${encodeURIComponent(trimmed)}&pageType=all&sessionId=${crypto.randomUUID()}`,
      'GET',
      cookie
    );

    const foundIds: number[] = [];
    if (omniRes && Array.isArray(omniRes.searchResults)) {
      for (const group of omniRes.searchResults) {
        for (const item of Array.isArray(group.contents) ? group.contents : []) {
          const uId = Number(item.universeId || (item.contentType === 'Game' ? item.contentId : 0));
          if (Number.isFinite(uId) && uId > 0) foundIds.push(uId);
        }
      }
    }

    if (foundIds.length > 0) return this.hydrateUniverseCards(foundIds, 48);
    const fallback = await this.hydrateUniverseCards(DEFAULT_DISCOVER_UNIVERSE_IDS, 50);
    const lower = trimmed.toLowerCase();
    return fallback.filter((g) => g.name.toLowerCase().includes(lower));
  }

  public getHomeFeed(accountId?: string): Promise<HomeFeedResult> {
    const key = accountId || '__default__';
    const existing = this.inFlightHomeFeeds[key];
    if (existing) return existing;
    const task = this.fetchHomeFeedInternal(accountId).finally(() => {
      delete this.inFlightHomeFeeds[key];
    });
    this.inFlightHomeFeeds[key] = task;
    return task;
  }

  private async fetchHomeFeedInternal(accountId?: string): Promise<HomeFeedResult> {
    const accounts = this.getAccounts();
    const activeAcc = accountId ? accounts.find((a) => a.id === accountId) : accounts[0];
    const cookie = activeAcc ? await this.getAccountSecurityCookie(activeAcc) : null;

    const continueIds: number[] = [];
    const discoverIds: number[] = [];

    if (activeAcc && Array.isArray(activeAcc.recentPlaceIds) && activeAcc.recentPlaceIds.length > 0) {
      continueIds.push(...(await this.placeIdsToUniverseIds(activeAcc.recentPlaceIds)));
    }

    const [omni, exploreIds] = await Promise.all([
      cookie
        ? this.httpJsonRequest('https://apis.roblox.com/discovery-api/omni-recommendation', 'POST', cookie, {
            pageType: 'Home',
            sessionId: crypto.randomUUID(),
            supportedTreatmentTypes: ['SortlessGrid']
          })
        : Promise.resolve(null),
      this.fetchLiveExploreUniverseIds(cookie)
    ]);

    if (omni && Array.isArray(omni.sorts)) {
      for (const sort of omni.sorts) {
        const topic = String(sort.topic || '').toLowerCase();
        const ids = (Array.isArray(sort.recommendationList) ? sort.recommendationList : [])
          .map((r: any) => Number(r.contentId))
          .filter((n: number) => Number.isFinite(n) && n > 0);
        if (topic.includes('continue') || topic.includes('recent') || Number(sort.topicId) === 100000003) {
          continueIds.push(...ids);
        } else {
          discoverIds.push(...ids);
        }
      }
    }

    discoverIds.push(...exploreIds, ...DEFAULT_DISCOVER_UNIVERSE_IDS);

    // Tek seferde tekilleştirip çekerek API isteklerini yarıya indir ve 429'u önle
    const uniqueContinue = Array.from(new Set(continueIds.filter((n) => Number.isFinite(n) && n > 0))).slice(0, 14);
    const uniqueDiscover = Array.from(new Set(discoverIds.filter((n) => Number.isFinite(n) && n > 0))).slice(0, 150);
    const allIds = Array.from(new Set([...uniqueContinue, ...uniqueDiscover]));

    const hydratedAll = await this.hydrateUniverseCards(allIds, allIds.length);
    const byId = new Map<number, GameCard>();
    for (const card of hydratedAll) byId.set(card.universeId, card);

    const continueGames = uniqueContinue.map((id) => byId.get(id)).filter((c): c is GameCard => Boolean(c));
    const discoverGames = uniqueDiscover.map((id) => byId.get(id)).filter((c): c is GameCard => Boolean(c));

    return {
      continueGames: continueGames.length > 0 ? continueGames : discoverGames.slice(0, 7),
      discoverGames
    };
  }

  private async fetchAuthTicket(roblosecurity: string): Promise<string | null> {
    const requestTicket = (csrfToken?: string): Promise<{ csrf?: string; ticket?: string }> =>
      new Promise((resolve) => {
        const headers: Record<string, string> = {
          Cookie: `.ROBLOSECURITY=${roblosecurity}`,
          Referer: 'https://www.roblox.com/',
          Origin: 'https://www.roblox.com',
          'User-Agent': CHROME_UA,
          'Content-Type': 'application/json',
          'Content-Length': '2'
        };
        if (csrfToken) headers['X-CSRF-TOKEN'] = csrfToken;

        const req = https.request(
          'https://auth.roblox.com/v1/authentication-ticket',
          { method: 'POST', headers, agent: this.httpsAgent, timeout: 3500 },
          (res) => {
            res.resume();
            const csrf = res.headers['x-csrf-token'];
            const ticket = res.headers['rbx-authentication-ticket'];
            resolve({
              csrf: Array.isArray(csrf) ? csrf[0] : csrf,
              ticket: Array.isArray(ticket) ? ticket[0] : ticket
            });
          }
        );
        req.on('timeout', () => {
          req.destroy();
          resolve({});
        });
        req.on('error', () => resolve({}));
        req.write('{}');
        req.end();
      });

    const first = await requestTicket(this.cachedAuthCsrf || undefined);
    if (first.ticket) return first.ticket;
    if (first.csrf) {
      this.cachedAuthCsrf = first.csrf;
      const second = await requestTicket(first.csrf);
      if (second.ticket) return second.ticket;
    }
    return null;
  }

  private resolveServerIp(
    placeId: string,
    serverId: string,
    cookie: string,
    allowCsrfRetry = true
  ): Promise<string | null> {
    return new Promise((resolve) => {
      try {
        const bodyData = JSON.stringify({
          placeId: Number(placeId),
          isTeleport: false,
          gameId: serverId,
          gameJoinAttemptId: crypto.randomUUID()
        });

        const headers: Record<string, string> = {
          Cookie: `.ROBLOSECURITY=${cookie}`,
          'User-Agent': 'Roblox/WinInet',
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyData).toString(),
          Referer: 'https://www.roblox.com/',
          Origin: 'https://www.roblox.com'
        };
        if (this.cachedJoinCsrf) headers['X-CSRF-TOKEN'] = this.cachedJoinCsrf;

        const req = https.request(
          'https://gamejoin.roblox.com/v1/join-game-instance',
          { method: 'POST', headers, agent: this.httpsAgent, timeout: 1400 },
          (res) => {
            const csrf = res.headers['x-csrf-token'];
            const csrfVal = Array.isArray(csrf) ? csrf[0] : csrf;
            if (res.statusCode === 403 && allowCsrfRetry && csrfVal) {
              res.resume();
              this.cachedJoinCsrf = csrfVal;
              void this.resolveServerIp(placeId, serverId, cookie, false).then(resolve);
              return;
            }

            let raw = '';
            res.on('data', (chunk) => (raw += chunk));
            res.on('end', () => {
              try {
                const data = JSON.parse(raw);
                const ip =
                  data?.joinScript?.UdmuxEndpoints?.[0]?.Address ||
                  data?.joinScript?.MachineAddress ||
                  '';
                resolve(/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) ? ip : null);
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
        req.write(bodyData);
        req.end();
      } catch {
        resolve(null);
      }
    });
  }

  private geolocateIpsBatch(ips: string[]): Promise<Record<string, ServerGeoInfo>> {
    const result: Record<string, ServerGeoInfo> = {};
    const uniqueIps = Array.from(new Set(ips.filter(Boolean))).slice(0, 50);
    if (uniqueIps.length === 0) return Promise.resolve(result);

    return new Promise((resolve) => {
      try {
        const bodyData = JSON.stringify(uniqueIps);
        const req = http.request(
          {
            hostname: 'ip-api.com',
            path: '/batch?fields=status,country,countryCode,city,query',
            method: 'POST',
            timeout: 1500,
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(bodyData).toString()
            }
          },
          (res) => {
            let raw = '';
            res.on('data', (chunk) => (raw += chunk));
            res.on('end', () => {
              try {
                const arr = JSON.parse(raw);
                if (Array.isArray(arr)) {
                  for (const item of arr) {
                    if (item?.status === 'success' && item.query && item.countryCode) {
                      result[String(item.query)] = {
                        countryCode: String(item.countryCode).toUpperCase(),
                        country: String(item.country || item.countryCode),
                        city: String(item.city || '')
                      };
                    }
                  }
                }
              } catch {}
              resolve(result);
            });
          }
        );
        req.on('timeout', () => {
          req.destroy();
          resolve(result);
        });
        req.on('error', () => resolve(result));
        req.write(bodyData);
        req.end();
      } catch {
        resolve(result);
      }
    });
  }

  private async findBestServerForRegion(
    placeId: string,
    region: string,
    cookie?: string | null
  ): Promise<{ serverId: string | null; regionLabel: string }> {
    if (!region || region === 'AUTO' || !cookie) {
      return { serverId: null, regionLabel: 'Otomatik Sunucu' };
    }

    const res = await this.httpJsonRequest(
      `https://games.roblox.com/v1/games/${placeId}/servers/Public?sortOrder=Desc&excludeFullGames=true&limit=100`,
      'GET',
      cookie,
      undefined,
      2400,
      true
    );

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const allOpen: Array<{ id: string; playing: number; maxPlayers: number }> = Array.isArray(res?.data)
      ? res.data.filter(
          (s: any) =>
            s &&
            typeof s.id === 'string' &&
            uuidRegex.test(s.id) &&
            Number(s.maxPlayers || 0) > 0 &&
            Number(s.playing || 0) < Number(s.maxPlayers || 0)
        )
      : [];

    const roomy = allOpen.filter((s) => Number(s.maxPlayers) - Number(s.playing) >= 2);
    const pool = roomy.length > 0 ? roomy : allOpen;
    if (pool.length === 0) {
      return { serverId: null, regionLabel: 'Otomatik Sunucu' };
    }

    const regionChains: Record<string, string[]> = {
      TR: ['TR', 'BG', 'RO', 'GR', 'PL', 'DE', 'AT', 'IT', 'NL', 'FR', 'GB'],
      EU_DE: ['DE', 'PL', 'NL', 'AT', 'FR', 'GB'],
      EU_NL: ['NL', 'DE', 'BE', 'GB', 'FR', 'PL'],
      SA_BR: ['BR', 'CL', 'AR', 'US'],
      US_EAST: ['US', 'CA']
    };

    const countryNamesTr: Record<string, string> = {
      TR: 'Türkiye',
      BG: 'Bulgaristan',
      RO: 'Romanya',
      GR: 'Yunanistan',
      DE: 'Almanya',
      PL: 'Polonya',
      NL: 'Hollanda',
      AT: 'Avusturya',
      IT: 'İtalya',
      FR: 'Fransa',
      GB: 'İngiltere',
      BE: 'Belçika',
      BR: 'Brezilya',
      US: 'ABD',
      CA: 'Kanada',
      SG: 'Singapur',
      JP: 'Japonya'
    };

    const chain = regionChains[region] || ['DE', 'NL', 'PL', 'FR', 'GB'];
    const fastStopCodes = new Set(
      region === 'TR' ? ['TR', 'BG', 'RO', 'GR', 'PL', 'DE', 'NL'] : [chain[0], chain[1]].filter(Boolean)
    );

    const sampleCount = Math.min(12, pool.length);
    const sampled: Array<{ id: string }> = [];
    const step = pool.length / sampleCount;
    for (let i = 0; i < sampleCount; i++) {
      sampled.push(pool[Math.floor(i * step)]);
    }

    const resolvedServers: Array<{ id: string; countryCode: string; country: string; city: string }> = [];
    const now = Date.now();
    this.pruneGeoCacheIfNeeded();

    const probeWave = async (wave: Array<{ id: string }>) => {
      const toProbe: Array<{ id: string }> = [];
      for (const s of wave) {
        const cached = this.serverGeoCache[s.id];
        if (cached && cached.expiresAt > now) {
          resolvedServers.push({ id: s.id, ...cached });
        } else {
          toProbe.push(s);
        }
      }
      if (toProbe.length === 0) return;

      let ips: Array<string | null> = [];
      if (!this.cachedJoinCsrf) {
        const firstIp = await this.resolveServerIp(placeId, toProbe[0].id, cookie);
        const restIps = await Promise.all(
          toProbe.slice(1).map((s) => this.resolveServerIp(placeId, s.id, cookie))
        );
        ips = [firstIp, ...restIps];
      } else {
        ips = await Promise.all(toProbe.map((s) => this.resolveServerIp(placeId, s.id, cookie)));
      }

      const pairs = toProbe
        .map((s, idx) => ({ id: s.id, ip: ips[idx] }))
        .filter((p): p is { id: string; ip: string } => Boolean(p.ip));

      const geoMap = await this.geolocateIpsBatch(pairs.map((p) => p.ip));
      for (const p of pairs) {
        const geo = geoMap[p.ip];
        if (geo) {
          this.serverGeoCache[p.id] = { ...geo, expiresAt: Date.now() + 5 * 60 * 1000 };
          resolvedServers.push({ id: p.id, ...geo });
        }
      }
    };

    for (let offset = 0; offset < sampled.length; offset += 6) {
      await probeWave(sampled.slice(offset, offset + 6));
      if (resolvedServers.some((s) => fastStopCodes.has(s.countryCode))) {
        break;
      }
    }

    for (let i = 0; i < chain.length; i++) {
      const code = chain[i];
      const match = resolvedServers.find((s) => s.countryCode === code);
      if (match) {
        const trName = countryNamesTr[match.countryCode] || match.country;
        const cityPart = match.city ? ` / ${match.city}` : '';
        const fallbackNote = i > 0 ? ' (En Yakın)' : '';
        return { serverId: match.id, regionLabel: `${trName}${cityPart}${fallbackNote}` };
      }
    }

    return { serverId: null, regionLabel: 'Otomatik Sunucu' };
  }

  public async launchWithAccount(
    accountId: string,
    placeId: string,
    region = 'TR'
  ): Promise<{ success: boolean; message: string }> {
    const accounts = this.getAccounts();
    const account = accounts.find((a) => a.id === accountId) || accounts[0];
    if (!account) {
      return { success: false, message: 'Önce Hesaplar sekmesinden bir Roblox hesabı eklemelisin.' };
    }

    const cookieValue = await this.getAccountSecurityCookie(account);
    if (!cookieValue) {
      return {
        success: false,
        message: `${account.username} oturumu süresi dolmuş. Hesabı silip tekrar ekleyin.`
      };
    }

    const latest = this.robloxService.findLatestInstallation();
    if (latest) {
      try {
        this.robloxService.syncSavedFlags();
      } catch {}
    }

    const cleanPlaceId = placeId ? placeId.replace(/\D/g, '') : '';

    const [, ticket, bestServer] = await Promise.all([
      Promise.race([
        mutexManager.prepareBeforeLaunch().catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, 900))
      ]),
      this.fetchAuthTicket(cookieValue),
      cleanPlaceId.length > 0
        ? this.findBestServerForRegion(cleanPlaceId, region, cookieValue)
        : Promise.resolve({ serverId: null, regionLabel: '' })
    ]);

    if (!ticket) {
      return {
        success: false,
        message: `${account.username} için bilet alınamadı. Oturum düşmüş olabilir, hesabı yeniden ekleyin.`
      };
    }

    const launchTime = Date.now();
    const trackerId = Math.floor(100000000 + Math.random() * 900000000);
    let protocolArg = '';
    let serverNote = '';

    if (cleanPlaceId.length > 0) {
      this.recordPlayedPlace(account.id, cleanPlaceId);
      let rawUrl = `https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=RequestGame&browserTrackerId=${trackerId}&placeId=${cleanPlaceId}&isPlayTogetherGame=false`;
      if (bestServer.serverId) {
        rawUrl = `https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=RequestGameJob&browserTrackerId=${trackerId}&placeId=${cleanPlaceId}&gameId=${bestServer.serverId}&isPlayTogetherGame=false`;
        serverNote = ` • [${bestServer.regionLabel}]`;
      }
      protocolArg = `roblox-player:1+launchmode:play+gameinfo:${ticket}+launchtime:${launchTime}+placelauncherurl:${encodeURIComponent(rawUrl)}+browsertrackerid:${trackerId}+robloxLocale:en_us+gameLocale:en_us+channel:+LaunchExp:InApp`;
    } else {
      protocolArg = `roblox-player:1+launchmode:app+gameinfo:${ticket}+launchtime:${launchTime}+browsertrackerid:${trackerId}+robloxLocale:en_us+gameLocale:en_us+channel:+LaunchExp:InApp`;
    }

    let launched = false;
    if (latest && fs.existsSync(latest.executablePath)) {
      try {
        const child = spawn(latest.executablePath, [protocolArg], {
          cwd: path.dirname(latest.executablePath),
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        });
        child.unref();
        launched = true;
      } catch {
        launched = false;
      }
    }

    if (!launched) {
      try {
        await shell.openExternal(protocolArg);
        launched = true;
      } catch {
        return { success: false, message: 'Roblox başlatılamadı. Roblox kurulumunu kontrol edin.' };
      }
    }

    return {
      success: true,
      message: `${account.username} hesabıyla ${cleanPlaceId.length > 0 ? 'oyuna bağlanılıyor' : 'uygulama başlatıldı'}${serverNote}`
    };
  }

  public async launchFollowFriend(
    accountId: string,
    friendUserId: number,
    friendName?: string,
    placeId?: string | null,
    gameId?: string | null
  ): Promise<{ success: boolean; message: string }> {
    const accounts = this.getAccounts();
    const account = accounts.find((a) => a.id === accountId) || accounts[0];
    if (!account) {
      return { success: false, message: 'Önce Hesaplar sekmesinden bir Roblox hesabı eklemelisin.' };
    }

    const cookieValue = await this.getAccountSecurityCookie(account);
    if (!cookieValue) {
      return {
        success: false,
        message: `${account.username} oturumu süresi dolmuş. Hesabı silip tekrar ekleyin.`
      };
    }

    const latest = this.robloxService.findLatestInstallation();
    if (latest) {
      try {
        this.robloxService.syncSavedFlags();
      } catch {}
    }

    const [, ticket] = await Promise.all([
      Promise.race([
        mutexManager.prepareBeforeLaunch().catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, 900))
      ]),
      this.fetchAuthTicket(cookieValue)
    ]);

    if (!ticket) {
      return {
        success: false,
        message: `${account.username} için bilet alınamadı. Hesabı yeniden ekleyin.`
      };
    }

    const launchTime = Date.now();
    const trackerId = Math.floor(100000000 + Math.random() * 900000000);
    const cleanPlaceId = placeId ? String(placeId).replace(/\D/g, '') : '';
    const cleanGameId = gameId ? String(gameId).trim() : '';

    if (cleanPlaceId.length > 0) {
      this.recordPlayedPlace(account.id, cleanPlaceId);
    }

    const rawUrl =
      cleanPlaceId.length > 0 && cleanGameId.length > 10
        ? `https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=RequestGameJob&browserTrackerId=${trackerId}&placeId=${cleanPlaceId}&gameId=${encodeURIComponent(cleanGameId)}&isPlayTogetherGame=false`
        : `https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=RequestFollowUser&browserTrackerId=${trackerId}&userId=${Number(friendUserId)}&isPlayTogetherGame=false`;

    const protocolArg = `roblox-player:1+launchmode:play+gameinfo:${ticket}+launchtime:${launchTime}+placelauncherurl:${encodeURIComponent(rawUrl)}+browsertrackerid:${trackerId}+robloxLocale:en_us+gameLocale:en_us+channel:+LaunchExp:InApp`;

    let launched = false;
    if (latest && fs.existsSync(latest.executablePath)) {
      try {
        const child = spawn(latest.executablePath, [protocolArg], {
          cwd: path.dirname(latest.executablePath),
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        });
        child.unref();
        launched = true;
      } catch {
        launched = false;
      }
    }

    if (!launched) {
      try {
        await shell.openExternal(protocolArg);
        launched = true;
      } catch {
        return { success: false, message: 'Roblox başlatılamadı. Roblox kurulumunu kontrol edin.' };
      }
    }

    return {
      success: true,
      message: `${friendName || 'Arkadaşının'} sunucusuna bağlanılıyor...`
    };
  }
}

export const accountService = new AccountService();