export interface RobloxInstallInfo {
  installed: boolean;
  versionName: string | null;
  executablePath: string | null;
  versionsDirectory: string;
  updatedAt: string | null;
}

export interface LaunchResult {
  success: boolean;
  method: 'executable' | 'protocol' | 'none';
  message: string;
  versionName?: string;
  executablePath?: string;
}

export const IPC_CHANNELS = {
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',

  ROBLOX_GET_INFO: 'roblox:get-info',
  ROBLOX_LAUNCH: 'roblox:launch',
  ROBLOX_TOGGLE_MUTEX: 'roblox:toggle-mutex',
  ROBLOX_GET_FASTFLAGS: 'roblox:get-fastflags',
  ROBLOX_SAVE_FASTFLAGS: 'roblox:save-fastflags',
  ROBLOX_RESET_FASTFLAGS: 'roblox:reset-fastflags',

  ACCOUNT_GET_ALL: 'account:get-all',
  ACCOUNT_ADD_LOGIN: 'account:add-login',
  ACCOUNT_REMOVE: 'account:remove',
  ACCOUNT_LAUNCH: 'account:launch',
  ACCOUNT_GET_HOME_FEED: 'account:get-home-feed',
  ACCOUNT_SEARCH_GAMES: 'account:search-games',

  RPC_GET_CONFIG: 'rpc:get-config',
  RPC_UPDATE_CONFIG: 'rpc:update-config',
  RPC_GET_STATUS: 'rpc:get-status',
  RPC_TEST_NOTIFICATION: 'rpc:test-notification',
  RPC_SET_PAGE: 'rpc:set-page',

  FRIENDS_GET_LIST: 'friends:get-list',
  FRIENDS_GET_REQUESTS: 'friends:get-requests',
  FRIENDS_SEARCH_USERS: 'friends:search-users',
  FRIENDS_SEND_REQUEST: 'friends:send-request',
  FRIENDS_ACCEPT_REQUEST: 'friends:accept-request',
  FRIENDS_DECLINE_REQUEST: 'friends:decline-request',
  FRIENDS_UNFRIEND: 'friends:unfriend',
  FRIENDS_JOIN: 'friends:join',
  MODS_GET_STATE: 'mods:get-state',
  MODS_PICK_FILE: 'mods:pick-file',
  MODS_PICK_SKYBOX: 'mods:pick-skybox',
  MODS_CLEAR_SLOT: 'mods:clear-slot',
  MODS_APPLY_TRANSPARENT_SHIFTLOCK: 'mods:apply-transparent-shiftlock',
  MODS_SET_SPLASH_THEME: 'mods:set-splash-theme',
  MODS_PREVIEW_SPLASH: 'mods:preview-splash',
  MODS_PICK_PACK_ASSET: 'mods:pick-pack-asset',
  MODS_SAVE_PACK: 'mods:save-pack',
  MODS_ACTIVATE_PACK: 'mods:activate-pack',
  MODS_DELETE_PACK: 'mods:delete-pack',
  MODS_OPEN_CUSTOM_FOLDER: 'mods:open-custom-folder',
  MODS_RESET_ALL: 'mods:reset-all',
  UPDATE_CHECK: 'update:check',
  UPDATE_STATUS: 'update:status',
  UPDATE_RESTART_NOW: 'update:restart-now',
  MODS_SET_LANGUAGE: 'mods:set-language',
  CONSOLE_GET_LOGS: 'console:get-logs',
  CONSOLE_CLEAR: 'console:clear',
  CONSOLE_LOG_EVENT: 'console:log-event',
  CONSOLE_OPEN_ROBLOX_LOGS: 'console:open-roblox-logs',
  CONSOLE_SCAN_CRASH: 'console:scan-crash',
  ROBLOX_GET_PREFS: 'roblox:get-prefs',
  ROBLOX_SET_PREFS: 'roblox:set-prefs',
} as const; 