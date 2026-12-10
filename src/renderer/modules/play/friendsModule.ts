const launcherAPI = (window as any).launcherAPI;

const ICON_CLOSE = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;

function esc(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getActiveAccountId(): string {
  return localStorage.getItem('nexus-active-account') || '';
}

function getPresenceMeta(presenceType: number, lastLocation: string) {
  if (presenceType === 2) {
    return { color: '#00e676', label: lastLocation || 'Oyunda' };
  }
  if (presenceType === 1) {
    return { color: '#00b0ff', label: 'Çevrimiçi' };
  }
  if (presenceType === 3) {
    return { color: '#ffab00', label: 'Roblox Studio' };
  }
  return { color: '#6b7280', label: 'Çevrimdışı' };
}

function renderFriendAvatar(avatarUrl: string, name: string, size: number, dotColor?: string): string {
  const initial = esc((name || 'R').charAt(0).toUpperCase());
  const dotSize = Math.max(10, Math.round(size * 0.28));
  const dot = dotColor
    ? `<span style="position:absolute;right:0;bottom:0;width:${dotSize}px;height:${dotSize}px;border-radius:50%;background:${dotColor};border:2px solid #0e1017;box-shadow:0 0 6px ${dotColor}80;"></span>`
    : '';

  return `
    <div style="position:relative;width:${size}px;height:${size}px;flex-shrink:0;">
      <div style="width:100%;height:100%;border-radius:50%;overflow:hidden;background:#1b1e2a;border:1px solid rgba(255,255,255,0.12);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:${Math.round(size * 0.4)}px;">
        ${
          avatarUrl
            ? `<img src="${esc(avatarUrl)}" alt="${esc(name)}" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;display:block;" />`
            : initial
        }
      </div>
      ${dot}
    </div>
  `;
}

export function openJoinGameModal(options: {
  gameName: string;
  placeId: string;
  universeId?: number;
  thumbnailUrl?: string;
  friends: any[];
  onJoinFriend: (friend: any) => Promise<void>;
  onLaunchNormal: () => Promise<void>;
}): void {
  const old = document.getElementById('nexus-join-game-modal');
  if (old) old.remove();

  const matchingFriends = options.friends.filter((f) => {
    if (f.presenceType !== 2) return false;
    const matchPlace =
      (f.placeId && String(f.placeId) === String(options.placeId)) ||
      (f.rootPlaceId && String(f.rootPlaceId) === String(options.placeId));
    const matchUniverse =
      options.universeId && f.universeId && Number(f.universeId) === Number(options.universeId);
    return Boolean(matchPlace || matchUniverse);
  });

  const backdrop = document.createElement('div');
  backdrop.id = 'nexus-join-game-modal';
  backdrop.className = 'nexus-modal-backdrop is-open';

  backdrop.innerHTML = `
    <div class="nexus-modal-box" style="max-width: 460px; gap: 14px;">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px;">
        <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
          ${
            options.thumbnailUrl
              ? `<img src="${esc(options.thumbnailUrl)}" alt="" style="width: 46px; height: 46px; border-radius: 10px; object-fit: cover; flex-shrink: 0; border: 1px solid var(--nx-border);" />`
              : ''
          }
          <div style="display: flex; flex-direction: column; min-width: 0;">
            <span style="font-size: 15px; font-weight: 800; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${esc(options.gameName)}</span>
            <span style="font-size: 11.5px; color: rgba(255,255,255,0.5);">Katılacağın arkadaşı seç veya doğrudan gir</span>
          </div>
        </div>
        <button id="nx-jm-close" class="nexus-preset-btn" type="button" style="padding: 6px 9px; flex-shrink: 0; display: flex; align-items: center; justify-content: center;">${ICON_CLOSE}</button>
      </div>

      <div style="display: flex; flex-direction: column; gap: 8px; max-height: 260px; overflow-y: auto; padding-right: 2px;">
        <span style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255,255,255,0.48);">
          Bu Oyundaki Arkadaşların (${matchingFriends.length})
        </span>

        ${
          matchingFriends.length > 0
            ? matchingFriends
                .map(
                  (f) => `
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 11px; border-radius: 12px; background: rgba(0, 230, 118, 0.07); border: 1px solid rgba(0, 230, 118, 0.28);">
                    <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1;">
                      ${renderFriendAvatar(f.avatarUrl, f.displayName, 36, '#00e676')}
                      <div style="display: flex; flex-direction: column; min-width: 0;">
                        <span style="font-size: 13px; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${esc(f.displayName)}</span>
                        <span style="font-size: 11px; color: rgba(255,255,255,0.52); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">@${esc(f.username)}</span>
                      </div>
                    </div>
                    <button class="nx-jm-join-btn" data-uid="${f.id}" type="button" style="background: #00e676; color: #050507; border: none; padding: 7px 14px; border-radius: 9px; font-size: 12px; font-weight: 800; cursor: pointer; flex-shrink: 0; white-space: nowrap;">
                      Katıl
                    </button>
                  </div>
                `
                )
                .join('')
            : `<div style="padding: 14px; border-radius: 11px; background: var(--nx-surface); border: 1px solid var(--nx-border); font-size: 12px; color: rgba(255,255,255,0.5); text-align: center;">
                Bu oyunda şu an aktif arkadaşın görünmüyor.
              </div>`
        }
      </div>

      <div style="display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--nx-border); padding-top: 12px;">
        <button id="nx-jm-launch-normal" class="launch-btn" type="button" style="width: 100%; justify-content: center; padding: 11px 16px; font-size: 13px;">
          <span>Hiçbirine Katılmadan Gir</span>
        </button>
      </div>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEsc);
    backdrop.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeModal();
  };

  document.addEventListener('keydown', onEsc);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  backdrop.querySelector('#nx-jm-close')?.addEventListener('click', closeModal);

  backdrop.querySelectorAll<HTMLButtonElement>('.nx-jm-join-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const uid = Number(btn.getAttribute('data-uid') || 0);
      const target = options.friends.find((f) => Number(f.id) === uid);
      if (!target) return;
      closeModal();
      await options.onJoinFriend(target);
    });
  });

  backdrop.querySelector('#nx-jm-launch-normal')?.addEventListener('click', async () => {
    closeModal();
    await options.onLaunchNormal();
  });

  document.body.appendChild(backdrop);
}

export const friendsModule = {
  id: 'friends',
  title: 'Arkadaşlar',
  subtitle: 'Ekle, Çıkar & Katıl',
  iconSvg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  render(): string {
    return `
      <header class="nexus-page-head">
        <div>
          <h1 class="nexus-page-title">Arkadaşlar</h1>
          <p class="nexus-page-sub">Roblox kullanıcılarını ara, arkadaş ekle/çıkar veya oynadıkları sunucuya tek tıkla katıl.</p>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <button id="fr-btn-refresh" class="nexus-preset-btn" type="button">Yenile</button>
          <div id="fr-status-banner" class="status-banner">
            <span class="status-indicator"></span>
            <span id="fr-status-text">Yükleniyor...</span>
          </div>
        </div>
      </header>

      <section class="nx-group">
        <div class="nx-group-head">
          <span class="nx-group-title">Oyuncu Ara & Arkadaş Ekle</span>
          <span class="nx-group-hint">Kullanıcı adını yazıp Enter'a bas</span>
        </div>

        <div style="display: flex; gap: 8px; align-items: center;">
          <input id="fr-search-input" class="nexus-ff-input" type="text" placeholder="Roblox kullanıcı adı ara..." style="flex: 1; font-family: inherit;" />
          <button id="fr-search-btn" class="launch-btn" type="button" style="padding: 8px 16px; font-size: 12.5px; white-space: nowrap; flex-shrink: 0;">Ara</button>
        </div>

        <div id="fr-search-results" style="display: none; grid-template-columns: repeat(auto-fill, minmax(285px, 1fr)); gap: 10px; margin-top: 4px;"></div>
      </section>

      <section id="fr-requests-section" class="nx-group" style="display: none;">
        <div class="nx-group-head">
          <span class="nx-group-title">Gelen Arkadaşlık İstekleri <span id="fr-req-count" style="font-size: 12px; color: var(--nx-accent);"></span></span>
        </div>
        <div id="fr-requests-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(265px, 1fr)); gap: 10px;"></div>
      </section>

      <section class="nx-group" style="margin-bottom: 24px;">
        <div class="nx-group-head">
          <span class="nx-group-title">Arkadaş Listen <span id="fr-list-count" style="font-size: 12px; color: rgba(255,255,255,0.5);"></span></span>
          <input id="fr-filter-input" class="nexus-ff-input" type="text" placeholder="Arkadaşlarında filtrele..." style="width: 210px; font-family: inherit; padding: 6px 10px; font-size: 12px;" />
        </div>
        <div id="fr-list-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(265px, 1fr)); gap: 11px;"></div>
      </section>
    `;
  },
  async mount(container: HTMLElement): Promise<void> {
    const statusBanner = container.querySelector<HTMLElement>('#fr-status-banner');
    const statusText = container.querySelector<HTMLElement>('#fr-status-text');
    const searchInput = container.querySelector<HTMLInputElement>('#fr-search-input');
    const searchBtn = container.querySelector<HTMLButtonElement>('#fr-search-btn');
    const searchResultsEl = container.querySelector<HTMLElement>('#fr-search-results');
    const reqSection = container.querySelector<HTMLElement>('#fr-requests-section');
    const reqCountEl = container.querySelector<HTMLElement>('#fr-req-count');
    const reqGrid = container.querySelector<HTMLElement>('#fr-requests-grid');
    const listCountEl = container.querySelector<HTMLElement>('#fr-list-count');
    const listGrid = container.querySelector<HTMLElement>('#fr-list-grid');
    const filterInput = container.querySelector<HTMLInputElement>('#fr-filter-input');
    const refreshBtn = container.querySelector<HTMLButtonElement>('#fr-btn-refresh');

    let friendsList: any[] = [];

    const setStatus = (msg: string, isSuccess = false): void => {
      if (statusText) statusText.textContent = msg;
      if (statusBanner) statusBanner.classList.toggle('is-success', isSuccess);
    };

    const renderFriendsGrid = (): void => {
      if (!listGrid) return;
      const q = (filterInput?.value || '').trim().toLowerCase();
      const filtered = friendsList.filter(
        (f) => !q || f.displayName.toLowerCase().includes(q) || f.username.toLowerCase().includes(q)
      );

      if (listCountEl) listCountEl.textContent = `(${friendsList.length})`;

      if (filtered.length === 0) {
        listGrid.innerHTML = `
          <div class="nexus-tile" style="grid-column: 1 / -1; align-items: center; text-align: center; padding: 26px;">
            <span style="font-size: 13.5px; font-weight: 700; color: #fff;">${
              friendsList.length === 0 ? 'Arkadaş bulunamadı veya aktif hesap seçili değil' : 'Aramayla eşleşen arkadaş yok'
            }</span>
          </div>
        `;
        return;
      }

      listGrid.innerHTML = filtered
        .map((f) => {
          const pm = getPresenceMeta(f.presenceType, f.lastLocation);
          const isPlaying = f.presenceType === 2;
          return `
            <article class="nexus-acc-card" style="padding: 13px; gap: 11px; ${isPlaying ? 'border-color: rgba(0, 230, 118, 0.35);' : ''}">
              <div style="display: flex; align-items: center; gap: 11px;">
                ${renderFriendAvatar(f.avatarUrl, f.displayName, 46, pm.color)}
                <div style="display: flex; flex-direction: column; min-width: 0; flex: 1; gap: 2px;">
                  <span style="font-size: 14px; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${esc(f.displayName)}</span>
                  <span style="font-size: 11.5px; color: rgba(255,255,255,0.5); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">@${esc(f.username)}</span>
                  <span title="${esc(pm.label)}" style="font-size: 10.5px; font-weight: 700; color: ${pm.color}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                    ${esc(pm.label)}
                  </span>
                </div>
              </div>

              <div style="display: flex; gap: 7px;">
                ${
                  isPlaying
                    ? `<button class="fr-btn-join" data-uid="${f.id}" type="button" style="flex: 1; background: #00e676; border: none; color: #050507; padding: 7px 10px; border-radius: 9px; font-size: 12px; font-weight: 800; cursor: pointer; white-space: nowrap;">Katıl</button>`
                    : ''
                }
                <button class="fr-btn-unfriend" data-uid="${f.id}" data-name="${esc(f.displayName)}" type="button" style="${isPlaying ? '' : 'flex: 1;'} background: rgba(255, 70, 90, 0.1); border: 1px solid rgba(255, 70, 90, 0.32); color: #ff5b6e; padding: 7px 11px; border-radius: 9px; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap;">
                  Arkadaşlıktan Çıkar
                </button>
              </div>
            </article>
          `;
        })
        .join('');

      listGrid.querySelectorAll<HTMLButtonElement>('.fr-btn-join').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = Number(btn.getAttribute('data-uid') || 0);
          const friend = friendsList.find((x) => Number(x.id) === uid);
          if (!friend) return;
          btn.disabled = true;
          setStatus(`${friend.displayName} sunucusuna bağlanılıyor...`, false);
          const res = await launcherAPI.friends.join(
            getActiveAccountId(),
            friend.id,
            friend.displayName,
            friend.placeId,
            friend.gameId
          );
          setStatus(res.message, res.success);
          btn.disabled = false;
        });
      });

      listGrid.querySelectorAll<HTMLButtonElement>('.fr-btn-unfriend').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = Number(btn.getAttribute('data-uid') || 0);
          const name = btn.getAttribute('data-name') || 'Kullanıcı';
          btn.disabled = true;
          const res = await launcherAPI.friends.unfriend(uid, getActiveAccountId());
          setStatus(res.success ? `${name} arkadaşlıktan çıkarıldı.` : res.message, res.success);
          if (res.success) {
            friendsList = friendsList.filter((x) => Number(x.id) !== uid);
            renderFriendsGrid();
          } else {
            btn.disabled = false;
          }
        });
      });
    };

    const loadAllData = async (): Promise<void> => {
      const accId = getActiveAccountId();
      if (!accId) {
        setStatus('Önce Hesaplar sekmesinden bir Roblox hesabı ekle.', false);
        friendsList = [];
        renderFriendsGrid();
        return;
      }

      setStatus('Arkadaşlar ve çevrimiçi durumlar yükleniyor...', false);
      const [list, requests] = await Promise.all([
        launcherAPI.friends.getList(accId),
        launcherAPI.friends.getRequests(accId)
      ]);

      friendsList = Array.isArray(list) ? list : [];
      renderFriendsGrid();

      const reqArr = Array.isArray(requests) ? requests : [];
      if (reqSection && reqGrid) {
        if (reqArr.length > 0) {
          reqSection.style.display = 'flex';
          if (reqCountEl) reqCountEl.textContent = `(${reqArr.length})`;
          reqGrid.innerHTML = reqArr
            .map(
              (r: any) => `
              <div class="nexus-acc-card" style="padding: 12px; gap: 10px;">
                <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
                  ${renderFriendAvatar(r.avatarUrl, r.displayName, 40)}
                  <div style="display: flex; flex-direction: column; min-width: 0; flex: 1;">
                    <span style="font-size: 13.5px; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${esc(r.displayName)}</span>
                    <span style="font-size: 11px; color: rgba(255,255,255,0.5); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">@${esc(r.username)}</span>
                  </div>
                </div>
                <div style="display: flex; gap: 7px;">
                  <button class="fr-req-accept" data-uid="${r.id}" type="button" style="flex: 1; background: rgba(0, 230, 118, 0.16); border: 1px solid rgba(0, 230, 118, 0.4); color: #4ade80; padding: 6px; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap;">Kabul Et</button>
                  <button class="fr-req-decline" data-uid="${r.id}" type="button" style="background: rgba(255, 70, 90, 0.1); border: 1px solid rgba(255, 70, 90, 0.3); color: #ff5b6e; padding: 6px 11px; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap;">Reddet</button>
                </div>
              </div>
            `
            )
            .join('');

          reqGrid.querySelectorAll<HTMLButtonElement>('.fr-req-accept').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const uid = Number(btn.getAttribute('data-uid') || 0);
              btn.disabled = true;
              const res = await launcherAPI.friends.acceptRequest(uid, accId);
              setStatus(res.message, res.success);
              if (res.success) await loadAllData();
            });
          });

          reqGrid.querySelectorAll<HTMLButtonElement>('.fr-req-decline').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const uid = Number(btn.getAttribute('data-uid') || 0);
              btn.disabled = true;
              const res = await launcherAPI.friends.declineRequest(uid, accId);
              setStatus(res.message, res.success);
              if (res.success) await loadAllData();
            });
          });
        } else {
          reqSection.style.display = 'none';
        }
      }

      const playingCount = friendsList.filter((f) => f.presenceType === 2).length;
      setStatus(`${friendsList.length} arkadaş • ${playingCount} kişi oyunda`, true);
    };

    const runSearch = async (): Promise<void> => {
      const q = (searchInput?.value || '').trim();
      if (!searchResultsEl) return;
      if (q.length < 2) {
        searchResultsEl.style.display = 'none';
        searchResultsEl.innerHTML = '';
        return;
      }

      searchResultsEl.style.display = 'grid';
      searchResultsEl.innerHTML = `<div class="nexus-tile" style="grid-column: 1 / -1;"><span class="nx-row-desc">"${esc(q)}" aranıyor...</span></div>`;

      const accId = getActiveAccountId();
      const users: any[] = await launcherAPI.friends.searchUsers(q, accId);
      if (!Array.isArray(users) || users.length === 0) {
        searchResultsEl.innerHTML = `<div class="nexus-tile" style="grid-column: 1 / -1;"><span class="nx-row-desc">Kullanıcı bulunamadı.</span></div>`;
        return;
      }

      searchResultsEl.innerHTML = users
        .map((u) => {
          let actionBtn = `<button class="fr-sr-add" data-uid="${u.id}" type="button" style="background: var(--nx-accent-soft); border: 1px solid var(--nx-accent-border); color: var(--nx-accent); padding: 7px 11px; border-radius: 8px; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap; flex-shrink: 0;">+ Arkadaş Ekle</button>`;
          if (u.status === 'Friends') {
            actionBtn = `<button class="fr-sr-unfriend" data-uid="${u.id}" type="button" style="background: rgba(255, 70, 90, 0.1); border: 1px solid rgba(255, 70, 90, 0.32); color: #ff5b6e; padding: 7px 11px; border-radius: 8px; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap; flex-shrink: 0;">Çıkar</button>`;
          } else if (u.status === 'RequestSent') {
            actionBtn = `<span style="font-size: 11px; font-weight: 700; color: rgba(255,255,255,0.55); padding: 6px 9px; white-space: nowrap; flex-shrink: 0;">İstek Gönderildi</span>`;
          } else if (u.status === 'RequestReceived') {
            actionBtn = `<button class="fr-sr-accept" data-uid="${u.id}" type="button" style="background: rgba(0, 230, 118, 0.16); border: 1px solid rgba(0, 230, 118, 0.4); color: #4ade80; padding: 7px 11px; border-radius: 8px; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap; flex-shrink: 0;">Kabul Et</button>`;
          }

          return `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: 12px; background: var(--nx-surface); border: 1px solid var(--nx-border); min-width: 0;">
              <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1;">
                ${renderFriendAvatar(u.avatarUrl, u.displayName, 38)}
                <div style="display: flex; flex-direction: column; min-width: 0;">
                  <span style="font-size: 13px; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${esc(u.displayName)}</span>
                  <span style="font-size: 11px; color: rgba(255,255,255,0.5); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">@${esc(u.username)}</span>
                </div>
              </div>
              ${actionBtn}
            </div>
          `;
        })
        .join('');

      searchResultsEl.querySelectorAll<HTMLButtonElement>('.fr-sr-add').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = Number(btn.getAttribute('data-uid') || 0);
          btn.disabled = true;
          const res = await launcherAPI.friends.sendRequest(uid, accId);
          setStatus(res.message, res.success);
          if (res.success) btn.textContent = 'Gönderildi';
          else btn.disabled = false;
        });
      });

      searchResultsEl.querySelectorAll<HTMLButtonElement>('.fr-sr-accept').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = Number(btn.getAttribute('data-uid') || 0);
          btn.disabled = true;
          const res = await launcherAPI.friends.acceptRequest(uid, accId);
          setStatus(res.message, res.success);
          if (res.success) {
            btn.textContent = 'Arkadaş';
            await loadAllData();
          } else btn.disabled = false;
        });
      });

      searchResultsEl.querySelectorAll<HTMLButtonElement>('.fr-sr-unfriend').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = Number(btn.getAttribute('data-uid') || 0);
          btn.disabled = true;
          const res = await launcherAPI.friends.unfriend(uid, accId);
          setStatus(res.message, res.success);
          if (res.success) {
            btn.textContent = 'Çıkarıldı';
            await loadAllData();
          } else btn.disabled = false;
        });
      });
    };

    searchBtn?.addEventListener('click', () => void runSearch());
    searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void runSearch();
    });
    filterInput?.addEventListener('input', () => renderFriendsGrid());
    refreshBtn?.addEventListener('click', () => void loadAllData());

    await loadAllData();
  }
};