import { t } from '../../../core/i18n.js';

const launcherAPI = (window as any).launcherAPI;

function esc(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getSlotDefs() {
  return [
    { key: 'deathSound', title: t('mods.slot.death.t'), desc: t('mods.slot.death.d'), accept: '.ogg (Vorbis)' },
    { key: 'jumpSound', title: t('mods.slot.jump.t'), desc: t('mods.slot.jump.d'), accept: '.mp3 / .ogg' },
    { key: 'cursor', title: t('mods.slot.cursor.t'), desc: t('mods.slot.cursor.d'), accept: '.png' },
    { key: 'shiftLock', title: t('mods.slot.shift.t'), desc: t('mods.slot.shift.d'), accept: '.png' },
    { key: 'skybox', title: t('mods.slot.sky.t'), desc: t('mods.slot.sky.d'), accept: '.png / folder' },
    { key: 'customFont', title: t('mods.slot.font.t'), desc: t('mods.slot.font.d'), accept: '.ttf / .otf' }
  ] as const;
}

let activePackModalCleanup: (() => void) | null = null;

export const modsModule = {
  id: 'mods',
  get title(): string {
    return t('nav.mods.title');
  },
  get subtitle(): string {
    return t('nav.mods.sub');
  },
  iconSvg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>`,
  render(): string {
    return `
      <header class="nexus-page-head">
        <div>
          <h1 class="nexus-page-title">${t('mods.title')}</h1>
          <p class="nexus-page-sub">${t('mods.sub')}</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button id="mods-btn-reset" class="nexus-preset-btn" type="button" style="border-color:rgba(255,70,90,0.35);color:#ff6b81;">${t('mods.resetAll')}</button>
          <div id="mods-status-banner" class="status-banner">
            <span class="status-indicator"></span>
            <span id="mods-status-text">${t('common.loading')}</span>
          </div>
        </div>
      </header>

      <div id="mods-cards-grid" class="nx-mods-grid"></div>

      <section class="nx-group">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('mods.splashGroup')}</span>
          <button id="mods-btn-preview-splash" class="nexus-preset-btn" type="button">${t('mods.preview')}</button>
        </div>
        <div class="nx-splash-grid">
          <button id="splash-opt-modern" class="nx-splash-card" type="button">
            <div class="nx-card-top-row">
              <span class="nx-row-title">${t('mods.splashModern')}</span>
              <span class="nx-sel-pill">${t('common.selected')}</span>
            </div>
            <span class="nx-row-desc">${t('mods.splashModernDesc')}</span>
          </button>
          <button id="splash-opt-2013" class="nx-splash-card" type="button">
            <div class="nx-card-top-row">
              <span class="nx-row-title">${t('mods.splash2013')}</span>
              <span class="nx-sel-pill">${t('common.selected')}</span>
            </div>
            <span class="nx-row-desc">${t('mods.splash2013Desc')}</span>
          </button>
          <button id="splash-opt-christmas" class="nx-splash-card" type="button">
            <div class="nx-card-top-row">
              <span class="nx-row-title">${t('mods.splashXmas')}</span>
              <span class="nx-sel-pill">${t('common.selected')}</span>
            </div>
            <span class="nx-row-desc">${t('mods.splashXmasDesc')}</span>
          </button>
        </div>
      </section>

      <section class="nx-group">
        <div class="nx-group-head">
          <div>
            <span class="nx-group-title">${t('mods.packsGroup')}</span>
            <span class="nx-group-hint" style="display:block;margin-top:2px;">${t('mods.packsHint')}</span>
          </div>
          <button id="mods-btn-new-pack" class="launch-btn" type="button" style="padding:8px 14px;font-size:12px;">${t('mods.newPackBtn')}</button>
        </div>
        <div id="mods-packs-grid" class="nx-presets-grid"></div>
      </section>

      <section class="nx-group" style="margin-bottom:24px;">
        <div class="nx-group-head">
          <span class="nx-group-title">${t('mods.customGroup')}</span>
          <span id="mods-custom-count" class="nx-group-hint">${t('mods.fileCount', { count: 0 })}</span>
        </div>
        <div class="nx-setting-list">
          <div class="nx-setting-row" style="cursor:default;">
            <div class="nx-row-meta">
              <span class="nx-row-title">${t('mods.customTitle')}</span>
              <span id="mods-custom-path" class="nx-row-desc">${t('mods.customDesc')}</span>
            </div>
            <button id="mods-open-folder" class="nexus-search-btn" type="button" style="padding:8px 14px;flex-shrink:0;">${t('mods.openFolder')}</button>
          </div>
        </div>
      </section>
    `;
  },
  unmount(): void {
    if (activePackModalCleanup) {
      activePackModalCleanup();
      activePackModalCleanup = null;
    }
  },
  async mount(container: HTMLElement): Promise<void> {
    if (activePackModalCleanup) {
      activePackModalCleanup();
      activePackModalCleanup = null;
    }

    if (!document.getElementById('nx-mods-styles-v5')) {
      document.getElementById('nx-mods-styles')?.remove();
      document.getElementById('nx-mods-styles-v2')?.remove();
      document.getElementById('nx-mods-styles-v3')?.remove();
      document.getElementById('nx-mods-styles-v4')?.remove();
      const style = document.createElement('style');
      style.id = 'nx-mods-styles-v5';
      style.textContent = `
        .nx-mods-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:14px;}
        .nx-mod-card{background:var(--nx-surface);border:1px solid var(--nx-border);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px;transition:border-color .18s ease;}
        .nx-mod-card:hover{border-color:var(--nx-border-strong);}
        .nx-mod-card.is-active{border-color:rgba(59,130,246,0.55);}
        .nx-mod-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;}
        .nx-mod-badge{font-size:10.5px;font-weight:700;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.06);color:rgba(255,255,255,.58);white-space:nowrap;}
        .nx-mod-card.is-active .nx-mod-badge{background:rgba(34,197,94,.14);color:#4ade80;border:1px solid rgba(34,197,94,.3);}
        .nx-mod-preview{height:58px;border-radius:11px;background:#0a0b10;border:1px dashed var(--nx-border-strong);display:flex;align-items:center;justify-content:center;gap:10px;padding:8px 12px;overflow:hidden;}
        .nx-mod-preview img{max-height:42px;max-width:42px;border-radius:6px;object-fit:cover;-webkit-user-drag:none;}
        .nx-mod-actions{display:flex;align-items:center;gap:7px;margin-top:auto;flex-wrap:wrap;}
        .nx-splash-grid,.nx-presets-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;}
        .nx-splash-card,.nx-pack-card{padding:15px;border-radius:13px;background:var(--nx-surface);border:1px solid var(--nx-border);text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:8px;transition:border-color .16s ease,background-color .16s ease;}
        .nx-splash-card:hover,.nx-pack-card:hover{border-color:var(--nx-border-strong);background:var(--nx-surface-hover);}
        .nx-splash-card.is-active,.nx-pack-card.is-active{border-color:#3b82f6;background:rgba(59,130,246,0.12);box-shadow:0 0 0 1px rgba(59,130,246,0.28) inset;}
        .nx-card-top-row{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;}
        .nx-sel-pill{font-size:10.5px;font-weight:700;padding:2px 9px;border-radius:999px;background:rgba(59,130,246,0.2);color:#60a5fa;border:1px solid rgba(59,130,246,0.45);opacity:0;transition:opacity .15s ease;}
        .nx-splash-card.is-active .nx-sel-pill,.nx-pack-card.is-active .nx-sel-pill{opacity:1;}
        .nx-pack-tags{display:flex;flex-wrap:wrap;gap:5px;}
        .nx-pack-tag{font-size:10px;font-weight:600;padding:2px 8px;border-radius:6px;background:rgba(255,255,255,0.06);color:rgba(255,255,255,0.72);}
        .nx-pack-add-tile{min-height:116px;border-radius:13px;border:1.5px dashed var(--nx-border-strong);background:transparent;color:rgba(255,255,255,0.72);cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-weight:700;font-size:13px;transition:all .16s ease;}
        .nx-pack-add-tile:hover{border-color:#60a5fa;color:#fff;background:rgba(59,130,246,0.08);}
        .nx-pm-cards-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:11px;}
        .nx-pm-extra-box{padding:13px 14px;border-radius:13px;background:rgba(255,255,255,0.025);border:1px solid var(--nx-border);display:flex;flex-direction:column;gap:10px;}
        .nx-pm-chip-list{display:flex;flex-wrap:wrap;gap:6px;}
        .nx-pm-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:8px;background:rgba(59,130,246,0.14);border:1px solid rgba(59,130,246,0.32);color:#dbeafe;font-size:11.5px;font-weight:600;}
        .nx-pm-chip button{background:none;border:none;color:#ff8093;cursor:pointer;font-weight:800;font-size:11px;padding:0 2px;}
      `;
      document.head.appendChild(style);
    }

    const statusBanner = container.querySelector<HTMLElement>('#mods-status-banner');
    const statusText = container.querySelector<HTMLElement>('#mods-status-text');
    const grid = container.querySelector<HTMLElement>('#mods-cards-grid');
    const packsGrid = container.querySelector<HTMLElement>('#mods-packs-grid');
    const customCountEl = container.querySelector<HTMLElement>('#mods-custom-count');
    const customPathEl = container.querySelector<HTMLElement>('#mods-custom-path');
    const splashModern = container.querySelector<HTMLButtonElement>('#splash-opt-modern');
    const splash2013 = container.querySelector<HTMLButtonElement>('#splash-opt-2013');
    const splashChristmas = container.querySelector<HTMLButtonElement>('#splash-opt-christmas');
    const previewSplashBtn = container.querySelector<HTMLButtonElement>('#mods-btn-preview-splash');
    const newPackBtn = container.querySelector<HTMLButtonElement>('#mods-btn-new-pack');

    let currentAudio: HTMLAudioElement | null = null;
    let currentState: any = {
      installed: false,
      versionName: null,
      splashTheme: 'modern',
      activePackId: null,
      slots: {},
      packs: [],
      customFileCount: 0
    };

    const setStatus = (msg: string, isSuccess = false): void => {
      if (statusText) statusText.textContent = msg;
      if (statusBanner) statusBanner.classList.toggle('is-success', isSuccess);
    };

    const playAudioUrl = async (src: string): Promise<void> => {
      try {
        if (currentAudio) {
          currentAudio.pause();
          currentAudio = null;
        }
        currentAudio = new Audio(src);
        await currentAudio.play();
      } catch {}
    };

    const renderSlotCardsHtml = (
      slotsMap: Record<string, { fileName: string; previewUrl?: string } | undefined>,
      prefix: string
    ): string => {
      return getSlotDefs()
        .map((d) => {
          const rec = slotsMap[d.key];
          const isActive = Boolean(rec);
          let previewHtml = `<span style="font-size:12px;color:rgba(255,255,255,0.42);">${t('mods.defaultSlot', { accept: d.accept })}</span>`;

          if (isActive && rec) {
            if ((d.key === 'cursor' || d.key === 'shiftLock' || d.key === 'skybox') && rec.previewUrl) {
              previewHtml = `<img draggable="false" src="${esc(rec.previewUrl)}" alt="${esc(d.title)}" /><span style="font-size:12px;color:#e5e7eb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(rec.fileName)}</span>`;
            } else if ((d.key === 'deathSound' || d.key === 'jumpSound') && rec.previewUrl) {
              previewHtml = `<button type="button" class="nexus-search-btn ${prefix}-play-audio" data-src="${esc(rec.previewUrl)}" style="padding:6px 12px;">${t('mods.listen')}</button><span style="font-size:12px;color:#e5e7eb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(rec.fileName)}</span>`;
            } else {
              previewHtml = `<span style="font-size:12.5px;font-weight:700;color:#e5e7eb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(rec.fileName)}</span>`;
            }
          }

          const actionsHtml =
            d.key === 'skybox'
              ? `
                <button type="button" class="nexus-search-btn ${prefix}-sky-file" style="flex:1;padding:8px 10px;">${t('mods.pickImage')}</button>
                <button type="button" class="nexus-preset-btn ${prefix}-sky-folder" style="padding:8px 10px;">${t('mods.pickFolder')}</button>
                ${isActive ? `<button type="button" class="nexus-preset-btn ${prefix}-clear" data-slot="skybox" style="padding:8px 10px;border-color:rgba(255,70,90,0.35);color:#ff6b81;">${t('mods.remove')}</button>` : ''}
              `
              : `
                <button type="button" class="nexus-search-btn ${prefix}-pick" data-slot="${d.key}" style="flex:1;padding:8px 12px;">
                  ${isActive ? t('mods.change') : t('mods.choose', { accept: d.accept })}
                </button>
                ${d.key === 'shiftLock' ? `<button type="button" class="nexus-preset-btn ${prefix}-transparent-sl" style="padding:8px 10px;">${t('mods.transparent')}</button>` : ''}
                ${isActive ? `<button type="button" class="nexus-preset-btn ${prefix}-clear" data-slot="${d.key}" style="padding:8px 10px;border-color:rgba(255,70,90,0.35);color:#ff6b81;">${t('mods.remove')}</button>` : ''}
              `;

          return `
            <article class="nx-mod-card ${isActive ? 'is-active' : ''}">
              <div class="nx-mod-head">
                <div class="nx-row-meta">
                  <span class="nx-row-title">${d.title}</span>
                  <span class="nx-row-desc">${d.desc}</span>
                </div>
                <span class="nx-mod-badge">${isActive ? t('mods.chosen') : t('mods.defaultBadge')}</span>
              </div>
              <div class="nx-mod-preview">${previewHtml}</div>
              <div class="nx-mod-actions">${actionsHtml}</div>
            </article>
          `;
        })
        .join('');
    };

    const openCreatePackModal = (): void => {
      document.getElementById('nx-create-pack-modal')?.remove();

      const draftSlots: Record<string, { path: string; fileName: string; isFolder?: boolean; previewUrl?: string }> = {};
      let draftTransparentShiftLock = false;
      let draftFolder: { path: string; fileName: string } | null = null;
      let draftExtraFiles: Array<{ path: string; fileName: string }> = [];
      let draftSplash: 'modern' | 'classic2013' | 'christmas' =
        currentState?.splashTheme === 'classic2013'
          ? 'classic2013'
          : currentState?.splashTheme === 'christmas'
            ? 'christmas'
            : 'modern';

      const backdrop = document.createElement('div');
      backdrop.id = 'nx-create-pack-modal';
      backdrop.className = 'nexus-modal-backdrop is-open';

      backdrop.innerHTML = `
        <div class="nexus-modal-box" style="max-width:860px;max-height:90vh;overflow-y:auto;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
            <div>
              <span style="font-size:17px;font-weight:800;color:#fff;display:block;">${t('mods.packModalTitle')}</span>
              <span style="font-size:12px;color:rgba(255,255,255,0.5);">${t('mods.packModalSub')}</span>
            </div>
            <button id="pm-close" class="nexus-preset-btn" type="button" style="padding:5px 11px;">X</button>
          </div>

          <label class="nexus-field">
            <span class="nexus-field-label">${t('mods.packName')}</span>
            <input id="pm-name" class="nexus-ff-input" type="text" placeholder="${esc(t('mods.packNamePlaceholder'))}" style="font-family:inherit;" />
          </label>

          <div style="display:flex;flex-direction:column;gap:8px;">
            <span class="nexus-field-label">${t('mods.packItems')}</span>
            <div id="pm-cards-grid" class="nx-pm-cards-grid"></div>
          </div>

          <div class="nx-pm-extra-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div>
                <div style="font-size:13px;font-weight:700;color:#f4f6fb;">${t('mods.packExtraTitle')}</div>
                <div style="font-size:11.5px;color:rgba(255,255,255,0.48);">${t('mods.packExtraDesc')}</div>
              </div>
              <div style="display:flex;gap:7px;flex-wrap:wrap;">
                <button type="button" id="pm-pick-folder" class="nexus-search-btn" style="padding:7px 12px;">${t('mods.pickFolder')}</button>
                <button type="button" id="pm-pick-files" class="nexus-preset-btn" style="padding:7px 12px;">${t('mods.addFiles')}</button>
              </div>
            </div>
            <div id="pm-extra-list" class="nx-pm-chip-list"></div>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;">
            <span class="nexus-field-label">${t('mods.packSplash')}</span>
            <div class="nx-splash-grid">
              <button type="button" id="pm-sp-modern" class="nx-splash-card">
                <div class="nx-card-top-row"><span class="nx-row-title">${t('mods.splashModern')}</span><span class="nx-sel-pill">${t('common.selected')}</span></div>
                <span class="nx-row-desc">${t('mods.splashModernDesc')}</span>
              </button>
              <button type="button" id="pm-sp-2013" class="nx-splash-card">
                <div class="nx-card-top-row"><span class="nx-row-title">${t('mods.splash2013')}</span><span class="nx-sel-pill">${t('common.selected')}</span></div>
                <span class="nx-row-desc">${t('mods.splash2013Desc')}</span>
              </button>
              <button type="button" id="pm-sp-christmas" class="nx-splash-card">
                <div class="nx-card-top-row"><span class="nx-row-title">${t('mods.splashXmas')}</span><span class="nx-sel-pill">${t('common.selected')}</span></div>
                <span class="nx-row-desc">${t('mods.splashXmasDesc')}</span>
              </button>
            </div>
          </div>

          <div id="pm-error" style="display:none;font-size:12px;color:#ff6b81;"></div>

          <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:8px;border-top:1px solid var(--nx-border);">
            <button id="pm-cancel" class="nexus-preset-btn" type="button">${t('common.cancel')}</button>
            <button id="pm-save" class="launch-btn" type="button" style="padding:9px 20px;font-size:12.5px;">${t('mods.savePack')}</button>
          </div>
        </div>
      `;

      const close = () => {
        document.removeEventListener('keydown', onEsc);
        if (currentAudio) {
          currentAudio.pause();
          currentAudio = null;
        }
        backdrop.remove();
        activePackModalCleanup = null;
      };
      const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
      document.addEventListener('keydown', onEsc);
      activePackModalCleanup = close;

      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
      backdrop.querySelector('#pm-close')?.addEventListener('click', close);
      backdrop.querySelector('#pm-cancel')?.addEventListener('click', close);

      const pmCardsGrid = backdrop.querySelector<HTMLElement>('#pm-cards-grid');
      const pmExtraList = backdrop.querySelector<HTMLElement>('#pm-extra-list');
      const spModern = backdrop.querySelector<HTMLButtonElement>('#pm-sp-modern');
      const sp2013 = backdrop.querySelector<HTMLButtonElement>('#pm-sp-2013');
      const spChristmas = backdrop.querySelector<HTMLButtonElement>('#pm-sp-christmas');

      const renderModalExtras = (): void => {
        if (!pmExtraList) return;
        const chips: string[] = [];
        if (draftFolder) {
          chips.push(`<span class="nx-pm-chip">${esc(draftFolder.fileName)} <button type="button" id="pm-rm-folder">X</button></span>`);
        }
        draftExtraFiles.forEach((f, idx) => {
          chips.push(`<span class="nx-pm-chip">${esc(f.fileName)} <button type="button" class="pm-rm-file" data-idx="${idx}">X</button></span>`);
        });
        pmExtraList.innerHTML =
          chips.length > 0
            ? chips.join('')
            : `<span style="font-size:11.5px;color:rgba(255,255,255,0.4);">${t('mods.noExtras')}</span>`;

        pmExtraList.querySelector('#pm-rm-folder')?.addEventListener('click', () => {
          draftFolder = null;
          renderModalExtras();
        });
        pmExtraList.querySelectorAll<HTMLButtonElement>('.pm-rm-file').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.getAttribute('data-idx') || -1);
            if (idx >= 0) {
              draftExtraFiles.splice(idx, 1);
              renderModalExtras();
            }
          });
        });
      };

      const renderModalCards = (): void => {
        if (!pmCardsGrid) return;
        const viewMap: Record<string, { fileName: string; previewUrl?: string } | undefined> = {};
        for (const [k, v] of Object.entries(draftSlots)) {
          viewMap[k] = { fileName: v.fileName, previewUrl: v.previewUrl };
        }
        if (draftTransparentShiftLock && !viewMap.shiftLock) {
          viewMap.shiftLock = { fileName: t('mods.transparent') };
        }

        pmCardsGrid.innerHTML = renderSlotCardsHtml(viewMap, 'pm');

        pmCardsGrid.querySelectorAll<HTMLButtonElement>('.pm-pick').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const slot = btn.getAttribute('data-slot');
            if (!slot) return;
            const res = await launcherAPI.mods.pickPackAsset(slot);
            if (res?.canceled || !res?.path) return;
            draftSlots[slot] = { path: res.path, fileName: res.fileName, isFolder: false, previewUrl: res.previewUrl };
            if (slot === 'shiftLock') draftTransparentShiftLock = false;
            renderModalCards();
          });
        });

        pmCardsGrid.querySelector('.pm-sky-file')?.addEventListener('click', async () => {
          const res = await launcherAPI.mods.pickPackAsset('skybox');
          if (res?.canceled || !res?.path) return;
          draftSlots.skybox = { path: res.path, fileName: res.fileName, isFolder: false, previewUrl: res.previewUrl };
          renderModalCards();
        });

        pmCardsGrid.querySelector('.pm-sky-folder')?.addEventListener('click', async () => {
          const res = await launcherAPI.mods.pickPackAsset('skyboxFolder');
          if (res?.canceled || !res?.path) return;
          draftSlots.skybox = { path: res.path, fileName: res.fileName, isFolder: true, previewUrl: res.previewUrl };
          renderModalCards();
        });

        pmCardsGrid.querySelector('.pm-transparent-sl')?.addEventListener('click', () => {
          delete draftSlots.shiftLock;
          draftTransparentShiftLock = true;
          renderModalCards();
        });

        pmCardsGrid.querySelectorAll<HTMLButtonElement>('.pm-clear').forEach((btn) => {
          btn.addEventListener('click', () => {
            const slot = btn.getAttribute('data-slot');
            if (!slot) return;
            delete draftSlots[slot];
            if (slot === 'shiftLock') draftTransparentShiftLock = false;
            renderModalCards();
          });
        });

        pmCardsGrid.querySelectorAll<HTMLButtonElement>('.pm-play-audio').forEach((btn) => {
          btn.addEventListener('click', () => {
            const src = btn.getAttribute('data-src');
            if (src) void playAudioUrl(src);
          });
        });
      };

      const syncSplashBtns = (): void => {
        spModern?.classList.toggle('is-active', draftSplash === 'modern');
        sp2013?.classList.toggle('is-active', draftSplash === 'classic2013');
        spChristmas?.classList.toggle('is-active', draftSplash === 'christmas');
      };

      spModern?.addEventListener('click', () => { draftSplash = 'modern'; syncSplashBtns(); });
      sp2013?.addEventListener('click', () => { draftSplash = 'classic2013'; syncSplashBtns(); });
      spChristmas?.addEventListener('click', () => { draftSplash = 'christmas'; syncSplashBtns(); });

      backdrop.querySelector('#pm-pick-folder')?.addEventListener('click', async () => {
        const res = await launcherAPI.mods.pickPackAsset('customFolder');
        if (res?.canceled || !res?.path) return;
        draftFolder = { path: res.path, fileName: res.fileName };
        renderModalExtras();
      });

      backdrop.querySelector('#pm-pick-files')?.addEventListener('click', async () => {
        const res = await launcherAPI.mods.pickPackAsset('extraFiles');
        if (res?.canceled || !Array.isArray(res?.paths)) return;
        for (const item of res.paths) {
          if (!draftExtraFiles.some((x) => x.path === item.path)) draftExtraFiles.push(item);
        }
        renderModalExtras();
      });

      const saveBtn = backdrop.querySelector<HTMLButtonElement>('#pm-save');
      const nameInput = backdrop.querySelector<HTMLInputElement>('#pm-name');
      const errEl = backdrop.querySelector<HTMLElement>('#pm-error');

      saveBtn?.addEventListener('click', async () => {
        const name = (nameInput?.value || '').trim();
        if (!name) {
          if (errEl) { errEl.textContent = t('mods.enterPackName'); errEl.style.display = 'block'; }
          nameInput?.focus();
          return;
        }
        saveBtn.disabled = true;
        saveBtn.textContent = t('mods.saving');
        try {
          const slotPaths: Record<string, { path: string; isFolder?: boolean }> = {};
          for (const [k, v] of Object.entries(draftSlots)) {
            slotPaths[k] = { path: v.path, isFolder: v.isFolder };
          }
          const res = await launcherAPI.mods.savePack({
            name,
            splashTheme: draftSplash,
            transparentShiftLock: draftTransparentShiftLock,
            slotPaths,
            folderPath: draftFolder?.path,
            extraFilePaths: draftExtraFiles.map((f) => f.path)
          });
          if (res?.state) renderState(res.state);
          setStatus(res?.message || t('common.ready'), Boolean(res?.success));
          close();
        } catch {
          saveBtn.disabled = false;
          saveBtn.textContent = t('mods.savePack');
        }
      });

      renderModalCards();
      renderModalExtras();
      syncSplashBtns();

      document.body.appendChild(backdrop);
      nameInput?.focus();
    };

    const renderPacks = (state: any): void => {
      if (!packsGrid) return;
      const packs: any[] = Array.isArray(state?.packs) ? state.packs : [];
      const activeId = state?.activePackId || null;

      const slotTagLabels: Record<string, string> = {
        deathSound: t('mods.slot.death.t'),
        jumpSound: t('mods.slot.jump.t'),
        cursor: t('mods.slot.cursor.t'),
        shiftLock: t('mods.slot.shift.t'),
        skybox: 'Skybox',
        customFont: t('mods.slot.font.t')
      };

      const cardsHtml = packs
        .map((p) => {
          const isActive = p.id === activeId;
          const tags: string[] = [];
          for (const key of Object.keys(p.slots || {})) {
            if (slotTagLabels[key]) tags.push(slotTagLabels[key]);
          }
          if (p.hasCustomFolder) tags.push(`+${p.customFolderFileCount || 0}`);
          if (p.splashTheme === 'classic2013') tags.push('2013');
          if (p.splashTheme === 'christmas') tags.push('Christmas');

          return `
            <div class="nx-pack-card ${isActive ? 'is-active' : ''}" data-pack-id="${esc(p.id)}">
              <div class="nx-card-top-row">
                <span class="nx-row-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(p.name)}</span>
                <span class="nx-sel-pill">${t('common.active')}</span>
              </div>
              <div class="nx-pack-tags">
                ${
                  tags.length > 0
                    ? tags.map((tg) => `<span class="nx-pack-tag">${esc(tg)}</span>`).join('')
                    : `<span class="nx-pack-tag">${t('mods.customPackTag')}</span>`
                }
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:4px;">
                <span style="font-size:11px;color:rgba(255,255,255,0.45);">${isActive ? t('mods.clickToDisable') : t('mods.clickToEnable')}</span>
                <button type="button" class="nexus-preset-btn nx-pack-del" data-pack-id="${esc(p.id)}" style="padding:4px 9px;font-size:11px;border-color:rgba(255,70,90,0.35);color:#ff6b81;">${t('common.delete')}</button>
              </div>
            </div>
          `;
        })
        .join('');

      packsGrid.innerHTML =
        cardsHtml +
        `<button type="button" id="mods-add-pack-tile" class="nx-pack-add-tile"><span style="font-size:24px;line-height:1;">+</span><span>${t('mods.addPackTile')}</span></button>`;

      packsGrid.querySelector('#mods-add-pack-tile')?.addEventListener('click', () => openCreatePackModal());

      packsGrid.querySelectorAll<HTMLElement>('.nx-pack-card').forEach((card) => {
        card.addEventListener('click', async () => {
          const id = card.getAttribute('data-pack-id');
          if (!id) return;
          const res = await launcherAPI.mods.activatePack(id);
          if (res?.state) renderState(res.state);
          setStatus(res?.message || t('common.ready'), Boolean(res?.success));
        });
      });

      packsGrid.querySelectorAll<HTMLButtonElement>('.nx-pack-del').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const id = btn.getAttribute('data-pack-id');
          if (!id) return;
          const res = await launcherAPI.mods.deletePack(id);
          if (res?.state) renderState(res.state);
          setStatus(res?.message || t('common.ready'), Boolean(res?.success));
        });
      });
    };

    const renderState = (state: any): void => {
      currentState = state || currentState;
      if (!grid) return;
      const slots = currentState?.slots || {};

      splashModern?.classList.toggle('is-active', currentState?.splashTheme === 'modern' || !currentState?.splashTheme);
      splash2013?.classList.toggle('is-active', currentState?.splashTheme === 'classic2013');
      splashChristmas?.classList.toggle('is-active', currentState?.splashTheme === 'christmas');

      if (customCountEl) customCountEl.textContent = t('mods.fileCount', { count: currentState?.customFileCount || 0 });
      if (customPathEl && currentState?.customFolderPath) {
        customPathEl.textContent = `${currentState.customFolderPath}`;
      }

      grid.innerHTML = renderSlotCardsHtml(slots, 'nx-mod');

      grid.querySelectorAll<HTMLButtonElement>('.nx-mod-pick').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const slot = btn.getAttribute('data-slot');
          if (!slot) return;
          btn.disabled = true;
          try {
            const res = await launcherAPI.mods.pickFile(slot);
            if (res?.state) renderState(res.state);
            setStatus(res?.message || t('common.ready'), Boolean(res?.success));
          } finally {
            btn.disabled = false;
          }
        });
      });

      grid.querySelector('.nx-mod-sky-file')?.addEventListener('click', async () => {
        const res = await launcherAPI.mods.pickSkybox('file');
        if (res?.state) renderState(res.state);
        setStatus(res?.message || t('common.ready'), Boolean(res?.success));
      });

      grid.querySelector('.nx-mod-sky-folder')?.addEventListener('click', async () => {
        const res = await launcherAPI.mods.pickSkybox('folder');
        if (res?.state) renderState(res.state);
        setStatus(res?.message || t('common.ready'), Boolean(res?.success));
      });

      grid.querySelectorAll<HTMLButtonElement>('.nx-mod-clear').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const slot = btn.getAttribute('data-slot');
          if (!slot) return;
          const res = await launcherAPI.mods.clearSlot(slot);
          if (res?.state) renderState(res.state);
          setStatus(res?.message || t('common.ready'), Boolean(res?.success));
        });
      });

      grid.querySelector('.nx-mod-transparent-sl')?.addEventListener('click', async () => {
        const res = await launcherAPI.mods.applyTransparentShiftLock();
        if (res?.state) renderState(res.state);
        setStatus(res?.message || t('common.ready'), Boolean(res?.success));
      });

      grid.querySelectorAll<HTMLButtonElement>('.nx-mod-play-audio').forEach((btn) => {
        btn.addEventListener('click', () => {
          const src = btn.getAttribute('data-src');
          if (src) void playAudioUrl(src);
        });
      });

      renderPacks(currentState);
    };

    renderState(currentState);

    const selectSplash = async (theme: 'modern' | 'classic2013' | 'christmas') => {
      currentState = { ...currentState, splashTheme: theme };
      renderState(currentState);
      const res = await launcherAPI.mods.setSplashTheme(theme);
      if (res?.state) renderState(res.state);
      setStatus(res?.message || t('common.ready'), Boolean(res?.success));
    };

    splashModern?.addEventListener('click', () => void selectSplash('modern'));
    splash2013?.addEventListener('click', () => void selectSplash('classic2013'));
    splashChristmas?.addEventListener('click', () => void selectSplash('christmas'));
    newPackBtn?.addEventListener('click', () => openCreatePackModal());

    previewSplashBtn?.addEventListener('click', async () => {
      await launcherAPI.mods.previewSplash(currentState?.splashTheme);
    });

    container.querySelector('#mods-btn-reset')?.addEventListener('click', async () => {
      const res = await launcherAPI.mods.resetAll();
      if (res?.state) renderState(res.state);
      setStatus(res?.message || t('common.ready'), Boolean(res?.success));
    });

    container.querySelector('#mods-open-folder')?.addEventListener('click', async () => {
      const res = await launcherAPI.mods.openCustomFolder();
      if (res?.state) renderState(res.state);
      setStatus(res?.message || t('common.ready'), Boolean(res?.success));
    });

    try {
      const initialState = await launcherAPI.mods.getState();
      if (initialState) renderState(initialState);
      setStatus(
        initialState?.installed ? `${t('common.ready')} • ${initialState.versionName}` : t('common.noRoblox'),
        Boolean(initialState?.installed)
      );
    } catch {
      setStatus('npm run build', false);
    }
  }
};