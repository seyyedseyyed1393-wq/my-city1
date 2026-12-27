import * as THREE from 'three';
import { GameBackend } from './api/GameBackend';
import { SoundEngine } from './audio/SoundEngine';
import { BattleSystem } from './battle/BattleSystem';
import { BUILDINGS } from './data/catalog';
import type { BuildingTypeId, PlayerAccount, UnitTypeId } from './types';
import { GameUI } from './ui/GameUI';
import { Minimap } from './ui/Minimap';
import { CityScene } from './world/CityScene';

class MyCityGame {
  private backend = new GameBackend();
  private sound = new SoundEngine();
  private cityScene: CityScene;
  private battle: BattleSystem;
  private minimap: Minimap;
  private ui: GameUI;

  private timer = new THREE.Timer();
  private rafId = 0;
  private paused = false;
  private screen: 'title' | 'playing' | 'gameover' = 'title';
  private mode: 'home' | 'visiting' | 'battle' = 'home';
  private visitingCity: PlayerAccount | null = null;
  private selectedBuildingUid: string | null = null;
  private placingType: BuildingTypeId | null = null;
  private placingRotation = 0;
  private simTickAccum = 0;

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const overlay = document.getElementById('world-overlay') as HTMLElement;
    const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;

    this.cityScene = new CityScene(canvas, overlay);
    this.battle = new BattleSystem(this.backend, this.cityScene, this.sound);
    this.minimap = new Minimap(minimapCanvas, (gx, gz) => {
      this.cityScene.panCameraToGrid(gx, gz);
    });

    this.ui = new GameUI(this.backend, this.sound, {
      onStartGame: () => this.enterGameplay(),
      onBeginPlacement: (type) => this.beginPlacement(type),
      onCancelPlacement: () => this.cancelPlacement(),
      onRotatePlacement: () => this.rotatePlacement(),
      onVisitCity: (playerId) => this.visitCity(playerId),
      onReturnHome: () => this.returnHome(),
      onStartBattle: (playerId) => this.startBattle(playerId),
      onSelectBattleUnit: (u) => this.battle.setSelectedUnit(u),
      onDeployWave: () => {
        void this.battle.deploySquadWave().then((count) => {
          if (count === 0) this.ui.toast('No remaining troops to deploy!', 'warn');
        });
      },
      onRetreatBattle: () => {
        void this.battle.retreat();
      },
      onSelectBuilding: (uid) => this.selectBuilding(uid),
      onSettingsChanged: () => this.applyAllSettings(),
    });

    this.bindCallbacks();
    this.registerWindowHandle();
  }

  private bindCallbacks(): void {
    this.backend.subscribe(() => {
      this.ui.refreshHud();
      if (this.mode === 'home') {
        const acc = this.backend.getActiveAccount();
        this.cityScene.syncUnlockedZones(acc.unlockedZones);
        this.cityScene.syncBuildings(acc.buildings, this.selectedBuildingUid);
        if (this.selectedBuildingUid) {
          const b = acc.buildings.find((x) => x.uid === this.selectedBuildingUid) ?? null;
          this.ui.showBuildingInspector(b, true);
        }
      }
      this.updateHandleState();
    });

    this.cityScene.onBuildingClick = (uid) => {
      if (this.screen !== 'playing' || this.mode === 'battle') return;
      this.sound.playSfx('click');
      this.selectBuilding(uid);
    };

    this.cityScene.onCollectBadgeClick = async (uid) => {
      if (this.mode !== 'home') return;
      const res = await this.backend.collectFromBuilding(uid);
      if (res.ok && res.data) {
        this.sound.playSfx('collect');
        this.ui.toast(`Collected +${res.data.amount} ${res.data.resource}!`, 'success');
      }
    };

    this.cityScene.onTileClick = async (gx, gz, wx, wz) => {
      if (this.screen !== 'playing') return;

      if (this.mode === 'battle') {
        const deployed = await this.battle.deployUnitAt(wx, wz);
        if (!deployed) {
          this.ui.toast('No units of that type left! Select another troop.', 'warn');
        }
        return;
      }

      if (this.mode === 'home' && this.placingType) {
        const res = await this.backend.placeBuilding(this.placingType, gx, gz, this.placingRotation);
        if (res.ok && res.data) {
          this.sound.playSfx('place');
          const pos = this.cityScene.gridToWorld(gx, gz, BUILDINGS[this.placingType].footprint);
          this.cityScene.spawnBurst(pos.x, 0.8, pos.z, 0xfbbf24, 14);
          this.ui.toast(`Constructing ${BUILDINGS[this.placingType].name}!`, 'success');
          if (this.placingType !== 'road' && this.placingType !== 'wall') {
            this.cancelPlacement();
          }
        } else {
          this.ui.toast(res.error ?? 'Cannot build here.', 'error');
        }
        return;
      }

      // Clicking empty ground deselects current building
      this.selectBuilding(null);
    };

    this.battle.onHudUpdate = (snap) => {
      this.ui.updateBattleHud(snap);
      this.updateHandleState();
    };

    this.battle.onBattleEnd = (result) => {
      this.ui.setBattleModeVisible(false);
      this.mode = 'home';
      this.ui.showBattleResultModal(result);
      this.renderHomeCity();
      this.updateHandleState();
    };

    window.addEventListener('keydown', (e) => {
      if (this.screen !== 'playing') return;
      if (e.key === 'r' || e.key === 'R') {
        if (this.placingType) this.rotatePlacement();
      } else if (e.key === 'Escape') {
        this.cancelPlacement();
        this.selectBuilding(null);
        this.ui.closeModal();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.paused = true;
      } else {
        this.paused = false;
        this.timer.reset();
      }
    });
  }

  async boot(): Promise<void> {
    const acc = await this.backend.init();
    await Promise.all([this.cityScene.loadAssets(), this.sound.preload()]);
    this.applyAllSettings();
    this.renderHomeCity();
    this.ui.setReadyToStart(acc);
    this.updateHandleState();
    this.startLoop();
  }

  private applyAllSettings(): void {
    const s = this.backend.getActiveAccount().settings;
    this.cityScene.applySettings(s);
    this.sound.applySettings(s);
  }

  private enterGameplay(): void {
    this.screen = 'playing';
    this.cityScene.setTitleAutoOrbit(false);
    this.sound.unlockAndStart('city');
    this.ui.showGameplay();
    this.renderHomeCity();
    this.updateHandleState();
  }

  private renderHomeCity(): void {
    this.mode = 'home';
    this.visitingCity = null;
    const acc = this.backend.getActiveAccount();
    this.cityScene.setBattleDeployRingVisible(false);
    this.cityScene.clearAllSoldiers();
    this.cityScene.syncUnlockedZones(acc.unlockedZones);
    this.cityScene.syncBuildings(acc.buildings, this.selectedBuildingUid);
    this.ui.setContextBanner(null);
    this.applyAllSettings();
  }

  private selectBuilding(uid: string | null): void {
    this.selectedBuildingUid = uid;
    const source = this.mode === 'visiting' && this.visitingCity ? this.visitingCity : this.backend.getActiveAccount();
    this.cityScene.syncBuildings(source.buildings, this.selectedBuildingUid);
    const b = uid ? source.buildings.find((x) => x.uid === uid) ?? null : null;
    this.ui.showBuildingInspector(b, this.mode === 'home');
  }

  private beginPlacement(type: BuildingTypeId): void {
    if (this.mode !== 'home') this.returnHome();
    this.selectBuilding(null);
    this.placingType = type;
    this.placingRotation = 0;
    this.cityScene.setPlacementGhost(type, this.placingRotation);
    const def = BUILDINGS[type];
    this.ui.setContextBanner(
      `<span>Placing <strong>${def.name}</strong> — Tap/Click a green tile</span>
       <button class="btn-secondary" id="ctx-rotate">Rotate (R)</button>
       <button class="btn-danger" id="ctx-cancel">Cancel</button>`,
      (el) => {
        el.querySelector('#ctx-rotate')?.addEventListener('click', () => this.rotatePlacement());
        el.querySelector('#ctx-cancel')?.addEventListener('click', () => this.cancelPlacement());
      }
    );
  }

  private rotatePlacement(): void {
    if (!this.placingType) return;
    this.placingRotation = (this.placingRotation + 1) % 4;
    this.cityScene.setPlacementGhost(this.placingType, this.placingRotation);
    this.sound.playSfx('click');
  }

  private cancelPlacement(): void {
    this.placingType = null;
    this.cityScene.setPlacementGhost(null, 0);
    if (this.mode === 'home') this.ui.setContextBanner(null);
  }

  private visitCity(playerId: string): void {
    const res = this.backend.getPlayerCitySnapshot(playerId);
    if (!res.ok || !res.data) {
      this.ui.toast(res.error ?? 'Could not visit city.', 'error');
      return;
    }
    this.cancelPlacement();
    this.selectBuilding(null);
    this.mode = 'visiting';
    this.visitingCity = res.data;
    this.cityScene.syncUnlockedZones(res.data.unlockedZones);
    this.cityScene.syncBuildings(res.data.buildings, null);
    this.ui.setContextBanner(
      `<span>Visiting <strong>${res.data.username}</strong> (${res.data.playerId}) — LV ${res.data.level}</span>
       <button class="btn-danger" id="ctx-attack">Attack City ⚔️</button>
       <button class="btn-primary" id="ctx-home">Return Home</button>`,
      (el) => {
        el.querySelector('#ctx-attack')?.addEventListener('click', () => this.startBattle(res.data!.playerId));
        el.querySelector('#ctx-home')?.addEventListener('click', () => this.returnHome());
      }
    );
    this.updateHandleState();
  }

  private returnHome(): void {
    if (this.battle.isActive()) return;
    this.cancelPlacement();
    this.selectBuilding(null);
    this.renderHomeCity();
    this.updateHandleState();
  }

  private startBattle(playerId: string): void {
    const res = this.backend.getPlayerCitySnapshot(playerId);
    if (!res.ok || !res.data) {
      this.ui.toast('Target city unavailable.', 'error');
      return;
    }
    this.cancelPlacement();
    this.selectBuilding(null);
    this.mode = 'battle';
    this.ui.setContextBanner(null);
    this.ui.setBattleModeVisible(true);
    this.battle.startBattle(res.data);
    this.ui.toast(`Battle started vs ${res.data.username}! Tap the green perimeter or click Deploy Squad.`, 'info');
    this.updateHandleState();
  }

  private stepSimulation(dt: number): void {
    // Periodic economy & training queue tick
    this.simTickAccum += dt;
    if (this.simTickAccum >= 0.5) {
      this.simTickAccum = 0;
      const changed = this.backend.tickSimulation(Date.now());
      if (changed && this.mode === 'home') {
        const acc = this.backend.getActiveAccount();
        this.cityScene.syncBuildings(acc.buildings, this.selectedBuildingUid);
        this.ui.refreshHud();
      }
    }

    // Update ghost placement validity
    if (this.mode === 'home' && this.placingType) {
      const { gx, gz } = this.cityScene.getGhostGridCoords();
      const check = this.backend.canPlaceBuilding(this.backend.getActiveAccount(), this.placingType, gx, gz);
      this.cityScene.updateGhostPosition(gx, gz, check.ok);
    }

    // Update real-time battle
    if (this.mode === 'battle' && this.battle.isActive()) {
      this.battle.update(dt);
    }

    const soldiers = this.battle.getActiveSoldiersVisuals();
    this.cityScene.update(dt, this.mode === 'battle', this.mode === 'home', soldiers);

    // Update live minimap
    const activeBuildings =
      this.mode === 'battle'
        ? this.battle.getBattleBuildings()
        : this.mode === 'visiting' && this.visitingCity
        ? this.visitingCity.buildings
        : this.backend.getActiveAccount().buildings;

    this.minimap.render(
      activeBuildings,
      soldiers.map((s) => ({ x: s.x, z: s.z, unitType: s.unitType })),
      this.mode === 'battle',
      { x: this.cityScene.controls.target.x, z: this.cityScene.controls.target.z }
    );

    this.updateHandleState();
  }

  private startLoop(): void {
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      this.timer.update(now);
      const dt = Math.min(0.05, this.timer.getDelta());
      if (!this.paused) {
        this.stepSimulation(dt);
      }
      this.cityScene.render();
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private updateHandleState(): void {
    if (!window.game) return;
    const acc = this.backend.getActiveAccount();
    const bSnap = this.battle.getSnapshot();
    window.game.state.screen = this.screen;
    window.game.state.mode = this.mode;
    window.game.state.score = acc.trophies;
    window.game.state.coins = Math.floor(acc.resources.coins);
    window.game.state.materials = Math.floor(acc.resources.materials);
    window.game.state.level = acc.level;
    window.game.state.buildingCount = acc.buildings.filter((b) => b.type !== 'road').length;
    window.game.state.battleActive = bSnap.active;
    window.game.state.battleTimeRemaining = Math.round(bSnap.timeRemainingSec);
    window.game.state.battleDestruction = bSnap.destructionPercent;
    window.game.state.activeSoldiers = bSnap.soldiers.length;
    window.game.state.playerId = acc.playerId;
    window.game.state.username = acc.username;
  }

  private registerWindowHandle(): void {
    window.game = {
      state: {
        screen: 'title',
        mode: 'home',
        score: 0,
        coins: 0,
        materials: 0,
        level: 1,
        buildingCount: 0,
        battleActive: false,
        battleTimeRemaining: 0,
        battleDestruction: 0,
        activeSoldiers: 0,
        playerId: '',
        username: '',
      },
      sim: (seconds: number) => {
        const steps = Math.max(1, Math.round(seconds * 60));
        const dt = seconds / steps;
        for (let i = 0; i < steps; i++) {
          this.stepSimulation(dt);
        }
      },
      pause: () => {
        this.paused = true;
      },
      resume: () => {
        this.paused = false;
      },
      startBattleWithFirstRival: () => {
        if (this.screen === 'title') this.enterGameplay();
        const rivals = this.backend.getDirectoryPlayers();
        if (rivals.length > 0) {
          this.startBattle(rivals[0].playerId);
          void this.battle.deploySquadWave();
        }
      },
      openModal: (tab: string) => {
        if (this.screen === 'title') this.enterGameplay();
        this.ui.openModal(tab);
      },
    };
  }
}

const game = new MyCityGame();
void game.boot();
