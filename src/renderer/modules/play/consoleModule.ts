import { getLang } from '../../core/i18n.js';

const launcherAPI = (window as any).launcherAPI;

function esc(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

let consoleCleanup: (() => void) | null = null;

export const consoleModule = {
  id: 'console',
  get title(): string {
    return getLang() === 'en' ? 'Console' : 'Konsol';
  },
  get subtitle(): string {
    return getLang() === 'en' ? 'Live Logs & Crash Info' : 'Canlı Kayıt ve Çökme Analizi';
  },
  iconSvg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><polyline points="7 9 11 12 7 15"/><line x1="13" y1="15" x2="17" y2="15"/></svg>`,
  render(): string {
    const en = getLang() === 'en';
    return `
      <header class="nexus-page-head">
        <div>
          <h1 class="nexus-page-title">${en ? 'Live Console' : 'Canlı Konsol'}</h1>
          <p class="nexus-page-sub">${en ? 'Monitor Roblox logs, mod syncing, and automatic crash / disconnect diagnostics.' : 'Roblox kayıtlarını, mod uygulamalarını ve otomatik çökme / kopma analizini canlı izle.'}</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button id="con-btn-scan" class="launch-btn" type="button" style="padding:8px 14px;font-size:12px;">${en ? 'Scan Last Crash' : 'Son Çökmeyi Tara'}</button>
          <button id="con-btn-logs-folder" class="nexus-preset-btn" type="button">${en ? 'Roblox Logs Folder' : 'Roblox Log Klasörü'}</button>
          <button id="con-btn-copy" class="nexus-preset-btn" type="button">${en ? 'Copy' : 'Kopyala'}</button>
          <button id="con-btn-clear" class="nexus-preset-btn" type="button" style="border-color:rgba(255,70,90,0.35);color:#ff6b81;">${en ? 'Clear' : 'Temizle'}</button>
        </div>
      </header>

      <div id="con-crash-card" style="display:none;"></div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div class="nexus-filter-row" id="con-filters">
          <button type="button" class="nexus-filter-pill is-active" data-filter="all">${en ? 'All' : 'Tümü'}</button>
          <button type="button" class="nexus-filter-pill" data-filter="errors">${en ? 'Errors & Crashes' : 'Hatalar ve Çökmeler'}</button>
          <button type="button" class="nexus-filter-pill" data-filter="roblox">Roblox</button>
          <button type="button" class="nexus-filter-pill" data-filter="mods">${en ? 'Mods' : 'Modlar'}</button>
          <button type="button" class="nexus-filter-pill" data-filter="launch">${en ? 'Launch' : 'Başlatma'}</button>
        </div>
        <input id="con-search" class="nexus-ff-input" type="text" placeholder="${en ? 'Filter logs...' : 'Kayıtlarda ara...'}" style="max-width:240px;font-family:inherit;padding:6px 10px;" />
      </div>

      <div id="con-terminal" class="nx-console-box"></div>
    `;
  },
  unmount(): void {
    if (consoleCleanup) {
      consoleCleanup();
      consoleCleanup = null;
    }
  },
  async mount(container: HTMLElement): Promise<void> {
    if (consoleCleanup) {
      consoleCleanup();
      consoleCleanup = null;
    }

    if (!document.getElementById('nx-console-styles')) {
      const style = document.createElement('style');
      style.id = 'nx-console-styles';
      style.textContent = `
        .nx-console-box{
          height:calc(100vh - 275px);min-height:300px;overflow-y:auto;
          background:#08090d;border:1px solid var(--nx-border-strong);border-radius:14px;
          padding:12px 14px;font-family:Consolas,'Cascadia Code',monospace;font-size:12px;
          line-height:1.55;display:flex;flex-direction:column;gap:4px;user-select:text;
        }
        .nx-con-line{display:flex;align-items:flex-start;gap:8px;word-break:break-word;}
        .nx-con-time{color:rgba(255,255,255,0.36);flex-shrink:0;}
        .nx-con-tag{font-weight:700;font-size:10.5px;padding:1px 6px;border-radius:5px;flex-shrink:0;}
        .nx-con-lvl-info .nx-con-tag{background:rgba(56,189,248,0.14);color:#38bdf8;}
        .nx-con-lvl-ok .nx-con-tag{background:rgba(34,197,94,0.14);color:#4ade80;}
        .nx-con-lvl-warn .nx-con-tag{background:rgba(245,158,11,0.16);color:#fbbf24;}
        .nx-con-lvl-error .nx-con-tag{background:rgba(239,68,68,0.18);color:#f87171;}
        .nx-con-lvl-crash .nx-con-tag{background:rgba(220,38,38,0.34);color:#fecaca;border:1px solid rgba(248,113,113,0.5);}
        .nx-con-lvl-roblox .nx-con-tag{background:rgba(168,85,247,0.16);color:#c084fc;}
        .nx-con-msg{color:#e2e8f0;flex:1;}
        .nx-con-lvl-error .nx-con-msg,.nx-con-lvl-crash .nx-con-msg{color:#fca5a5;}
        .nx-con-lvl-warn .nx-con-msg{color:#fde68a;}
        .nx-crash-banner{
          padding:14px 16px;border-radius:13px;background:rgba(220,38,38,0.12);
          border:1px solid rgba(248,113,113,0.42);display:flex;flex-direction:column;gap:6px;
        }
        .nx-crash-ok{
          padding:12px 15px;border-radius:13px;background:rgba(34,197,94,0.09);
          border:1px solid rgba(34,197,94,0.3);font-size:12.5px;color:#bbf7d0;
        }
      `;
      document.head.appendChild(style);
    }

    const en = getLang() === 'en';
    const terminal = container.querySelector<HTMLElement>('#con-terminal');
    const crashCard = container.querySelector<HTMLElement>('#con-crash-card');
    const searchInput = container.querySelector<HTMLInputElement>('#con-search');
    const filterBtns = container.querySelectorAll<HTMLButtonElement>('#con-filters .nexus-filter-pill');
    const copyBtn = container.querySelector<HTMLButtonElement>('#con-btn-copy');

    let activeFilter = 'all';
    let entries: any[] = [];

    const matchesFilter = (entry: any): boolean => {
      if (activeFilter === 'errors' && entry.level !== 'error' && entry.level !== 'crash' && entry.level !== 'warn') {
        return false;
      }
      if (activeFilter === 'roblox' && entry.source !== 'ROBLOX') return false;
      if (activeFilter === 'mods' && entry.source !== 'MODS') return false;
      if (activeFilter === 'launch' && entry.source !== 'LAUNCH' && entry.source !== 'JOIN') return false;

      const q = (searchInput?.value || '').trim().toLowerCase();
      if (q) {
        const hay = `${entry.source} ${entry.message} ${entry.level}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    const renderLineHtml = (e: any): string => `
      <div class="nx-con-line nx-con-lvl-${esc(e.level || 'info')}">
        <span class="nx-con-time">[${esc(e.time)}]</span>
        <span class="nx-con-tag">${esc(e.source || 'NEXUS')}</span>
        <span class="nx-con-msg">${esc(e.message || '')}</span>
      </div>
    `;

    const renderAll = (): void => {
      if (!terminal) return;
      const filtered = entries.filter(matchesFilter);
      terminal.innerHTML =
        filtered.length > 0
          ? filtered.map(renderLineHtml).join('')
          : `<div style="color:rgba(255,255,255,0.4);padding:12px 4px;">${en ? 'No log entries yet.' : 'Henüz kayıt yok.'}</div>`;
      terminal.scrollTop = terminal.scrollHeight;
    };

    const runCrashScan = async (showIfClean: boolean): Promise<void> => {
      if (!crashCard || !launcherAPI?.console?.scanCrash) return;
      const diag = await launcherAPI.console.scanCrash();
      if (diag?.found) {
        crashCard.style.display = 'block';
        crashCard.innerHTML = `
          <div class="nx-crash-banner">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <strong style="color:#fecaca;font-size:13.5px;">[${esc(diag.code)}] ${esc(en ? diag.titleEn : diag.titleTr)}</strong>
              <span style="font-size:11px;color:rgba(255,255,255,0.55);font-family:Consolas,monospace;">${esc(diag.logFile)}</span>
            </div>
            <div style="font-size:12.5px;color:#fee2e2;">${esc(en ? diag.detailEn : diag.detailTr)}</div>
            <div style="font-size:11px;color:rgba(255,255,255,0.55);font-family:Consolas,monospace;background:rgba(0,0,0,0.3);padding:6px 8px;border-radius:7px;overflow-x:auto;">${esc(diag.sampleLine)}</div>
          </div>
        `;
      } else if (showIfClean) {
        crashCard.style.display = 'block';
        crashCard.innerHTML = `<div class="nx-crash-ok">${en ? 'No crash or disconnect error detected in the latest Roblox log.' : 'Son Roblox kaydında herhangi bir çökme veya kopma hatası bulunamadı.'}</div>`;
      } else {
        crashCard.style.display = 'none';
      }
    };

    filterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.getAttribute('data-filter') || 'all';
        filterBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        renderAll();
      });
    });

    searchInput?.addEventListener('input', () => renderAll());

    container.querySelector('#con-btn-scan')?.addEventListener('click', () => void runCrashScan(true));
    container.querySelector('#con-btn-logs-folder')?.addEventListener('click', () => {
      void launcherAPI?.console?.openRobloxLogs();
    });
    container.querySelector('#con-btn-clear')?.addEventListener('click', async () => {
      await launcherAPI?.console?.clear();
      entries = (await launcherAPI?.console?.getLogs()) || [];
      if (crashCard) crashCard.style.display = 'none';
      renderAll();
    });
    copyBtn?.addEventListener('click', async () => {
      const text = entries.map((e) => `[${e.time}] [${e.source}/${e.level}] ${e.message}`).join('\n');
      try {
        await navigator.clipboard.writeText(text);
        const orig = copyBtn.textContent;
        copyBtn.textContent = en ? 'Copied!' : 'Kopyalandı!';
        setTimeout(() => { copyBtn.textContent = orig; }, 1200);
      } catch {}
    });

    const unsub = launcherAPI?.console?.onLog?.((entry: any) => {
      if (!entry) return;
      entries.push(entry);
      if (entries.length > 400) entries.shift();
      if (terminal && matchesFilter(entry)) {
        const atBottom = terminal.scrollHeight - terminal.scrollTop - terminal.clientHeight < 40;
        terminal.insertAdjacentHTML('beforeend', renderLineHtml(entry));
        if (atBottom) terminal.scrollTop = terminal.scrollHeight;
      }
    });

    consoleCleanup = () => {
      if (typeof unsub === 'function') unsub();
    };

    entries = (await launcherAPI?.console?.getLogs?.()) || [];
    renderAll();
    void runCrashScan(false);
  }
};