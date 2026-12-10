import { LauncherModule } from '../core/types.js';

export function renderSidebar(
  container: HTMLElement,
  modules: readonly LauncherModule[],
  activeId: string | null,
  onSelect: (moduleId: string) => void
): void {
  const navItemsHtml = modules
    .map(
      (mod) => `
        <button
          class="nav-item ${mod.id === activeId ? 'active' : ''}"
          data-module-id="${mod.id}"
          type="button"
        >
          <span class="nav-icon">${mod.iconSvg}</span>
          <span class="nav-meta">
            <span class="nav-title">${mod.title}</span>
            <span class="nav-subtitle">${mod.subtitle}</span>
          </span>
        </button>
      `
    )
    .join('');

  container.innerHTML = `
    <div>
      <div class="sidebar-section-label">Modüller</div>
      <nav class="sidebar-nav" aria-label="Ana Menü">
        ${navItemsHtml}
      </nav>
    </div>

    <div class="sidebar-footer">
      <div class="footer-pill">
        <span class="footer-dot"></span>
        <span>Modüler Çekirdek Hazır</span>
      </div>
      <p class="footer-desc">
        Multi-Launch, FastFlag Editor ve Ayarlar modülleri için genişletilebilir mimari aktif.
      </p>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.moduleId;
      if (id) {
        onSelect(id);
      }
    });
  });
}
