import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { app, BrowserWindow, ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/contracts';
import { mutexManager } from '../mutexManager';
import { accountService } from '../services/accountService';
import { RobloxService } from '../services/robloxService';
import { FeatureExtensionHost } from '../services/featureExtensionHost';
import { discordRpcService, RpcConfig } from '../services/discordRpcService';
import { gameActivityWatcher } from '../services/gameActivityWatcher';
import { friendsService } from '../services/friendsService';
import { modService } from '../services/modService';
import { consoleService } from '../services/consoleService';

interface LauncherPrefs {
  killCrashHandler: boolean;
}

const getPrefsPath = (): string => path.join(app.getPath('userData'), 'launcher-prefs.json');

function readLauncherPrefs(): LauncherPrefs {
  try {
    const p = getPrefsPath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      return { killCrashHandler: Boolean(parsed?.killCrashHandler) };
    }
  } catch {}
  return { killCrashHandler: false };
}

function writeLauncherPrefs(partial: Partial<LauncherPrefs>): LauncherPrefs {
  const next: LauncherPrefs = { ...readLauncherPrefs(), ...partial };
  try {
    fs.writeFileSync(getPrefsPath(), JSON.stringify(next, null, 2), 'utf-8');
  } catch {}
  return next;
}

let crashKillTimers: Array<ReturnType<typeof setTimeout>> = [];

function scheduleKillCrashHandler(): void {
  if (!readLauncherPrefs().killCrashHandler) return;

  for (const tm of crashKillTimers) clearTimeout(tm);
  crashKillTimers = [];

  let killed = false;
  const delays = [4000, 9000, 16000];

  for (const delay of delays) {
    const tm = setTimeout(() => {
      if (killed || !readLauncherPrefs().killCrashHandler) return;
      execFile(
        'taskkill',
        ['/F', '/IM', 'RobloxCrashHandler.exe'],
        { windowsHide: true },
        (err) => {
          if (!err && !killed) {
            killed = true;
            consoleService.log('ok', 'FPS', 'RobloxCrashHandler.exe kapatıldı (FPS/RAM optimizasyonu).');
            for (const t of crashKillTimers) clearTimeout(t);
            crashKillTimers = [];
          }
        }
      );
    }, delay);
    crashKillTimers.push(tm);
  }
}

export function registerIpcHandlers(
  getWindow: () => BrowserWindow | null,
  robloxService: RobloxService,
  _extensionHost: FeatureExtensionHost
): void {
  ipcMain.on(IPC_CHANNELS.WINDOW_MINIMIZE, () => {
    getWindow()?.minimize();
  });

  ipcMain.on(IPC_CHANNELS.WINDOW_MAXIMIZE, () => {
    const win = getWindow();
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });

  ipcMain.on(IPC_CHANNELS.WINDOW_CLOSE, () => {
    getWindow()?.close();
  });

  ipcMain.handle(IPC_CHANNELS.ROBLOX_GET_INFO, () => robloxService.getInstallInfo());
  ipcMain.handle(IPC_CHANNELS.ROBLOX_GET_PREFS, () => readLauncherPrefs());
  ipcMain.handle(IPC_CHANNELS.ROBLOX_SET_PREFS, (_event, partial: Partial<LauncherPrefs>) => {
    const updated = writeLauncherPrefs(partial || {});
    consoleService.log(
      'info',
      'FPS',
      `RobloxCrashHandler kapatma ayarı: ${updated.killCrashHandler ? 'AÇIK' : 'KAPALI'}`
    );
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.ROBLOX_LAUNCH, async () => {
    try { modService.syncModsIfNeeded(); } catch {}
    consoleService.log('info', 'LAUNCH', 'Roblox istemcisi başlatılıyor...');
    modService.showLaunchSplash('Roblox');
    const res = await robloxService.launchRoblox();
    modService.finishLaunchSplash(Boolean(res?.success));
    if (res?.success) scheduleKillCrashHandler();
    consoleService.log(res?.success ? 'ok' : 'error', 'LAUNCH', res?.message || 'Tamamlandı');
    return res;
  });

  ipcMain.handle(
    IPC_CHANNELS.ROBLOX_TOGGLE_MUTEX,
    async (_event, enable: boolean) => await mutexManager.toggleMutex(enable)
  );
  ipcMain.handle(IPC_CHANNELS.ROBLOX_GET_FASTFLAGS, () => robloxService.getFastFlags());
  ipcMain.handle(IPC_CHANNELS.ROBLOX_SAVE_FASTFLAGS, (_event, flags: unknown) => {
    if (!flags || typeof flags !== 'object' || Array.isArray(flags)) {
      return { success: false, message: 'Geçersiz FastFlag verisi.' };
    }
    const sanitized: Record<string, string | number | boolean> = {};
    const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
    for (const [k, v] of Object.entries(flags as Record<string, unknown>)) {
      if (!k || forbidden.has(k) || k.length > 128) continue;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        sanitized[k] = v;
      }
    }
    return robloxService.saveFastFlags(sanitized);
  });
  ipcMain.handle(IPC_CHANNELS.ROBLOX_RESET_FASTFLAGS, () => robloxService.resetFastFlags());

  ipcMain.handle(
    IPC_CHANNELS.ACCOUNT_GET_ALL,
    async () => await accountService.getAccountsWithAvatars()
  );
  ipcMain.handle(
    IPC_CHANNELS.ACCOUNT_ADD_LOGIN,
    async (_event, note?: string) => await accountService.addAccountViaLogin(note)
  );
  ipcMain.handle(
    IPC_CHANNELS.ACCOUNT_REMOVE,
    async (_event, accountId: string) => await accountService.removeAccount(accountId)
  );
  ipcMain.handle(
    IPC_CHANNELS.ACCOUNT_LAUNCH,
    async (_event, accountId: string, placeId: string, region?: string) => {
      try { modService.syncModsIfNeeded(); } catch {}
      const isEn = modService.getLanguage() === 'en';
      const label = placeId ? (isEn ? `Experience #${placeId}` : `Oyun #${placeId}`) : 'Roblox';
      consoleService.log('info', 'LAUNCH', `${label} başlatılıyor (Bölge: ${region || 'TR'})...`);
      modService.showLaunchSplash(label);
      const res = await accountService.launchWithAccount(accountId, placeId, region);
      modService.finishLaunchSplash(Boolean(res?.success));
      if (res?.success) scheduleKillCrashHandler();
      consoleService.log(res?.success ? 'ok' : 'error', 'LAUNCH', res?.message || 'Tamamlandı');
      return res;
    }
  );
  ipcMain.handle(
    IPC_CHANNELS.ACCOUNT_GET_HOME_FEED,
    async (_event, accountId?: string) => await accountService.getHomeFeed(accountId)
  );
  ipcMain.handle(
    IPC_CHANNELS.ACCOUNT_SEARCH_GAMES,
    async (_event, query: string, accountId?: string) =>
      await accountService.searchGames(query, accountId)
  );

  ipcMain.handle(IPC_CHANNELS.RPC_GET_CONFIG, () => discordRpcService.getConfig());
  ipcMain.handle(IPC_CHANNELS.RPC_UPDATE_CONFIG, (_event, partial: Partial<RpcConfig>) =>
    discordRpcService.updateConfig(partial)
  );
  ipcMain.handle(IPC_CHANNELS.RPC_GET_STATUS, () => discordRpcService.getStatus());
  ipcMain.handle(IPC_CHANNELS.RPC_TEST_NOTIFICATION, () =>
    gameActivityWatcher.sendTestNotification()
  );
  ipcMain.on(IPC_CHANNELS.RPC_SET_PAGE, (_event, pageId: string) => {
    discordRpcService.setLauncherPage(pageId);
  });

  ipcMain.handle(IPC_CHANNELS.FRIENDS_GET_LIST, (_event, accountId?: string) =>
    friendsService.getFriendsList(accountId)
  );
  ipcMain.handle(IPC_CHANNELS.FRIENDS_GET_REQUESTS, (_event, accountId?: string) =>
    friendsService.getIncomingRequests(accountId)
  );
  ipcMain.handle(IPC_CHANNELS.FRIENDS_SEARCH_USERS, (_event, query: string, accountId?: string) =>
    friendsService.searchUsers(query, accountId)
  );
  ipcMain.handle(
    IPC_CHANNELS.FRIENDS_SEND_REQUEST,
    (_event, targetUserId: number, accountId?: string) =>
      friendsService.sendFriendRequest(targetUserId, accountId)
  );
  ipcMain.handle(
    IPC_CHANNELS.FRIENDS_ACCEPT_REQUEST,
    (_event, targetUserId: number, accountId?: string) =>
      friendsService.acceptFriendRequest(targetUserId, accountId)
  );
  ipcMain.handle(
    IPC_CHANNELS.FRIENDS_DECLINE_REQUEST,
    (_event, targetUserId: number, accountId?: string) =>
      friendsService.declineFriendRequest(targetUserId, accountId)
  );
  ipcMain.handle(
    IPC_CHANNELS.FRIENDS_UNFRIEND,
    (_event, targetUserId: number, accountId?: string) =>
      friendsService.unfriendUser(targetUserId, accountId)
  );
  ipcMain.handle(
    IPC_CHANNELS.FRIENDS_JOIN,
    async (
      _event,
      accountId: string,
      friendUserId: number,
      friendName?: string,
      placeId?: string | null,
      gameId?: string | null
    ) => {
      try { modService.syncModsIfNeeded(); } catch {}
      const isEn = modService.getLanguage() === 'en';
      const label = friendName
        ? isEn
          ? `${friendName}'s Server`
          : `${friendName} sunucusu`
        : 'Roblox';
      consoleService.log('info', 'JOIN', `${label} bağlantısı başlatılıyor...`);
      modService.showLaunchSplash(label);
      const res = await accountService.launchFollowFriend(
        accountId,
        friendUserId,
        friendName,
        placeId,
        gameId
      );
      modService.finishLaunchSplash(Boolean(res?.success));
      if (res?.success) scheduleKillCrashHandler();
      consoleService.log(res?.success ? 'ok' : 'error', 'JOIN', res?.message || 'Tamamlandı');
      return res;
    }
  );
}