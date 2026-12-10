import path from 'node:path';
import { app, BrowserWindow, ipcMain } from 'electron';
import { IPC_CHANNELS } from '../shared/contracts';
import { registerIpcHandlers } from './ipc/registerHandlers';
import { RobloxService } from './services/robloxService';
import { FeatureExtensionHost } from './services/featureExtensionHost';
import { accountService } from './services/accountService';
import { discordRpcService } from './services/discordRpcService';
import { gameActivityWatcher } from './services/gameActivityWatcher';
import { AppLanguage, CreateModPackInput, modService, ModSlotKey, SplashTheme } from './services/modService';
import { updateService } from './services/updateService';
import { consoleService } from './services/consoleService';

app.setAppUserModelId('Nexus Launcher');
app.setName('Nexus Launcher');

app.commandLine.appendSwitch('js-flags', '--max-old-space-size=160');
app.commandLine.appendSwitch('disk-cache-size', '52428800');
app.commandLine.appendSwitch('disable-software-rasterizer');

let mainWindow: BrowserWindow | null = null;
const robloxService = new RobloxService();
const extensionHost = new FeatureExtensionHost();

function registerExtraHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.MODS_GET_STATE, () => modService.getState());
  ipcMain.handle(IPC_CHANNELS.MODS_PICK_FILE, (_e, slot: ModSlotKey) => modService.pickModFile(slot));
  ipcMain.handle(IPC_CHANNELS.MODS_PICK_SKYBOX, (_e, mode: 'file' | 'folder') =>
    modService.pickSkybox(mode)
  );
  ipcMain.handle(IPC_CHANNELS.MODS_CLEAR_SLOT, (_e, slot: ModSlotKey) => modService.clearSlot(slot));
  ipcMain.handle(IPC_CHANNELS.MODS_APPLY_TRANSPARENT_SHIFTLOCK, () =>
    modService.applyTransparentShiftLock()
  );
  ipcMain.handle(IPC_CHANNELS.MODS_SET_SPLASH_THEME, (_e, theme: SplashTheme) =>
    modService.setSplashTheme(theme)
  );
  ipcMain.handle(IPC_CHANNELS.MODS_SET_LANGUAGE, (_e, lang: AppLanguage) =>
    modService.setLanguage(lang)
  );
  ipcMain.handle(IPC_CHANNELS.MODS_PREVIEW_SPLASH, (_e, theme?: SplashTheme) => {
    const previewTitle = modService.getLanguage() === 'en' ? 'Preview Experience' : 'Önizleme Oyunu';
    modService.showLaunchSplash(previewTitle, theme, 3000);
    setTimeout(() => modService.finishLaunchSplash(true), 2400);
    return { success: true };
  });
  ipcMain.handle(IPC_CHANNELS.MODS_PICK_PACK_ASSET, (_e, kind: any) =>
    modService.pickPackAsset(kind)
  );
  ipcMain.handle(IPC_CHANNELS.MODS_SAVE_PACK, (_e, input: CreateModPackInput) =>
    modService.savePack(input)
  );
  ipcMain.handle(IPC_CHANNELS.MODS_ACTIVATE_PACK, (_e, packId: string | null) =>
    modService.activatePack(packId)
  );
  ipcMain.handle(IPC_CHANNELS.MODS_DELETE_PACK, (_e, packId: string) =>
    modService.deletePack(packId)
  );
  ipcMain.handle(IPC_CHANNELS.MODS_OPEN_CUSTOM_FOLDER, () => modService.openCustomFolder());
  ipcMain.handle(IPC_CHANNELS.MODS_RESET_ALL, () => modService.resetAllMods());

  ipcMain.handle(IPC_CHANNELS.CONSOLE_GET_LOGS, () => consoleService.getLogs());
  ipcMain.handle(IPC_CHANNELS.CONSOLE_CLEAR, () => {
    consoleService.clearLogs();
    return { success: true };
  });
  ipcMain.handle(IPC_CHANNELS.CONSOLE_OPEN_ROBLOX_LOGS, () => consoleService.openRobloxLogsFolder());
  ipcMain.handle(IPC_CHANNELS.CONSOLE_SCAN_CRASH, () => consoleService.scanLatestCrash());

  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, () => updateService.checkAndAutoUpdate(true));
  ipcMain.handle(IPC_CHANNELS.UPDATE_RESTART_NOW, () => updateService.applyUpdateAndRestart());
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 740,
    minWidth: 940,
    minHeight: 580,
    icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0b0c10',
    roundedCorners: true,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  const indexPath = path.join(__dirname, '..', 'renderer', 'index.html');
  mainWindow.loadFile(indexPath);

  mainWindow.once('ready-to-show', () => {
    mainWindow?.maximize();
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  registerIpcHandlers(() => mainWindow, robloxService, extensionHost);
  registerExtraHandlers();
  createMainWindow();

  consoleService.init(() => mainWindow);
  updateService.init(() => mainWindow);
  setTimeout(() => void updateService.checkAndAutoUpdate(true), 2500);

  try {
    modService.syncMods();
  } catch {}

  discordRpcService.init();
  gameActivityWatcher.start();
  void accountService.warmupCache();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  consoleService.stop();
  gameActivityWatcher.stop();
  discordRpcService.dispose();
  extensionHost.disposeAll();
  if (process.platform !== 'darwin') app.quit();
});