import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { spawn } from 'node:child_process';
import { shell } from 'electron';
import { accountService, StoredAccount } from './accountService';
import { RobloxService } from './robloxService';
import { mutexManager } from '../mutexManager';

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface FriendItem {
  id: number;
  username: string;
  displayName: string;
  avatarUrl: string;
  presenceType: 0 | 1 | 2 | 3;
  lastLocation: string;
  placeId: string | null;
  rootPlaceId: string | null;
  universeId: number | null;
  gameId: string | null;
}

export interface FriendRequestItem {
  id: number;
  username: string;
  displayName: string;
  avatarUrl: string;
}

export interface UserSearchResult {
  id: number;
  username: string;
  displayName: string;
  avatarUrl: string;
  status: 'Friends' | 'RequestSent' | 'RequestReceived' | 'NotFriends';
}

export interface FriendActionResult {
  success: boolean;
  message: string;
}

export class FriendsService {
  private robloxService = new RobloxService();
  private httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 12 });

  private async resolveActiveAccount(accountId?: string): Promise<{
    account: StoredAccount | null;
    cookie: string | null;
  }> {
    const accounts = accountService.getAccounts();
    const account = (accountId ? accounts.find((a) => a.id === accountId) : accounts[0]) || accounts[0] || null;
    if (!account) return { account: null, cookie: null };
    const cookie = await accountService.getAccountSecurityCookie(account);
    return { account, cookie };
  }

  private httpRequest(
    urlStr: string,
    method: 'GET' | 'POST' = 'GET',
    cookie?: string | null,
    bodyObj?: unknown,
    csrfToken?: string,
    timeoutMs = 6000,
    useAgent = true
  ): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; data: any }> {
    return new Promise((resolve) => {
      try {
        const url = new URL(urlStr);
        const bodyData = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'User-Agent': CHROME_UA,
          Referer: 'https://www.roblox.com/',
          Origin: 'https://www.roblox.com'
        };

        if (cookie) headers.Cookie = `.ROBLOSECURITY=${cookie}`;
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
            let raw = '';
            res.on('data', (chunk) => (raw += chunk));
            res.on('end', () => {
              let parsed: any = null;
              try {
                parsed = raw ? JSON.parse(raw) : null;
              } catch {}
              resolve({
                status: res.statusCode || 0,
                headers: res.headers,
                data: parsed
              });
            });
          }
        );

        req.on('timeout', () => {
          req.destroy();
          resolve({ status: 0, headers: {}, data: null });
        });
        req.on('error', () => resolve({ status: 0, headers: {}, data: null }));
        if (method === 'POST' && bodyData) req.write(bodyData);
        req.end();
      } catch {
        resolve({ status: 0, headers: {}, data: null });
      }
    });
  }

  private async httpAuthPost(urlStr: string, cookie: string, bodyObj: unknown = {}) {
    const first = await this.httpRequest(urlStr, 'POST', cookie, bodyObj, undefined, 6000, false);
    if (first.status === 403) {
      const tokenHeader = first.headers['x-csrf-token'];
      const csrf = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
      if (csrf) {
        return this.httpRequest(urlStr, 'POST', cookie, bodyObj, csrf, 6000, false);
      }
    }
    return first;
  }

  private async fetchUserProfiles(
    userIds: number[]
  ): Promise<Record<number, { username: string; displayName: string }>> {
    const map: Record<number, { username: string; displayName: string }> = {};
    const unique = Array.from(new Set(userIds.filter((id) => Number.isFinite(id) && id > 0)));
    if (unique.length === 0) return map;

    const chunks: number[][] = [];
    for (let i = 0; i < unique.length; i += 50) {
      chunks.push(unique.slice(i, i + 50));
    }

    await Promise.allSettled(
      chunks.map(async (chunk) => {
        const res = await this.httpRequest(
          'https://users.roblox.com/v1/users',
          'POST',
          null,
          { userIds: chunk, excludeBannedUsers: false },
          undefined,
          5000,
          false
        );
        if (res.data && Array.isArray(res.data.data)) {
          for (const u of res.data.data) {
            if (u?.id) {
              const name = String(u.name || '');
              const displayName = String(u.displayName || name || 'Oyuncu');
              map[Number(u.id)] = { username: name, displayName };
            }
          }
        }
      })
    );

    return map;
  }

  private async fetchHeadshots(userIds: number[]): Promise<Record<number, string>> {
    const map: Record<number, string> = {};
    const unique = Array.from(new Set(userIds.filter((id) => Number.isFinite(id) && id > 0)));
    if (unique.length === 0) return map;

    const chunks: number[][] = [];
    for (let i = 0; i < unique.length; i += 50) {
      chunks.push(unique.slice(i, i + 50));
    }

    await Promise.allSettled(
      chunks.map(async (chunk) => {
        let res = await this.httpRequest(
          `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${chunk.join(',')}&size=150x150&format=Webp&isCircular=false`,
          'GET',
          null,
          undefined,
          undefined,
          4500
        );
        if (!res.data || !Array.isArray(res.data.data) || res.data.data.length === 0) {
          res = await this.httpRequest(
            `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${chunk.join(',')}&size=150x150&format=Png&isCircular=false`,
            'GET',
            null,
            undefined,
            undefined,
            4500
          );
        }
        if (res.data && Array.isArray(res.data.data)) {
          for (const item of res.data.data) {
            if (item?.targetId && item?.imageUrl) {
              map[Number(item.targetId)] = String(item.imageUrl);
            }
          }
        }
      })
    );

    return map;
  }

  private async fetchPresences(userIds: number[], cookie: string): Promise<Record<number, any>> {
    const map: Record<number, any> = {};
    const unique = Array.from(new Set(userIds.filter((id) => Number.isFinite(id) && id > 0)));
    if (unique.length === 0) return map;

    const chunks: number[][] = [];
    for (let i = 0; i < unique.length; i += 50) {
      chunks.push(unique.slice(i, i + 50));
    }

    await Promise.allSettled(
      chunks.map(async (chunk) => {
        const res = await this.httpRequest(
          'https://presence.roblox.com/v1/presence/users',
          'POST',
          cookie,
          { userIds: chunk },
          undefined,
          4500
        );
        if (res.data && Array.isArray(res.data.userPresences)) {
          for (const p of res.data.userPresences) {
            if (p?.userId) {
              map[Number(p.userId)] = p;
            }
          }
        }
      })
    );

    return map;
  }

  public async getFriendsList(accountId?: string): Promise<FriendItem[]> {
    const { account, cookie } = await this.resolveActiveAccount(accountId);
    if (!account || !cookie) return [];

    let userId = Number(account.userId || 0);
    if (!userId) {
      const authRes = await this.httpRequest('https://users.roblox.com/v1/users/authenticated', 'GET', cookie, undefined, undefined, 4500, false);
      userId = Number(authRes.data?.id || 0);
      if (!userId) return [];
    }

    let res = await this.httpRequest(
      `https://friends.roblox.com/v1/users/${userId}/friends`,
      'GET',
      cookie,
      undefined,
      undefined,
      6000,
      false
    );

    if (!res.data || !Array.isArray(res.data.data)) {
      await new Promise((r) => setTimeout(r, 900));
      res = await this.httpRequest(
        `https://friends.roblox.com/v1/users/${userId}/friends`,
        'GET',
        cookie,
        undefined,
        undefined,
        6000,
        false
      );
    }

    const rawFriends: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
    if (rawFriends.length === 0) return [];

    const ids = rawFriends.map((f) => Number(f.id)).filter((id) => id > 0);
    const [profilesRes, avatarsRes, presencesRes] = await Promise.allSettled([
      this.fetchUserProfiles(ids),
      this.fetchHeadshots(ids),
      this.fetchPresences(ids, cookie)
    ]);

    const profiles = profilesRes.status === 'fulfilled' ? profilesRes.value : {};
    const avatars = avatarsRes.status === 'fulfilled' ? avatarsRes.value : {};
    const presences = presencesRes.status === 'fulfilled' ? presencesRes.value : {};

    const items: FriendItem[] = rawFriends.map((f) => {
      const id = Number(f.id);
      const profile = profiles[id];
      const p = presences[id];
      const rawType = Number(p?.userPresenceType ?? 0);
      const presenceType: 0 | 1 | 2 | 3 =
        rawType === 2 ? 2 : rawType === 1 ? 1 : rawType === 3 ? 3 : 0;

      const username = String(profile?.username || f.name || '');
      const displayName = String(profile?.displayName || f.displayName || username || 'Oyuncu');

      return {
        id,
        username,
        displayName,
        avatarUrl: avatars[id] || '',
        presenceType,
        lastLocation: String(p?.lastLocation || (presenceType === 2 ? 'Oyunda' : '')),
        placeId: p?.placeId ? String(p.placeId) : null,
        rootPlaceId: p?.rootPlaceId ? String(p.rootPlaceId) : null,
        universeId: typeof p?.universeId === 'number' ? p.universeId : null,
        gameId: p?.gameId ? String(p.gameId) : null
      };
    });

    const priority: Record<number, number> = { 2: 0, 1: 1, 3: 2, 0: 3 };
    items.sort((a, b) => {
      const diff = (priority[a.presenceType] ?? 3) - (priority[b.presenceType] ?? 3);
      if (diff !== 0) return diff;
      return a.displayName.localeCompare(b.displayName, 'tr');
    });

    return items;
  }

  public async getIncomingRequests(accountId?: string): Promise<FriendRequestItem[]> {
    const { cookie } = await this.resolveActiveAccount(accountId);
    if (!cookie) return [];

    const res = await this.httpRequest(
      'https://friends.roblox.com/v1/my/friends/requests?limit=25&sortOrder=Desc',
      'GET',
      cookie
    );

    const raw: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
    if (raw.length === 0) return [];

    const ids = raw.map((u) => Number(u.id)).filter((id) => id > 0);
    const [profilesRes, avatarsRes] = await Promise.allSettled([
      this.fetchUserProfiles(ids),
      this.fetchHeadshots(ids)
    ]);

    const profiles = profilesRes.status === 'fulfilled' ? profilesRes.value : {};
    const avatars = avatarsRes.status === 'fulfilled' ? avatarsRes.value : {};

    return raw.map((u) => {
      const id = Number(u.id);
      const profile = profiles[id];
      const username = String(profile?.username || u.name || '');
      return {
        id,
        username,
        displayName: String(profile?.displayName || u.displayName || username || 'Oyuncu'),
        avatarUrl: avatars[id] || ''
      };
    });
  }

  public async searchUsers(query: string, accountId?: string): Promise<UserSearchResult[]> {
    const trimmed = String(query || '').trim();
    if (trimmed.length < 2) return [];

    const { account, cookie } = await this.resolveActiveAccount(accountId);
    if (!account || !cookie) return [];

    const [exactRes, searchRes] = await Promise.all([
      this.httpRequest('https://users.roblox.com/v1/usernames/users', 'POST', cookie, {
        usernames: [trimmed],
        excludeBannedUsers: true
      }),
      this.httpRequest(
        `https://users.roblox.com/v1/users/search?keyword=${encodeURIComponent(trimmed)}&limit=10`,
        'GET',
        cookie
      )
    ]);

    const seen = new Set<number>();
    const rawUsers: Array<{ id: number; username: string; displayName: string }> = [];

    const pushUser = (u: any): void => {
      const id = Number(u?.id || 0);
      if (!id || id === account.userId || seen.has(id)) return;
      seen.add(id);
      rawUsers.push({
        id,
        username: String(u.name || ''),
        displayName: String(u.displayName || u.name || 'Oyuncu')
      });
    };

    if (Array.isArray(exactRes.data?.data)) {
      for (const u of exactRes.data.data) pushUser(u);
    }
    if (Array.isArray(searchRes.data?.data)) {
      for (const u of searchRes.data.data) pushUser(u);
    }

    if (rawUsers.length === 0) return [];

    const ids = rawUsers.map((u) => u.id);
    const [avatars, statusRes] = await Promise.all([
      this.fetchHeadshots(ids),
      this.httpRequest(
        `https://friends.roblox.com/v1/users/${account.userId}/friends/statuses?userIds=${ids.join(',')}`,
        'GET',
        cookie
      )
    ]);

    const statusMap: Record<number, UserSearchResult['status']> = {};
    if (Array.isArray(statusRes.data?.data)) {
      for (const s of statusRes.data.data) {
        const st = String(s.status || 'NotFriends');
        if (st === 'Friends' || st === 'RequestSent' || st === 'RequestReceived') {
          statusMap[Number(s.id)] = st;
        } else {
          statusMap[Number(s.id)] = 'NotFriends';
        }
      }
    }

    return rawUsers.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      avatarUrl: avatars[u.id] || '',
      status: statusMap[u.id] || 'NotFriends'
    }));
  }

  public async sendFriendRequest(targetUserId: number, accountId?: string): Promise<FriendActionResult> {
    const { cookie } = await this.resolveActiveAccount(accountId);
    if (!cookie) return { success: false, message: 'Aktif hesap bulunamadı.' };

    const res = await this.httpAuthPost(
      `https://friends.roblox.com/v1/users/${targetUserId}/request-friendship`,
      cookie,
      { friendshipOriginSourceType: 'Unknown' }
    );

    if (res.status >= 200 && res.status < 300) {
      return { success: true, message: 'Arkadaşlık isteği gönderildi.' };
    }
    const errMsg = res.data?.errors?.[0]?.message || 'İstek gönderilemedi (gizlilik ayarı veya limit).';
    return { success: false, message: errMsg };
  }

  public async acceptFriendRequest(targetUserId: number, accountId?: string): Promise<FriendActionResult> {
    const { cookie } = await this.resolveActiveAccount(accountId);
    if (!cookie) return { success: false, message: 'Aktif hesap bulunamadı.' };

    const res = await this.httpAuthPost(
      `https://friends.roblox.com/v1/users/${targetUserId}/accept-friend-request`,
      cookie,
      {}
    );

    if (res.status >= 200 && res.status < 300) {
      return { success: true, message: 'Arkadaşlık isteği kabul edildi.' };
    }
    return { success: false, message: res.data?.errors?.[0]?.message || 'İstek kabul edilemedi.' };
  }

  public async declineFriendRequest(targetUserId: number, accountId?: string): Promise<FriendActionResult> {
    const { cookie } = await this.resolveActiveAccount(accountId);
    if (!cookie) return { success: false, message: 'Aktif hesap bulunamadı.' };

    const res = await this.httpAuthPost(
      `https://friends.roblox.com/v1/users/${targetUserId}/decline-friend-request`,
      cookie,
      {}
    );

    if (res.status >= 200 && res.status < 300) {
      return { success: true, message: 'İstek reddedildi.' };
    }
    return { success: false, message: res.data?.errors?.[0]?.message || 'İstek reddedilemedi.' };
  }

  public async unfriendUser(targetUserId: number, accountId?: string): Promise<FriendActionResult> {
    const { cookie } = await this.resolveActiveAccount(accountId);
    if (!cookie) return { success: false, message: 'Aktif hesap bulunamadı.' };

    const res = await this.httpAuthPost(
      `https://friends.roblox.com/v1/users/${targetUserId}/unfriend`,
      cookie,
      {}
    );

    if (res.status >= 200 && res.status < 300) {
      return { success: true, message: 'Arkadaşlıktan çıkarıldı.' };
    }
    return { success: false, message: res.data?.errors?.[0]?.message || 'Arkadaşlıktan çıkarılamadı.' };
  }

  private async fetchAuthTicket(cookie: string): Promise<string | null> {
    const send = (csrf?: string) =>
      this.httpRequest(
        'https://auth.roblox.com/v1/authentication-ticket',
        'POST',
        cookie,
        {},
        csrf,
        4500,
        false
      );

    for (let attempt = 0; attempt < 2; attempt++) {
      const first = await send();
      const t1 = first.headers['rbx-authentication-ticket'];
      if (t1) return Array.isArray(t1) ? t1[0] : t1;

      const csrfHeader = first.headers['x-csrf-token'];
      const csrf = Array.isArray(csrfHeader) ? csrfHeader[0] : csrfHeader;
      if (csrf) {
        const second = await send(csrf);
        const t2 = second.headers['rbx-authentication-ticket'];
        if (t2) return Array.isArray(t2) ? t2[0] : t2;
      }
    }
    return null;
  }

  public async joinFriend(
    accountId: string,
    friendUserId: number,
    friendName = 'Arkadaşın',
    placeId?: string | null,
    gameId?: string | null
  ): Promise<FriendActionResult> {
    const { account, cookie } = await this.resolveActiveAccount(accountId);
    if (!account || !cookie) {
      return { success: false, message: 'Önce Hesaplar sekmesinden bir hesap seçmelisin.' };
    }

    const latest = this.robloxService.findLatestInstallation();
    if (latest) {
      try {
        this.robloxService.syncSavedFlags();
      } catch {}
    }

    await Promise.race([
      mutexManager.prepareBeforeLaunch().catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 1500))
    ]);

    const ticket = await this.fetchAuthTicket(cookie);
    if (!ticket) {
      return { success: false, message: `${account.username} için oturum bileti alınamadı.` };
    }

    const launchTime = Date.now();
    const trackerId = Math.floor(100000000 + Math.random() * 900000000);

    const rawUrl =
      placeId && gameId
        ? `https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=RequestGameJob&browserTrackerId=${trackerId}&placeId=${encodeURIComponent(placeId)}&gameId=${encodeURIComponent(gameId)}&isPlayTogetherGame=false`
        : `https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=RequestFollowUser&browserTrackerId=${trackerId}&userId=${friendUserId}`;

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
      } catch {
        return { success: false, message: 'Roblox başlatılamadı.' };
      }
    }

    return {
      success: true,
      message: `${friendName} adlı arkadaşının sunucusuna katılınıyor...`
    };
  }
}

export const friendsService = new FriendsService();