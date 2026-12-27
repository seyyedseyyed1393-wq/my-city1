import { BUILDINGS, GRID_SIZE, TILE_SIZE, UNITS } from '../data/catalog';
import type { GameBackend } from '../api/GameBackend';
import type { SoundEngine } from '../audio/SoundEngine';
import type { BattleResultSummary, PlacedBuilding, PlayerAccount, UnitTypeId } from '../types';
import type { ActiveSoldierVisual, CityScene } from '../world/CityScene';

export const BATTLE_DURATION_SEC = 90; // >= 60 seconds as required

interface BattleSoldier {
  id: string;
  unitType: UnitTypeId;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  dps: number;
  speed: number;
  range: number;
  prefersDefense: boolean;
  attackCooldown: number;
  visual: ActiveSoldierVisual;
}

interface TowerState {
  uid: string;
  x: number;
  z: number;
  range: number;
  dps: number;
  cooldown: number;
}

export interface BattleSnapshot {
  active: boolean;
  defenderId: string;
  defenderName: string;
  attackerName: string;
  timeRemainingSec: number;
  elapsedSec: number;
  destructionPercent: number;
  cityHallDestroyed: boolean;
  selectedUnit: UnitTypeId;
  soldiers: Array<{ x: number; z: number; unitType: UnitTypeId }>;
}

export class BattleSystem {
  private active = false;
  private defenderCity: PlayerAccount | null = null;
  private battleBuildings: PlacedBuilding[] = [];
  private soldiers: BattleSoldier[] = [];
  private towers: TowerState[] = [];
  private timeRemaining = BATTLE_DURATION_SEC;
  private elapsed = 0;
  private selectedUnit: UnitTypeId = 'infantry';
  private totalTargetableCount = 1;
  private destroyedCount = 0;
  private cityHallDestroyed = false;
  private resolving = false;

  public onBattleEnd: ((result: BattleResultSummary) => void) | null = null;
  public onHudUpdate: ((snap: BattleSnapshot) => void) | null = null;

  constructor(
    private backend: GameBackend,
    private scene: CityScene,
    private sound: SoundEngine
  ) {}

  isActive(): boolean {
    return this.active;
  }

  getSelectedUnit(): UnitTypeId {
    return this.selectedUnit;
  }

  setSelectedUnit(u: UnitTypeId): void {
    this.selectedUnit = u;
    this.emitHud();
  }

  getActiveSoldiersVisuals(): ActiveSoldierVisual[] {
    return this.soldiers.map((s) => s.visual);
  }

  getBattleBuildings(): PlacedBuilding[] {
    return this.battleBuildings;
  }

  getSnapshot(): BattleSnapshot {
    const acc = this.backend.getActiveAccount();
    return {
      active: this.active,
      defenderId: this.defenderCity?.playerId ?? '',
      defenderName: this.defenderCity?.username ?? '',
      attackerName: acc.username,
      timeRemainingSec: Math.max(0, this.timeRemaining),
      elapsedSec: this.elapsed,
      destructionPercent: Math.round((this.destroyedCount / Math.max(1, this.totalTargetableCount)) * 100),
      cityHallDestroyed: this.cityHallDestroyed,
      selectedUnit: this.selectedUnit,
      soldiers: this.soldiers.map((s) => ({ x: s.x, z: s.z, unitType: s.unitType })),
    };
  }

  startBattle(defenderSnapshot: PlayerAccount): void {
    this.active = true;
    this.resolving = false;
    this.defenderCity = structuredClone(defenderSnapshot);
    this.battleBuildings = this.defenderCity.buildings.map((b) => ({ ...b, hp: b.maxHp, buildCompleteAt: 0 }));
    this.soldiers = [];
    this.towers = [];
    this.timeRemaining = BATTLE_DURATION_SEC;
    this.elapsed = 0;
    this.destroyedCount = 0;
    this.cityHallDestroyed = false;

    const targetables = this.battleBuildings.filter((b) => b.type !== 'road');
    this.totalTargetableCount = Math.max(1, targetables.length);

    for (const b of this.battleBuildings) {
      const def = BUILDINGS[b.type];
      if (b.type === 'defense_tower' && def.defenseRange && def.defenseDps) {
        const pos = this.scene.gridToWorld(b.gx, b.gz, def.footprint);
        this.towers.push({
          uid: b.uid,
          x: pos.x,
          z: pos.z,
          range: def.defenseRange,
          dps: def.defenseDps * (1 + (b.level - 1) * 0.25),
          cooldown: 0.4,
        });
      }
    }

    this.scene.clearAllSoldiers();
    this.scene.syncUnlockedZones(['center', 'north', 'south', 'east', 'west']);
    this.scene.syncBuildings(this.battleBuildings, null);
    this.scene.setBattleDeployRingVisible(true);
    this.sound.playBgm('battle');
    this.emitHud();
  }

  async deployUnitAt(wx: number, wz: number, unitOverride?: UnitTypeId): Promise<boolean> {
    if (!this.active || this.resolving) return false;
    const uType = unitOverride ?? this.selectedUnit;
    const consumed = await this.backend.consumeDeployedUnit(uType);
    if (!consumed) return false;

    // Clamp spawn onto the outer deployment ring so troops always march in cleanly
    const half = (GRID_SIZE * TILE_SIZE) * 0.5 - 1.1;
    let sx = Math.max(-half, Math.min(half, wx));
    let sz = Math.max(-half, Math.min(half, wz));
    const inner = half - 2.6;
    if (Math.abs(sx) < inner && Math.abs(sz) < inner) {
      // Snap to nearest perimeter edge
      if (Math.abs(sx) > Math.abs(sz)) sx = Math.sign(sx || 1) * half;
      else sz = Math.sign(sz || 1) * half;
    }

    const def = UNITS[uType];
    const id = `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const vis = this.scene.spawnSoldierVisual(id, uType, sx, sz, def.hp);
    this.soldiers.push({
      id,
      unitType: uType,
      x: sx,
      z: sz,
      hp: def.hp,
      maxHp: def.hp,
      dps: def.dps,
      speed: def.speed,
      range: def.range,
      prefersDefense: Boolean(def.prefersDefense),
      attackCooldown: 0.2,
      visual: vis,
    });
    this.scene.spawnBurst(sx, 0.5, sz, 0x38bdf8, 6);
    this.sound.playSfx('train');
    this.emitHud();
    return true;
  }

  async deploySquadWave(): Promise<number> {
    if (!this.active) return 0;
    const acc = this.backend.getActiveAccount();
    let deployed = 0;
    const half = (GRID_SIZE * TILE_SIZE) * 0.5 - 1.2;
    const order: UnitTypeId[] = ['tank', 'infantry', 'drone'];
    for (const u of order) {
      const avail = acc.army[u] || 0;
      const toSend = Math.min(avail, u === 'infantry' ? 3 : 2);
      for (let i = 0; i < toSend; i++) {
        const angle = (deployed / 7) * Math.PI * 2;
        const sx = Math.cos(angle) * half;
        const sz = Math.sin(angle) * half;
        const ok = await this.deployUnitAt(sx, sz, u);
        if (ok) deployed++;
      }
    }
    return deployed;
  }

  update(dt: number): void {
    if (!this.active || this.resolving) return;

    this.elapsed += dt;
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);

    // 1. Update soldiers movement & attacks
    for (const s of this.soldiers) {
      if (s.hp <= 0) continue;
      const target = this.pickTargetBuilding(s);
      if (!target) continue;

      const def = BUILDINGS[target.type];
      const tPos = this.scene.gridToWorld(target.gx, target.gz, def.footprint);
      const dx = tPos.x - s.x;
      const dz = tPos.z - s.z;
      const dist = Math.hypot(dx, dz);

      // Face target
      s.visual.group.rotation.y = Math.atan2(dx, dz) + Math.PI;
      s.visual.bobPhase += dt * (s.unitType === 'drone' ? 6 : 9);

      if (dist > s.range) {
        const step = Math.min(dist - s.range * 0.85, s.speed * dt);
        s.x += (dx / dist) * step;
        s.z += (dz / dist) * step;
        const baseY = s.unitType === 'drone' ? 1.35 : 0.02;
        const bob = Math.abs(Math.sin(s.visual.bobPhase)) * (s.unitType === 'tank' ? 0.03 : 0.12);
        s.visual.group.position.set(s.x, baseY + bob, s.z);
        s.visual.x = s.x;
        s.visual.z = s.z;
      } else {
        // Attack target building
        s.attackCooldown -= dt;
        if (s.attackCooldown <= 0) {
          s.attackCooldown = s.unitType === 'tank' ? 1.15 : 0.65;
          const dmg = s.dps * s.attackCooldown;
          target.hp = Math.max(0, target.hp - dmg);
          const color = s.unitType === 'drone' ? 0x38bdf8 : s.unitType === 'tank' ? 0xf97316 : 0xfde047;
          this.scene.spawnProjectile(
            s.x,
            s.unitType === 'drone' ? 1.4 : 0.75,
            s.z,
            tPos.x,
            1.1,
            tPos.z,
            color
          );
          this.scene.spawnBurst(tPos.x, 1.0, tPos.z, color, 4);
          this.sound.playSfx(s.unitType === 'tank' ? 'cannon' : 'hit');

          if (target.hp <= 0) {
            this.handleBuildingDestroyed(target, tPos.x, tPos.z);
          }
        }
      }
      s.visual.hp = s.hp;
    }

    // 2. Update enemy Defense Towers firing at nearest soldiers
    for (const tw of this.towers) {
      const b = this.battleBuildings.find((x) => x.uid === tw.uid);
      if (!b || b.hp <= 0) continue;

      let nearest: BattleSoldier | null = null;
      let bestDist = tw.range;
      for (const s of this.soldiers) {
        if (s.hp <= 0) continue;
        const d = Math.hypot(s.x - tw.x, s.z - tw.z);
        if (d < bestDist) {
          bestDist = d;
          nearest = s;
        }
      }

      if (nearest) {
        this.scene.rotateTowerToward(tw.uid, nearest.x, nearest.z);
        tw.cooldown -= dt;
        if (tw.cooldown <= 0) {
          tw.cooldown = 0.85;
          nearest.hp = Math.max(0, nearest.hp - tw.dps * 0.85);
          nearest.visual.hp = nearest.hp;
          this.scene.spawnProjectile(tw.x, 1.7, tw.z, nearest.x, 0.7, nearest.z, 0xef4444);
          this.sound.playSfx('cannon', 1.18);
          if (nearest.hp <= 0) {
            this.scene.spawnBurst(nearest.x, 0.5, nearest.z, 0xef4444, 10);
            this.scene.removeSoldierVisual(nearest.visual);
          }
        }
      }
    }

    // Remove dead soldiers from list
    this.soldiers = this.soldiers.filter((s) => s.hp > 0);

    // Sync destroyed building scales
    this.scene.syncBuildings(this.battleBuildings, null);
    this.emitHud();

    // End conditions:
    // 1. Primary objective (City Hall) destroyed, OR
    // 2. Battle timer expires (0:00)
    if (this.cityHallDestroyed || this.timeRemaining <= 0) {
      void this.finishBattle();
    }
  }

  private pickTargetBuilding(s: BattleSoldier): PlacedBuilding | null {
    const alive = this.battleBuildings.filter((b) => b.type !== 'road' && b.hp > 0);
    if (alive.length === 0) return null;

    let pool = alive;
    if (s.prefersDefense) {
      const defs = alive.filter((b) => b.type === 'defense_tower');
      if (defs.length > 0) pool = defs;
    }

    let best: PlacedBuilding | null = null;
    let bestDist = Infinity;
    for (const b of pool) {
      const pos = this.scene.gridToWorld(b.gx, b.gz, BUILDINGS[b.type].footprint);
      const d = Math.hypot(pos.x - s.x, pos.z - s.z);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  private handleBuildingDestroyed(b: PlacedBuilding, wx: number, wz: number): void {
    this.destroyedCount += 1;
    this.scene.spawnBurst(wx, 1.2, wz, 0xf97316, 18);
    this.sound.playSfx('explode');
    if (b.type === 'city_hall') {
      this.cityHallDestroyed = true;
    }
  }

  async retreat(): Promise<void> {
    if (!this.active || this.resolving) return;
    await this.finishBattle();
  }

  private async finishBattle(): Promise<void> {
    if (this.resolving || !this.defenderCity) return;
    this.resolving = true;
    this.active = false;
    this.scene.setBattleDeployRingVisible(false);
    this.scene.clearAllSoldiers();
    this.soldiers = [];

    const pct = Math.round((this.destroyedCount / Math.max(1, this.totalTargetableCount)) * 100);
    const result = await this.backend.resolveBattle({
      defenderId: this.defenderCity.playerId,
      destructionPercent: pct,
      cityHallDestroyed: this.cityHallDestroyed,
      durationElapsedSec: this.elapsed,
    });

    this.sound.playSfx(result.victory ? 'victory' : 'defeat');
    this.sound.playBgm('city');
    this.onBattleEnd?.(result);
  }

  private emitHud(): void {
    this.onHudUpdate?.(this.getSnapshot());
  }
}
