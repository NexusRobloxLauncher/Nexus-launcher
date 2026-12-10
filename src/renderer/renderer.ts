import { mountTitlebar } from './components/titlebar.js';
import { renderSidebar } from './components/sidebar.js';
import { ModuleRegistry } from './core/moduleRegistry.js';
import { getLang, setLang, t } from './core/i18n.js';
import { friendsModule, openJoinGameModal } from './modules/play/friendsModule.js';
import { modsModule } from './modules/play/mods/modsModule.js';
import { consoleModule } from './modules/play/consoleModule.js';

const launcherAPI = (window as any).launcherAPI;

const FALLBACK_THUMB =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 24 24" fill="#18181b"><rect width="24" height="24" rx="4"/></svg>'
  );

const PLAY_ICON_SVG =
  '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" style="display:block;"><polygon points="6 3 20 12 6 21 6 3"/></svg>';

const ROBLOX_ALLOWLIST = new Set<string>([
  'DFIntTaskSchedulerTargetFps',
  'FFlagDebugGraphicsPreferD3D11',
  'FFlagDebugGraphicsPreferVulkan',
  'FFlagDebugGraphicsPreferOpenGL',
  'FFlagDebugGraphicsPreferMetal',
  'DFFlagTextureQualityOverrideEnabled',
  'DFIntTextureQualityOverride',
  'FIntDebugForceMSAASamples',
  'DFIntDebugFRMQualityLevelOverride',
  'FIntFRMMinGrassDistance',
  'FIntFRMMaxGrassDistance',
  'FIntGrassMovementReducedMotionFactor',
  'DFIntCSGLevelOfDetailSwitchingDistance',
  'DFIntCSGLevelOfDetailSwitchingDistanceL12',
  'DFIntCSGLevelOfDetailSwitchingDistanceL23',
  'DFIntCSGLevelOfDetailSwitchingDistanceL34',
  'DFFlagDebugPauseVoxelizer',
  'FFlagDebugSkyGray',
  'DFFlagDisableDPIScale',
  'FFlagHandleAltEnterFullscreenManually',
  'FIntRenderShadowmapBias',
  'DFIntCanHideGuiGroupId',
  'FFlagUserShowGuiHideToggles',
  'FFlagDebugDisplayFPS',
  'FIntFontSizePadding',
  'FFlagDisableNewIGMinDUA',
  'FFlagEnableInGameMenuChrome',
  'FFlagEnableInGameMenuChromeABTest3',
  'FFlagEnableReportAbuseMenuRoactABTest2',
  'FFlagFixGraphicsQuality',
  'FFlagCommitToGraphicsQualityFix',
  'FIntTerrainArraySliceSize',
  'FIntRuntimeMaxNumOfThreads',
  'DFIntTextureCompositorActiveJobs',
  'FFlagTaskSchedulerLimitTargetFpsTo2402',
  'FFlagGameBasicSettingsFramerateCap5',
  'DFIntDebugDynamicRenderKiloPixels',
  'FFlagDebugForceGenerateHSR',
  'FFlagPreloadAllFonts',
  'FFlagEnablePreferredTextSizeGuiService',
  'FIntPreferredTextSizeSettingBetaFeatureRolloutPercent'
]);

function isAllowlistedFlag(flagName: string): boolean {
  return ROBLOX_ALLOWLIST.has(flagName.trim());
}

// ========================================================
// HAFİF LOCALSTORAGE ÖNBELLEK
// ========================================================
interface FeedCacheEntry {
  data: {
    continueGames: any[];
    discoverGames: any[];
  };
  updatedAt: number;
}

const FEED_CACHE_PREFIX = 'nexus-home-feed-v7:';
const ACCOUNTS_CACHE_KEY = 'nexus-accounts-cache-v3';
const FEED_FRESH_TTL_MS = 5 * 60 * 1000;

const feedMemoryCache: Record<string, FeedCacheEntry> = {};
let accountsMemoryCache: any[] | null = null;

function getFeedCacheKey(accountId?: string): string {
  return accountId || '__guest__';
}

function readCachedFeed(accountId?: string): FeedCacheEntry | null {
  const key = getFeedCacheKey(accountId);
  if (feedMemoryCache[key]) return feedMemoryCache[key];
  try {
    const raw = localStorage.getItem(FEED_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FeedCacheEntry;
    if (parsed && parsed.data && Array.isArray(parsed.data.discoverGames)) {
      feedMemoryCache[key] = parsed;
      return parsed;
    }
  } catch {}
  return null;
}

function writeCachedFeed(accountId: string | undefined, data: any): void {
  const key = getFeedCacheKey(accountId);
  const continueGames = Array.isArray(data?.continueGames) ? data.continueGames : [];
  const discoverGames = Array.isArray(data?.discoverGames) ? data.discoverGames : [];
  const entry: FeedCacheEntry = { data: { continueGames, discoverGames }, updatedAt: Date.now() };
  feedMemoryCache[key] = entry;
  try {
    localStorage.setItem(FEED_CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {}
}

function readCachedAccounts(): any[] {
  if (accountsMemoryCache) return accountsMemoryCache;
  try {
    const raw = localStorage.getItem(ACCOUNTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      accountsMemoryCache = parsed;
      return parsed;
    }
  } catch {}
  return [];
}

function writeCachedAccounts(accounts: any[]): void {
  accountsMemoryCache = accounts;
  try {
    localStorage.setItem(ACCOUNTS_CACHE_KEY, JSON.stringify(accounts));
  } catch {}
}

function escapeAttr(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function parseFlagInputValue(raw: string): string | number | boolean {
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

function renderAvatarHTML(acc: any, sizePx: number, highlight = false): string {
  const initial = escapeAttr((acc?.displayName || acc?.username || 'R').charAt(0).toUpperCase());
  const bg = highlight
    ? 'linear-gradient(135deg, var(--nx-accent), var(--nx-accent-2))'
    : 'linear-gradient(135deg, #242634, #171822)';
  const ring = highlight ? '0 0 0 2px var(--nx-accent-ring)' : '0 0 0 1px rgba(255,255,255,0.12)';
  const fontSize = Math.max(11, Math.round(sizePx * 0.42));

  if (acc?.avatarUrl) {
    return `
      <div class="nexus-avatar-frame" style="width:${sizePx}px;height:${sizePx}px;border-radius:50%;overflow:hidden;background:${bg};box-shadow:${ring};display:flex;align-items:center;justify-content:center;flex-shrink:0;color:#fff;font-weight:700;font-size:${fontSize}px;">
        <img class="nexus-avatar-img" draggable="false" src="${escapeAttr(acc.avatarUrl)}" alt="${escapeAttr(acc.displayName || 'Avatar')}" referrerpolicy="no-referrer" data-initial="${initial}" style="width:100%;height:100%;object-fit:cover;display:block;" />
      </div>
    `;
  }

  return `<div class="nexus-avatar-frame" style="width:${sizePx}px;height:${sizePx}px;border-radius:50%;background:${bg};box-shadow:${ring};display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:${fontSize}px;flex-shrink:0;">${initial}</div>`;
}

function bindAvatarFallbacks(root: ParentNode): void {
  root.querySelectorAll<HTMLImageElement>('img.nexus-avatar-img').forEach((img) => {
    img.addEventListener('error', () => {
      const parent = img.parentElement;
      const initial = img.getAttribute('data-initial') || 'R';
      if (parent) parent.textContent = initial;
    });
  });
}

// ========================================================
// ANİMASYON, TEMA & HAFİF KAR EFEKTİ
// ========================================================
function getAnimationsEnabled(): boolean {
  return localStorage.getItem('nexus-animations') !== 'off';
}

function getSnowEnabled(): boolean {
  return localStorage.getItem('nexus-snow') !== 'off';
}

let snowController: { setEnabled: (on: boolean) => void; sync: () => void } | null = null;

function applyAnimationsSetting(enabled: boolean): void {
  localStorage.setItem('nexus-animations', enabled ? 'on' : 'off');
  document.body.classList.toggle('no-animations', !enabled);
  snowController?.sync();
}

function applyTheme(theme: string): void {
  localStorage.setItem('nexus-theme', theme);
  document.documentElement.setAttribute('data-theme', theme);
}

function initSnowEffect(): void {
  if (snowController) return;

  const canvas = document.createElement('canvas');
  canvas.id = 'nx-snow-canvas';
  canvas.style.cssText =
    'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9990;display:none;';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const FLAKE_COUNT = 34;
  const FRAME_MS = 33;
  let width = window.innerWidth;
  let height = window.innerHeight;
  let rafId: number | null = null;
  let lastTick = 0;
  let enabled = getSnowEnabled();
  let windowFocused = document.hasFocus();

  const flakes = Array.from({ length: FLAKE_COUNT }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    r: 1.1 + Math.random() * 1.9,
    vy: 0.45 + Math.random() * 0.85,
    vx: (Math.random() - 0.5) * 0.35,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.22 + Math.random() * 0.42
  }));

  const resize = () => {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;
  };
  resize();

  const stopLoop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    ctx.clearRect(0, 0, width, height);
    canvas.style.display = 'none';
  };

  const shouldRun = () =>
    enabled && getAnimationsEnabled() && !document.hidden && windowFocused;

  const loop = (now: number) => {
    if (!shouldRun()) {
      stopLoop();
      return;
    }
    rafId = requestAnimationFrame(loop);
    if (now - lastTick < FRAME_MS) return;
    lastTick = now;

    ctx.clearRect(0, 0, width, height);
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.phase += 0.025;
      f.y += f.vy;
      f.x += f.vx + Math.sin(f.phase) * 0.28;
      if (f.y > height + 4) {
        f.y = -4;
        f.x = Math.random() * width;
      } else if (f.x < -4) {
        f.x = width + 4;
      } else if (f.x > width + 4) {
        f.x = -4;
      }
      ctx.fillStyle = `rgba(225, 240, 255, ${f.alpha})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const syncState = () => {
    if (shouldRun()) {
      canvas.style.display = 'block';
      if (rafId === null) {
        lastTick = 0;
        rafId = requestAnimationFrame(loop);
      }
    } else {
      stopLoop();
    }
  };

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('blur', () => { windowFocused = false; stopLoop(); });
  window.addEventListener('focus', () => { windowFocused = true; syncState(); });
  document.addEventListener('visibilitychange', syncState);

  snowController = {
    setEnabled(on: boolean) {
      enabled = on;
      localStorage.setItem('nexus-snow', on ? 'on' : 'off');
      syncState();
    },
    sync: syncState
  };

  syncState();
}

function injectEnhancedStyles(): void {
  const existing = document.getElementById('nexus-ui-v13-styles');
  if (existing) existing.remove();
  document.getElementById('nexus-ui-v12-styles')?.remove();

  const style = document.createElement('style');
  style.id = 'nexus-ui-v13-styles';
  style.textContent = `
    :root {
      --nx-accent: #00e5ff;
      --nx-accent-2: #7c4dff;
      --nx-accent-soft: rgba(0, 229, 255, 0.14);
      --nx-accent-border: rgba(0, 229, 255, 0.45);
      --nx-accent-ring: rgba(0, 229, 255, 0.45);
      --nx-surface: rgba(255, 255, 255, 0.028);
      --nx-surface-hover: rgba(255, 255, 255, 0.055);
      --nx-border: rgba(255, 255, 255, 0.08);
      --nx-border-strong: rgba(255, 255, 255, 0.16);
      --nx-dropdown-bg: #11131b;
    }

    html[data-theme="matte"] {
      --nx-accent: #f4f6fb;
      --nx-accent-2: #a1a8b8;
      --nx-accent-soft: rgba(255, 255, 255, 0.1);
      --nx-accent-border: rgba(255, 255, 255, 0.28);
      --nx-accent-ring: rgba(255, 255, 255, 0.32);
      --nx-surface: #12141a;
      --nx-surface-hover: #181b23;
      --nx-border: #1e212b;
      --nx-border-strong: #2c3140;
      --nx-dropdown-bg: #14171f;
    }

    html[data-theme="matte"] body, html[data-theme="matte"] .app-shell, html[data-theme="matte"] .main-stage { background: #0b0c10 !important; background-image: none !important; border-color: #191c24 !important; }
    html[data-theme="matte"] .titlebar { background: #0d0e13 !important; border-bottom: 1px solid #1a1d26 !important; backdrop-filter: none !important; }
    html[data-theme="matte"] .brand-mark { background: #f4f6fb !important; box-shadow: none !important; }
    html[data-theme="matte"] .brand-tag { color: #c9d0df !important; background: #181b24 !important; border-color: #272c3a !important; }
    html[data-theme="matte"] #sidebar-root { background: #0e1015 !important; }
    html[data-theme="matte"] .workspace.sidebar-open .main-stage { border-left-color: #282d3b !important; box-shadow: -12px 0 32px rgba(0, 0, 0, 0.65) !important; }
    html[data-theme="matte"] #sidebar-root .nav-icon { color: #a6aec0 !important; background: #14171f !important; border-color: #1f232e !important; }
    html[data-theme="matte"] #sidebar-root .nav-item.active .nav-icon, html[data-theme="matte"] #sidebar-root .nav-item:hover .nav-icon { color: #ffffff !important; background: #1f232f !important; border-color: #343a4d !important; box-shadow: none !important; }
    html[data-theme="matte"] .workspace.sidebar-open #sidebar-root .nav-item.active { background: #171a23 !important; border-color: #2b3040 !important; }
    html[data-theme="matte"] .launch-btn { background: #f4f6fb !important; color: #0b0c10 !important; box-shadow: none !important; border: 1px solid #ffffff !important; }
    html[data-theme="matte"] .launch-btn:hover { background: #e2e6f0 !important; }
    html[data-theme="matte"] .nexus-search-btn { background: #1d212c !important; border-color: #2f3547 !important; color: #f4f6fb !important; }
    html[data-theme="matte"] .nexus-search-btn:hover { background: #272c3a !important; }
    html[data-theme="matte"] .nexus-game-like { color: #b4bccd !important; }
    html[data-theme="matte"] .nexus-status-dot { background: #9ca3af !important; box-shadow: none !important; }
    html[data-theme="matte"] .nexus-status-strip.is-success .nexus-status-dot { background: #22c55e !important; box-shadow: 0 0 6px rgba(34, 197, 94, 0.5) !important; }
    html[data-theme="matte"] ::-webkit-scrollbar-thumb { background: #232734 !important; }
    html[data-theme="matte"] ::-webkit-scrollbar-thumb:hover { background: #353b4e !important; }

    html[data-theme="christmas"] {
      --nx-accent: #f87171;
      --nx-accent-2: #fbbf24;
      --nx-accent-soft: rgba(220, 38, 38, 0.16);
      --nx-accent-border: rgba(248, 113, 113, 0.42);
      --nx-accent-ring: rgba(251, 191, 36, 0.45);
      --nx-surface: #0f1714;
      --nx-surface-hover: #15211c;
      --nx-border: rgba(251, 191, 36, 0.14);
      --nx-border-strong: rgba(248, 113, 113, 0.34);
      --nx-dropdown-bg: #0e1613;
    }

    html[data-theme="christmas"] body, html[data-theme="christmas"] .app-shell { background: #080d0b !important; border-color: #16231e !important; }
    html[data-theme="christmas"] .main-stage {
      background: radial-gradient(circle at 86% 10%, rgba(220, 38, 38, 0.16), transparent 38%), radial-gradient(circle at 18% 88%, rgba(16, 185, 129, 0.12), transparent 42%), radial-gradient(circle at 52% 0%, rgba(251, 191, 36, 0.08), transparent 34%), #080d0b !important;
      border-left-color: rgba(251, 191, 36, 0.16) !important;
    }
    html[data-theme="christmas"] .titlebar { background: linear-gradient(90deg, #0b1310 0%, #160c0e 50%, #0b1310 100%) !important; border-bottom: 1px solid rgba(251, 191, 36, 0.22) !important; }
    html[data-theme="christmas"] .brand-mark { background: linear-gradient(135deg, #ef4444, #fbbf24) !important; box-shadow: 0 0 12px rgba(239, 68, 68, 0.45) !important; }
    html[data-theme="christmas"] .brand-tag { color: #fde68a !important; background: rgba(220, 38, 38, 0.18) !important; border-color: rgba(251, 191, 36, 0.35) !important; }
    html[data-theme="christmas"] #sidebar-root { background: #09100d !important; }
    html[data-theme="christmas"] .workspace.sidebar-open .main-stage { border-left-color: rgba(248, 113, 113, 0.36) !important; box-shadow: -12px 0 32px rgba(0, 0, 0, 0.72) !important; }
    html[data-theme="christmas"] #sidebar-root .nav-icon { color: #cbd5d1 !important; background: #111b17 !important; border-color: rgba(251, 191, 36, 0.16) !important; }
    html[data-theme="christmas"] #sidebar-root .nav-item.active .nav-icon, html[data-theme="christmas"] #sidebar-root .nav-item:hover .nav-icon { color: #fef3c7 !important; background: rgba(220, 38, 38, 0.24) !important; border-color: rgba(248, 113, 113, 0.55) !important; box-shadow: 0 0 12px rgba(220, 38, 38, 0.3) !important; }
    html[data-theme="christmas"] .workspace.sidebar-open #sidebar-root .nav-item.active { background: linear-gradient(90deg, rgba(220, 38, 38, 0.22) 0%, rgba(16, 185, 129, 0.1) 100%) !important; border-color: rgba(248, 113, 113, 0.36) !important; }
    html[data-theme="christmas"] .launch-btn { background: linear-gradient(135deg, #dc2626 0%, #b91c1c 100%) !important; color: #fffbeb !important; border: 1px solid rgba(251, 191, 36, 0.45) !important; box-shadow: 0 0 16px rgba(220, 38, 38, 0.35) !important; }
    html[data-theme="christmas"] .launch-btn:hover { filter: brightness(1.1); }
    html[data-theme="christmas"] .nexus-search-btn { background: rgba(220, 38, 38, 0.18) !important; border-color: rgba(248, 113, 113, 0.4) !important; color: #fecaca !important; }
    html[data-theme="christmas"] .nexus-game-like, html[data-theme="christmas"] .nx-fps-readout, html[data-theme="christmas"] .nx-fps-tick.is-active { color: #fbbf24 !important; text-shadow: 0 0 14px rgba(251, 191, 36, 0.28) !important; }
    html[data-theme="christmas"] .nx-fps-slider::-webkit-slider-thumb { background: #ef4444 !important; border-color: #fde68a !important; box-shadow: 0 0 12px rgba(239, 68, 68, 0.75) !important; }
    html[data-theme="christmas"] .nexus-status-dot { background: #fbbf24 !important; }
    html[data-theme="christmas"] .nexus-status-strip.is-success .nexus-status-dot { background: #10b981 !important; box-shadow: 0 0 8px rgba(16, 185, 129, 0.65) !important; }
    html[data-theme="christmas"] ::-webkit-scrollbar-thumb { background: #23332c !important; }
    html[data-theme="christmas"] ::-webkit-scrollbar-thumb:hover { background: #364941 !important; }

    body.no-animations *, body.no-animations *::before, body.no-animations *::after { animation: none !important; transition: none !important; }
    img, svg { -webkit-user-drag: none !important; user-drag: none !important; user-select: none !important; }
    .status-banner { display: none !important; }

    @keyframes nxPageEnter { from { opacity: 0; transform: translateY(10px) scale(0.992); } to { opacity: 1; transform: translateY(0) scale(1); } }
    @keyframes nxCardPop { from { opacity: 0; transform: translateY(10px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
    @keyframes nxMenuDrop { from { opacity: 0; transform: translateY(-6px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
    @keyframes nxModalPop { from { opacity: 0; transform: scale(0.94) translateY(8px); } to { opacity: 1; transform: scale(1) translateY(0); } }

    .module-container { gap: 14px !important; animation: nxPageEnter 0.28s cubic-bezier(0.22, 1, 0.36, 1) both !important; }
    button:active { transform: scale(0.97); }

    .workspace { position: relative !important; overflow: hidden !important; }
    #sidebar-root.sidebar, #sidebar-root.sidebar:hover, #sidebar-root, #sidebar-root:hover {
      position: absolute !important; top: 0 !important; left: 0 !important; bottom: 0 !important;
      z-index: 10 !important; width: 232px !important; min-width: 232px !important; max-width: 232px !important;
      padding: 16px 10px !important; overflow: hidden !important; box-sizing: border-box !important;
      background: #0a0b10 !important; backdrop-filter: none !important; border-right: none !important;
      box-shadow: none !important; transition: none !important; justify-content: flex-start !important;
    }
    #sidebar-root .sidebar-footer { display: none !important; }

    .main-stage {
      position: relative !important; z-index: 20 !important; margin-left: 72px !important;
      width: calc(100% - 72px) !important; flex: 0 0 calc(100% - 72px) !important; min-width: 0 !important;
      padding: 16px 20px !important;
      background: radial-gradient(circle at 88% 12%, rgba(0, 229, 255, 0.08), transparent 36%), radial-gradient(circle at 22% 88%, rgba(124, 77, 255, 0.08), transparent 40%), #050507 !important;
      border-left: 1px solid rgba(255, 255, 255, 0.07) !important;
      transform: translate3d(0, 0, 0) !important; will-change: transform !important;
      transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), border-left-color 0.2s ease, box-shadow 0.2s ease !important;
    }
    .workspace.sidebar-open .main-stage { transform: translate3d(160px, 0, 0) !important; border-left-color: rgba(0, 229, 255, 0.22) !important; box-shadow: -12px 0 32px rgba(0, 0, 0, 0.55) !important; }
   #sidebar-root .sidebar-section-label, #sidebar-root:hover .sidebar-section-label, .workspace.sidebar-open #sidebar-root .sidebar-section-label { display: none !important; }
    .workspace.sidebar-open #sidebar-root .sidebar-section-label { opacity: 1 !important; }
    #sidebar-root .nav-item, #sidebar-root:hover .nav-item { width: 100% !important; padding: 7px 8px !important; gap: 12px !important; justify-content: flex-start !important; align-items: center !important; border-radius: 12px !important; box-sizing: border-box !important; transform: none !important; background: transparent !important; border-color: transparent !important; box-shadow: none !important; transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease !important; }
    #sidebar-root .nav-item.active::before { display: none !important; }
    .workspace.sidebar-open #sidebar-root .nav-item:hover { background: var(--nx-surface-hover) !important; border-color: var(--nx-border) !important; }
    .workspace.sidebar-open #sidebar-root .nav-item.active { background: linear-gradient(90deg, rgba(0, 229, 255, 0.13) 0%, rgba(124, 77, 255, 0.08) 100%) !important; border-color: rgba(0, 229, 255, 0.28) !important; }
    #sidebar-root .nav-icon { width: 36px !important; height: 36px !important; min-width: 36px !important; flex-shrink: 0 !important; transition: background-color 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease !important; }
    #sidebar-root .nav-item:hover .nav-icon { transform: scale(1.06); }
    #sidebar-root .nav-item.active .nav-icon { background: var(--nx-accent-soft) !important; border-color: var(--nx-accent-border) !important; box-shadow: 0 0 12px rgba(0, 229, 255, 0.22) !important; }
    #sidebar-root .nav-meta, #sidebar-root:hover .nav-meta { white-space: nowrap !important; overflow: hidden !important; max-width: 155px !important; opacity: 0 !important; transition: opacity 0.16s ease !important; }
    .workspace.sidebar-open #sidebar-root .nav-meta { opacity: 1 !important; }

    .nexus-page-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--nx-border); flex-wrap: wrap; }
    .nexus-page-title { font-size: 22px; font-weight: 800; letter-spacing: -0.025em; color: #f6f8fc; line-height: 1.15; }
    .nexus-page-sub { margin-top: 4px; font-size: 12.5px; color: rgba(255, 255, 255, 0.52); }

    .nexus-topbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; position: relative; z-index: 60; overflow: visible; }
    .nexus-search-wrap { flex: 1; max-width: 520px; display: flex; align-items: center; gap: 8px; background: var(--nx-surface); border: 1px solid var(--nx-border); border-radius: 11px; padding: 4px 6px 4px 12px; transition: border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.2s ease; }
    .nexus-search-wrap:focus-within { background: var(--nx-surface-hover); border-color: var(--nx-accent-border); box-shadow: 0 0 0 3px var(--nx-accent-soft); }
    .nexus-search-input { flex: 1; background: transparent; border: none; outline: none; color: #f4f6fb; font-size: 12.5px; min-width: 0; }
    .nexus-search-input::placeholder { color: rgba(255, 255, 255, 0.36); }
    .nexus-search-clear { display: none; width: 22px; height: 22px; border-radius: 6px; border: none; background: rgba(255, 255, 255, 0.08); color: rgba(255, 255, 255, 0.7); cursor: pointer; font-size: 11px; align-items: center; justify-content: center; flex-shrink: 0; }
    .nexus-search-clear:hover { background: rgba(255, 255, 255, 0.16); color: #fff; }
    .nexus-search-btn { background: var(--nx-accent-soft); border: 1px solid var(--nx-accent-border); color: var(--nx-accent); padding: 5px 11px; border-radius: 8px; font-size: 11.5px; font-weight: 700; cursor: pointer; transition: all 0.18s ease; flex-shrink: 0; }
    .nexus-search-btn:hover { filter: brightness(1.15); }

    .nexus-account-box { position: relative; z-index: 80; flex-shrink: 0; }
    .nexus-account-trigger { display: flex; align-items: center; gap: 8px; background: var(--nx-surface); border: 1px solid var(--nx-border); padding: 3px 10px 3px 4px; border-radius: 999px; cursor: pointer; color: #fff; transition: border-color 0.2s ease, background-color 0.2s ease, transform 0.16s ease; }
    .nexus-account-trigger:hover, .nexus-account-trigger[aria-expanded="true"] { background: var(--nx-surface-hover); border-color: var(--nx-accent-border); }
    .nexus-account-trigger .acc-chevron { transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1); }
    .nexus-account-trigger[aria-expanded="true"] .acc-chevron { transform: rotate(180deg); }
    .nexus-account-dropdown { display: none; position: absolute; right: 0; top: calc(100% + 8px); width: 260px; background: var(--nx-dropdown-bg); border: 1px solid var(--nx-border-strong); border-radius: 14px; box-shadow: 0 20px 44px rgba(0, 0, 0, 0.72); z-index: 999; padding: 8px; transform-origin: top right; }
    .nexus-account-dropdown.is-open { display: block; animation: nxMenuDrop 0.18s cubic-bezier(0.22, 1, 0.36, 1); }
    .dropdown-acc-item { width: 100%; border: 1px solid transparent; background: transparent; display: flex; align-items: center; justify-content: space-between; padding: 7px 9px; border-radius: 10px; cursor: pointer; text-align: left; transition: background-color 0.15s ease, border-color 0.15s ease; }
    .dropdown-acc-item:hover { background: var(--nx-surface-hover); }
    .dropdown-acc-item.is-active { background: var(--nx-accent-soft); border-color: var(--nx-accent-border); }

    .nexus-status-strip { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 11px; color: rgba(255, 255, 255, 0.56); padding: 0 2px; }
    .nexus-status-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
    .nexus-status-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--nx-accent); flex-shrink: 0; }
    .nexus-status-strip.is-success .nexus-status-dot { background: #00ffa3; box-shadow: 0 0 8px rgba(0, 255, 163, 0.65); }
    .nexus-region-chip { font-size: 10.5px; font-weight: 600; color: rgba(255, 255, 255, 0.68); background: var(--nx-surface); border: 1px solid var(--nx-border); padding: 2px 9px; border-radius: 999px; white-space: nowrap; }

    .nx-friends-rail { display: flex; align-items: flex-start; gap: 10px; overflow-x: auto; padding: 2px 2px 8px; }
    .nx-friends-rail::-webkit-scrollbar { height: 6px; }
    .nx-friends-rail::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.16) !important; border-radius: 999px; }
    .nx-friends-rail::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.32) !important; }
    .nx-friend-pill { flex: 0 0 auto; width: 152px; padding: 9px 10px; border-radius: 12px; background: var(--nx-surface); border: 1px solid var(--nx-border); display: flex; flex-direction: column; gap: 7px; transition: transform 0.16s ease, border-color 0.16s ease, background-color 0.16s ease; }
    .nx-friend-pill:hover { transform: translateY(-2px); background: var(--nx-surface-hover); border-color: rgba(255, 255, 255, 0.22); }
    .nx-friend-pill.is-playing { border-color: rgba(0, 230, 118, 0.36); background: rgba(0, 230, 118, 0.05); }

    .nexus-filter-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
    .nexus-filter-pill { background: var(--nx-surface); border: 1px solid var(--nx-border); color: rgba(255, 255, 255, 0.72); padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; cursor: pointer; transition: all 0.16s ease; }
    .nexus-filter-pill:hover { background: var(--nx-surface-hover); color: #fff; }
    .nexus-filter-pill.is-active { background: var(--nx-accent-soft); border-color: var(--nx-accent-border); color: var(--nx-accent); }

    .nexus-games-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(124px, 1fr)); gap: 9px; }
    .nexus-game-card { background: var(--nx-surface); border: 1px solid var(--nx-border); border-radius: 11px; overflow: hidden; display: flex; flex-direction: column; animation: nxCardPop 0.24s cubic-bezier(0.22, 1, 0.36, 1) both; transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s ease, box-shadow 0.18s ease; }
    .nexus-game-card:hover { transform: translateY(-3px); border-color: var(--nx-accent-border); box-shadow: 0 10px 22px rgba(0, 0, 0, 0.45); }
    .nexus-game-thumb-wrap { position: relative; width: 100%; aspect-ratio: 1 / 1; background: #12131b; overflow: hidden; }
    .nexus-game-thumb-wrap img { width: 100%; height: 100%; object-fit: cover; display: block; backface-visibility: hidden; transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1); }
    .nexus-game-card:hover .nexus-game-thumb-wrap img { transform: scale(1.06); }
    .nexus-game-live-badge { position: absolute; left: 5px; bottom: 5px; display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 999px; background: rgba(8, 9, 14, 0.85); border: 1px solid rgba(255, 255, 255, 0.1); font-size: 9px; font-weight: 700; color: #f4f6fb; }
    .nexus-live-dot { width: 5px; height: 5px; border-radius: 50%; background: #00ffa3; box-shadow: 0 0 6px #00ffa3; }
    .nexus-game-body { padding: 6px 7px; display: flex; flex-direction: column; justify-content: space-between; flex: 1; gap: 5px; }
    .nexus-game-title { font-size: 11px; font-weight: 700; color: #f6f8fc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .nexus-game-meta { display: flex; justify-content: space-between; align-items: center; gap: 5px; }
    .nexus-game-like { font-size: 10px; color: var(--nx-accent); font-weight: 600; }
    .nexus-game-play-btn { width: 26px; height: 22px; border-radius: 6px; background: #00e676; border: none; color: #050507; display: flex; align-items: center; justify-content: center; cursor: pointer; font-weight: 800; font-size: 10px; box-shadow: 0 0 8px rgba(0, 230, 118, 0.25); flex-shrink: 0; transition: transform 0.14s ease, filter 0.14s ease; }
    .nexus-game-play-btn:hover { transform: scale(1.08); filter: brightness(1.08); }

    .nx-select { position: relative; width: 100%; }
    .nx-select.is-open { z-index: 120; }
    .nx-select-trigger { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 13px; border-radius: 11px; background: var(--nx-surface); border: 1px solid var(--nx-border); color: #f4f6fb; font-size: 12.5px; font-weight: 600; cursor: pointer; text-align: left; transition: border-color 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease; }
    .nx-select-trigger:hover { background: var(--nx-surface-hover); border-color: var(--nx-border-strong); }
    .nx-select.is-open .nx-select-trigger { border-color: var(--nx-accent-border); background: var(--nx-surface-hover); box-shadow: 0 0 0 3px var(--nx-accent-soft); }
    .nx-select-arrow { width: 14px; height: 14px; color: rgba(255, 255, 255, 0.6); flex-shrink: 0; transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1); }
    .nx-select.is-open .nx-select-arrow { transform: rotate(180deg); color: var(--nx-accent); }
    .nx-select-menu { position: absolute; left: 0; right: 0; top: calc(100% + 6px); background: var(--nx-dropdown-bg); border: 1px solid var(--nx-border-strong); border-radius: 12px; padding: 5px; box-shadow: 0 18px 38px rgba(0, 0, 0, 0.68); opacity: 0; transform: translateY(-6px) scale(0.98); pointer-events: none; transform-origin: top center; transition: opacity 0.18s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1); z-index: 200; }
    .nx-select.is-open .nx-select-menu { opacity: 1; transform: translateY(0) scale(1); pointer-events: auto; }
    .nx-select-option { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-radius: 8px; border: none; background: transparent; color: rgba(255, 255, 255, 0.82); font-size: 12.5px; font-weight: 600; cursor: pointer; text-align: left; transition: background-color 0.14s ease, color 0.14s ease, transform 0.14s ease; }
    .nx-select-option:hover { background: var(--nx-surface-hover); color: #fff; transform: translateX(2px); }
    .nx-select-option.is-selected { background: var(--nx-accent-soft); color: var(--nx-accent); }

    .nx-group { background: var(--nx-surface); border: 1px solid var(--nx-border); border-radius: 16px; padding: 16px 18px; display: flex; flex-direction: column; gap: 14px; overflow: visible; animation: nxCardPop 0.26s cubic-bezier(0.22, 1, 0.36, 1) both; transition: border-color 0.2s ease, background-color 0.2s ease; }
    .nx-group:hover { border-color: var(--nx-border-strong); }
    .nx-group-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .nx-group-title { font-size: 14px; font-weight: 700; color: #f6f8fc; display: flex; align-items: center; gap: 8px; }
    .nx-group-hint { font-size: 11.5px; color: rgba(255, 255, 255, 0.46); }

    .nx-setting-list { display: flex; flex-direction: column; border-top: 1px solid var(--nx-border); }
    .nx-setting-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 13px 4px; border-bottom: 1px solid var(--nx-border); cursor: pointer; transition: background-color 0.16s ease, padding-left 0.16s ease; }
    .nx-setting-row:last-child { border-bottom: none; padding-bottom: 2px; }
    .nx-setting-row:hover { padding-left: 8px; }
    .nx-row-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .nx-row-title { font-size: 13px; font-weight: 700; color: #f4f6fb; display: flex; align-items: center; gap: 7px; }
    .nx-row-desc { font-size: 11.5px; color: rgba(255, 255, 255, 0.48); }

    .nx-fps-row { display: flex; align-items: center; gap: 24px; padding: 4px 0 2px; }
    .nx-fps-slider-box { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .nx-fps-slider { -webkit-appearance: none; appearance: none; width: 100%; height: 6px; border-radius: 999px; outline: none; cursor: pointer; margin: 6px 0 0; background: rgba(255, 255, 255, 0.12); }
    .nx-fps-slider::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 18px; height: 18px; border-radius: 50%; background: #60a5fa; border: 2px solid #dbeafe; box-shadow: 0 0 12px rgba(59, 130, 246, 0.75); cursor: pointer; transition: transform 0.14s ease, box-shadow 0.14s ease; }
    .nx-fps-slider::-webkit-slider-thumb:hover { transform: scale(1.14); box-shadow: 0 0 16px rgba(96, 165, 250, 0.95); }
    .nx-fps-ticks { position: relative; width: 100%; height: 22px; margin-top: 10px; }
    .nx-fps-tick { position: absolute; top: 0; background: transparent; border: none; padding: 2px 0; color: rgba(255, 255, 255, 0.45); font-size: 11.5px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: color 0.15s ease; }
    .nx-fps-tick:hover { color: rgba(255, 255, 255, 0.88); }
    .nx-fps-tick.is-active { color: #60a5fa; }
    .nx-fps-readout { min-width: 106px; text-align: right; font-size: 22px; font-weight: 800; letter-spacing: -0.02em; color: #60a5fa; text-shadow: 0 0 16px rgba(59, 130, 246, 0.35); white-space: nowrap; user-select: none; line-height: 1; padding-bottom: 18px; }

    .nexus-select-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr)); gap: 12px; overflow: visible; }
    .nexus-field { display: flex; flex-direction: column; gap: 6px; }
    .nexus-field-label { font-size: 11.5px; font-weight: 600; color: rgba(255, 255, 255, 0.6); }

    .nexus-switch { width: 42px; height: 23px; border-radius: 999px; background: rgba(255, 255, 255, 0.14); position: relative; flex-shrink: 0; transition: background-color 0.2s ease; }
    .nexus-switch::after { content: ''; position: absolute; top: 3px; left: 3px; width: 17px; height: 17px; border-radius: 50%; background: #fff; transition: transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1); }
    .is-on > .nexus-switch, .is-on .nexus-switch { background: #22c55e; }
    .is-on > .nexus-switch::after, .is-on .nexus-switch::after { transform: translateX(19px); }

    .nexus-region-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 9px; }
    .nexus-region-card { padding: 12px 13px; border-radius: 12px; background: var(--nx-surface); border: 1px solid var(--nx-border); color: #f4f6fb; cursor: pointer; text-align: left; display: flex; flex-direction: column; gap: 3px; transition: all 0.18s cubic-bezier(0.22, 1, 0.36, 1); }
    .nexus-region-card:hover { background: var(--nx-surface-hover); border-color: var(--nx-border-strong); transform: translateY(-2px); }
    .nexus-region-card.is-active { background: var(--nx-accent-soft); border-color: var(--nx-accent-border); }

    .nexus-theme-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .nexus-theme-card { padding: 14px; border-radius: 14px; background: var(--nx-surface); border: 1px solid var(--nx-border); color: #f4f6fb; cursor: pointer; text-align: left; display: flex; flex-direction: column; gap: 10px; transition: all 0.18s cubic-bezier(0.22, 1, 0.36, 1); }
    .nexus-theme-card:hover { border-color: var(--nx-border-strong); transform: translateY(-2px); }
    .nexus-theme-card.is-active { border-color: var(--nx-accent-border); background: var(--nx-accent-soft); }

    .nexus-preset-btn { padding: 8px 13px; border-radius: 10px; background: var(--nx-surface); border: 1px solid var(--nx-border); color: #f4f6fb; font-size: 12px; font-weight: 700; cursor: pointer; transition: all 0.16s ease; }
    .nexus-preset-btn:hover { background: var(--nx-accent-soft); border-color: var(--nx-accent-border); color: var(--nx-accent); }

    .nexus-tile { padding: 16px 18px; border-radius: 14px; background: var(--nx-surface); border: 1px solid var(--nx-border); display: flex; flex-direction: column; gap: 6px; }
    .nexus-acc-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .nexus-acc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(275px, 1fr)); gap: 14px; }
    .nexus-acc-card { padding: 16px; border-radius: 16px; background: var(--nx-surface); border: 1px solid var(--nx-border); display: flex; flex-direction: column; gap: 14px; animation: nxCardPop 0.24s cubic-bezier(0.22, 1, 0.36, 1) both; transition: border-color 0.2s ease, transform 0.2s ease, background-color 0.2s ease; }
    .nexus-acc-card:hover { transform: translateY(-2px); border-color: var(--nx-border-strong); background: var(--nx-surface-hover); }
    .nexus-acc-card.is-selected { border-color: var(--nx-accent-border); background: var(--nx-accent-soft); }

    .nexus-ff-table { display: flex; flex-direction: column; gap: 7px; }
    .nexus-ff-row { display: grid; grid-template-columns: minmax(200px, 1.6fr) minmax(110px, 1fr) auto; gap: 10px; align-items: center; padding: 9px 12px; border-radius: 11px; background: var(--nx-surface); border: 1px solid var(--nx-border); transition: border-color 0.16s ease, background-color 0.16s ease; }
    .nexus-ff-row:hover { border-color: var(--nx-border-strong); background: var(--nx-surface-hover); }
    .nexus-ff-row.is-disallowed { border-color: rgba(245, 158, 11, 0.42); background: rgba(245, 158, 11, 0.06); }
    .nx-ff-warn-pill { font-size: 9.5px; font-weight: 800; padding: 2px 7px; border-radius: 999px; background: rgba(245, 158, 11, 0.18); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.42); white-space: nowrap; flex-shrink: 0; }
    .nx-ff-disallowed-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 14px; border-radius: 12px; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.36); color: #fde68a; font-size: 12px; }
    .nx-ff-list-box { max-height: 210px; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; padding: 10px; border-radius: 11px; background: #0a0b10; border: 1px solid rgba(245, 158, 11, 0.32); }
    .nx-ff-list-item { font-family: Consolas, monospace; font-size: 12px; color: #fcd34d; display: flex; justify-content: space-between; gap: 10px; }

    .nexus-ff-input { background: var(--nx-surface); border: 1px solid var(--nx-border); color: #f4f6fb; padding: 8px 11px; border-radius: 9px; font-size: 12.5px; font-family: Consolas, 'Cascadia Code', monospace; outline: none; width: 100%; user-select: text; transition: border-color 0.16s ease; }
    .nexus-ff-input:focus { border-color: var(--nx-accent-border); }
    .nexus-json-editor { width: 100%; min-height: 240px; resize: vertical; background: #0b0c12; border: 1px solid var(--nx-border-strong); border-radius: 13px; color: #cfe8ff; padding: 14px; font-family: Consolas, 'Cascadia Code', monospace; font-size: 12.5px; line-height: 1.55; outline: none; user-select: text; }
    .nexus-json-editor:focus { border-color: var(--nx-accent-border); }

    .nexus-modal-backdrop { display: none; position: fixed; inset: 0; background: rgba(4, 5, 10, 0.78); z-index: 9999; align-items: center; justify-content: center; padding: 20px; }
    .nexus-modal-backdrop.is-open { display: flex; }
    .nexus-modal-box { width: 100%; max-width: 560px; background: var(--nx-dropdown-bg); border: 1px solid var(--nx-border-strong); border-radius: 16px; padding: 20px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.72); display: flex; flex-direction: column; gap: 14px; animation: nxModalPop 0.2s cubic-bezier(0.22, 1, 0.36, 1); }
  `;
  document.head.appendChild(style);
}

injectEnhancedStyles();
document.documentElement.lang = getLang();
applyTheme(localStorage.getItem('nexus-theme') || 'matte');
applyAnimationsSetting(getAnimationsEnabled());
initSnowEffect();

document.addEventListener('dragstart', (e) => {
  const target = e.target as HTMLElement | null;
  if (target && target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
    e.preventDefault();
  }
});

function setupSidebarHover(workspaceEl: HTMLElement): void {
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let isOpen = false;

  const setOpen = (next: boolean): void => {
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    if (isOpen !== next) {
      isOpen = next;
      workspaceEl.classList.toggle('sidebar-open', next);
    }
  };

  const scheduleClose = (ms: number): void => {
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      isOpen = false;
      workspaceEl.classList.remove('sidebar-open');
      closeTimer = null;
    }, ms);
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.clientY < 46) { if (isOpen) scheduleClose(45); return; }
      const threshold = isOpen ? 236 : 72;
      if (e.clientX <= threshold) setOpen(true);
      else if (isOpen) scheduleClose(45);
    },
    { passive: true }
  );

  document.addEventListener('mouseleave', (e) => {
    if (!isOpen) return;
    scheduleClose(e.clientX <= 6 ? 180 : 60);
  });

  window.addEventListener('blur', () => { if (isOpen) setOpen(false); });
}

function getPreferredRegion(): string { return localStorage.getItem('nexus-server-region') || 'TR'; }
function setPreferredRegion(region: string): void { localStorage.setItem('nexus-server-region', region); }
function getSelectedAccountId(): string { return localStorage.getItem('nexus-active-account') || ''; }
function setSelectedAccountId(id: string): void { localStorage.setItem('nexus-active-account', id); }
function formatPlayerCount(count: number): string {
  const kSuffix = getLang() === 'tr' ? 'B' : 'K';
  if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
  if (count >= 1000) return `${(count / 1000).toFixed(1)}${kSuffix}`;
  return String(count);
}

function renderCustomSelectHTML(
  id: string,
  options: Array<{ value: string; label: string }>,
  currentValue: string
): string {
  const active = options.find((o) => o.value === currentValue) || options[0];
  return `
    <div class="nx-select" id="${id}" data-value="${escapeAttr(active.value)}">
      <button type="button" class="nx-select-trigger">
        <span class="nx-select-label">${escapeAttr(active.label)}</span>
        <svg class="nx-select-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
      </button>
      <div class="nx-select-menu">
        ${options
          .map(
            (opt) => `
            <button type="button" class="nx-select-option ${opt.value === active.value ? 'is-selected' : ''}" data-value="${escapeAttr(opt.value)}">
              <span>${escapeAttr(opt.label)}</span>
              <span class="nx-opt-check" style="opacity: ${opt.value === active.value ? '1' : '0'};">✓</span>
            </button>
          `
          )
          .join('')}
      </div>
    </div>
  `;
}

// ========================================================
// 1. ANA SAYFA / HOME
// ========================================================
let homeCleanup: (() => void) | null = null;
let savedDiscoverSort: 'recommended' | 'playing' | 'likes' = 'recommended';

const homeHubModule = {
  id: 'play',
  get title(): string { return t('nav.play.title'); },
  get subtitle(): string { return t('nav.play.sub'); },
  iconSvg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>`,
  render(): string {
    const region = getPreferredRegion();
    const regionLabel = t(`region.${region}`) !== `region.${region}` ? t(`region.${region}`) : t('region.TR');

    return `
      <div class="nexus-topbar">
        <div class="nexus-search-wrap">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.48)" stroke-width="2.2" style="flex-shrink: 0;">
            <circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input id="home-search-input" class="nexus-search-input" type="text" placeholder="${escapeAttr(t('home.searchPlaceholder'))}" autocomplete="off" />
          <button id="home-search-clear" class="nexus-search-clear" type="button" title="${escapeAttr(t('common.clear'))}">X</button>
          <button id="home-search-btn" class="nexus-search-btn" type="button">${t('common.search')}</button>
        </div>

        <div class="nexus-account-box">
          <button id="account-dropdown-trigger" class="nexus-account-trigger" type="button" aria-expanded="false" aria-haspopup="menu">
            <div id="active-acc-avatar-slot">
              <div style="width: 26px; height: 26px; border-radius: 50%; background: #27272a; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; font-size: 11px;">R</div>
            </div>
            <div style="display: flex; flex-direction: column; text-align: left;">
              <span style="font-size: 8.5px; color: rgba(255,255,255,0.45); font-weight: 700; letter-spacing: 0.4px;">${t('home.accountLabel')}</span>
              <span id="active-acc-name" style="font-size: 11.5px; color: #fff; font-weight: 600; max-width: 108px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${t('home.noAccount')}</span>
            </div>
            <svg class="acc-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.65)" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
          </button>

          <div id="account-dropdown-menu" class="nexus-account-dropdown" role="menu">
            <div style="padding: 6px 10px 8px; font-size: 10.5px; font-weight: 700; color: rgba(255,255,255,0.42); letter-spacing: 0.6px; display: flex; justify-content: space-between;">
              <span>${t('home.savedAccounts')}</span><span id="dropdown-acc-count">0</span>
            </div>
            <div id="dropdown-accounts-list" style="display: flex; flex-direction: column; gap: 3px; max-height: 230px; overflow-y: auto;"></div>
            <div style="border-top: 1px solid var(--nx-border); margin-top: 8px; padding-top: 8px;">
              <button id="btn-quick-add-acc" class="nexus-search-btn" type="button" style="width: 100%; padding: 8px; font-size: 12px;">${t('home.addAccountQuick')}</button>
            </div>
          </div>
        </div>
      </div>

      <div id="home-status-banner" class="nexus-status-strip">
        <div class="nexus-status-left">
          <span class="nexus-status-dot"></span>
          <span id="home-status-text" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${t('common.ready')}</span>
        </div>
        <span class="nexus-region-chip">${regionLabel}</span>
      </div>

      <section id="search-results-section" style="display: none;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 7px; gap: 10px;">
          <span id="search-results-title" style="font-size: 13px; font-weight: 700; color: #fff;">${t('home.searchResults')}</span>
          <button id="btn-close-search" class="nexus-filter-pill" type="button">${t('home.closeSearch')}</button>
        </div>
        <div id="search-results-grid" class="nexus-games-grid"></div>
      </section>

      <section id="home-friends-section" style="display: none;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 7px;">
          <span style="font-size: 13px; font-weight: 700; color: #fff;">${t('home.friends')} <span id="home-friends-online" style="font-size: 11px; color: #4ade80; font-weight: 600;"></span></span>
        </div>
        <div id="home-friends-rail" class="nx-friends-rail"></div>
      </section>

      <section id="continue-section">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 7px;">
          <span style="font-size: 13px; font-weight: 700; color: #fff;">${t('home.continue')}</span>
        </div>
        <div id="continue-games-grid" class="nexus-games-grid"></div>
      </section>

      <section id="discover-section" style="padding-bottom: 28px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 10px; flex-wrap: wrap;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 13px; font-weight: 700; color: #fff;">${t('home.discover')}</span>
            <span id="discover-count-badge" style="font-size: 10.5px; color: rgba(255,255,255,0.45); font-weight: 600;"></span>
          </div>
          <div class="nexus-filter-row">
            <button class="nexus-filter-pill ${savedDiscoverSort === 'recommended' ? 'is-active' : ''}" data-sort="recommended" type="button">${t('home.sortRec')}</button>
            <button class="nexus-filter-pill ${savedDiscoverSort === 'playing' ? 'is-active' : ''}" data-sort="playing" type="button">${t('home.sortPlaying')}</button>
            <button class="nexus-filter-pill ${savedDiscoverSort === 'likes' ? 'is-active' : ''}" data-sort="likes" type="button">${t('home.sortLikes')}</button>
            <button id="btn-refresh-discover" class="nexus-filter-pill" type="button" title="${escapeAttr(t('common.refresh'))}">${t('common.refresh')}</button>
          </div>
        </div>
        <div id="discover-games-grid" class="nexus-games-grid"></div>
        <div id="discover-scroll-sentinel" style="height: 16px; width: 100%;"></div>
      </section>
    `;
  },
  unmount(): void {
    if (homeCleanup) { homeCleanup(); homeCleanup = null; }
  },
  async mount(container: HTMLElement): Promise<void> {
    if (homeCleanup) { homeCleanup(); homeCleanup = null; }
    let isMounted = true;

    const searchInput = container.querySelector<HTMLInputElement>('#home-search-input');
    const searchClearBtn = container.querySelector<HTMLButtonElement>('#home-search-clear');
    const searchBtn = container.querySelector<HTMLButtonElement>('#home-search-btn');
    const searchSection = container.querySelector<HTMLElement>('#search-results-section');
    const searchTitle = container.querySelector<HTMLElement>('#search-results-title');
    const searchGrid = container.querySelector<HTMLElement>('#search-results-grid');
    const closeSearchBtn = container.querySelector<HTMLButtonElement>('#btn-close-search');

    const trigger = container.querySelector<HTMLButtonElement>('#account-dropdown-trigger');
    const menu = container.querySelector<HTMLElement>('#account-dropdown-menu');
    const dropdownList = container.querySelector<HTMLElement>('#dropdown-accounts-list');
    const dropdownCount = container.querySelector<HTMLElement>('#dropdown-acc-count');
    const avatarSlot = container.querySelector<HTMLElement>('#active-acc-avatar-slot');
    const nameEl = container.querySelector<HTMLElement>('#active-acc-name');
    const quickAddBtn = container.querySelector<HTMLButtonElement>('#btn-quick-add-acc');

    const statusText = container.querySelector<HTMLElement>('#home-status-text');
    const statusBanner = container.querySelector<HTMLElement>('#home-status-banner');
    const friendsSection = container.querySelector<HTMLElement>('#home-friends-section');
    const friendsRail = container.querySelector<HTMLElement>('#home-friends-rail');
    const friendsOnlineText = container.querySelector<HTMLElement>('#home-friends-online');
    const continueGrid = container.querySelector<HTMLElement>('#continue-games-grid');
    const discoverGrid = container.querySelector<HTMLElement>('#discover-games-grid');
    const discoverCountBadge = container.querySelector<HTMLElement>('#discover-count-badge');
    const scrollSentinel = container.querySelector<HTMLElement>('#discover-scroll-sentinel');
    const refreshDiscoverBtn = container.querySelector<HTMLButtonElement>('#btn-refresh-discover');
    const sortButtons = container.querySelectorAll<HTMLButtonElement>('.nexus-filter-pill[data-sort]');

    let currentContinueGames: any[] = [];
    let allDiscoverGames: any[] = [];
    let sortedDiscoverGames: any[] = [];
    let currentFriendsList: any[] = [];
    let renderedDiscoverCount = 0;
    const BATCH_SIZE = 30;

    let searchTimer: ReturnType<typeof setTimeout> | null = null;
    let searchRequestToken = 0;
    let feedRequestToken = 0;
    let isSwitchingAccount = false;
    let staleThumbRefreshTriggered = false;

    const setStatus = (msg: string, isSuccess = false): void => {
      if (!isMounted) return;
      if (statusText) statusText.textContent = msg;
      if (statusBanner) statusBanner.classList.toggle('is-success', isSuccess);
    };

    const setDropdownOpen = (open: boolean): void => {
      if (!menu || !trigger) return;
      menu.classList.toggle('is-open', open);
      trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (trigger?.contains(target) || menu?.contains(target)) return;
      setDropdownOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setDropdownOpen(false); };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeyDown);

    const renderGameCardHTML = (game: any): string => {
      const thumb = game.thumbnailUrl || game.remoteThumbnailUrl || FALLBACK_THUMB;
      const remoteThumb = game.remoteThumbnailUrl || '';
      const safeName = escapeAttr(game.name || 'Roblox');
      return `
        <div class="nexus-game-card">
          <div class="nexus-game-thumb-wrap">
            <img class="nexus-game-thumb" loading="lazy" decoding="async" draggable="false" src="${escapeAttr(thumb)}" data-remote="${escapeAttr(remoteThumb)}" alt="${safeName}" referrerpolicy="no-referrer" />
            <span class="nexus-game-live-badge"><span class="nexus-live-dot"></span>${formatPlayerCount(game.playing || 0)}</span>
          </div>
          <div class="nexus-game-body">
            <div class="nexus-game-title" title="${safeName}">${safeName}</div>
            <div class="nexus-game-meta">
              <span class="nexus-game-like">${t('home.likePct', { pct: game.likeRatio ?? 0 })}</span>
              <button class="btn-card-play nexus-game-play-btn" data-place="${escapeAttr(String(game.placeId || ''))}" data-universe="${escapeAttr(String(game.universeId || ''))}" data-thumb="${escapeAttr(thumb)}" data-name="${safeName}" type="button" title="${escapeAttr(t('home.launchGame'))}">${PLAY_ICON_SVG}</button>
            </div>
          </div>
        </div>
      `;
    };

    const renderContinueGrid = (): void => {
      if (!continueGrid) return;
      continueGrid.innerHTML =
        currentContinueGames.length > 0
          ? currentContinueGames.map(renderGameCardHTML).join('')
          : `<div class="nexus-tile" style="grid-column: 1 / -1;"><span class="nx-row-desc">${t('home.noRecentGames')}</span></div>`;
      bindCardEvents(continueGrid);
    };

    const promoteGameToContinueFront = (played: {
      placeId: string;
      universeId?: number;
      name: string;
      thumbnailUrl?: string;
    }): void => {
      if (!played.placeId) return;
      const existing =
        currentContinueGames.find((g) => String(g.placeId) === String(played.placeId)) ||
        allDiscoverGames.find((g) => String(g.placeId) === String(played.placeId));

      const card = existing
        ? { ...existing }
        : {
            universeId: played.universeId || 0,
            placeId: played.placeId,
            name: played.name || 'Roblox',
            playing: 0,
            likeRatio: 90,
            thumbnailUrl: played.thumbnailUrl || FALLBACK_THUMB
          };

      currentContinueGames = [
        card,
        ...currentContinueGames.filter(
          (g) =>
            String(g.placeId) !== String(played.placeId) &&
            (!card.universeId || Number(g.universeId) !== Number(card.universeId))
        )
      ].slice(0, 14);

      renderContinueGrid();
      writeCachedFeed(getSelectedAccountId() || undefined, {
        continueGames: currentContinueGames,
        discoverGames: allDiscoverGames
      });
    };

    const bindCardEvents = (root: ParentNode): void => {
      root.querySelectorAll<HTMLImageElement>('img.nexus-game-thumb:not([data-bound])').forEach((img) => {
        img.setAttribute('data-bound', '1');
        img.addEventListener('error', () => {
          const tries = Number(img.getAttribute('data-retry') || 0);
          const original = img.getAttribute('src') || '';
          const remoteFallback = img.getAttribute('data-remote') || '';

          if (original.startsWith('file:') && remoteFallback && img.src !== remoteFallback) {
            img.setAttribute('src', remoteFallback);
            img.src = remoteFallback;
            return;
          }

          if (original.startsWith('file:')) {
            if (img.src !== FALLBACK_THUMB) img.src = FALLBACK_THUMB;
            if (!staleThumbRefreshTriggered) {
              staleThumbRefreshTriggered = true;
              void loadHomeFeed(getSelectedAccountId() || undefined, true);
            }
            return;
          }

          if (tries < 2 && original && original !== FALLBACK_THUMB) {
            img.setAttribute('data-retry', String(tries + 1));
            setTimeout(() => { img.src = original; }, 600 * (tries + 1));
            return;
          }
          if (img.src !== FALLBACK_THUMB) img.src = FALLBACK_THUMB;
        });
      });

      root.querySelectorAll<HTMLButtonElement>('.btn-card-play:not([data-bound])').forEach((btn) => {
        btn.setAttribute('data-bound', '1');
        btn.addEventListener('click', () => {
          const placeId = btn.getAttribute('data-place') || '';
          const universeId = Number(btn.getAttribute('data-universe') || 0);
          const gameName = btn.getAttribute('data-name') || 'Roblox';
          const thumbUrl = btn.getAttribute('data-thumb') || '';
          const activeAccId = getSelectedAccountId();
          if (!activeAccId) {
            setStatus(t('home.selectAccountFirst'), false);
            return;
          }

          openJoinGameModal({
            gameName,
            placeId,
            universeId: universeId || undefined,
            thumbnailUrl: thumbUrl,
            friends: currentFriendsList,
            onJoinFriend: async (friend) => {
              promoteGameToContinueFront({ placeId, universeId: universeId || undefined, name: gameName, thumbnailUrl: thumbUrl });
              setStatus(t('home.joiningFriend', { name: friend.displayName }), false);
              const res = await launcherAPI.friends.join(activeAccId, friend.id, friend.displayName, friend.placeId, friend.gameId);
              setStatus(res.message, res.success);
            },
            onLaunchNormal: async () => {
              promoteGameToContinueFront({ placeId, universeId: universeId || undefined, name: gameName, thumbnailUrl: thumbUrl });
              setStatus(t('home.findingServer', { name: gameName }), false);
              const res = await launcherAPI.accounts.launch(activeAccId, placeId, getPreferredRegion());
              setStatus(res.message, res.success);
            }
          });
        });
      });
    };

    const appendNextDiscoverBatch = (): void => {
      if (!discoverGrid || renderedDiscoverCount >= sortedDiscoverGames.length) return;
      const nextSlice = sortedDiscoverGames.slice(renderedDiscoverCount, renderedDiscoverCount + BATCH_SIZE);
      if (nextSlice.length === 0) return;
      discoverGrid.insertAdjacentHTML('beforeend', nextSlice.map(renderGameCardHTML).join(''));
      renderedDiscoverCount += nextSlice.length;
      bindCardEvents(discoverGrid);
    };

    const rebuildDiscoverGrid = (): void => {
      if (!discoverGrid) return;
      sortedDiscoverGames = [...allDiscoverGames];
      if (savedDiscoverSort === 'playing') sortedDiscoverGames.sort((a, b) => Number(b.playing || 0) - Number(a.playing || 0));
      else if (savedDiscoverSort === 'likes') sortedDiscoverGames.sort((a, b) => Number(b.likeRatio || 0) - Number(a.likeRatio || 0));
      discoverGrid.innerHTML = '';
      renderedDiscoverCount = 0;
      if (discoverCountBadge) discoverCountBadge.textContent = sortedDiscoverGames.length > 0 ? t('home.gameCount', { count: sortedDiscoverGames.length }) : '';
      appendNextDiscoverBatch();
    };

    const stageRoot = document.getElementById('stage-root');
    const scrollObserver = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) appendNextDiscoverBatch(); },
      { root: stageRoot, rootMargin: '600px 0px' }
    );
    if (scrollSentinel) scrollObserver.observe(scrollSentinel);

    homeCleanup = () => {
      isMounted = false;
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
      scrollObserver.disconnect();
      if (searchTimer) clearTimeout(searchTimer);
    };

    trigger?.addEventListener('click', (e) => {
      e.stopPropagation();
      setDropdownOpen(!(menu?.classList.contains('is-open') ?? false));
    });

    const applyFeedToDOM = (feed: { continueGames: any[]; discoverGames: any[] }): void => {
      if (!isMounted) return;
      currentContinueGames = Array.isArray(feed?.continueGames) ? [...feed.continueGames] : [];
      allDiscoverGames = Array.isArray(feed?.discoverGames) ? feed.discoverGames : [];
      renderContinueGrid();
      rebuildDiscoverGrid();
    };

    const renderHomeFriendsRail = (accountId: string, list: any[]): void => {
      if (!friendsSection || !friendsRail) return;
      currentFriendsList = list;
      if (list.length === 0) {
        friendsSection.style.display = 'none';
        return;
      }

      friendsSection.style.display = 'block';
      const playingCount = list.filter((f) => f.presenceType === 2).length;
      if (friendsOnlineText) {
        friendsOnlineText.textContent =
          playingCount > 0 ? t('home.inGameCount', { count: playingCount }) : t('home.peopleCount', { count: list.length });
      }

      friendsRail.innerHTML = list
        .slice(0, 25)
        .map((f) => {
          const isPlaying = f.presenceType === 2;
          const dot = isPlaying ? '#00e676' : f.presenceType === 1 ? '#00b0ff' : f.presenceType === 3 ? '#ffab00' : '#6b7280';
          const sub = isPlaying
            ? escapeAttr(f.lastLocation || t('home.inGame'))
            : f.presenceType === 1
              ? t('home.online')
              : f.presenceType === 3
                ? t('home.studio')
                : t('home.offline');

          return `
            <div class="nx-friend-pill ${isPlaying ? 'is-playing' : ''}">
              <div style="display: flex; align-items: center; gap: 8px; min-width: 0;">
                <div style="position: relative; width: 34px; height: 34px; flex-shrink: 0;">
                  ${renderAvatarHTML({ displayName: f.displayName, avatarUrl: f.avatarUrl }, 34, isPlaying)}
                  <span style="position: absolute; right: -1px; bottom: -1px; width: 10px; height: 10px; border-radius: 50%; background: ${dot}; border: 2px solid #0b0c10;"></span>
                </div>
                <div style="display: flex; flex-direction: column; min-width: 0;">
                  <span style="font-size: 11.5px; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeAttr(f.displayName)}</span>
                  <span title="${sub}" style="font-size: 10px; color: ${isPlaying ? '#4ade80' : 'rgba(255,255,255,0.48)'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${sub}</span>
                </div>
              </div>
              ${isPlaying ? `<button class="home-fr-join-btn" data-uid="${f.id}" type="button" style="width: 100%; background: #00e676; border: none; color: #050507; padding: 5px; border-radius: 7px; font-size: 11px; font-weight: 800; cursor: pointer;">${t('home.join')}</button>` : ''}
            </div>
          `;
        })
        .join('');

      bindAvatarFallbacks(friendsRail);
      friendsRail.querySelectorAll<HTMLButtonElement>('.home-fr-join-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = Number(btn.getAttribute('data-uid') || 0);
          const friend = currentFriendsList.find((x) => Number(x.id) === uid);
          if (!friend) return;
          btn.disabled = true;
          if (friend.placeId) {
            promoteGameToContinueFront({
              placeId: String(friend.placeId),
              universeId: friend.universeId || undefined,
              name: friend.lastLocation || 'Roblox'
            });
          }
          setStatus(t('home.joiningFriend', { name: friend.displayName }), false);
          const res = await launcherAPI.friends.join(accountId, friend.id, friend.displayName, friend.placeId, friend.gameId);
          setStatus(res.message, res.success);
          btn.disabled = false;
        });
      });
    };

    const loadHomeFriends = async (accountId?: string, retryCount = 0): Promise<void> => {
      if (!accountId || !friendsSection || !friendsRail) return;
      const cacheKey = `nexus-friends-cache-v1:${accountId}`;

      if (retryCount === 0) {
        try {
          const raw = localStorage.getItem(cacheKey);
          if (raw) {
            const cached = JSON.parse(raw);
            if (Array.isArray(cached) && cached.length > 0) renderHomeFriendsRail(accountId, cached);
          }
        } catch {}

        if (currentFriendsList.length === 0) {
          friendsSection.style.display = 'block';
          if (friendsOnlineText) friendsOnlineText.textContent = `• ${t('common.loading')}`;
          friendsRail.innerHTML = `<div class="nexus-tile" style="width: 100%; padding: 12px 14px;"><span class="nx-row-desc">${t('home.loadingFriends')}</span></div>`;
        }
      }

      try {
        const list: any[] = await launcherAPI.friends.getList(accountId);
        if (!isMounted) return;
        const arr = Array.isArray(list) ? list : [];

        if (arr.length > 0) {
          try { localStorage.setItem(cacheKey, JSON.stringify(arr)); } catch {}
          renderHomeFriendsRail(accountId, arr);
          return;
        }
        if (retryCount < 1) {
          setTimeout(() => void loadHomeFriends(accountId, retryCount + 1), 1500);
          return;
        }
        if (currentFriendsList.length === 0) friendsSection.style.display = 'none';
      } catch {
        if (retryCount < 1 && isMounted) setTimeout(() => void loadHomeFriends(accountId, retryCount + 1), 1500);
        else if (currentFriendsList.length === 0) friendsSection.style.display = 'none';
      }
    };

    const loadHomeFeed = async (accountId?: string, forceRefresh = false): Promise<void> => {
      const cached = readCachedFeed(accountId);
      const hasCached = cached && (cached.data.discoverGames.length > 0 || cached.data.continueGames.length > 0);
      if (hasCached && cached) {
        applyFeedToDOM(cached.data);
        if (!forceRefresh && Date.now() - cached.updatedAt < FEED_FRESH_TTL_MS) return;
      } else {
        if (continueGrid) continueGrid.innerHTML = `<div class="nexus-tile" style="grid-column: 1 / -1;"><span class="nx-row-desc">${t('home.loadingGames')}</span></div>`;
        if (discoverGrid) discoverGrid.innerHTML = `<div class="nexus-tile" style="grid-column: 1 / -1;"><span class="nx-row-desc">${t('home.loadingDiscover')}</span></div>`;
      }
      const myToken = ++feedRequestToken;
      const freshFeed = await launcherAPI.accounts.getHomeFeed(accountId);
      if (!isMounted || myToken !== feedRequestToken) return;
      writeCachedFeed(accountId, freshFeed);
      applyFeedToDOM(freshFeed);
    };

    sortButtons.forEach((btn) =>
      btn.addEventListener('click', () => {
        const sortKey = btn.getAttribute('data-sort') as 'recommended' | 'playing' | 'likes';
        if (!sortKey) return;
        savedDiscoverSort = sortKey;
        sortButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
        rebuildDiscoverGrid();
      })
    );

    refreshDiscoverBtn?.addEventListener('click', async () => {
      refreshDiscoverBtn.disabled = true;
      setStatus(t('home.refreshing'), false);
      const activeAcc = getSelectedAccountId() || undefined;
      await Promise.all([loadHomeFeed(activeAcc, true), loadHomeFriends(activeAcc)]);
      setStatus(t('home.refreshed'), true);
      refreshDiscoverBtn.disabled = false;
    });

    const clearSearch = (): void => {
      searchRequestToken++;
      if (searchInput) searchInput.value = '';
      if (searchClearBtn) searchClearBtn.style.display = 'none';
      if (searchSection) searchSection.style.display = 'none';
      if (searchGrid) searchGrid.innerHTML = '';
    };

    const executeSearch = async (rawQuery: string): Promise<void> => {
      const q = rawQuery.trim();
      if (!q) { clearSearch(); return; }
      const myToken = ++searchRequestToken;
      if (searchSection) searchSection.style.display = 'block';
      if (searchTitle) searchTitle.textContent = t('home.searchingFor', { q });
      if (searchGrid) searchGrid.innerHTML = `<div class="nexus-tile" style="grid-column: 1 / -1;"><span class="nx-row-desc">${t('home.searchingGames')}</span></div>`;

      const results: any[] = await launcherAPI.accounts.searchGames(q, getSelectedAccountId() || undefined);
      if (!isMounted || myToken !== searchRequestToken) return;
      if (searchTitle) searchTitle.textContent = t('home.searchResultCount', { q, count: results.length });
      if (!searchGrid) return;
      if (results.length === 0) {
        searchGrid.innerHTML = `<div class="nexus-tile" style="grid-column: 1 / -1;"><span class="nx-row-desc">${t('home.noMatch')}</span></div>`;
        return;
      }
      searchGrid.innerHTML = results.map(renderGameCardHTML).join('');
      bindCardEvents(searchGrid);
    };

    searchInput?.addEventListener('input', () => {
      const val = searchInput.value;
      if (searchClearBtn) searchClearBtn.style.display = val.trim().length > 0 ? 'flex' : 'none';
      if (searchTimer) clearTimeout(searchTimer);
      if (val.trim().length === 0) { clearSearch(); return; }
      if (val.trim().length >= 2) searchTimer = setTimeout(() => void executeSearch(val), 450);
    });
    searchInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { if (searchTimer) clearTimeout(searchTimer); void executeSearch(searchInput.value); } });
    searchBtn?.addEventListener('click', () => { if (searchTimer) clearTimeout(searchTimer); void executeSearch(searchInput?.value || ''); });
    searchClearBtn?.addEventListener('click', () => { clearSearch(); searchInput?.focus(); });
    closeSearchBtn?.addEventListener('click', () => clearSearch());

    const renderAccountsDropdown = (accounts: any[]): string | undefined => {
      let currentAccId = getSelectedAccountId();
      if (dropdownCount) dropdownCount.textContent = String(accounts.length);
      if (accounts.length > 0) {
        if (!currentAccId || !accounts.some((a) => a.id === currentAccId)) {
          currentAccId = accounts[0].id;
          setSelectedAccountId(currentAccId);
        }
        const selectedObj = accounts.find((a) => a.id === currentAccId) || accounts[0];
        if (avatarSlot) { avatarSlot.innerHTML = renderAvatarHTML(selectedObj, 26, true); bindAvatarFallbacks(avatarSlot); }
        if (nameEl) nameEl.textContent = selectedObj.displayName;
        if (dropdownList) {
          dropdownList.innerHTML = accounts
            .map(
              (acc) => `
              <button type="button" class="dropdown-acc-item ${acc.id === currentAccId ? 'is-active' : ''}" data-id="${escapeAttr(acc.id)}">
                <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
                  ${renderAvatarHTML(acc, 28, acc.id === currentAccId)}
                  <div style="display: flex; flex-direction: column; min-width: 0;">
                    <span style="font-size: 12px; font-weight: 600; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeAttr(acc.displayName)}</span>
                    <span style="font-size: 10px; color: rgba(255,255,255,0.48); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">@${escapeAttr(acc.username)}</span>
                  </div>
                </div>
                ${acc.id === currentAccId ? `<span style="color: var(--nx-accent); font-size: 12px; font-weight: 700;">${t('common.active')}</span>` : ''}
              </button>
            `
            )
            .join('');
          bindAvatarFallbacks(dropdownList);
          dropdownList.querySelectorAll<HTMLButtonElement>('.dropdown-acc-item').forEach((item) => {
            item.addEventListener('click', async (e) => {
              e.stopPropagation();
              const id = item.getAttribute('data-id');
              if (!id || isSwitchingAccount) return;
              if (id === getSelectedAccountId()) { setDropdownOpen(false); return; }
              isSwitchingAccount = true;
              currentFriendsList = [];
              setSelectedAccountId(id);
              setDropdownOpen(false);
              try {
                renderAccountsDropdown(readCachedAccounts());
                void loadHomeFriends(id);
                await loadHomeFeed(id, false);
              } finally {
                isSwitchingAccount = false;
              }
            });
          });
        }
        setStatus(t('home.activeAccount', { user: selectedObj.username }), true);
        return currentAccId;
      } else {
        if (avatarSlot) avatarSlot.innerHTML = renderAvatarHTML({ displayName: '?' }, 26, false);
        if (nameEl) nameEl.textContent = t('home.noAccount');
        if (dropdownList) dropdownList.innerHTML = `<div style="padding: 12px 10px; font-size: 12px; color: rgba(255,255,255,0.5); text-align: center;">${t('home.noAccountSaved')}</div>`;
        setStatus(t('home.noAccountHint'), false);
        return undefined;
      }
    };

    quickAddBtn?.addEventListener('click', async (e) => {
      e.stopPropagation();
      setDropdownOpen(false);
      setStatus(t('home.loginOpening'), false);
      const res = await launcherAPI.accounts.addViaLogin('');
      if (res.success && res.account) setSelectedAccountId(res.account.id);
      const freshAccounts = await launcherAPI.accounts.getAll();
      writeCachedAccounts(freshAccounts);
      const activeId = renderAccountsDropdown(freshAccounts);
      void loadHomeFriends(activeId);
      await loadHomeFeed(activeId, true);
      setStatus(res.message, res.success);
    });

    const cachedAccounts = readCachedAccounts();
    const initialAccId = cachedAccounts.length > 0 ? renderAccountsDropdown(cachedAccounts) : getSelectedAccountId() || undefined;
    const initialCache = readCachedFeed(initialAccId);
    if (initialCache && (initialCache.data.discoverGames.length > 0 || initialCache.data.continueGames.length > 0)) {
      applyFeedToDOM(initialCache.data);
    }

    const freshAccounts: any[] = await launcherAPI.accounts.getAll();
    if (!isMounted) return;
    writeCachedAccounts(freshAccounts);
    const activeId = renderAccountsDropdown(freshAccounts);
    void loadHomeFriends(activeId);
    await loadHomeFeed(activeId, false);
  }
};

// ========================================================
// 2. ROBLOX AYARLARI (ALLOWLIST UYUMLU + CRASH HANDLER)
// ========================================================
const RENDERER_FLAGS: Record<string, string> = {
  d3d11: 'FFlagDebugGraphicsPreferD3D11',
  vulkan: 'FFlagDebugGraphicsPreferVulkan',
  opengl: 'FFlagDebugGraphicsPreferOpenGL'
};

const DISALLOWED_LEGACY_FLAGS = [
  'FFlagDebugGraphicsPreferD3D11FL10',
  'FFlagDebugGraphicsDisableDirect3D11',
  'DFFlagDebugRenderForceTechnologyVoxel',
  'FFlagDebugForceFutureIsBrightPhase2',
  'FFlagDebugForceFutureIsBrightPhase3',
  'FIntRenderShadowIntensity',
  'FFlagDisablePostFx',
  'FFlagDebugDisableTelemetryEphemeralCounter',
  'FFlagDebugDisableTelemetryEphemeralStat',
  'FFlagDebugDisableTelemetryEventIngest',
  'FFlagDebugDisableTelemetryPoint',
  'FFlagDebugDisableTelemetryV2Counter',
  'FFlagDebugDisableTelemetryV2Event',
  'FFlagDebugDisableTelemetryV2Stat'
];

let isMultiLaunchActive = false;
let rsetCleanup: (() => void) | null = null;

const robloxSettingsModule = {
  id: 'roblox-settings',
  get title(): string { return t('nav.rset.title'); },
  get subtitle(): string { return t('nav.rset.sub'); },
  iconSvg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`,
  render(): string {
    const ticks = [t('rset.default'), '60', '120', '144', '240', '360', '∞'];
    const ticksHtml = ticks
      .map((tick, idx) => {
        const ratio = idx / (ticks.length - 1);
        const pos =
          idx === 0
            ? 'left:0;transform:none;'
            : idx === ticks.length - 1
              ? 'right:0;left:auto;transform:none;'
              : `left:calc(9px + (100% - 18px) * ${ratio});transform:translateX(-50%);`;
        return `<button type="button" class="nx-fps-tick" data-idx="${idx}" style="${pos}">${tick}</button>`;
      })
      .join('');

    const isEn = getLang() === 'en';

    return `
      <header class="nexus-page-head">
        <div>
          <h1 class="nexus-page-title">${t('rset.title')}</h1>
          <p class="nexus-page-sub">${t('rset.sub')}</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button id="preset-max-fps" class="nexus-preset-btn" type="button">${t('rset.presetFps')}</button>
          <button id="preset-ultra-graphics" class="nexus-preset-btn" type="button" style="border-color:rgba(96,165,250,0.4);color:#93c5fd;">${t('rset.presetGraphics')}</button>
          <button id="preset-reset-all" class="nexus-preset-btn" type="button" style="border-color:rgba(255,70,90,0.35);color:#ff6b81;">${t('common.reset')}</button>
          <div id="rset-status-banner" class="status-banner"><span class="status-indicator"></span><span id="rset-status-text">${t('common.ready')}</span></div>
        </div>
      </header>

      <section class="nx-group">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('rset.fpsTitle')}</span>
          <span class="nx-group-hint">${t('rset.fpsHint')}</span>
        </div>
        <div class="nx-fps-row">
          <div class="nx-fps-slider-box">
            <input id="fps-limit-slider" class="nx-fps-slider" type="range" min="0" max="${ticks.length - 1}" step="1" value="0" />
            <div id="fps-limit-ticks" class="nx-fps-ticks">${ticksHtml}</div>
          </div>
          <div id="fps-limit-readout" class="nx-fps-readout">${t('rset.default')}</div>
        </div>
      </section>

      <section class="nx-group" style="z-index:30;">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('rset.gfxTitle')}</span>
          <span class="nx-group-hint">${t('rset.gfxHint')}</span>
        </div>
        <div class="nexus-select-grid">
          <div class="nexus-field">
            <span class="nexus-field-label">${t('rset.renderer')}</span>
            ${renderCustomSelectHTML(
              'rset-dd-renderer',
              [
                { value: 'auto', label: t('rset.renderer.auto') },
                { value: 'd3d11', label: t('rset.renderer.d3d11') },
                { value: 'vulkan', label: 'Vulkan' },
                { value: 'opengl', label: 'OpenGL' }
              ],
              'auto'
            )}
          </div>
          <div class="nexus-field">
            <span class="nexus-field-label">${t('rset.texture')}</span>
            ${renderCustomSelectHTML(
              'rset-dd-texture',
              [
                { value: 'default', label: t('rset.default') },
                { value: '0', label: t('rset.texture.0') },
                { value: '1', label: t('rset.texture.1') },
                { value: '2', label: t('rset.texture.2') },
                { value: '3', label: t('rset.texture.3') }
              ],
              'default'
            )}
          </div>
          <div class="nexus-field">
            <span class="nexus-field-label">${t('rset.msaa')}</span>
            ${renderCustomSelectHTML(
              'rset-dd-msaa',
              [
                { value: 'default', label: t('rset.default') },
                { value: '0', label: t('rset.msaa.0') },
                { value: '2', label: '2x MSAA' },
                { value: '4', label: '4x MSAA' },
                { value: '8', label: '8x MSAA' }
              ],
              'default'
            )}
          </div>
          <div class="nexus-field">
            <span class="nexus-field-label">${t('rset.frm')}</span>
            ${renderCustomSelectHTML(
              'rset-dd-frm',
              [
                { value: 'default', label: t('rset.frm.def') },
                { value: '1', label: t('rset.frm.1') },
                { value: '5', label: t('rset.frm.5') },
                { value: '10', label: t('rset.frm.10') },
                { value: '21', label: t('rset.frm.21') }
              ],
              'default'
            )}
          </div>
        </div>
      </section>

      <section class="nx-group">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('rset.mlTitle')}</span>
          <span id="rset-ml-badge" class="nx-group-hint">${isMultiLaunchActive ? t('rset.mlOn') : t('rset.mlOff')}</span>
        </div>
        <div class="nx-setting-list">
          <div id="rset-toggle-multilaunch" class="nx-setting-row ${isMultiLaunchActive ? 'is-on' : ''}">
            <div class="nx-row-meta">
              <span class="nx-row-title">${t('rset.mlRowTitle')}</span>
              <span class="nx-row-desc">${t('rset.mlRowDesc')}</span>
            </div>
            <div class="nexus-switch"></div>
          </div>
        </div>
      </section>

      <section class="nx-group" style="margin-bottom:24px;">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('rset.optTitle')}</span>
          <span class="nx-group-hint">${t('rset.optHint')}</span>
        </div>
        <div class="nx-setting-list">
          <div class="nx-setting-row" data-toggle="noGrass">
            <div class="nx-row-meta"><span class="nx-row-title">${t('rset.noGrass.t')}</span><span class="nx-row-desc">${t('rset.noGrass.d')}</span></div>
            <div class="nexus-switch"></div>
          </div>
          <div class="nx-setting-row" data-toggle="reduceGrassMotion">
            <div class="nx-row-meta"><span class="nx-row-title">${t('rset.grassMotion.t')}</span><span class="nx-row-desc">${t('rset.grassMotion.d')}</span></div>
            <div class="nexus-switch"></div>
          </div>
          <div class="nx-setting-row" data-toggle="lowLod">
            <div class="nx-row-meta"><span class="nx-row-title">${t('rset.lowLod.t')}</span><span class="nx-row-desc">${t('rset.lowLod.d')}</span></div>
            <div class="nexus-switch"></div>
          </div>
          <div class="nx-setting-row" data-toggle="pauseVoxelizer">
            <div class="nx-row-meta"><span class="nx-row-title">${t('rset.voxel.t')}</span><span class="nx-row-desc">${t('rset.voxel.d')}</span></div>
            <div class="nexus-switch"></div>
          </div>
          <div class="nx-setting-row" data-toggle="graySky">
            <div class="nx-row-meta"><span class="nx-row-title">${t('rset.graySky.t')}</span><span class="nx-row-desc">${t('rset.graySky.d')}</span></div>
            <div class="nexus-switch"></div>
          </div>
          <div class="nx-setting-row" data-toggle="disableDpi">
            <div class="nx-row-meta"><span class="nx-row-title">${t('rset.dpi.t')}</span><span class="nx-row-desc">${t('rset.dpi.d')}</span></div>
            <div class="nexus-switch"></div>
          </div>
          <div class="nx-setting-row" data-toggle="altEnter">
            <div class="nx-row-meta"><span class="nx-row-title">${t('rset.altEnter.t')}</span><span class="nx-row-desc">${t('rset.altEnter.d')}</span></div>
            <div class="nexus-switch"></div>
          </div>
          <div id="rset-toggle-kill-crash" class="nx-setting-row">
            <div class="nx-row-meta">
              <span class="nx-row-title">${isEn ? 'Disable RobloxCrashHandler' : "RobloxCrashHandler'ı Kapat"}</span>
              <span class="nx-row-desc">${isEn ? 'Automatically closes RobloxCrashHandler.exe after launch to save RAM and CPU.' : 'Oyun açıldıktan sonra arka planda çalışan RobloxCrashHandler.exe işlemini kapatarak RAM ve işlemci tasarrufu sağlar.'}</span>
            </div>
            <div class="nexus-switch"></div>
          </div>
        </div>
      </section>
    `;
  },
  unmount(): void {
    if (rsetCleanup) { rsetCleanup(); rsetCleanup = null; }
  },
  async mount(container: HTMLElement): Promise<void> {
    if (rsetCleanup) { rsetCleanup(); rsetCleanup = null; }

    const FPS_VALUES = [0, 60, 120, 144, 240, 360, 9999];
    const statusBanner = container.querySelector<HTMLElement>('#rset-status-banner');
    const statusText = container.querySelector<HTMLElement>('#rset-status-text');
    const fpsSlider = container.querySelector<HTMLInputElement>('#fps-limit-slider');
    const fpsReadout = container.querySelector<HTMLElement>('#fps-limit-readout');
    const fpsTicks = container.querySelectorAll<HTMLButtonElement>('#fps-limit-ticks .nx-fps-tick');
    const toggleRows = container.querySelectorAll<HTMLElement>('.nx-setting-row[data-toggle]');
    const mlRow = container.querySelector<HTMLElement>('#rset-toggle-multilaunch');
    const mlBadge = container.querySelector<HTMLElement>('#rset-ml-badge');
    const killCrashRow = container.querySelector<HTMLElement>('#rset-toggle-kill-crash');

    let killCrashEnabled = false;
    try {
      const prefs = await launcherAPI.roblox.getPrefs?.();
      killCrashEnabled = Boolean(prefs?.killCrashHandler);
      killCrashRow?.classList.toggle('is-on', killCrashEnabled);
    } catch {}

    killCrashRow?.addEventListener('click', async () => {
      killCrashEnabled = !killCrashEnabled;
      killCrashRow.classList.toggle('is-on', killCrashEnabled);
      try {
        await launcherAPI.roblox.setPrefs?.({ killCrashHandler: killCrashEnabled });
      } catch {}
    });

    let currentFlags: Record<string, string | number | boolean> = {};
    let mlBusy = false;

    const state = {
      fps: 0,
      renderer: 'auto',
      texture: 'default',
      msaa: 'default',
      frmQuality: 'default',
      noGrass: false,
      reduceGrassMotion: false,
      lowLod: false,
      pauseVoxelizer: false,
      graySky: false,
      disableDpi: false,
      altEnter: false
    };

    const isFlagTrue = (v: unknown): boolean => v === true || v === 'True' || v === 'true';
    const isFlagFalse = (v: unknown): boolean => v === false || v === 'False' || v === 'false';

    const setStatus = (msg: string, isSuccess = false): void => {
      if (statusText) statusText.textContent = msg;
      if (statusBanner) statusBanner.classList.toggle('is-success', isSuccess);
    };

    const allSelects = Array.from(container.querySelectorAll<HTMLElement>('.nx-select'));
    const closeAllSelects = (except?: HTMLElement): void => {
      allSelects.forEach((el) => { if (el !== except) el.classList.remove('is-open'); });
    };

    const onOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && !allSelects.some((s) => s.contains(target))) closeAllSelects();
    };
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') closeAllSelects(); };
    document.addEventListener('click', onOutsideClick);
    document.addEventListener('keydown', onEsc);
    rsetCleanup = () => {
      document.removeEventListener('click', onOutsideClick);
      document.removeEventListener('keydown', onEsc);
    };

    const setCustomSelectValue = (id: string, value: string): void => {
      const el = container.querySelector<HTMLElement>(`#${id}`);
      if (!el) return;
      el.setAttribute('data-value', value);
      const labelEl = el.querySelector<HTMLElement>('.nx-select-label');
      el.querySelectorAll<HTMLButtonElement>('.nx-select-option').forEach((opt) => {
        const match = opt.getAttribute('data-value') === value;
        opt.classList.toggle('is-selected', match);
        const check = opt.querySelector<HTMLElement>('.nx-opt-check');
        if (check) check.style.opacity = match ? '1' : '0';
        if (match && labelEl) {
          const textSpan = opt.querySelector('span');
          if (textSpan) labelEl.textContent = textSpan.textContent;
        }
      });
    };

    const bindCustomSelect = (id: string, onChange: (val: string) => void): void => {
      const el = container.querySelector<HTMLElement>(`#${id}`);
      if (!el) return;
      el.querySelector<HTMLButtonElement>('.nx-select-trigger')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !el.classList.contains('is-open');
        closeAllSelects(el);
        el.classList.toggle('is-open', willOpen);
      });
      el.querySelectorAll<HTMLButtonElement>('.nx-select-option').forEach((opt) => {
        opt.addEventListener('click', (e) => {
          e.stopPropagation();
          const val = opt.getAttribute('data-value') || '';
          setCustomSelectValue(id, val);
          el.classList.remove('is-open');
          onChange(val);
        });
      });
    };

    const getFpsStepIndex = (fps: number): number => {
      if (!Number.isFinite(fps) || fps <= 0) return 0;
      if (fps >= 500) return FPS_VALUES.length - 1;
      let bestIdx = 1;
      let bestDiff = Infinity;
      for (let i = 1; i < FPS_VALUES.length - 1; i++) {
        const diff = Math.abs(FPS_VALUES[i] - fps);
        if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
      }
      return bestIdx;
    };

    const updateFpsSliderUI = (): void => {
      const idx = getFpsStepIndex(state.fps);
      const pct = (idx / (FPS_VALUES.length - 1)) * 100;
      if (fpsSlider) {
        fpsSlider.value = String(idx);
        fpsSlider.style.background = `linear-gradient(to right, #3b82f6 0%, #60a5fa ${pct}%, rgba(255,255,255,0.12) ${pct}%)`;
      }
      if (fpsReadout) {
        if (state.fps <= 0) fpsReadout.textContent = t('rset.default');
        else if (state.fps >= 500) fpsReadout.textContent = '∞ FPS';
        else fpsReadout.textContent = `${state.fps} FPS`;
      }
      fpsTicks.forEach((btn, i) => btn.classList.toggle('is-active', i === idx));
    };

    const syncUIFromState = (): void => {
      updateFpsSliderUI();
      setCustomSelectValue('rset-dd-renderer', state.renderer);
      setCustomSelectValue('rset-dd-texture', state.texture);
      setCustomSelectValue('rset-dd-msaa', state.msaa);
      setCustomSelectValue('rset-dd-frm', state.frmQuality);
      toggleRows.forEach((row) => {
        const key = row.getAttribute('data-toggle') as keyof typeof state;
        if (key && typeof state[key] === 'boolean') row.classList.toggle('is-on', Boolean(state[key]));
      });
    };

    const readStateFromFlags = (flags: Record<string, any>): void => {
      const targetFps = Number(flags.DFIntTaskSchedulerTargetFps || 0);
      state.fps = Number.isFinite(targetFps) && targetFps > 0 ? targetFps : 0;

      state.renderer = 'auto';
      if (isFlagTrue(flags.FFlagDebugGraphicsPreferOpenGL)) state.renderer = 'opengl';
      else if (isFlagTrue(flags.FFlagDebugGraphicsPreferVulkan)) state.renderer = 'vulkan';
      else if (isFlagTrue(flags.FFlagDebugGraphicsPreferD3D11)) state.renderer = 'd3d11';

      state.texture =
        isFlagTrue(flags.DFFlagTextureQualityOverrideEnabled) && flags.DFIntTextureQualityOverride !== undefined
          ? String(flags.DFIntTextureQualityOverride)
          : 'default';

      state.msaa =
        flags.FIntDebugForceMSAASamples !== undefined && String(flags.FIntDebugForceMSAASamples) !== ''
          ? String(flags.FIntDebugForceMSAASamples)
          : 'default';

      state.frmQuality =
        flags.DFIntDebugFRMQualityLevelOverride !== undefined && String(flags.DFIntDebugFRMQualityLevelOverride) !== ''
          ? String(flags.DFIntDebugFRMQualityLevelOverride)
          : 'default';

      state.noGrass = Number(flags.FIntFRMMaxGrassDistance) === 0 && flags.FIntFRMMaxGrassDistance !== undefined;
      state.reduceGrassMotion =
        flags.FIntGrassMovementReducedMotionFactor !== undefined &&
        Number(flags.FIntGrassMovementReducedMotionFactor) === 0;
      state.lowLod =
        Number(flags.DFIntCSGLevelOfDetailSwitchingDistance) === 0 &&
        flags.DFIntCSGLevelOfDetailSwitchingDistance !== undefined;
      state.pauseVoxelizer = isFlagTrue(flags.DFFlagDebugPauseVoxelizer);
      state.graySky = isFlagTrue(flags.FFlagDebugSkyGray);
      state.disableDpi = isFlagTrue(flags.DFFlagDisableDPIScale);
      state.altEnter = isFlagFalse(flags.FFlagHandleAltEnterFullscreenManually);
      syncUIFromState();
    };

    const buildUpdatedFlags = (): Record<string, string | number | boolean> => {
      const next: Record<string, string | number | boolean> = { ...currentFlags };
      for (const legacy of DISALLOWED_LEGACY_FLAGS) delete next[legacy];

      if (state.fps > 0) next.DFIntTaskSchedulerTargetFps = state.fps;
      else delete next.DFIntTaskSchedulerTargetFps;

      for (const f of Object.values(RENDERER_FLAGS)) delete next[f];
      if (state.renderer !== 'auto' && RENDERER_FLAGS[state.renderer]) {
        next[RENDERER_FLAGS[state.renderer]] = true;
      }

      if (state.texture !== 'default') {
        next.DFFlagTextureQualityOverrideEnabled = true;
        next.DFIntTextureQualityOverride = Number(state.texture);
      } else {
        delete next.DFFlagTextureQualityOverrideEnabled;
        delete next.DFIntTextureQualityOverride;
      }

      if (state.msaa !== 'default') next.FIntDebugForceMSAASamples = Number(state.msaa);
      else delete next.FIntDebugForceMSAASamples;

      if (state.frmQuality !== 'default') next.DFIntDebugFRMQualityLevelOverride = Number(state.frmQuality);
      else delete next.DFIntDebugFRMQualityLevelOverride;

      if (state.noGrass) {
        next.FIntFRMMinGrassDistance = 0;
        next.FIntFRMMaxGrassDistance = 0;
      } else {
        delete next.FIntFRMMinGrassDistance;
        delete next.FIntFRMMaxGrassDistance;
      }

      if (state.reduceGrassMotion) next.FIntGrassMovementReducedMotionFactor = 0;
      else delete next.FIntGrassMovementReducedMotionFactor;

      if (state.lowLod) {
        next.DFIntCSGLevelOfDetailSwitchingDistance = 0;
        next.DFIntCSGLevelOfDetailSwitchingDistanceL12 = 0;
        next.DFIntCSGLevelOfDetailSwitchingDistanceL23 = 0;
        next.DFIntCSGLevelOfDetailSwitchingDistanceL34 = 0;
      } else {
        delete next.DFIntCSGLevelOfDetailSwitchingDistance;
        delete next.DFIntCSGLevelOfDetailSwitchingDistanceL12;
        delete next.DFIntCSGLevelOfDetailSwitchingDistanceL23;
        delete next.DFIntCSGLevelOfDetailSwitchingDistanceL34;
      }

      if (state.pauseVoxelizer) next.DFFlagDebugPauseVoxelizer = true;
      else delete next.DFFlagDebugPauseVoxelizer;

      if (state.graySky) next.FFlagDebugSkyGray = true;
      else delete next.FFlagDebugSkyGray;

      if (state.disableDpi) next.DFFlagDisableDPIScale = true;
      else delete next.DFFlagDisableDPIScale;

      if (state.altEnter) next.FFlagHandleAltEnterFullscreenManually = false;
      else delete next.FFlagHandleAltEnterFullscreenManually;

      return next;
    };

    const saveImmediately = async (): Promise<void> => {
      const merged = buildUpdatedFlags();
      const res = await launcherAPI.roblox.saveFastFlags(merged);
      currentFlags = merged;
      setStatus(res?.success !== false ? t('rset.saved') : res?.message || t('rset.saved'), res?.success !== false);
    };

    bindCustomSelect('rset-dd-renderer', (val) => { state.renderer = val; void saveImmediately(); });
    bindCustomSelect('rset-dd-texture', (val) => { state.texture = val; void saveImmediately(); });
    bindCustomSelect('rset-dd-msaa', (val) => { state.msaa = val; void saveImmediately(); });
    bindCustomSelect('rset-dd-frm', (val) => { state.frmQuality = val; void saveImmediately(); });

    fpsSlider?.addEventListener('input', () => {
      state.fps = FPS_VALUES[Number(fpsSlider.value)] ?? 0;
      updateFpsSliderUI();
    });
    fpsSlider?.addEventListener('change', () => {
      state.fps = FPS_VALUES[Number(fpsSlider.value)] ?? 0;
      updateFpsSliderUI();
      void saveImmediately();
    });
    fpsTicks.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fps = FPS_VALUES[Number(btn.getAttribute('data-idx') || 0)] ?? 0;
        updateFpsSliderUI();
        void saveImmediately();
      });
    });

    toggleRows.forEach((row) =>
      row.addEventListener('click', () => {
        const key = row.getAttribute('data-toggle') as
          | 'noGrass'
          | 'reduceGrassMotion'
          | 'lowLod'
          | 'pauseVoxelizer'
          | 'graySky'
          | 'disableDpi'
          | 'altEnter';
        if (!key) return;
        state[key] = !state[key];
        syncUIFromState();
        void saveImmediately();
      })
    );

    mlRow?.addEventListener('click', async () => {
      if (mlBusy) return;
      mlBusy = true;
      const willBeActive = !isMultiLaunchActive;
      setStatus(willBeActive ? t('rset.mlStarting') : t('rset.mlStopping'), false);
      try {
        const res = await launcherAPI.roblox.toggleMutex(willBeActive);
        if (typeof res === 'boolean') isMultiLaunchActive = res;
        else if (res && typeof res.success === 'boolean') isMultiLaunchActive = res.success ? willBeActive : !willBeActive;
        else isMultiLaunchActive = willBeActive;
      } catch {}
      mlRow.classList.toggle('is-on', isMultiLaunchActive);
      if (mlBadge) mlBadge.textContent = isMultiLaunchActive ? t('rset.mlOn') : t('rset.mlOff');
      setStatus(isMultiLaunchActive ? t('rset.mlEnabled') : t('rset.mlDisabled'), isMultiLaunchActive);
      mlBusy = false;
    });

    container.querySelector('#preset-max-fps')?.addEventListener('click', () => {
      Object.assign(state, {
        fps: 9999,
        renderer: 'd3d11',
        texture: '0',
        msaa: '0',
        frmQuality: '1',
        noGrass: true,
        reduceGrassMotion: true,
        lowLod: true,
        pauseVoxelizer: true,
        graySky: true,
        disableDpi: false,
        altEnter: true
      });
      syncUIFromState();
      void saveImmediately();
    });

    container.querySelector('#preset-ultra-graphics')?.addEventListener('click', () => {
      Object.assign(state, {
        fps: 9999,
        renderer: 'd3d11',
        texture: '3',
        msaa: '4',
        frmQuality: '21',
        noGrass: false,
        reduceGrassMotion: false,
        lowLod: false,
        pauseVoxelizer: false,
        graySky: false,
        disableDpi: true,
        altEnter: true
      });
      syncUIFromState();
      void saveImmediately();
    });

    container.querySelector('#preset-reset-all')?.addEventListener('click', async () => {
      const res = await launcherAPI.roblox.resetFastFlags();
      currentFlags = {};
      readStateFromFlags(currentFlags);
      setStatus(res?.success !== false ? t('rset.resetDone') : res?.message || t('rset.resetDone'), res?.success !== false);
    });

    const loaded = await launcherAPI.roblox.getFastFlags();
    currentFlags = loaded?.flags || {};
    readStateFromFlags(currentFlags);
    setStatus(
      loaded?.installed ? `${t('common.ready')} • ${loaded.versionName}` : t('common.noRoblox'),
      Boolean(loaded?.installed)
    );
  }
};

// ========================================================
// 3. FASTFLAG DÜZENLEYİCİ (ALLOWLIST DENETLEYİCİLİ)
// ========================================================
let ffeModalCleanup: (() => void) | null = null;

const fastFlagEditorModule = {
  id: 'fastflag',
  get title(): string { return t('nav.ff.title'); },
  get subtitle(): string { return t('nav.ff.sub'); },
  iconSvg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  render(): string {
    return `
      <header class="nexus-page-head">
        <div>
          <h1 class="nexus-page-title">${t('ff.title')}</h1>
          <p class="nexus-page-sub">${t('ff.sub')}</p>
        </div>
        <div id="ffe-status-banner" class="status-banner"><span class="status-indicator"></span><span id="ffe-status-text">${t('common.loading')}</span></div>
      </header>

      <div id="ffe-disallowed-banner" class="nx-ff-disallowed-banner" style="display: none;">
        <span id="ffe-disallowed-text"></span>
        <button id="ffe-btn-clean-disallowed" class="nexus-preset-btn" type="button" style="border-color: rgba(245, 158, 11, 0.5); color: #fcd34d;">${t('ff.cleanDisallowedBtn')}</button>
      </div>

      <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <button id="ffe-open-add-modal" class="launch-btn" type="button" style="padding: 8px 15px; font-size: 12.5px;">${t('ff.addBtn')}</button>
          <button id="ffe-open-json-modal" class="nexus-preset-btn" type="button">${t('ff.pasteBtn')}</button>
          <button id="ffe-btn-import-file" class="nexus-preset-btn" type="button">${t('ff.importBtn')}</button>
          <input id="ffe-file-input" type="file" accept=".json,application/json" style="display: none;" />
        </div>

        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <div class="nexus-filter-row">
            <button id="ffe-tab-table" class="nexus-filter-pill is-active" type="button">${t('ff.tabList')}</button>
            <button id="ffe-tab-json" class="nexus-filter-pill" type="button">${t('ff.tabJson')}</button>
          </div>
          <span id="ffe-count-badge" style="font-size: 11.5px; color: rgba(255,255,255,0.45);">${t('ff.count', { count: 0 })}</span>
          <button id="ffe-btn-reset" class="nexus-preset-btn" type="button" style="border-color: rgba(255,70,90,0.35); color: #ff6b81;">${t('common.clear')}</button>
        </div>
      </div>

      <div id="ffe-table-view" style="display: flex; flex-direction: column; gap: 10px;">
        <input id="ffe-search-input" class="nexus-ff-input" type="text" placeholder="${escapeAttr(t('ff.searchPlaceholder'))}" style="font-family: inherit;" />
        <div id="ffe-rows-container" class="nexus-ff-table" style="padding-bottom: 24px;"></div>
      </div>

      <div id="ffe-json-view" style="display: none; flex-direction: column; gap: 10px; padding-bottom: 24px;">
        <textarea id="ffe-json-textarea" class="nexus-json-editor" spellcheck="false"></textarea>
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
          <span id="ffe-filepath" style="font-size: 11.5px; color: rgba(255,255,255,0.42); font-family: Consolas, monospace;"></span>
          <div style="display: flex; gap: 8px;">
            <button id="ffe-btn-format" class="nexus-preset-btn" type="button">${t('ff.format')}</button>
            <button id="ffe-btn-save-json" class="launch-btn" type="button" style="padding: 8px 18px; font-size: 12.5px;">${t('ff.saveJson')}</button>
          </div>
        </div>
      </div>
    `;
  },
  unmount(): void {
    if (ffeModalCleanup) { ffeModalCleanup(); ffeModalCleanup = null; }
  },
  async mount(container: HTMLElement): Promise<void> {
    if (ffeModalCleanup) { ffeModalCleanup(); ffeModalCleanup = null; }

    const statusBanner = container.querySelector<HTMLElement>('#ffe-status-banner');
    const statusText = container.querySelector<HTMLElement>('#ffe-status-text');
    const disallowedBanner = container.querySelector<HTMLElement>('#ffe-disallowed-banner');
    const disallowedText = container.querySelector<HTMLElement>('#ffe-disallowed-text');
    const cleanDisallowedBtn = container.querySelector<HTMLButtonElement>('#ffe-btn-clean-disallowed');
    const countBadge = container.querySelector<HTMLElement>('#ffe-count-badge');
    const tabTable = container.querySelector<HTMLButtonElement>('#ffe-tab-table');
    const tabJson = container.querySelector<HTMLButtonElement>('#ffe-tab-json');
    const tableView = container.querySelector<HTMLElement>('#ffe-table-view');
    const jsonView = container.querySelector<HTMLElement>('#ffe-json-view');
    const rowsContainer = container.querySelector<HTMLElement>('#ffe-rows-container');
    const searchInput = container.querySelector<HTMLInputElement>('#ffe-search-input');
    const jsonTextarea = container.querySelector<HTMLTextAreaElement>('#ffe-json-textarea');
    const formatBtn = container.querySelector<HTMLButtonElement>('#ffe-btn-format');
    const saveJsonBtn = container.querySelector<HTMLButtonElement>('#ffe-btn-save-json');
    const resetBtn = container.querySelector<HTMLButtonElement>('#ffe-btn-reset');
    const filePathEl = container.querySelector<HTMLElement>('#ffe-filepath');
    const fileInput = container.querySelector<HTMLInputElement>('#ffe-file-input');

    let flags: Record<string, string | number | boolean> = {};

    const removeActivePortalModal = (): void => {
      document.getElementById('ffe-portal-modal')?.remove();
    };
    ffeModalCleanup = removeActivePortalModal;

    const setStatus = (msg: string, isSuccess = false): void => {
      if (statusText) statusText.textContent = msg;
      if (statusBanner) statusBanner.classList.toggle('is-success', isSuccess);
    };

    const persistFlags = async (customMsg?: string): Promise<void> => {
      const res = await launcherAPI.roblox.saveFastFlags(flags);
      if (jsonTextarea) jsonTextarea.value = JSON.stringify(flags, null, 2);
      renderRows();
      setStatus(customMsg && res.success ? customMsg : res.message, res.success);
    };

    const showAllowlistConfirmModal = (
      candidateFlags: Record<string, string | number | boolean>,
      disallowedKeys: string[],
      customMsg?: string
    ): void => {
      removeActivePortalModal();
      const backdrop = document.createElement('div');
      backdrop.id = 'ffe-portal-modal';
      backdrop.className = 'nexus-modal-backdrop is-open';
      backdrop.innerHTML = `
        <div class="nexus-modal-box" style="max-width: 600px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px;">
            <span style="font-size: 16px; font-weight: 800; color: #fbbf24;">${t('ff.allowModalTitle')}</span>
            <button id="ffe-allow-close" class="nexus-preset-btn" type="button" style="padding: 4px 10px;">X</button>
          </div>
          <span style="font-size: 12.5px; color: rgba(255,255,255,0.78); line-height: 1.5;">
            ${t('ff.allowModalDesc', { count: disallowedKeys.length })}
          </span>
          <div class="nx-ff-list-box">
            ${disallowedKeys
              .map(
                (k) => `
                <div class="nx-ff-list-item">
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeAttr(k)}</span>
                  <span style="color:rgba(255,255,255,0.55);flex-shrink:0;">${escapeAttr(String(candidateFlags[k]))}</span>
                </div>
              `
              )
              .join('')}
          </div>
          <div style="display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding-top: 4px;">
            <button id="ffe-allow-cancel" class="nexus-preset-btn" type="button">${t('common.cancel')}</button>
            <button id="ffe-allow-keep" class="nexus-preset-btn" type="button" style="border-color: rgba(245, 158, 11, 0.45); color: #fcd34d;">${t('ff.allowKeepBtn')}</button>
            <button id="ffe-allow-remove" class="launch-btn" type="button" style="padding: 8px 16px; font-size: 12.5px;">${t('ff.allowRemoveBtn')}</button>
          </div>
        </div>
      `;

      const close = () => {
        document.removeEventListener('keydown', onEsc);
        backdrop.remove();
      };
      const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
      document.addEventListener('keydown', onEsc);
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
      backdrop.querySelector('#ffe-allow-close')?.addEventListener('click', close);
      backdrop.querySelector('#ffe-allow-cancel')?.addEventListener('click', close);

      backdrop.querySelector('#ffe-allow-keep')?.addEventListener('click', async () => {
        flags = { ...candidateFlags };
        close();
        await persistFlags(customMsg);
      });

      backdrop.querySelector('#ffe-allow-remove')?.addEventListener('click', async () => {
        const cleaned: Record<string, string | number | boolean> = {};
        const disallowedSet = new Set(disallowedKeys);
        for (const [k, v] of Object.entries(candidateFlags)) {
          if (!disallowedSet.has(k)) cleaned[k] = v;
        }
        flags = cleaned;
        close();
        await persistFlags(t('ff.cleanedMsg', { count: disallowedKeys.length }));
      });

      document.body.appendChild(backdrop);
    };

    const reviewAndCommitFlags = async (
      candidateFlags: Record<string, string | number | boolean>,
      newlyAddedKeys?: string[],
      customMsg?: string
    ): Promise<void> => {
      const keysToCheck = newlyAddedKeys || Object.keys(candidateFlags);
      const disallowedKeys = keysToCheck.filter((k) => k in candidateFlags && !isAllowlistedFlag(k));
      if (disallowedKeys.length > 0) {
        showAllowlistConfirmModal(candidateFlags, disallowedKeys, customMsg);
        return;
      }
      flags = { ...candidateFlags };
      await persistFlags(customMsg);
    };

    const renderRows = (): void => {
      const allKeys = Object.keys(flags);
      if (countBadge) countBadge.textContent = t('ff.count', { count: allKeys.length });

      const disallowedInCurrent = allKeys.filter((k) => !isAllowlistedFlag(k));
      if (disallowedBanner && disallowedText) {
        if (disallowedInCurrent.length > 0) {
          disallowedBanner.style.display = 'flex';
          disallowedText.textContent = t('ff.disallowedBanner', { count: disallowedInCurrent.length });
        } else {
          disallowedBanner.style.display = 'none';
        }
      }

      if (!rowsContainer) return;
      const filter = (searchInput?.value || '').trim().toLowerCase();
      const entries = Object.entries(flags).filter(
        ([k, v]) => !filter || k.toLowerCase().includes(filter) || String(v).toLowerCase().includes(filter)
      );

      if (entries.length === 0) {
        rowsContainer.innerHTML = `<div class="nexus-tile" style="align-items: center; text-align: center; padding: 28px;"><span style="font-size: 13.5px; font-weight: 700; color: #fff;">${allKeys.length === 0 ? t('ff.emptyTitle') : t('ff.noMatchTitle')}</span><span style="font-size: 12px; color: rgba(255,255,255,0.48);">${t('ff.emptySub')}</span></div>`;
        return;
      }

      rowsContainer.innerHTML = entries
        .map(([key, val]) => {
          const disallowed = !isAllowlistedFlag(key);
          return `
            <div class="nexus-ff-row ${disallowed ? 'is-disallowed' : ''}">
              <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                <span title="${escapeAttr(key)}" style="font-size: 12.5px; font-family: Consolas, monospace; color: #e8eefc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; user-select: text;">${escapeAttr(key)}</span>
                ${disallowed ? `<span class="nx-ff-warn-pill">${t('ff.disallowedBadge')}</span>` : ''}
              </div>
              <input class="nexus-ff-input ffe-val-edit" data-key="${escapeAttr(key)}" type="text" value="${escapeAttr(String(val))}" />
              <button class="ffe-btn-del" data-key="${escapeAttr(key)}" type="button" style="background: rgba(255, 70, 90, 0.12); border: 1px solid rgba(255, 70, 90, 0.35); color: #ff5b6e; padding: 7px 11px; border-radius: 8px; cursor: pointer; font-size: 12px; font-weight: 700;">${t('common.delete')}</button>
            </div>
          `;
        })
        .join('');

      rowsContainer.querySelectorAll<HTMLInputElement>('.ffe-val-edit').forEach((inp) =>
        inp.addEventListener('change', () => {
          const k = inp.getAttribute('data-key');
          if (!k) return;
          flags[k] = parseFlagInputValue(inp.value);
          void persistFlags(t('ff.updatedMsg', { key: k }));
        })
      );

      rowsContainer.querySelectorAll<HTMLButtonElement>('.ffe-btn-del').forEach((btn) =>
        btn.addEventListener('click', () => {
          const k = btn.getAttribute('data-key');
          if (!k) return;
          delete flags[k];
          void persistFlags(t('ff.deletedMsg', { key: k }));
        })
      );
    };

    cleanDisallowedBtn?.addEventListener('click', async () => {
      const disallowedKeys = Object.keys(flags).filter((k) => !isAllowlistedFlag(k));
      if (disallowedKeys.length === 0) return;
      for (const k of disallowedKeys) delete flags[k];
      await persistFlags(t('ff.cleanedMsg', { count: disallowedKeys.length }));
    });

    const switchMode = (mode: 'table' | 'json'): void => {
      tabTable?.classList.toggle('is-active', mode === 'table');
      tabJson?.classList.toggle('is-active', mode === 'json');
      if (mode === 'json') {
        if (tableView) tableView.style.display = 'none';
        if (jsonView) jsonView.style.display = 'flex';
        if (jsonTextarea) jsonTextarea.value = JSON.stringify(flags, null, 2);
      } else {
        if (jsonView) jsonView.style.display = 'none';
        if (tableView) tableView.style.display = 'flex';
        renderRows();
      }
    };

    tabTable?.addEventListener('click', () => switchMode('table'));
    tabJson?.addEventListener('click', () => switchMode('json'));
    searchInput?.addEventListener('input', () => renderRows());

    container.querySelector('#ffe-open-add-modal')?.addEventListener('click', () => {
      removeActivePortalModal();
      const backdrop = document.createElement('div');
      backdrop.id = 'ffe-portal-modal';
      backdrop.className = 'nexus-modal-backdrop is-open';
      backdrop.innerHTML = `
        <div class="nexus-modal-box">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 16px; font-weight: 700; color: #fff;">${t('ff.modalAddTitle')}</span>
            <button id="ffe-close-add-modal" class="nexus-preset-btn" type="button" style="padding: 4px 10px;">X</button>
          </div>
          <div style="display: flex; flex-direction: column; gap: 10px;">
            <label class="nexus-field"><span class="nexus-field-label">${t('ff.flagNameLabel')}</span><input id="ffe-modal-key" class="nexus-ff-input" type="text" placeholder="FFlagDebugGraphicsPreferVulkan" /></label>
            <label class="nexus-field"><span class="nexus-field-label">${t('ff.flagValLabel')}</span><input id="ffe-modal-val" class="nexus-ff-input" type="text" placeholder="true / 0" /></label>
          </div>
          <div style="display: flex; justify-content: flex-end; gap: 8px;">
            <button id="ffe-cancel-add" class="nexus-preset-btn" type="button">${t('common.cancel')}</button>
            <button id="ffe-confirm-add" class="launch-btn" type="button" style="padding: 8px 18px; font-size: 12.5px;">${t('ff.addAndSave')}</button>
          </div>
        </div>
      `;

      const close = () => { document.removeEventListener('keydown', onEsc); backdrop.remove(); };
      const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
      document.addEventListener('keydown', onEsc);
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
      backdrop.querySelector('#ffe-close-add-modal')?.addEventListener('click', close);
      backdrop.querySelector('#ffe-cancel-add')?.addEventListener('click', close);

      const keyInp = backdrop.querySelector<HTMLInputElement>('#ffe-modal-key');
      const valInp = backdrop.querySelector<HTMLInputElement>('#ffe-modal-val');
      const confirm = async () => {
        const k = (keyInp?.value || '').trim();
        const v = (valInp?.value || '').trim();
        if (!k) { setStatus(t('ff.enterFlagName'), false); return; }
        const nextFlags = { ...flags, [k]: parseFlagInputValue(v) };
        close();
        await reviewAndCommitFlags(nextFlags, [k], t('ff.updatedMsg', { key: k }));
      };
      backdrop.querySelector('#ffe-confirm-add')?.addEventListener('click', () => void confirm());
      valInp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') void confirm(); });

      document.body.appendChild(backdrop);
      keyInp?.focus();
    });

    container.querySelector('#ffe-open-json-modal')?.addEventListener('click', () => {
      removeActivePortalModal();
      const backdrop = document.createElement('div');
      backdrop.id = 'ffe-portal-modal';
      backdrop.className = 'nexus-modal-backdrop is-open';
      backdrop.innerHTML = `
        <div class="nexus-modal-box">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 16px; font-weight: 700; color: #fff;">${t('ff.modalJsonTitle')}</span>
            <button id="ffe-close-json-modal" class="nexus-preset-btn" type="button" style="padding: 4px 10px;">X</button>
          </div>
          <span style="font-size: 12px; color: rgba(255,255,255,0.55);">${t('ff.modalJsonDesc')}</span>
          <textarea id="ffe-modal-json-input" class="nexus-json-editor" style="min-height: 200px;" spellcheck="false" placeholder='{&#10;  "FFlagDebugSkyGray": true,&#10;  "FIntFRMMaxGrassDistance": 0&#10;}'></textarea>
          <div style="display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap;">
            <button id="ffe-json-replace" class="nexus-preset-btn" type="button" style="border-color: rgba(255,180,0,0.4); color: #ffc857;">${t('ff.replaceSave')}</button>
            <button id="ffe-json-merge" class="launch-btn" type="button" style="padding: 8px 16px; font-size: 12.5px;">${t('ff.mergeSave')}</button>
          </div>
        </div>
      `;

      const close = () => { document.removeEventListener('keydown', onEsc); backdrop.remove(); };
      const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
      document.addEventListener('keydown', onEsc);
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
      backdrop.querySelector('#ffe-close-json-modal')?.addEventListener('click', close);

      const jsonInp = backdrop.querySelector<HTMLTextAreaElement>('#ffe-modal-json-input');
      const applyPasted = async (replaceAll: boolean) => {
        try {
          const parsed = JSON.parse((jsonInp?.value || '').trim());
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            setStatus(t('ff.invalidJsonObj'), false);
            return;
          }
          const incomingKeys = Object.keys(parsed);
          const candidate = replaceAll ? parsed : { ...flags, ...parsed };
          close();
          await reviewAndCommitFlags(candidate, incomingKeys);
        } catch {
          setStatus(t('ff.invalidJsonFmt'), false);
        }
      };

      backdrop.querySelector('#ffe-json-merge')?.addEventListener('click', () => void applyPasted(false));
      backdrop.querySelector('#ffe-json-replace')?.addEventListener('click', () => void applyPasted(true));

      document.body.appendChild(backdrop);
      jsonInp?.focus();
    });

    container.querySelector('#ffe-btn-import-file')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setStatus(t('ff.invalidJsonObj'), false);
          return;
        }
        const incomingKeys = Object.keys(parsed);
        const candidate = { ...flags, ...parsed };
        await reviewAndCommitFlags(candidate, incomingKeys);
      } catch {
        setStatus(t('ff.fileErr'), false);
      } finally {
        fileInput.value = '';
      }
    });

    formatBtn?.addEventListener('click', () => {
      if (!jsonTextarea) return;
      try {
        jsonTextarea.value = JSON.stringify(JSON.parse(jsonTextarea.value || '{}'), null, 2);
        setStatus(t('ff.jsonFormatted'), true);
      } catch {
        setStatus(t('ff.jsonFormatErr'), false);
      }
    });

    saveJsonBtn?.addEventListener('click', async () => {
      if (!jsonTextarea) return;
      try {
        const parsed = JSON.parse(jsonTextarea.value || '{}');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setStatus(t('ff.invalidJsonObj'), false);
          return;
        }
        await reviewAndCommitFlags(parsed, Object.keys(parsed));
      } catch {
        setStatus(t('ff.invalidJsonFmt'), false);
      }
    });

    resetBtn?.addEventListener('click', async () => {
      const res = await launcherAPI.roblox.resetFastFlags();
      flags = {};
      if (jsonTextarea) jsonTextarea.value = '{}';
      renderRows();
      setStatus(res.message, res.success);
    });

    const loaded = await launcherAPI.roblox.getFastFlags();
    flags = loaded?.flags || {};
    if (filePathEl) filePathEl.textContent = loaded?.filePath || t('common.noRoblox');
    if (jsonTextarea) jsonTextarea.value = JSON.stringify(flags, null, 2);
    renderRows();
    setStatus(
      loaded?.installed ? `${loaded.versionName} • ${t('ff.count', { count: Object.keys(flags).length })}` : t('common.noRoblox'),
      Boolean(loaded?.installed)
    );
  }
};

// ========================================================
// 4. HESAPLAR / ACCOUNTS (DPAPI)
// ========================================================
const accountManagerModule = {
  id: 'accounts',
  get title(): string { return t('nav.acc.title'); },
  get subtitle(): string { return t('nav.acc.sub'); },
  iconSvg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/></svg>`,
  render(): string {
    return `
      <header class="nexus-page-head">
        <div>
          <h1 class="nexus-page-title">${t('acc.title')}</h1>
          <p class="nexus-page-sub">${t('acc.sub')}</p>
        </div>
        <div id="acc-status-banner" class="status-banner"><span class="status-indicator"></span><span id="acc-status-text">${t('common.ready')}</span></div>
      </header>

      <div style="display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 12px; background: rgba(34, 197, 94, 0.08); border: 1px solid rgba(34, 197, 94, 0.25); font-size: 12px; color: rgba(235, 255, 245, 0.9);">
        <span><strong>${t('acc.dpapiTitle')}</strong> ${t('acc.dpapiDesc')}</span>
      </div>

      <div class="nexus-acc-toolbar">
        <input id="acc-note-input" type="text" placeholder="${escapeAttr(t('acc.notePlaceholder'))}" class="nexus-ff-input" style="flex: 1; min-width: 240px; max-width: 380px; font-family: inherit;" />
        <button id="btn-add-account" class="launch-btn" type="button" style="padding: 9px 18px;"><span>${t('acc.addBtn')}</span></button>
      </div>
      <section id="accounts-list-grid" class="nexus-acc-grid"></section>
    `;
  },
  async mount(container: HTMLElement): Promise<void> {
    const addBtn = container.querySelector<HTMLButtonElement>('#btn-add-account');
    const noteInput = container.querySelector<HTMLInputElement>('#acc-note-input');
    const statusText = container.querySelector<HTMLElement>('#acc-status-text');
    const statusBanner = container.querySelector<HTMLElement>('#acc-status-banner');
    const listGrid = container.querySelector<HTMLElement>('#accounts-list-grid');

    const setStatus = (msg: string, isSuccess = false): void => {
      if (statusText) statusText.textContent = msg;
      if (statusBanner) statusBanner.classList.toggle('is-success', isSuccess);
    };

    const renderAccountCards = (accounts: any[]): void => {
      if (!listGrid) return;
      const activeId = getSelectedAccountId();
      if (accounts.length === 0) {
        listGrid.innerHTML = `<div class="nexus-tile" style="grid-column: 1 / -1; align-items: center; text-align: center; padding: 34px 20px;"><span style="font-size: 15px; font-weight: 700; color: #fff;">${t('acc.emptyTitle')}</span><span style="font-size: 12.5px; color: rgba(255,255,255,0.5);">${t('acc.emptySub')}</span></div>`;
        return;
      }

      listGrid.innerHTML = accounts
        .map((acc) => {
          const isSelected = acc.id === activeId;
          return `
            <article class="nexus-acc-card ${isSelected ? 'is-selected' : ''}">
              <div style="display: flex; align-items: center; gap: 13px;">
                ${renderAvatarHTML(acc, 52, isSelected)}
                <div style="display: flex; flex-direction: column; min-width: 0; flex: 1; gap: 2px;">
                  <div style="display: flex; align-items: center; gap: 6px;">
                    <span style="font-size: 15px; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeAttr(acc.displayName)}</span>
                    ${isSelected ? `<span style="font-size: 9.5px; font-weight: 800; color: var(--nx-accent); background: var(--nx-accent-soft); border: 1px solid var(--nx-accent-border); padding: 2px 7px; border-radius: 999px;">${t('acc.activeBadge')}</span>` : ''}
                  </div>
                  <span style="font-size: 12px; color: rgba(255,255,255,0.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">@${escapeAttr(acc.username)}</span>
                  <div style="display: flex; align-items: center; gap: 6px; margin-top: 3px; flex-wrap: wrap;">
                    <span style="font-size: 10px; font-weight: 600; color: rgba(255,255,255,0.7); background: rgba(255,255,255,0.06); padding: 2px 7px; border-radius: 6px;">${escapeAttr(acc.note || 'Standard')}</span>
                    ${acc.isEncrypted ? `<span style="font-size: 10px; color: #22c55e;">${t('acc.dpapiBadge')}</span>` : ''}
                  </div>
                </div>
              </div>
              <div style="display: flex; gap: 7px;">
                <button class="btn-select-acc" data-id="${escapeAttr(acc.id)}" type="button" style="padding: 8px 11px; border-radius: 9px; font-size: 12px; font-weight: 600; cursor: pointer; background: ${isSelected ? 'var(--nx-accent-soft)' : 'var(--nx-surface)'}; border: 1px solid ${isSelected ? 'var(--nx-accent-border)' : 'var(--nx-border)'}; color: ${isSelected ? 'var(--nx-accent)' : '#e4e7ef'};">${isSelected ? t('common.selected') : t('common.select')}</button>
                <button class="btn-launch-acc" data-id="${escapeAttr(acc.id)}" type="button" style="flex: 1; background: rgba(34, 197, 94, 0.14); border: 1px solid rgba(34, 197, 94, 0.38); color: #4ade80; padding: 8px 10px; border-radius: 9px; cursor: pointer; font-weight: 700; font-size: 12px;">${t('acc.launch')}</button>
                <button class="btn-remove-acc" data-id="${escapeAttr(acc.id)}" type="button" style="background: rgba(255, 70, 90, 0.1); border: 1px solid rgba(255, 70, 90, 0.3); color: #ff5b6e; padding: 8px 11px; border-radius: 9px; cursor: pointer; font-weight: 600; font-size: 12px;">${t('common.delete')}</button>
              </div>
            </article>
          `;
        })
        .join('');

      bindAvatarFallbacks(listGrid);
      listGrid.querySelectorAll<HTMLButtonElement>('.btn-select-acc').forEach((btn) =>
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-id');
          if (!id) return;
          setSelectedAccountId(id);
          renderAccountCards(accounts);
          setStatus(t('acc.activeUpdated'), true);
        })
      );
      listGrid.querySelectorAll<HTMLButtonElement>('.btn-launch-acc').forEach((btn) =>
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-id');
          if (!id) return;
          btn.disabled = true;
          setSelectedAccountId(id);
          renderAccountCards(accounts);
          setStatus(t('acc.preparing'), false);
          const res = await launcherAPI.accounts.launch(id, '', getPreferredRegion());
          setStatus(res.message, res.success);
          btn.disabled = false;
        })
      );
      listGrid.querySelectorAll<HTMLButtonElement>('.btn-remove-acc').forEach((btn) =>
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-id');
          if (!id) return;
          await launcherAPI.accounts.remove(id);
          await refreshList();
          setStatus(t('acc.removed'), false);
        })
      );
    };

    const refreshList = async (): Promise<void> => {
      const accounts = await launcherAPI.accounts.getAll();
      writeCachedAccounts(accounts);
      renderAccountCards(accounts);
      setStatus(t('acc.totalSaved', { count: accounts.length }), accounts.length > 0);
    };

    const cached = readCachedAccounts();
    if (cached.length > 0) {
      renderAccountCards(cached);
      setStatus(t('acc.totalSaved', { count: cached.length }), true);
    }

    addBtn?.addEventListener('click', async () => {
      addBtn.disabled = true;
      setStatus(t('acc.loginOpened'), false);
      const result = await launcherAPI.accounts.addViaLogin(noteInput?.value.trim() || '');
      if (result.success && result.account) {
        setSelectedAccountId(result.account.id);
        if (noteInput) noteInput.value = '';
      }
      await refreshList();
      setStatus(result.message, result.success);
      addBtn.disabled = false;
    });

    await refreshList();
  }
};

// ========================================================
// 5. AYARLAR / SETTINGS (DİL + TEMA + KAR + RPC + BÖLGE)
// ========================================================
let settingsPollTimer: ReturnType<typeof setInterval> | null = null;

const settingsModule = {
  id: 'settings',
  get title(): string { return t('nav.set.title'); },
  get subtitle(): string { return t('nav.set.sub'); },
  iconSvg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  render(): string {
    const currentLang = getLang();
    const currentTheme = localStorage.getItem('nexus-theme') || 'matte';
    const currentRegion = getPreferredRegion();
    const animsOn = getAnimationsEnabled();
    const snowOn = getSnowEnabled();

    const regions = ['TR', 'EU_DE', 'EU_NL', 'SA_BR', 'US_EAST', 'AUTO'].map((id) => ({
      id,
      name: t(`region.${id}`),
      desc: t(`region.${id}.desc`)
    }));

    return `
      <header class="nexus-page-head">
        <div>
          <h1 class="nexus-page-title">${t('set.title')}</h1>
          <p class="nexus-page-sub">${t('set.sub')}</p>
        </div>
        <div id="set-rpc-status-banner" class="status-banner">
          <span class="status-indicator"></span>
          <span id="set-rpc-status-text">${t('set.checking')}</span>
        </div>
      </header>

      <section class="nx-group">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('set.langGroup')}</span>
          <span class="nx-group-hint">${t('set.langHint')}</span>
        </div>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px;">
          <button id="btn-lang-tr" class="nexus-region-card ${currentLang === 'tr' ? 'is-active' : ''}" type="button">
            <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
              <span style="font-size:13.5px;font-weight:700;">Türkçe (TR)</span>
              <span style="color:var(--nx-accent);font-size:11px;font-weight:700;opacity:${currentLang === 'tr' ? '1' : '0'};">${t('common.active')}</span>
            </div>
            <span style="font-size:11px;color:rgba(255,255,255,0.46);">Türkçe arayüz</span>
          </button>
          <button id="btn-lang-en" class="nexus-region-card ${currentLang === 'en' ? 'is-active' : ''}" type="button">
            <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
              <span style="font-size:13.5px;font-weight:700;">English (EN)</span>
              <span style="color:var(--nx-accent);font-size:11px;font-weight:700;opacity:${currentLang === 'en' ? '1' : '0'};">${t('common.active')}</span>
            </div>
            <span style="font-size:11px;color:rgba(255,255,255,0.46);">English interface</span>
          </button>
        </div>
      </section>

      <section class="nx-group">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('set.appearance')}</span>
        </div>

        <div class="nexus-theme-grid">
          <button id="btn-theme-matte" class="nexus-theme-card ${currentTheme === 'matte' ? 'is-active' : ''}" type="button">
            <div style="height: 52px; border-radius: 10px; background: #0b0c10; border: 1px solid #232734; padding: 8px; display: flex; align-items: center; gap: 8px;">
              <div style="width: 14px; height: 100%; border-radius: 5px; background: #141720;"></div>
              <div style="flex: 1; height: 100%; display: flex; gap: 6px;">
                <div style="flex: 1; border-radius: 5px; background: #161923; border: 1px solid #242938;"></div>
                <div style="flex: 1; border-radius: 5px; background: #161923; border: 1px solid #242938;"></div>
                <div style="flex: 1; border-radius: 5px; background: #161923; border: 1px solid #242938;"></div>
              </div>
            </div>
            <div style="display: flex; flex-direction: column; gap: 2px;">
              <span style="font-size: 13.5px; font-weight: 700;">${t('set.themeMatte')}</span>
              <span style="font-size: 11.5px; color: rgba(255,255,255,0.48);">${t('set.themeMatteDesc')}</span>
            </div>
          </button>

          <button id="btn-theme-default" class="nexus-theme-card ${currentTheme === 'default' ? 'is-active' : ''}" type="button">
            <div style="height: 52px; border-radius: 10px; background: radial-gradient(circle at 85% 20%, rgba(0,229,255,0.35), transparent 55%), radial-gradient(circle at 20% 80%, rgba(124,77,255,0.35), transparent 55%), #06070d; border: 1px solid rgba(255,255,255,0.12); padding: 8px; display: flex; align-items: center; gap: 8px;">
              <div style="width: 14px; height: 100%; border-radius: 5px; background: rgba(0,229,255,0.18);"></div>
              <div style="flex: 1; height: 100%; display: flex; gap: 6px;">
                <div style="flex: 1; border-radius: 5px; background: rgba(255,255,255,0.06);"></div>
                <div style="flex: 1; border-radius: 5px; background: rgba(255,255,255,0.06);"></div>
                <div style="flex: 1; border-radius: 5px; background: rgba(255,255,255,0.06);"></div>
              </div>
            </div>
            <div style="display: flex; flex-direction: column; gap: 2px;">
              <span style="font-size: 13.5px; font-weight: 700;">${t('set.themeNeon')}</span>
              <span style="font-size: 11.5px; color: rgba(255,255,255,0.48);">${t('set.themeNeonDesc')}</span>
            </div>
          </button>

          <button id="btn-theme-christmas" class="nexus-theme-card ${currentTheme === 'christmas' ? 'is-active' : ''}" type="button">
            <div style="height: 52px; border-radius: 10px; background: radial-gradient(circle at 82% 18%, rgba(220,38,38,0.42), transparent 55%), radial-gradient(circle at 18% 85%, rgba(16,185,129,0.34), transparent 55%), #080d0b; border: 1px solid rgba(251,191,36,0.35); padding: 8px; display: flex; align-items: center; gap: 8px;">
              <div style="width: 14px; height: 100%; border-radius: 5px; background: rgba(220,38,38,0.38); border: 1px solid rgba(251,191,36,0.35);"></div>
              <div style="flex: 1; height: 100%; display: flex; gap: 6px;">
                <div style="flex: 1; border-radius: 5px; background: rgba(255,255,255,0.06); border: 1px solid rgba(251,191,36,0.18);"></div>
                <div style="flex: 1; border-radius: 5px; background: rgba(220,38,38,0.14); border: 1px solid rgba(248,113,113,0.28);"></div>
                <div style="flex: 1; border-radius: 5px; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.26);"></div>
              </div>
            </div>
            <div style="display: flex; flex-direction: column; gap: 2px;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                <span style="font-size: 13.5px; font-weight: 700;">${t('set.themeXmas')}</span>
                <span style="font-size: 9.5px; font-weight: 800; letter-spacing: 0.05em; padding: 2px 7px; border-radius: 999px; background: rgba(220,38,38,0.2); color: #fde68a; border: 1px solid rgba(251,191,36,0.4);">${t('set.themeXmasBadge')}</span>
              </div>
              <span style="font-size: 11.5px; color: rgba(255,255,255,0.48);">${t('set.themeXmasDesc')}</span>
            </div>
          </button>
        </div>

        <div class="nx-setting-list">
          <div id="toggle-animations" class="nx-setting-row ${animsOn ? 'is-on' : ''}">
            <div class="nx-row-meta"><span class="nx-row-title">${t('set.animTitle')}</span><span class="nx-row-desc">${t('set.animDesc')}</span></div>
            <div class="nexus-switch"></div>
          </div>
          <div id="toggle-snow-fx" class="nx-setting-row ${snowOn ? 'is-on' : ''}">
            <div class="nx-row-meta"><span class="nx-row-title">${t('set.snowTitle')}</span><span class="nx-row-desc">${t('set.snowDesc')}</span></div>
            <div class="nexus-switch"></div>
          </div>
        </div>
      </section>

      <section class="nx-group">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('set.discordGroup')}</span>
          <button id="btn-test-win-notif" class="nexus-preset-btn" type="button">${t('set.testNotif')}</button>
        </div>
        <div class="nx-setting-list">
          <div id="toggle-discord-rpc" class="nx-setting-row is-on">
            <div class="nx-row-meta"><span class="nx-row-title">${t('set.rpcTitle')}</span><span class="nx-row-desc">${t('set.rpcDesc')}</span></div>
            <div class="nexus-switch"></div>
          </div>
          <div id="toggle-win-notif" class="nx-setting-row is-on">
            <div class="nx-row-meta"><span class="nx-row-title">${t('set.winNotifTitle')}</span><span class="nx-row-desc">${t('set.winNotifDesc')}</span></div>
            <div class="nexus-switch"></div>
          </div>
        </div>
      </section>

      <section class="nx-group" style="margin-bottom: 24px;">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('set.regionGroup')}</span>
          <span class="nx-group-hint">${t('set.regionHint')}</span>
        </div>
        <div class="nexus-region-grid">
          ${regions
            .map(
              (r) => `
              <button class="nexus-region-card btn-region-select ${currentRegion === r.id ? 'is-active' : ''}" data-region="${r.id}" type="button">
                <div style="display: flex; align-items: center; justify-content: space-between; width: 100%;">
                  <span style="font-size: 13px; font-weight: 700;">${r.name}</span>
                  <span class="reg-check" style="color: var(--nx-accent); font-size: 11px; font-weight: 700; opacity: ${currentRegion === r.id ? '1' : '0'};">${t('common.active')}</span>
                </div>
                <span style="font-size: 11px; color: rgba(255,255,255,0.46);">${r.desc}</span>
              </button>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  },
  unmount(): void {
    if (settingsPollTimer) { clearInterval(settingsPollTimer); settingsPollTimer = null; }
  },
  async mount(container: HTMLElement): Promise<void> {
    if (settingsPollTimer) { clearInterval(settingsPollTimer); settingsPollTimer = null; }

    const statusBanner = container.querySelector<HTMLElement>('#set-rpc-status-banner');
    const statusText = container.querySelector<HTMLElement>('#set-rpc-status-text');
    const notifToggle = container.querySelector<HTMLElement>('#toggle-win-notif');
    const rpcToggle = container.querySelector<HTMLElement>('#toggle-discord-rpc');
    const animToggle = container.querySelector<HTMLElement>('#toggle-animations');
    const snowToggle = container.querySelector<HTMLElement>('#toggle-snow-fx');
    const testNotifBtn = container.querySelector<HTMLButtonElement>('#btn-test-win-notif');
    const btnDefault = container.querySelector<HTMLButtonElement>('#btn-theme-default');
    const btnMatte = container.querySelector<HTMLButtonElement>('#btn-theme-matte');
    const btnChristmas = container.querySelector<HTMLButtonElement>('#btn-theme-christmas');
    const regionBtns = container.querySelectorAll<HTMLButtonElement>('.btn-region-select');

    container.querySelector('#btn-lang-tr')?.addEventListener('click', () => {
      if (getLang() !== 'tr') setLang('tr');
    });
    container.querySelector('#btn-lang-en')?.addEventListener('click', () => {
      if (getLang() !== 'en') setLang('en');
    });

    let rpcCfg = { rpcEnabled: true, notificationsEnabled: true };

    const refreshRpcStatus = async (): Promise<void> => {
      const st = await launcherAPI.rpc.getStatus();
      if (statusText) statusText.textContent = st?.message || t('common.ready');
      if (statusBanner) statusBanner.classList.toggle('is-success', Boolean(st?.connected));
    };

    const syncCfgUI = (): void => {
      notifToggle?.classList.toggle('is-on', rpcCfg.notificationsEnabled);
      rpcToggle?.classList.toggle('is-on', rpcCfg.rpcEnabled);
    };

    rpcCfg = await launcherAPI.rpc.getConfig();
    syncCfgUI();
    await refreshRpcStatus();

    settingsPollTimer = setInterval(() => void refreshRpcStatus(), 3000);

    animToggle?.addEventListener('click', () => {
      const next = !getAnimationsEnabled();
      applyAnimationsSetting(next);
      animToggle.classList.toggle('is-on', next);
    });

    snowToggle?.addEventListener('click', () => {
      const next = !getSnowEnabled();
      snowController?.setEnabled(next);
      snowToggle.classList.toggle('is-on', next);
    });

    notifToggle?.addEventListener('click', async () => {
      rpcCfg = await launcherAPI.rpc.updateConfig({ notificationsEnabled: !rpcCfg.notificationsEnabled });
      syncCfgUI();
    });

    rpcToggle?.addEventListener('click', async () => {
      rpcCfg = await launcherAPI.rpc.updateConfig({ rpcEnabled: !rpcCfg.rpcEnabled });
      syncCfgUI();
      setTimeout(() => void refreshRpcStatus(), 600);
    });

    testNotifBtn?.addEventListener('click', async () => {
      const res = await launcherAPI.rpc.testNotification();
      if (statusText) statusText.textContent = res.message;
      if (statusBanner) statusBanner.classList.toggle('is-success', res.success);
    });

    regionBtns.forEach((btn) =>
      btn.addEventListener('click', () => {
        const region = btn.getAttribute('data-region') || 'TR';
        setPreferredRegion(region);
        regionBtns.forEach((b) => {
          const isMatch = b.getAttribute('data-region') === region;
          b.classList.toggle('is-active', isMatch);
          const chk = b.querySelector<HTMLElement>('.reg-check');
          if (chk) chk.style.opacity = isMatch ? '1' : '0';
        });
      })
    );

    const syncThemeButtons = (active: string): void => {
      btnMatte?.classList.toggle('is-active', active === 'matte');
      btnDefault?.classList.toggle('is-active', active === 'default');
      btnChristmas?.classList.toggle('is-active', active === 'christmas');
    };

    btnDefault?.addEventListener('click', () => {
      applyTheme('default');
      syncThemeButtons('default');
    });

    btnMatte?.addEventListener('click', () => {
      applyTheme('matte');
      syncThemeButtons('matte');
    });

    btnChristmas?.addEventListener('click', () => {
      applyTheme('christmas');
      syncThemeButtons('christmas');
      if (!getSnowEnabled()) {
        snowController?.setEnabled(true);
        snowToggle?.classList.add('is-on');
      }
    });
  }
};

// ========================================================
// BAŞLATMA (BOOTSTRAP)
// ========================================================
async function bootstrap(): Promise<void> {
  const titlebarRoot = document.getElementById('titlebar-root');
  const sidebarRoot = document.getElementById('sidebar-root');
  const stageRoot = document.getElementById('stage-root');
  const workspaceEl = document.querySelector<HTMLElement>('.workspace');
  if (!titlebarRoot || !sidebarRoot || !stageRoot || !workspaceEl) throw new Error('Root missing.');

  mountTitlebar(titlebarRoot);
  setupSidebarHover(workspaceEl);

  const registry = new ModuleRegistry();
  registry.bindStage(stageRoot);
  registry.register(homeHubModule);
  registry.register(friendsModule);
  registry.register(robloxSettingsModule);
  registry.register(modsModule);
  registry.register(fastFlagEditorModule);
  registry.register(accountManagerModule);
  registry.register(consoleModule);
  registry.register(settingsModule);

  const selectModule = async (moduleId: string): Promise<void> => {
    await registry.activate(moduleId);
    launcherAPI.rpc.setPage(moduleId);
    renderSidebar(sidebarRoot, registry.getAll(), registry.getActiveId(), (id: string) => void selectModule(id));
  };

  void launcherAPI.mods?.setLanguage?.(getLang());
  window.addEventListener('nexus-lang-changed', () => {
    void launcherAPI.mods?.setLanguage?.(getLang());
    const activeId = registry.getActiveId() || homeHubModule.id;
    void selectModule(activeId);
  });

  launcherAPI.updater?.onStatus((data: any) => {
    if (!data || data.state === 'up-to-date' || data.state === 'idle' || data.state === 'checking') {
      document.getElementById('nx-update-banner')?.remove();
      return;
    }

    let box = document.getElementById('nx-update-banner');
    if (!box) {
      box = document.createElement('div');
      box.id = 'nx-update-banner';
      box.style.cssText =
        'position:fixed;right:18px;bottom:18px;z-index:99999;width:290px;padding:12px 14px;border-radius:12px;background:#12141a;border:1px solid #2b3142;box-shadow:0 14px 36px rgba(0,0,0,0.6);color:#f4f6fb;font-size:12px;display:flex;flex-direction:column;gap:8px;';
      document.body.appendChild(box);
    }

    const pct = typeof data.percent === 'number' ? data.percent : 0;
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;">
        <span>${t('mods.updateTitle')}</span>
        <span style="color:#60a5fa;">${data.latestVersion ? `v${escapeAttr(data.latestVersion)}` : ''}</span>
      </div>
      <div style="color:rgba(255,255,255,0.68);">${escapeAttr(data.message || '')}</div>
      ${
        data.state === 'downloading' || data.state === 'ready'
          ? `<div style="height:5px;border-radius:999px;background:rgba(255,255,255,0.1);overflow:hidden;">
               <div style="height:100%;width:${pct}%;background:#3b82f6;transition:width 0.2s ease;"></div>
             </div>`
          : ''
      }
    `;
  });

  // Oyun başladığında sağ altta otomatik açılan Mini Konsol
  const miniConsoleLogs: any[] = [];
  let miniMinimized = false;

  const renderMiniLine = (e: any): string => {
    const colorMap: Record<string, string> = {
      ok: '#4ade80',
      warn: '#fbbf24',
      error: '#f87171',
      crash: '#fca5a5',
      roblox: '#c084fc',
      info: '#38bdf8'
    };
    const tagColor = colorMap[e?.level || 'info'] || '#38bdf8';
    return `<div style="display:flex;gap:6px;line-height:1.45;word-break:break-word;">
      <span style="color:rgba(255,255,255,0.35);flex-shrink:0;">[${escapeAttr(e?.time || '')}]</span>
      <span style="color:${tagColor};font-weight:700;flex-shrink:0;">[${escapeAttr(e?.source || 'NEXUS')}]</span>
      <span style="color:#e2e8f0;">${escapeAttr(e?.message || '')}</span>
    </div>`;
  };

  const ensureMiniConsole = (autoOpen: boolean): HTMLElement | null => {
    let box = document.getElementById('nx-mini-console');
    if (!box && !autoOpen) return null;
    if (!box) {
      const en = getLang() === 'en';
      box = document.createElement('div');
      box.id = 'nx-mini-console';
      box.style.cssText =
        'position:fixed;right:18px;bottom:18px;z-index:9998;width:390px;max-width:calc(100vw - 100px);background:#090b10;border:1px solid var(--nx-border-strong);border-radius:13px;box-shadow:0 18px 44px rgba(0,0,0,0.72);overflow:hidden;display:flex;flex-direction:column;';
      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 11px;background:rgba(255,255,255,0.03);border-bottom:1px solid var(--nx-border);">
          <div style="display:flex;align-items:center;gap:7px;">
            <span style="width:7px;height:7px;border-radius:50%;background:#22c55e;box-shadow:0 0 8px #22c55e;"></span>
            <span style="font-size:11.5px;font-weight:700;color:#f4f6fb;">${en ? 'Live Console' : 'Canlı Konsol'}</span>
          </div>
          <div style="display:flex;align-items:center;gap:5px;">
            <button id="nx-mc-full" type="button" title="${en ? 'Open Console Tab' : 'Konsol Sekmesini Aç'}" style="background:rgba(255,255,255,0.07);border:1px solid var(--nx-border);color:#cbd5e1;border-radius:6px;padding:2px 7px;font-size:10.5px;font-weight:700;cursor:pointer;">${en ? 'Full' : 'Tam'}</button>
            <button id="nx-mc-min" type="button" style="background:rgba(255,255,255,0.07);border:1px solid var(--nx-border);color:#cbd5e1;border-radius:6px;padding:2px 7px;font-size:10.5px;font-weight:700;cursor:pointer;">_</button>
            <button id="nx-mc-close" type="button" style="background:rgba(255,70,90,0.14);border:1px solid rgba(255,70,90,0.35);color:#ff6b81;border-radius:6px;padding:2px 7px;font-size:10.5px;font-weight:700;cursor:pointer;">X</button>
          </div>
        </div>
        <div id="nx-mc-body" style="height:175px;overflow-y:auto;padding:9px 11px;font-family:Consolas,monospace;font-size:11px;display:flex;flex-direction:column;gap:3px;user-select:text;"></div>
      `;
      document.body.appendChild(box);

      box.querySelector('#nx-mc-close')?.addEventListener('click', () => box?.remove());
      box.querySelector('#nx-mc-min')?.addEventListener('click', () => {
        const body = box?.querySelector<HTMLElement>('#nx-mc-body');
        miniMinimized = !miniMinimized;
        if (body) body.style.display = miniMinimized ? 'none' : 'flex';
      });
      box.querySelector('#nx-mc-full')?.addEventListener('click', () => {
        box?.remove();
        void selectModule(consoleModule.id);
      });
    }
    return box;
  };

  launcherAPI.console?.onLog?.((entry: any) => {
    if (!entry) return;
    miniConsoleLogs.push(entry);
    if (miniConsoleLogs.length > 60) miniConsoleLogs.shift();

    const shouldAutoOpen = entry.source === 'LAUNCH' || entry.source === 'JOIN';
    const box = ensureMiniConsole(shouldAutoOpen);
    if (!box) return;

    const body = box.querySelector<HTMLElement>('#nx-mc-body');
    if (!body) return;
    if (shouldAutoOpen) {
      miniMinimized = false;
      body.style.display = 'flex';
      body.innerHTML = miniConsoleLogs.slice(-25).map(renderMiniLine).join('');
    } else {
      body.insertAdjacentHTML('beforeend', renderMiniLine(entry));
    }
    body.scrollTop = body.scrollHeight;
  });

  await selectModule(homeHubModule.id);
}

void bootstrap();