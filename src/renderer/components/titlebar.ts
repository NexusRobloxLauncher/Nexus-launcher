export function mountTitlebar(container: HTMLElement) {
  container.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; width: 100%; height: 32px; background: transparent; -webkit-app-region: drag; user-select: none;">
     <div style="padding-left: 12px; display: flex; align-items: center; gap: 9px; font-size: 13px; font-weight: 700; letter-spacing: 0.04em; color: rgba(255,255,255,0.92);">
      <img src="./icon.png" alt="Nexus" style="width: 28px; height: 28px; border-radius: 7px; object-fit: cover; display: block; flex-shrink: 0;" />
      <span>NEXUS LAUNCHER</span>
    </div>
      <div style="-webkit-app-region: no-drag; display: flex; height: 100%;">
        <button id="btn-minimize" style="width: 46px; height: 100%; background: transparent; border: none; color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: background 0.2s;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/></svg>
        </button>
        <button id="btn-maximize" style="width: 46px; height: 100%; background: transparent; border: none; color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: background 0.2s;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/></svg>
        </button>
        <button id="btn-close" style="width: 46px; height: 100%; background: transparent; border: none; color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: background 0.2s;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    </div>
  `;

  const hoverStyle = document.createElement('style');
  hoverStyle.textContent = `
    #btn-minimize:hover, #btn-maximize:hover { background: rgba(255,255,255,0.1) !important; }
    #btn-close:hover { background: #e81123 !important; }
  `;
  document.head.appendChild(hoverStyle);

  // @ts-ignore
  container.querySelector('#btn-minimize')?.addEventListener('click', () => window.launcherAPI.window.minimize());
  // @ts-ignore
  container.querySelector('#btn-maximize')?.addEventListener('click', () => window.launcherAPI.window.maximize());
  // @ts-ignore
  container.querySelector('#btn-close')?.addEventListener('click', () => window.launcherAPI.window.close());
}