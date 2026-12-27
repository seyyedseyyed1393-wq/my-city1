import {
  BUILDINGS,
  LAND_ZONES,
  SHOP_ITEMS,
  UNITS,
  getUpgradeCost,
  getXpForNextLevel,
} from '../data/catalog';
import type { GameBackend } from '../api/GameBackend';
import type { SoundEngine } from '../audio/SoundEngine';
import type { BattleSnapshot } from '../battle/BattleSystem';
import type {
  BattleResultSummary,
  BuildingCategory,
  BuildingTypeId,
  PlacedBuilding,
  PlayerAccount,
  RivalCitySummary,
  UnitTypeId,
} from '../types';

export interface GameUICallbacks {
  onStartGame: () => void;
  onBeginPlacement: (type: BuildingTypeId) => void;
  onCancelPlacement: () => void;
  onRotatePlacement: () => void;
  onVisitCity: (playerId: string) => void;
  onReturnHome: () => void;
  onStartBattle: (playerId: string) => void;
  onSelectBattleUnit: (unit: UnitTypeId) => void;
  onDeployWave: () => void;
  onRetreatBattle: () => void;
  onSelectBuilding: (uid: string | null) => void;
  onSettingsChanged: () => void;
}

export class GameUI {
  private activeModal: string | null = null;
  private buildCategory: BuildingCategory | 'all' | 'land' = 'all';
  private playersTab: 'directory' | 'transfer' | 'history' = 'directory';
  private transferTarget: RivalCitySummary | null = null;
  private searchResult: RivalCitySummary | null = null;
  private searchError = '';

  // Cached DOM refs
  private titleScreen = document.getElementById('title-screen')!;
  private btnStart = document.getElementById('btn-start') as HTMLButtonElement;
  private titleAccChip = document.getElementById('title-account-chip')!;
  private hudRoot = document.getElementById('hud-root')!;
  private hudLevel = document.getElementById('hud-level')!;
  private hudUsername = document.getElementById('hud-username')!;
  private hudPlayerId = document.getElementById('hud-player-id')!;
  private resCoins = document.getElementById('res-coins')!;
  private resMaterials = document.getElementById('res-materials')!;
  private resFood = document.getElementById('res-food')!;
  private resEnergy = document.getElementById('res-energy')!;
  private resPopulation = document.getElementById('res-population')!;
  private notifDot = document.getElementById('notif-dot')!;
  private btnMute = document.getElementById('btn-mute')!;
  private contextBanner = document.getElementById('context-banner')!;
  private inspectorEl = document.getElementById('building-inspector')!;
  private toastStack = document.getElementById('toast-stack')!;
  private hudNav = document.getElementById('hud-nav')!;
  private modalBackdrop = document.getElementById('modal-backdrop')!;
  private modalTitle = document.getElementById('modal-title')!;
  private modalBody = document.getElementById('modal-body')!;
  private battleHud = document.getElementById('battle-hud')!;
  private minimapPanel = document.getElementById('minimap-panel')!;
  private minimapTitle = document.getElementById('minimap-title')!;

  constructor(
    private backend: GameBackend,
    private sound: SoundEngine,
    private cb: GameUICallbacks
  ) {
    this.bindStaticEvents();
    this.updateDeviceControlCopy();
  }

  private updateDeviceControlCopy(): void {
    const hint = document.getElementById('title-controls-hint');
    if (!hint) return;
    const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
    hint.textContent = isTouch
      ? 'Drag to rotate • Pinch to zoom • Two-finger drag to pan • Tap buildings to manage'
      : 'Drag to rotate • Right-drag to pan • Scroll to zoom • Click buildings to manage';
  }

  private bindStaticEvents(): void {
    this.btnStart.addEventListener('click', () => {
      if (this.btnStart.disabled) return;
      this.cb.onStartGame();
    });

    document.getElementById('btn-profile-pill')?.addEventListener('click', () => {
      this.sound.playSfx('click');
      this.openModal('profile');
    });

    document.getElementById('btn-collect-all')?.addEventListener('click', async () => {
      const res = await this.backend.collectAll();
      if (res.ok && res.data) {
        this.sound.playSfx('collect');
        this.toast(`Collected ${res.data.totalCollected} total resources!`, 'success');
      } else {
        this.toast(res.error ?? 'Nothing ready yet.', 'warn');
      }
    });

    document.getElementById('btn-notifications')?.addEventListener('click', () => {
      this.sound.playSfx('click');
      this.backend.markNotificationsRead();
      this.openModal('notifications');
    });

    this.btnMute.addEventListener('click', async () => {
      const muted = this.sound.toggleMute();
      this.btnMute.textContent = muted ? '🔇' : '🔊';
      await this.backend.updateSettings({ muted });
    });

    document.getElementById('btn-settings-top')?.addEventListener('click', () => {
      this.sound.playSfx('click');
      this.openModal('settings');
    });

    document.getElementById('btn-minimap-toggle')?.addEventListener('click', (e) => {
      const collapsed = this.minimapPanel.classList.toggle('collapsed');
      (e.currentTarget as HTMLButtonElement).textContent = collapsed ? '+' : '−';
    });

    this.hudNav.querySelectorAll<HTMLButtonElement>('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.playSfx('click');
        const nav = btn.dataset.nav ?? 'city';
        if (nav === 'city') {
          this.closeModal();
          this.cb.onCancelPlacement();
          this.cb.onReturnHome();
        } else {
          this.openModal(nav);
        }
      });
    });

    document.getElementById('modal-close')?.addEventListener('click', () => {
      this.sound.playSfx('click');
      this.closeModal();
    });

    this.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.modalBackdrop) this.closeModal();
    });

    document.getElementById('btn-deploy-wave')?.addEventListener('click', () => {
      this.cb.onDeployWave();
    });

    document.getElementById('btn-retreat')?.addEventListener('click', () => {
      this.sound.playSfx('click');
      this.cb.onRetreatBattle();
    });
  }

  setReadyToStart(acc: PlayerAccount): void {
    this.titleAccChip.textContent = `Mayor ${acc.username} • ${acc.playerId} • LV ${acc.level}`;
    this.btnStart.disabled = false;
    this.btnStart.dataset.gate = 'ready';
    this.btnStart.textContent = 'ENTER MY CITY';
  }

  showGameplay(): void {
    this.titleScreen.classList.add('hidden');
    this.hudRoot.classList.remove('hidden');
    this.refreshHud();
  }

  showTitle(acc: PlayerAccount): void {
    this.closeModal();
    this.hudRoot.classList.add('hidden');
    this.titleScreen.classList.remove('hidden');
    this.setReadyToStart(acc);
  }

  toast(message: string, kind: 'info' | 'success' | 'error' | 'warn' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    this.toastStack.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  refreshHud(): void {
    const acc = this.backend.getActiveAccount();
    this.hudLevel.textContent = `LV ${acc.level}`;
    this.hudUsername.textContent = acc.username;
    this.hudPlayerId.textContent = acc.playerId;
    this.resCoins.textContent = Math.floor(acc.resources.coins).toLocaleString();
    this.resMaterials.textContent = Math.floor(acc.resources.materials).toLocaleString();
    this.resFood.textContent = Math.floor(acc.resources.food).toLocaleString();
    this.resEnergy.textContent = Math.floor(acc.resources.energy).toLocaleString();
    this.resPopulation.textContent = `${acc.resources.population}/${acc.resources.populationCap}`;
    this.btnMute.textContent = acc.settings.muted ? '🔇' : '🔊';

    const unread = acc.notifications.filter((n) => !n.read).length;
    if (unread > 0) {
      this.notifDot.textContent = String(unread);
      this.notifDot.classList.remove('hidden');
    } else {
      this.notifDot.classList.add('hidden');
    }

    if (this.activeModal) {
      this.renderModalContent(this.activeModal);
    }
  }

  setContextBanner(html: string | null, bindFn?: (el: HTMLElement) => void): void {
    if (!html) {
      this.contextBanner.classList.add('hidden');
      this.contextBanner.innerHTML = '';
      return;
    }
    this.contextBanner.innerHTML = html;
    this.contextBanner.classList.remove('hidden');
    bindFn?.(this.contextBanner);
  }

  showBuildingInspector(building: PlacedBuilding | null, isHomeCity: boolean): void {
    if (!building) {
      this.inspectorEl.classList.add('hidden');
      this.inspectorEl.innerHTML = '';
      return;
    }
    const def = BUILDINGS[building.type];
    const now = Date.now();
    const underConst = building.buildCompleteAt > now;
    const remSec = underConst ? Math.ceil((building.buildCompleteAt - now) / 1000) : 0;
    const upgCost = getUpgradeCost(building.type, building.level);
    const canUpgrade = isHomeCity && !underConst && building.level < def.maxLevel;
    const readyAmt = Math.floor(building.storedProduction);

    this.inspectorEl.innerHTML = `
      <div class="insp-head">
        <div>
          <div class="insp-title">${def.name}</div>
          <span class="insp-badge">Level ${building.level}/${def.maxLevel}</span>
        </div>
        <button class="modal-close" id="insp-close" style="width:32px;height:32px;font-size:14px">✕</button>
      </div>
      <div class="insp-stats">
        <div>❤️ HP: ${Math.round(building.hp)}/${building.maxHp}</div>
        <div>📐 Size: ${def.footprint}×${def.footprint}</div>
        ${def.produces ? `<div>📦 Ready: +${readyAmt} ${def.produces.resource}</div>` : '<div>🛡️ Utility / Defense</div>'}
        <div>${underConst ? `🔨 Building (${remSec}s)` : '✅ Operational'}</div>
      </div>
      <div class="insp-actions">
        ${isHomeCity && def.produces && readyAmt >= 1 ? `<button class="btn-success" id="insp-collect">Collect +${readyAmt}</button>` : ''}
        ${canUpgrade ? `<button class="btn-primary" id="insp-upgrade">Upgrade (🪙${upgCost.coins} 🧱${upgCost.materials})</button>` : ''}
        ${isHomeCity && building.hp < building.maxHp ? `<button class="btn-secondary" id="insp-repair">Repair (🪙40)</button>` : ''}
        ${isHomeCity ? `<button class="btn-secondary" id="insp-rotate">Rotate</button>` : ''}
        ${isHomeCity && building.type !== 'city_hall' ? `<button class="btn-danger" id="insp-demolish">Demolish</button>` : ''}
      </div>
    `;
    this.inspectorEl.classList.remove('hidden');

    this.inspectorEl.querySelector('#insp-close')?.addEventListener('click', () => this.cb.onSelectBuilding(null));
    this.inspectorEl.querySelector('#insp-collect')?.addEventListener('click', async () => {
      const r = await this.backend.collectFromBuilding(building.uid);
      if (r.ok && r.data) {
        this.sound.playSfx('collect');
        this.toast(`Collected +${r.data.amount} ${r.data.resource}!`, 'success');
      }
    });
    this.inspectorEl.querySelector('#insp-upgrade')?.addEventListener('click', async () => {
      const r = await this.backend.upgradeBuilding(building.uid);
      if (r.ok) {
        this.sound.playSfx('upgrade');
        this.toast(`Upgrading ${def.name} to Level ${building.level}!`, 'success');
      } else {
        this.toast(r.error ?? 'Upgrade failed.', 'error');
      }
    });
    this.inspectorEl.querySelector('#insp-repair')?.addEventListener('click', async () => {
      const r = await this.backend.repairBuilding(building.uid);
      if (r.ok) {
        this.sound.playSfx('place');
        this.toast(`${def.name} repaired to 100%!`, 'success');
      } else {
        this.toast(r.error ?? 'Repair failed.', 'error');
      }
    });
    this.inspectorEl.querySelector('#insp-rotate')?.addEventListener('click', async () => {
      await this.backend.rotateBuilding(building.uid);
      this.sound.playSfx('click');
    });
    this.inspectorEl.querySelector('#insp-demolish')?.addEventListener('click', async () => {
      const r = await this.backend.demolishBuilding(building.uid);
      if (r.ok) {
        this.sound.playSfx('explode');
        this.cb.onSelectBuilding(null);
        this.toast(`Demolished ${def.name} (40% resources refunded).`, 'warn');
      }
    });
  }

  // --- Battle HUD ---
  setBattleModeVisible(active: boolean): void {
    this.battleHud.classList.toggle('hidden', !active);
    this.hudNav.classList.toggle('hidden', active);
    document.querySelector('.hud-top')?.classList.toggle('hidden', active);
    this.minimapTitle.textContent = active ? 'BATTLE RADAR' : 'CITY MAP';
    if (active) {
      this.closeModal();
      this.showBuildingInspector(null, false);
    }
  }

  updateBattleHud(snap: BattleSnapshot): void {
    const acc = this.backend.getActiveAccount();
    document.getElementById('battle-attacker-name')!.textContent = snap.attackerName;
    document.getElementById('battle-defender-name')!.textContent = snap.defenderName;

    const secs = Math.ceil(snap.timeRemainingSec);
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    document.getElementById('battle-timer')!.textContent = `${mm}:${ss}`;
    (document.getElementById('battle-progress-bar') as HTMLElement).style.width = `${snap.destructionPercent}%`;
    document.getElementById('battle-progress-text')!.textContent =
      `${snap.destructionPercent}% Destroyed • Active Troops: ${snap.soldiers.length} • Tap green border to deploy`;

    const cardsEl = document.getElementById('battle-troop-cards')!;
    cardsEl.innerHTML = (Object.keys(UNITS) as UnitTypeId[])
      .map((uId) => {
        const u = UNITS[uId];
        const count = acc.army[uId] || 0;
        const sel = snap.selectedUnit === uId ? 'selected' : '';
        return `<button class="troop-select-btn ${sel}" data-unit="${uId}">
          <span>${u.icon}</span>
          <span><strong>${u.name}</strong><br/><small>Ready: ${count}</small></span>
        </button>`;
      })
      .join('');

    cardsEl.querySelectorAll<HTMLButtonElement>('[data-unit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onSelectBattleUnit(btn.dataset.unit as UnitTypeId);
      });
    });
  }

  showBattleResultModal(result: BattleResultSummary): void {
    this.activeModal = 'battle_result';
    this.modalTitle.textContent = result.victory ? '🏆 VICTORY!' : '🛡️ BATTLE ENDED';
    this.modalBody.innerHTML = `
      <div class="panel-box" style="text-align:center">
        <div style="font-size:18px;font-weight:700;color:${result.victory ? '#86efac' : '#fca5a5'}">
          ${result.victory ? `You conquered ${result.defenderName}'s stronghold!` : `Raid against ${result.defenderName} ended.`}
        </div>
        <div class="stat-grid">
          <div class="stat-tile"><strong>${result.destructionPercent}%</strong><span>Destruction</span></div>
          <div class="stat-tile"><strong>${result.cityHallDestroyed ? 'YES' : 'NO'}</strong><span>City Hall Down</span></div>
          <div class="stat-tile"><strong>${result.durationElapsedSec}s</strong><span>Battle Time</span></div>
          <div class="stat-tile"><strong>${result.trophiesDelta >= 0 ? '+' : ''}${result.trophiesDelta}</strong><span>Trophies</span></div>
        </div>
        <div class="panel-box">
          <strong>Validated Battle Rewards</strong>
          <div class="cost-row" style="justify-content:center;font-size:16px">
            <span>🪙 +${result.rewardCoins} Coins</span>
            <span>🧱 +${result.rewardMaterials} Materials</span>
            <span>⭐ +${result.rewardXp} XP</span>
          </div>
        </div>
        <button class="btn-primary" id="btn-battle-done">Return to My City</button>
      </div>
    `;
    this.modalBackdrop.classList.remove('hidden');
    this.modalBody.querySelector('#btn-battle-done')?.addEventListener('click', () => {
      this.closeModal();
      this.cb.onReturnHome();
    });
  }

  // --- Modal Navigation ---
  openModal(name: string): void {
    this.activeModal = name;
    this.modalBackdrop.classList.remove('hidden');
    this.hudNav.querySelectorAll<HTMLButtonElement>('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === name);
    });
    this.renderModalContent(name);
  }

  closeModal(): void {
    this.activeModal = null;
    this.modalBackdrop.classList.add('hidden');
    this.hudNav.querySelectorAll<HTMLButtonElement>('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === 'city');
    });
  }

  private renderModalContent(name: string): void {
    switch (name) {
      case 'build':
        this.renderBuildModal();
        break;
      case 'army':
        this.renderArmyModal();
        break;
      case 'missions':
        this.renderMissionsModal();
        break;
      case 'shop':
        this.renderShopModal();
        break;
      case 'players':
        this.renderPlayersModal();
        break;
      case 'profile':
        this.renderProfileModal();
        break;
      case 'settings':
        this.renderSettingsModal();
        break;
      case 'notifications':
        this.renderNotificationsModal();
        break;
    }
  }

  private renderBuildModal(): void {
    this.modalTitle.textContent = '🏗️ City Construction & Expansion';
    const acc = this.backend.getActiveAccount();
    const tabs: Array<{ id: typeof this.buildCategory; label: string }> = [
      { id: 'all', label: 'All' },
      { id: 'residential', label: 'Residential' },
      { id: 'commercial', label: 'Commercial' },
      { id: 'industrial', label: 'Industrial' },
      { id: 'military', label: 'Military' },
      { id: 'defensive', label: 'Defensive' },
      { id: 'special', label: 'Special' },
      { id: 'land', label: 'Expand Land' },
    ];

    const tabHtml = `<div class="tab-row">${tabs
      .map((t) => `<button class="tab-btn ${this.buildCategory === t.id ? 'active' : ''}" data-bcat="${t.id}">${t.label}</button>`)
      .join('')}</div>`;

    let bodyHtml = '';
    if (this.buildCategory === 'land') {
      bodyHtml = `<div class="card-grid">${LAND_ZONES.map((z) => {
        const owned = acc.unlockedZones.includes(z.id);
        return `<div class="item-card">
          <div class="item-card-head"><span class="item-card-title">${z.name}</span><span>${owned ? '✅ Unlocked' : '🔒 Locked'}</span></div>
          <div class="item-card-sub">Expands your buildable 3D city grid with new districts.</div>
          <div class="cost-row">${owned ? 'Territory active' : `<span>🪙 ${z.costCoins}</span><span>🧱 ${z.costMaterials}</span>`}</div>
          ${owned ? '' : `<button class="btn-primary" data-unlock-zone="${z.id}">Unlock Land</button>`}
        </div>`;
      }).join('')}</div>`;
    } else {
      const items = Object.values(BUILDINGS).filter(
        (b) => b.id !== 'city_hall' && (this.buildCategory === 'all' || b.category === this.buildCategory)
      );
      bodyHtml = `<div class="card-grid">${items
        .map((b) => {
          const locked = acc.level < b.unlockLevel;
          return `<div class="item-card">
            <div>
              <div class="item-card-head">
                <span class="item-card-title">${b.name}</span>
                <span class="insp-badge">${b.category}</span>
              </div>
              <p class="item-card-sub">${b.description}</p>
            </div>
            <div>
              <div class="cost-row">
                <span>🪙 ${b.cost.coins}</span>
                <span>🧱 ${b.cost.materials}</span>
                <span>⏱️ ${b.buildTimeSec}s</span>
              </div>
              <button class="btn-primary" style="width:100%;margin-top:8px" data-place-type="${b.id}" ${locked ? 'disabled' : ''}>
                ${locked ? `Requires LV ${b.unlockLevel}` : 'Place in 3D City'}
              </button>
            </div>
          </div>`;
        })
        .join('')}</div>`;
    }

    this.modalBody.innerHTML = tabHtml + bodyHtml;
    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-bcat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.buildCategory = btn.dataset.bcat as typeof this.buildCategory;
        this.renderBuildModal();
      });
    });
    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-place-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.placeType as BuildingTypeId;
        this.sound.playSfx('click');
        this.closeModal();
        this.cb.onBeginPlacement(type);
      });
    });
    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-unlock-zone]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await this.backend.unlockZone(btn.dataset.unlockZone!);
        if (res.ok) {
          this.sound.playSfx('upgrade');
          this.toast(`Unlocked ${res.data}!`, 'success');
        } else {
          this.toast(res.error ?? 'Cannot unlock land.', 'error');
        }
      });
    });
  }

  private renderArmyModal(): void {
    this.modalTitle.textContent = '⚔️ Army & Battle Command';
    const acc = this.backend.getActiveAccount();
    const rivals = this.backend.getDirectoryPlayers();
    const now = Date.now();

    const queueHtml =
      acc.trainingQueue.length === 0
        ? '<span class="item-card-sub">No soldiers currently training.</span>'
        : acc.trainingQueue
            .map((q) => {
              const rem = Math.max(1, Math.ceil((q.completeAt - now) / 1000));
              return `<span class="insp-badge">${UNITS[q.unitType].icon} ${UNITS[q.unitType].name} (${rem}s)</span>`;
            })
            .join(' ');

    this.modalBody.innerHTML = `
      <div class="panel-box">
        <div class="item-card-head">
          <strong>Standing Army Ready for Deployment</strong>
          <button class="btn-danger" id="btn-quick-raid">Launch 3D Raid ⚔️</button>
        </div>
        <div class="stat-grid">
          <div class="stat-tile"><strong>${acc.army.infantry}</strong><span>🪖 Rifle Troopers</span></div>
          <div class="stat-tile"><strong>${acc.army.tank}</strong><span>🚜 Armored Tanks</span></div>
          <div class="stat-tile"><strong>${acc.army.drone}</strong><span>🛸 Strike Drones</span></div>
        </div>
        <div><strong>Training Queue:</strong> ${queueHtml}</div>
      </div>
      <div class="card-grid">
        ${Object.values(UNITS)
          .map(
            (u) => `<div class="item-card">
          <div>
            <div class="item-card-head"><span class="item-card-title">${u.icon} ${u.name}</span><span class="insp-badge">HP ${u.hp}</span></div>
            <p class="item-card-sub">${u.description}</p>
          </div>
          <div>
            <div class="cost-row">
              <span>🪙 ${u.cost.coins}</span>
              ${u.cost.materials ? `<span>🧱 ${u.cost.materials}</span>` : ''}
              ${u.cost.food ? `<span>🌾 ${u.cost.food}</span>` : ''}
              ${u.cost.energy ? `<span>⚡ ${u.cost.energy}</span>` : ''}
              <span>⏱️ ${u.trainTimeSec}s</span>
            </div>
            <button class="btn-success" style="width:100%;margin-top:8px" data-train-unit="${u.id}">Train ${u.name}</button>
          </div>
        </div>`
          )
          .join('')}
      </div>
    `;

    this.modalBody.querySelector('#btn-quick-raid')?.addEventListener('click', () => {
      const total = acc.army.infantry + acc.army.tank + acc.army.drone;
      if (total <= 0) {
        this.toast('Train at least 1 soldier before launching a raid!', 'warn');
        return;
      }
      if (rivals.length > 0) {
        this.closeModal();
        this.cb.onStartBattle(rivals[0].playerId);
      }
    });

    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-train-unit]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await this.backend.trainUnit(btn.dataset.trainUnit as UnitTypeId);
        if (res.ok) {
          this.sound.playSfx('train');
          this.toast('Unit queued in Barracks!', 'success');
        } else {
          this.toast(res.error ?? 'Training failed.', 'error');
        }
      });
    });
  }

  private renderMissionsModal(): void {
    this.modalTitle.textContent = '🎯 Missions & Achievements';
    const acc = this.backend.getActiveAccount();
    this.modalBody.innerHTML = `<div class="card-grid">${acc.missions
      .map((m) => {
        const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
        const ready = m.progress >= m.target && !m.claimed;
        return `<div class="item-card">
          <div>
            <div class="item-card-head">
              <span class="item-card-title">${m.title}</span>
              <span class="insp-badge">${m.type}</span>
            </div>
            <p class="item-card-sub">${m.description}</p>
            <div class="battle-progress-wrap"><div class="battle-progress-bar" style="width:${pct}%;background:#38bdf8"></div></div>
            <div class="item-card-sub">Progress: ${m.progress}/${m.target}</div>
          </div>
          <div>
            <div class="cost-row"><span>🪙 +${m.rewardCoins}</span><span>🧱 +${m.rewardMaterials}</span><span>⭐ +${m.rewardXp} XP</span></div>
            <button class="${ready ? 'btn-success' : 'btn-secondary'}" style="width:100%;margin-top:8px" data-claim-mission="${m.id}" ${ready ? '' : 'disabled'}>
              ${m.claimed ? 'Claimed ✓' : ready ? 'Claim Reward' : 'In Progress'}
            </button>
          </div>
        </div>`;
      })
      .join('')}</div>`;

    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-claim-mission]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await this.backend.claimMission(btn.dataset.claimMission!);
        if (res.ok && res.data) {
          this.sound.playSfx('upgrade');
          this.toast(`Reward claimed: +${res.data.coins} Coins, +${res.data.materials} Materials!`, 'success');
        }
      });
    });
  }

  private renderShopModal(): void {
    this.modalTitle.textContent = '🛒 Municipal Shop';
    const acc = this.backend.getActiveAccount();
    this.modalBody.innerHTML = `<div class="card-grid">${SHOP_ITEMS.map((item) => {
      const owned = Boolean(item.grantUnlock && acc.purchasedShopIds.includes(item.grantUnlock));
      return `<div class="item-card">
        <div>
          <div class="item-card-head">
            <span class="item-card-title">${item.name}</span>
            <span class="insp-badge">${item.category}</span>
          </div>
          <p class="item-card-sub">${item.description}</p>
        </div>
        <div>
          <div class="cost-row">
            <span>🪙 ${item.costCoins}</span>
            ${item.costMaterials ? `<span>🧱 ${item.costMaterials}</span>` : ''}
          </div>
          <button class="btn-primary" style="width:100%;margin-top:8px" data-buy-item="${item.id}" ${owned ? 'disabled' : ''}>
            ${owned ? 'Owned ✓' : 'Purchase'}
          </button>
        </div>
      </div>`;
    }).join('')}</div>`;

    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-buy-item]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await this.backend.buyShopItem(btn.dataset.buyItem!);
        if (res.ok) {
          this.sound.playSfx('collect');
          this.toast(`Purchased ${res.data}!`, 'success');
        } else {
          this.toast(res.error ?? 'Purchase failed.', 'error');
        }
      });
    });
  }

  private renderPlayersModal(): void {
    this.modalTitle.textContent = '🌍 Online Players, Raids & Coin Transfer';
    const acc = this.backend.getActiveAccount();
    const players = this.backend.getDirectoryPlayers();

    const tabsHtml = `
      <div class="tab-row">
        <button class="tab-btn ${this.playersTab === 'directory' ? 'active' : ''}" data-ptab="directory">Player Directory &amp; Search</button>
        <button class="tab-btn ${this.playersTab === 'transfer' ? 'active' : ''}" data-ptab="transfer">🪙 Transfer Coins</button>
        <button class="tab-btn ${this.playersTab === 'history' ? 'active' : ''}" data-ptab="history">📜 Transaction History (${acc.transactions.length})</button>
      </div>
    `;

    let contentHtml = '';
    if (this.playersTab === 'directory') {
      contentHtml = `
        <div class="panel-box">
          <strong>Search Player by Unique Player ID</strong>
          <div class="form-row">
            <input id="input-player-search" class="text-input" placeholder="e.g. MC-100204" value="${this.searchResult?.playerId ?? ''}" />
            <button id="btn-player-search" class="btn-primary">Search ID</button>
          </div>
          ${this.searchError ? `<div style="color:#fca5a5;font-size:13px">${this.searchError}</div>` : ''}
          ${
            this.searchResult
              ? `<div class="item-card" style="border-color:var(--accent-gold)">
                  <div class="item-card-head">
                    <span class="item-card-title">${this.searchResult.username} (${this.searchResult.playerId})</span>
                    <span class="insp-badge">LV ${this.searchResult.level} • 🏆 ${this.searchResult.trophies}</span>
                  </div>
                  <div class="form-row">
                    <button class="btn-secondary" data-visit-id="${this.searchResult.playerId}">Visit 3D City</button>
                    <button class="btn-danger" data-attack-id="${this.searchResult.playerId}">Attack City ⚔️</button>
                    <button class="btn-success" data-send-to="${this.searchResult.playerId}">Send Coins 🪙</button>
                  </div>
                </div>`
              : ''
          }
        </div>
        <div class="card-grid">
          ${players
            .map(
              (p) => `<div class="item-card">
            <div>
              <div class="item-card-head">
                <span class="item-card-title">${p.username}</span>
                <span class="insp-badge">🟢 LV ${p.level}</span>
              </div>
              <div class="item-card-sub">ID: <strong>${p.playerId}</strong> &bull; 🏆 ${p.trophies} &bull; 🏛️ ${p.buildingCount} Buildings</div>
            </div>
            <div class="form-row">
              <button class="btn-secondary" style="flex:1" data-visit-id="${p.playerId}">Visit</button>
              <button class="btn-danger" style="flex:1" data-attack-id="${p.playerId}">Attack</button>
              <button class="btn-success" style="flex:1" data-send-to="${p.playerId}">Send 🪙</button>
            </div>
          </div>`
            )
            .join('')}
        </div>
      `;
    } else if (this.playersTab === 'transfer') {
      contentHtml = `
        <div class="panel-box">
          <strong>Player-to-Player Coin Transfer</strong>
          <div class="item-card-sub">Your Balance: <strong style="color:#fde047">🪙 ${Math.floor(acc.resources.coins)} Coins</strong> &bull; Your ID: <strong>${acc.playerId}</strong></div>
          <div class="form-row">
            <input id="tx-recipient-id" class="text-input" placeholder="Enter Recipient Player ID (e.g. MC-100204)" value="${this.transferTarget?.playerId ?? ''}" />
            <button id="tx-lookup-btn" class="btn-secondary">Verify Recipient</button>
          </div>
          ${
            this.transferTarget
              ? `<div class="item-card" style="border-color:var(--accent-green)">
                  <div class="item-card-head">
                    <span class="item-card-title">Verified Recipient: ${this.transferTarget.username}</span>
                    <span class="insp-badge">${this.transferTarget.playerId} • LV ${this.transferTarget.level}</span>
                  </div>
                  <div class="form-row">
                    <input id="tx-amount" class="text-input" type="number" min="1" step="1" placeholder="Enter Coins to send" value="100" />
                    <button id="tx-confirm-btn" class="btn-success">Confirm Transfer</button>
                  </div>
                </div>`
              : '<div class="item-card-sub">Step 1: Enter a valid Player ID and click Verify Recipient to confirm their profile.</div>'
          }
        </div>
      `;
    } else {
      contentHtml =
        acc.transactions.length === 0
          ? '<div class="panel-box">No coin transfers recorded yet.</div>'
          : `<div class="panel-box">${acc.transactions
              .map(
                (t) => `<div class="item-card">
                <div class="item-card-head">
                  <strong>${t.id}</strong>
                  <span style="color:#fde047">🪙 ${t.amount} Coins</span>
                </div>
                <div class="item-card-sub">From <strong>${t.fromName} (${t.fromId})</strong> → To <strong>${t.toName} (${t.toId})</strong></div>
                <div class="item-card-sub">${new Date(t.timestamp).toLocaleString()}</div>
              </div>`
              )
              .join('')}</div>`;
    }

    this.modalBody.innerHTML = tabsHtml + contentHtml;

    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-ptab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.playersTab = btn.dataset.ptab as typeof this.playersTab;
        this.renderPlayersModal();
      });
    });

    this.modalBody.querySelector('#btn-player-search')?.addEventListener('click', () => {
      const val = (this.modalBody.querySelector('#input-player-search') as HTMLInputElement).value;
      const res = this.backend.searchPlayerById(val);
      if (res.ok && res.data) {
        this.searchResult = res.data;
        this.searchError = '';
      } else {
        this.searchResult = null;
        this.searchError = res.error ?? 'Player not found.';
      }
      this.renderPlayersModal();
    });

    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-visit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.closeModal();
        this.cb.onVisitCity(btn.dataset.visitId!);
      });
    });

    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-attack-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const total = acc.army.infantry + acc.army.tank + acc.army.drone;
        if (total <= 0) {
          this.toast('Train troops in Army before attacking!', 'warn');
          return;
        }
        this.closeModal();
        this.cb.onStartBattle(btn.dataset.attackId!);
      });
    });

    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-send-to]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = this.backend.searchPlayerById(btn.dataset.sendTo!);
        if (res.ok && res.data) {
          this.transferTarget = res.data;
          this.playersTab = 'transfer';
          this.renderPlayersModal();
        }
      });
    });

    this.modalBody.querySelector('#tx-lookup-btn')?.addEventListener('click', () => {
      const id = (this.modalBody.querySelector('#tx-recipient-id') as HTMLInputElement).value;
      const res = this.backend.searchPlayerById(id);
      if (res.ok && res.data) {
        this.transferTarget = res.data;
        this.toast(`Verified recipient: ${res.data.username}`, 'success');
      } else {
        this.transferTarget = null;
        this.toast(res.error ?? 'Recipient not found.', 'error');
      }
      this.renderPlayersModal();
    });

    this.modalBody.querySelector('#tx-confirm-btn')?.addEventListener('click', async () => {
      if (!this.transferTarget) return;
      const amt = Number((this.modalBody.querySelector('#tx-amount') as HTMLInputElement).value);
      const txKey = `${acc.playerId}_${this.transferTarget.playerId}_${amt}_${Date.now()}`;
      const res = await this.backend.transferCoins(this.transferTarget.playerId, amt, txKey);
      if (res.ok && res.data) {
        this.sound.playSfx('coin_transfer');
        this.toast(`Sent 🪙${res.data.amount} to ${res.data.toName}!`, 'success');
        this.playersTab = 'history';
        this.renderPlayersModal();
      } else {
        this.toast(res.error ?? 'Transfer failed.', 'error');
      }
    });
  }

  private renderProfileModal(): void {
    this.modalTitle.textContent = '👤 Mayor Profile & Accounts';
    const acc = this.backend.getActiveAccount();
    const localAccs = this.backend.getAllLocalAccounts();
    const xpNeed = getXpForNextLevel(acc.level);

    this.modalBody.innerHTML = `
      <div class="panel-box">
        <div class="item-card-head">
          <div>
            <div class="item-card-title">${acc.username}</div>
            <div class="item-card-sub">Unique Player ID: <strong style="color:#7dd3fc">${acc.playerId}</strong></div>
          </div>
          <span class="lvl-badge">Level ${acc.level} (${acc.xp}/${xpNeed} XP)</span>
        </div>
        <div class="stat-grid">
          <div class="stat-tile"><strong>${acc.buildings.filter((b) => b.type !== 'road').length}</strong><span>Buildings</span></div>
          <div class="stat-tile"><strong>${acc.trophies}</strong><span>Trophies</span></div>
          <div class="stat-tile"><strong>${acc.battlesWon}</strong><span>Battles Won</span></div>
          <div class="stat-tile"><strong>${acc.battlesLost}</strong><span>Battles Lost</span></div>
        </div>
        <div class="form-row">
          <input id="prof-rename-input" class="text-input" value="${acc.username}" maxlength="18" placeholder="Mayor Username" />
          <button id="prof-rename-btn" class="btn-secondary">Update Name</button>
        </div>
      </div>

      <div class="panel-box">
        <strong>Sign Up New City Account</strong>
        <div class="form-row">
          <input id="signup-name-input" class="text-input" placeholder="New Mayor Username" maxlength="18" />
          <button id="btn-signup" class="btn-success">Sign Up</button>
        </div>
      </div>

      <div class="panel-box">
        <strong>Login / Switch Saved Account (${localAccs.length})</strong>
        <div class="form-row">
          <input id="login-id-input" class="text-input" placeholder="Enter Player ID (e.g. ${acc.playerId})" />
          <button id="btn-login" class="btn-primary">Login</button>
          <button id="btn-logout" class="btn-secondary">Logout to Title</button>
        </div>
        <div class="tab-row">
          ${localAccs
            .map(
              (a) => `<button class="tab-btn ${a.playerId === acc.playerId ? 'active' : ''}" data-switch-id="${a.playerId}">
              ${a.username} (${a.playerId})
            </button>`
            )
            .join('')}
        </div>
      </div>
    `;

    this.modalBody.querySelector('#prof-rename-btn')?.addEventListener('click', async () => {
      const val = (this.modalBody.querySelector('#prof-rename-input') as HTMLInputElement).value;
      const r = await this.backend.updateUsername(val);
      this.toast(r.ok ? 'Username updated!' : r.error ?? 'Error', r.ok ? 'success' : 'error');
    });

    this.modalBody.querySelector('#btn-signup')?.addEventListener('click', async () => {
      const val = (this.modalBody.querySelector('#signup-name-input') as HTMLInputElement).value;
      const r = await this.backend.signUp(val);
      if (r.ok && r.data) {
        this.sound.playSfx('upgrade');
        this.toast(`Created account ${r.data.username} (${r.data.playerId})!`, 'success');
        this.cb.onReturnHome();
      } else {
        this.toast(r.error ?? 'Sign Up failed.', 'error');
      }
    });

    this.modalBody.querySelector('#btn-login')?.addEventListener('click', async () => {
      const id = (this.modalBody.querySelector('#login-id-input') as HTMLInputElement).value;
      const r = await this.backend.loginByPlayerId(id);
      if (r.ok && r.data) {
        this.toast(`Logged in as ${r.data.username}!`, 'success');
        this.cb.onReturnHome();
      } else {
        this.toast(r.error ?? 'Login failed.', 'error');
      }
    });

    this.modalBody.querySelector('#btn-logout')?.addEventListener('click', () => {
      this.showTitle(this.backend.getActiveAccount());
    });

    this.modalBody.querySelectorAll<HTMLButtonElement>('[data-switch-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const r = await this.backend.loginByPlayerId(btn.dataset.switchId!);
        if (r.ok && r.data) {
          this.toast(`Switched to ${r.data.username}`, 'success');
          this.cb.onReturnHome();
        }
      });
    });
  }

  private renderSettingsModal(): void {
    this.modalTitle.textContent = '⚙️ Settings';
    const s = this.backend.getActiveAccount().settings;

    this.modalBody.innerHTML = `
      <div class="panel-box">
        <label class="form-row">
          <span style="min-width:150px">Graphics Quality</span>
          <select id="set-gfx" class="select-input">
            <option value="low" ${s.graphicsQuality === 'low' ? 'selected' : ''}>Low (Battery Saver)</option>
            <option value="medium" ${s.graphicsQuality === 'medium' ? 'selected' : ''}>Medium (Balanced)</option>
            <option value="high" ${s.graphicsQuality === 'high' ? 'selected' : ''}>High (Shadows + Crisp)</option>
          </select>
        </label>
        <label class="form-row">
          <span style="min-width:150px">Music Volume (${Math.round(s.musicVolume * 100)}%)</span>
          <input id="set-bgm" type="range" min="0" max="1" step="0.05" value="${s.musicVolume}" style="flex:1" />
        </label>
        <label class="form-row">
          <span style="min-width:150px">SFX Volume (${Math.round(s.sfxVolume * 100)}%)</span>
          <input id="set-sfx" type="range" min="0" max="1" step="0.05" value="${s.sfxVolume}" style="flex:1" />
        </label>
        <label class="form-row">
          <span style="min-width:150px">Camera Sensitivity (${s.cameraSensitivity.toFixed(1)}×)</span>
          <input id="set-cam" type="range" min="0.5" max="2.0" step="0.1" value="${s.cameraSensitivity}" style="flex:1" />
        </label>
        <label class="form-row">
          <span style="min-width:150px">Language</span>
          <select id="set-lang" class="select-input">
            <option value="en" selected>English (EN)</option>
          </select>
        </label>
      </div>
      <div class="panel-box">
        <strong>Backend &amp; Auto-Save Status</strong>
        <div class="item-card-sub">${this.backend.backendMode}. All city buildings, resources, accounts, missions, and transactions auto-save persistently.</div>
      </div>
    `;

    this.modalBody.querySelector('#set-gfx')?.addEventListener('change', async (e) => {
      await this.backend.updateSettings({ graphicsQuality: (e.target as HTMLSelectElement).value as 'low' | 'medium' | 'high' });
      this.cb.onSettingsChanged();
    });
    this.modalBody.querySelector('#set-bgm')?.addEventListener('input', async (e) => {
      await this.backend.updateSettings({ musicVolume: Number((e.target as HTMLInputElement).value) });
      this.cb.onSettingsChanged();
    });
    this.modalBody.querySelector('#set-sfx')?.addEventListener('input', async (e) => {
      await this.backend.updateSettings({ sfxVolume: Number((e.target as HTMLInputElement).value) });
      this.cb.onSettingsChanged();
    });
    this.modalBody.querySelector('#set-cam')?.addEventListener('input', async (e) => {
      await this.backend.updateSettings({ cameraSensitivity: Number((e.target as HTMLInputElement).value) });
      this.cb.onSettingsChanged();
    });
  }

  private renderNotificationsModal(): void {
    this.modalTitle.textContent = '🔔 City Notifications';
    const acc = this.backend.getActiveAccount();
    this.modalBody.innerHTML =
      acc.notifications.length === 0
        ? '<div class="panel-box">No notifications yet.</div>'
        : `<div class="panel-box">${acc.notifications
            .map(
              (n) => `<div class="item-card">
            <div>${n.text}</div>
            <div class="item-card-sub">${new Date(n.timestamp).toLocaleTimeString()}</div>
          </div>`
            )
            .join('')}</div>`;
  }
}
