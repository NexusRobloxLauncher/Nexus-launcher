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

export interface RobloxAccount {
  id: string;
  userId: number;
  username: string;
  displayName: string;
  note: string;
  partition: string;
  addedAt: string;
  recentPlaceIds?: string[];
}

export interface RobloxGameCard {
  universeId: number;
  placeId: string;
  name: string;
  playing: number;
  likeRatio: number;
  thumbnailUrl: string;
}

export interface HomeFeedResult {
  continueGames: RobloxGameCard[];
  discoverGames: RobloxGameCard[];
}

export interface AccountActionResult {
  success: boolean;
  message: string;
  account?: RobloxAccount;
}

export interface LauncherBridge {
  window: {
    minimize: () => void;
    maximize: () => void;
    close: () => void;
  };
  roblox: {
    getInfo: () => Promise<RobloxInstallInfo>;
    launch: () => Promise<LaunchResult>;
    toggleMutex: (enable: boolean) => Promise<boolean>;
  };
  accounts: {
    getAll: () => Promise<RobloxAccount[]>;
    addViaLogin: (note?: string) => Promise<AccountActionResult>;
    remove: (accountId: string) => Promise<boolean>;
    launch: (accountId: string, placeId?: string, region?: string) => Promise<AccountActionResult>;
    getHomeFeed: (accountId?: string) => Promise<HomeFeedResult>;
  };
}

declare global {
  interface Window {
    launcherAPI: LauncherBridge;
  }
}

export interface LauncherModule {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly iconSvg: string;
  render(): string;
  mount(container: HTMLElement): Promise<void> | void;
  unmount?(): void;
}