import { LauncherModule } from '../../core/types.js';

export const playModule: LauncherModule = {
  id: 'play',
  title: 'Ana Sayfa',
  subtitle: 'Play',
  iconSvg: `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
      <path d="M7 5.2L19 12L7 18.8V5.2Z" fill="currentColor" />
    </svg>
  `,

  render(): string {
    return `
      <section class="hero-card">
        <div class="hero-eyebrow">
          <span>PITCH BLACK EDITION</span>
          <span>•</span>
          <span>DIRECT LAUNCH</span>
        </div>

        <h1 class="hero-title">Roblox'u Anında Başlat</h1>
        <p class="hero-description">
          Bilgisayarındaki en güncel <code>RobloxPlayerBeta.exe</code> istemcisini otomatik olarak tespit eder ve doğrudan başlatır. Gerekirse <code>roblox-player:</code> protokolüne otomatik geçiş yapar.
        </p>

        <div class="launch-row">
          <button id="launch-roblox-btn" class="launch-btn" type="button">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M7 5L19 12L7 19V5Z" fill="currentColor" />
            </svg>
            <span>Roblox'u Başlat</span>
          </button>

          <div id="launch-status-banner" class="status-banner" role="status" aria-live="polite">
            <span class="status-indicator"></span>
            <span id="launch-status-text">Hazır</span>
          </div>
        </div>
      </section>

      <section class="info-grid">
        <article class="info-card">
          <span class="info-label">Kurulu Sürüm</span>
          <span id="info-version" class="info-value">Taranıyor...</span>
          <span id="info-updated" class="info-sub">%LocalAppData%\\Roblox\\Versions</span>
        </article>

        <article class="info-card">
          <span class="info-label">Çalıştırılabilir Dosya</span>
          <span id="info-exe" class="info-value">Kontrol ediliyor...</span>
          <span class="info-sub">Otomatik güncel sürüm seçimi</span>
        </article>

        <article class="info-card">
          <span class="info-label">Modül Durumu</span>
          <span class="info-value">Ana Sayfa (Play) Aktif</span>
          <span class="info-sub">Yeni modüller için eklenti mimarisi hazır</span>
        </article>
      </section>
    `;
  },

  async mount(container: HTMLElement): Promise<void> {
    const launchBtn = container.querySelector<HTMLButtonElement>('#launch-roblox-btn');
    const statusBanner = container.querySelector<HTMLElement>('#launch-status-banner');
    const statusText = container.querySelector<HTMLElement>('#launch-status-text');

    const versionEl = container.querySelector<HTMLElement>('#info-version');
    const updatedEl = container.querySelector<HTMLElement>('#info-updated');
    const exeEl = container.querySelector<HTMLElement>('#info-exe');

    const setStatus = (state: 'idle' | 'launching' | 'success' | 'error', text: string) => {
      if (!statusBanner || !statusText) return;
      statusBanner.classList.remove('is-launching', 'is-success', 'is-error');
      if (state === 'launching') statusBanner.classList.add('is-launching');
      if (state === 'success') statusBanner.classList.add('is-success');
      if (state === 'error') statusBanner.classList.add('is-error');
      statusText.textContent = text;
    };

    try {
      const info = await window.launcherAPI.roblox.getInfo();
      if (versionEl && updatedEl && exeEl) {
        if (info.installed && info.versionName && info.executablePath) {
          versionEl.textContent = info.versionName;
          updatedEl.textContent = info.updatedAt
            ? `Son güncelleme: ${new Date(info.updatedAt).toLocaleString('tr-TR')}`
            : 'Roblox kurulumu doğrulandı';
          exeEl.textContent = info.executablePath;
        } else {
          versionEl.textContent = 'Bulunamadı';
          updatedEl.textContent = 'roblox-player: protokolü fallback olarak kullanılacak';
          exeEl.textContent = info.versionsDirectory;
        }
      }
    } catch {
      if (versionEl) versionEl.textContent = 'Okunamadı';
      if (exeEl) exeEl.textContent = 'Sistem bilgisi alınamadı';
    }

    launchBtn?.addEventListener('click', async () => {
      if (!launchBtn) return;
      launchBtn.disabled = true;
      setStatus('launching', 'Roblox başlatılıyor...');

      try {
        const result = await window.launcherAPI.roblox.launch();
        if (result.success) {
          setStatus('success', result.message);
        } else {
          setStatus('error', result.message);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Bilinmeyen başlatma hatası';
        setStatus('error', message);
      } finally {
        setTimeout(() => {
          launchBtn.disabled = false;
        }, 900);
      }
    });
  }
};
