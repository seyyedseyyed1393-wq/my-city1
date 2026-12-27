import { loadState, saveState, registerAutoSave } from '@pillowfort/web-kit/platform';
import {
  BUILDINGS,
  GRID_SIZE,
  LAND_ZONES,
  SHOP_ITEMS,
  UNITS,
  createRivalCityLayout,
  createStarterBuildings,
  createStarterMissions,
  getUpgradeCost,
  getXpForNextLevel,
} from '../data/catalog';
import type {
  BattleResultSummary,
  BuildingTypeId,
  GameSettings,
  PlacedBuilding,
  PlayerAccount,
  RivalCitySummary,
  TransactionRecord,
  UnitTypeId,
} from '../types';

const STORAGE_KEY = 'my_city_world_v1';

interface WorldDatabase {
  schemaVersion: number;
  activePlayerId: string | null;
  accounts: Record<string, PlayerAccount>;
  rivals: Record<string, PlayerAccount>;
  processedTxKeys: string[];
}

export interface ApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

function defaultSettings(): GameSettings {
  return {
    graphicsQuality: 'high',
    sfxVolume: 0.75,
    musicVolume: 0.45,
    cameraSensitivity: 1.0,
    language: 'en',
    muted: false,
  };
}

function generatePlayerId(existing: Set<string>): string {
  for (let i = 0; i < 100; i++) {
    const num = Math.floor(100000 + Math.random() * 899999);
    const id = `MC-${num}`;
    if (!existing.has(id)) return id;
  }
  return `MC-${Date.now().toString().slice(-6)}`;
}

function createAccountRecord(playerId: string, username: string, buildings?: PlacedBuilding[], level = 1): PlayerAccount {
  const now = Date.now();
  const list = buildings ?? createStarterBuildings();
  const acc: PlayerAccount = {
    playerId,
    username,
    level,
    xp: 0,
    trophies: 120 + (level - 1) * 90,
    battlesWon: 0,
    battlesLost: 0,
    createdAt: now,
    resources: {
      coins: 1250,
      materials: 680,
      food: 420,
      energy: 360,
      population: 56,
      populationCap: 86,
    },
    buildings: list,
    unlockedZones: ['center'],
    army: {
      infantry: 6,
      tank: 2,
      drone: 2,
    },
    trainingQueue: [],
    missions: createStarterMissions(),
    transactions: [],
    purchasedShopIds: [],
    notifications: [
      {
        id: 'welcome_1',
        text: `Welcome to MY CITY, Mayor ${username}! Collect resources, build your skyline, or launch a 3D raid.`,
        timestamp: now,
        read: false,
      },
    ],
    settings: defaultSettings(),
  };
  recomputePopulation(acc);
  return acc;
}

function createSeededRivals(): Record<string, PlayerAccount> {
  const specs = [
    { id: 'MC-100204', name: 'Commander Aria', level: 2, seed: 0, coins: 2400 },
    { id: 'MC-204819', name: 'Mayor Marcus', level: 3, seed: 1, coins: 3850 },
    { id: 'MC-309112', name: 'General Kael', level: 4, seed: 2, coins: 5100 },
    { id: 'MC-418550', name: 'Architect Nova', level: 2, seed: 1, coins: 2950 },
  ];
  const map: Record<string, PlayerAccount> = {};
  for (const s of specs) {
    const acc = createAccountRecord(s.id, s.name, createRivalCityLayout(s.seed), s.level);
    acc.resources.coins = s.coins;
    acc.trophies = 180 + s.level * 115;
    map[s.id] = acc;
  }
  return map;
}

function recomputePopulation(acc: PlayerAccount): void {
  let cap = 20;
  for (const b of acc.buildings) {
    if (b.buildCompleteAt > Date.now()) continue;
    const def = BUILDINGS[b.type];
    if (def.populationBonus) {
      cap += Math.round(def.populationBonus * (1 + (b.level - 1) * 0.35));
    }
  }
  acc.resources.populationCap = cap;
  acc.resources.population = Math.min(cap, Math.max(12, Math.round(cap * 0.78)));
}

/**
 * Clean async Backend Service Layer.
 * Structured identically to a Cloudflare Worker + D1 REST API so it can be swapped
 * to live Worker fetch endpoints when deployed, while persisting reliably in this
 * sandbox via @pillowfort/web-kit/platform storage.
 */
export class GameBackend {
  private db: WorldDatabase = {
    schemaVersion: 1,
    activePlayerId: null,
    accounts: {},
    rivals: createSeededRivals(),
    processedTxKeys: [],
  };
  private unsubAutoSave: (() => void) | null = null;
  private listeners = new Set<() => void>();

  public readonly backendMode = 'Local Persistent Adapter (Cloudflare Worker / D1 Ready)';

  async init(): Promise<PlayerAccount> {
    const saved = await loadState<Partial<WorldDatabase> | null>(STORAGE_KEY, null);
    if (saved && typeof saved === 'object' && saved.accounts && Object.keys(saved.accounts).length > 0) {
      this.db = {
        schemaVersion: 1,
        activePlayerId: saved.activePlayerId ?? Object.keys(saved.accounts)[0],
        accounts: saved.accounts,
        rivals: saved.rivals && Object.keys(saved.rivals).length > 0 ? saved.rivals : createSeededRivals(),
        processedTxKeys: Array.isArray(saved.processedTxKeys) ? saved.processedTxKeys.slice(-200) : [],
      };
      // Ensure hydrated accounts have all required fields
      for (const acc of Object.values(this.db.accounts)) {
        if (!acc.settings) acc.settings = defaultSettings();
        if (!Array.isArray(acc.missions) || acc.missions.length === 0) acc.missions = createStarterMissions();
        if (!Array.isArray(acc.transactions)) acc.transactions = [];
        if (!Array.isArray(acc.notifications)) acc.notifications = [];
        if (!Array.isArray(acc.unlockedZones)) acc.unlockedZones = ['center'];
        if (!Array.isArray(acc.purchasedShopIds)) acc.purchasedShopIds = [];
        recomputePopulation(acc);
      }
    } else {
      const existing = new Set<string>(Object.keys(this.db.rivals));
      const starterId = generatePlayerId(existing);
      const starterAcc = createAccountRecord(starterId, 'Commander');
      this.db.accounts[starterId] = starterAcc;
      this.db.activePlayerId = starterId;
      await this.persist();
    }

    if (!this.db.activePlayerId || !this.db.accounts[this.db.activePlayerId]) {
      this.db.activePlayerId = Object.keys(this.db.accounts)[0];
    }

    this.unsubAutoSave = registerAutoSave(
      () => ({ [STORAGE_KEY]: this.db }),
      { intervalMs: 12000 }
    );

    return this.getActiveAccount();
  }

  dispose(): void {
    this.unsubAutoSave?.();
    this.unsubAutoSave = null;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  async persist(): Promise<void> {
    await saveState(STORAGE_KEY, this.db);
  }

  getActiveAccount(): PlayerAccount {
    const id = this.db.activePlayerId!;
    return this.db.accounts[id];
  }

  getAllLocalAccounts(): PlayerAccount[] {
    return Object.values(this.db.accounts);
  }

  // --- Account Management ---
  async signUp(rawUsername: string): Promise<ApiResponse<PlayerAccount>> {
    const username = rawUsername.trim().replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 18);
    if (username.length < 2) {
      return { ok: false, error: 'Username must be at least 2 characters.' };
    }
    const existingIds = new Set<string>([
      ...Object.keys(this.db.accounts),
      ...Object.keys(this.db.rivals),
    ]);
    const playerId = generatePlayerId(existingIds);
    const acc = createAccountRecord(playerId, username);
    this.db.accounts[playerId] = acc;
    this.db.activePlayerId = playerId;
    await this.persist();
    this.emit();
    return { ok: true, data: acc };
  }

  async loginByPlayerId(playerIdInput: string): Promise<ApiResponse<PlayerAccount>> {
    const id = playerIdInput.trim().toUpperCase();
    const acc = this.db.accounts[id];
    if (!acc) {
      return { ok: false, error: `No local account found with Player ID ${id}. Try Sign Up!` };
    }
    this.db.activePlayerId = acc.playerId;
    await this.persist();
    this.emit();
    return { ok: true, data: acc };
  }

  async updateUsername(newName: string): Promise<ApiResponse<PlayerAccount>> {
    const cleaned = newName.trim().replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 18);
    if (cleaned.length < 2) return { ok: false, error: 'Username must be 2–18 characters.' };
    const acc = this.getActiveAccount();
    acc.username = cleaned;
    await this.persist();
    this.emit();
    return { ok: true, data: acc };
  }

  async updateSettings(patch: Partial<GameSettings>): Promise<ApiResponse<GameSettings>> {
    const acc = this.getActiveAccount();
    acc.settings = { ...acc.settings, ...patch };
    await this.persist();
    this.emit();
    return { ok: true, data: acc.settings };
  }

  // --- Economy & Simulation Tick ---
  tickSimulation(nowMs: number): boolean {
    const acc = this.getActiveAccount();
    let changed = false;

    // 1. Building construction completions & resource production
    for (const b of acc.buildings) {
      if (b.buildCompleteAt > 0 && nowMs >= b.buildCompleteAt) {
        b.buildCompleteAt = 0;
        b.buildDurationSec = 0;
        recomputePopulation(acc);
        changed = true;
      }
      if (b.buildCompleteAt === 0) {
        const def = BUILDINGS[b.type];
        if (def.produces) {
          const elapsedSec = Math.max(0, (nowMs - b.lastTickAt) / 1000);
          if (elapsedSec >= 1) {
            const levelMult = 1 + (b.level - 1) * 0.45;
            const ratePerSec = (def.produces.amountPerCycle * levelMult) / def.produces.cycleSec;
            const cap = Math.round(def.produces.amountPerCycle * levelMult * 3.5);
            const nextVal = Math.min(cap, b.storedProduction + ratePerSec * elapsedSec);
            if (Math.floor(nextVal) !== Math.floor(b.storedProduction)) {
              changed = true;
            }
            b.storedProduction = nextVal;
            b.lastTickAt = nowMs;
          }
        }
      }
    }

    // 2. Troop training queue completions
    if (acc.trainingQueue.length > 0) {
      const remaining: PlayerAccount['trainingQueue'] = [];
      for (const order of acc.trainingQueue) {
        if (nowMs >= order.completeAt) {
          acc.army[order.unitType] = (acc.army[order.unitType] || 0) + 1;
          this.incrementMission(acc, 'm_train_3', 1);
          changed = true;
        } else {
          remaining.push(order);
        }
      }
      if (remaining.length !== acc.trainingQueue.length) {
        acc.trainingQueue = remaining;
      }
    }

    return changed;
  }

  private addXp(acc: PlayerAccount, amount: number): boolean {
    acc.xp += amount;
    let leveledUp = false;
    while (acc.xp >= getXpForNextLevel(acc.level)) {
      acc.xp -= getXpForNextLevel(acc.level);
      acc.level += 1;
      acc.resources.coins += 200 * acc.level;
      acc.resources.materials += 100 * acc.level;
      this.pushNotification(acc, `Level Up! You reached Mayor Level ${acc.level} (+${200 * acc.level} Coins).`);
      leveledUp = true;
    }
    return leveledUp;
  }

  private incrementMission(acc: PlayerAccount, missionId: string, delta: number): void {
    const m = acc.missions.find((x) => x.id === missionId);
    if (m && !m.claimed) {
      m.progress = Math.min(m.target, m.progress + delta);
    }
  }

  private pushNotification(acc: PlayerAccount, text: string): void {
    acc.notifications.unshift({
      id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      timestamp: Date.now(),
      read: false,
    });
    if (acc.notifications.length > 25) acc.notifications.length = 25;
  }

  markNotificationsRead(): void {
    const acc = this.getActiveAccount();
    for (const n of acc.notifications) n.read = true;
    this.emit();
  }

  // --- Grid & Building Validation ---
  isTileUnlocked(acc: PlayerAccount, gx: number, gz: number): boolean {
    if (gx < 0 || gz < 0 || gx >= GRID_SIZE || gz >= GRID_SIZE) return false;
    for (const zone of LAND_ZONES) {
      if (
        acc.unlockedZones.includes(zone.id) &&
        gx >= zone.minX &&
        gx <= zone.maxX &&
        gz >= zone.minZ &&
        gz <= zone.maxZ
      ) {
        return true;
      }
    }
    return false;
  }

  canPlaceBuilding(acc: PlayerAccount, type: BuildingTypeId, gx: number, gz: number): { ok: boolean; reason?: string } {
    const def = BUILDINGS[type];
    if (acc.level < def.unlockLevel) {
      return { ok: false, error: undefined, reason: `Requires Mayor Level ${def.unlockLevel}.` } as { ok: boolean; reason: string };
    }
    const size = def.footprint;
    for (let dx = 0; dx < size; dx++) {
      for (let dz = 0; dz < size; dz++) {
        const tx = gx + dx;
        const tz = gz + dz;
        if (!this.isTileUnlocked(acc, tx, tz)) {
          return { ok: false, reason: 'Tile is outside unlocked city land.' };
        }
        for (const b of acc.buildings) {
          const bSize = BUILDINGS[b.type].footprint;
          if (tx >= b.gx && tx < b.gx + bSize && tz >= b.gz && tz < b.gz + bSize) {
            return { ok: false, reason: 'Tile is already occupied.' };
          }
        }
      }
    }
    if (acc.resources.coins < def.cost.coins) return { ok: false, reason: 'Not enough Coins.' };
    if (acc.resources.materials < def.cost.materials) return { ok: false, reason: 'Not enough Building Materials.' };
    return { ok: true };
  }

  async placeBuilding(type: BuildingTypeId, gx: number, gz: number, rotation: number): Promise<ApiResponse<PlacedBuilding>> {
    const acc = this.getActiveAccount();
    const check = this.canPlaceBuilding(acc, type, gx, gz);
    if (!check.ok) return { ok: false, error: check.reason };

    const def = BUILDINGS[type];
    acc.resources.coins -= def.cost.coins;
    acc.resources.materials -= def.cost.materials;

    const now = Date.now();
    const buildSec = def.buildTimeSec;
    const b: PlacedBuilding = {
      uid: `b_${now}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      gx,
      gz,
      rotation: ((rotation % 4) + 4) % 4,
      level: 1,
      hp: def.baseHp,
      maxHp: def.baseHp,
      buildCompleteAt: buildSec > 0 ? now + buildSec * 1000 : 0,
      buildDurationSec: buildSec,
      storedProduction: 0,
      lastTickAt: now,
    };
    acc.buildings.push(b);
    recomputePopulation(acc);
    this.addXp(acc, type === 'road' ? 5 : 35);
    if (type !== 'road') this.incrementMission(acc, 'm_build_2', 1);
    await this.persist();
    this.emit();
    return { ok: true, data: b };
  }

  async upgradeBuilding(uid: string): Promise<ApiResponse<PlacedBuilding>> {
    const acc = this.getActiveAccount();
    const b = acc.buildings.find((x) => x.uid === uid);
    if (!b) return { ok: false, error: 'Building not found.' };
    const def = BUILDINGS[b.type];
    if (b.level >= def.maxLevel) return { ok: false, error: 'Building is already at max level.' };
    if (b.buildCompleteAt > Date.now()) return { ok: false, error: 'Building is currently under construction.' };

    const cost = getUpgradeCost(b.type, b.level);
    if (acc.resources.coins < cost.coins) return { ok: false, error: `Need ${cost.coins} Coins.` };
    if (acc.resources.materials < cost.materials) return { ok: false, error: `Need ${cost.materials} Materials.` };

    acc.resources.coins -= cost.coins;
    acc.resources.materials -= cost.materials;
    b.level += 1;
    b.maxHp = Math.round(def.baseHp * (1 + (b.level - 1) * 0.35));
    b.hp = b.maxHp;
    const dur = Math.max(4, def.buildTimeSec + b.level * 2);
    b.buildDurationSec = dur;
    b.buildCompleteAt = Date.now() + dur * 1000;

    recomputePopulation(acc);
    this.addXp(acc, 55 * b.level);
    this.incrementMission(acc, 'm_upgrade_1', 1);
    await this.persist();
    this.emit();
    return { ok: true, data: b };
  }

  async rotateBuilding(uid: string): Promise<ApiResponse<PlacedBuilding>> {
    const acc = this.getActiveAccount();
    const b = acc.buildings.find((x) => x.uid === uid);
    if (!b) return { ok: false, error: 'Building not found.' };
    b.rotation = (b.rotation + 1) % 4;
    await this.persist();
    this.emit();
    return { ok: true, data: b };
  }

  async repairBuilding(uid: string): Promise<ApiResponse<PlacedBuilding>> {
    const acc = this.getActiveAccount();
    const b = acc.buildings.find((x) => x.uid === uid);
    if (!b) return { ok: false, error: 'Building not found.' };
    if (b.hp >= b.maxHp) return { ok: false, error: 'Building is already at full health.' };
    const cost = 40;
    if (acc.resources.coins < cost) return { ok: false, error: 'Need 40 Coins to repair.' };
    acc.resources.coins -= cost;
    b.hp = b.maxHp;
    await this.persist();
    this.emit();
    return { ok: true, data: b };
  }

  async demolishBuilding(uid: string): Promise<ApiResponse<void>> {
    const acc = this.getActiveAccount();
    const idx = acc.buildings.findIndex((x) => x.uid === uid);
    if (idx < 0) return { ok: false, error: 'Building not found.' };
    const b = acc.buildings[idx];
    if (b.type === 'city_hall') return { ok: false, error: 'City Hall cannot be demolished.' };
    const def = BUILDINGS[b.type];
    acc.resources.coins += Math.round(def.cost.coins * 0.4);
    acc.resources.materials += Math.round(def.cost.materials * 0.4);
    acc.buildings.splice(idx, 1);
    recomputePopulation(acc);
    await this.persist();
    this.emit();
    return { ok: true };
  }

  async unlockZone(zoneId: string): Promise<ApiResponse<string>> {
    const acc = this.getActiveAccount();
    const zone = LAND_ZONES.find((z) => z.id === zoneId);
    if (!zone) return { ok: false, error: 'Zone not found.' };
    if (acc.unlockedZones.includes(zoneId)) return { ok: false, error: 'Zone already unlocked.' };
    if (acc.resources.coins < zone.costCoins) return { ok: false, error: `Need ${zone.costCoins} Coins.` };
    if (acc.resources.materials < zone.costMaterials) return { ok: false, error: `Need ${zone.costMaterials} Materials.` };

    acc.resources.coins -= zone.costCoins;
    acc.resources.materials -= zone.costMaterials;
    acc.unlockedZones.push(zoneId);
    this.addXp(acc, 120);
    this.pushNotification(acc, `Expanded territory: ${zone.name} unlocked!`);
    await this.persist();
    this.emit();
    return { ok: true, data: zone.name };
  }

  async collectFromBuilding(uid: string): Promise<ApiResponse<{ resource: string; amount: number }>> {
    const acc = this.getActiveAccount();
    const b = acc.buildings.find((x) => x.uid === uid);
    if (!b) return { ok: false, error: 'Building not found.' };
    const def = BUILDINGS[b.type];
    if (!def.produces) return { ok: false, error: 'This building does not produce resources.' };
    const raw = Math.floor(b.storedProduction);
    if (raw < 1) return { ok: false, error: 'Nothing ready to collect yet.' };

    const bonusMult = acc.purchasedShopIds.includes('civic_overclock') ? 1.25 : 1.0;
    const amount = Math.round(raw * bonusMult);
    acc.resources[def.produces.resource] += amount;
    b.storedProduction = 0;
    this.addXp(acc, 10);
    this.incrementMission(acc, 'm_collect_3', 1);
    await this.persist();
    this.emit();
    return { ok: true, data: { resource: def.produces.resource, amount } };
  }

  async collectAll(): Promise<ApiResponse<{ totalCollected: number; breakdown: Record<string, number> }>> {
    const acc = this.getActiveAccount();
    const bonusMult = acc.purchasedShopIds.includes('civic_overclock') ? 1.25 : 1.0;
    const breakdown: Record<string, number> = { coins: 0, materials: 0, food: 0, energy: 0 };
    let total = 0;
    for (const b of acc.buildings) {
      const def = BUILDINGS[b.type];
      if (!def.produces || b.buildCompleteAt > Date.now()) continue;
      const raw = Math.floor(b.storedProduction);
      if (raw >= 1) {
        const amt = Math.round(raw * bonusMult);
        acc.resources[def.produces.resource] += amt;
        breakdown[def.produces.resource] += amt;
        total += amt;
        b.storedProduction = 0;
      }
    }
    if (total === 0) return { ok: false, error: 'No ready resources to collect yet.' };
    this.addXp(acc, 18);
    this.incrementMission(acc, 'm_collect_3', 1);
    await this.persist();
    this.emit();
    return { ok: true, data: { totalCollected: total, breakdown } };
  }

  // --- Army Training ---
  async trainUnit(unitType: UnitTypeId): Promise<ApiResponse<void>> {
    const acc = this.getActiveAccount();
    const hasBarracks = acc.buildings.some((b) => b.type === 'barracks' && b.buildCompleteAt === 0);
    if (!hasBarracks) return { ok: false, error: 'Build a Military Barracks first.' };
    const def = UNITS[unitType];
    if (acc.resources.coins < def.cost.coins) return { ok: false, error: `Need ${def.cost.coins} Coins.` };
    if (acc.resources.materials < def.cost.materials) return { ok: false, error: `Need ${def.cost.materials} Materials.` };
    if ((def.cost.food ?? 0) > acc.resources.food) return { ok: false, error: `Need ${def.cost.food} Food.` };
    if ((def.cost.energy ?? 0) > acc.resources.energy) return { ok: false, error: `Need ${def.cost.energy} Energy.` };

    acc.resources.coins -= def.cost.coins;
    acc.resources.materials -= def.cost.materials;
    acc.resources.food -= def.cost.food ?? 0;
    acc.resources.energy -= def.cost.energy ?? 0;

    const now = Date.now();
    const lastEnd = acc.trainingQueue.length > 0 ? acc.trainingQueue[acc.trainingQueue.length - 1].completeAt : now;
    const startAt = Math.max(now, lastEnd);
    acc.trainingQueue.push({
      id: `tr_${now}_${Math.random().toString(36).slice(2, 5)}`,
      unitType,
      completeAt: startAt + def.trainTimeSec * 1000,
      durationSec: def.trainTimeSec,
    });
    await this.persist();
    this.emit();
    return { ok: true };
  }

  // --- Players Directory, Search, Visit, Coin Transfer ---
  private findAnyPlayer(playerId: string): PlayerAccount | null {
    const id = playerId.trim().toUpperCase();
    return this.db.accounts[id] ?? this.db.rivals[id] ?? null;
  }

  getDirectoryPlayers(): RivalCitySummary[] {
    const activeId = this.db.activePlayerId;
    const all: PlayerAccount[] = [
      ...Object.values(this.db.rivals),
      ...Object.values(this.db.accounts).filter((a) => a.playerId !== activeId),
    ];
    return all.map((p) => {
      const towers = p.buildings.filter((b) => b.type === 'defense_tower').length;
      return {
        playerId: p.playerId,
        username: p.username,
        level: p.level,
        trophies: p.trophies,
        buildingCount: p.buildings.filter((b) => b.type !== 'road').length,
        defenseRating: towers * 100 + p.level * 45,
        isNpcRival: Boolean(this.db.rivals[p.playerId]),
        online: true,
      };
    });
  }

  searchPlayerById(playerId: string): ApiResponse<RivalCitySummary> {
    const p = this.findAnyPlayer(playerId);
    if (!p) return { ok: false, error: `Player ID "${playerId.trim().toUpperCase()}" not found.` };
    const towers = p.buildings.filter((b) => b.type === 'defense_tower').length;
    return {
      ok: true,
      data: {
        playerId: p.playerId,
        username: p.username,
        level: p.level,
        trophies: p.trophies,
        buildingCount: p.buildings.filter((b) => b.type !== 'road').length,
        defenseRating: towers * 100 + p.level * 45,
        isNpcRival: Boolean(this.db.rivals[p.playerId]),
        online: true,
      },
    };
  }

  getPlayerCitySnapshot(playerId: string): ApiResponse<PlayerAccount> {
    const p = this.findAnyPlayer(playerId);
    if (!p) return { ok: false, error: 'City not found.' };
    return { ok: true, data: structuredClone(p) };
  }

  async transferCoins(
    recipientId: string,
    amountRaw: number,
    txClientKey: string
  ): Promise<ApiResponse<TransactionRecord>> {
    const sender = this.getActiveAccount();
    const cleanId = recipientId.trim().toUpperCase();
    const amount = Math.floor(Number(amountRaw));

    // Strict server-style validation
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, error: 'Transfer amount must be a positive whole number.' };
    }
    if (this.db.processedTxKeys.includes(txClientKey)) {
      return { ok: false, error: 'Duplicate transaction blocked.' };
    }
    if (cleanId === sender.playerId) {
      return { ok: false, error: 'You cannot transfer coins to your own Player ID.' };
    }
    const recipient = this.findAnyPlayer(cleanId);
    if (!recipient) {
      return { ok: false, error: `Recipient Player ID ${cleanId} does not exist.` };
    }
    if (sender.resources.coins < amount) {
      return { ok: false, error: `Insufficient balance. Available: ${sender.resources.coins} Coins.` };
    }

    // Atomic balance update
    sender.resources.coins -= amount;
    recipient.resources.coins += amount;
    this.db.processedTxKeys.push(txClientKey);
    if (this.db.processedTxKeys.length > 200) this.db.processedTxKeys.shift();

    const tx: TransactionRecord = {
      id: `TX-${Date.now().toString(36).toUpperCase()}`,
      timestamp: Date.now(),
      fromId: sender.playerId,
      fromName: sender.username,
      toId: recipient.playerId,
      toName: recipient.username,
      amount,
      note: 'Player-to-Player Coin Transfer',
    };
    sender.transactions.unshift(tx);
    recipient.transactions.unshift(tx);
    if (sender.transactions.length > 40) sender.transactions.length = 40;
    if (recipient.transactions.length > 40) recipient.transactions.length = 40;

    this.incrementMission(sender, 'm_transfer_coin', 1);
    this.pushNotification(sender, `Sent ${amount} Coins to ${recipient.username} (${recipient.playerId}).`);
    this.pushNotification(recipient, `Received ${amount} Coins from ${sender.username} (${sender.playerId}).`);

    await this.persist();
    this.emit();
    return { ok: true, data: tx };
  }

  // --- Missions & Shop ---
  async claimMission(missionId: string): Promise<ApiResponse<{ coins: number; materials: number; xp: number }>> {
    const acc = this.getActiveAccount();
    const m = acc.missions.find((x) => x.id === missionId);
    if (!m) return { ok: false, error: 'Mission not found.' };
    if (m.claimed) return { ok: false, error: 'Reward already claimed.' };
    if (m.progress < m.target) return { ok: false, error: 'Mission is not yet complete.' };

    m.claimed = true;
    acc.resources.coins += m.rewardCoins;
    acc.resources.materials += m.rewardMaterials;
    this.addXp(acc, m.rewardXp);
    await this.persist();
    this.emit();
    return { ok: true, data: { coins: m.rewardCoins, materials: m.rewardMaterials, xp: m.rewardXp } };
  }

  async buyShopItem(itemId: string): Promise<ApiResponse<string>> {
    const acc = this.getActiveAccount();
    const item = SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) return { ok: false, error: 'Item not found.' };
    if (item.grantUnlock && acc.purchasedShopIds.includes(item.grantUnlock)) {
      return { ok: false, error: 'You already own this permanent upgrade.' };
    }
    if (acc.resources.coins < item.costCoins) return { ok: false, error: `Need ${item.costCoins} Coins.` };
    if ((item.costMaterials ?? 0) > acc.resources.materials) {
      return { ok: false, error: `Need ${item.costMaterials} Materials.` };
    }

    acc.resources.coins -= item.costCoins;
    acc.resources.materials -= item.costMaterials ?? 0;

    if (item.grantCoins) acc.resources.coins += item.grantCoins;
    if (item.grantMaterials) acc.resources.materials += item.grantMaterials;
    if (item.grantFood) acc.resources.food += item.grantFood;
    if (item.grantEnergy) acc.resources.energy += item.grantEnergy;
    if (item.grantUnits) {
      for (const [k, v] of Object.entries(item.grantUnits)) {
        const key = k as UnitTypeId;
        acc.army[key] = (acc.army[key] || 0) + (v ?? 0);
      }
    }
    if (item.grantUnlock) {
      acc.purchasedShopIds.push(item.grantUnlock);
    }

    this.addXp(acc, 40);
    await this.persist();
    this.emit();
    return { ok: true, data: item.name };
  }

  // --- Battle Validation & Resolution ---
  async consumeDeployedUnit(unitType: UnitTypeId): Promise<boolean> {
    const acc = this.getActiveAccount();
    if ((acc.army[unitType] || 0) <= 0) return false;
    acc.army[unitType] -= 1;
    this.emit();
    return true;
  }

  async resolveBattle(params: {
    defenderId: string;
    destructionPercent: number;
    cityHallDestroyed: boolean;
    durationElapsedSec: number;
  }): Promise<BattleResultSummary> {
    const acc = this.getActiveAccount();
    const defender = this.findAnyPlayer(params.defenderId);
    const defenderName = defender?.username ?? 'Rival City';
    const pct = Math.max(0, Math.min(100, Math.round(params.destructionPercent)));
    const victory = params.cityHallDestroyed || pct >= 50;

    const defLevel = defender?.level ?? 1;
    const rewardCoins = victory
      ? Math.round(280 + defLevel * 120 + pct * 3.5)
      : Math.round(60 + pct * 1.4);
    const rewardMaterials = victory
      ? Math.round(140 + defLevel * 60 + pct * 1.8)
      : Math.round(30 + pct * 0.8);
    const rewardXp = victory ? 140 + defLevel * 35 : 45;
    const trophiesDelta = victory ? 24 + defLevel * 4 : -10;

    acc.resources.coins += rewardCoins;
    acc.resources.materials += rewardMaterials;
    acc.trophies = Math.max(0, acc.trophies + trophiesDelta);
    if (victory) acc.battlesWon += 1;
    else acc.battlesLost += 1;

    this.addXp(acc, rewardXp);
    this.incrementMission(acc, 'm_win_battle', 1);
    this.pushNotification(
      acc,
      `${victory ? 'Victory' : 'Defeat'} vs ${defenderName} (${pct}% destroyed): +${rewardCoins} Coins, +${rewardMaterials} Materials.`
    );

    await this.persist();
    this.emit();

    return {
      victory,
      destructionPercent: pct,
      cityHallDestroyed: params.cityHallDestroyed,
      durationElapsedSec: Math.round(params.durationElapsedSec),
      rewardCoins,
      rewardMaterials,
      rewardXp,
      trophiesDelta,
      defenderName,
    };
  }
}
