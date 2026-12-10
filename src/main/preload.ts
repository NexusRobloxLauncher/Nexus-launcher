import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/contracts';

contextBridge.exposeInMainWorld('launcherAPI', {
  window: {
    minimize: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_MINIMIZE),
    maximize: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_MAXIMIZE),
    close: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_CLOSE)
  },
  roblox: {
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.ROBLOX_GET_INFO),
    launch: () => ipcRenderer.invoke(IPC_CHANNELS.ROBLOX_LAUNCH),
    toggleMutex: (enable: boolean) => ipcRenderer.invoke(IPC_CHANNELS.ROBLOX_TOGGLE_MUTEX, enable),
    getFastFlags: () => ipcRenderer.invoke(IPC_CHANNELS.ROBLOX_GET_FASTFLAGS),
    saveFastFlags: (flags: unknown) => ipcRenderer.invoke(IPC_CHANNELS.ROBLOX_SAVE_FASTFLAGS, flags),
    resetFastFlags: () => ipcRenderer.invoke(IPC_CHANNELS.ROBLOX_RESET_FASTFLAGS),
    getPrefs: () => ipcRenderer.invoke(IPC_CHANNELS.ROBLOX_GET_PREFS),
    setPrefs: (partial: unknown) => ipcRenderer.invoke(IPC_CHANNELS.ROBLOX_SET_PREFS, partial)
  },
  accounts: {
    getAll: () => ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_GET_ALL),
    addViaLogin: (note?: string) => ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_ADD_LOGIN, note),
    remove: (accountId: string) => ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_REMOVE, accountId),
    launch: (accountId: string, placeId: string, region?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_LAUNCH, accountId, placeId, region),
    getHomeFeed: (accountId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_GET_HOME_FEED, accountId),
    searchGames: (query: string, accountId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_SEARCH_GAMES, query, accountId)
  },
  rpc: {
    getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.RPC_GET_CONFIG),
    updateConfig: (partial: unknown) => ipcRenderer.invoke(IPC_CHANNELS.RPC_UPDATE_CONFIG, partial),
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.RPC_GET_STATUS),
    testNotification: () => ipcRenderer.invoke(IPC_CHANNELS.RPC_TEST_NOTIFICATION),
    setPage: (pageId: string) => ipcRenderer.send(IPC_CHANNELS.RPC_SET_PAGE, pageId)
  },
  friends: {
    getList: (accountId?: string) => ipcRenderer.invoke(IPC_CHANNELS.FRIENDS_GET_LIST, accountId),
    getRequests: (accountId?: string) => ipcRenderer.invoke(IPC_CHANNELS.FRIENDS_GET_REQUESTS, accountId),
    searchUsers: (query: string, accountId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FRIENDS_SEARCH_USERS, query, accountId),
    sendRequest: (targetUserId: number, accountId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FRIENDS_SEND_REQUEST, targetUserId, accountId),
    acceptRequest: (targetUserId: number, accountId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FRIENDS_ACCEPT_REQUEST, targetUserId, accountId),
    declineRequest: (targetUserId: number, accountId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FRIENDS_DECLINE_REQUEST, targetUserId, accountId),
    unfriend: (targetUserId: number, accountId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FRIENDS_UNFRIEND, targetUserId, accountId),
    join: (
      accountId: string,
      friendUserId: number,
      friendName?: string,
      placeId?: string | null,
      gameId?: string | null
    ) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.FRIENDS_JOIN,
        accountId,
        friendUserId,
        friendName,
        placeId,
        gameId
      )
  },
  mods: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.MODS_GET_STATE),
    pickFile: (slot: string) => ipcRenderer.invoke(IPC_CHANNELS.MODS_PICK_FILE, slot),
    pickSkybox: (mode: 'file' | 'folder') => ipcRenderer.invoke(IPC_CHANNELS.MODS_PICK_SKYBOX, mode),
    clearSlot: (slot: string) => ipcRenderer.invoke(IPC_CHANNELS.MODS_CLEAR_SLOT, slot),
    applyTransparentShiftLock: () =>
      ipcRenderer.invoke(IPC_CHANNELS.MODS_APPLY_TRANSPARENT_SHIFTLOCK),
    setSplashTheme: (theme: string) => ipcRenderer.invoke(IPC_CHANNELS.MODS_SET_SPLASH_THEME, theme),
    setLanguage: (lang: 'tr' | 'en') => ipcRenderer.invoke(IPC_CHANNELS.MODS_SET_LANGUAGE, lang),
    previewSplash: (theme?: string) => ipcRenderer.invoke(IPC_CHANNELS.MODS_PREVIEW_SPLASH, theme),
    pickPackAsset: (kind: string) => ipcRenderer.invoke(IPC_CHANNELS.MODS_PICK_PACK_ASSET, kind),
    savePack: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.MODS_SAVE_PACK, input),
    activatePack: (packId: string | null) => ipcRenderer.invoke(IPC_CHANNELS.MODS_ACTIVATE_PACK, packId),
    deletePack: (packId: string) => ipcRenderer.invoke(IPC_CHANNELS.MODS_DELETE_PACK, packId),
    openCustomFolder: () => ipcRenderer.invoke(IPC_CHANNELS.MODS_OPEN_CUSTOM_FOLDER),
    resetAll: () => ipcRenderer.invoke(IPC_CHANNELS.MODS_RESET_ALL)
  },
  console: {
    getLogs: () => ipcRenderer.invoke(IPC_CHANNELS.CONSOLE_GET_LOGS),
    clear: () => ipcRenderer.invoke(IPC_CHANNELS.CONSOLE_CLEAR),
    openRobloxLogs: () => ipcRenderer.invoke(IPC_CHANNELS.CONSOLE_OPEN_ROBLOX_LOGS),
    scanCrash: () => ipcRenderer.invoke(IPC_CHANNELS.CONSOLE_SCAN_CRASH),
    onLog: (cb: (entry: unknown) => void) => {
      const listener = (_e: unknown, data: unknown) => cb(data);
      ipcRenderer.on(IPC_CHANNELS.CONSOLE_LOG_EVENT, listener);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.CONSOLE_LOG_EVENT, listener);
    }
  },
  updater: {
    check: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),
    restartNow: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_RESTART_NOW),
    onStatus: (cb: (payload: unknown) => void) => {
      ipcRenderer.on(IPC_CHANNELS.UPDATE_STATUS, (_e, data) => cb(data));
    }
  }
});