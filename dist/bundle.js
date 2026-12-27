// src/main.ts
import * as THREE3 from "three";

// ../opt/pillowfort/web-kit/platform.ts
var HOST_STORAGE_TIMEOUT_MS = 2e3;
var timedOutStorages = /* @__PURE__ */ new WeakSet();
function getPillowfort() {
  return globalThis.pillowfort;
}
function callHostStorage(storage, fn) {
  if (timedOutStorages.has(storage)) {
    return Promise.reject(new Error("Host storage timed out"));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      timedOutStorages.add(storage);
      console.warn(
        "[web-kit] host storage timed out; falling back to localStorage for this session."
      );
      reject(new Error("Host storage timed out"));
    }, HOST_STORAGE_TIMEOUT_MS);
    Promise.resolve().then(fn).then(
      (value) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve(value);
        }
      },
      (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        }
      }
    );
  });
}
function readLocalStorage(key, defaultValue) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (raw === null || raw === void 0) return defaultValue;
    return JSON.parse(raw);
  } catch {
    return defaultValue;
  }
}
function writeLocalStorage(key, value) {
  try {
    if (value === void 0) {
      globalThis.localStorage?.removeItem(key);
      return;
    }
    const serialized = JSON.stringify(value);
    if (serialized !== void 0) {
      globalThis.localStorage?.setItem(key, serialized);
    }
  } catch {
  }
}
async function loadState(key, defaultValue) {
  const storage = getPillowfort()?.storage;
  if (storage?.get) {
    try {
      const value = await callHostStorage(
        storage,
        () => storage.get(key, defaultValue)
      );
      return value === null || value === void 0 ? defaultValue : value;
    } catch {
    }
  }
  return readLocalStorage(key, defaultValue);
}
async function saveState(key, value) {
  const storage = getPillowfort()?.storage;
  if (storage?.set) {
    try {
      return await callHostStorage(storage, () => storage.set(key, value));
    } catch {
    }
  }
  writeLocalStorage(key, value);
  return value;
}
function mirrorAutoSaveToLocalStorage(data, options) {
  if (data === void 0 || data === null) return;
  if (options.key) {
    writeLocalStorage(options.key, data);
  } else if (typeof data === "object" && !Array.isArray(data)) {
    for (const [k, v] of Object.entries(data)) {
      if (v !== void 0) writeLocalStorage(k, v);
    }
  }
}
async function persistAutoSaveResult(data, options) {
  if (data === void 0 || data === null) return;
  if (options.key) {
    await saveState(options.key, data);
  } else if (typeof data === "object" && !Array.isArray(data)) {
    await Promise.all(
      Object.entries(data).filter(([, v]) => v !== void 0).map(([k, v]) => saveState(k, v))
    );
  }
}
function registerAutoSave(callback, options = {}) {
  const storage = getPillowfort()?.storage;
  if (storage?.onAutoSave && !timedOutStorages.has(storage)) {
    return storage.onAutoSave(async (reason) => {
      const data = await callback(reason);
      if (timedOutStorages.has(storage)) {
        await persistAutoSaveResult(data, options);
        return void 0;
      }
      mirrorAutoSaveToLocalStorage(data, options);
      return data;
    }, options);
  }
  let disposed = false;
  const run = async (reason) => {
    if (disposed) return;
    try {
      const data = await callback(reason);
      await persistAutoSaveResult(data, options);
    } catch (error) {
      console.error("[web-kit] auto-save:", error);
    }
  };
  const abort = new AbortController();
  const listenerOpts = { signal: abort.signal };
  const doc = globalThis.document;
  const win = globalThis.window;
  doc?.addEventListener(
    "visibilitychange",
    () => {
      if (doc?.visibilityState === "hidden") void run("visibilitychange");
    },
    listenerOpts
  );
  win?.addEventListener("pagehide", () => void run("pagehide"), listenerOpts);
  const rawInterval = options.intervalMs ?? 1e4;
  let timer = null;
  if (Number.isFinite(rawInterval) && rawInterval > 0) {
    const clampedMs = Math.max(1e3, rawInterval);
    timer = setInterval(() => void run("interval"), clampedMs);
  }
  return () => {
    disposed = true;
    abort.abort();
    if (timer !== null) clearInterval(timer);
  };
}

// src/data/catalog.ts
var GRID_SIZE = 16;
var TILE_SIZE = 2;
var LAND_ZONES = [
  { id: "center", name: "Central District", costCoins: 0, costMaterials: 0, minX: 3, maxX: 12, minZ: 3, maxZ: 12 },
  { id: "north", name: "North Highlands", costCoins: 450, costMaterials: 220, minX: 3, maxX: 12, minZ: 0, maxZ: 2 },
  { id: "south", name: "South Harbor", costCoins: 450, costMaterials: 220, minX: 3, maxX: 12, minZ: 13, maxZ: 15 },
  { id: "west", name: "West Valley", costCoins: 550, costMaterials: 260, minX: 0, maxX: 2, minZ: 0, maxZ: 15 },
  { id: "east", name: "East Riverside", costCoins: 550, costMaterials: 260, minX: 13, maxX: 15, minZ: 0, maxZ: 15 }
];
var BUILDINGS = {
  city_hall: {
    id: "city_hall",
    name: "City Hall",
    category: "special",
    modelName: "CityHall",
    footprint: 2,
    description: "Heart of your metropolis and primary objective in battles. Unlocks higher building levels.",
    cost: { coins: 0, materials: 0 },
    buildTimeSec: 0,
    baseHp: 1400,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: "coins", amountPerCycle: 60, cycleSec: 20 },
    populationBonus: 20,
    colorHex: "#f59e0b"
  },
  residential: {
    id: "residential",
    name: "Villa Residence",
    category: "residential",
    modelName: "Residential",
    footprint: 1,
    description: "Houses citizens to increase your city population capacity and tax income.",
    cost: { coins: 120, materials: 60 },
    buildTimeSec: 6,
    baseHp: 380,
    maxLevel: 5,
    unlockLevel: 1,
    populationBonus: 18,
    produces: { resource: "coins", amountPerCycle: 25, cycleSec: 18 },
    energyUse: 4,
    colorHex: "#f97316"
  },
  commercial: {
    id: "commercial",
    name: "Trade Plaza",
    category: "commercial",
    modelName: "Commercial",
    footprint: 1,
    description: "Vibrant commercial center generating steady Coins for expansion and army training.",
    cost: { coins: 160, materials: 90 },
    buildTimeSec: 8,
    baseHp: 440,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: "coins", amountPerCycle: 75, cycleSec: 16 },
    energyUse: 8,
    colorHex: "#06b6d4"
  },
  industrial: {
    id: "industrial",
    name: "Material Factory",
    category: "industrial",
    modelName: "Industrial",
    footprint: 1,
    description: "Refines steel and concrete to produce Building Materials.",
    cost: { coins: 180, materials: 50 },
    buildTimeSec: 8,
    baseHp: 520,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: "materials", amountPerCycle: 65, cycleSec: 16 },
    energyUse: 10,
    colorHex: "#ea580c"
  },
  power_plant: {
    id: "power_plant",
    name: "Solar Power Plant",
    category: "industrial",
    modelName: "PowerPlant",
    footprint: 1,
    description: "Clean energy station producing Energy to power city districts.",
    cost: { coins: 170, materials: 95 },
    buildTimeSec: 7,
    baseHp: 460,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: "energy", amountPerCycle: 50, cycleSec: 15 },
    colorHex: "#3b82f6"
  },
  farm: {
    id: "farm",
    name: "Hydro Farm",
    category: "industrial",
    modelName: "Farm",
    footprint: 1,
    description: "Modern greenhouse and silo producing Food for citizens and troops.",
    cost: { coins: 130, materials: 70 },
    buildTimeSec: 6,
    baseHp: 390,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: "food", amountPerCycle: 60, cycleSec: 15 },
    colorHex: "#22c55e"
  },
  barracks: {
    id: "barracks",
    name: "Military Barracks",
    category: "military",
    modelName: "Barracks",
    footprint: 1,
    description: "Trains Rifle Troopers, Armored Tanks, and Strike Drones for real-time raids.",
    cost: { coins: 220, materials: 130 },
    buildTimeSec: 9,
    baseHp: 620,
    maxLevel: 5,
    unlockLevel: 1,
    energyUse: 8,
    colorHex: "#dc2626"
  },
  defense_tower: {
    id: "defense_tower",
    name: "Defense Turret",
    category: "defensive",
    modelName: "DefenseTower",
    footprint: 1,
    description: "Automated dual-cannon turret that rotates and fires on enemy raiders.",
    cost: { coins: 240, materials: 150 },
    buildTimeSec: 8,
    baseHp: 680,
    maxLevel: 5,
    unlockLevel: 1,
    defenseRange: 9.5,
    defenseDps: 34,
    energyUse: 6,
    colorHex: "#ef4444"
  },
  wall: {
    id: "wall",
    name: "Reinforced Wall",
    category: "defensive",
    modelName: "Wall",
    footprint: 1,
    description: "Heavy barrier that slows down enemy ground forces.",
    cost: { coins: 45, materials: 45 },
    buildTimeSec: 2,
    baseHp: 560,
    maxLevel: 5,
    unlockLevel: 1,
    colorHex: "#94a3b8"
  },
  park: {
    id: "park",
    name: "Central Park",
    category: "special",
    modelName: "Park",
    footprint: 1,
    description: "Lush fountain plaza boosting citizen happiness and population.",
    cost: { coins: 110, materials: 45 },
    buildTimeSec: 4,
    baseHp: 280,
    maxLevel: 3,
    unlockLevel: 1,
    populationBonus: 10,
    colorHex: "#10b981"
  },
  monument: {
    id: "monument",
    name: "Victory Obelisk",
    category: "special",
    modelName: "Monument",
    footprint: 1,
    description: "Prestigious city landmark generating bonus Coins and civic pride.",
    cost: { coins: 420, materials: 260 },
    buildTimeSec: 12,
    baseHp: 720,
    maxLevel: 5,
    unlockLevel: 2,
    produces: { resource: "coins", amountPerCycle: 140, cycleSec: 22 },
    populationBonus: 15,
    colorHex: "#eab308"
  },
  road: {
    id: "road",
    name: "City Road",
    category: "special",
    modelName: "Road",
    footprint: 1,
    description: "Connects city blocks and intersections cleanly.",
    cost: { coins: 15, materials: 10 },
    buildTimeSec: 0,
    baseHp: 200,
    maxLevel: 1,
    unlockLevel: 1,
    colorHex: "#475569"
  }
};
var UNITS = {
  infantry: {
    id: "infantry",
    name: "Rifle Trooper",
    modelName: "Infantry",
    description: "Agile frontline soldier with rapid rifle fire.",
    hp: 150,
    dps: 26,
    speed: 3.1,
    range: 4.2,
    cost: { coins: 40, materials: 0, food: 25 },
    trainTimeSec: 4,
    unlockLevel: 1,
    icon: "\u{1FA96}"
  },
  tank: {
    id: "tank",
    name: "Armored Tank",
    modelName: "HeavyTank",
    description: "Heavy siege armor that absorbs turret fire and smashes structures.",
    hp: 460,
    dps: 52,
    speed: 1.95,
    range: 5,
    cost: { coins: 110, materials: 45, food: 20, energy: 25 },
    trainTimeSec: 7,
    unlockLevel: 1,
    icon: "\u{1F69C}"
  },
  drone: {
    id: "drone",
    name: "Strike Drone",
    modelName: "Drone",
    description: "Fast hovering unit that prioritizes enemy Defense Turrets.",
    hp: 190,
    dps: 44,
    speed: 3.8,
    range: 5.5,
    cost: { coins: 90, materials: 35, energy: 40 },
    trainTimeSec: 6,
    unlockLevel: 1,
    prefersDefense: true,
    icon: "\u{1F6F8}"
  }
};
var SHOP_ITEMS = [
  {
    id: "pack_materials_sm",
    name: "Builder Crate",
    category: "resources",
    description: "Instant shipment of +350 Building Materials for rapid construction.",
    costCoins: 240,
    grantMaterials: 350
  },
  {
    id: "pack_food_energy",
    name: "Supply Convoy",
    category: "resources",
    description: "Delivers +300 Food and +250 Energy straight to your depot.",
    costCoins: 220,
    grantFood: 300,
    grantEnergy: 250
  },
  {
    id: "pack_troop_reinforce",
    name: "Vanguard Squad",
    category: "military",
    description: "Immediate deployment of 5 Rifle Troopers and 1 Armored Tank.",
    costCoins: 360,
    grantUnits: { infantry: 5, tank: 1 }
  },
  {
    id: "pack_drone_wing",
    name: "Aerial Drone Wing",
    category: "military",
    description: "Adds 3 Strike Drones directly to your standing army.",
    costCoins: 320,
    grantUnits: { drone: 3 }
  },
  {
    id: "upgrade_overclock",
    name: "Civic Overclock Permit",
    category: "upgrades",
    description: "Permanent +25% bonus to all collected resource yields.",
    costCoins: 650,
    costMaterials: 220,
    grantUnlock: "civic_overclock"
  },
  {
    id: "decor_golden_charter",
    name: "Golden City Charter",
    category: "decor",
    description: "Grants +1200 Coins & +400 Materials municipal stimulus bonus.",
    costCoins: 450,
    costMaterials: 150,
    grantCoins: 1200,
    grantMaterials: 400
  }
];
function createStarterMissions() {
  return [
    {
      id: "m_build_2",
      title: "Urban Planner",
      description: "Construct or place 2 new buildings in your city.",
      type: "daily",
      target: 2,
      progress: 0,
      rewardCoins: 280,
      rewardMaterials: 140,
      rewardXp: 80,
      claimed: false
    },
    {
      id: "m_collect_3",
      title: "Booming Economy",
      description: "Collect resource production 3 times.",
      type: "daily",
      target: 3,
      progress: 0,
      rewardCoins: 240,
      rewardMaterials: 120,
      rewardXp: 70,
      claimed: false
    },
    {
      id: "m_upgrade_1",
      title: "Skyline Upgrade",
      description: "Upgrade any building to a higher level.",
      type: "milestone",
      target: 1,
      progress: 0,
      rewardCoins: 350,
      rewardMaterials: 180,
      rewardXp: 110,
      claimed: false
    },
    {
      id: "m_train_3",
      title: "Call to Arms",
      description: "Train 3 military units in your Barracks.",
      type: "daily",
      target: 3,
      progress: 0,
      rewardCoins: 260,
      rewardMaterials: 110,
      rewardXp: 90,
      claimed: false
    },
    {
      id: "m_win_battle",
      title: "Tactical Commander",
      description: "Complete a real-time battle raid against a rival city.",
      type: "achievement",
      target: 1,
      progress: 0,
      rewardCoins: 500,
      rewardMaterials: 250,
      rewardXp: 180,
      claimed: false
    },
    {
      id: "m_transfer_coin",
      title: "Global Trade",
      description: "Send Coins to another player using their Player ID.",
      type: "achievement",
      target: 1,
      progress: 0,
      rewardCoins: 300,
      rewardMaterials: 150,
      rewardXp: 100,
      claimed: false
    }
  ];
}
function createStarterBuildings() {
  const now = Date.now();
  const make = (uid, type, gx, gz, rotation = 0, level = 1, stored = 0) => {
    const def = BUILDINGS[type];
    const maxHp = Math.round(def.baseHp * (1 + (level - 1) * 0.35));
    return {
      uid,
      type,
      gx,
      gz,
      rotation,
      level,
      hp: maxHp,
      maxHp,
      buildCompleteAt: 0,
      buildDurationSec: 0,
      storedProduction: stored,
      lastTickAt: now
    };
  };
  const list = [
    // City Hall at center (7,7) 2x2 occupies (7,7), (8,7), (7,8), (8,8)
    make("b_hall", "city_hall", 7, 7, 0, 1, 60),
    // Cross-avenue roads around central plaza
    make("r_1", "road", 6, 6),
    make("r_2", "road", 7, 6),
    make("r_3", "road", 8, 6),
    make("r_4", "road", 9, 6),
    make("r_5", "road", 6, 7),
    make("r_6", "road", 6, 8),
    make("r_7", "road", 6, 9),
    make("r_8", "road", 7, 9),
    make("r_9", "road", 8, 9),
    make("r_10", "road", 9, 9),
    make("r_11", "road", 9, 7),
    make("r_12", "road", 9, 8),
    // Starter districts
    make("b_res1", "residential", 4, 5, 0, 1, 25),
    make("b_res2", "residential", 5, 5, 0, 1, 25),
    make("b_com1", "commercial", 10, 5, 0, 1, 75),
    make("b_ind1", "industrial", 10, 10, 2, 1, 65),
    make("b_pwr1", "power_plant", 11, 10, 2, 1, 50),
    make("b_frm1", "farm", 4, 10, 0, 1, 60),
    make("b_bar1", "barracks", 5, 10, 0, 1, 0),
    make("b_def1", "defense_tower", 6, 4, 0, 1, 0),
    make("b_def2", "defense_tower", 9, 11, 2, 1, 0),
    make("b_prk1", "park", 10, 7, 0, 1, 0),
    make("b_wal1", "wall", 7, 4, 0, 1, 0),
    make("b_wal2", "wall", 8, 4, 0, 1, 0)
  ];
  return list;
}
function createRivalCityLayout(seedIndex) {
  const base = createStarterBuildings();
  const lvl = 1 + seedIndex % 3;
  for (const b of base) {
    b.level = b.type === "road" ? 1 : lvl;
    const def = BUILDINGS[b.type];
    b.maxHp = Math.round(def.baseHp * (1 + (b.level - 1) * 0.3));
    b.hp = b.maxHp;
  }
  const now = Date.now();
  const extra = (uid, type, gx, gz, rot = 0) => {
    const def = BUILDINGS[type];
    const maxHp = Math.round(def.baseHp * (1 + (lvl - 1) * 0.3));
    return {
      uid,
      type,
      gx,
      gz,
      rotation: rot,
      level: lvl,
      hp: maxHp,
      maxHp,
      buildCompleteAt: 0,
      buildDurationSec: 0,
      storedProduction: 0,
      lastTickAt: now
    };
  };
  if (seedIndex >= 1) {
    base.push(extra("rv_def3", "defense_tower", 4, 7, 1));
    base.push(extra("rv_com2", "commercial", 11, 6, 3));
    base.push(extra("rv_mon", "monument", 5, 7, 0));
  }
  if (seedIndex >= 2) {
    base.push(extra("rv_def4", "defense_tower", 11, 8, 3));
    base.push(extra("rv_wal3", "wall", 6, 11, 0));
    base.push(extra("rv_wal4", "wall", 7, 11, 0));
    base.push(extra("rv_wal5", "wall", 8, 11, 0));
  }
  return base;
}
function getUpgradeCost(type, currentLevel) {
  const def = BUILDINGS[type];
  const mult = Math.pow(1.65, currentLevel);
  return {
    coins: Math.max(80, Math.round((def.cost.coins || 150) * mult)),
    materials: Math.max(50, Math.round((def.cost.materials || 100) * mult))
  };
}
function getXpForNextLevel(level) {
  return 200 + (level - 1) * 160;
}

// src/api/GameBackend.ts
var STORAGE_KEY = "my_city_world_v1";
function defaultSettings() {
  return {
    graphicsQuality: "high",
    sfxVolume: 0.75,
    musicVolume: 0.45,
    cameraSensitivity: 1,
    language: "en",
    muted: false
  };
}
function generatePlayerId(existing) {
  for (let i = 0; i < 100; i++) {
    const num = Math.floor(1e5 + Math.random() * 899999);
    const id = `MC-${num}`;
    if (!existing.has(id)) return id;
  }
  return `MC-${Date.now().toString().slice(-6)}`;
}
function createAccountRecord(playerId, username, buildings, level = 1) {
  const now = Date.now();
  const list = buildings ?? createStarterBuildings();
  const acc = {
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
      populationCap: 86
    },
    buildings: list,
    unlockedZones: ["center"],
    army: {
      infantry: 6,
      tank: 2,
      drone: 2
    },
    trainingQueue: [],
    missions: createStarterMissions(),
    transactions: [],
    purchasedShopIds: [],
    notifications: [
      {
        id: "welcome_1",
        text: `Welcome to MY CITY, Mayor ${username}! Collect resources, build your skyline, or launch a 3D raid.`,
        timestamp: now,
        read: false
      }
    ],
    settings: defaultSettings()
  };
  recomputePopulation(acc);
  return acc;
}
function createSeededRivals() {
  const specs = [
    { id: "MC-100204", name: "Commander Aria", level: 2, seed: 0, coins: 2400 },
    { id: "MC-204819", name: "Mayor Marcus", level: 3, seed: 1, coins: 3850 },
    { id: "MC-309112", name: "General Kael", level: 4, seed: 2, coins: 5100 },
    { id: "MC-418550", name: "Architect Nova", level: 2, seed: 1, coins: 2950 }
  ];
  const map = {};
  for (const s of specs) {
    const acc = createAccountRecord(s.id, s.name, createRivalCityLayout(s.seed), s.level);
    acc.resources.coins = s.coins;
    acc.trophies = 180 + s.level * 115;
    map[s.id] = acc;
  }
  return map;
}
function recomputePopulation(acc) {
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
var GameBackend = class {
  db = {
    schemaVersion: 1,
    activePlayerId: null,
    accounts: {},
    rivals: createSeededRivals(),
    processedTxKeys: []
  };
  unsubAutoSave = null;
  listeners = /* @__PURE__ */ new Set();
  backendMode = "Local Persistent Adapter (Cloudflare Worker / D1 Ready)";
  async init() {
    const saved = await loadState(STORAGE_KEY, null);
    if (saved && typeof saved === "object" && saved.accounts && Object.keys(saved.accounts).length > 0) {
      this.db = {
        schemaVersion: 1,
        activePlayerId: saved.activePlayerId ?? Object.keys(saved.accounts)[0],
        accounts: saved.accounts,
        rivals: saved.rivals && Object.keys(saved.rivals).length > 0 ? saved.rivals : createSeededRivals(),
        processedTxKeys: Array.isArray(saved.processedTxKeys) ? saved.processedTxKeys.slice(-200) : []
      };
      for (const acc of Object.values(this.db.accounts)) {
        if (!acc.settings) acc.settings = defaultSettings();
        if (!Array.isArray(acc.missions) || acc.missions.length === 0) acc.missions = createStarterMissions();
        if (!Array.isArray(acc.transactions)) acc.transactions = [];
        if (!Array.isArray(acc.notifications)) acc.notifications = [];
        if (!Array.isArray(acc.unlockedZones)) acc.unlockedZones = ["center"];
        if (!Array.isArray(acc.purchasedShopIds)) acc.purchasedShopIds = [];
        recomputePopulation(acc);
      }
    } else {
      const existing = new Set(Object.keys(this.db.rivals));
      const starterId = generatePlayerId(existing);
      const starterAcc = createAccountRecord(starterId, "Commander");
      this.db.accounts[starterId] = starterAcc;
      this.db.activePlayerId = starterId;
      await this.persist();
    }
    if (!this.db.activePlayerId || !this.db.accounts[this.db.activePlayerId]) {
      this.db.activePlayerId = Object.keys(this.db.accounts)[0];
    }
    this.unsubAutoSave = registerAutoSave(
      () => ({ [STORAGE_KEY]: this.db }),
      { intervalMs: 12e3 }
    );
    return this.getActiveAccount();
  }
  dispose() {
    this.unsubAutoSave?.();
    this.unsubAutoSave = null;
  }
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    for (const fn of this.listeners) fn();
  }
  async persist() {
    await saveState(STORAGE_KEY, this.db);
  }
  getActiveAccount() {
    const id = this.db.activePlayerId;
    return this.db.accounts[id];
  }
  getAllLocalAccounts() {
    return Object.values(this.db.accounts);
  }
  // --- Account Management ---
  async signUp(rawUsername) {
    const username = rawUsername.trim().replace(/[^a-zA-Z0-9 _-]/g, "").slice(0, 18);
    if (username.length < 2) {
      return { ok: false, error: "Username must be at least 2 characters." };
    }
    const existingIds = /* @__PURE__ */ new Set([
      ...Object.keys(this.db.accounts),
      ...Object.keys(this.db.rivals)
    ]);
    const playerId = generatePlayerId(existingIds);
    const acc = createAccountRecord(playerId, username);
    this.db.accounts[playerId] = acc;
    this.db.activePlayerId = playerId;
    await this.persist();
    this.emit();
    return { ok: true, data: acc };
  }
  async loginByPlayerId(playerIdInput) {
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
  async updateUsername(newName) {
    const cleaned = newName.trim().replace(/[^a-zA-Z0-9 _-]/g, "").slice(0, 18);
    if (cleaned.length < 2) return { ok: false, error: "Username must be 2\u201318 characters." };
    const acc = this.getActiveAccount();
    acc.username = cleaned;
    await this.persist();
    this.emit();
    return { ok: true, data: acc };
  }
  async updateSettings(patch) {
    const acc = this.getActiveAccount();
    acc.settings = { ...acc.settings, ...patch };
    await this.persist();
    this.emit();
    return { ok: true, data: acc.settings };
  }
  // --- Economy & Simulation Tick ---
  tickSimulation(nowMs) {
    const acc = this.getActiveAccount();
    let changed = false;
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
          const elapsedSec = Math.max(0, (nowMs - b.lastTickAt) / 1e3);
          if (elapsedSec >= 1) {
            const levelMult = 1 + (b.level - 1) * 0.45;
            const ratePerSec = def.produces.amountPerCycle * levelMult / def.produces.cycleSec;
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
    if (acc.trainingQueue.length > 0) {
      const remaining = [];
      for (const order of acc.trainingQueue) {
        if (nowMs >= order.completeAt) {
          acc.army[order.unitType] = (acc.army[order.unitType] || 0) + 1;
          this.incrementMission(acc, "m_train_3", 1);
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
  addXp(acc, amount) {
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
  incrementMission(acc, missionId, delta) {
    const m = acc.missions.find((x) => x.id === missionId);
    if (m && !m.claimed) {
      m.progress = Math.min(m.target, m.progress + delta);
    }
  }
  pushNotification(acc, text) {
    acc.notifications.unshift({
      id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      timestamp: Date.now(),
      read: false
    });
    if (acc.notifications.length > 25) acc.notifications.length = 25;
  }
  markNotificationsRead() {
    const acc = this.getActiveAccount();
    for (const n of acc.notifications) n.read = true;
    this.emit();
  }
  // --- Grid & Building Validation ---
  isTileUnlocked(acc, gx, gz) {
    if (gx < 0 || gz < 0 || gx >= GRID_SIZE || gz >= GRID_SIZE) return false;
    for (const zone of LAND_ZONES) {
      if (acc.unlockedZones.includes(zone.id) && gx >= zone.minX && gx <= zone.maxX && gz >= zone.minZ && gz <= zone.maxZ) {
        return true;
      }
    }
    return false;
  }
  canPlaceBuilding(acc, type, gx, gz) {
    const def = BUILDINGS[type];
    if (acc.level < def.unlockLevel) {
      return { ok: false, error: void 0, reason: `Requires Mayor Level ${def.unlockLevel}.` };
    }
    const size = def.footprint;
    for (let dx = 0; dx < size; dx++) {
      for (let dz = 0; dz < size; dz++) {
        const tx = gx + dx;
        const tz = gz + dz;
        if (!this.isTileUnlocked(acc, tx, tz)) {
          return { ok: false, reason: "Tile is outside unlocked city land." };
        }
        for (const b of acc.buildings) {
          const bSize = BUILDINGS[b.type].footprint;
          if (tx >= b.gx && tx < b.gx + bSize && tz >= b.gz && tz < b.gz + bSize) {
            return { ok: false, reason: "Tile is already occupied." };
          }
        }
      }
    }
    if (acc.resources.coins < def.cost.coins) return { ok: false, reason: "Not enough Coins." };
    if (acc.resources.materials < def.cost.materials) return { ok: false, reason: "Not enough Building Materials." };
    return { ok: true };
  }
  async placeBuilding(type, gx, gz, rotation) {
    const acc = this.getActiveAccount();
    const check = this.canPlaceBuilding(acc, type, gx, gz);
    if (!check.ok) return { ok: false, error: check.reason };
    const def = BUILDINGS[type];
    acc.resources.coins -= def.cost.coins;
    acc.resources.materials -= def.cost.materials;
    const now = Date.now();
    const buildSec = def.buildTimeSec;
    const b = {
      uid: `b_${now}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      gx,
      gz,
      rotation: (rotation % 4 + 4) % 4,
      level: 1,
      hp: def.baseHp,
      maxHp: def.baseHp,
      buildCompleteAt: buildSec > 0 ? now + buildSec * 1e3 : 0,
      buildDurationSec: buildSec,
      storedProduction: 0,
      lastTickAt: now
    };
    acc.buildings.push(b);
    recomputePopulation(acc);
    this.addXp(acc, type === "road" ? 5 : 35);
    if (type !== "road") this.incrementMission(acc, "m_build_2", 1);
    await this.persist();
    this.emit();
    return { ok: true, data: b };
  }
  async upgradeBuilding(uid) {
    const acc = this.getActiveAccount();
    const b = acc.buildings.find((x) => x.uid === uid);
    if (!b) return { ok: false, error: "Building not found." };
    const def = BUILDINGS[b.type];
    if (b.level >= def.maxLevel) return { ok: false, error: "Building is already at max level." };
    if (b.buildCompleteAt > Date.now()) return { ok: false, error: "Building is currently under construction." };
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
    b.buildCompleteAt = Date.now() + dur * 1e3;
    recomputePopulation(acc);
    this.addXp(acc, 55 * b.level);
    this.incrementMission(acc, "m_upgrade_1", 1);
    await this.persist();
    this.emit();
    return { ok: true, data: b };
  }
  async rotateBuilding(uid) {
    const acc = this.getActiveAccount();
    const b = acc.buildings.find((x) => x.uid === uid);
    if (!b) return { ok: false, error: "Building not found." };
    b.rotation = (b.rotation + 1) % 4;
    await this.persist();
    this.emit();
    return { ok: true, data: b };
  }
  async repairBuilding(uid) {
    const acc = this.getActiveAccount();
    const b = acc.buildings.find((x) => x.uid === uid);
    if (!b) return { ok: false, error: "Building not found." };
    if (b.hp >= b.maxHp) return { ok: false, error: "Building is already at full health." };
    const cost = 40;
    if (acc.resources.coins < cost) return { ok: false, error: "Need 40 Coins to repair." };
    acc.resources.coins -= cost;
    b.hp = b.maxHp;
    await this.persist();
    this.emit();
    return { ok: true, data: b };
  }
  async demolishBuilding(uid) {
    const acc = this.getActiveAccount();
    const idx = acc.buildings.findIndex((x) => x.uid === uid);
    if (idx < 0) return { ok: false, error: "Building not found." };
    const b = acc.buildings[idx];
    if (b.type === "city_hall") return { ok: false, error: "City Hall cannot be demolished." };
    const def = BUILDINGS[b.type];
    acc.resources.coins += Math.round(def.cost.coins * 0.4);
    acc.resources.materials += Math.round(def.cost.materials * 0.4);
    acc.buildings.splice(idx, 1);
    recomputePopulation(acc);
    await this.persist();
    this.emit();
    return { ok: true };
  }
  async unlockZone(zoneId) {
    const acc = this.getActiveAccount();
    const zone = LAND_ZONES.find((z) => z.id === zoneId);
    if (!zone) return { ok: false, error: "Zone not found." };
    if (acc.unlockedZones.includes(zoneId)) return { ok: false, error: "Zone already unlocked." };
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
  async collectFromBuilding(uid) {
    const acc = this.getActiveAccount();
    const b = acc.buildings.find((x) => x.uid === uid);
    if (!b) return { ok: false, error: "Building not found." };
    const def = BUILDINGS[b.type];
    if (!def.produces) return { ok: false, error: "This building does not produce resources." };
    const raw = Math.floor(b.storedProduction);
    if (raw < 1) return { ok: false, error: "Nothing ready to collect yet." };
    const bonusMult = acc.purchasedShopIds.includes("civic_overclock") ? 1.25 : 1;
    const amount = Math.round(raw * bonusMult);
    acc.resources[def.produces.resource] += amount;
    b.storedProduction = 0;
    this.addXp(acc, 10);
    this.incrementMission(acc, "m_collect_3", 1);
    await this.persist();
    this.emit();
    return { ok: true, data: { resource: def.produces.resource, amount } };
  }
  async collectAll() {
    const acc = this.getActiveAccount();
    const bonusMult = acc.purchasedShopIds.includes("civic_overclock") ? 1.25 : 1;
    const breakdown = { coins: 0, materials: 0, food: 0, energy: 0 };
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
    if (total === 0) return { ok: false, error: "No ready resources to collect yet." };
    this.addXp(acc, 18);
    this.incrementMission(acc, "m_collect_3", 1);
    await this.persist();
    this.emit();
    return { ok: true, data: { totalCollected: total, breakdown } };
  }
  // --- Army Training ---
  async trainUnit(unitType) {
    const acc = this.getActiveAccount();
    const hasBarracks = acc.buildings.some((b) => b.type === "barracks" && b.buildCompleteAt === 0);
    if (!hasBarracks) return { ok: false, error: "Build a Military Barracks first." };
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
      completeAt: startAt + def.trainTimeSec * 1e3,
      durationSec: def.trainTimeSec
    });
    await this.persist();
    this.emit();
    return { ok: true };
  }
  // --- Players Directory, Search, Visit, Coin Transfer ---
  findAnyPlayer(playerId) {
    const id = playerId.trim().toUpperCase();
    return this.db.accounts[id] ?? this.db.rivals[id] ?? null;
  }
  getDirectoryPlayers() {
    const activeId = this.db.activePlayerId;
    const all = [
      ...Object.values(this.db.rivals),
      ...Object.values(this.db.accounts).filter((a) => a.playerId !== activeId)
    ];
    return all.map((p) => {
      const towers = p.buildings.filter((b) => b.type === "defense_tower").length;
      return {
        playerId: p.playerId,
        username: p.username,
        level: p.level,
        trophies: p.trophies,
        buildingCount: p.buildings.filter((b) => b.type !== "road").length,
        defenseRating: towers * 100 + p.level * 45,
        isNpcRival: Boolean(this.db.rivals[p.playerId]),
        online: true
      };
    });
  }
  searchPlayerById(playerId) {
    const p = this.findAnyPlayer(playerId);
    if (!p) return { ok: false, error: `Player ID "${playerId.trim().toUpperCase()}" not found.` };
    const towers = p.buildings.filter((b) => b.type === "defense_tower").length;
    return {
      ok: true,
      data: {
        playerId: p.playerId,
        username: p.username,
        level: p.level,
        trophies: p.trophies,
        buildingCount: p.buildings.filter((b) => b.type !== "road").length,
        defenseRating: towers * 100 + p.level * 45,
        isNpcRival: Boolean(this.db.rivals[p.playerId]),
        online: true
      }
    };
  }
  getPlayerCitySnapshot(playerId) {
    const p = this.findAnyPlayer(playerId);
    if (!p) return { ok: false, error: "City not found." };
    return { ok: true, data: structuredClone(p) };
  }
  async transferCoins(recipientId, amountRaw, txClientKey) {
    const sender = this.getActiveAccount();
    const cleanId = recipientId.trim().toUpperCase();
    const amount = Math.floor(Number(amountRaw));
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, error: "Transfer amount must be a positive whole number." };
    }
    if (this.db.processedTxKeys.includes(txClientKey)) {
      return { ok: false, error: "Duplicate transaction blocked." };
    }
    if (cleanId === sender.playerId) {
      return { ok: false, error: "You cannot transfer coins to your own Player ID." };
    }
    const recipient = this.findAnyPlayer(cleanId);
    if (!recipient) {
      return { ok: false, error: `Recipient Player ID ${cleanId} does not exist.` };
    }
    if (sender.resources.coins < amount) {
      return { ok: false, error: `Insufficient balance. Available: ${sender.resources.coins} Coins.` };
    }
    sender.resources.coins -= amount;
    recipient.resources.coins += amount;
    this.db.processedTxKeys.push(txClientKey);
    if (this.db.processedTxKeys.length > 200) this.db.processedTxKeys.shift();
    const tx = {
      id: `TX-${Date.now().toString(36).toUpperCase()}`,
      timestamp: Date.now(),
      fromId: sender.playerId,
      fromName: sender.username,
      toId: recipient.playerId,
      toName: recipient.username,
      amount,
      note: "Player-to-Player Coin Transfer"
    };
    sender.transactions.unshift(tx);
    recipient.transactions.unshift(tx);
    if (sender.transactions.length > 40) sender.transactions.length = 40;
    if (recipient.transactions.length > 40) recipient.transactions.length = 40;
    this.incrementMission(sender, "m_transfer_coin", 1);
    this.pushNotification(sender, `Sent ${amount} Coins to ${recipient.username} (${recipient.playerId}).`);
    this.pushNotification(recipient, `Received ${amount} Coins from ${sender.username} (${sender.playerId}).`);
    await this.persist();
    this.emit();
    return { ok: true, data: tx };
  }
  // --- Missions & Shop ---
  async claimMission(missionId) {
    const acc = this.getActiveAccount();
    const m = acc.missions.find((x) => x.id === missionId);
    if (!m) return { ok: false, error: "Mission not found." };
    if (m.claimed) return { ok: false, error: "Reward already claimed." };
    if (m.progress < m.target) return { ok: false, error: "Mission is not yet complete." };
    m.claimed = true;
    acc.resources.coins += m.rewardCoins;
    acc.resources.materials += m.rewardMaterials;
    this.addXp(acc, m.rewardXp);
    await this.persist();
    this.emit();
    return { ok: true, data: { coins: m.rewardCoins, materials: m.rewardMaterials, xp: m.rewardXp } };
  }
  async buyShopItem(itemId) {
    const acc = this.getActiveAccount();
    const item = SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) return { ok: false, error: "Item not found." };
    if (item.grantUnlock && acc.purchasedShopIds.includes(item.grantUnlock)) {
      return { ok: false, error: "You already own this permanent upgrade." };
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
        const key = k;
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
  async consumeDeployedUnit(unitType) {
    const acc = this.getActiveAccount();
    if ((acc.army[unitType] || 0) <= 0) return false;
    acc.army[unitType] -= 1;
    this.emit();
    return true;
  }
  async resolveBattle(params) {
    const acc = this.getActiveAccount();
    const defender = this.findAnyPlayer(params.defenderId);
    const defenderName = defender?.username ?? "Rival City";
    const pct = Math.max(0, Math.min(100, Math.round(params.destructionPercent)));
    const victory = params.cityHallDestroyed || pct >= 50;
    const defLevel = defender?.level ?? 1;
    const rewardCoins = victory ? Math.round(280 + defLevel * 120 + pct * 3.5) : Math.round(60 + pct * 1.4);
    const rewardMaterials = victory ? Math.round(140 + defLevel * 60 + pct * 1.8) : Math.round(30 + pct * 0.8);
    const rewardXp = victory ? 140 + defLevel * 35 : 45;
    const trophiesDelta = victory ? 24 + defLevel * 4 : -10;
    acc.resources.coins += rewardCoins;
    acc.resources.materials += rewardMaterials;
    acc.trophies = Math.max(0, acc.trophies + trophiesDelta);
    if (victory) acc.battlesWon += 1;
    else acc.battlesLost += 1;
    this.addXp(acc, rewardXp);
    this.incrementMission(acc, "m_win_battle", 1);
    this.pushNotification(
      acc,
      `${victory ? "Victory" : "Defeat"} vs ${defenderName} (${pct}% destroyed): +${rewardCoins} Coins, +${rewardMaterials} Materials.`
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
      defenderName
    };
  }
};

// ../opt/pillowfort/web-kit/audio.ts
function clamp01(v) {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}
async function readSavedMute(key) {
  const val = await loadState(key, null);
  return typeof val === "boolean" ? val : null;
}
function writeSavedMute(key, muted) {
  void saveState(key, muted);
}
function createAudio(options = {}) {
  let bgmVolume = clamp01(options.bgmVolume ?? 0.5);
  let sfxVolume = clamp01(options.sfxVolume ?? 0.8);
  let muted = Boolean(options.muted ?? false);
  const muteStorageKey = options.muteStorageKey;
  const defaultSfxMinGapMs = Math.max(0, options.defaultSfxMinGapMs ?? 40);
  const now = options.now ?? (() => performance.now());
  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let sfxGain = null;
  let disposed = false;
  let muteExplicitlySet = false;
  const rawBytes = /* @__PURE__ */ new Map();
  const decoded = /* @__PURE__ */ new Map();
  const pendingLoads = /* @__PURE__ */ new Map();
  const registeredKeys = /* @__PURE__ */ new Set();
  const pendingDecodes = /* @__PURE__ */ new Map();
  const lastSfxAt = /* @__PURE__ */ new Map();
  let currentBgm = null;
  let pendingBgm = null;
  let loadingBgmKey = null;
  let bgmGeneration = 0;
  if (muteStorageKey) {
    void readSavedMute(muteStorageKey).then((saved) => {
      if (!disposed && !muteExplicitlySet && saved !== null) {
        muted = saved;
        syncGains();
      }
    });
  }
  function syncGains() {
    if (masterGain) masterGain.gain.value = muted ? 0 : 1;
    if (bgmGain) bgmGain.gain.value = bgmVolume;
    if (sfxGain) sfxGain.gain.value = sfxVolume;
  }
  function ensureContext() {
    if (disposed) return null;
    if (ctx) return ctx;
    const ctor = options.createContext ?? (() => {
      const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!AudioCtx) throw new Error("AudioContext unavailable");
      return new AudioCtx();
    });
    try {
      ctx = ctor();
      masterGain = ctx.createGain();
      bgmGain = ctx.createGain();
      sfxGain = ctx.createGain();
      bgmGain.connect(masterGain);
      sfxGain.connect(masterGain);
      masterGain.connect(ctx.destination);
      syncGains();
      return ctx;
    } catch {
      ctx = null;
      return null;
    }
  }
  async function fetchBytes(url) {
    try {
      const res = await fetch(String(url));
      if (!res.ok) return null;
      return await res.arrayBuffer();
    } catch {
      return null;
    }
  }
  async function resolveBuffer(keyOrUrl) {
    if (disposed) return null;
    const cached = decoded.get(keyOrUrl);
    if (cached) return cached;
    const inflight = pendingDecodes.get(keyOrUrl);
    if (inflight) return inflight;
    const task = (async () => {
      try {
        const pendingLoad = pendingLoads.get(keyOrUrl);
        if (pendingLoad) {
          await pendingLoad;
          if (disposed) return null;
          const afterLoad = decoded.get(keyOrUrl);
          if (afterLoad) return afterLoad;
        }
        const audioCtx = ensureContext();
        if (!audioCtx) return null;
        let bytes = rawBytes.get(keyOrUrl);
        if (!bytes) {
          if (registeredKeys.has(keyOrUrl)) return null;
          const fetched = await fetchBytes(keyOrUrl);
          if (!fetched || disposed) return null;
          bytes = fetched;
        }
        const buf = await audioCtx.decodeAudioData(bytes.slice(0));
        if (disposed) return null;
        rawBytes.delete(keyOrUrl);
        decoded.set(keyOrUrl, buf);
        return buf;
      } catch {
        rawBytes.delete(keyOrUrl);
        return null;
      } finally {
        pendingDecodes.delete(keyOrUrl);
      }
    })();
    pendingDecodes.set(keyOrUrl, task);
    return task;
  }
  function stopBgm(fadeMs = 0) {
    bgmGeneration++;
    pendingBgm = null;
    loadingBgmKey = null;
    if (!currentBgm) return;
    const active = currentBgm;
    currentBgm = null;
    try {
      if (fadeMs > 0 && ctx && active.gain.gain.linearRampToValueAtTime) {
        const t = ctx.currentTime;
        active.gain.gain.cancelScheduledValues?.(t);
        active.gain.gain.setValueAtTime?.(active.gain.gain.value, t);
        active.gain.gain.linearRampToValueAtTime(0, t + fadeMs / 1e3);
        active.source.stop(t + fadeMs / 1e3);
      } else {
        active.source.stop();
      }
    } catch {
    }
  }
  function startBgmNow(key, opts, gen) {
    loadingBgmKey = key;
    void resolveBuffer(key).then((buffer) => {
      if (gen === bgmGeneration && loadingBgmKey === key) {
        loadingBgmKey = null;
      }
      if (disposed || gen !== bgmGeneration || !buffer || !ctx || !bgmGain) {
        return;
      }
      if (ctx.state === "suspended") {
        pendingBgm = { key, opts };
        return;
      }
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      const targetVol = clamp01(opts.volume ?? 1);
      source.buffer = buffer;
      source.loop = opts.loop ?? true;
      source.connect(gain);
      gain.connect(bgmGain);
      const fadeMs = Math.max(0, opts.fadeMs ?? 0);
      if (fadeMs > 0 && gain.gain.linearRampToValueAtTime) {
        const t = ctx.currentTime;
        gain.gain.setValueAtTime?.(0, t);
        gain.gain.linearRampToValueAtTime(targetVol, t + fadeMs / 1e3);
      } else {
        gain.gain.value = targetVol;
      }
      source.onended = () => {
        if (currentBgm?.source === source) {
          currentBgm = null;
        }
      };
      source.start();
      currentBgm = { key, source, gain };
    });
  }
  function playBgm(keyOrUrl, opts = {}) {
    if (disposed) return;
    if (currentBgm?.key === keyOrUrl || loadingBgmKey === keyOrUrl) return;
    stopBgm(opts.fadeMs ?? 0);
    const gen = ++bgmGeneration;
    const audioCtx = ensureContext();
    if (!audioCtx || audioCtx.state === "suspended") {
      pendingBgm = { key: keyOrUrl, opts };
      return;
    }
    startBgmNow(keyOrUrl, opts, gen);
  }
  async function unlock() {
    if (disposed) return;
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    if (audioCtx.state === "suspended") {
      try {
        await audioCtx.resume();
      } catch {
        return;
      }
    }
    if (audioCtx.state === "running") {
      abort.abort();
      if (pendingBgm && !disposed) {
        const { key, opts } = pendingBgm;
        pendingBgm = null;
        startBgmNow(key, opts, bgmGeneration);
      }
    }
  }
  const abort = new AbortController();
  const win = globalThis.window;
  if (win?.addEventListener) {
    const onGesture = () => {
      void unlock();
    };
    win.addEventListener("pointerdown", onGesture, { signal: abort.signal });
    win.addEventListener("keydown", onGesture, { signal: abort.signal });
  }
  return {
    get context() {
      return ctx;
    },
    get bgmGain() {
      return bgmGain;
    },
    get sfxGain() {
      return sfxGain;
    },
    unlock,
    async load(tracks) {
      if (disposed) return { loaded: [], failed: Object.keys(tracks) };
      const loaded = [];
      const failed = [];
      await Promise.all(
        Object.entries(tracks).map(([key, url]) => {
          registeredKeys.add(key);
          const task = (async () => {
            const bytes = await fetchBytes(url);
            if (!bytes || disposed) {
              failed.push(key);
              return;
            }
            if (ctx) {
              try {
                const buf = await ctx.decodeAudioData(bytes.slice(0));
                if (disposed) {
                  failed.push(key);
                  return;
                }
                decoded.set(key, buf);
                loaded.push(key);
                return;
              } catch {
                failed.push(key);
                return;
              }
            }
            rawBytes.set(key, bytes);
            loaded.push(key);
          })();
          const tracked = task.finally(() => {
            if (pendingLoads.get(key) === tracked) {
              pendingLoads.delete(key);
            }
          });
          pendingLoads.set(key, tracked);
          return tracked;
        })
      );
      return { loaded, failed };
    },
    playBgm,
    stopBgm,
    playSfx(keyOrUrl, opts = {}) {
      if (disposed || muted) return;
      const audioCtx = ensureContext();
      if (!audioCtx || audioCtx.state === "suspended" || !sfxGain) return;
      const minGap = opts.minGapMs ?? defaultSfxMinGapMs;
      const t = now();
      const prev = lastSfxAt.get(keyOrUrl);
      if (minGap > 0 && prev !== void 0 && t - prev < minGap) return;
      lastSfxAt.set(keyOrUrl, t);
      void resolveBuffer(keyOrUrl).then((buffer) => {
        if (disposed || muted || !buffer || !ctx || !sfxGain) return;
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = buffer;
        const baseRate = opts.rate ?? 1;
        const jitter = opts.jitter ?? 0;
        if (source.playbackRate) {
          source.playbackRate.value = jitter > 0 ? Math.max(0.25, baseRate + (Math.random() * 2 - 1) * jitter) : baseRate;
        }
        gain.gain.value = clamp01(opts.volume ?? 1);
        source.connect(gain);
        gain.connect(sfxGain);
        source.start();
      });
    },
    setMuted(next) {
      muteExplicitlySet = true;
      muted = Boolean(next);
      syncGains();
      if (muteStorageKey) writeSavedMute(muteStorageKey, muted);
    },
    toggleMute() {
      muteExplicitlySet = true;
      muted = !muted;
      syncGains();
      if (muteStorageKey) writeSavedMute(muteStorageKey, muted);
      return muted;
    },
    isMuted: () => muted,
    setBgmVolume(volume) {
      bgmVolume = clamp01(volume);
      syncGains();
    },
    setSfxVolume(volume) {
      sfxVolume = clamp01(volume);
      syncGains();
    },
    dispose() {
      disposed = true;
      stopBgm();
      abort.abort();
      const toClose = ctx;
      ctx = null;
      masterGain = null;
      bgmGain = null;
      sfxGain = null;
      void toClose?.close?.().catch(() => {
      });
    }
  };
}

// src/audio/SoundEngine.ts
var SoundEngine = class {
  audio;
  currentBgm = null;
  unlocked = false;
  loaded = false;
  constructor() {
    this.audio = createAudio({
      bgmVolume: 0.45,
      sfxVolume: 0.75,
      defaultSfxMinGapMs: 55,
      muteStorageKey: "my_city_muted"
    });
  }
  async preload() {
    if (this.loaded) return;
    this.loaded = true;
    await this.audio.load({
      bgm_city: "assets/audio/bgm_city.mp3",
      bgm_battle: "assets/audio/bgm_battle.mp3",
      click: "assets/audio/click.wav",
      place: "assets/audio/place.wav",
      upgrade: "assets/audio/upgrade.wav",
      collect: "assets/audio/collect.wav",
      train: "assets/audio/train.wav",
      cannon: "assets/audio/cannon.wav",
      hit: "assets/audio/hit.wav",
      explode: "assets/audio/explode.wav",
      victory: "assets/audio/victory.wav",
      defeat: "assets/audio/defeat.wav",
      coin_transfer: "assets/audio/coin_transfer.wav"
    });
  }
  unlockAndStart(mode = "city") {
    this.audio.unlock();
    this.unlocked = true;
    this.playBgm(mode);
  }
  playBgm(mode) {
    if (!this.unlocked) return;
    if (this.currentBgm === mode) return;
    this.currentBgm = mode;
    this.audio.playBgm(mode === "battle" ? "bgm_battle" : "bgm_city", {
      loop: true,
      fadeMs: 450
    });
  }
  playSfx(key, rate = 1) {
    if (!this.unlocked) return;
    this.audio.playSfx(key, {
      rate,
      jitter: key === "cannon" || key === "hit" ? 0.1 : 0.04,
      minGapMs: key === "hit" || key === "cannon" ? 85 : 40
    });
  }
  applySettings(settings) {
    this.audio.setBgmVolume(settings.musicVolume);
    this.audio.setSfxVolume(settings.sfxVolume);
    this.audio.setMuted(settings.muted);
  }
  toggleMute() {
    return this.audio.toggleMute();
  }
  isMuted() {
    return this.audio.isMuted();
  }
  dispose() {
    this.audio.dispose();
  }
};

// src/battle/BattleSystem.ts
var BATTLE_DURATION_SEC = 90;
var BattleSystem = class {
  constructor(backend, scene, sound) {
    this.backend = backend;
    this.scene = scene;
    this.sound = sound;
  }
  backend;
  scene;
  sound;
  active = false;
  defenderCity = null;
  battleBuildings = [];
  soldiers = [];
  towers = [];
  timeRemaining = BATTLE_DURATION_SEC;
  elapsed = 0;
  selectedUnit = "infantry";
  totalTargetableCount = 1;
  destroyedCount = 0;
  cityHallDestroyed = false;
  resolving = false;
  onBattleEnd = null;
  onHudUpdate = null;
  isActive() {
    return this.active;
  }
  getSelectedUnit() {
    return this.selectedUnit;
  }
  setSelectedUnit(u) {
    this.selectedUnit = u;
    this.emitHud();
  }
  getActiveSoldiersVisuals() {
    return this.soldiers.map((s) => s.visual);
  }
  getBattleBuildings() {
    return this.battleBuildings;
  }
  getSnapshot() {
    const acc = this.backend.getActiveAccount();
    return {
      active: this.active,
      defenderId: this.defenderCity?.playerId ?? "",
      defenderName: this.defenderCity?.username ?? "",
      attackerName: acc.username,
      timeRemainingSec: Math.max(0, this.timeRemaining),
      elapsedSec: this.elapsed,
      destructionPercent: Math.round(this.destroyedCount / Math.max(1, this.totalTargetableCount) * 100),
      cityHallDestroyed: this.cityHallDestroyed,
      selectedUnit: this.selectedUnit,
      soldiers: this.soldiers.map((s) => ({ x: s.x, z: s.z, unitType: s.unitType }))
    };
  }
  startBattle(defenderSnapshot) {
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
    const targetables = this.battleBuildings.filter((b) => b.type !== "road");
    this.totalTargetableCount = Math.max(1, targetables.length);
    for (const b of this.battleBuildings) {
      const def = BUILDINGS[b.type];
      if (b.type === "defense_tower" && def.defenseRange && def.defenseDps) {
        const pos = this.scene.gridToWorld(b.gx, b.gz, def.footprint);
        this.towers.push({
          uid: b.uid,
          x: pos.x,
          z: pos.z,
          range: def.defenseRange,
          dps: def.defenseDps * (1 + (b.level - 1) * 0.25),
          cooldown: 0.4
        });
      }
    }
    this.scene.clearAllSoldiers();
    this.scene.syncUnlockedZones(["center", "north", "south", "east", "west"]);
    this.scene.syncBuildings(this.battleBuildings, null);
    this.scene.setBattleDeployRingVisible(true);
    this.sound.playBgm("battle");
    this.emitHud();
  }
  async deployUnitAt(wx, wz, unitOverride) {
    if (!this.active || this.resolving) return false;
    const uType = unitOverride ?? this.selectedUnit;
    const consumed = await this.backend.consumeDeployedUnit(uType);
    if (!consumed) return false;
    const half = GRID_SIZE * TILE_SIZE * 0.5 - 1.1;
    let sx = Math.max(-half, Math.min(half, wx));
    let sz = Math.max(-half, Math.min(half, wz));
    const inner = half - 2.6;
    if (Math.abs(sx) < inner && Math.abs(sz) < inner) {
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
      visual: vis
    });
    this.scene.spawnBurst(sx, 0.5, sz, 3718648, 6);
    this.sound.playSfx("train");
    this.emitHud();
    return true;
  }
  async deploySquadWave() {
    if (!this.active) return 0;
    const acc = this.backend.getActiveAccount();
    let deployed = 0;
    const half = GRID_SIZE * TILE_SIZE * 0.5 - 1.2;
    const order = ["tank", "infantry", "drone"];
    for (const u of order) {
      const avail = acc.army[u] || 0;
      const toSend = Math.min(avail, u === "infantry" ? 3 : 2);
      for (let i = 0; i < toSend; i++) {
        const angle = deployed / 7 * Math.PI * 2;
        const sx = Math.cos(angle) * half;
        const sz = Math.sin(angle) * half;
        const ok = await this.deployUnitAt(sx, sz, u);
        if (ok) deployed++;
      }
    }
    return deployed;
  }
  update(dt) {
    if (!this.active || this.resolving) return;
    this.elapsed += dt;
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    for (const s of this.soldiers) {
      if (s.hp <= 0) continue;
      const target = this.pickTargetBuilding(s);
      if (!target) continue;
      const def = BUILDINGS[target.type];
      const tPos = this.scene.gridToWorld(target.gx, target.gz, def.footprint);
      const dx = tPos.x - s.x;
      const dz = tPos.z - s.z;
      const dist = Math.hypot(dx, dz);
      s.visual.group.rotation.y = Math.atan2(dx, dz) + Math.PI;
      s.visual.bobPhase += dt * (s.unitType === "drone" ? 6 : 9);
      if (dist > s.range) {
        const step = Math.min(dist - s.range * 0.85, s.speed * dt);
        s.x += dx / dist * step;
        s.z += dz / dist * step;
        const baseY = s.unitType === "drone" ? 1.35 : 0.02;
        const bob = Math.abs(Math.sin(s.visual.bobPhase)) * (s.unitType === "tank" ? 0.03 : 0.12);
        s.visual.group.position.set(s.x, baseY + bob, s.z);
        s.visual.x = s.x;
        s.visual.z = s.z;
      } else {
        s.attackCooldown -= dt;
        if (s.attackCooldown <= 0) {
          s.attackCooldown = s.unitType === "tank" ? 1.15 : 0.65;
          const dmg = s.dps * s.attackCooldown;
          target.hp = Math.max(0, target.hp - dmg);
          const color = s.unitType === "drone" ? 3718648 : s.unitType === "tank" ? 16347926 : 16638023;
          this.scene.spawnProjectile(
            s.x,
            s.unitType === "drone" ? 1.4 : 0.75,
            s.z,
            tPos.x,
            1.1,
            tPos.z,
            color
          );
          this.scene.spawnBurst(tPos.x, 1, tPos.z, color, 4);
          this.sound.playSfx(s.unitType === "tank" ? "cannon" : "hit");
          if (target.hp <= 0) {
            this.handleBuildingDestroyed(target, tPos.x, tPos.z);
          }
        }
      }
      s.visual.hp = s.hp;
    }
    for (const tw of this.towers) {
      const b = this.battleBuildings.find((x) => x.uid === tw.uid);
      if (!b || b.hp <= 0) continue;
      let nearest = null;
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
          this.scene.spawnProjectile(tw.x, 1.7, tw.z, nearest.x, 0.7, nearest.z, 15680580);
          this.sound.playSfx("cannon", 1.18);
          if (nearest.hp <= 0) {
            this.scene.spawnBurst(nearest.x, 0.5, nearest.z, 15680580, 10);
            this.scene.removeSoldierVisual(nearest.visual);
          }
        }
      }
    }
    this.soldiers = this.soldiers.filter((s) => s.hp > 0);
    this.scene.syncBuildings(this.battleBuildings, null);
    this.emitHud();
    if (this.cityHallDestroyed || this.timeRemaining <= 0) {
      void this.finishBattle();
    }
  }
  pickTargetBuilding(s) {
    const alive = this.battleBuildings.filter((b) => b.type !== "road" && b.hp > 0);
    if (alive.length === 0) return null;
    let pool = alive;
    if (s.prefersDefense) {
      const defs = alive.filter((b) => b.type === "defense_tower");
      if (defs.length > 0) pool = defs;
    }
    let best = null;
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
  handleBuildingDestroyed(b, wx, wz) {
    this.destroyedCount += 1;
    this.scene.spawnBurst(wx, 1.2, wz, 16347926, 18);
    this.sound.playSfx("explode");
    if (b.type === "city_hall") {
      this.cityHallDestroyed = true;
    }
  }
  async retreat() {
    if (!this.active || this.resolving) return;
    await this.finishBattle();
  }
  async finishBattle() {
    if (this.resolving || !this.defenderCity) return;
    this.resolving = true;
    this.active = false;
    this.scene.setBattleDeployRingVisible(false);
    this.scene.clearAllSoldiers();
    this.soldiers = [];
    const pct = Math.round(this.destroyedCount / Math.max(1, this.totalTargetableCount) * 100);
    const result = await this.backend.resolveBattle({
      defenderId: this.defenderCity.playerId,
      destructionPercent: pct,
      cityHallDestroyed: this.cityHallDestroyed,
      durationElapsedSec: this.elapsed
    });
    this.sound.playSfx(result.victory ? "victory" : "defeat");
    this.sound.playBgm("city");
    this.onBattleEnd?.(result);
  }
  emitHud() {
    this.onHudUpdate?.(this.getSnapshot());
  }
};

// src/ui/GameUI.ts
var GameUI = class {
  constructor(backend, sound, cb) {
    this.backend = backend;
    this.sound = sound;
    this.cb = cb;
    this.bindStaticEvents();
    this.updateDeviceControlCopy();
  }
  backend;
  sound;
  cb;
  activeModal = null;
  buildCategory = "all";
  playersTab = "directory";
  transferTarget = null;
  searchResult = null;
  searchError = "";
  // Cached DOM refs
  titleScreen = document.getElementById("title-screen");
  btnStart = document.getElementById("btn-start");
  titleAccChip = document.getElementById("title-account-chip");
  hudRoot = document.getElementById("hud-root");
  hudLevel = document.getElementById("hud-level");
  hudUsername = document.getElementById("hud-username");
  hudPlayerId = document.getElementById("hud-player-id");
  resCoins = document.getElementById("res-coins");
  resMaterials = document.getElementById("res-materials");
  resFood = document.getElementById("res-food");
  resEnergy = document.getElementById("res-energy");
  resPopulation = document.getElementById("res-population");
  notifDot = document.getElementById("notif-dot");
  btnMute = document.getElementById("btn-mute");
  contextBanner = document.getElementById("context-banner");
  inspectorEl = document.getElementById("building-inspector");
  toastStack = document.getElementById("toast-stack");
  hudNav = document.getElementById("hud-nav");
  modalBackdrop = document.getElementById("modal-backdrop");
  modalTitle = document.getElementById("modal-title");
  modalBody = document.getElementById("modal-body");
  battleHud = document.getElementById("battle-hud");
  minimapPanel = document.getElementById("minimap-panel");
  minimapTitle = document.getElementById("minimap-title");
  updateDeviceControlCopy() {
    const hint = document.getElementById("title-controls-hint");
    if (!hint) return;
    const isTouch = window.matchMedia?.("(pointer: coarse)").matches;
    hint.textContent = isTouch ? "Drag to rotate \u2022 Pinch to zoom \u2022 Two-finger drag to pan \u2022 Tap buildings to manage" : "Drag to rotate \u2022 Right-drag to pan \u2022 Scroll to zoom \u2022 Click buildings to manage";
  }
  bindStaticEvents() {
    this.btnStart.addEventListener("click", () => {
      if (this.btnStart.disabled) return;
      this.cb.onStartGame();
    });
    document.getElementById("btn-profile-pill")?.addEventListener("click", () => {
      this.sound.playSfx("click");
      this.openModal("profile");
    });
    document.getElementById("btn-collect-all")?.addEventListener("click", async () => {
      const res = await this.backend.collectAll();
      if (res.ok && res.data) {
        this.sound.playSfx("collect");
        this.toast(`Collected ${res.data.totalCollected} total resources!`, "success");
      } else {
        this.toast(res.error ?? "Nothing ready yet.", "warn");
      }
    });
    document.getElementById("btn-notifications")?.addEventListener("click", () => {
      this.sound.playSfx("click");
      this.backend.markNotificationsRead();
      this.openModal("notifications");
    });
    this.btnMute.addEventListener("click", async () => {
      const muted = this.sound.toggleMute();
      this.btnMute.textContent = muted ? "\u{1F507}" : "\u{1F50A}";
      await this.backend.updateSettings({ muted });
    });
    document.getElementById("btn-settings-top")?.addEventListener("click", () => {
      this.sound.playSfx("click");
      this.openModal("settings");
    });
    document.getElementById("btn-minimap-toggle")?.addEventListener("click", (e) => {
      const collapsed = this.minimapPanel.classList.toggle("collapsed");
      e.currentTarget.textContent = collapsed ? "+" : "\u2212";
    });
    this.hudNav.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.sound.playSfx("click");
        const nav = btn.dataset.nav ?? "city";
        if (nav === "city") {
          this.closeModal();
          this.cb.onCancelPlacement();
          this.cb.onReturnHome();
        } else {
          this.openModal(nav);
        }
      });
    });
    document.getElementById("modal-close")?.addEventListener("click", () => {
      this.sound.playSfx("click");
      this.closeModal();
    });
    this.modalBackdrop.addEventListener("click", (e) => {
      if (e.target === this.modalBackdrop) this.closeModal();
    });
    document.getElementById("btn-deploy-wave")?.addEventListener("click", () => {
      this.cb.onDeployWave();
    });
    document.getElementById("btn-retreat")?.addEventListener("click", () => {
      this.sound.playSfx("click");
      this.cb.onRetreatBattle();
    });
  }
  setReadyToStart(acc) {
    this.titleAccChip.textContent = `Mayor ${acc.username} \u2022 ${acc.playerId} \u2022 LV ${acc.level}`;
    this.btnStart.disabled = false;
    this.btnStart.dataset.gate = "ready";
    this.btnStart.textContent = "ENTER MY CITY";
  }
  showGameplay() {
    this.titleScreen.classList.add("hidden");
    this.hudRoot.classList.remove("hidden");
    this.refreshHud();
  }
  showTitle(acc) {
    this.closeModal();
    this.hudRoot.classList.add("hidden");
    this.titleScreen.classList.remove("hidden");
    this.setReadyToStart(acc);
  }
  toast(message, kind = "info") {
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = message;
    this.toastStack.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }
  refreshHud() {
    const acc = this.backend.getActiveAccount();
    this.hudLevel.textContent = `LV ${acc.level}`;
    this.hudUsername.textContent = acc.username;
    this.hudPlayerId.textContent = acc.playerId;
    this.resCoins.textContent = Math.floor(acc.resources.coins).toLocaleString();
    this.resMaterials.textContent = Math.floor(acc.resources.materials).toLocaleString();
    this.resFood.textContent = Math.floor(acc.resources.food).toLocaleString();
    this.resEnergy.textContent = Math.floor(acc.resources.energy).toLocaleString();
    this.resPopulation.textContent = `${acc.resources.population}/${acc.resources.populationCap}`;
    this.btnMute.textContent = acc.settings.muted ? "\u{1F507}" : "\u{1F50A}";
    const unread = acc.notifications.filter((n) => !n.read).length;
    if (unread > 0) {
      this.notifDot.textContent = String(unread);
      this.notifDot.classList.remove("hidden");
    } else {
      this.notifDot.classList.add("hidden");
    }
    if (this.activeModal) {
      this.renderModalContent(this.activeModal);
    }
  }
  setContextBanner(html, bindFn) {
    if (!html) {
      this.contextBanner.classList.add("hidden");
      this.contextBanner.innerHTML = "";
      return;
    }
    this.contextBanner.innerHTML = html;
    this.contextBanner.classList.remove("hidden");
    bindFn?.(this.contextBanner);
  }
  showBuildingInspector(building, isHomeCity) {
    if (!building) {
      this.inspectorEl.classList.add("hidden");
      this.inspectorEl.innerHTML = "";
      return;
    }
    const def = BUILDINGS[building.type];
    const now = Date.now();
    const underConst = building.buildCompleteAt > now;
    const remSec = underConst ? Math.ceil((building.buildCompleteAt - now) / 1e3) : 0;
    const upgCost = getUpgradeCost(building.type, building.level);
    const canUpgrade = isHomeCity && !underConst && building.level < def.maxLevel;
    const readyAmt = Math.floor(building.storedProduction);
    this.inspectorEl.innerHTML = `
      <div class="insp-head">
        <div>
          <div class="insp-title">${def.name}</div>
          <span class="insp-badge">Level ${building.level}/${def.maxLevel}</span>
        </div>
        <button class="modal-close" id="insp-close" style="width:32px;height:32px;font-size:14px">\u2715</button>
      </div>
      <div class="insp-stats">
        <div>\u2764\uFE0F HP: ${Math.round(building.hp)}/${building.maxHp}</div>
        <div>\u{1F4D0} Size: ${def.footprint}\xD7${def.footprint}</div>
        ${def.produces ? `<div>\u{1F4E6} Ready: +${readyAmt} ${def.produces.resource}</div>` : "<div>\u{1F6E1}\uFE0F Utility / Defense</div>"}
        <div>${underConst ? `\u{1F528} Building (${remSec}s)` : "\u2705 Operational"}</div>
      </div>
      <div class="insp-actions">
        ${isHomeCity && def.produces && readyAmt >= 1 ? `<button class="btn-success" id="insp-collect">Collect +${readyAmt}</button>` : ""}
        ${canUpgrade ? `<button class="btn-primary" id="insp-upgrade">Upgrade (\u{1FA99}${upgCost.coins} \u{1F9F1}${upgCost.materials})</button>` : ""}
        ${isHomeCity && building.hp < building.maxHp ? `<button class="btn-secondary" id="insp-repair">Repair (\u{1FA99}40)</button>` : ""}
        ${isHomeCity ? `<button class="btn-secondary" id="insp-rotate">Rotate</button>` : ""}
        ${isHomeCity && building.type !== "city_hall" ? `<button class="btn-danger" id="insp-demolish">Demolish</button>` : ""}
      </div>
    `;
    this.inspectorEl.classList.remove("hidden");
    this.inspectorEl.querySelector("#insp-close")?.addEventListener("click", () => this.cb.onSelectBuilding(null));
    this.inspectorEl.querySelector("#insp-collect")?.addEventListener("click", async () => {
      const r = await this.backend.collectFromBuilding(building.uid);
      if (r.ok && r.data) {
        this.sound.playSfx("collect");
        this.toast(`Collected +${r.data.amount} ${r.data.resource}!`, "success");
      }
    });
    this.inspectorEl.querySelector("#insp-upgrade")?.addEventListener("click", async () => {
      const r = await this.backend.upgradeBuilding(building.uid);
      if (r.ok) {
        this.sound.playSfx("upgrade");
        this.toast(`Upgrading ${def.name} to Level ${building.level}!`, "success");
      } else {
        this.toast(r.error ?? "Upgrade failed.", "error");
      }
    });
    this.inspectorEl.querySelector("#insp-repair")?.addEventListener("click", async () => {
      const r = await this.backend.repairBuilding(building.uid);
      if (r.ok) {
        this.sound.playSfx("place");
        this.toast(`${def.name} repaired to 100%!`, "success");
      } else {
        this.toast(r.error ?? "Repair failed.", "error");
      }
    });
    this.inspectorEl.querySelector("#insp-rotate")?.addEventListener("click", async () => {
      await this.backend.rotateBuilding(building.uid);
      this.sound.playSfx("click");
    });
    this.inspectorEl.querySelector("#insp-demolish")?.addEventListener("click", async () => {
      const r = await this.backend.demolishBuilding(building.uid);
      if (r.ok) {
        this.sound.playSfx("explode");
        this.cb.onSelectBuilding(null);
        this.toast(`Demolished ${def.name} (40% resources refunded).`, "warn");
      }
    });
  }
  // --- Battle HUD ---
  setBattleModeVisible(active) {
    this.battleHud.classList.toggle("hidden", !active);
    this.hudNav.classList.toggle("hidden", active);
    document.querySelector(".hud-top")?.classList.toggle("hidden", active);
    this.minimapTitle.textContent = active ? "BATTLE RADAR" : "CITY MAP";
    if (active) {
      this.closeModal();
      this.showBuildingInspector(null, false);
    }
  }
  updateBattleHud(snap) {
    const acc = this.backend.getActiveAccount();
    document.getElementById("battle-attacker-name").textContent = snap.attackerName;
    document.getElementById("battle-defender-name").textContent = snap.defenderName;
    const secs = Math.ceil(snap.timeRemainingSec);
    const mm = String(Math.floor(secs / 60)).padStart(2, "0");
    const ss = String(secs % 60).padStart(2, "0");
    document.getElementById("battle-timer").textContent = `${mm}:${ss}`;
    document.getElementById("battle-progress-bar").style.width = `${snap.destructionPercent}%`;
    document.getElementById("battle-progress-text").textContent = `${snap.destructionPercent}% Destroyed \u2022 Active Troops: ${snap.soldiers.length} \u2022 Tap green border to deploy`;
    const cardsEl = document.getElementById("battle-troop-cards");
    cardsEl.innerHTML = Object.keys(UNITS).map((uId) => {
      const u = UNITS[uId];
      const count = acc.army[uId] || 0;
      const sel = snap.selectedUnit === uId ? "selected" : "";
      return `<button class="troop-select-btn ${sel}" data-unit="${uId}">
          <span>${u.icon}</span>
          <span><strong>${u.name}</strong><br/><small>Ready: ${count}</small></span>
        </button>`;
    }).join("");
    cardsEl.querySelectorAll("[data-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.cb.onSelectBattleUnit(btn.dataset.unit);
      });
    });
  }
  showBattleResultModal(result) {
    this.activeModal = "battle_result";
    this.modalTitle.textContent = result.victory ? "\u{1F3C6} VICTORY!" : "\u{1F6E1}\uFE0F BATTLE ENDED";
    this.modalBody.innerHTML = `
      <div class="panel-box" style="text-align:center">
        <div style="font-size:18px;font-weight:700;color:${result.victory ? "#86efac" : "#fca5a5"}">
          ${result.victory ? `You conquered ${result.defenderName}'s stronghold!` : `Raid against ${result.defenderName} ended.`}
        </div>
        <div class="stat-grid">
          <div class="stat-tile"><strong>${result.destructionPercent}%</strong><span>Destruction</span></div>
          <div class="stat-tile"><strong>${result.cityHallDestroyed ? "YES" : "NO"}</strong><span>City Hall Down</span></div>
          <div class="stat-tile"><strong>${result.durationElapsedSec}s</strong><span>Battle Time</span></div>
          <div class="stat-tile"><strong>${result.trophiesDelta >= 0 ? "+" : ""}${result.trophiesDelta}</strong><span>Trophies</span></div>
        </div>
        <div class="panel-box">
          <strong>Validated Battle Rewards</strong>
          <div class="cost-row" style="justify-content:center;font-size:16px">
            <span>\u{1FA99} +${result.rewardCoins} Coins</span>
            <span>\u{1F9F1} +${result.rewardMaterials} Materials</span>
            <span>\u2B50 +${result.rewardXp} XP</span>
          </div>
        </div>
        <button class="btn-primary" id="btn-battle-done">Return to My City</button>
      </div>
    `;
    this.modalBackdrop.classList.remove("hidden");
    this.modalBody.querySelector("#btn-battle-done")?.addEventListener("click", () => {
      this.closeModal();
      this.cb.onReturnHome();
    });
  }
  // --- Modal Navigation ---
  openModal(name) {
    this.activeModal = name;
    this.modalBackdrop.classList.remove("hidden");
    this.hudNav.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.nav === name);
    });
    this.renderModalContent(name);
  }
  closeModal() {
    this.activeModal = null;
    this.modalBackdrop.classList.add("hidden");
    this.hudNav.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.nav === "city");
    });
  }
  renderModalContent(name) {
    switch (name) {
      case "build":
        this.renderBuildModal();
        break;
      case "army":
        this.renderArmyModal();
        break;
      case "missions":
        this.renderMissionsModal();
        break;
      case "shop":
        this.renderShopModal();
        break;
      case "players":
        this.renderPlayersModal();
        break;
      case "profile":
        this.renderProfileModal();
        break;
      case "settings":
        this.renderSettingsModal();
        break;
      case "notifications":
        this.renderNotificationsModal();
        break;
    }
  }
  renderBuildModal() {
    this.modalTitle.textContent = "\u{1F3D7}\uFE0F City Construction & Expansion";
    const acc = this.backend.getActiveAccount();
    const tabs = [
      { id: "all", label: "All" },
      { id: "residential", label: "Residential" },
      { id: "commercial", label: "Commercial" },
      { id: "industrial", label: "Industrial" },
      { id: "military", label: "Military" },
      { id: "defensive", label: "Defensive" },
      { id: "special", label: "Special" },
      { id: "land", label: "Expand Land" }
    ];
    const tabHtml = `<div class="tab-row">${tabs.map((t) => `<button class="tab-btn ${this.buildCategory === t.id ? "active" : ""}" data-bcat="${t.id}">${t.label}</button>`).join("")}</div>`;
    let bodyHtml = "";
    if (this.buildCategory === "land") {
      bodyHtml = `<div class="card-grid">${LAND_ZONES.map((z) => {
        const owned = acc.unlockedZones.includes(z.id);
        return `<div class="item-card">
          <div class="item-card-head"><span class="item-card-title">${z.name}</span><span>${owned ? "\u2705 Unlocked" : "\u{1F512} Locked"}</span></div>
          <div class="item-card-sub">Expands your buildable 3D city grid with new districts.</div>
          <div class="cost-row">${owned ? "Territory active" : `<span>\u{1FA99} ${z.costCoins}</span><span>\u{1F9F1} ${z.costMaterials}</span>`}</div>
          ${owned ? "" : `<button class="btn-primary" data-unlock-zone="${z.id}">Unlock Land</button>`}
        </div>`;
      }).join("")}</div>`;
    } else {
      const items = Object.values(BUILDINGS).filter(
        (b) => b.id !== "city_hall" && (this.buildCategory === "all" || b.category === this.buildCategory)
      );
      bodyHtml = `<div class="card-grid">${items.map((b) => {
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
                <span>\u{1FA99} ${b.cost.coins}</span>
                <span>\u{1F9F1} ${b.cost.materials}</span>
                <span>\u23F1\uFE0F ${b.buildTimeSec}s</span>
              </div>
              <button class="btn-primary" style="width:100%;margin-top:8px" data-place-type="${b.id}" ${locked ? "disabled" : ""}>
                ${locked ? `Requires LV ${b.unlockLevel}` : "Place in 3D City"}
              </button>
            </div>
          </div>`;
      }).join("")}</div>`;
    }
    this.modalBody.innerHTML = tabHtml + bodyHtml;
    this.modalBody.querySelectorAll("[data-bcat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.buildCategory = btn.dataset.bcat;
        this.renderBuildModal();
      });
    });
    this.modalBody.querySelectorAll("[data-place-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const type = btn.dataset.placeType;
        this.sound.playSfx("click");
        this.closeModal();
        this.cb.onBeginPlacement(type);
      });
    });
    this.modalBody.querySelectorAll("[data-unlock-zone]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await this.backend.unlockZone(btn.dataset.unlockZone);
        if (res.ok) {
          this.sound.playSfx("upgrade");
          this.toast(`Unlocked ${res.data}!`, "success");
        } else {
          this.toast(res.error ?? "Cannot unlock land.", "error");
        }
      });
    });
  }
  renderArmyModal() {
    this.modalTitle.textContent = "\u2694\uFE0F Army & Battle Command";
    const acc = this.backend.getActiveAccount();
    const rivals = this.backend.getDirectoryPlayers();
    const now = Date.now();
    const queueHtml = acc.trainingQueue.length === 0 ? '<span class="item-card-sub">No soldiers currently training.</span>' : acc.trainingQueue.map((q) => {
      const rem = Math.max(1, Math.ceil((q.completeAt - now) / 1e3));
      return `<span class="insp-badge">${UNITS[q.unitType].icon} ${UNITS[q.unitType].name} (${rem}s)</span>`;
    }).join(" ");
    this.modalBody.innerHTML = `
      <div class="panel-box">
        <div class="item-card-head">
          <strong>Standing Army Ready for Deployment</strong>
          <button class="btn-danger" id="btn-quick-raid">Launch 3D Raid \u2694\uFE0F</button>
        </div>
        <div class="stat-grid">
          <div class="stat-tile"><strong>${acc.army.infantry}</strong><span>\u{1FA96} Rifle Troopers</span></div>
          <div class="stat-tile"><strong>${acc.army.tank}</strong><span>\u{1F69C} Armored Tanks</span></div>
          <div class="stat-tile"><strong>${acc.army.drone}</strong><span>\u{1F6F8} Strike Drones</span></div>
        </div>
        <div><strong>Training Queue:</strong> ${queueHtml}</div>
      </div>
      <div class="card-grid">
        ${Object.values(UNITS).map(
      (u) => `<div class="item-card">
          <div>
            <div class="item-card-head"><span class="item-card-title">${u.icon} ${u.name}</span><span class="insp-badge">HP ${u.hp}</span></div>
            <p class="item-card-sub">${u.description}</p>
          </div>
          <div>
            <div class="cost-row">
              <span>\u{1FA99} ${u.cost.coins}</span>
              ${u.cost.materials ? `<span>\u{1F9F1} ${u.cost.materials}</span>` : ""}
              ${u.cost.food ? `<span>\u{1F33E} ${u.cost.food}</span>` : ""}
              ${u.cost.energy ? `<span>\u26A1 ${u.cost.energy}</span>` : ""}
              <span>\u23F1\uFE0F ${u.trainTimeSec}s</span>
            </div>
            <button class="btn-success" style="width:100%;margin-top:8px" data-train-unit="${u.id}">Train ${u.name}</button>
          </div>
        </div>`
    ).join("")}
      </div>
    `;
    this.modalBody.querySelector("#btn-quick-raid")?.addEventListener("click", () => {
      const total = acc.army.infantry + acc.army.tank + acc.army.drone;
      if (total <= 0) {
        this.toast("Train at least 1 soldier before launching a raid!", "warn");
        return;
      }
      if (rivals.length > 0) {
        this.closeModal();
        this.cb.onStartBattle(rivals[0].playerId);
      }
    });
    this.modalBody.querySelectorAll("[data-train-unit]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await this.backend.trainUnit(btn.dataset.trainUnit);
        if (res.ok) {
          this.sound.playSfx("train");
          this.toast("Unit queued in Barracks!", "success");
        } else {
          this.toast(res.error ?? "Training failed.", "error");
        }
      });
    });
  }
  renderMissionsModal() {
    this.modalTitle.textContent = "\u{1F3AF} Missions & Achievements";
    const acc = this.backend.getActiveAccount();
    this.modalBody.innerHTML = `<div class="card-grid">${acc.missions.map((m) => {
      const pct = Math.min(100, Math.round(m.progress / m.target * 100));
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
            <div class="cost-row"><span>\u{1FA99} +${m.rewardCoins}</span><span>\u{1F9F1} +${m.rewardMaterials}</span><span>\u2B50 +${m.rewardXp} XP</span></div>
            <button class="${ready ? "btn-success" : "btn-secondary"}" style="width:100%;margin-top:8px" data-claim-mission="${m.id}" ${ready ? "" : "disabled"}>
              ${m.claimed ? "Claimed \u2713" : ready ? "Claim Reward" : "In Progress"}
            </button>
          </div>
        </div>`;
    }).join("")}</div>`;
    this.modalBody.querySelectorAll("[data-claim-mission]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await this.backend.claimMission(btn.dataset.claimMission);
        if (res.ok && res.data) {
          this.sound.playSfx("upgrade");
          this.toast(`Reward claimed: +${res.data.coins} Coins, +${res.data.materials} Materials!`, "success");
        }
      });
    });
  }
  renderShopModal() {
    this.modalTitle.textContent = "\u{1F6D2} Municipal Shop";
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
            <span>\u{1FA99} ${item.costCoins}</span>
            ${item.costMaterials ? `<span>\u{1F9F1} ${item.costMaterials}</span>` : ""}
          </div>
          <button class="btn-primary" style="width:100%;margin-top:8px" data-buy-item="${item.id}" ${owned ? "disabled" : ""}>
            ${owned ? "Owned \u2713" : "Purchase"}
          </button>
        </div>
      </div>`;
    }).join("")}</div>`;
    this.modalBody.querySelectorAll("[data-buy-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await this.backend.buyShopItem(btn.dataset.buyItem);
        if (res.ok) {
          this.sound.playSfx("collect");
          this.toast(`Purchased ${res.data}!`, "success");
        } else {
          this.toast(res.error ?? "Purchase failed.", "error");
        }
      });
    });
  }
  renderPlayersModal() {
    this.modalTitle.textContent = "\u{1F30D} Online Players, Raids & Coin Transfer";
    const acc = this.backend.getActiveAccount();
    const players = this.backend.getDirectoryPlayers();
    const tabsHtml = `
      <div class="tab-row">
        <button class="tab-btn ${this.playersTab === "directory" ? "active" : ""}" data-ptab="directory">Player Directory &amp; Search</button>
        <button class="tab-btn ${this.playersTab === "transfer" ? "active" : ""}" data-ptab="transfer">\u{1FA99} Transfer Coins</button>
        <button class="tab-btn ${this.playersTab === "history" ? "active" : ""}" data-ptab="history">\u{1F4DC} Transaction History (${acc.transactions.length})</button>
      </div>
    `;
    let contentHtml = "";
    if (this.playersTab === "directory") {
      contentHtml = `
        <div class="panel-box">
          <strong>Search Player by Unique Player ID</strong>
          <div class="form-row">
            <input id="input-player-search" class="text-input" placeholder="e.g. MC-100204" value="${this.searchResult?.playerId ?? ""}" />
            <button id="btn-player-search" class="btn-primary">Search ID</button>
          </div>
          ${this.searchError ? `<div style="color:#fca5a5;font-size:13px">${this.searchError}</div>` : ""}
          ${this.searchResult ? `<div class="item-card" style="border-color:var(--accent-gold)">
                  <div class="item-card-head">
                    <span class="item-card-title">${this.searchResult.username} (${this.searchResult.playerId})</span>
                    <span class="insp-badge">LV ${this.searchResult.level} \u2022 \u{1F3C6} ${this.searchResult.trophies}</span>
                  </div>
                  <div class="form-row">
                    <button class="btn-secondary" data-visit-id="${this.searchResult.playerId}">Visit 3D City</button>
                    <button class="btn-danger" data-attack-id="${this.searchResult.playerId}">Attack City \u2694\uFE0F</button>
                    <button class="btn-success" data-send-to="${this.searchResult.playerId}">Send Coins \u{1FA99}</button>
                  </div>
                </div>` : ""}
        </div>
        <div class="card-grid">
          ${players.map(
        (p) => `<div class="item-card">
            <div>
              <div class="item-card-head">
                <span class="item-card-title">${p.username}</span>
                <span class="insp-badge">\u{1F7E2} LV ${p.level}</span>
              </div>
              <div class="item-card-sub">ID: <strong>${p.playerId}</strong> &bull; \u{1F3C6} ${p.trophies} &bull; \u{1F3DB}\uFE0F ${p.buildingCount} Buildings</div>
            </div>
            <div class="form-row">
              <button class="btn-secondary" style="flex:1" data-visit-id="${p.playerId}">Visit</button>
              <button class="btn-danger" style="flex:1" data-attack-id="${p.playerId}">Attack</button>
              <button class="btn-success" style="flex:1" data-send-to="${p.playerId}">Send \u{1FA99}</button>
            </div>
          </div>`
      ).join("")}
        </div>
      `;
    } else if (this.playersTab === "transfer") {
      contentHtml = `
        <div class="panel-box">
          <strong>Player-to-Player Coin Transfer</strong>
          <div class="item-card-sub">Your Balance: <strong style="color:#fde047">\u{1FA99} ${Math.floor(acc.resources.coins)} Coins</strong> &bull; Your ID: <strong>${acc.playerId}</strong></div>
          <div class="form-row">
            <input id="tx-recipient-id" class="text-input" placeholder="Enter Recipient Player ID (e.g. MC-100204)" value="${this.transferTarget?.playerId ?? ""}" />
            <button id="tx-lookup-btn" class="btn-secondary">Verify Recipient</button>
          </div>
          ${this.transferTarget ? `<div class="item-card" style="border-color:var(--accent-green)">
                  <div class="item-card-head">
                    <span class="item-card-title">Verified Recipient: ${this.transferTarget.username}</span>
                    <span class="insp-badge">${this.transferTarget.playerId} \u2022 LV ${this.transferTarget.level}</span>
                  </div>
                  <div class="form-row">
                    <input id="tx-amount" class="text-input" type="number" min="1" step="1" placeholder="Enter Coins to send" value="100" />
                    <button id="tx-confirm-btn" class="btn-success">Confirm Transfer</button>
                  </div>
                </div>` : '<div class="item-card-sub">Step 1: Enter a valid Player ID and click Verify Recipient to confirm their profile.</div>'}
        </div>
      `;
    } else {
      contentHtml = acc.transactions.length === 0 ? '<div class="panel-box">No coin transfers recorded yet.</div>' : `<div class="panel-box">${acc.transactions.map(
        (t) => `<div class="item-card">
                <div class="item-card-head">
                  <strong>${t.id}</strong>
                  <span style="color:#fde047">\u{1FA99} ${t.amount} Coins</span>
                </div>
                <div class="item-card-sub">From <strong>${t.fromName} (${t.fromId})</strong> \u2192 To <strong>${t.toName} (${t.toId})</strong></div>
                <div class="item-card-sub">${new Date(t.timestamp).toLocaleString()}</div>
              </div>`
      ).join("")}</div>`;
    }
    this.modalBody.innerHTML = tabsHtml + contentHtml;
    this.modalBody.querySelectorAll("[data-ptab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.playersTab = btn.dataset.ptab;
        this.renderPlayersModal();
      });
    });
    this.modalBody.querySelector("#btn-player-search")?.addEventListener("click", () => {
      const val = this.modalBody.querySelector("#input-player-search").value;
      const res = this.backend.searchPlayerById(val);
      if (res.ok && res.data) {
        this.searchResult = res.data;
        this.searchError = "";
      } else {
        this.searchResult = null;
        this.searchError = res.error ?? "Player not found.";
      }
      this.renderPlayersModal();
    });
    this.modalBody.querySelectorAll("[data-visit-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.closeModal();
        this.cb.onVisitCity(btn.dataset.visitId);
      });
    });
    this.modalBody.querySelectorAll("[data-attack-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const total = acc.army.infantry + acc.army.tank + acc.army.drone;
        if (total <= 0) {
          this.toast("Train troops in Army before attacking!", "warn");
          return;
        }
        this.closeModal();
        this.cb.onStartBattle(btn.dataset.attackId);
      });
    });
    this.modalBody.querySelectorAll("[data-send-to]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const res = this.backend.searchPlayerById(btn.dataset.sendTo);
        if (res.ok && res.data) {
          this.transferTarget = res.data;
          this.playersTab = "transfer";
          this.renderPlayersModal();
        }
      });
    });
    this.modalBody.querySelector("#tx-lookup-btn")?.addEventListener("click", () => {
      const id = this.modalBody.querySelector("#tx-recipient-id").value;
      const res = this.backend.searchPlayerById(id);
      if (res.ok && res.data) {
        this.transferTarget = res.data;
        this.toast(`Verified recipient: ${res.data.username}`, "success");
      } else {
        this.transferTarget = null;
        this.toast(res.error ?? "Recipient not found.", "error");
      }
      this.renderPlayersModal();
    });
    this.modalBody.querySelector("#tx-confirm-btn")?.addEventListener("click", async () => {
      if (!this.transferTarget) return;
      const amt = Number(this.modalBody.querySelector("#tx-amount").value);
      const txKey = `${acc.playerId}_${this.transferTarget.playerId}_${amt}_${Date.now()}`;
      const res = await this.backend.transferCoins(this.transferTarget.playerId, amt, txKey);
      if (res.ok && res.data) {
        this.sound.playSfx("coin_transfer");
        this.toast(`Sent \u{1FA99}${res.data.amount} to ${res.data.toName}!`, "success");
        this.playersTab = "history";
        this.renderPlayersModal();
      } else {
        this.toast(res.error ?? "Transfer failed.", "error");
      }
    });
  }
  renderProfileModal() {
    this.modalTitle.textContent = "\u{1F464} Mayor Profile & Accounts";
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
          <div class="stat-tile"><strong>${acc.buildings.filter((b) => b.type !== "road").length}</strong><span>Buildings</span></div>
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
          ${localAccs.map(
      (a) => `<button class="tab-btn ${a.playerId === acc.playerId ? "active" : ""}" data-switch-id="${a.playerId}">
              ${a.username} (${a.playerId})
            </button>`
    ).join("")}
        </div>
      </div>
    `;
    this.modalBody.querySelector("#prof-rename-btn")?.addEventListener("click", async () => {
      const val = this.modalBody.querySelector("#prof-rename-input").value;
      const r = await this.backend.updateUsername(val);
      this.toast(r.ok ? "Username updated!" : r.error ?? "Error", r.ok ? "success" : "error");
    });
    this.modalBody.querySelector("#btn-signup")?.addEventListener("click", async () => {
      const val = this.modalBody.querySelector("#signup-name-input").value;
      const r = await this.backend.signUp(val);
      if (r.ok && r.data) {
        this.sound.playSfx("upgrade");
        this.toast(`Created account ${r.data.username} (${r.data.playerId})!`, "success");
        this.cb.onReturnHome();
      } else {
        this.toast(r.error ?? "Sign Up failed.", "error");
      }
    });
    this.modalBody.querySelector("#btn-login")?.addEventListener("click", async () => {
      const id = this.modalBody.querySelector("#login-id-input").value;
      const r = await this.backend.loginByPlayerId(id);
      if (r.ok && r.data) {
        this.toast(`Logged in as ${r.data.username}!`, "success");
        this.cb.onReturnHome();
      } else {
        this.toast(r.error ?? "Login failed.", "error");
      }
    });
    this.modalBody.querySelector("#btn-logout")?.addEventListener("click", () => {
      this.showTitle(this.backend.getActiveAccount());
    });
    this.modalBody.querySelectorAll("[data-switch-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const r = await this.backend.loginByPlayerId(btn.dataset.switchId);
        if (r.ok && r.data) {
          this.toast(`Switched to ${r.data.username}`, "success");
          this.cb.onReturnHome();
        }
      });
    });
  }
  renderSettingsModal() {
    this.modalTitle.textContent = "\u2699\uFE0F Settings";
    const s = this.backend.getActiveAccount().settings;
    this.modalBody.innerHTML = `
      <div class="panel-box">
        <label class="form-row">
          <span style="min-width:150px">Graphics Quality</span>
          <select id="set-gfx" class="select-input">
            <option value="low" ${s.graphicsQuality === "low" ? "selected" : ""}>Low (Battery Saver)</option>
            <option value="medium" ${s.graphicsQuality === "medium" ? "selected" : ""}>Medium (Balanced)</option>
            <option value="high" ${s.graphicsQuality === "high" ? "selected" : ""}>High (Shadows + Crisp)</option>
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
          <span style="min-width:150px">Camera Sensitivity (${s.cameraSensitivity.toFixed(1)}\xD7)</span>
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
    this.modalBody.querySelector("#set-gfx")?.addEventListener("change", async (e) => {
      await this.backend.updateSettings({ graphicsQuality: e.target.value });
      this.cb.onSettingsChanged();
    });
    this.modalBody.querySelector("#set-bgm")?.addEventListener("input", async (e) => {
      await this.backend.updateSettings({ musicVolume: Number(e.target.value) });
      this.cb.onSettingsChanged();
    });
    this.modalBody.querySelector("#set-sfx")?.addEventListener("input", async (e) => {
      await this.backend.updateSettings({ sfxVolume: Number(e.target.value) });
      this.cb.onSettingsChanged();
    });
    this.modalBody.querySelector("#set-cam")?.addEventListener("input", async (e) => {
      await this.backend.updateSettings({ cameraSensitivity: Number(e.target.value) });
      this.cb.onSettingsChanged();
    });
  }
  renderNotificationsModal() {
    this.modalTitle.textContent = "\u{1F514} City Notifications";
    const acc = this.backend.getActiveAccount();
    this.modalBody.innerHTML = acc.notifications.length === 0 ? '<div class="panel-box">No notifications yet.</div>' : `<div class="panel-box">${acc.notifications.map(
      (n) => `<div class="item-card">
            <div>${n.text}</div>
            <div class="item-card-sub">${new Date(n.timestamp).toLocaleTimeString()}</div>
          </div>`
    ).join("")}</div>`;
  }
};

// src/ui/Minimap.ts
var Minimap = class {
  constructor(canvas, onPan) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Minimap 2D context unavailable");
    this.ctx = ctx;
    this.onPan = onPan;
    canvas.addEventListener("pointerdown", (e) => {
      const rect = canvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const nz = (e.clientY - rect.top) / rect.height;
      const gx = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(nx * GRID_SIZE)));
      const gz = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(nz * GRID_SIZE)));
      this.onPan(gx, gz);
    });
  }
  canvas;
  ctx;
  onPan;
  render(buildings, soldiers, battleActive, cameraTarget) {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cell = w / GRID_SIZE;
    const ctx = this.ctx;
    ctx.fillStyle = "#254a32";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for (let i = 1; i < GRID_SIZE; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * cell);
      ctx.lineTo(w, i * cell);
      ctx.stroke();
    }
    ctx.fillStyle = "#1e7fb8";
    ctx.fillRect(w - 5, 0, 5, h);
    for (const b of buildings) {
      if (b.hp <= 0) continue;
      const def = BUILDINGS[b.type];
      const size = def.footprint * cell;
      ctx.fillStyle = def.colorHex;
      ctx.fillRect(b.gx * cell + 1, b.gz * cell + 1, size - 2, size - 2);
      if (b.type === "city_hall") {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(b.gx * cell + 1.5, b.gz * cell + 1.5, size - 3, size - 3);
      }
      if (battleActive && b.type === "defense_tower") {
        ctx.strokeStyle = "rgba(239, 68, 68, 0.45)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc((b.gx + 0.5) * cell, (b.gz + 0.5) * cell, cell * 2.4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    const worldSpan = GRID_SIZE * TILE_SIZE;
    for (const s of soldiers) {
      const mx = (s.x + worldSpan * 0.5) / worldSpan * w;
      const mz = (s.z + worldSpan * 0.5) / worldSpan * h;
      ctx.fillStyle = s.unitType === "drone" ? "#38bdf8" : s.unitType === "tank" ? "#fbbf24" : "#ffffff";
      ctx.beginPath();
      ctx.arc(mx, mz, s.unitType === "tank" ? 3.5 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    const cx = (cameraTarget.x + worldSpan * 0.5) / worldSpan * w;
    const cz = (cameraTarget.z + worldSpan * 0.5) / worldSpan * h;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(cx - 12, cz - 10, 24, 20);
  }
};

// src/world/CityScene.ts
import * as THREE2 from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// src/world/shaderWarmup.ts
import * as THREE from "three";
async function warmupShaders({
  renderer,
  scene,
  camera,
  deferredObjects = [],
  textures = []
}) {
  const savedState = [];
  const liveVisibleLights = /* @__PURE__ */ new Set();
  scene.traverseVisible((obj) => {
    if (obj instanceof THREE.Light) liveVisibleLights.add(obj);
  });
  const stagingGroup = new THREE.Group();
  stagingGroup.name = "_ShaderWarmupStaging";
  for (const obj of deferredObjects) {
    if (!obj.parent) stagingGroup.add(obj);
  }
  if (stagingGroup.children.length > 0) scene.add(stagingGroup);
  try {
    scene.traverse((obj) => {
      if (obj instanceof THREE.Light) {
        if (obj.visible && !liveVisibleLights.has(obj)) {
          savedState.push({ obj, visible: obj.visible, frustumCulled: obj.frustumCulled });
          obj.visible = false;
        }
        return;
      }
      if (obj instanceof THREE.Camera) return;
      if (!obj.visible || obj.frustumCulled) {
        savedState.push({ obj, visible: obj.visible, frustumCulled: obj.frustumCulled });
        obj.visible = true;
        obj.frustumCulled = false;
      }
    });
    for (const tex of textures) renderer.initTexture(tex);
    await renderer.compileAsync(scene, camera);
    renderer.render(scene, camera);
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  } finally {
    for (const entry of savedState) {
      entry.obj.visible = entry.visible;
      entry.obj.frustumCulled = entry.frustumCulled;
    }
    if (stagingGroup.parent) {
      for (const child of [...stagingGroup.children]) stagingGroup.remove(child);
      scene.remove(stagingGroup);
    }
  }
}

// src/world/CityScene.ts
var CityScene = class {
  constructor(canvas, overlayEl) {
    this.canvas = canvas;
    this.overlayEl = overlayEl;
    this.renderer = new THREE2.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE2.SRGBColorSpace;
    this.renderer.toneMapping = THREE2.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE2.PCFShadowMap;
    this.scene = new THREE2.Scene();
    this.scene.fog = new THREE2.Fog("#c8e1f5", 46, 125);
    this.camera = new THREE2.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.5, 220);
    this.camera.position.set(24, 24, 26);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.43;
    this.controls.minPolarAngle = Math.PI * 0.14;
    this.controls.minDistance = 11;
    this.controls.maxDistance = 52;
    this.controls.target.set(0, 0, 0);
    const ringGeo = new THREE2.RingGeometry(0.95, 1.18, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE2.MeshBasicMaterial({
      color: 16498468,
      side: THREE2.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false
    });
    this.selectionRing = new THREE2.Mesh(ringGeo, ringMat);
    this.selectionRing.position.y = 0.07;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);
    this.scene.add(this.cityGroup);
    this.scene.add(this.zoneOverlayGroup);
    this.scene.add(this.deployRingGroup);
    this.scene.add(this.unitGroup);
    this.scene.add(this.envGroup);
    this.scene.add(this.vfxGroup);
    this.scene.add(this.ghostGroup);
    this.ghostGroup.visible = false;
    this.setupLightingAndSky();
    this.initPools();
    this.resizeHandler = () => this.handleResize();
    window.addEventListener("resize", this.resizeHandler);
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
    });
    this.bindPointerEvents();
  }
  canvas;
  renderer;
  scene;
  camera;
  controls;
  buildingPrototypes = /* @__PURE__ */ new Map();
  unitPrototypes = /* @__PURE__ */ new Map();
  envPrototypes = /* @__PURE__ */ new Map();
  cityGroup = new THREE2.Group();
  zoneOverlayGroup = new THREE2.Group();
  deployRingGroup = new THREE2.Group();
  unitGroup = new THREE2.Group();
  envGroup = new THREE2.Group();
  vfxGroup = new THREE2.Group();
  buildingMeshes = /* @__PURE__ */ new Map();
  boats = [];
  waterUniforms = { uTime: { value: 0 } };
  keyLight;
  groundPlane;
  roadTex;
  grassTex;
  // Placement ghost
  ghostGroup = new THREE2.Group();
  ghostMatValid = new THREE2.MeshBasicMaterial({ color: 2278750, transparent: true, opacity: 0.48, depthWrite: false });
  ghostMatInvalid = new THREE2.MeshBasicMaterial({ color: 15680580, transparent: true, opacity: 0.48, depthWrite: false });
  ghostType = null;
  ghostRotation = 0;
  ghostGridX = 7;
  ghostGridZ = 7;
  // Selection ring
  selectionRing;
  // Pooled particles & projectiles
  particles = [];
  projectiles = [];
  // Raycasting
  raycaster = new THREE2.Raycaster();
  pointerNdc = new THREE2.Vector2();
  pointerDownPos = { x: 0, y: 0 };
  pointerMoved = false;
  // Callbacks
  onTileClick = null;
  onBuildingClick = null;
  onCollectBadgeClick = null;
  titleAutoOrbit = true;
  overlayEl;
  resizeHandler;
  setupLightingAndSky() {
    const skyGeo = new THREE2.SphereGeometry(140, 24, 16);
    const skyMat = new THREE2.ShaderMaterial({
      side: THREE2.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE2.Color("#2874c6") },
        uHorizon: { value: new THREE2.Color("#c8e1f5") },
        uGround: { value: new THREE2.Color("#4a7c59") }
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(mat3(modelMatrix) * position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, -1.0, 1.0);
          vec3 col = h >= 0.0
            ? mix(uHorizon, uZenith, pow(max(h, 1e-4), 0.52))
            : mix(uHorizon, uGround, pow(max(-h, 1e-4), 0.45));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    this.scene.add(new THREE2.Mesh(skyGeo, skyMat));
    const hemi = new THREE2.HemisphereLight(14676223, 6060626, 1.35);
    this.scene.add(hemi);
    this.keyLight = new THREE2.DirectionalLight(16774624, 2.35);
    this.keyLight.position.set(22, 34, 18);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 6;
    this.keyLight.shadow.camera.far = 95;
    const d = 26;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -5e-4;
    this.scene.add(this.keyLight);
    const rimLight = new THREE2.DirectionalLight(10209535, 0.55);
    rimLight.position.set(-24, 18, -20);
    this.scene.add(rimLight);
  }
  initPools() {
    const pGeo = new THREE2.SphereGeometry(0.16, 6, 6);
    const pMat = new THREE2.MeshBasicMaterial({ color: 16765286 });
    for (let i = 0; i < 90; i++) {
      const m = new THREE2.Mesh(pGeo, pMat.clone());
      m.visible = false;
      this.vfxGroup.add(m);
      this.particles.push({ mesh: m, active: false, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5 });
    }
    const prGeo = new THREE2.SphereGeometry(0.14, 8, 8);
    const prMat = new THREE2.MeshBasicMaterial({ color: 16752412 });
    for (let i = 0; i < 36; i++) {
      const m = new THREE2.Mesh(prGeo, prMat.clone());
      m.visible = false;
      this.vfxGroup.add(m);
      this.projectiles.push({
        mesh: m,
        active: false,
        startX: 0,
        startY: 0,
        startZ: 0,
        endX: 0,
        endY: 0,
        endZ: 0,
        t: 0,
        duration: 0.35,
        color: 16752412
      });
    }
  }
  async loadAssets() {
    const texLoader = new THREE2.TextureLoader();
    const gltfLoader = new GLTFLoader();
    const [grassTex, roadTex, buildingsGltf, unitsGltf, envGltf] = await Promise.all([
      texLoader.loadAsync("assets/textures/grass_albedo.png"),
      texLoader.loadAsync("assets/textures/road_albedo.png"),
      gltfLoader.loadAsync("assets/models/buildings.glb"),
      gltfLoader.loadAsync("assets/models/units.glb"),
      gltfLoader.loadAsync("assets/models/environment.glb")
    ]);
    grassTex.colorSpace = THREE2.SRGBColorSpace;
    grassTex.wrapS = grassTex.wrapT = THREE2.RepeatWrapping;
    grassTex.repeat.set(16, 16);
    this.grassTex = grassTex;
    roadTex.colorSpace = THREE2.SRGBColorSpace;
    roadTex.wrapS = roadTex.wrapT = THREE2.RepeatWrapping;
    this.roadTex = roadTex;
    const registerPrototypes = (root, target) => {
      for (const child of root.children) {
        child.traverse((o) => {
          if (o instanceof THREE2.Mesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        target.set(child.name, child);
      }
    };
    registerPrototypes(buildingsGltf.scene, this.buildingPrototypes);
    registerPrototypes(unitsGltf.scene, this.unitPrototypes);
    registerPrototypes(envGltf.scene, this.envPrototypes);
    this.buildTerrainAndEnvironment();
    this.buildDeploymentRing();
    await warmupShaders({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      textures: [this.grassTex, this.roadTex]
    });
  }
  buildTerrainAndEnvironment() {
    const outerGeo = new THREE2.PlaneGeometry(180, 180);
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = new THREE2.MeshStandardMaterial({
      map: this.grassTex,
      color: 9226364,
      roughness: 0.9
    });
    const outerFloor = new THREE2.Mesh(outerGeo, outerMat);
    outerFloor.position.y = -0.18;
    outerFloor.receiveShadow = true;
    this.envGroup.add(outerFloor);
    const citySpan = GRID_SIZE * TILE_SIZE;
    const platGeo = new THREE2.BoxGeometry(citySpan + 1.2, 0.36, citySpan + 1.2);
    const platMat = new THREE2.MeshStandardMaterial({
      map: this.grassTex,
      color: 10804364,
      roughness: 0.85
    });
    this.groundPlane = new THREE2.Mesh(platGeo, platMat);
    this.groundPlane.position.y = -0.18;
    this.groundPlane.receiveShadow = true;
    this.envGroup.add(this.groundPlane);
    const gridHelper = new THREE2.GridHelper(citySpan, GRID_SIZE, 16777215, 16777215);
    gridHelper.position.y = 0.015;
    const gridMat = gridHelper.material;
    gridMat.transparent = true;
    gridMat.opacity = 0.16;
    this.envGroup.add(gridHelper);
    const riverGeo = new THREE2.PlaneGeometry(11, 140, 12, 32);
    riverGeo.rotateX(-Math.PI / 2);
    const riverMat = new THREE2.ShaderMaterial({
      uniforms: {
        uTime: this.waterUniforms.uTime,
        uDeep: { value: new THREE2.Color("#136ca8") },
        uShallow: { value: new THREE2.Color("#38bdf8") }
      },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.y += sin(p.z * 0.45 + uTime * 1.8) * 0.06 + cos(p.x * 0.9 + uTime * 1.3) * 0.04;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        varying vec2 vUv;
        void main() {
          float wave = sin(vUv.y * 42.0 - uTime * 2.4 + sin(vUv.x * 10.0) * 1.5) * 0.5 + 0.5;
          float foam = smoothstep(0.84, 0.97, wave) * 0.32;
          float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
          vec3 col = mix(uShallow, uDeep, edge * 0.72) + vec3(foam);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    const river = new THREE2.Mesh(riverGeo, riverMat);
    river.position.set(citySpan * 0.5 + 6.5, -0.05, 0);
    this.envGroup.add(river);
    const bridgeMat = new THREE2.MeshStandardMaterial({ color: 14080480, roughness: 0.7 });
    const bridge = new THREE2.Mesh(new THREE2.BoxGeometry(12.2, 0.35, 2.8), bridgeMat);
    bridge.position.set(citySpan * 0.5 + 6.5, 0.32, 0);
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    this.envGroup.add(bridge);
    const boatProto = this.envPrototypes.get("Boat");
    if (boatProto) {
      for (let i = 0; i < 3; i++) {
        const b = boatProto.clone();
        b.position.set(citySpan * 0.5 + 4.5 + i * 2, -0.03, -24 + i * 22);
        const dir = i % 2 === 0 ? 1 : -1;
        if (dir < 0) b.rotation.y = Math.PI;
        this.envGroup.add(b);
        this.boats.push({ obj: b, z: b.position.z, speed: 1.4 + i * 0.35, dir });
      }
    }
    const pine = this.envPrototypes.get("PineTree");
    const oak = this.envPrototypes.get("OakTree");
    const rock = this.envPrototypes.get("Rock");
    const half = citySpan * 0.5 + 2.5;
    let seed = 1337;
    const rand = () => {
      seed = seed * 16807 % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 58; i++) {
      const side = i % 4;
      let x = 0;
      let z = 0;
      if (side === 0) {
        x = -half - 1.5 - rand() * 14;
        z = (rand() - 0.5) * 62;
      } else if (side === 1) {
        x = (rand() - 0.5) * 46;
        z = -half - 1.5 - rand() * 14;
      } else if (side === 2) {
        x = (rand() - 0.5) * 46;
        z = half + 1.5 + rand() * 14;
      } else {
        x = citySpan * 0.5 + 13.5 + rand() * 12;
        z = (rand() - 0.5) * 62;
      }
      const proto = rand() > 0.45 ? pine : oak;
      if (proto) {
        const t = proto.clone();
        const s = 0.85 + rand() * 0.65;
        t.scale.setScalar(s);
        t.position.set(x, -0.16, z);
        t.rotation.y = rand() * Math.PI * 2;
        this.envGroup.add(t);
      }
      if (rock && rand() > 0.72) {
        const r = rock.clone();
        r.scale.setScalar(0.7 + rand() * 0.8);
        r.position.set(x + 1.4, -0.16, z + 0.8);
        r.rotation.y = rand() * Math.PI;
        this.envGroup.add(r);
      }
    }
    const hillGeo = new THREE2.ConeGeometry(16, 11, 7);
    const hillMat = new THREE2.MeshStandardMaterial({ color: 6066022, roughness: 0.92 });
    const hillPositions = [
      [-48, -42, 1.4],
      [-12, -52, 1.7],
      [26, -48, 1.3],
      [-52, 8, 1.5],
      [-46, 44, 1.3],
      [48, -36, 1.5],
      [50, 32, 1.4]
    ];
    for (const [hx, hz, hs] of hillPositions) {
      const h = new THREE2.Mesh(hillGeo, hillMat);
      h.position.set(hx, 3.8 * hs - 2, hz);
      h.scale.set(hs, hs * 0.85, hs);
      this.envGroup.add(h);
    }
  }
  buildDeploymentRing() {
    const span = GRID_SIZE * TILE_SIZE;
    const mat = new THREE2.MeshBasicMaterial({
      color: 2278750,
      transparent: true,
      opacity: 0.28,
      side: THREE2.DoubleSide,
      depthWrite: false
    });
    const borderWidth = 2.4;
    const strips = [
      [0, -span * 0.5 + borderWidth * 0.5, span, borderWidth],
      [0, span * 0.5 - borderWidth * 0.5, span, borderWidth],
      [-span * 0.5 + borderWidth * 0.5, 0, borderWidth, span - borderWidth * 2],
      [span * 0.5 - borderWidth * 0.5, 0, borderWidth, span - borderWidth * 2]
    ];
    for (const [x, z, w, h] of strips) {
      const g = new THREE2.PlaneGeometry(w, h);
      g.rotateX(-Math.PI / 2);
      const m = new THREE2.Mesh(g, mat);
      m.position.set(x, 0.04, z);
      this.deployRingGroup.add(m);
    }
    this.deployRingGroup.visible = false;
  }
  setBattleDeployRingVisible(visible) {
    this.deployRingGroup.visible = visible;
  }
  setTitleAutoOrbit(enabled) {
    this.titleAutoOrbit = enabled;
  }
  applySettings(settings) {
    const maxDpr = settings.graphicsQuality === "low" ? 1 : settings.graphicsQuality === "medium" ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.shadowMap.enabled = settings.graphicsQuality !== "low";
    this.controls.rotateSpeed = 0.75 * settings.cameraSensitivity;
    this.controls.panSpeed = 0.85 * settings.cameraSensitivity;
    this.controls.zoomSpeed = 0.9 * settings.cameraSensitivity;
  }
  gridToWorld(gx, gz, footprint = 1) {
    const half = GRID_SIZE * TILE_SIZE / 2;
    const offset = footprint === 2 ? TILE_SIZE : TILE_SIZE * 0.5;
    return {
      x: -half + gx * TILE_SIZE + offset,
      z: -half + gz * TILE_SIZE + offset
    };
  }
  worldToGrid(wx, wz) {
    const half = GRID_SIZE * TILE_SIZE / 2;
    const gx = Math.floor((wx + half) / TILE_SIZE);
    const gz = Math.floor((wz + half) / TILE_SIZE);
    return { gx, gz };
  }
  panCameraToGrid(gx, gz) {
    const pos = this.gridToWorld(gx, gz, 1);
    const deltaX = pos.x - this.controls.target.x;
    const deltaZ = pos.z - this.controls.target.z;
    this.controls.target.set(pos.x, 0, pos.z);
    this.camera.position.x += deltaX;
    this.camera.position.z += deltaZ;
    this.controls.update();
  }
  syncUnlockedZones(unlockedZones) {
    while (this.zoneOverlayGroup.children.length > 0) {
      this.zoneOverlayGroup.remove(this.zoneOverlayGroup.children[0]);
    }
    const lockedMat = new THREE2.MeshBasicMaterial({
      color: 988970,
      transparent: true,
      opacity: 0.28,
      depthWrite: false
    });
    for (const z of LAND_ZONES) {
      if (unlockedZones.includes(z.id)) continue;
      const w = (z.maxX - z.minX + 1) * TILE_SIZE;
      const h = (z.maxZ - z.minZ + 1) * TILE_SIZE;
      const center = this.gridToWorld(z.minX, z.minZ, 1);
      const cx = center.x + (w - TILE_SIZE) * 0.5;
      const cz = center.z + (h - TILE_SIZE) * 0.5;
      const geo = new THREE2.PlaneGeometry(w - 0.08, h - 0.08);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE2.Mesh(geo, lockedMat);
      mesh.position.set(cx, 0.025, cz);
      this.zoneOverlayGroup.add(mesh);
    }
  }
  syncBuildings(buildings, selectedUid) {
    const now = Date.now();
    const seen = /* @__PURE__ */ new Set();
    for (const b of buildings) {
      seen.add(b.uid);
      const isConstructing = b.buildCompleteAt > now;
      const existing = this.buildingMeshes.get(b.uid);
      if (existing && existing.isConstructing === isConstructing && existing.data.type === b.type) {
        existing.data = b;
        existing.group.rotation.y = b.rotation * (Math.PI / 2);
        this.applyBuildingLevelScale(existing.group, b);
        this.applyBuildingDamageTint(existing.group, b);
      } else {
        if (existing) {
          this.cityGroup.remove(existing.group);
        }
        const grp = this.createBuildingObject(b, isConstructing);
        this.cityGroup.add(grp);
        this.buildingMeshes.set(b.uid, { group: grp, data: b, isConstructing });
      }
    }
    for (const [uid, entry] of [...this.buildingMeshes.entries()]) {
      if (!seen.has(uid)) {
        this.cityGroup.remove(entry.group);
        this.buildingMeshes.delete(uid);
      }
    }
    if (selectedUid && this.buildingMeshes.has(selectedUid)) {
      const entry = this.buildingMeshes.get(selectedUid);
      const def = BUILDINGS[entry.data.type];
      const pos = this.gridToWorld(entry.data.gx, entry.data.gz, def.footprint);
      this.selectionRing.position.set(pos.x, 0.07, pos.z);
      this.selectionRing.scale.setScalar(def.footprint === 2 ? 1.95 : 1);
      this.selectionRing.visible = true;
    } else {
      this.selectionRing.visible = false;
    }
  }
  createBuildingObject(b, isConstructing) {
    const def = BUILDINGS[b.type];
    const grp = new THREE2.Group();
    const pos = this.gridToWorld(b.gx, b.gz, def.footprint);
    grp.position.set(pos.x, 0, pos.z);
    grp.rotation.y = b.rotation * (Math.PI / 2);
    grp.userData.buildingUid = b.uid;
    if (b.type === "road") {
      const roadGeo = new THREE2.BoxGeometry(TILE_SIZE - 0.04, 0.06, TILE_SIZE - 0.04);
      const roadMat = new THREE2.MeshStandardMaterial({
        map: this.roadTex,
        roughness: 0.85
      });
      const mesh = new THREE2.Mesh(roadGeo, roadMat);
      mesh.position.y = 0.03;
      mesh.receiveShadow = true;
      grp.add(mesh);
      return grp;
    }
    const protoName = isConstructing ? "ConstructionSite" : def.modelName;
    const proto = this.buildingPrototypes.get(protoName);
    if (proto) {
      const clone = proto.clone();
      if (isConstructing && def.footprint === 2) {
        clone.scale.set(1.9, 1.3, 1.9);
      }
      grp.add(clone);
    }
    this.applyBuildingLevelScale(grp, b);
    this.applyBuildingDamageTint(grp, b);
    return grp;
  }
  applyBuildingLevelScale(grp, b) {
    if (b.type === "road") return;
    const now = Date.now();
    if (b.buildCompleteAt > now && b.buildDurationSec > 0) {
      const rem = (b.buildCompleteAt - now) / 1e3;
      const prog = Math.max(0.15, Math.min(1, 1 - rem / b.buildDurationSec));
      grp.scale.set(1, 0.35 + prog * 0.65, 1);
      return;
    }
    const lvlScale = 1 + (b.level - 1) * 0.06;
    grp.scale.set(1, lvlScale, 1);
  }
  applyBuildingDamageTint(grp, b) {
    if (b.hp <= 0) {
      grp.scale.y = 0.14;
    }
  }
  // --- Ghost Placement Preview ---
  setPlacementGhost(type, rotation) {
    this.ghostType = type;
    this.ghostRotation = rotation;
    while (this.ghostGroup.children.length > 0) {
      this.ghostGroup.remove(this.ghostGroup.children[0]);
    }
    if (!type) {
      this.ghostGroup.visible = false;
      return;
    }
    const def = BUILDINGS[type];
    const size = def.footprint * TILE_SIZE - 0.12;
    const box = new THREE2.Mesh(new THREE2.BoxGeometry(size, 0.25, size), this.ghostMatValid);
    box.position.y = 0.14;
    this.ghostGroup.add(box);
    if (type !== "road") {
      const proto = this.buildingPrototypes.get(def.modelName);
      if (proto) {
        const clone = proto.clone();
        clone.traverse((o) => {
          if (o instanceof THREE2.Mesh) {
            o.castShadow = false;
            o.material = this.ghostMatValid;
          }
        });
        this.ghostGroup.add(clone);
      }
    }
    this.ghostGroup.visible = true;
    this.updateGhostPosition(this.ghostGridX, this.ghostGridZ, true);
  }
  updateGhostPosition(gx, gz, isValid) {
    if (!this.ghostType) return;
    this.ghostGridX = gx;
    this.ghostGridZ = gz;
    const def = BUILDINGS[this.ghostType];
    const pos = this.gridToWorld(gx, gz, def.footprint);
    this.ghostGroup.position.set(pos.x, 0, pos.z);
    this.ghostGroup.rotation.y = this.ghostRotation * (Math.PI / 2);
    const mat = isValid ? this.ghostMatValid : this.ghostMatInvalid;
    this.ghostGroup.traverse((o) => {
      if (o instanceof THREE2.Mesh) o.material = mat;
    });
  }
  // --- Soldier & Combat Visuals ---
  spawnSoldierVisual(id, unitType, x, z, maxHp) {
    const grp = new THREE2.Group();
    const modelName = unitType === "infantry" ? "Infantry" : unitType === "tank" ? "HeavyTank" : "Drone";
    const proto = this.unitPrototypes.get(modelName);
    if (proto) {
      const clone = proto.clone();
      clone.scale.setScalar(unitType === "infantry" ? 1.15 : unitType === "tank" ? 1.05 : 1);
      grp.add(clone);
    }
    grp.position.set(x, unitType === "drone" ? 1.35 : 0.02, z);
    this.unitGroup.add(grp);
    return { id, unitType, group: grp, x, z, hp: maxHp, maxHp, bobPhase: Math.random() * Math.PI * 2 };
  }
  removeSoldierVisual(vis) {
    this.unitGroup.remove(vis.group);
  }
  clearAllSoldiers() {
    while (this.unitGroup.children.length > 0) {
      this.unitGroup.remove(this.unitGroup.children[0]);
    }
  }
  spawnProjectile(sx, sy, sz, ex, ey, ez, color = 16758531) {
    const slot = this.projectiles.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.startX = sx;
    slot.startY = sy;
    slot.startZ = sz;
    slot.endX = ex;
    slot.endY = ey;
    slot.endZ = ez;
    slot.t = 0;
    slot.duration = 0.28;
    slot.color = color;
    slot.mesh.material.color.setHex(color);
    slot.mesh.position.set(sx, sy, sz);
    slot.mesh.visible = true;
  }
  spawnBurst(x, y, z, color = 16498468, count = 10) {
    let spawned = 0;
    for (const p of this.particles) {
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.35 + Math.random() * 0.35;
      p.vx = (Math.random() - 0.5) * 4.5;
      p.vy = 1.8 + Math.random() * 3.8;
      p.vz = (Math.random() - 0.5) * 4.5;
      p.mesh.position.set(x, y, z);
      p.mesh.scale.setScalar(0.7 + Math.random() * 0.9);
      p.mesh.material.color.setHex(color);
      p.mesh.visible = true;
      spawned++;
      if (spawned >= count) break;
    }
  }
  rotateTowerToward(uid, targetX, targetZ) {
    const entry = this.buildingMeshes.get(uid);
    if (!entry) return;
    const dx = targetX - entry.group.position.x;
    const dz = targetZ - entry.group.position.z;
    entry.group.rotation.y = Math.atan2(dx, dz) + Math.PI;
  }
  // --- Pointer Picking ---
  bindPointerEvents() {
    this.canvas.addEventListener("pointerdown", (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.pointerMoved = false;
    });
    this.canvas.addEventListener("pointermove", (e) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 8) this.pointerMoved = true;
      if (this.ghostType) {
        const hit = this.raycastGround(e.clientX, e.clientY);
        if (hit) {
          const { gx, gz } = this.worldToGrid(hit.x, hit.z);
          this.ghostGridX = Math.max(0, Math.min(GRID_SIZE - 1, gx));
          this.ghostGridZ = Math.max(0, Math.min(GRID_SIZE - 1, gz));
        }
      }
    });
    this.canvas.addEventListener("pointerup", (e) => {
      if (this.pointerMoved) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      const hitGround = this.raycastGround(e.clientX, e.clientY);
      if (!hitGround) return;
      if (this.ghostType || this.deployRingGroup.visible) {
        const { gx, gz } = this.worldToGrid(hitGround.x, hitGround.z);
        this.onTileClick?.(gx, gz, hitGround.x, hitGround.z);
        return;
      }
      const uid = this.raycastBuilding(e.clientX, e.clientY);
      if (uid) {
        this.onBuildingClick?.(uid);
      } else {
        const { gx, gz } = this.worldToGrid(hitGround.x, hitGround.z);
        this.onTileClick?.(gx, gz, hitGround.x, hitGround.z);
      }
    });
  }
  raycastGround(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = (clientX - rect.left) / rect.width * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObject(this.groundPlane, false);
    return hits.length > 0 ? hits[0].point : null;
  }
  raycastBuilding(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = (clientX - rect.left) / rect.width * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.cityGroup.children, true);
    for (const h of hits) {
      let cur = h.object;
      while (cur) {
        if (cur.userData?.buildingUid) return cur.userData.buildingUid;
        cur = cur.parent;
      }
    }
    return null;
  }
  getGhostGridCoords() {
    return { gx: this.ghostGridX, gz: this.ghostGridZ };
  }
  // --- Frame Update & Projected Overlays ---
  update(dt, battleMode, isHomeCity, soldiers) {
    this.waterUniforms.uTime.value += dt;
    if (this.titleAutoOrbit) {
      const angle = dt * 0.18;
      const x = this.camera.position.x;
      const z = this.camera.position.z;
      this.camera.position.x = x * Math.cos(angle) - z * Math.sin(angle);
      this.camera.position.z = x * Math.sin(angle) + z * Math.cos(angle);
      this.camera.lookAt(0, 0, 0);
    } else {
      const lim = 17;
      this.controls.target.x = Math.max(-lim, Math.min(lim, this.controls.target.x));
      this.controls.target.z = Math.max(-lim, Math.min(lim, this.controls.target.z));
      this.controls.target.y = 0;
      this.controls.update();
    }
    for (const b of this.boats) {
      b.z += b.speed * b.dir * dt;
      if (b.z > 32) b.z = -32;
      if (b.z < -32) b.z = 32;
      b.obj.position.z = b.z;
    }
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 9.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      const fade = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.05, fade));
    }
    for (const pr of this.projectiles) {
      if (!pr.active) continue;
      pr.t += dt / pr.duration;
      if (pr.t >= 1) {
        pr.active = false;
        pr.mesh.visible = false;
        continue;
      }
      const u = pr.t;
      const arc = Math.sin(u * Math.PI) * 1.1;
      pr.mesh.position.set(
        pr.startX + (pr.endX - pr.startX) * u,
        pr.startY + (pr.endY - pr.startY) * u + arc,
        pr.startZ + (pr.endZ - pr.startZ) * u
      );
    }
    const now = Date.now();
    for (const entry of this.buildingMeshes.values()) {
      if (entry.data.buildCompleteAt > now) {
        this.applyBuildingLevelScale(entry.group, entry.data);
      }
    }
    this.updateWorldOverlays(battleMode, isHomeCity, soldiers);
  }
  projVec = new THREE2.Vector3();
  overlayThrottle = 0;
  updateWorldOverlays(battleMode, isHomeCity, soldiers) {
    if (this.titleAutoOrbit) {
      if (this.overlayEl.innerHTML !== "") this.overlayEl.innerHTML = "";
      return;
    }
    this.overlayThrottle++;
    if (this.overlayThrottle % 2 !== 0) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const now = Date.now();
    const fragments = [];
    const placedBoxes = [];
    const overlapsExisting = (cx, cy, hw, hh) => {
      for (const box of placedBoxes) {
        if (Math.abs(cx - box.x) < hw + box.hw + 6 && Math.abs(cy - box.y) < hh + box.hh + 6) {
          return true;
        }
      }
      return false;
    };
    for (const entry of this.buildingMeshes.values()) {
      const b = entry.data;
      if (b.type === "road") continue;
      const def = BUILDINGS[b.type];
      const worldY = b.type === "city_hall" ? 3.9 : 2.3;
      this.projVec.set(entry.group.position.x, worldY, entry.group.position.z);
      this.projVec.project(this.camera);
      if (this.projVec.z > 1) continue;
      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;
      if (sx < 60 || sx > w - 60 || sy < 95 || sy > h - 95) continue;
      if (battleMode || b.hp < b.maxHp) {
        if (b.hp > 0 && (b.hp < b.maxHp || b.type === "city_hall")) {
          const pct = Math.max(0, Math.min(100, Math.round(b.hp / b.maxHp * 100)));
          const barCol = pct > 55 ? "#22c55e" : pct > 25 ? "#f59e0b" : "#ef4444";
          fragments.push(
            `<div class="hp-bar-float" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px"><div class="hp-bar-fill" style="width:${pct}%;background:${barCol}"></div></div>`
          );
        }
      } else if (isHomeCity) {
        if (b.buildCompleteAt > now) {
          if (overlapsExisting(sx, sy - 14, 34, 14)) continue;
          placedBoxes.push({ x: sx, y: sy - 14, hw: 34, hh: 14 });
          const rem = Math.ceil((b.buildCompleteAt - now) / 1e3);
          fragments.push(
            `<div class="build-progress-float" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px">\u{1F528} ${rem}s</div>`
          );
        } else if (def.produces && b.storedProduction >= 15) {
          if (overlapsExisting(sx, sy - 16, 42, 16)) continue;
          placedBoxes.push({ x: sx, y: sy - 16, hw: 42, hh: 16 });
          const ico = def.produces.resource === "coins" ? "\u{1FA99}" : def.produces.resource === "materials" ? "\u{1F9F1}" : def.produces.resource === "food" ? "\u{1F33E}" : "\u26A1";
          fragments.push(
            `<button class="collect-badge" data-collect-uid="${b.uid}" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px">${ico} +${Math.floor(b.storedProduction)}</button>`
          );
        }
      }
    }
    if (battleMode) {
      for (const s of soldiers) {
        if (s.hp <= 0 || s.hp >= s.maxHp) continue;
        this.projVec.set(s.x, s.unitType === "drone" ? 2.1 : 1.35, s.z);
        this.projVec.project(this.camera);
        if (this.projVec.z > 1) continue;
        const sx = (this.projVec.x * 0.5 + 0.5) * w;
        const sy = (-this.projVec.y * 0.5 + 0.5) * h;
        const pct = Math.max(0, Math.round(s.hp / s.maxHp * 100));
        fragments.push(
          `<div class="hp-bar-float" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px;width:36px;height:5px"><div class="hp-bar-fill" style="width:${pct}%;background:#38bdf8"></div></div>`
        );
      }
    }
    this.overlayEl.innerHTML = fragments.join("");
    this.overlayEl.querySelectorAll("[data-collect-uid]").forEach((btn) => {
      btn.onclick = (ev) => {
        ev.stopPropagation();
        const uid = btn.dataset.collectUid;
        if (uid) this.onCollectBadgeClick?.(uid);
      };
    });
  }
  render() {
    this.renderer.render(this.scene, this.camera);
  }
  handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }
  dispose() {
    window.removeEventListener("resize", this.resizeHandler);
    this.controls.dispose();
    this.renderer.dispose();
  }
};

// src/main.ts
var MyCityGame = class {
  backend = new GameBackend();
  sound = new SoundEngine();
  cityScene;
  battle;
  minimap;
  ui;
  timer = new THREE3.Timer();
  rafId = 0;
  paused = false;
  screen = "title";
  mode = "home";
  visitingCity = null;
  selectedBuildingUid = null;
  placingType = null;
  placingRotation = 0;
  simTickAccum = 0;
  constructor() {
    const canvas = document.getElementById("game-canvas");
    const overlay = document.getElementById("world-overlay");
    const minimapCanvas = document.getElementById("minimap-canvas");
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
          if (count === 0) this.ui.toast("No remaining troops to deploy!", "warn");
        });
      },
      onRetreatBattle: () => {
        void this.battle.retreat();
      },
      onSelectBuilding: (uid) => this.selectBuilding(uid),
      onSettingsChanged: () => this.applyAllSettings()
    });
    this.bindCallbacks();
    this.registerWindowHandle();
  }
  bindCallbacks() {
    this.backend.subscribe(() => {
      this.ui.refreshHud();
      if (this.mode === "home") {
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
      if (this.screen !== "playing" || this.mode === "battle") return;
      this.sound.playSfx("click");
      this.selectBuilding(uid);
    };
    this.cityScene.onCollectBadgeClick = async (uid) => {
      if (this.mode !== "home") return;
      const res = await this.backend.collectFromBuilding(uid);
      if (res.ok && res.data) {
        this.sound.playSfx("collect");
        this.ui.toast(`Collected +${res.data.amount} ${res.data.resource}!`, "success");
      }
    };
    this.cityScene.onTileClick = async (gx, gz, wx, wz) => {
      if (this.screen !== "playing") return;
      if (this.mode === "battle") {
        const deployed = await this.battle.deployUnitAt(wx, wz);
        if (!deployed) {
          this.ui.toast("No units of that type left! Select another troop.", "warn");
        }
        return;
      }
      if (this.mode === "home" && this.placingType) {
        const res = await this.backend.placeBuilding(this.placingType, gx, gz, this.placingRotation);
        if (res.ok && res.data) {
          this.sound.playSfx("place");
          const pos = this.cityScene.gridToWorld(gx, gz, BUILDINGS[this.placingType].footprint);
          this.cityScene.spawnBurst(pos.x, 0.8, pos.z, 16498468, 14);
          this.ui.toast(`Constructing ${BUILDINGS[this.placingType].name}!`, "success");
          if (this.placingType !== "road" && this.placingType !== "wall") {
            this.cancelPlacement();
          }
        } else {
          this.ui.toast(res.error ?? "Cannot build here.", "error");
        }
        return;
      }
      this.selectBuilding(null);
    };
    this.battle.onHudUpdate = (snap) => {
      this.ui.updateBattleHud(snap);
      this.updateHandleState();
    };
    this.battle.onBattleEnd = (result) => {
      this.ui.setBattleModeVisible(false);
      this.mode = "home";
      this.ui.showBattleResultModal(result);
      this.renderHomeCity();
      this.updateHandleState();
    };
    window.addEventListener("keydown", (e) => {
      if (this.screen !== "playing") return;
      if (e.key === "r" || e.key === "R") {
        if (this.placingType) this.rotatePlacement();
      } else if (e.key === "Escape") {
        this.cancelPlacement();
        this.selectBuilding(null);
        this.ui.closeModal();
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.paused = true;
      } else {
        this.paused = false;
        this.timer.reset();
      }
    });
  }
  async boot() {
    const acc = await this.backend.init();
    await Promise.all([this.cityScene.loadAssets(), this.sound.preload()]);
    this.applyAllSettings();
    this.renderHomeCity();
    this.ui.setReadyToStart(acc);
    this.updateHandleState();
    this.startLoop();
  }
  applyAllSettings() {
    const s = this.backend.getActiveAccount().settings;
    this.cityScene.applySettings(s);
    this.sound.applySettings(s);
  }
  enterGameplay() {
    this.screen = "playing";
    this.cityScene.setTitleAutoOrbit(false);
    this.sound.unlockAndStart("city");
    this.ui.showGameplay();
    this.renderHomeCity();
    this.updateHandleState();
  }
  renderHomeCity() {
    this.mode = "home";
    this.visitingCity = null;
    const acc = this.backend.getActiveAccount();
    this.cityScene.setBattleDeployRingVisible(false);
    this.cityScene.clearAllSoldiers();
    this.cityScene.syncUnlockedZones(acc.unlockedZones);
    this.cityScene.syncBuildings(acc.buildings, this.selectedBuildingUid);
    this.ui.setContextBanner(null);
    this.applyAllSettings();
  }
  selectBuilding(uid) {
    this.selectedBuildingUid = uid;
    const source = this.mode === "visiting" && this.visitingCity ? this.visitingCity : this.backend.getActiveAccount();
    this.cityScene.syncBuildings(source.buildings, this.selectedBuildingUid);
    const b = uid ? source.buildings.find((x) => x.uid === uid) ?? null : null;
    this.ui.showBuildingInspector(b, this.mode === "home");
  }
  beginPlacement(type) {
    if (this.mode !== "home") this.returnHome();
    this.selectBuilding(null);
    this.placingType = type;
    this.placingRotation = 0;
    this.cityScene.setPlacementGhost(type, this.placingRotation);
    const def = BUILDINGS[type];
    this.ui.setContextBanner(
      `<span>Placing <strong>${def.name}</strong> \u2014 Tap/Click a green tile</span>
       <button class="btn-secondary" id="ctx-rotate">Rotate (R)</button>
       <button class="btn-danger" id="ctx-cancel">Cancel</button>`,
      (el) => {
        el.querySelector("#ctx-rotate")?.addEventListener("click", () => this.rotatePlacement());
        el.querySelector("#ctx-cancel")?.addEventListener("click", () => this.cancelPlacement());
      }
    );
  }
  rotatePlacement() {
    if (!this.placingType) return;
    this.placingRotation = (this.placingRotation + 1) % 4;
    this.cityScene.setPlacementGhost(this.placingType, this.placingRotation);
    this.sound.playSfx("click");
  }
  cancelPlacement() {
    this.placingType = null;
    this.cityScene.setPlacementGhost(null, 0);
    if (this.mode === "home") this.ui.setContextBanner(null);
  }
  visitCity(playerId) {
    const res = this.backend.getPlayerCitySnapshot(playerId);
    if (!res.ok || !res.data) {
      this.ui.toast(res.error ?? "Could not visit city.", "error");
      return;
    }
    this.cancelPlacement();
    this.selectBuilding(null);
    this.mode = "visiting";
    this.visitingCity = res.data;
    this.cityScene.syncUnlockedZones(res.data.unlockedZones);
    this.cityScene.syncBuildings(res.data.buildings, null);
    this.ui.setContextBanner(
      `<span>Visiting <strong>${res.data.username}</strong> (${res.data.playerId}) \u2014 LV ${res.data.level}</span>
       <button class="btn-danger" id="ctx-attack">Attack City \u2694\uFE0F</button>
       <button class="btn-primary" id="ctx-home">Return Home</button>`,
      (el) => {
        el.querySelector("#ctx-attack")?.addEventListener("click", () => this.startBattle(res.data.playerId));
        el.querySelector("#ctx-home")?.addEventListener("click", () => this.returnHome());
      }
    );
    this.updateHandleState();
  }
  returnHome() {
    if (this.battle.isActive()) return;
    this.cancelPlacement();
    this.selectBuilding(null);
    this.renderHomeCity();
    this.updateHandleState();
  }
  startBattle(playerId) {
    const res = this.backend.getPlayerCitySnapshot(playerId);
    if (!res.ok || !res.data) {
      this.ui.toast("Target city unavailable.", "error");
      return;
    }
    this.cancelPlacement();
    this.selectBuilding(null);
    this.mode = "battle";
    this.ui.setContextBanner(null);
    this.ui.setBattleModeVisible(true);
    this.battle.startBattle(res.data);
    this.ui.toast(`Battle started vs ${res.data.username}! Tap the green perimeter or click Deploy Squad.`, "info");
    this.updateHandleState();
  }
  stepSimulation(dt) {
    this.simTickAccum += dt;
    if (this.simTickAccum >= 0.5) {
      this.simTickAccum = 0;
      const changed = this.backend.tickSimulation(Date.now());
      if (changed && this.mode === "home") {
        const acc = this.backend.getActiveAccount();
        this.cityScene.syncBuildings(acc.buildings, this.selectedBuildingUid);
        this.ui.refreshHud();
      }
    }
    if (this.mode === "home" && this.placingType) {
      const { gx, gz } = this.cityScene.getGhostGridCoords();
      const check = this.backend.canPlaceBuilding(this.backend.getActiveAccount(), this.placingType, gx, gz);
      this.cityScene.updateGhostPosition(gx, gz, check.ok);
    }
    if (this.mode === "battle" && this.battle.isActive()) {
      this.battle.update(dt);
    }
    const soldiers = this.battle.getActiveSoldiersVisuals();
    this.cityScene.update(dt, this.mode === "battle", this.mode === "home", soldiers);
    const activeBuildings = this.mode === "battle" ? this.battle.getBattleBuildings() : this.mode === "visiting" && this.visitingCity ? this.visitingCity.buildings : this.backend.getActiveAccount().buildings;
    this.minimap.render(
      activeBuildings,
      soldiers.map((s) => ({ x: s.x, z: s.z, unitType: s.unitType })),
      this.mode === "battle",
      { x: this.cityScene.controls.target.x, z: this.cityScene.controls.target.z }
    );
    this.updateHandleState();
  }
  startLoop() {
    const tick = (now) => {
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
  updateHandleState() {
    if (!window.game) return;
    const acc = this.backend.getActiveAccount();
    const bSnap = this.battle.getSnapshot();
    window.game.state.screen = this.screen;
    window.game.state.mode = this.mode;
    window.game.state.score = acc.trophies;
    window.game.state.coins = Math.floor(acc.resources.coins);
    window.game.state.materials = Math.floor(acc.resources.materials);
    window.game.state.level = acc.level;
    window.game.state.buildingCount = acc.buildings.filter((b) => b.type !== "road").length;
    window.game.state.battleActive = bSnap.active;
    window.game.state.battleTimeRemaining = Math.round(bSnap.timeRemainingSec);
    window.game.state.battleDestruction = bSnap.destructionPercent;
    window.game.state.activeSoldiers = bSnap.soldiers.length;
    window.game.state.playerId = acc.playerId;
    window.game.state.username = acc.username;
  }
  registerWindowHandle() {
    window.game = {
      state: {
        screen: "title",
        mode: "home",
        score: 0,
        coins: 0,
        materials: 0,
        level: 1,
        buildingCount: 0,
        battleActive: false,
        battleTimeRemaining: 0,
        battleDestruction: 0,
        activeSoldiers: 0,
        playerId: "",
        username: ""
      },
      sim: (seconds) => {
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
        if (this.screen === "title") this.enterGameplay();
        const rivals = this.backend.getDirectoryPlayers();
        if (rivals.length > 0) {
          this.startBattle(rivals[0].playerId);
          void this.battle.deploySquadWave();
        }
      },
      openModal: (tab) => {
        if (this.screen === "title") this.enterGameplay();
        this.ui.openModal(tab);
      }
    };
  }
};
var game = new MyCityGame();
void game.boot();
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vc3JjL21haW4udHMiLCAiLi4vLi4vb3B0L3BpbGxvd2ZvcnQvd2ViLWtpdC9wbGF0Zm9ybS50cyIsICIuLi9zcmMvZGF0YS9jYXRhbG9nLnRzIiwgIi4uL3NyYy9hcGkvR2FtZUJhY2tlbmQudHMiLCAiLi4vLi4vb3B0L3BpbGxvd2ZvcnQvd2ViLWtpdC9hdWRpby50cyIsICIuLi9zcmMvYXVkaW8vU291bmRFbmdpbmUudHMiLCAiLi4vc3JjL2JhdHRsZS9CYXR0bGVTeXN0ZW0udHMiLCAiLi4vc3JjL3VpL0dhbWVVSS50cyIsICIuLi9zcmMvdWkvTWluaW1hcC50cyIsICIuLi9zcmMvd29ybGQvQ2l0eVNjZW5lLnRzIiwgIi4uL3NyYy93b3JsZC9zaGFkZXJXYXJtdXAudHMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbImltcG9ydCAqIGFzIFRIUkVFIGZyb20gJ3RocmVlJztcbmltcG9ydCB7IEdhbWVCYWNrZW5kIH0gZnJvbSAnLi9hcGkvR2FtZUJhY2tlbmQnO1xuaW1wb3J0IHsgU291bmRFbmdpbmUgfSBmcm9tICcuL2F1ZGlvL1NvdW5kRW5naW5lJztcbmltcG9ydCB7IEJhdHRsZVN5c3RlbSB9IGZyb20gJy4vYmF0dGxlL0JhdHRsZVN5c3RlbSc7XG5pbXBvcnQgeyBCVUlMRElOR1MgfSBmcm9tICcuL2RhdGEvY2F0YWxvZyc7XG5pbXBvcnQgdHlwZSB7IEJ1aWxkaW5nVHlwZUlkLCBQbGF5ZXJBY2NvdW50LCBVbml0VHlwZUlkIH0gZnJvbSAnLi90eXBlcyc7XG5pbXBvcnQgeyBHYW1lVUkgfSBmcm9tICcuL3VpL0dhbWVVSSc7XG5pbXBvcnQgeyBNaW5pbWFwIH0gZnJvbSAnLi91aS9NaW5pbWFwJztcbmltcG9ydCB7IENpdHlTY2VuZSB9IGZyb20gJy4vd29ybGQvQ2l0eVNjZW5lJztcblxuY2xhc3MgTXlDaXR5R2FtZSB7XG4gIHByaXZhdGUgYmFja2VuZCA9IG5ldyBHYW1lQmFja2VuZCgpO1xuICBwcml2YXRlIHNvdW5kID0gbmV3IFNvdW5kRW5naW5lKCk7XG4gIHByaXZhdGUgY2l0eVNjZW5lOiBDaXR5U2NlbmU7XG4gIHByaXZhdGUgYmF0dGxlOiBCYXR0bGVTeXN0ZW07XG4gIHByaXZhdGUgbWluaW1hcDogTWluaW1hcDtcbiAgcHJpdmF0ZSB1aTogR2FtZVVJO1xuXG4gIHByaXZhdGUgdGltZXIgPSBuZXcgVEhSRUUuVGltZXIoKTtcbiAgcHJpdmF0ZSByYWZJZCA9IDA7XG4gIHByaXZhdGUgcGF1c2VkID0gZmFsc2U7XG4gIHByaXZhdGUgc2NyZWVuOiAndGl0bGUnIHwgJ3BsYXlpbmcnIHwgJ2dhbWVvdmVyJyA9ICd0aXRsZSc7XG4gIHByaXZhdGUgbW9kZTogJ2hvbWUnIHwgJ3Zpc2l0aW5nJyB8ICdiYXR0bGUnID0gJ2hvbWUnO1xuICBwcml2YXRlIHZpc2l0aW5nQ2l0eTogUGxheWVyQWNjb3VudCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHNlbGVjdGVkQnVpbGRpbmdVaWQ6IHN0cmluZyB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHBsYWNpbmdUeXBlOiBCdWlsZGluZ1R5cGVJZCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHBsYWNpbmdSb3RhdGlvbiA9IDA7XG4gIHByaXZhdGUgc2ltVGlja0FjY3VtID0gMDtcblxuICBjb25zdHJ1Y3RvcigpIHtcbiAgICBjb25zdCBjYW52YXMgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZ2FtZS1jYW52YXMnKSBhcyBIVE1MQ2FudmFzRWxlbWVudDtcbiAgICBjb25zdCBvdmVybGF5ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3dvcmxkLW92ZXJsYXknKSBhcyBIVE1MRWxlbWVudDtcbiAgICBjb25zdCBtaW5pbWFwQ2FudmFzID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21pbmltYXAtY2FudmFzJykgYXMgSFRNTENhbnZhc0VsZW1lbnQ7XG5cbiAgICB0aGlzLmNpdHlTY2VuZSA9IG5ldyBDaXR5U2NlbmUoY2FudmFzLCBvdmVybGF5KTtcbiAgICB0aGlzLmJhdHRsZSA9IG5ldyBCYXR0bGVTeXN0ZW0odGhpcy5iYWNrZW5kLCB0aGlzLmNpdHlTY2VuZSwgdGhpcy5zb3VuZCk7XG4gICAgdGhpcy5taW5pbWFwID0gbmV3IE1pbmltYXAobWluaW1hcENhbnZhcywgKGd4LCBneikgPT4ge1xuICAgICAgdGhpcy5jaXR5U2NlbmUucGFuQ2FtZXJhVG9HcmlkKGd4LCBneik7XG4gICAgfSk7XG5cbiAgICB0aGlzLnVpID0gbmV3IEdhbWVVSSh0aGlzLmJhY2tlbmQsIHRoaXMuc291bmQsIHtcbiAgICAgIG9uU3RhcnRHYW1lOiAoKSA9PiB0aGlzLmVudGVyR2FtZXBsYXkoKSxcbiAgICAgIG9uQmVnaW5QbGFjZW1lbnQ6ICh0eXBlKSA9PiB0aGlzLmJlZ2luUGxhY2VtZW50KHR5cGUpLFxuICAgICAgb25DYW5jZWxQbGFjZW1lbnQ6ICgpID0+IHRoaXMuY2FuY2VsUGxhY2VtZW50KCksXG4gICAgICBvblJvdGF0ZVBsYWNlbWVudDogKCkgPT4gdGhpcy5yb3RhdGVQbGFjZW1lbnQoKSxcbiAgICAgIG9uVmlzaXRDaXR5OiAocGxheWVySWQpID0+IHRoaXMudmlzaXRDaXR5KHBsYXllcklkKSxcbiAgICAgIG9uUmV0dXJuSG9tZTogKCkgPT4gdGhpcy5yZXR1cm5Ib21lKCksXG4gICAgICBvblN0YXJ0QmF0dGxlOiAocGxheWVySWQpID0+IHRoaXMuc3RhcnRCYXR0bGUocGxheWVySWQpLFxuICAgICAgb25TZWxlY3RCYXR0bGVVbml0OiAodSkgPT4gdGhpcy5iYXR0bGUuc2V0U2VsZWN0ZWRVbml0KHUpLFxuICAgICAgb25EZXBsb3lXYXZlOiAoKSA9PiB7XG4gICAgICAgIHZvaWQgdGhpcy5iYXR0bGUuZGVwbG95U3F1YWRXYXZlKCkudGhlbigoY291bnQpID0+IHtcbiAgICAgICAgICBpZiAoY291bnQgPT09IDApIHRoaXMudWkudG9hc3QoJ05vIHJlbWFpbmluZyB0cm9vcHMgdG8gZGVwbG95IScsICd3YXJuJyk7XG4gICAgICAgIH0pO1xuICAgICAgfSxcbiAgICAgIG9uUmV0cmVhdEJhdHRsZTogKCkgPT4ge1xuICAgICAgICB2b2lkIHRoaXMuYmF0dGxlLnJldHJlYXQoKTtcbiAgICAgIH0sXG4gICAgICBvblNlbGVjdEJ1aWxkaW5nOiAodWlkKSA9PiB0aGlzLnNlbGVjdEJ1aWxkaW5nKHVpZCksXG4gICAgICBvblNldHRpbmdzQ2hhbmdlZDogKCkgPT4gdGhpcy5hcHBseUFsbFNldHRpbmdzKCksXG4gICAgfSk7XG5cbiAgICB0aGlzLmJpbmRDYWxsYmFja3MoKTtcbiAgICB0aGlzLnJlZ2lzdGVyV2luZG93SGFuZGxlKCk7XG4gIH1cblxuICBwcml2YXRlIGJpbmRDYWxsYmFja3MoKTogdm9pZCB7XG4gICAgdGhpcy5iYWNrZW5kLnN1YnNjcmliZSgoKSA9PiB7XG4gICAgICB0aGlzLnVpLnJlZnJlc2hIdWQoKTtcbiAgICAgIGlmICh0aGlzLm1vZGUgPT09ICdob21lJykge1xuICAgICAgICBjb25zdCBhY2MgPSB0aGlzLmJhY2tlbmQuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgICAgICB0aGlzLmNpdHlTY2VuZS5zeW5jVW5sb2NrZWRab25lcyhhY2MudW5sb2NrZWRab25lcyk7XG4gICAgICAgIHRoaXMuY2l0eVNjZW5lLnN5bmNCdWlsZGluZ3MoYWNjLmJ1aWxkaW5ncywgdGhpcy5zZWxlY3RlZEJ1aWxkaW5nVWlkKTtcbiAgICAgICAgaWYgKHRoaXMuc2VsZWN0ZWRCdWlsZGluZ1VpZCkge1xuICAgICAgICAgIGNvbnN0IGIgPSBhY2MuYnVpbGRpbmdzLmZpbmQoKHgpID0+IHgudWlkID09PSB0aGlzLnNlbGVjdGVkQnVpbGRpbmdVaWQpID8/IG51bGw7XG4gICAgICAgICAgdGhpcy51aS5zaG93QnVpbGRpbmdJbnNwZWN0b3IoYiwgdHJ1ZSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICAgIHRoaXMudXBkYXRlSGFuZGxlU3RhdGUoKTtcbiAgICB9KTtcblxuICAgIHRoaXMuY2l0eVNjZW5lLm9uQnVpbGRpbmdDbGljayA9ICh1aWQpID0+IHtcbiAgICAgIGlmICh0aGlzLnNjcmVlbiAhPT0gJ3BsYXlpbmcnIHx8IHRoaXMubW9kZSA9PT0gJ2JhdHRsZScpIHJldHVybjtcbiAgICAgIHRoaXMuc291bmQucGxheVNmeCgnY2xpY2snKTtcbiAgICAgIHRoaXMuc2VsZWN0QnVpbGRpbmcodWlkKTtcbiAgICB9O1xuXG4gICAgdGhpcy5jaXR5U2NlbmUub25Db2xsZWN0QmFkZ2VDbGljayA9IGFzeW5jICh1aWQpID0+IHtcbiAgICAgIGlmICh0aGlzLm1vZGUgIT09ICdob21lJykgcmV0dXJuO1xuICAgICAgY29uc3QgcmVzID0gYXdhaXQgdGhpcy5iYWNrZW5kLmNvbGxlY3RGcm9tQnVpbGRpbmcodWlkKTtcbiAgICAgIGlmIChyZXMub2sgJiYgcmVzLmRhdGEpIHtcbiAgICAgICAgdGhpcy5zb3VuZC5wbGF5U2Z4KCdjb2xsZWN0Jyk7XG4gICAgICAgIHRoaXMudWkudG9hc3QoYENvbGxlY3RlZCArJHtyZXMuZGF0YS5hbW91bnR9ICR7cmVzLmRhdGEucmVzb3VyY2V9IWAsICdzdWNjZXNzJyk7XG4gICAgICB9XG4gICAgfTtcblxuICAgIHRoaXMuY2l0eVNjZW5lLm9uVGlsZUNsaWNrID0gYXN5bmMgKGd4LCBneiwgd3gsIHd6KSA9PiB7XG4gICAgICBpZiAodGhpcy5zY3JlZW4gIT09ICdwbGF5aW5nJykgcmV0dXJuO1xuXG4gICAgICBpZiAodGhpcy5tb2RlID09PSAnYmF0dGxlJykge1xuICAgICAgICBjb25zdCBkZXBsb3llZCA9IGF3YWl0IHRoaXMuYmF0dGxlLmRlcGxveVVuaXRBdCh3eCwgd3opO1xuICAgICAgICBpZiAoIWRlcGxveWVkKSB7XG4gICAgICAgICAgdGhpcy51aS50b2FzdCgnTm8gdW5pdHMgb2YgdGhhdCB0eXBlIGxlZnQhIFNlbGVjdCBhbm90aGVyIHRyb29wLicsICd3YXJuJyk7XG4gICAgICAgIH1cbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuXG4gICAgICBpZiAodGhpcy5tb2RlID09PSAnaG9tZScgJiYgdGhpcy5wbGFjaW5nVHlwZSkge1xuICAgICAgICBjb25zdCByZXMgPSBhd2FpdCB0aGlzLmJhY2tlbmQucGxhY2VCdWlsZGluZyh0aGlzLnBsYWNpbmdUeXBlLCBneCwgZ3osIHRoaXMucGxhY2luZ1JvdGF0aW9uKTtcbiAgICAgICAgaWYgKHJlcy5vayAmJiByZXMuZGF0YSkge1xuICAgICAgICAgIHRoaXMuc291bmQucGxheVNmeCgncGxhY2UnKTtcbiAgICAgICAgICBjb25zdCBwb3MgPSB0aGlzLmNpdHlTY2VuZS5ncmlkVG9Xb3JsZChneCwgZ3osIEJVSUxESU5HU1t0aGlzLnBsYWNpbmdUeXBlXS5mb290cHJpbnQpO1xuICAgICAgICAgIHRoaXMuY2l0eVNjZW5lLnNwYXduQnVyc3QocG9zLngsIDAuOCwgcG9zLnosIDB4ZmJiZjI0LCAxNCk7XG4gICAgICAgICAgdGhpcy51aS50b2FzdChgQ29uc3RydWN0aW5nICR7QlVJTERJTkdTW3RoaXMucGxhY2luZ1R5cGVdLm5hbWV9IWAsICdzdWNjZXNzJyk7XG4gICAgICAgICAgaWYgKHRoaXMucGxhY2luZ1R5cGUgIT09ICdyb2FkJyAmJiB0aGlzLnBsYWNpbmdUeXBlICE9PSAnd2FsbCcpIHtcbiAgICAgICAgICAgIHRoaXMuY2FuY2VsUGxhY2VtZW50KCk7XG4gICAgICAgICAgfVxuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIHRoaXMudWkudG9hc3QocmVzLmVycm9yID8/ICdDYW5ub3QgYnVpbGQgaGVyZS4nLCAnZXJyb3InKTtcbiAgICAgICAgfVxuICAgICAgICByZXR1cm47XG4gICAgICB9XG5cbiAgICAgIC8vIENsaWNraW5nIGVtcHR5IGdyb3VuZCBkZXNlbGVjdHMgY3VycmVudCBidWlsZGluZ1xuICAgICAgdGhpcy5zZWxlY3RCdWlsZGluZyhudWxsKTtcbiAgICB9O1xuXG4gICAgdGhpcy5iYXR0bGUub25IdWRVcGRhdGUgPSAoc25hcCkgPT4ge1xuICAgICAgdGhpcy51aS51cGRhdGVCYXR0bGVIdWQoc25hcCk7XG4gICAgICB0aGlzLnVwZGF0ZUhhbmRsZVN0YXRlKCk7XG4gICAgfTtcblxuICAgIHRoaXMuYmF0dGxlLm9uQmF0dGxlRW5kID0gKHJlc3VsdCkgPT4ge1xuICAgICAgdGhpcy51aS5zZXRCYXR0bGVNb2RlVmlzaWJsZShmYWxzZSk7XG4gICAgICB0aGlzLm1vZGUgPSAnaG9tZSc7XG4gICAgICB0aGlzLnVpLnNob3dCYXR0bGVSZXN1bHRNb2RhbChyZXN1bHQpO1xuICAgICAgdGhpcy5yZW5kZXJIb21lQ2l0eSgpO1xuICAgICAgdGhpcy51cGRhdGVIYW5kbGVTdGF0ZSgpO1xuICAgIH07XG5cbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigna2V5ZG93bicsIChlKSA9PiB7XG4gICAgICBpZiAodGhpcy5zY3JlZW4gIT09ICdwbGF5aW5nJykgcmV0dXJuO1xuICAgICAgaWYgKGUua2V5ID09PSAncicgfHwgZS5rZXkgPT09ICdSJykge1xuICAgICAgICBpZiAodGhpcy5wbGFjaW5nVHlwZSkgdGhpcy5yb3RhdGVQbGFjZW1lbnQoKTtcbiAgICAgIH0gZWxzZSBpZiAoZS5rZXkgPT09ICdFc2NhcGUnKSB7XG4gICAgICAgIHRoaXMuY2FuY2VsUGxhY2VtZW50KCk7XG4gICAgICAgIHRoaXMuc2VsZWN0QnVpbGRpbmcobnVsbCk7XG4gICAgICAgIHRoaXMudWkuY2xvc2VNb2RhbCgpO1xuICAgICAgfVxuICAgIH0pO1xuXG4gICAgZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcigndmlzaWJpbGl0eWNoYW5nZScsICgpID0+IHtcbiAgICAgIGlmIChkb2N1bWVudC5oaWRkZW4pIHtcbiAgICAgICAgdGhpcy5wYXVzZWQgPSB0cnVlO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5wYXVzZWQgPSBmYWxzZTtcbiAgICAgICAgdGhpcy50aW1lci5yZXNldCgpO1xuICAgICAgfVxuICAgIH0pO1xuICB9XG5cbiAgYXN5bmMgYm9vdCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBjb25zdCBhY2MgPSBhd2FpdCB0aGlzLmJhY2tlbmQuaW5pdCgpO1xuICAgIGF3YWl0IFByb21pc2UuYWxsKFt0aGlzLmNpdHlTY2VuZS5sb2FkQXNzZXRzKCksIHRoaXMuc291bmQucHJlbG9hZCgpXSk7XG4gICAgdGhpcy5hcHBseUFsbFNldHRpbmdzKCk7XG4gICAgdGhpcy5yZW5kZXJIb21lQ2l0eSgpO1xuICAgIHRoaXMudWkuc2V0UmVhZHlUb1N0YXJ0KGFjYyk7XG4gICAgdGhpcy51cGRhdGVIYW5kbGVTdGF0ZSgpO1xuICAgIHRoaXMuc3RhcnRMb29wKCk7XG4gIH1cblxuICBwcml2YXRlIGFwcGx5QWxsU2V0dGluZ3MoKTogdm9pZCB7XG4gICAgY29uc3QgcyA9IHRoaXMuYmFja2VuZC5nZXRBY3RpdmVBY2NvdW50KCkuc2V0dGluZ3M7XG4gICAgdGhpcy5jaXR5U2NlbmUuYXBwbHlTZXR0aW5ncyhzKTtcbiAgICB0aGlzLnNvdW5kLmFwcGx5U2V0dGluZ3Mocyk7XG4gIH1cblxuICBwcml2YXRlIGVudGVyR2FtZXBsYXkoKTogdm9pZCB7XG4gICAgdGhpcy5zY3JlZW4gPSAncGxheWluZyc7XG4gICAgdGhpcy5jaXR5U2NlbmUuc2V0VGl0bGVBdXRvT3JiaXQoZmFsc2UpO1xuICAgIHRoaXMuc291bmQudW5sb2NrQW5kU3RhcnQoJ2NpdHknKTtcbiAgICB0aGlzLnVpLnNob3dHYW1lcGxheSgpO1xuICAgIHRoaXMucmVuZGVySG9tZUNpdHkoKTtcbiAgICB0aGlzLnVwZGF0ZUhhbmRsZVN0YXRlKCk7XG4gIH1cblxuICBwcml2YXRlIHJlbmRlckhvbWVDaXR5KCk6IHZvaWQge1xuICAgIHRoaXMubW9kZSA9ICdob21lJztcbiAgICB0aGlzLnZpc2l0aW5nQ2l0eSA9IG51bGw7XG4gICAgY29uc3QgYWNjID0gdGhpcy5iYWNrZW5kLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICB0aGlzLmNpdHlTY2VuZS5zZXRCYXR0bGVEZXBsb3lSaW5nVmlzaWJsZShmYWxzZSk7XG4gICAgdGhpcy5jaXR5U2NlbmUuY2xlYXJBbGxTb2xkaWVycygpO1xuICAgIHRoaXMuY2l0eVNjZW5lLnN5bmNVbmxvY2tlZFpvbmVzKGFjYy51bmxvY2tlZFpvbmVzKTtcbiAgICB0aGlzLmNpdHlTY2VuZS5zeW5jQnVpbGRpbmdzKGFjYy5idWlsZGluZ3MsIHRoaXMuc2VsZWN0ZWRCdWlsZGluZ1VpZCk7XG4gICAgdGhpcy51aS5zZXRDb250ZXh0QmFubmVyKG51bGwpO1xuICAgIHRoaXMuYXBwbHlBbGxTZXR0aW5ncygpO1xuICB9XG5cbiAgcHJpdmF0ZSBzZWxlY3RCdWlsZGluZyh1aWQ6IHN0cmluZyB8IG51bGwpOiB2b2lkIHtcbiAgICB0aGlzLnNlbGVjdGVkQnVpbGRpbmdVaWQgPSB1aWQ7XG4gICAgY29uc3Qgc291cmNlID0gdGhpcy5tb2RlID09PSAndmlzaXRpbmcnICYmIHRoaXMudmlzaXRpbmdDaXR5ID8gdGhpcy52aXNpdGluZ0NpdHkgOiB0aGlzLmJhY2tlbmQuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIHRoaXMuY2l0eVNjZW5lLnN5bmNCdWlsZGluZ3Moc291cmNlLmJ1aWxkaW5ncywgdGhpcy5zZWxlY3RlZEJ1aWxkaW5nVWlkKTtcbiAgICBjb25zdCBiID0gdWlkID8gc291cmNlLmJ1aWxkaW5ncy5maW5kKCh4KSA9PiB4LnVpZCA9PT0gdWlkKSA/PyBudWxsIDogbnVsbDtcbiAgICB0aGlzLnVpLnNob3dCdWlsZGluZ0luc3BlY3RvcihiLCB0aGlzLm1vZGUgPT09ICdob21lJyk7XG4gIH1cblxuICBwcml2YXRlIGJlZ2luUGxhY2VtZW50KHR5cGU6IEJ1aWxkaW5nVHlwZUlkKTogdm9pZCB7XG4gICAgaWYgKHRoaXMubW9kZSAhPT0gJ2hvbWUnKSB0aGlzLnJldHVybkhvbWUoKTtcbiAgICB0aGlzLnNlbGVjdEJ1aWxkaW5nKG51bGwpO1xuICAgIHRoaXMucGxhY2luZ1R5cGUgPSB0eXBlO1xuICAgIHRoaXMucGxhY2luZ1JvdGF0aW9uID0gMDtcbiAgICB0aGlzLmNpdHlTY2VuZS5zZXRQbGFjZW1lbnRHaG9zdCh0eXBlLCB0aGlzLnBsYWNpbmdSb3RhdGlvbik7XG4gICAgY29uc3QgZGVmID0gQlVJTERJTkdTW3R5cGVdO1xuICAgIHRoaXMudWkuc2V0Q29udGV4dEJhbm5lcihcbiAgICAgIGA8c3Bhbj5QbGFjaW5nIDxzdHJvbmc+JHtkZWYubmFtZX08L3N0cm9uZz4gXHUyMDE0IFRhcC9DbGljayBhIGdyZWVuIHRpbGU8L3NwYW4+XG4gICAgICAgPGJ1dHRvbiBjbGFzcz1cImJ0bi1zZWNvbmRhcnlcIiBpZD1cImN0eC1yb3RhdGVcIj5Sb3RhdGUgKFIpPC9idXR0b24+XG4gICAgICAgPGJ1dHRvbiBjbGFzcz1cImJ0bi1kYW5nZXJcIiBpZD1cImN0eC1jYW5jZWxcIj5DYW5jZWw8L2J1dHRvbj5gLFxuICAgICAgKGVsKSA9PiB7XG4gICAgICAgIGVsLnF1ZXJ5U2VsZWN0b3IoJyNjdHgtcm90YXRlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4gdGhpcy5yb3RhdGVQbGFjZW1lbnQoKSk7XG4gICAgICAgIGVsLnF1ZXJ5U2VsZWN0b3IoJyNjdHgtY2FuY2VsJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4gdGhpcy5jYW5jZWxQbGFjZW1lbnQoKSk7XG4gICAgICB9XG4gICAgKTtcbiAgfVxuXG4gIHByaXZhdGUgcm90YXRlUGxhY2VtZW50KCk6IHZvaWQge1xuICAgIGlmICghdGhpcy5wbGFjaW5nVHlwZSkgcmV0dXJuO1xuICAgIHRoaXMucGxhY2luZ1JvdGF0aW9uID0gKHRoaXMucGxhY2luZ1JvdGF0aW9uICsgMSkgJSA0O1xuICAgIHRoaXMuY2l0eVNjZW5lLnNldFBsYWNlbWVudEdob3N0KHRoaXMucGxhY2luZ1R5cGUsIHRoaXMucGxhY2luZ1JvdGF0aW9uKTtcbiAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ2NsaWNrJyk7XG4gIH1cblxuICBwcml2YXRlIGNhbmNlbFBsYWNlbWVudCgpOiB2b2lkIHtcbiAgICB0aGlzLnBsYWNpbmdUeXBlID0gbnVsbDtcbiAgICB0aGlzLmNpdHlTY2VuZS5zZXRQbGFjZW1lbnRHaG9zdChudWxsLCAwKTtcbiAgICBpZiAodGhpcy5tb2RlID09PSAnaG9tZScpIHRoaXMudWkuc2V0Q29udGV4dEJhbm5lcihudWxsKTtcbiAgfVxuXG4gIHByaXZhdGUgdmlzaXRDaXR5KHBsYXllcklkOiBzdHJpbmcpOiB2b2lkIHtcbiAgICBjb25zdCByZXMgPSB0aGlzLmJhY2tlbmQuZ2V0UGxheWVyQ2l0eVNuYXBzaG90KHBsYXllcklkKTtcbiAgICBpZiAoIXJlcy5vayB8fCAhcmVzLmRhdGEpIHtcbiAgICAgIHRoaXMudWkudG9hc3QocmVzLmVycm9yID8/ICdDb3VsZCBub3QgdmlzaXQgY2l0eS4nLCAnZXJyb3InKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgdGhpcy5jYW5jZWxQbGFjZW1lbnQoKTtcbiAgICB0aGlzLnNlbGVjdEJ1aWxkaW5nKG51bGwpO1xuICAgIHRoaXMubW9kZSA9ICd2aXNpdGluZyc7XG4gICAgdGhpcy52aXNpdGluZ0NpdHkgPSByZXMuZGF0YTtcbiAgICB0aGlzLmNpdHlTY2VuZS5zeW5jVW5sb2NrZWRab25lcyhyZXMuZGF0YS51bmxvY2tlZFpvbmVzKTtcbiAgICB0aGlzLmNpdHlTY2VuZS5zeW5jQnVpbGRpbmdzKHJlcy5kYXRhLmJ1aWxkaW5ncywgbnVsbCk7XG4gICAgdGhpcy51aS5zZXRDb250ZXh0QmFubmVyKFxuICAgICAgYDxzcGFuPlZpc2l0aW5nIDxzdHJvbmc+JHtyZXMuZGF0YS51c2VybmFtZX08L3N0cm9uZz4gKCR7cmVzLmRhdGEucGxheWVySWR9KSBcdTIwMTQgTFYgJHtyZXMuZGF0YS5sZXZlbH08L3NwYW4+XG4gICAgICAgPGJ1dHRvbiBjbGFzcz1cImJ0bi1kYW5nZXJcIiBpZD1cImN0eC1hdHRhY2tcIj5BdHRhY2sgQ2l0eSBcdTI2OTRcdUZFMEY8L2J1dHRvbj5cbiAgICAgICA8YnV0dG9uIGNsYXNzPVwiYnRuLXByaW1hcnlcIiBpZD1cImN0eC1ob21lXCI+UmV0dXJuIEhvbWU8L2J1dHRvbj5gLFxuICAgICAgKGVsKSA9PiB7XG4gICAgICAgIGVsLnF1ZXJ5U2VsZWN0b3IoJyNjdHgtYXR0YWNrJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4gdGhpcy5zdGFydEJhdHRsZShyZXMuZGF0YSEucGxheWVySWQpKTtcbiAgICAgICAgZWwucXVlcnlTZWxlY3RvcignI2N0eC1ob21lJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4gdGhpcy5yZXR1cm5Ib21lKCkpO1xuICAgICAgfVxuICAgICk7XG4gICAgdGhpcy51cGRhdGVIYW5kbGVTdGF0ZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSByZXR1cm5Ib21lKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLmJhdHRsZS5pc0FjdGl2ZSgpKSByZXR1cm47XG4gICAgdGhpcy5jYW5jZWxQbGFjZW1lbnQoKTtcbiAgICB0aGlzLnNlbGVjdEJ1aWxkaW5nKG51bGwpO1xuICAgIHRoaXMucmVuZGVySG9tZUNpdHkoKTtcbiAgICB0aGlzLnVwZGF0ZUhhbmRsZVN0YXRlKCk7XG4gIH1cblxuICBwcml2YXRlIHN0YXJ0QmF0dGxlKHBsYXllcklkOiBzdHJpbmcpOiB2b2lkIHtcbiAgICBjb25zdCByZXMgPSB0aGlzLmJhY2tlbmQuZ2V0UGxheWVyQ2l0eVNuYXBzaG90KHBsYXllcklkKTtcbiAgICBpZiAoIXJlcy5vayB8fCAhcmVzLmRhdGEpIHtcbiAgICAgIHRoaXMudWkudG9hc3QoJ1RhcmdldCBjaXR5IHVuYXZhaWxhYmxlLicsICdlcnJvcicpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICB0aGlzLmNhbmNlbFBsYWNlbWVudCgpO1xuICAgIHRoaXMuc2VsZWN0QnVpbGRpbmcobnVsbCk7XG4gICAgdGhpcy5tb2RlID0gJ2JhdHRsZSc7XG4gICAgdGhpcy51aS5zZXRDb250ZXh0QmFubmVyKG51bGwpO1xuICAgIHRoaXMudWkuc2V0QmF0dGxlTW9kZVZpc2libGUodHJ1ZSk7XG4gICAgdGhpcy5iYXR0bGUuc3RhcnRCYXR0bGUocmVzLmRhdGEpO1xuICAgIHRoaXMudWkudG9hc3QoYEJhdHRsZSBzdGFydGVkIHZzICR7cmVzLmRhdGEudXNlcm5hbWV9ISBUYXAgdGhlIGdyZWVuIHBlcmltZXRlciBvciBjbGljayBEZXBsb3kgU3F1YWQuYCwgJ2luZm8nKTtcbiAgICB0aGlzLnVwZGF0ZUhhbmRsZVN0YXRlKCk7XG4gIH1cblxuICBwcml2YXRlIHN0ZXBTaW11bGF0aW9uKGR0OiBudW1iZXIpOiB2b2lkIHtcbiAgICAvLyBQZXJpb2RpYyBlY29ub215ICYgdHJhaW5pbmcgcXVldWUgdGlja1xuICAgIHRoaXMuc2ltVGlja0FjY3VtICs9IGR0O1xuICAgIGlmICh0aGlzLnNpbVRpY2tBY2N1bSA+PSAwLjUpIHtcbiAgICAgIHRoaXMuc2ltVGlja0FjY3VtID0gMDtcbiAgICAgIGNvbnN0IGNoYW5nZWQgPSB0aGlzLmJhY2tlbmQudGlja1NpbXVsYXRpb24oRGF0ZS5ub3coKSk7XG4gICAgICBpZiAoY2hhbmdlZCAmJiB0aGlzLm1vZGUgPT09ICdob21lJykge1xuICAgICAgICBjb25zdCBhY2MgPSB0aGlzLmJhY2tlbmQuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgICAgICB0aGlzLmNpdHlTY2VuZS5zeW5jQnVpbGRpbmdzKGFjYy5idWlsZGluZ3MsIHRoaXMuc2VsZWN0ZWRCdWlsZGluZ1VpZCk7XG4gICAgICAgIHRoaXMudWkucmVmcmVzaEh1ZCgpO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIFVwZGF0ZSBnaG9zdCBwbGFjZW1lbnQgdmFsaWRpdHlcbiAgICBpZiAodGhpcy5tb2RlID09PSAnaG9tZScgJiYgdGhpcy5wbGFjaW5nVHlwZSkge1xuICAgICAgY29uc3QgeyBneCwgZ3ogfSA9IHRoaXMuY2l0eVNjZW5lLmdldEdob3N0R3JpZENvb3JkcygpO1xuICAgICAgY29uc3QgY2hlY2sgPSB0aGlzLmJhY2tlbmQuY2FuUGxhY2VCdWlsZGluZyh0aGlzLmJhY2tlbmQuZ2V0QWN0aXZlQWNjb3VudCgpLCB0aGlzLnBsYWNpbmdUeXBlLCBneCwgZ3opO1xuICAgICAgdGhpcy5jaXR5U2NlbmUudXBkYXRlR2hvc3RQb3NpdGlvbihneCwgZ3osIGNoZWNrLm9rKTtcbiAgICB9XG5cbiAgICAvLyBVcGRhdGUgcmVhbC10aW1lIGJhdHRsZVxuICAgIGlmICh0aGlzLm1vZGUgPT09ICdiYXR0bGUnICYmIHRoaXMuYmF0dGxlLmlzQWN0aXZlKCkpIHtcbiAgICAgIHRoaXMuYmF0dGxlLnVwZGF0ZShkdCk7XG4gICAgfVxuXG4gICAgY29uc3Qgc29sZGllcnMgPSB0aGlzLmJhdHRsZS5nZXRBY3RpdmVTb2xkaWVyc1Zpc3VhbHMoKTtcbiAgICB0aGlzLmNpdHlTY2VuZS51cGRhdGUoZHQsIHRoaXMubW9kZSA9PT0gJ2JhdHRsZScsIHRoaXMubW9kZSA9PT0gJ2hvbWUnLCBzb2xkaWVycyk7XG5cbiAgICAvLyBVcGRhdGUgbGl2ZSBtaW5pbWFwXG4gICAgY29uc3QgYWN0aXZlQnVpbGRpbmdzID1cbiAgICAgIHRoaXMubW9kZSA9PT0gJ2JhdHRsZSdcbiAgICAgICAgPyB0aGlzLmJhdHRsZS5nZXRCYXR0bGVCdWlsZGluZ3MoKVxuICAgICAgICA6IHRoaXMubW9kZSA9PT0gJ3Zpc2l0aW5nJyAmJiB0aGlzLnZpc2l0aW5nQ2l0eVxuICAgICAgICA/IHRoaXMudmlzaXRpbmdDaXR5LmJ1aWxkaW5nc1xuICAgICAgICA6IHRoaXMuYmFja2VuZC5nZXRBY3RpdmVBY2NvdW50KCkuYnVpbGRpbmdzO1xuXG4gICAgdGhpcy5taW5pbWFwLnJlbmRlcihcbiAgICAgIGFjdGl2ZUJ1aWxkaW5ncyxcbiAgICAgIHNvbGRpZXJzLm1hcCgocykgPT4gKHsgeDogcy54LCB6OiBzLnosIHVuaXRUeXBlOiBzLnVuaXRUeXBlIH0pKSxcbiAgICAgIHRoaXMubW9kZSA9PT0gJ2JhdHRsZScsXG4gICAgICB7IHg6IHRoaXMuY2l0eVNjZW5lLmNvbnRyb2xzLnRhcmdldC54LCB6OiB0aGlzLmNpdHlTY2VuZS5jb250cm9scy50YXJnZXQueiB9XG4gICAgKTtcblxuICAgIHRoaXMudXBkYXRlSGFuZGxlU3RhdGUoKTtcbiAgfVxuXG4gIHByaXZhdGUgc3RhcnRMb29wKCk6IHZvaWQge1xuICAgIGNvbnN0IHRpY2sgPSAobm93OiBudW1iZXIpID0+IHtcbiAgICAgIHRoaXMucmFmSWQgPSByZXF1ZXN0QW5pbWF0aW9uRnJhbWUodGljayk7XG4gICAgICB0aGlzLnRpbWVyLnVwZGF0ZShub3cpO1xuICAgICAgY29uc3QgZHQgPSBNYXRoLm1pbigwLjA1LCB0aGlzLnRpbWVyLmdldERlbHRhKCkpO1xuICAgICAgaWYgKCF0aGlzLnBhdXNlZCkge1xuICAgICAgICB0aGlzLnN0ZXBTaW11bGF0aW9uKGR0KTtcbiAgICAgIH1cbiAgICAgIHRoaXMuY2l0eVNjZW5lLnJlbmRlcigpO1xuICAgIH07XG4gICAgdGhpcy5yYWZJZCA9IHJlcXVlc3RBbmltYXRpb25GcmFtZSh0aWNrKTtcbiAgfVxuXG4gIHByaXZhdGUgdXBkYXRlSGFuZGxlU3RhdGUoKTogdm9pZCB7XG4gICAgaWYgKCF3aW5kb3cuZ2FtZSkgcmV0dXJuO1xuICAgIGNvbnN0IGFjYyA9IHRoaXMuYmFja2VuZC5nZXRBY3RpdmVBY2NvdW50KCk7XG4gICAgY29uc3QgYlNuYXAgPSB0aGlzLmJhdHRsZS5nZXRTbmFwc2hvdCgpO1xuICAgIHdpbmRvdy5nYW1lLnN0YXRlLnNjcmVlbiA9IHRoaXMuc2NyZWVuO1xuICAgIHdpbmRvdy5nYW1lLnN0YXRlLm1vZGUgPSB0aGlzLm1vZGU7XG4gICAgd2luZG93LmdhbWUuc3RhdGUuc2NvcmUgPSBhY2MudHJvcGhpZXM7XG4gICAgd2luZG93LmdhbWUuc3RhdGUuY29pbnMgPSBNYXRoLmZsb29yKGFjYy5yZXNvdXJjZXMuY29pbnMpO1xuICAgIHdpbmRvdy5nYW1lLnN0YXRlLm1hdGVyaWFscyA9IE1hdGguZmxvb3IoYWNjLnJlc291cmNlcy5tYXRlcmlhbHMpO1xuICAgIHdpbmRvdy5nYW1lLnN0YXRlLmxldmVsID0gYWNjLmxldmVsO1xuICAgIHdpbmRvdy5nYW1lLnN0YXRlLmJ1aWxkaW5nQ291bnQgPSBhY2MuYnVpbGRpbmdzLmZpbHRlcigoYikgPT4gYi50eXBlICE9PSAncm9hZCcpLmxlbmd0aDtcbiAgICB3aW5kb3cuZ2FtZS5zdGF0ZS5iYXR0bGVBY3RpdmUgPSBiU25hcC5hY3RpdmU7XG4gICAgd2luZG93LmdhbWUuc3RhdGUuYmF0dGxlVGltZVJlbWFpbmluZyA9IE1hdGgucm91bmQoYlNuYXAudGltZVJlbWFpbmluZ1NlYyk7XG4gICAgd2luZG93LmdhbWUuc3RhdGUuYmF0dGxlRGVzdHJ1Y3Rpb24gPSBiU25hcC5kZXN0cnVjdGlvblBlcmNlbnQ7XG4gICAgd2luZG93LmdhbWUuc3RhdGUuYWN0aXZlU29sZGllcnMgPSBiU25hcC5zb2xkaWVycy5sZW5ndGg7XG4gICAgd2luZG93LmdhbWUuc3RhdGUucGxheWVySWQgPSBhY2MucGxheWVySWQ7XG4gICAgd2luZG93LmdhbWUuc3RhdGUudXNlcm5hbWUgPSBhY2MudXNlcm5hbWU7XG4gIH1cblxuICBwcml2YXRlIHJlZ2lzdGVyV2luZG93SGFuZGxlKCk6IHZvaWQge1xuICAgIHdpbmRvdy5nYW1lID0ge1xuICAgICAgc3RhdGU6IHtcbiAgICAgICAgc2NyZWVuOiAndGl0bGUnLFxuICAgICAgICBtb2RlOiAnaG9tZScsXG4gICAgICAgIHNjb3JlOiAwLFxuICAgICAgICBjb2luczogMCxcbiAgICAgICAgbWF0ZXJpYWxzOiAwLFxuICAgICAgICBsZXZlbDogMSxcbiAgICAgICAgYnVpbGRpbmdDb3VudDogMCxcbiAgICAgICAgYmF0dGxlQWN0aXZlOiBmYWxzZSxcbiAgICAgICAgYmF0dGxlVGltZVJlbWFpbmluZzogMCxcbiAgICAgICAgYmF0dGxlRGVzdHJ1Y3Rpb246IDAsXG4gICAgICAgIGFjdGl2ZVNvbGRpZXJzOiAwLFxuICAgICAgICBwbGF5ZXJJZDogJycsXG4gICAgICAgIHVzZXJuYW1lOiAnJyxcbiAgICAgIH0sXG4gICAgICBzaW06IChzZWNvbmRzOiBudW1iZXIpID0+IHtcbiAgICAgICAgY29uc3Qgc3RlcHMgPSBNYXRoLm1heCgxLCBNYXRoLnJvdW5kKHNlY29uZHMgKiA2MCkpO1xuICAgICAgICBjb25zdCBkdCA9IHNlY29uZHMgLyBzdGVwcztcbiAgICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBzdGVwczsgaSsrKSB7XG4gICAgICAgICAgdGhpcy5zdGVwU2ltdWxhdGlvbihkdCk7XG4gICAgICAgIH1cbiAgICAgIH0sXG4gICAgICBwYXVzZTogKCkgPT4ge1xuICAgICAgICB0aGlzLnBhdXNlZCA9IHRydWU7XG4gICAgICB9LFxuICAgICAgcmVzdW1lOiAoKSA9PiB7XG4gICAgICAgIHRoaXMucGF1c2VkID0gZmFsc2U7XG4gICAgICB9LFxuICAgICAgc3RhcnRCYXR0bGVXaXRoRmlyc3RSaXZhbDogKCkgPT4ge1xuICAgICAgICBpZiAodGhpcy5zY3JlZW4gPT09ICd0aXRsZScpIHRoaXMuZW50ZXJHYW1lcGxheSgpO1xuICAgICAgICBjb25zdCByaXZhbHMgPSB0aGlzLmJhY2tlbmQuZ2V0RGlyZWN0b3J5UGxheWVycygpO1xuICAgICAgICBpZiAocml2YWxzLmxlbmd0aCA+IDApIHtcbiAgICAgICAgICB0aGlzLnN0YXJ0QmF0dGxlKHJpdmFsc1swXS5wbGF5ZXJJZCk7XG4gICAgICAgICAgdm9pZCB0aGlzLmJhdHRsZS5kZXBsb3lTcXVhZFdhdmUoKTtcbiAgICAgICAgfVxuICAgICAgfSxcbiAgICAgIG9wZW5Nb2RhbDogKHRhYjogc3RyaW5nKSA9PiB7XG4gICAgICAgIGlmICh0aGlzLnNjcmVlbiA9PT0gJ3RpdGxlJykgdGhpcy5lbnRlckdhbWVwbGF5KCk7XG4gICAgICAgIHRoaXMudWkub3Blbk1vZGFsKHRhYik7XG4gICAgICB9LFxuICAgIH07XG4gIH1cbn1cblxuY29uc3QgZ2FtZSA9IG5ldyBNeUNpdHlHYW1lKCk7XG52b2lkIGdhbWUuYm9vdCgpO1xuIiwgIi8qKlxuICogQGZpbGVvdmVydmlldyBQbGF0Zm9ybSBzdG9yYWdlLCBhdXRvLXNhdmUsIGFuZCB0b3VjaC1nYW1lcGFkIGhlbHBlcnMgZm9yXG4gKiBQaWxsb3dmb3J0IFdlYiBnYW1lcy5cbiAqXG4gKiBXcmFwcyBgd2luZG93LnBpbGxvd2ZvcnQ/LnN0b3JhZ2VgICh3aXRoIGEgc2FmZSBgbG9jYWxTdG9yYWdlYCBmYWxsYmFjayBmb3JcbiAqIGxvY2FsIHBsYXl0ZXN0cyBhbmQgc3RhbmRhbG9uZSBwcmV2aWV3cykgYW5kIGB3aW5kb3cucGlsbG93Zm9ydD8uZ2FtZXBhZGBcbiAqIHNvIGdhbWVzIGRvIG5vdCBuZWVkIHRvIHJlLWltcGxlbWVudCBwZXJzaXN0ZW5jZSBwbHVtYmluZyBvciByZWFkIFNESyBgLmQudHNgXG4gKiBmaWxlcyBvbiBldmVyeSBidWlsZC5cbiAqL1xuXG4vKiogQSB0b3VjaC1nYW1lcGFkIGJ1dHRvbiBzcGVjIG1hdGNoaW5nIGBwaWxsb3dmb3J0L2dhbWVwYWQuZC50c2AuICovXG5leHBvcnQgdHlwZSBHYW1lcGFkQnV0dG9uID0gdHJ1ZSB8IHN0cmluZyB8IHtsYWJlbDogc3RyaW5nOyBrZXk6IHN0cmluZ307XG5cbi8qKiBUb3VjaC1nYW1lcGFkIGNvbnRyb2wgbGF5b3V0IG1hdGNoaW5nIGBwaWxsb3dmb3J0L2dhbWVwYWQuZC50c2AuICovXG5leHBvcnQgaW50ZXJmYWNlIEdhbWVwYWRDb250cm9scyB7XG4gIGRwYWQ/OiB0cnVlIHwgJ2Fycm93cycgfCAnd2FzZCc7XG4gIGE/OiBHYW1lcGFkQnV0dG9uO1xuICBiPzogR2FtZXBhZEJ1dHRvbjtcbiAgeD86IEdhbWVwYWRCdXR0b247XG4gIHk/OiBHYW1lcGFkQnV0dG9uO1xuICBsb29rPzogKGR4OiBudW1iZXIsIGR5OiBudW1iZXIpID0+IHZvaWQ7XG4gIHpvb20/OiB0cnVlO1xufVxuXG4vKiogT3B0aW9ucyBmb3IgcmVnaXN0ZXJBdXRvU2F2ZSgpLCBtYXRjaGluZyBgcGlsbG93Zm9ydC9zdG9yYWdlLmQudHNgLiAqL1xuZXhwb3J0IGludGVyZmFjZSBBdXRvU2F2ZU9wdGlvbnMge1xuICAvKiogUGVyaW9kaWMgc2F2ZSBpbnRlcnZhbCBpbiBtcyAoZGVmYXVsdCAxMDAwMCwgbWluIDEwMDA7IDAgZGlzYWJsZXMpLiAqL1xuICBpbnRlcnZhbE1zPzogbnVtYmVyO1xuICAvKiogV2hlbiBzZXQsIHBlcnNpc3RzIHRoZSBjYWxsYmFjaydzIHJldHVybiB2YWx1ZSB1bmRlciB0aGlzIHNpbmdsZSBrZXkuICovXG4gIGtleT86IHN0cmluZztcbn1cblxuLyoqIENhbGxiYWNrIHBhc3NlZCB0byByZWdpc3RlckF1dG9TYXZlKCkuICovXG5leHBvcnQgdHlwZSBBdXRvU2F2ZUNhbGxiYWNrID0gKFxuICByZWFzb246IHN0cmluZyxcbikgPT5cbiAgfCBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPlxuICB8IHVua25vd25cbiAgfCB2b2lkXG4gIHwgUHJvbWlzZTxSZWNvcmQ8c3RyaW5nLCB1bmtub3duPiB8IHVua25vd24gfCB2b2lkPjtcblxuaW50ZXJmYWNlIFBpbGxvd2ZvcnRTdG9yYWdlIHtcbiAgZ2V0PFQgPSB1bmtub3duPihrZXk6IHN0cmluZywgZGVmYXVsdFZhbHVlPzogVCk6IFByb21pc2U8VCB8IG51bGw+O1xuICBzZXQ8VD4oa2V5OiBzdHJpbmcsIHZhbHVlOiBUKTogUHJvbWlzZTxUPjtcbiAgZGVsZXRlKGtleTogc3RyaW5nKTogUHJvbWlzZTx2b2lkPjtcbiAgb25BdXRvU2F2ZShjYWxsYmFjazogQXV0b1NhdmVDYWxsYmFjaywgb3B0aW9ucz86IEF1dG9TYXZlT3B0aW9ucyk6ICgpID0+IHZvaWQ7XG59XG5cbmludGVyZmFjZSBQaWxsb3dmb3J0R2xvYmFsIHtcbiAgc3RvcmFnZT86IFBpbGxvd2ZvcnRTdG9yYWdlO1xuICBnYW1lcGFkPzoge1xuICAgIHNldENvbnRyb2xzKGNvbnRyb2xzOiBHYW1lcGFkQ29udHJvbHMgfCBudWxsKTogdm9pZDtcbiAgfTtcbn1cblxuLyoqXG4gKiBNYXggdGltZSAobXMpIHRvIHdhaXQgZm9yIHRoZSBwYXJlbnQtZnJhbWUgc3RvcmFnZSBicmlkZ2UgYmVmb3JlIGZhbGxpbmcgYmFja1xuICogdG8gYGxvY2FsU3RvcmFnZWAuIFByZXZlbnRzIDE1cyBmcmVlemVzIHdoZW4gYSBnYW1lIGlzIGVtYmVkZGVkIGluIGFuIGlmcmFtZVxuICogd2l0aG91dCBQaWxsb3dmb3J0J3Mgc3RvcmFnZSBob3N0IChlLmcuIFppcGxpbmUgU3hTIG9yIENyb3dkUGl4KS5cbiAqL1xuY29uc3QgSE9TVF9TVE9SQUdFX1RJTUVPVVRfTVMgPSAyMDAwO1xuXG4vKiogU3RvcmFnZSBpbnN0YW5jZXMgdGhhdCB0aW1lZCBvdXQgd2l0aCBubyBob3N0IHJlc3BvbmRlciAoY2lyY3VpdCBicmVha2VyKS4gKi9cbmNvbnN0IHRpbWVkT3V0U3RvcmFnZXMgPSBuZXcgV2Vha1NldDxQaWxsb3dmb3J0U3RvcmFnZT4oKTtcblxuZnVuY3Rpb24gZ2V0UGlsbG93Zm9ydCgpOiBQaWxsb3dmb3J0R2xvYmFsIHwgdW5kZWZpbmVkIHtcbiAgcmV0dXJuIChnbG9iYWxUaGlzIGFzIHtwaWxsb3dmb3J0PzogUGlsbG93Zm9ydEdsb2JhbH0pLnBpbGxvd2ZvcnQ7XG59XG5cbmZ1bmN0aW9uIGNhbGxIb3N0U3RvcmFnZTxUPihcbiAgc3RvcmFnZTogUGlsbG93Zm9ydFN0b3JhZ2UsXG4gIGZuOiAoKSA9PiBQcm9taXNlPFQ+LFxuKTogUHJvbWlzZTxUPiB7XG4gIGlmICh0aW1lZE91dFN0b3JhZ2VzLmhhcyhzdG9yYWdlKSkge1xuICAgIHJldHVybiBQcm9taXNlLnJlamVjdChuZXcgRXJyb3IoJ0hvc3Qgc3RvcmFnZSB0aW1lZCBvdXQnKSk7XG4gIH1cbiAgcmV0dXJuIG5ldyBQcm9taXNlPFQ+KChyZXNvbHZlLCByZWplY3QpID0+IHtcbiAgICBsZXQgc2V0dGxlZCA9IGZhbHNlO1xuICAgIGNvbnN0IHRpbWVyID0gc2V0VGltZW91dCgoKSA9PiB7XG4gICAgICBpZiAoc2V0dGxlZCkgcmV0dXJuO1xuICAgICAgc2V0dGxlZCA9IHRydWU7XG4gICAgICB0aW1lZE91dFN0b3JhZ2VzLmFkZChzdG9yYWdlKTtcbiAgICAgIGNvbnNvbGUud2FybihcbiAgICAgICAgJ1t3ZWIta2l0XSBob3N0IHN0b3JhZ2UgdGltZWQgb3V0OyBmYWxsaW5nIGJhY2sgdG8gbG9jYWxTdG9yYWdlIGZvciB0aGlzIHNlc3Npb24uJyxcbiAgICAgICk7XG4gICAgICByZWplY3QobmV3IEVycm9yKCdIb3N0IHN0b3JhZ2UgdGltZWQgb3V0JykpO1xuICAgIH0sIEhPU1RfU1RPUkFHRV9USU1FT1VUX01TKTtcblxuICAgIFByb21pc2UucmVzb2x2ZSgpXG4gICAgICAudGhlbihmbilcbiAgICAgIC50aGVuKFxuICAgICAgICAodmFsdWUpID0+IHtcbiAgICAgICAgICBjbGVhclRpbWVvdXQodGltZXIpO1xuICAgICAgICAgIGlmICghc2V0dGxlZCkge1xuICAgICAgICAgICAgc2V0dGxlZCA9IHRydWU7XG4gICAgICAgICAgICByZXNvbHZlKHZhbHVlKTtcbiAgICAgICAgICB9XG4gICAgICAgIH0sXG4gICAgICAgIChlcnIpID0+IHtcbiAgICAgICAgICBjbGVhclRpbWVvdXQodGltZXIpO1xuICAgICAgICAgIGlmICghc2V0dGxlZCkge1xuICAgICAgICAgICAgc2V0dGxlZCA9IHRydWU7XG4gICAgICAgICAgICByZWplY3QoZXJyKTtcbiAgICAgICAgICB9XG4gICAgICAgIH0sXG4gICAgICApO1xuICB9KTtcbn1cblxuZnVuY3Rpb24gcmVhZExvY2FsU3RvcmFnZTxUPihrZXk6IHN0cmluZywgZGVmYXVsdFZhbHVlOiBUKTogVCB7XG4gIHRyeSB7XG4gICAgY29uc3QgcmF3ID0gZ2xvYmFsVGhpcy5sb2NhbFN0b3JhZ2U/LmdldEl0ZW0oa2V5KTtcbiAgICBpZiAocmF3ID09PSBudWxsIHx8IHJhdyA9PT0gdW5kZWZpbmVkKSByZXR1cm4gZGVmYXVsdFZhbHVlO1xuICAgIHJldHVybiBKU09OLnBhcnNlKHJhdykgYXMgVDtcbiAgfSBjYXRjaCB7XG4gICAgcmV0dXJuIGRlZmF1bHRWYWx1ZTtcbiAgfVxufVxuXG5mdW5jdGlvbiB3cml0ZUxvY2FsU3RvcmFnZShrZXk6IHN0cmluZywgdmFsdWU6IHVua25vd24pOiB2b2lkIHtcbiAgdHJ5IHtcbiAgICBpZiAodmFsdWUgPT09IHVuZGVmaW5lZCkge1xuICAgICAgZ2xvYmFsVGhpcy5sb2NhbFN0b3JhZ2U/LnJlbW92ZUl0ZW0oa2V5KTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgY29uc3Qgc2VyaWFsaXplZCA9IEpTT04uc3RyaW5naWZ5KHZhbHVlKTtcbiAgICBpZiAoc2VyaWFsaXplZCAhPT0gdW5kZWZpbmVkKSB7XG4gICAgICBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8uc2V0SXRlbShrZXksIHNlcmlhbGl6ZWQpO1xuICAgIH1cbiAgfSBjYXRjaCB7XG4gICAgLy8gT3BhcXVlIGJsb2I6IGlmcmFtZXMgYW5kIHF1b3RhIGVycm9ycyB0aHJvdzsgaWdub3JlIHNhZmVseS5cbiAgfVxufVxuXG4vKipcbiAqIFJlYWRzIHBlcnNpc3RlZCBKU09OIGZvciBga2V5YCwgZmFsbGluZyBiYWNrIHRvIGBsb2NhbFN0b3JhZ2VgIGFuZCB0aGVuXG4gKiBgZGVmYXVsdFZhbHVlYCB3aGVuIG1pc3Npbmcgb3IgdW5yZWFkYWJsZS5cbiAqL1xuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGxvYWRTdGF0ZTxUPihrZXk6IHN0cmluZywgZGVmYXVsdFZhbHVlOiBUKTogUHJvbWlzZTxUPiB7XG4gIGNvbnN0IHN0b3JhZ2UgPSBnZXRQaWxsb3dmb3J0KCk/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlPy5nZXQpIHtcbiAgICB0cnkge1xuICAgICAgY29uc3QgdmFsdWUgPSBhd2FpdCBjYWxsSG9zdFN0b3JhZ2Uoc3RvcmFnZSwgKCkgPT5cbiAgICAgICAgc3RvcmFnZS5nZXQ8VD4oa2V5LCBkZWZhdWx0VmFsdWUpLFxuICAgICAgKTtcbiAgICAgIHJldHVybiB2YWx1ZSA9PT0gbnVsbCB8fCB2YWx1ZSA9PT0gdW5kZWZpbmVkID8gZGVmYXVsdFZhbHVlIDogdmFsdWU7XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBGYWxsIHRocm91Z2ggdG8gbG9jYWxTdG9yYWdlIGZhbGxiYWNrLlxuICAgIH1cbiAgfVxuICByZXR1cm4gcmVhZExvY2FsU3RvcmFnZShrZXksIGRlZmF1bHRWYWx1ZSk7XG59XG5cbi8qKlxuICogUGVyc2lzdHMgSlNPTi1zZXJpYWxpemFibGUgYHZhbHVlYCB1bmRlciBga2V5YCB2aWEgcGxhdGZvcm0gc3RvcmFnZSwgZmFsbGluZ1xuICogYmFjayB0byBgbG9jYWxTdG9yYWdlYC4gTmV2ZXIgdGhyb3dzIG9uIHN0b3JhZ2UgdW5hdmFpbGFiaWxpdHkuXG4gKi9cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiBzYXZlU3RhdGU8VD4oa2V5OiBzdHJpbmcsIHZhbHVlOiBUKTogUHJvbWlzZTxUPiB7XG4gIGNvbnN0IHN0b3JhZ2UgPSBnZXRQaWxsb3dmb3J0KCk/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlPy5zZXQpIHtcbiAgICB0cnkge1xuICAgICAgcmV0dXJuIGF3YWl0IGNhbGxIb3N0U3RvcmFnZShzdG9yYWdlLCAoKSA9PiBzdG9yYWdlLnNldChrZXksIHZhbHVlKSk7XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBGYWxsIHRocm91Z2ggdG8gbG9jYWxTdG9yYWdlIGZhbGxiYWNrLlxuICAgIH1cbiAgfVxuICB3cml0ZUxvY2FsU3RvcmFnZShrZXksIHZhbHVlKTtcbiAgcmV0dXJuIHZhbHVlO1xufVxuXG4vKiogRGVsZXRlcyBga2V5YCBmcm9tIHBsYXRmb3JtIHN0b3JhZ2UgKG9yIGBsb2NhbFN0b3JhZ2VgIGZhbGxiYWNrKS4gKi9cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiBkZWxldGVTdGF0ZShrZXk6IHN0cmluZyk6IFByb21pc2U8dm9pZD4ge1xuICBjb25zdCBzdG9yYWdlID0gZ2V0UGlsbG93Zm9ydCgpPy5zdG9yYWdlO1xuICBpZiAoc3RvcmFnZT8uZGVsZXRlKSB7XG4gICAgdHJ5IHtcbiAgICAgIGF3YWl0IGNhbGxIb3N0U3RvcmFnZShzdG9yYWdlLCAoKSA9PiBzdG9yYWdlLmRlbGV0ZShrZXkpKTtcbiAgICAgIHJldHVybjtcbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIEZhbGwgdGhyb3VnaCB0byBsb2NhbFN0b3JhZ2UgZmFsbGJhY2suXG4gICAgfVxuICB9XG4gIHRyeSB7XG4gICAgZ2xvYmFsVGhpcy5sb2NhbFN0b3JhZ2U/LnJlbW92ZUl0ZW0oa2V5KTtcbiAgfSBjYXRjaCB7XG4gICAgLy8gSWdub3JlIGluIG9wYXF1ZSBpZnJhbWVzLlxuICB9XG59XG5cbmZ1bmN0aW9uIG1pcnJvckF1dG9TYXZlVG9Mb2NhbFN0b3JhZ2UoXG4gIGRhdGE6IHVua25vd24sXG4gIG9wdGlvbnM6IEF1dG9TYXZlT3B0aW9ucyxcbik6IHZvaWQge1xuICBpZiAoZGF0YSA9PT0gdW5kZWZpbmVkIHx8IGRhdGEgPT09IG51bGwpIHJldHVybjtcbiAgaWYgKG9wdGlvbnMua2V5KSB7XG4gICAgd3JpdGVMb2NhbFN0b3JhZ2Uob3B0aW9ucy5rZXksIGRhdGEpO1xuICB9IGVsc2UgaWYgKHR5cGVvZiBkYXRhID09PSAnb2JqZWN0JyAmJiAhQXJyYXkuaXNBcnJheShkYXRhKSkge1xuICAgIGZvciAoY29uc3QgW2ssIHZdIG9mIE9iamVjdC5lbnRyaWVzKGRhdGEgYXMgUmVjb3JkPHN0cmluZywgdW5rbm93bj4pKSB7XG4gICAgICBpZiAodiAhPT0gdW5kZWZpbmVkKSB3cml0ZUxvY2FsU3RvcmFnZShrLCB2KTtcbiAgICB9XG4gIH1cbn1cblxuYXN5bmMgZnVuY3Rpb24gcGVyc2lzdEF1dG9TYXZlUmVzdWx0KFxuICBkYXRhOiB1bmtub3duLFxuICBvcHRpb25zOiBBdXRvU2F2ZU9wdGlvbnMsXG4pOiBQcm9taXNlPHZvaWQ+IHtcbiAgaWYgKGRhdGEgPT09IHVuZGVmaW5lZCB8fCBkYXRhID09PSBudWxsKSByZXR1cm47XG4gIGlmIChvcHRpb25zLmtleSkge1xuICAgIGF3YWl0IHNhdmVTdGF0ZShvcHRpb25zLmtleSwgZGF0YSk7XG4gIH0gZWxzZSBpZiAodHlwZW9mIGRhdGEgPT09ICdvYmplY3QnICYmICFBcnJheS5pc0FycmF5KGRhdGEpKSB7XG4gICAgYXdhaXQgUHJvbWlzZS5hbGwoXG4gICAgICBPYmplY3QuZW50cmllcyhkYXRhIGFzIFJlY29yZDxzdHJpbmcsIHVua25vd24+KVxuICAgICAgICAuZmlsdGVyKChbLCB2XSkgPT4gdiAhPT0gdW5kZWZpbmVkKVxuICAgICAgICAubWFwKChbaywgdl0pID0+IHNhdmVTdGF0ZShrLCB2KSksXG4gICAgKTtcbiAgfVxufVxuXG4vKipcbiAqIFJlZ2lzdGVycyBhbiBhdXRvLXNhdmUgY2FsbGJhY2sgdXNpbmcgYHBpbGxvd2ZvcnQuc3RvcmFnZS5vbkF1dG9TYXZlYCB3aGVuXG4gKiBhdmFpbGFibGUsIG9yIGZhbGxzIGJhY2sgdG8gYHZpc2liaWxpdHljaGFuZ2VgLCBgcGFnZWhpZGVgLCBhbmQgYSBwZXJpb2RpY1xuICogdGltZXIgd3JpdGluZyB0aHJvdWdoIGBzYXZlU3RhdGVgLiBSZXR1cm5zIGB1bnN1YnNjcmliZSgpYC5cbiAqL1xuZXhwb3J0IGZ1bmN0aW9uIHJlZ2lzdGVyQXV0b1NhdmUoXG4gIGNhbGxiYWNrOiBBdXRvU2F2ZUNhbGxiYWNrLFxuICBvcHRpb25zOiBBdXRvU2F2ZU9wdGlvbnMgPSB7fSxcbik6ICgpID0+IHZvaWQge1xuICBjb25zdCBzdG9yYWdlID0gZ2V0UGlsbG93Zm9ydCgpPy5zdG9yYWdlO1xuICBpZiAoc3RvcmFnZT8ub25BdXRvU2F2ZSAmJiAhdGltZWRPdXRTdG9yYWdlcy5oYXMoc3RvcmFnZSkpIHtcbiAgICByZXR1cm4gc3RvcmFnZS5vbkF1dG9TYXZlKGFzeW5jIChyZWFzb24pID0+IHtcbiAgICAgIGNvbnN0IGRhdGEgPSBhd2FpdCBjYWxsYmFjayhyZWFzb24pO1xuICAgICAgaWYgKHRpbWVkT3V0U3RvcmFnZXMuaGFzKHN0b3JhZ2UpKSB7XG4gICAgICAgIGF3YWl0IHBlcnNpc3RBdXRvU2F2ZVJlc3VsdChkYXRhLCBvcHRpb25zKTtcbiAgICAgICAgcmV0dXJuIHVuZGVmaW5lZDtcbiAgICAgIH1cbiAgICAgIC8vIE1pcnJvciB0byBsb2NhbFN0b3JhZ2UgKGNhdWdodCBuby1vcCBpbiByZWFsIFBpbGxvd2ZvcnQgZ2FtZSBpZnJhbWVzKVxuICAgICAgLy8gc28gaG9zdGxlc3MgaWZyYW1lcyBzdGlsbCBwZXJzaXN0IGlmIG5vIGVhcmxpZXIgcmVhZCB0aW1lZCBvdXQsIHdoaWxlXG4gICAgICAvLyByZXR1cm5pbmcgYGRhdGFgIHByZXNlcnZlcyBzdG9yYWdlLmpzJ3Mgc2V0QmF0Y2ggKyBmbHVzaEltbWVkaWF0ZS5cbiAgICAgIG1pcnJvckF1dG9TYXZlVG9Mb2NhbFN0b3JhZ2UoZGF0YSwgb3B0aW9ucyk7XG4gICAgICByZXR1cm4gZGF0YTtcbiAgICB9LCBvcHRpb25zKTtcbiAgfVxuXG4gIGxldCBkaXNwb3NlZCA9IGZhbHNlO1xuICBjb25zdCBydW4gPSBhc3luYyAocmVhc29uOiBzdHJpbmcpID0+IHtcbiAgICBpZiAoZGlzcG9zZWQpIHJldHVybjtcbiAgICB0cnkge1xuICAgICAgY29uc3QgZGF0YSA9IGF3YWl0IGNhbGxiYWNrKHJlYXNvbik7XG4gICAgICBhd2FpdCBwZXJzaXN0QXV0b1NhdmVSZXN1bHQoZGF0YSwgb3B0aW9ucyk7XG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcbiAgICAgIGNvbnNvbGUuZXJyb3IoJ1t3ZWIta2l0XSBhdXRvLXNhdmU6JywgZXJyb3IpO1xuICAgIH1cbiAgfTtcblxuICBjb25zdCBhYm9ydCA9IG5ldyBBYm9ydENvbnRyb2xsZXIoKTtcbiAgY29uc3QgbGlzdGVuZXJPcHRzID0ge3NpZ25hbDogYWJvcnQuc2lnbmFsfTtcbiAgY29uc3QgZG9jID0gKGdsb2JhbFRoaXMgYXMge2RvY3VtZW50PzogRG9jdW1lbnR9KS5kb2N1bWVudDtcbiAgY29uc3Qgd2luID0gKGdsb2JhbFRoaXMgYXMge3dpbmRvdz86IFdpbmRvd30pLndpbmRvdztcbiAgZG9jPy5hZGRFdmVudExpc3RlbmVyKFxuICAgICd2aXNpYmlsaXR5Y2hhbmdlJyxcbiAgICAoKSA9PiB7XG4gICAgICBpZiAoZG9jPy52aXNpYmlsaXR5U3RhdGUgPT09ICdoaWRkZW4nKSB2b2lkIHJ1bigndmlzaWJpbGl0eWNoYW5nZScpO1xuICAgIH0sXG4gICAgbGlzdGVuZXJPcHRzLFxuICApO1xuICB3aW4/LmFkZEV2ZW50TGlzdGVuZXIoJ3BhZ2VoaWRlJywgKCkgPT4gdm9pZCBydW4oJ3BhZ2VoaWRlJyksIGxpc3RlbmVyT3B0cyk7XG5cbiAgY29uc3QgcmF3SW50ZXJ2YWwgPSBvcHRpb25zLmludGVydmFsTXMgPz8gMTAwMDA7XG4gIGxldCB0aW1lcjogUmV0dXJuVHlwZTx0eXBlb2Ygc2V0SW50ZXJ2YWw+IHwgbnVsbCA9IG51bGw7XG4gIGlmIChOdW1iZXIuaXNGaW5pdGUocmF3SW50ZXJ2YWwpICYmIHJhd0ludGVydmFsID4gMCkge1xuICAgIGNvbnN0IGNsYW1wZWRNcyA9IE1hdGgubWF4KDEwMDAsIHJhd0ludGVydmFsKTtcbiAgICB0aW1lciA9IHNldEludGVydmFsKCgpID0+IHZvaWQgcnVuKCdpbnRlcnZhbCcpLCBjbGFtcGVkTXMpO1xuICB9XG5cbiAgcmV0dXJuICgpID0+IHtcbiAgICBkaXNwb3NlZCA9IHRydWU7XG4gICAgYWJvcnQuYWJvcnQoKTtcbiAgICBpZiAodGltZXIgIT09IG51bGwpIGNsZWFySW50ZXJ2YWwodGltZXIpO1xuICB9O1xufVxuXG4vKipcbiAqIFNob3dzIG9yIHVwZGF0ZXMgdG91Y2ggY29udHJvbHMgb24gcGhvbmVzLCBvciBoaWRlcyB0aGVtIHdoZW4gYG51bGxgLlxuICogU2FmZSBuby1vcCB3aGVuIHRoZSB0b3VjaC1nYW1lcGFkIHNjcmlwdCBpcyBub3QgbG9hZGVkLlxuICovXG5leHBvcnQgZnVuY3Rpb24gc2V0VG91Y2hDb250cm9scyhjb250cm9sczogR2FtZXBhZENvbnRyb2xzIHwgbnVsbCk6IHZvaWQge1xuICB0cnkge1xuICAgIChcbiAgICAgIGdsb2JhbFRoaXMgYXMge3BpbGxvd2ZvcnQ/OiBQaWxsb3dmb3J0R2xvYmFsfVxuICAgICkucGlsbG93Zm9ydD8uZ2FtZXBhZD8uc2V0Q29udHJvbHMoY29udHJvbHMpO1xuICB9IGNhdGNoIHtcbiAgICAvLyBJZ25vcmUgaWYgdG91Y2gtZ2FtZXBhZCBob3N0IHNjcmlwdCBpcyB1bmF2YWlsYWJsZS5cbiAgfVxufVxuIiwgImltcG9ydCB0eXBlIHtcbiAgQnVpbGRpbmdEZWZpbml0aW9uLFxuICBCdWlsZGluZ1R5cGVJZCxcbiAgTWlzc2lvblByb2dyZXNzLFxuICBQbGFjZWRCdWlsZGluZyxcbiAgUmVzb3VyY2VDb3N0LFxuICBTaG9wSXRlbSxcbiAgVW5pdERlZmluaXRpb24sXG4gIFVuaXRUeXBlSWQsXG59IGZyb20gJy4uL3R5cGVzJztcblxuZXhwb3J0IGNvbnN0IEdSSURfU0laRSA9IDE2OyAvLyAxNngxNiBncmlkLCB0aWxlIHNpemUgMi4wIHdvcmxkIHVuaXRzXG5leHBvcnQgY29uc3QgVElMRV9TSVpFID0gMi4wO1xuXG5leHBvcnQgY29uc3QgTEFORF9aT05FUzogQXJyYXk8e1xuICBpZDogc3RyaW5nO1xuICBuYW1lOiBzdHJpbmc7XG4gIGNvc3RDb2luczogbnVtYmVyO1xuICBjb3N0TWF0ZXJpYWxzOiBudW1iZXI7XG4gIG1pblg6IG51bWJlcjtcbiAgbWF4WDogbnVtYmVyO1xuICBtaW5aOiBudW1iZXI7XG4gIG1heFo6IG51bWJlcjtcbn0+ID0gW1xuICB7IGlkOiAnY2VudGVyJywgbmFtZTogJ0NlbnRyYWwgRGlzdHJpY3QnLCBjb3N0Q29pbnM6IDAsIGNvc3RNYXRlcmlhbHM6IDAsIG1pblg6IDMsIG1heFg6IDEyLCBtaW5aOiAzLCBtYXhaOiAxMiB9LFxuICB7IGlkOiAnbm9ydGgnLCBuYW1lOiAnTm9ydGggSGlnaGxhbmRzJywgY29zdENvaW5zOiA0NTAsIGNvc3RNYXRlcmlhbHM6IDIyMCwgbWluWDogMywgbWF4WDogMTIsIG1pblo6IDAsIG1heFo6IDIgfSxcbiAgeyBpZDogJ3NvdXRoJywgbmFtZTogJ1NvdXRoIEhhcmJvcicsIGNvc3RDb2luczogNDUwLCBjb3N0TWF0ZXJpYWxzOiAyMjAsIG1pblg6IDMsIG1heFg6IDEyLCBtaW5aOiAxMywgbWF4WjogMTUgfSxcbiAgeyBpZDogJ3dlc3QnLCBuYW1lOiAnV2VzdCBWYWxsZXknLCBjb3N0Q29pbnM6IDU1MCwgY29zdE1hdGVyaWFsczogMjYwLCBtaW5YOiAwLCBtYXhYOiAyLCBtaW5aOiAwLCBtYXhaOiAxNSB9LFxuICB7IGlkOiAnZWFzdCcsIG5hbWU6ICdFYXN0IFJpdmVyc2lkZScsIGNvc3RDb2luczogNTUwLCBjb3N0TWF0ZXJpYWxzOiAyNjAsIG1pblg6IDEzLCBtYXhYOiAxNSwgbWluWjogMCwgbWF4WjogMTUgfSxcbl07XG5cbmV4cG9ydCBjb25zdCBCVUlMRElOR1M6IFJlY29yZDxCdWlsZGluZ1R5cGVJZCwgQnVpbGRpbmdEZWZpbml0aW9uPiA9IHtcbiAgY2l0eV9oYWxsOiB7XG4gICAgaWQ6ICdjaXR5X2hhbGwnLFxuICAgIG5hbWU6ICdDaXR5IEhhbGwnLFxuICAgIGNhdGVnb3J5OiAnc3BlY2lhbCcsXG4gICAgbW9kZWxOYW1lOiAnQ2l0eUhhbGwnLFxuICAgIGZvb3RwcmludDogMixcbiAgICBkZXNjcmlwdGlvbjogJ0hlYXJ0IG9mIHlvdXIgbWV0cm9wb2xpcyBhbmQgcHJpbWFyeSBvYmplY3RpdmUgaW4gYmF0dGxlcy4gVW5sb2NrcyBoaWdoZXIgYnVpbGRpbmcgbGV2ZWxzLicsXG4gICAgY29zdDogeyBjb2luczogMCwgbWF0ZXJpYWxzOiAwIH0sXG4gICAgYnVpbGRUaW1lU2VjOiAwLFxuICAgIGJhc2VIcDogMTQwMCxcbiAgICBtYXhMZXZlbDogNSxcbiAgICB1bmxvY2tMZXZlbDogMSxcbiAgICBwcm9kdWNlczogeyByZXNvdXJjZTogJ2NvaW5zJywgYW1vdW50UGVyQ3ljbGU6IDYwLCBjeWNsZVNlYzogMjAgfSxcbiAgICBwb3B1bGF0aW9uQm9udXM6IDIwLFxuICAgIGNvbG9ySGV4OiAnI2Y1OWUwYicsXG4gIH0sXG4gIHJlc2lkZW50aWFsOiB7XG4gICAgaWQ6ICdyZXNpZGVudGlhbCcsXG4gICAgbmFtZTogJ1ZpbGxhIFJlc2lkZW5jZScsXG4gICAgY2F0ZWdvcnk6ICdyZXNpZGVudGlhbCcsXG4gICAgbW9kZWxOYW1lOiAnUmVzaWRlbnRpYWwnLFxuICAgIGZvb3RwcmludDogMSxcbiAgICBkZXNjcmlwdGlvbjogJ0hvdXNlcyBjaXRpemVucyB0byBpbmNyZWFzZSB5b3VyIGNpdHkgcG9wdWxhdGlvbiBjYXBhY2l0eSBhbmQgdGF4IGluY29tZS4nLFxuICAgIGNvc3Q6IHsgY29pbnM6IDEyMCwgbWF0ZXJpYWxzOiA2MCB9LFxuICAgIGJ1aWxkVGltZVNlYzogNixcbiAgICBiYXNlSHA6IDM4MCxcbiAgICBtYXhMZXZlbDogNSxcbiAgICB1bmxvY2tMZXZlbDogMSxcbiAgICBwb3B1bGF0aW9uQm9udXM6IDE4LFxuICAgIHByb2R1Y2VzOiB7IHJlc291cmNlOiAnY29pbnMnLCBhbW91bnRQZXJDeWNsZTogMjUsIGN5Y2xlU2VjOiAxOCB9LFxuICAgIGVuZXJneVVzZTogNCxcbiAgICBjb2xvckhleDogJyNmOTczMTYnLFxuICB9LFxuICBjb21tZXJjaWFsOiB7XG4gICAgaWQ6ICdjb21tZXJjaWFsJyxcbiAgICBuYW1lOiAnVHJhZGUgUGxhemEnLFxuICAgIGNhdGVnb3J5OiAnY29tbWVyY2lhbCcsXG4gICAgbW9kZWxOYW1lOiAnQ29tbWVyY2lhbCcsXG4gICAgZm9vdHByaW50OiAxLFxuICAgIGRlc2NyaXB0aW9uOiAnVmlicmFudCBjb21tZXJjaWFsIGNlbnRlciBnZW5lcmF0aW5nIHN0ZWFkeSBDb2lucyBmb3IgZXhwYW5zaW9uIGFuZCBhcm15IHRyYWluaW5nLicsXG4gICAgY29zdDogeyBjb2luczogMTYwLCBtYXRlcmlhbHM6IDkwIH0sXG4gICAgYnVpbGRUaW1lU2VjOiA4LFxuICAgIGJhc2VIcDogNDQwLFxuICAgIG1heExldmVsOiA1LFxuICAgIHVubG9ja0xldmVsOiAxLFxuICAgIHByb2R1Y2VzOiB7IHJlc291cmNlOiAnY29pbnMnLCBhbW91bnRQZXJDeWNsZTogNzUsIGN5Y2xlU2VjOiAxNiB9LFxuICAgIGVuZXJneVVzZTogOCxcbiAgICBjb2xvckhleDogJyMwNmI2ZDQnLFxuICB9LFxuICBpbmR1c3RyaWFsOiB7XG4gICAgaWQ6ICdpbmR1c3RyaWFsJyxcbiAgICBuYW1lOiAnTWF0ZXJpYWwgRmFjdG9yeScsXG4gICAgY2F0ZWdvcnk6ICdpbmR1c3RyaWFsJyxcbiAgICBtb2RlbE5hbWU6ICdJbmR1c3RyaWFsJyxcbiAgICBmb290cHJpbnQ6IDEsXG4gICAgZGVzY3JpcHRpb246ICdSZWZpbmVzIHN0ZWVsIGFuZCBjb25jcmV0ZSB0byBwcm9kdWNlIEJ1aWxkaW5nIE1hdGVyaWFscy4nLFxuICAgIGNvc3Q6IHsgY29pbnM6IDE4MCwgbWF0ZXJpYWxzOiA1MCB9LFxuICAgIGJ1aWxkVGltZVNlYzogOCxcbiAgICBiYXNlSHA6IDUyMCxcbiAgICBtYXhMZXZlbDogNSxcbiAgICB1bmxvY2tMZXZlbDogMSxcbiAgICBwcm9kdWNlczogeyByZXNvdXJjZTogJ21hdGVyaWFscycsIGFtb3VudFBlckN5Y2xlOiA2NSwgY3ljbGVTZWM6IDE2IH0sXG4gICAgZW5lcmd5VXNlOiAxMCxcbiAgICBjb2xvckhleDogJyNlYTU4MGMnLFxuICB9LFxuICBwb3dlcl9wbGFudDoge1xuICAgIGlkOiAncG93ZXJfcGxhbnQnLFxuICAgIG5hbWU6ICdTb2xhciBQb3dlciBQbGFudCcsXG4gICAgY2F0ZWdvcnk6ICdpbmR1c3RyaWFsJyxcbiAgICBtb2RlbE5hbWU6ICdQb3dlclBsYW50JyxcbiAgICBmb290cHJpbnQ6IDEsXG4gICAgZGVzY3JpcHRpb246ICdDbGVhbiBlbmVyZ3kgc3RhdGlvbiBwcm9kdWNpbmcgRW5lcmd5IHRvIHBvd2VyIGNpdHkgZGlzdHJpY3RzLicsXG4gICAgY29zdDogeyBjb2luczogMTcwLCBtYXRlcmlhbHM6IDk1IH0sXG4gICAgYnVpbGRUaW1lU2VjOiA3LFxuICAgIGJhc2VIcDogNDYwLFxuICAgIG1heExldmVsOiA1LFxuICAgIHVubG9ja0xldmVsOiAxLFxuICAgIHByb2R1Y2VzOiB7IHJlc291cmNlOiAnZW5lcmd5JywgYW1vdW50UGVyQ3ljbGU6IDUwLCBjeWNsZVNlYzogMTUgfSxcbiAgICBjb2xvckhleDogJyMzYjgyZjYnLFxuICB9LFxuICBmYXJtOiB7XG4gICAgaWQ6ICdmYXJtJyxcbiAgICBuYW1lOiAnSHlkcm8gRmFybScsXG4gICAgY2F0ZWdvcnk6ICdpbmR1c3RyaWFsJyxcbiAgICBtb2RlbE5hbWU6ICdGYXJtJyxcbiAgICBmb290cHJpbnQ6IDEsXG4gICAgZGVzY3JpcHRpb246ICdNb2Rlcm4gZ3JlZW5ob3VzZSBhbmQgc2lsbyBwcm9kdWNpbmcgRm9vZCBmb3IgY2l0aXplbnMgYW5kIHRyb29wcy4nLFxuICAgIGNvc3Q6IHsgY29pbnM6IDEzMCwgbWF0ZXJpYWxzOiA3MCB9LFxuICAgIGJ1aWxkVGltZVNlYzogNixcbiAgICBiYXNlSHA6IDM5MCxcbiAgICBtYXhMZXZlbDogNSxcbiAgICB1bmxvY2tMZXZlbDogMSxcbiAgICBwcm9kdWNlczogeyByZXNvdXJjZTogJ2Zvb2QnLCBhbW91bnRQZXJDeWNsZTogNjAsIGN5Y2xlU2VjOiAxNSB9LFxuICAgIGNvbG9ySGV4OiAnIzIyYzU1ZScsXG4gIH0sXG4gIGJhcnJhY2tzOiB7XG4gICAgaWQ6ICdiYXJyYWNrcycsXG4gICAgbmFtZTogJ01pbGl0YXJ5IEJhcnJhY2tzJyxcbiAgICBjYXRlZ29yeTogJ21pbGl0YXJ5JyxcbiAgICBtb2RlbE5hbWU6ICdCYXJyYWNrcycsXG4gICAgZm9vdHByaW50OiAxLFxuICAgIGRlc2NyaXB0aW9uOiAnVHJhaW5zIFJpZmxlIFRyb29wZXJzLCBBcm1vcmVkIFRhbmtzLCBhbmQgU3RyaWtlIERyb25lcyBmb3IgcmVhbC10aW1lIHJhaWRzLicsXG4gICAgY29zdDogeyBjb2luczogMjIwLCBtYXRlcmlhbHM6IDEzMCB9LFxuICAgIGJ1aWxkVGltZVNlYzogOSxcbiAgICBiYXNlSHA6IDYyMCxcbiAgICBtYXhMZXZlbDogNSxcbiAgICB1bmxvY2tMZXZlbDogMSxcbiAgICBlbmVyZ3lVc2U6IDgsXG4gICAgY29sb3JIZXg6ICcjZGMyNjI2JyxcbiAgfSxcbiAgZGVmZW5zZV90b3dlcjoge1xuICAgIGlkOiAnZGVmZW5zZV90b3dlcicsXG4gICAgbmFtZTogJ0RlZmVuc2UgVHVycmV0JyxcbiAgICBjYXRlZ29yeTogJ2RlZmVuc2l2ZScsXG4gICAgbW9kZWxOYW1lOiAnRGVmZW5zZVRvd2VyJyxcbiAgICBmb290cHJpbnQ6IDEsXG4gICAgZGVzY3JpcHRpb246ICdBdXRvbWF0ZWQgZHVhbC1jYW5ub24gdHVycmV0IHRoYXQgcm90YXRlcyBhbmQgZmlyZXMgb24gZW5lbXkgcmFpZGVycy4nLFxuICAgIGNvc3Q6IHsgY29pbnM6IDI0MCwgbWF0ZXJpYWxzOiAxNTAgfSxcbiAgICBidWlsZFRpbWVTZWM6IDgsXG4gICAgYmFzZUhwOiA2ODAsXG4gICAgbWF4TGV2ZWw6IDUsXG4gICAgdW5sb2NrTGV2ZWw6IDEsXG4gICAgZGVmZW5zZVJhbmdlOiA5LjUsXG4gICAgZGVmZW5zZURwczogMzQsXG4gICAgZW5lcmd5VXNlOiA2LFxuICAgIGNvbG9ySGV4OiAnI2VmNDQ0NCcsXG4gIH0sXG4gIHdhbGw6IHtcbiAgICBpZDogJ3dhbGwnLFxuICAgIG5hbWU6ICdSZWluZm9yY2VkIFdhbGwnLFxuICAgIGNhdGVnb3J5OiAnZGVmZW5zaXZlJyxcbiAgICBtb2RlbE5hbWU6ICdXYWxsJyxcbiAgICBmb290cHJpbnQ6IDEsXG4gICAgZGVzY3JpcHRpb246ICdIZWF2eSBiYXJyaWVyIHRoYXQgc2xvd3MgZG93biBlbmVteSBncm91bmQgZm9yY2VzLicsXG4gICAgY29zdDogeyBjb2luczogNDUsIG1hdGVyaWFsczogNDUgfSxcbiAgICBidWlsZFRpbWVTZWM6IDIsXG4gICAgYmFzZUhwOiA1NjAsXG4gICAgbWF4TGV2ZWw6IDUsXG4gICAgdW5sb2NrTGV2ZWw6IDEsXG4gICAgY29sb3JIZXg6ICcjOTRhM2I4JyxcbiAgfSxcbiAgcGFyazoge1xuICAgIGlkOiAncGFyaycsXG4gICAgbmFtZTogJ0NlbnRyYWwgUGFyaycsXG4gICAgY2F0ZWdvcnk6ICdzcGVjaWFsJyxcbiAgICBtb2RlbE5hbWU6ICdQYXJrJyxcbiAgICBmb290cHJpbnQ6IDEsXG4gICAgZGVzY3JpcHRpb246ICdMdXNoIGZvdW50YWluIHBsYXphIGJvb3N0aW5nIGNpdGl6ZW4gaGFwcGluZXNzIGFuZCBwb3B1bGF0aW9uLicsXG4gICAgY29zdDogeyBjb2luczogMTEwLCBtYXRlcmlhbHM6IDQ1IH0sXG4gICAgYnVpbGRUaW1lU2VjOiA0LFxuICAgIGJhc2VIcDogMjgwLFxuICAgIG1heExldmVsOiAzLFxuICAgIHVubG9ja0xldmVsOiAxLFxuICAgIHBvcHVsYXRpb25Cb251czogMTAsXG4gICAgY29sb3JIZXg6ICcjMTBiOTgxJyxcbiAgfSxcbiAgbW9udW1lbnQ6IHtcbiAgICBpZDogJ21vbnVtZW50JyxcbiAgICBuYW1lOiAnVmljdG9yeSBPYmVsaXNrJyxcbiAgICBjYXRlZ29yeTogJ3NwZWNpYWwnLFxuICAgIG1vZGVsTmFtZTogJ01vbnVtZW50JyxcbiAgICBmb290cHJpbnQ6IDEsXG4gICAgZGVzY3JpcHRpb246ICdQcmVzdGlnaW91cyBjaXR5IGxhbmRtYXJrIGdlbmVyYXRpbmcgYm9udXMgQ29pbnMgYW5kIGNpdmljIHByaWRlLicsXG4gICAgY29zdDogeyBjb2luczogNDIwLCBtYXRlcmlhbHM6IDI2MCB9LFxuICAgIGJ1aWxkVGltZVNlYzogMTIsXG4gICAgYmFzZUhwOiA3MjAsXG4gICAgbWF4TGV2ZWw6IDUsXG4gICAgdW5sb2NrTGV2ZWw6IDIsXG4gICAgcHJvZHVjZXM6IHsgcmVzb3VyY2U6ICdjb2lucycsIGFtb3VudFBlckN5Y2xlOiAxNDAsIGN5Y2xlU2VjOiAyMiB9LFxuICAgIHBvcHVsYXRpb25Cb251czogMTUsXG4gICAgY29sb3JIZXg6ICcjZWFiMzA4JyxcbiAgfSxcbiAgcm9hZDoge1xuICAgIGlkOiAncm9hZCcsXG4gICAgbmFtZTogJ0NpdHkgUm9hZCcsXG4gICAgY2F0ZWdvcnk6ICdzcGVjaWFsJyxcbiAgICBtb2RlbE5hbWU6ICdSb2FkJyxcbiAgICBmb290cHJpbnQ6IDEsXG4gICAgZGVzY3JpcHRpb246ICdDb25uZWN0cyBjaXR5IGJsb2NrcyBhbmQgaW50ZXJzZWN0aW9ucyBjbGVhbmx5LicsXG4gICAgY29zdDogeyBjb2luczogMTUsIG1hdGVyaWFsczogMTAgfSxcbiAgICBidWlsZFRpbWVTZWM6IDAsXG4gICAgYmFzZUhwOiAyMDAsXG4gICAgbWF4TGV2ZWw6IDEsXG4gICAgdW5sb2NrTGV2ZWw6IDEsXG4gICAgY29sb3JIZXg6ICcjNDc1NTY5JyxcbiAgfSxcbn07XG5cbmV4cG9ydCBjb25zdCBVTklUUzogUmVjb3JkPFVuaXRUeXBlSWQsIFVuaXREZWZpbml0aW9uPiA9IHtcbiAgaW5mYW50cnk6IHtcbiAgICBpZDogJ2luZmFudHJ5JyxcbiAgICBuYW1lOiAnUmlmbGUgVHJvb3BlcicsXG4gICAgbW9kZWxOYW1lOiAnSW5mYW50cnknLFxuICAgIGRlc2NyaXB0aW9uOiAnQWdpbGUgZnJvbnRsaW5lIHNvbGRpZXIgd2l0aCByYXBpZCByaWZsZSBmaXJlLicsXG4gICAgaHA6IDE1MCxcbiAgICBkcHM6IDI2LFxuICAgIHNwZWVkOiAzLjEsXG4gICAgcmFuZ2U6IDQuMixcbiAgICBjb3N0OiB7IGNvaW5zOiA0MCwgbWF0ZXJpYWxzOiAwLCBmb29kOiAyNSB9LFxuICAgIHRyYWluVGltZVNlYzogNCxcbiAgICB1bmxvY2tMZXZlbDogMSxcbiAgICBpY29uOiAnXHVEODNFXHVERTk2JyxcbiAgfSxcbiAgdGFuazoge1xuICAgIGlkOiAndGFuaycsXG4gICAgbmFtZTogJ0FybW9yZWQgVGFuaycsXG4gICAgbW9kZWxOYW1lOiAnSGVhdnlUYW5rJyxcbiAgICBkZXNjcmlwdGlvbjogJ0hlYXZ5IHNpZWdlIGFybW9yIHRoYXQgYWJzb3JicyB0dXJyZXQgZmlyZSBhbmQgc21hc2hlcyBzdHJ1Y3R1cmVzLicsXG4gICAgaHA6IDQ2MCxcbiAgICBkcHM6IDUyLFxuICAgIHNwZWVkOiAxLjk1LFxuICAgIHJhbmdlOiA1LjAsXG4gICAgY29zdDogeyBjb2luczogMTEwLCBtYXRlcmlhbHM6IDQ1LCBmb29kOiAyMCwgZW5lcmd5OiAyNSB9LFxuICAgIHRyYWluVGltZVNlYzogNyxcbiAgICB1bmxvY2tMZXZlbDogMSxcbiAgICBpY29uOiAnXHVEODNEXHVERTlDJyxcbiAgfSxcbiAgZHJvbmU6IHtcbiAgICBpZDogJ2Ryb25lJyxcbiAgICBuYW1lOiAnU3RyaWtlIERyb25lJyxcbiAgICBtb2RlbE5hbWU6ICdEcm9uZScsXG4gICAgZGVzY3JpcHRpb246ICdGYXN0IGhvdmVyaW5nIHVuaXQgdGhhdCBwcmlvcml0aXplcyBlbmVteSBEZWZlbnNlIFR1cnJldHMuJyxcbiAgICBocDogMTkwLFxuICAgIGRwczogNDQsXG4gICAgc3BlZWQ6IDMuOCxcbiAgICByYW5nZTogNS41LFxuICAgIGNvc3Q6IHsgY29pbnM6IDkwLCBtYXRlcmlhbHM6IDM1LCBlbmVyZ3k6IDQwIH0sXG4gICAgdHJhaW5UaW1lU2VjOiA2LFxuICAgIHVubG9ja0xldmVsOiAxLFxuICAgIHByZWZlcnNEZWZlbnNlOiB0cnVlLFxuICAgIGljb246ICdcdUQ4M0RcdURFRjgnLFxuICB9LFxufTtcblxuZXhwb3J0IGNvbnN0IFNIT1BfSVRFTVM6IFNob3BJdGVtW10gPSBbXG4gIHtcbiAgICBpZDogJ3BhY2tfbWF0ZXJpYWxzX3NtJyxcbiAgICBuYW1lOiAnQnVpbGRlciBDcmF0ZScsXG4gICAgY2F0ZWdvcnk6ICdyZXNvdXJjZXMnLFxuICAgIGRlc2NyaXB0aW9uOiAnSW5zdGFudCBzaGlwbWVudCBvZiArMzUwIEJ1aWxkaW5nIE1hdGVyaWFscyBmb3IgcmFwaWQgY29uc3RydWN0aW9uLicsXG4gICAgY29zdENvaW5zOiAyNDAsXG4gICAgZ3JhbnRNYXRlcmlhbHM6IDM1MCxcbiAgfSxcbiAge1xuICAgIGlkOiAncGFja19mb29kX2VuZXJneScsXG4gICAgbmFtZTogJ1N1cHBseSBDb252b3knLFxuICAgIGNhdGVnb3J5OiAncmVzb3VyY2VzJyxcbiAgICBkZXNjcmlwdGlvbjogJ0RlbGl2ZXJzICszMDAgRm9vZCBhbmQgKzI1MCBFbmVyZ3kgc3RyYWlnaHQgdG8geW91ciBkZXBvdC4nLFxuICAgIGNvc3RDb2luczogMjIwLFxuICAgIGdyYW50Rm9vZDogMzAwLFxuICAgIGdyYW50RW5lcmd5OiAyNTAsXG4gIH0sXG4gIHtcbiAgICBpZDogJ3BhY2tfdHJvb3BfcmVpbmZvcmNlJyxcbiAgICBuYW1lOiAnVmFuZ3VhcmQgU3F1YWQnLFxuICAgIGNhdGVnb3J5OiAnbWlsaXRhcnknLFxuICAgIGRlc2NyaXB0aW9uOiAnSW1tZWRpYXRlIGRlcGxveW1lbnQgb2YgNSBSaWZsZSBUcm9vcGVycyBhbmQgMSBBcm1vcmVkIFRhbmsuJyxcbiAgICBjb3N0Q29pbnM6IDM2MCxcbiAgICBncmFudFVuaXRzOiB7IGluZmFudHJ5OiA1LCB0YW5rOiAxIH0sXG4gIH0sXG4gIHtcbiAgICBpZDogJ3BhY2tfZHJvbmVfd2luZycsXG4gICAgbmFtZTogJ0FlcmlhbCBEcm9uZSBXaW5nJyxcbiAgICBjYXRlZ29yeTogJ21pbGl0YXJ5JyxcbiAgICBkZXNjcmlwdGlvbjogJ0FkZHMgMyBTdHJpa2UgRHJvbmVzIGRpcmVjdGx5IHRvIHlvdXIgc3RhbmRpbmcgYXJteS4nLFxuICAgIGNvc3RDb2luczogMzIwLFxuICAgIGdyYW50VW5pdHM6IHsgZHJvbmU6IDMgfSxcbiAgfSxcbiAge1xuICAgIGlkOiAndXBncmFkZV9vdmVyY2xvY2snLFxuICAgIG5hbWU6ICdDaXZpYyBPdmVyY2xvY2sgUGVybWl0JyxcbiAgICBjYXRlZ29yeTogJ3VwZ3JhZGVzJyxcbiAgICBkZXNjcmlwdGlvbjogJ1Blcm1hbmVudCArMjUlIGJvbnVzIHRvIGFsbCBjb2xsZWN0ZWQgcmVzb3VyY2UgeWllbGRzLicsXG4gICAgY29zdENvaW5zOiA2NTAsXG4gICAgY29zdE1hdGVyaWFsczogMjIwLFxuICAgIGdyYW50VW5sb2NrOiAnY2l2aWNfb3ZlcmNsb2NrJyxcbiAgfSxcbiAge1xuICAgIGlkOiAnZGVjb3JfZ29sZGVuX2NoYXJ0ZXInLFxuICAgIG5hbWU6ICdHb2xkZW4gQ2l0eSBDaGFydGVyJyxcbiAgICBjYXRlZ29yeTogJ2RlY29yJyxcbiAgICBkZXNjcmlwdGlvbjogJ0dyYW50cyArMTIwMCBDb2lucyAmICs0MDAgTWF0ZXJpYWxzIG11bmljaXBhbCBzdGltdWx1cyBib251cy4nLFxuICAgIGNvc3RDb2luczogNDUwLFxuICAgIGNvc3RNYXRlcmlhbHM6IDE1MCxcbiAgICBncmFudENvaW5zOiAxMjAwLFxuICAgIGdyYW50TWF0ZXJpYWxzOiA0MDAsXG4gIH0sXG5dO1xuXG5leHBvcnQgZnVuY3Rpb24gY3JlYXRlU3RhcnRlck1pc3Npb25zKCk6IE1pc3Npb25Qcm9ncmVzc1tdIHtcbiAgcmV0dXJuIFtcbiAgICB7XG4gICAgICBpZDogJ21fYnVpbGRfMicsXG4gICAgICB0aXRsZTogJ1VyYmFuIFBsYW5uZXInLFxuICAgICAgZGVzY3JpcHRpb246ICdDb25zdHJ1Y3Qgb3IgcGxhY2UgMiBuZXcgYnVpbGRpbmdzIGluIHlvdXIgY2l0eS4nLFxuICAgICAgdHlwZTogJ2RhaWx5JyxcbiAgICAgIHRhcmdldDogMixcbiAgICAgIHByb2dyZXNzOiAwLFxuICAgICAgcmV3YXJkQ29pbnM6IDI4MCxcbiAgICAgIHJld2FyZE1hdGVyaWFsczogMTQwLFxuICAgICAgcmV3YXJkWHA6IDgwLFxuICAgICAgY2xhaW1lZDogZmFsc2UsXG4gICAgfSxcbiAgICB7XG4gICAgICBpZDogJ21fY29sbGVjdF8zJyxcbiAgICAgIHRpdGxlOiAnQm9vbWluZyBFY29ub215JyxcbiAgICAgIGRlc2NyaXB0aW9uOiAnQ29sbGVjdCByZXNvdXJjZSBwcm9kdWN0aW9uIDMgdGltZXMuJyxcbiAgICAgIHR5cGU6ICdkYWlseScsXG4gICAgICB0YXJnZXQ6IDMsXG4gICAgICBwcm9ncmVzczogMCxcbiAgICAgIHJld2FyZENvaW5zOiAyNDAsXG4gICAgICByZXdhcmRNYXRlcmlhbHM6IDEyMCxcbiAgICAgIHJld2FyZFhwOiA3MCxcbiAgICAgIGNsYWltZWQ6IGZhbHNlLFxuICAgIH0sXG4gICAge1xuICAgICAgaWQ6ICdtX3VwZ3JhZGVfMScsXG4gICAgICB0aXRsZTogJ1NreWxpbmUgVXBncmFkZScsXG4gICAgICBkZXNjcmlwdGlvbjogJ1VwZ3JhZGUgYW55IGJ1aWxkaW5nIHRvIGEgaGlnaGVyIGxldmVsLicsXG4gICAgICB0eXBlOiAnbWlsZXN0b25lJyxcbiAgICAgIHRhcmdldDogMSxcbiAgICAgIHByb2dyZXNzOiAwLFxuICAgICAgcmV3YXJkQ29pbnM6IDM1MCxcbiAgICAgIHJld2FyZE1hdGVyaWFsczogMTgwLFxuICAgICAgcmV3YXJkWHA6IDExMCxcbiAgICAgIGNsYWltZWQ6IGZhbHNlLFxuICAgIH0sXG4gICAge1xuICAgICAgaWQ6ICdtX3RyYWluXzMnLFxuICAgICAgdGl0bGU6ICdDYWxsIHRvIEFybXMnLFxuICAgICAgZGVzY3JpcHRpb246ICdUcmFpbiAzIG1pbGl0YXJ5IHVuaXRzIGluIHlvdXIgQmFycmFja3MuJyxcbiAgICAgIHR5cGU6ICdkYWlseScsXG4gICAgICB0YXJnZXQ6IDMsXG4gICAgICBwcm9ncmVzczogMCxcbiAgICAgIHJld2FyZENvaW5zOiAyNjAsXG4gICAgICByZXdhcmRNYXRlcmlhbHM6IDExMCxcbiAgICAgIHJld2FyZFhwOiA5MCxcbiAgICAgIGNsYWltZWQ6IGZhbHNlLFxuICAgIH0sXG4gICAge1xuICAgICAgaWQ6ICdtX3dpbl9iYXR0bGUnLFxuICAgICAgdGl0bGU6ICdUYWN0aWNhbCBDb21tYW5kZXInLFxuICAgICAgZGVzY3JpcHRpb246ICdDb21wbGV0ZSBhIHJlYWwtdGltZSBiYXR0bGUgcmFpZCBhZ2FpbnN0IGEgcml2YWwgY2l0eS4nLFxuICAgICAgdHlwZTogJ2FjaGlldmVtZW50JyxcbiAgICAgIHRhcmdldDogMSxcbiAgICAgIHByb2dyZXNzOiAwLFxuICAgICAgcmV3YXJkQ29pbnM6IDUwMCxcbiAgICAgIHJld2FyZE1hdGVyaWFsczogMjUwLFxuICAgICAgcmV3YXJkWHA6IDE4MCxcbiAgICAgIGNsYWltZWQ6IGZhbHNlLFxuICAgIH0sXG4gICAge1xuICAgICAgaWQ6ICdtX3RyYW5zZmVyX2NvaW4nLFxuICAgICAgdGl0bGU6ICdHbG9iYWwgVHJhZGUnLFxuICAgICAgZGVzY3JpcHRpb246ICdTZW5kIENvaW5zIHRvIGFub3RoZXIgcGxheWVyIHVzaW5nIHRoZWlyIFBsYXllciBJRC4nLFxuICAgICAgdHlwZTogJ2FjaGlldmVtZW50JyxcbiAgICAgIHRhcmdldDogMSxcbiAgICAgIHByb2dyZXNzOiAwLFxuICAgICAgcmV3YXJkQ29pbnM6IDMwMCxcbiAgICAgIHJld2FyZE1hdGVyaWFsczogMTUwLFxuICAgICAgcmV3YXJkWHA6IDEwMCxcbiAgICAgIGNsYWltZWQ6IGZhbHNlLFxuICAgIH0sXG4gIF07XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBjcmVhdGVTdGFydGVyQnVpbGRpbmdzKCk6IFBsYWNlZEJ1aWxkaW5nW10ge1xuICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xuICBjb25zdCBtYWtlID0gKFxuICAgIHVpZDogc3RyaW5nLFxuICAgIHR5cGU6IEJ1aWxkaW5nVHlwZUlkLFxuICAgIGd4OiBudW1iZXIsXG4gICAgZ3o6IG51bWJlcixcbiAgICByb3RhdGlvbiA9IDAsXG4gICAgbGV2ZWwgPSAxLFxuICAgIHN0b3JlZCA9IDBcbiAgKTogUGxhY2VkQnVpbGRpbmcgPT4ge1xuICAgIGNvbnN0IGRlZiA9IEJVSUxESU5HU1t0eXBlXTtcbiAgICBjb25zdCBtYXhIcCA9IE1hdGgucm91bmQoZGVmLmJhc2VIcCAqICgxICsgKGxldmVsIC0gMSkgKiAwLjM1KSk7XG4gICAgcmV0dXJuIHtcbiAgICAgIHVpZCxcbiAgICAgIHR5cGUsXG4gICAgICBneCxcbiAgICAgIGd6LFxuICAgICAgcm90YXRpb24sXG4gICAgICBsZXZlbCxcbiAgICAgIGhwOiBtYXhIcCxcbiAgICAgIG1heEhwLFxuICAgICAgYnVpbGRDb21wbGV0ZUF0OiAwLFxuICAgICAgYnVpbGREdXJhdGlvblNlYzogMCxcbiAgICAgIHN0b3JlZFByb2R1Y3Rpb246IHN0b3JlZCxcbiAgICAgIGxhc3RUaWNrQXQ6IG5vdyxcbiAgICB9O1xuICB9O1xuXG4gIGNvbnN0IGxpc3Q6IFBsYWNlZEJ1aWxkaW5nW10gPSBbXG4gICAgLy8gQ2l0eSBIYWxsIGF0IGNlbnRlciAoNyw3KSAyeDIgb2NjdXBpZXMgKDcsNyksICg4LDcpLCAoNyw4KSwgKDgsOClcbiAgICBtYWtlKCdiX2hhbGwnLCAnY2l0eV9oYWxsJywgNywgNywgMCwgMSwgNjApLFxuICAgIC8vIENyb3NzLWF2ZW51ZSByb2FkcyBhcm91bmQgY2VudHJhbCBwbGF6YVxuICAgIG1ha2UoJ3JfMScsICdyb2FkJywgNiwgNiksXG4gICAgbWFrZSgncl8yJywgJ3JvYWQnLCA3LCA2KSxcbiAgICBtYWtlKCdyXzMnLCAncm9hZCcsIDgsIDYpLFxuICAgIG1ha2UoJ3JfNCcsICdyb2FkJywgOSwgNiksXG4gICAgbWFrZSgncl81JywgJ3JvYWQnLCA2LCA3KSxcbiAgICBtYWtlKCdyXzYnLCAncm9hZCcsIDYsIDgpLFxuICAgIG1ha2UoJ3JfNycsICdyb2FkJywgNiwgOSksXG4gICAgbWFrZSgncl84JywgJ3JvYWQnLCA3LCA5KSxcbiAgICBtYWtlKCdyXzknLCAncm9hZCcsIDgsIDkpLFxuICAgIG1ha2UoJ3JfMTAnLCAncm9hZCcsIDksIDkpLFxuICAgIG1ha2UoJ3JfMTEnLCAncm9hZCcsIDksIDcpLFxuICAgIG1ha2UoJ3JfMTInLCAncm9hZCcsIDksIDgpLFxuICAgIC8vIFN0YXJ0ZXIgZGlzdHJpY3RzXG4gICAgbWFrZSgnYl9yZXMxJywgJ3Jlc2lkZW50aWFsJywgNCwgNSwgMCwgMSwgMjUpLFxuICAgIG1ha2UoJ2JfcmVzMicsICdyZXNpZGVudGlhbCcsIDUsIDUsIDAsIDEsIDI1KSxcbiAgICBtYWtlKCdiX2NvbTEnLCAnY29tbWVyY2lhbCcsIDEwLCA1LCAwLCAxLCA3NSksXG4gICAgbWFrZSgnYl9pbmQxJywgJ2luZHVzdHJpYWwnLCAxMCwgMTAsIDIsIDEsIDY1KSxcbiAgICBtYWtlKCdiX3B3cjEnLCAncG93ZXJfcGxhbnQnLCAxMSwgMTAsIDIsIDEsIDUwKSxcbiAgICBtYWtlKCdiX2ZybTEnLCAnZmFybScsIDQsIDEwLCAwLCAxLCA2MCksXG4gICAgbWFrZSgnYl9iYXIxJywgJ2JhcnJhY2tzJywgNSwgMTAsIDAsIDEsIDApLFxuICAgIG1ha2UoJ2JfZGVmMScsICdkZWZlbnNlX3Rvd2VyJywgNiwgNCwgMCwgMSwgMCksXG4gICAgbWFrZSgnYl9kZWYyJywgJ2RlZmVuc2VfdG93ZXInLCA5LCAxMSwgMiwgMSwgMCksXG4gICAgbWFrZSgnYl9wcmsxJywgJ3BhcmsnLCAxMCwgNywgMCwgMSwgMCksXG4gICAgbWFrZSgnYl93YWwxJywgJ3dhbGwnLCA3LCA0LCAwLCAxLCAwKSxcbiAgICBtYWtlKCdiX3dhbDInLCAnd2FsbCcsIDgsIDQsIDAsIDEsIDApLFxuICBdO1xuICByZXR1cm4gbGlzdDtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGNyZWF0ZVJpdmFsQ2l0eUxheW91dChzZWVkSW5kZXg6IG51bWJlcik6IFBsYWNlZEJ1aWxkaW5nW10ge1xuICBjb25zdCBiYXNlID0gY3JlYXRlU3RhcnRlckJ1aWxkaW5ncygpO1xuICBjb25zdCBsdmwgPSAxICsgKHNlZWRJbmRleCAlIDMpO1xuICBmb3IgKGNvbnN0IGIgb2YgYmFzZSkge1xuICAgIGIubGV2ZWwgPSBiLnR5cGUgPT09ICdyb2FkJyA/IDEgOiBsdmw7XG4gICAgY29uc3QgZGVmID0gQlVJTERJTkdTW2IudHlwZV07XG4gICAgYi5tYXhIcCA9IE1hdGgucm91bmQoZGVmLmJhc2VIcCAqICgxICsgKGIubGV2ZWwgLSAxKSAqIDAuMzApKTtcbiAgICBiLmhwID0gYi5tYXhIcDtcbiAgfVxuICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xuICBjb25zdCBleHRyYSA9ICh1aWQ6IHN0cmluZywgdHlwZTogQnVpbGRpbmdUeXBlSWQsIGd4OiBudW1iZXIsIGd6OiBudW1iZXIsIHJvdCA9IDApOiBQbGFjZWRCdWlsZGluZyA9PiB7XG4gICAgY29uc3QgZGVmID0gQlVJTERJTkdTW3R5cGVdO1xuICAgIGNvbnN0IG1heEhwID0gTWF0aC5yb3VuZChkZWYuYmFzZUhwICogKDEgKyAobHZsIC0gMSkgKiAwLjMwKSk7XG4gICAgcmV0dXJuIHtcbiAgICAgIHVpZCxcbiAgICAgIHR5cGUsXG4gICAgICBneCxcbiAgICAgIGd6LFxuICAgICAgcm90YXRpb246IHJvdCxcbiAgICAgIGxldmVsOiBsdmwsXG4gICAgICBocDogbWF4SHAsXG4gICAgICBtYXhIcCxcbiAgICAgIGJ1aWxkQ29tcGxldGVBdDogMCxcbiAgICAgIGJ1aWxkRHVyYXRpb25TZWM6IDAsXG4gICAgICBzdG9yZWRQcm9kdWN0aW9uOiAwLFxuICAgICAgbGFzdFRpY2tBdDogbm93LFxuICAgIH07XG4gIH07XG5cbiAgaWYgKHNlZWRJbmRleCA+PSAxKSB7XG4gICAgYmFzZS5wdXNoKGV4dHJhKCdydl9kZWYzJywgJ2RlZmVuc2VfdG93ZXInLCA0LCA3LCAxKSk7XG4gICAgYmFzZS5wdXNoKGV4dHJhKCdydl9jb20yJywgJ2NvbW1lcmNpYWwnLCAxMSwgNiwgMykpO1xuICAgIGJhc2UucHVzaChleHRyYSgncnZfbW9uJywgJ21vbnVtZW50JywgNSwgNywgMCkpO1xuICB9XG4gIGlmIChzZWVkSW5kZXggPj0gMikge1xuICAgIGJhc2UucHVzaChleHRyYSgncnZfZGVmNCcsICdkZWZlbnNlX3Rvd2VyJywgMTEsIDgsIDMpKTtcbiAgICBiYXNlLnB1c2goZXh0cmEoJ3J2X3dhbDMnLCAnd2FsbCcsIDYsIDExLCAwKSk7XG4gICAgYmFzZS5wdXNoKGV4dHJhKCdydl93YWw0JywgJ3dhbGwnLCA3LCAxMSwgMCkpO1xuICAgIGJhc2UucHVzaChleHRyYSgncnZfd2FsNScsICd3YWxsJywgOCwgMTEsIDApKTtcbiAgfVxuICByZXR1cm4gYmFzZTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGdldFVwZ3JhZGVDb3N0KHR5cGU6IEJ1aWxkaW5nVHlwZUlkLCBjdXJyZW50TGV2ZWw6IG51bWJlcik6IFJlc291cmNlQ29zdCB7XG4gIGNvbnN0IGRlZiA9IEJVSUxESU5HU1t0eXBlXTtcbiAgY29uc3QgbXVsdCA9IE1hdGgucG93KDEuNjUsIGN1cnJlbnRMZXZlbCk7XG4gIHJldHVybiB7XG4gICAgY29pbnM6IE1hdGgubWF4KDgwLCBNYXRoLnJvdW5kKChkZWYuY29zdC5jb2lucyB8fCAxNTApICogbXVsdCkpLFxuICAgIG1hdGVyaWFsczogTWF0aC5tYXgoNTAsIE1hdGgucm91bmQoKGRlZi5jb3N0Lm1hdGVyaWFscyB8fCAxMDApICogbXVsdCkpLFxuICB9O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gZ2V0WHBGb3JOZXh0TGV2ZWwobGV2ZWw6IG51bWJlcik6IG51bWJlciB7XG4gIHJldHVybiAyMDAgKyAobGV2ZWwgLSAxKSAqIDE2MDtcbn1cbiIsICJpbXBvcnQgeyBsb2FkU3RhdGUsIHNhdmVTdGF0ZSwgcmVnaXN0ZXJBdXRvU2F2ZSB9IGZyb20gJ0BwaWxsb3dmb3J0L3dlYi1raXQvcGxhdGZvcm0nO1xuaW1wb3J0IHtcbiAgQlVJTERJTkdTLFxuICBHUklEX1NJWkUsXG4gIExBTkRfWk9ORVMsXG4gIFNIT1BfSVRFTVMsXG4gIFVOSVRTLFxuICBjcmVhdGVSaXZhbENpdHlMYXlvdXQsXG4gIGNyZWF0ZVN0YXJ0ZXJCdWlsZGluZ3MsXG4gIGNyZWF0ZVN0YXJ0ZXJNaXNzaW9ucyxcbiAgZ2V0VXBncmFkZUNvc3QsXG4gIGdldFhwRm9yTmV4dExldmVsLFxufSBmcm9tICcuLi9kYXRhL2NhdGFsb2cnO1xuaW1wb3J0IHR5cGUge1xuICBCYXR0bGVSZXN1bHRTdW1tYXJ5LFxuICBCdWlsZGluZ1R5cGVJZCxcbiAgR2FtZVNldHRpbmdzLFxuICBQbGFjZWRCdWlsZGluZyxcbiAgUGxheWVyQWNjb3VudCxcbiAgUml2YWxDaXR5U3VtbWFyeSxcbiAgVHJhbnNhY3Rpb25SZWNvcmQsXG4gIFVuaXRUeXBlSWQsXG59IGZyb20gJy4uL3R5cGVzJztcblxuY29uc3QgU1RPUkFHRV9LRVkgPSAnbXlfY2l0eV93b3JsZF92MSc7XG5cbmludGVyZmFjZSBXb3JsZERhdGFiYXNlIHtcbiAgc2NoZW1hVmVyc2lvbjogbnVtYmVyO1xuICBhY3RpdmVQbGF5ZXJJZDogc3RyaW5nIHwgbnVsbDtcbiAgYWNjb3VudHM6IFJlY29yZDxzdHJpbmcsIFBsYXllckFjY291bnQ+O1xuICByaXZhbHM6IFJlY29yZDxzdHJpbmcsIFBsYXllckFjY291bnQ+O1xuICBwcm9jZXNzZWRUeEtleXM6IHN0cmluZ1tdO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIEFwaVJlc3BvbnNlPFQgPSB1bmtub3duPiB7XG4gIG9rOiBib29sZWFuO1xuICBkYXRhPzogVDtcbiAgZXJyb3I/OiBzdHJpbmc7XG59XG5cbmZ1bmN0aW9uIGRlZmF1bHRTZXR0aW5ncygpOiBHYW1lU2V0dGluZ3Mge1xuICByZXR1cm4ge1xuICAgIGdyYXBoaWNzUXVhbGl0eTogJ2hpZ2gnLFxuICAgIHNmeFZvbHVtZTogMC43NSxcbiAgICBtdXNpY1ZvbHVtZTogMC40NSxcbiAgICBjYW1lcmFTZW5zaXRpdml0eTogMS4wLFxuICAgIGxhbmd1YWdlOiAnZW4nLFxuICAgIG11dGVkOiBmYWxzZSxcbiAgfTtcbn1cblxuZnVuY3Rpb24gZ2VuZXJhdGVQbGF5ZXJJZChleGlzdGluZzogU2V0PHN0cmluZz4pOiBzdHJpbmcge1xuICBmb3IgKGxldCBpID0gMDsgaSA8IDEwMDsgaSsrKSB7XG4gICAgY29uc3QgbnVtID0gTWF0aC5mbG9vcigxMDAwMDAgKyBNYXRoLnJhbmRvbSgpICogODk5OTk5KTtcbiAgICBjb25zdCBpZCA9IGBNQy0ke251bX1gO1xuICAgIGlmICghZXhpc3RpbmcuaGFzKGlkKSkgcmV0dXJuIGlkO1xuICB9XG4gIHJldHVybiBgTUMtJHtEYXRlLm5vdygpLnRvU3RyaW5nKCkuc2xpY2UoLTYpfWA7XG59XG5cbmZ1bmN0aW9uIGNyZWF0ZUFjY291bnRSZWNvcmQocGxheWVySWQ6IHN0cmluZywgdXNlcm5hbWU6IHN0cmluZywgYnVpbGRpbmdzPzogUGxhY2VkQnVpbGRpbmdbXSwgbGV2ZWwgPSAxKTogUGxheWVyQWNjb3VudCB7XG4gIGNvbnN0IG5vdyA9IERhdGUubm93KCk7XG4gIGNvbnN0IGxpc3QgPSBidWlsZGluZ3MgPz8gY3JlYXRlU3RhcnRlckJ1aWxkaW5ncygpO1xuICBjb25zdCBhY2M6IFBsYXllckFjY291bnQgPSB7XG4gICAgcGxheWVySWQsXG4gICAgdXNlcm5hbWUsXG4gICAgbGV2ZWwsXG4gICAgeHA6IDAsXG4gICAgdHJvcGhpZXM6IDEyMCArIChsZXZlbCAtIDEpICogOTAsXG4gICAgYmF0dGxlc1dvbjogMCxcbiAgICBiYXR0bGVzTG9zdDogMCxcbiAgICBjcmVhdGVkQXQ6IG5vdyxcbiAgICByZXNvdXJjZXM6IHtcbiAgICAgIGNvaW5zOiAxMjUwLFxuICAgICAgbWF0ZXJpYWxzOiA2ODAsXG4gICAgICBmb29kOiA0MjAsXG4gICAgICBlbmVyZ3k6IDM2MCxcbiAgICAgIHBvcHVsYXRpb246IDU2LFxuICAgICAgcG9wdWxhdGlvbkNhcDogODYsXG4gICAgfSxcbiAgICBidWlsZGluZ3M6IGxpc3QsXG4gICAgdW5sb2NrZWRab25lczogWydjZW50ZXInXSxcbiAgICBhcm15OiB7XG4gICAgICBpbmZhbnRyeTogNixcbiAgICAgIHRhbms6IDIsXG4gICAgICBkcm9uZTogMixcbiAgICB9LFxuICAgIHRyYWluaW5nUXVldWU6IFtdLFxuICAgIG1pc3Npb25zOiBjcmVhdGVTdGFydGVyTWlzc2lvbnMoKSxcbiAgICB0cmFuc2FjdGlvbnM6IFtdLFxuICAgIHB1cmNoYXNlZFNob3BJZHM6IFtdLFxuICAgIG5vdGlmaWNhdGlvbnM6IFtcbiAgICAgIHtcbiAgICAgICAgaWQ6ICd3ZWxjb21lXzEnLFxuICAgICAgICB0ZXh0OiBgV2VsY29tZSB0byBNWSBDSVRZLCBNYXlvciAke3VzZXJuYW1lfSEgQ29sbGVjdCByZXNvdXJjZXMsIGJ1aWxkIHlvdXIgc2t5bGluZSwgb3IgbGF1bmNoIGEgM0QgcmFpZC5gLFxuICAgICAgICB0aW1lc3RhbXA6IG5vdyxcbiAgICAgICAgcmVhZDogZmFsc2UsXG4gICAgICB9LFxuICAgIF0sXG4gICAgc2V0dGluZ3M6IGRlZmF1bHRTZXR0aW5ncygpLFxuICB9O1xuICByZWNvbXB1dGVQb3B1bGF0aW9uKGFjYyk7XG4gIHJldHVybiBhY2M7XG59XG5cbmZ1bmN0aW9uIGNyZWF0ZVNlZWRlZFJpdmFscygpOiBSZWNvcmQ8c3RyaW5nLCBQbGF5ZXJBY2NvdW50PiB7XG4gIGNvbnN0IHNwZWNzID0gW1xuICAgIHsgaWQ6ICdNQy0xMDAyMDQnLCBuYW1lOiAnQ29tbWFuZGVyIEFyaWEnLCBsZXZlbDogMiwgc2VlZDogMCwgY29pbnM6IDI0MDAgfSxcbiAgICB7IGlkOiAnTUMtMjA0ODE5JywgbmFtZTogJ01heW9yIE1hcmN1cycsIGxldmVsOiAzLCBzZWVkOiAxLCBjb2luczogMzg1MCB9LFxuICAgIHsgaWQ6ICdNQy0zMDkxMTInLCBuYW1lOiAnR2VuZXJhbCBLYWVsJywgbGV2ZWw6IDQsIHNlZWQ6IDIsIGNvaW5zOiA1MTAwIH0sXG4gICAgeyBpZDogJ01DLTQxODU1MCcsIG5hbWU6ICdBcmNoaXRlY3QgTm92YScsIGxldmVsOiAyLCBzZWVkOiAxLCBjb2luczogMjk1MCB9LFxuICBdO1xuICBjb25zdCBtYXA6IFJlY29yZDxzdHJpbmcsIFBsYXllckFjY291bnQ+ID0ge307XG4gIGZvciAoY29uc3QgcyBvZiBzcGVjcykge1xuICAgIGNvbnN0IGFjYyA9IGNyZWF0ZUFjY291bnRSZWNvcmQocy5pZCwgcy5uYW1lLCBjcmVhdGVSaXZhbENpdHlMYXlvdXQocy5zZWVkKSwgcy5sZXZlbCk7XG4gICAgYWNjLnJlc291cmNlcy5jb2lucyA9IHMuY29pbnM7XG4gICAgYWNjLnRyb3BoaWVzID0gMTgwICsgcy5sZXZlbCAqIDExNTtcbiAgICBtYXBbcy5pZF0gPSBhY2M7XG4gIH1cbiAgcmV0dXJuIG1hcDtcbn1cblxuZnVuY3Rpb24gcmVjb21wdXRlUG9wdWxhdGlvbihhY2M6IFBsYXllckFjY291bnQpOiB2b2lkIHtcbiAgbGV0IGNhcCA9IDIwO1xuICBmb3IgKGNvbnN0IGIgb2YgYWNjLmJ1aWxkaW5ncykge1xuICAgIGlmIChiLmJ1aWxkQ29tcGxldGVBdCA+IERhdGUubm93KCkpIGNvbnRpbnVlO1xuICAgIGNvbnN0IGRlZiA9IEJVSUxESU5HU1tiLnR5cGVdO1xuICAgIGlmIChkZWYucG9wdWxhdGlvbkJvbnVzKSB7XG4gICAgICBjYXAgKz0gTWF0aC5yb3VuZChkZWYucG9wdWxhdGlvbkJvbnVzICogKDEgKyAoYi5sZXZlbCAtIDEpICogMC4zNSkpO1xuICAgIH1cbiAgfVxuICBhY2MucmVzb3VyY2VzLnBvcHVsYXRpb25DYXAgPSBjYXA7XG4gIGFjYy5yZXNvdXJjZXMucG9wdWxhdGlvbiA9IE1hdGgubWluKGNhcCwgTWF0aC5tYXgoMTIsIE1hdGgucm91bmQoY2FwICogMC43OCkpKTtcbn1cblxuLyoqXG4gKiBDbGVhbiBhc3luYyBCYWNrZW5kIFNlcnZpY2UgTGF5ZXIuXG4gKiBTdHJ1Y3R1cmVkIGlkZW50aWNhbGx5IHRvIGEgQ2xvdWRmbGFyZSBXb3JrZXIgKyBEMSBSRVNUIEFQSSBzbyBpdCBjYW4gYmUgc3dhcHBlZFxuICogdG8gbGl2ZSBXb3JrZXIgZmV0Y2ggZW5kcG9pbnRzIHdoZW4gZGVwbG95ZWQsIHdoaWxlIHBlcnNpc3RpbmcgcmVsaWFibHkgaW4gdGhpc1xuICogc2FuZGJveCB2aWEgQHBpbGxvd2ZvcnQvd2ViLWtpdC9wbGF0Zm9ybSBzdG9yYWdlLlxuICovXG5leHBvcnQgY2xhc3MgR2FtZUJhY2tlbmQge1xuICBwcml2YXRlIGRiOiBXb3JsZERhdGFiYXNlID0ge1xuICAgIHNjaGVtYVZlcnNpb246IDEsXG4gICAgYWN0aXZlUGxheWVySWQ6IG51bGwsXG4gICAgYWNjb3VudHM6IHt9LFxuICAgIHJpdmFsczogY3JlYXRlU2VlZGVkUml2YWxzKCksXG4gICAgcHJvY2Vzc2VkVHhLZXlzOiBbXSxcbiAgfTtcbiAgcHJpdmF0ZSB1bnN1YkF1dG9TYXZlOiAoKCkgPT4gdm9pZCkgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsaXN0ZW5lcnMgPSBuZXcgU2V0PCgpID0+IHZvaWQ+KCk7XG5cbiAgcHVibGljIHJlYWRvbmx5IGJhY2tlbmRNb2RlID0gJ0xvY2FsIFBlcnNpc3RlbnQgQWRhcHRlciAoQ2xvdWRmbGFyZSBXb3JrZXIgLyBEMSBSZWFkeSknO1xuXG4gIGFzeW5jIGluaXQoKTogUHJvbWlzZTxQbGF5ZXJBY2NvdW50PiB7XG4gICAgY29uc3Qgc2F2ZWQgPSBhd2FpdCBsb2FkU3RhdGU8UGFydGlhbDxXb3JsZERhdGFiYXNlPiB8IG51bGw+KFNUT1JBR0VfS0VZLCBudWxsKTtcbiAgICBpZiAoc2F2ZWQgJiYgdHlwZW9mIHNhdmVkID09PSAnb2JqZWN0JyAmJiBzYXZlZC5hY2NvdW50cyAmJiBPYmplY3Qua2V5cyhzYXZlZC5hY2NvdW50cykubGVuZ3RoID4gMCkge1xuICAgICAgdGhpcy5kYiA9IHtcbiAgICAgICAgc2NoZW1hVmVyc2lvbjogMSxcbiAgICAgICAgYWN0aXZlUGxheWVySWQ6IHNhdmVkLmFjdGl2ZVBsYXllcklkID8/IE9iamVjdC5rZXlzKHNhdmVkLmFjY291bnRzKVswXSxcbiAgICAgICAgYWNjb3VudHM6IHNhdmVkLmFjY291bnRzLFxuICAgICAgICByaXZhbHM6IHNhdmVkLnJpdmFscyAmJiBPYmplY3Qua2V5cyhzYXZlZC5yaXZhbHMpLmxlbmd0aCA+IDAgPyBzYXZlZC5yaXZhbHMgOiBjcmVhdGVTZWVkZWRSaXZhbHMoKSxcbiAgICAgICAgcHJvY2Vzc2VkVHhLZXlzOiBBcnJheS5pc0FycmF5KHNhdmVkLnByb2Nlc3NlZFR4S2V5cykgPyBzYXZlZC5wcm9jZXNzZWRUeEtleXMuc2xpY2UoLTIwMCkgOiBbXSxcbiAgICAgIH07XG4gICAgICAvLyBFbnN1cmUgaHlkcmF0ZWQgYWNjb3VudHMgaGF2ZSBhbGwgcmVxdWlyZWQgZmllbGRzXG4gICAgICBmb3IgKGNvbnN0IGFjYyBvZiBPYmplY3QudmFsdWVzKHRoaXMuZGIuYWNjb3VudHMpKSB7XG4gICAgICAgIGlmICghYWNjLnNldHRpbmdzKSBhY2Muc2V0dGluZ3MgPSBkZWZhdWx0U2V0dGluZ3MoKTtcbiAgICAgICAgaWYgKCFBcnJheS5pc0FycmF5KGFjYy5taXNzaW9ucykgfHwgYWNjLm1pc3Npb25zLmxlbmd0aCA9PT0gMCkgYWNjLm1pc3Npb25zID0gY3JlYXRlU3RhcnRlck1pc3Npb25zKCk7XG4gICAgICAgIGlmICghQXJyYXkuaXNBcnJheShhY2MudHJhbnNhY3Rpb25zKSkgYWNjLnRyYW5zYWN0aW9ucyA9IFtdO1xuICAgICAgICBpZiAoIUFycmF5LmlzQXJyYXkoYWNjLm5vdGlmaWNhdGlvbnMpKSBhY2Mubm90aWZpY2F0aW9ucyA9IFtdO1xuICAgICAgICBpZiAoIUFycmF5LmlzQXJyYXkoYWNjLnVubG9ja2VkWm9uZXMpKSBhY2MudW5sb2NrZWRab25lcyA9IFsnY2VudGVyJ107XG4gICAgICAgIGlmICghQXJyYXkuaXNBcnJheShhY2MucHVyY2hhc2VkU2hvcElkcykpIGFjYy5wdXJjaGFzZWRTaG9wSWRzID0gW107XG4gICAgICAgIHJlY29tcHV0ZVBvcHVsYXRpb24oYWNjKTtcbiAgICAgIH1cbiAgICB9IGVsc2Uge1xuICAgICAgY29uc3QgZXhpc3RpbmcgPSBuZXcgU2V0PHN0cmluZz4oT2JqZWN0LmtleXModGhpcy5kYi5yaXZhbHMpKTtcbiAgICAgIGNvbnN0IHN0YXJ0ZXJJZCA9IGdlbmVyYXRlUGxheWVySWQoZXhpc3RpbmcpO1xuICAgICAgY29uc3Qgc3RhcnRlckFjYyA9IGNyZWF0ZUFjY291bnRSZWNvcmQoc3RhcnRlcklkLCAnQ29tbWFuZGVyJyk7XG4gICAgICB0aGlzLmRiLmFjY291bnRzW3N0YXJ0ZXJJZF0gPSBzdGFydGVyQWNjO1xuICAgICAgdGhpcy5kYi5hY3RpdmVQbGF5ZXJJZCA9IHN0YXJ0ZXJJZDtcbiAgICAgIGF3YWl0IHRoaXMucGVyc2lzdCgpO1xuICAgIH1cblxuICAgIGlmICghdGhpcy5kYi5hY3RpdmVQbGF5ZXJJZCB8fCAhdGhpcy5kYi5hY2NvdW50c1t0aGlzLmRiLmFjdGl2ZVBsYXllcklkXSkge1xuICAgICAgdGhpcy5kYi5hY3RpdmVQbGF5ZXJJZCA9IE9iamVjdC5rZXlzKHRoaXMuZGIuYWNjb3VudHMpWzBdO1xuICAgIH1cblxuICAgIHRoaXMudW5zdWJBdXRvU2F2ZSA9IHJlZ2lzdGVyQXV0b1NhdmUoXG4gICAgICAoKSA9PiAoeyBbU1RPUkFHRV9LRVldOiB0aGlzLmRiIH0pLFxuICAgICAgeyBpbnRlcnZhbE1zOiAxMjAwMCB9XG4gICAgKTtcblxuICAgIHJldHVybiB0aGlzLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgfVxuXG4gIGRpc3Bvc2UoKTogdm9pZCB7XG4gICAgdGhpcy51bnN1YkF1dG9TYXZlPy4oKTtcbiAgICB0aGlzLnVuc3ViQXV0b1NhdmUgPSBudWxsO1xuICB9XG5cbiAgc3Vic2NyaWJlKGZuOiAoKSA9PiB2b2lkKTogKCkgPT4gdm9pZCB7XG4gICAgdGhpcy5saXN0ZW5lcnMuYWRkKGZuKTtcbiAgICByZXR1cm4gKCkgPT4gdGhpcy5saXN0ZW5lcnMuZGVsZXRlKGZuKTtcbiAgfVxuXG4gIHByaXZhdGUgZW1pdCgpOiB2b2lkIHtcbiAgICBmb3IgKGNvbnN0IGZuIG9mIHRoaXMubGlzdGVuZXJzKSBmbigpO1xuICB9XG5cbiAgYXN5bmMgcGVyc2lzdCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBhd2FpdCBzYXZlU3RhdGUoU1RPUkFHRV9LRVksIHRoaXMuZGIpO1xuICB9XG5cbiAgZ2V0QWN0aXZlQWNjb3VudCgpOiBQbGF5ZXJBY2NvdW50IHtcbiAgICBjb25zdCBpZCA9IHRoaXMuZGIuYWN0aXZlUGxheWVySWQhO1xuICAgIHJldHVybiB0aGlzLmRiLmFjY291bnRzW2lkXTtcbiAgfVxuXG4gIGdldEFsbExvY2FsQWNjb3VudHMoKTogUGxheWVyQWNjb3VudFtdIHtcbiAgICByZXR1cm4gT2JqZWN0LnZhbHVlcyh0aGlzLmRiLmFjY291bnRzKTtcbiAgfVxuXG4gIC8vIC0tLSBBY2NvdW50IE1hbmFnZW1lbnQgLS0tXG4gIGFzeW5jIHNpZ25VcChyYXdVc2VybmFtZTogc3RyaW5nKTogUHJvbWlzZTxBcGlSZXNwb25zZTxQbGF5ZXJBY2NvdW50Pj4ge1xuICAgIGNvbnN0IHVzZXJuYW1lID0gcmF3VXNlcm5hbWUudHJpbSgpLnJlcGxhY2UoL1teYS16QS1aMC05IF8tXS9nLCAnJykuc2xpY2UoMCwgMTgpO1xuICAgIGlmICh1c2VybmFtZS5sZW5ndGggPCAyKSB7XG4gICAgICByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnVXNlcm5hbWUgbXVzdCBiZSBhdCBsZWFzdCAyIGNoYXJhY3RlcnMuJyB9O1xuICAgIH1cbiAgICBjb25zdCBleGlzdGluZ0lkcyA9IG5ldyBTZXQ8c3RyaW5nPihbXG4gICAgICAuLi5PYmplY3Qua2V5cyh0aGlzLmRiLmFjY291bnRzKSxcbiAgICAgIC4uLk9iamVjdC5rZXlzKHRoaXMuZGIucml2YWxzKSxcbiAgICBdKTtcbiAgICBjb25zdCBwbGF5ZXJJZCA9IGdlbmVyYXRlUGxheWVySWQoZXhpc3RpbmdJZHMpO1xuICAgIGNvbnN0IGFjYyA9IGNyZWF0ZUFjY291bnRSZWNvcmQocGxheWVySWQsIHVzZXJuYW1lKTtcbiAgICB0aGlzLmRiLmFjY291bnRzW3BsYXllcklkXSA9IGFjYztcbiAgICB0aGlzLmRiLmFjdGl2ZVBsYXllcklkID0gcGxheWVySWQ7XG4gICAgYXdhaXQgdGhpcy5wZXJzaXN0KCk7XG4gICAgdGhpcy5lbWl0KCk7XG4gICAgcmV0dXJuIHsgb2s6IHRydWUsIGRhdGE6IGFjYyB9O1xuICB9XG5cbiAgYXN5bmMgbG9naW5CeVBsYXllcklkKHBsYXllcklkSW5wdXQ6IHN0cmluZyk6IFByb21pc2U8QXBpUmVzcG9uc2U8UGxheWVyQWNjb3VudD4+IHtcbiAgICBjb25zdCBpZCA9IHBsYXllcklkSW5wdXQudHJpbSgpLnRvVXBwZXJDYXNlKCk7XG4gICAgY29uc3QgYWNjID0gdGhpcy5kYi5hY2NvdW50c1tpZF07XG4gICAgaWYgKCFhY2MpIHtcbiAgICAgIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6IGBObyBsb2NhbCBhY2NvdW50IGZvdW5kIHdpdGggUGxheWVyIElEICR7aWR9LiBUcnkgU2lnbiBVcCFgIH07XG4gICAgfVxuICAgIHRoaXMuZGIuYWN0aXZlUGxheWVySWQgPSBhY2MucGxheWVySWQ7XG4gICAgYXdhaXQgdGhpcy5wZXJzaXN0KCk7XG4gICAgdGhpcy5lbWl0KCk7XG4gICAgcmV0dXJuIHsgb2s6IHRydWUsIGRhdGE6IGFjYyB9O1xuICB9XG5cbiAgYXN5bmMgdXBkYXRlVXNlcm5hbWUobmV3TmFtZTogc3RyaW5nKTogUHJvbWlzZTxBcGlSZXNwb25zZTxQbGF5ZXJBY2NvdW50Pj4ge1xuICAgIGNvbnN0IGNsZWFuZWQgPSBuZXdOYW1lLnRyaW0oKS5yZXBsYWNlKC9bXmEtekEtWjAtOSBfLV0vZywgJycpLnNsaWNlKDAsIDE4KTtcbiAgICBpZiAoY2xlYW5lZC5sZW5ndGggPCAyKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnVXNlcm5hbWUgbXVzdCBiZSAyXHUyMDEzMTggY2hhcmFjdGVycy4nIH07XG4gICAgY29uc3QgYWNjID0gdGhpcy5nZXRBY3RpdmVBY2NvdW50KCk7XG4gICAgYWNjLnVzZXJuYW1lID0gY2xlYW5lZDtcbiAgICBhd2FpdCB0aGlzLnBlcnNpc3QoKTtcbiAgICB0aGlzLmVtaXQoKTtcbiAgICByZXR1cm4geyBvazogdHJ1ZSwgZGF0YTogYWNjIH07XG4gIH1cblxuICBhc3luYyB1cGRhdGVTZXR0aW5ncyhwYXRjaDogUGFydGlhbDxHYW1lU2V0dGluZ3M+KTogUHJvbWlzZTxBcGlSZXNwb25zZTxHYW1lU2V0dGluZ3M+PiB7XG4gICAgY29uc3QgYWNjID0gdGhpcy5nZXRBY3RpdmVBY2NvdW50KCk7XG4gICAgYWNjLnNldHRpbmdzID0geyAuLi5hY2Muc2V0dGluZ3MsIC4uLnBhdGNoIH07XG4gICAgYXdhaXQgdGhpcy5wZXJzaXN0KCk7XG4gICAgdGhpcy5lbWl0KCk7XG4gICAgcmV0dXJuIHsgb2s6IHRydWUsIGRhdGE6IGFjYy5zZXR0aW5ncyB9O1xuICB9XG5cbiAgLy8gLS0tIEVjb25vbXkgJiBTaW11bGF0aW9uIFRpY2sgLS0tXG4gIHRpY2tTaW11bGF0aW9uKG5vd01zOiBudW1iZXIpOiBib29sZWFuIHtcbiAgICBjb25zdCBhY2MgPSB0aGlzLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICBsZXQgY2hhbmdlZCA9IGZhbHNlO1xuXG4gICAgLy8gMS4gQnVpbGRpbmcgY29uc3RydWN0aW9uIGNvbXBsZXRpb25zICYgcmVzb3VyY2UgcHJvZHVjdGlvblxuICAgIGZvciAoY29uc3QgYiBvZiBhY2MuYnVpbGRpbmdzKSB7XG4gICAgICBpZiAoYi5idWlsZENvbXBsZXRlQXQgPiAwICYmIG5vd01zID49IGIuYnVpbGRDb21wbGV0ZUF0KSB7XG4gICAgICAgIGIuYnVpbGRDb21wbGV0ZUF0ID0gMDtcbiAgICAgICAgYi5idWlsZER1cmF0aW9uU2VjID0gMDtcbiAgICAgICAgcmVjb21wdXRlUG9wdWxhdGlvbihhY2MpO1xuICAgICAgICBjaGFuZ2VkID0gdHJ1ZTtcbiAgICAgIH1cbiAgICAgIGlmIChiLmJ1aWxkQ29tcGxldGVBdCA9PT0gMCkge1xuICAgICAgICBjb25zdCBkZWYgPSBCVUlMRElOR1NbYi50eXBlXTtcbiAgICAgICAgaWYgKGRlZi5wcm9kdWNlcykge1xuICAgICAgICAgIGNvbnN0IGVsYXBzZWRTZWMgPSBNYXRoLm1heCgwLCAobm93TXMgLSBiLmxhc3RUaWNrQXQpIC8gMTAwMCk7XG4gICAgICAgICAgaWYgKGVsYXBzZWRTZWMgPj0gMSkge1xuICAgICAgICAgICAgY29uc3QgbGV2ZWxNdWx0ID0gMSArIChiLmxldmVsIC0gMSkgKiAwLjQ1O1xuICAgICAgICAgICAgY29uc3QgcmF0ZVBlclNlYyA9IChkZWYucHJvZHVjZXMuYW1vdW50UGVyQ3ljbGUgKiBsZXZlbE11bHQpIC8gZGVmLnByb2R1Y2VzLmN5Y2xlU2VjO1xuICAgICAgICAgICAgY29uc3QgY2FwID0gTWF0aC5yb3VuZChkZWYucHJvZHVjZXMuYW1vdW50UGVyQ3ljbGUgKiBsZXZlbE11bHQgKiAzLjUpO1xuICAgICAgICAgICAgY29uc3QgbmV4dFZhbCA9IE1hdGgubWluKGNhcCwgYi5zdG9yZWRQcm9kdWN0aW9uICsgcmF0ZVBlclNlYyAqIGVsYXBzZWRTZWMpO1xuICAgICAgICAgICAgaWYgKE1hdGguZmxvb3IobmV4dFZhbCkgIT09IE1hdGguZmxvb3IoYi5zdG9yZWRQcm9kdWN0aW9uKSkge1xuICAgICAgICAgICAgICBjaGFuZ2VkID0gdHJ1ZTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIGIuc3RvcmVkUHJvZHVjdGlvbiA9IG5leHRWYWw7XG4gICAgICAgICAgICBiLmxhc3RUaWNrQXQgPSBub3dNcztcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyAyLiBUcm9vcCB0cmFpbmluZyBxdWV1ZSBjb21wbGV0aW9uc1xuICAgIGlmIChhY2MudHJhaW5pbmdRdWV1ZS5sZW5ndGggPiAwKSB7XG4gICAgICBjb25zdCByZW1haW5pbmc6IFBsYXllckFjY291bnRbJ3RyYWluaW5nUXVldWUnXSA9IFtdO1xuICAgICAgZm9yIChjb25zdCBvcmRlciBvZiBhY2MudHJhaW5pbmdRdWV1ZSkge1xuICAgICAgICBpZiAobm93TXMgPj0gb3JkZXIuY29tcGxldGVBdCkge1xuICAgICAgICAgIGFjYy5hcm15W29yZGVyLnVuaXRUeXBlXSA9IChhY2MuYXJteVtvcmRlci51bml0VHlwZV0gfHwgMCkgKyAxO1xuICAgICAgICAgIHRoaXMuaW5jcmVtZW50TWlzc2lvbihhY2MsICdtX3RyYWluXzMnLCAxKTtcbiAgICAgICAgICBjaGFuZ2VkID0gdHJ1ZTtcbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICByZW1haW5pbmcucHVzaChvcmRlcik7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICAgIGlmIChyZW1haW5pbmcubGVuZ3RoICE9PSBhY2MudHJhaW5pbmdRdWV1ZS5sZW5ndGgpIHtcbiAgICAgICAgYWNjLnRyYWluaW5nUXVldWUgPSByZW1haW5pbmc7XG4gICAgICB9XG4gICAgfVxuXG4gICAgcmV0dXJuIGNoYW5nZWQ7XG4gIH1cblxuICBwcml2YXRlIGFkZFhwKGFjYzogUGxheWVyQWNjb3VudCwgYW1vdW50OiBudW1iZXIpOiBib29sZWFuIHtcbiAgICBhY2MueHAgKz0gYW1vdW50O1xuICAgIGxldCBsZXZlbGVkVXAgPSBmYWxzZTtcbiAgICB3aGlsZSAoYWNjLnhwID49IGdldFhwRm9yTmV4dExldmVsKGFjYy5sZXZlbCkpIHtcbiAgICAgIGFjYy54cCAtPSBnZXRYcEZvck5leHRMZXZlbChhY2MubGV2ZWwpO1xuICAgICAgYWNjLmxldmVsICs9IDE7XG4gICAgICBhY2MucmVzb3VyY2VzLmNvaW5zICs9IDIwMCAqIGFjYy5sZXZlbDtcbiAgICAgIGFjYy5yZXNvdXJjZXMubWF0ZXJpYWxzICs9IDEwMCAqIGFjYy5sZXZlbDtcbiAgICAgIHRoaXMucHVzaE5vdGlmaWNhdGlvbihhY2MsIGBMZXZlbCBVcCEgWW91IHJlYWNoZWQgTWF5b3IgTGV2ZWwgJHthY2MubGV2ZWx9ICgrJHsyMDAgKiBhY2MubGV2ZWx9IENvaW5zKS5gKTtcbiAgICAgIGxldmVsZWRVcCA9IHRydWU7XG4gICAgfVxuICAgIHJldHVybiBsZXZlbGVkVXA7XG4gIH1cblxuICBwcml2YXRlIGluY3JlbWVudE1pc3Npb24oYWNjOiBQbGF5ZXJBY2NvdW50LCBtaXNzaW9uSWQ6IHN0cmluZywgZGVsdGE6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IG0gPSBhY2MubWlzc2lvbnMuZmluZCgoeCkgPT4geC5pZCA9PT0gbWlzc2lvbklkKTtcbiAgICBpZiAobSAmJiAhbS5jbGFpbWVkKSB7XG4gICAgICBtLnByb2dyZXNzID0gTWF0aC5taW4obS50YXJnZXQsIG0ucHJvZ3Jlc3MgKyBkZWx0YSk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBwdXNoTm90aWZpY2F0aW9uKGFjYzogUGxheWVyQWNjb3VudCwgdGV4dDogc3RyaW5nKTogdm9pZCB7XG4gICAgYWNjLm5vdGlmaWNhdGlvbnMudW5zaGlmdCh7XG4gICAgICBpZDogYG5fJHtEYXRlLm5vdygpfV8ke01hdGgucmFuZG9tKCkudG9TdHJpbmcoMzYpLnNsaWNlKDIsIDYpfWAsXG4gICAgICB0ZXh0LFxuICAgICAgdGltZXN0YW1wOiBEYXRlLm5vdygpLFxuICAgICAgcmVhZDogZmFsc2UsXG4gICAgfSk7XG4gICAgaWYgKGFjYy5ub3RpZmljYXRpb25zLmxlbmd0aCA+IDI1KSBhY2Mubm90aWZpY2F0aW9ucy5sZW5ndGggPSAyNTtcbiAgfVxuXG4gIG1hcmtOb3RpZmljYXRpb25zUmVhZCgpOiB2b2lkIHtcbiAgICBjb25zdCBhY2MgPSB0aGlzLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICBmb3IgKGNvbnN0IG4gb2YgYWNjLm5vdGlmaWNhdGlvbnMpIG4ucmVhZCA9IHRydWU7XG4gICAgdGhpcy5lbWl0KCk7XG4gIH1cblxuICAvLyAtLS0gR3JpZCAmIEJ1aWxkaW5nIFZhbGlkYXRpb24gLS0tXG4gIGlzVGlsZVVubG9ja2VkKGFjYzogUGxheWVyQWNjb3VudCwgZ3g6IG51bWJlciwgZ3o6IG51bWJlcik6IGJvb2xlYW4ge1xuICAgIGlmIChneCA8IDAgfHwgZ3ogPCAwIHx8IGd4ID49IEdSSURfU0laRSB8fCBneiA+PSBHUklEX1NJWkUpIHJldHVybiBmYWxzZTtcbiAgICBmb3IgKGNvbnN0IHpvbmUgb2YgTEFORF9aT05FUykge1xuICAgICAgaWYgKFxuICAgICAgICBhY2MudW5sb2NrZWRab25lcy5pbmNsdWRlcyh6b25lLmlkKSAmJlxuICAgICAgICBneCA+PSB6b25lLm1pblggJiZcbiAgICAgICAgZ3ggPD0gem9uZS5tYXhYICYmXG4gICAgICAgIGd6ID49IHpvbmUubWluWiAmJlxuICAgICAgICBneiA8PSB6b25lLm1heFpcbiAgICAgICkge1xuICAgICAgICByZXR1cm4gdHJ1ZTtcbiAgICAgIH1cbiAgICB9XG4gICAgcmV0dXJuIGZhbHNlO1xuICB9XG5cbiAgY2FuUGxhY2VCdWlsZGluZyhhY2M6IFBsYXllckFjY291bnQsIHR5cGU6IEJ1aWxkaW5nVHlwZUlkLCBneDogbnVtYmVyLCBnejogbnVtYmVyKTogeyBvazogYm9vbGVhbjsgcmVhc29uPzogc3RyaW5nIH0ge1xuICAgIGNvbnN0IGRlZiA9IEJVSUxESU5HU1t0eXBlXTtcbiAgICBpZiAoYWNjLmxldmVsIDwgZGVmLnVubG9ja0xldmVsKSB7XG4gICAgICByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiB1bmRlZmluZWQsIHJlYXNvbjogYFJlcXVpcmVzIE1heW9yIExldmVsICR7ZGVmLnVubG9ja0xldmVsfS5gIH0gYXMgeyBvazogYm9vbGVhbjsgcmVhc29uOiBzdHJpbmcgfTtcbiAgICB9XG4gICAgY29uc3Qgc2l6ZSA9IGRlZi5mb290cHJpbnQ7XG4gICAgZm9yIChsZXQgZHggPSAwOyBkeCA8IHNpemU7IGR4KyspIHtcbiAgICAgIGZvciAobGV0IGR6ID0gMDsgZHogPCBzaXplOyBkeisrKSB7XG4gICAgICAgIGNvbnN0IHR4ID0gZ3ggKyBkeDtcbiAgICAgICAgY29uc3QgdHogPSBneiArIGR6O1xuICAgICAgICBpZiAoIXRoaXMuaXNUaWxlVW5sb2NrZWQoYWNjLCB0eCwgdHopKSB7XG4gICAgICAgICAgcmV0dXJuIHsgb2s6IGZhbHNlLCByZWFzb246ICdUaWxlIGlzIG91dHNpZGUgdW5sb2NrZWQgY2l0eSBsYW5kLicgfTtcbiAgICAgICAgfVxuICAgICAgICBmb3IgKGNvbnN0IGIgb2YgYWNjLmJ1aWxkaW5ncykge1xuICAgICAgICAgIGNvbnN0IGJTaXplID0gQlVJTERJTkdTW2IudHlwZV0uZm9vdHByaW50O1xuICAgICAgICAgIGlmICh0eCA+PSBiLmd4ICYmIHR4IDwgYi5neCArIGJTaXplICYmIHR6ID49IGIuZ3ogJiYgdHogPCBiLmd6ICsgYlNpemUpIHtcbiAgICAgICAgICAgIHJldHVybiB7IG9rOiBmYWxzZSwgcmVhc29uOiAnVGlsZSBpcyBhbHJlYWR5IG9jY3VwaWVkLicgfTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG4gICAgaWYgKGFjYy5yZXNvdXJjZXMuY29pbnMgPCBkZWYuY29zdC5jb2lucykgcmV0dXJuIHsgb2s6IGZhbHNlLCByZWFzb246ICdOb3QgZW5vdWdoIENvaW5zLicgfTtcbiAgICBpZiAoYWNjLnJlc291cmNlcy5tYXRlcmlhbHMgPCBkZWYuY29zdC5tYXRlcmlhbHMpIHJldHVybiB7IG9rOiBmYWxzZSwgcmVhc29uOiAnTm90IGVub3VnaCBCdWlsZGluZyBNYXRlcmlhbHMuJyB9O1xuICAgIHJldHVybiB7IG9rOiB0cnVlIH07XG4gIH1cblxuICBhc3luYyBwbGFjZUJ1aWxkaW5nKHR5cGU6IEJ1aWxkaW5nVHlwZUlkLCBneDogbnVtYmVyLCBnejogbnVtYmVyLCByb3RhdGlvbjogbnVtYmVyKTogUHJvbWlzZTxBcGlSZXNwb25zZTxQbGFjZWRCdWlsZGluZz4+IHtcbiAgICBjb25zdCBhY2MgPSB0aGlzLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICBjb25zdCBjaGVjayA9IHRoaXMuY2FuUGxhY2VCdWlsZGluZyhhY2MsIHR5cGUsIGd4LCBneik7XG4gICAgaWYgKCFjaGVjay5vaykgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogY2hlY2sucmVhc29uIH07XG5cbiAgICBjb25zdCBkZWYgPSBCVUlMRElOR1NbdHlwZV07XG4gICAgYWNjLnJlc291cmNlcy5jb2lucyAtPSBkZWYuY29zdC5jb2lucztcbiAgICBhY2MucmVzb3VyY2VzLm1hdGVyaWFscyAtPSBkZWYuY29zdC5tYXRlcmlhbHM7XG5cbiAgICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xuICAgIGNvbnN0IGJ1aWxkU2VjID0gZGVmLmJ1aWxkVGltZVNlYztcbiAgICBjb25zdCBiOiBQbGFjZWRCdWlsZGluZyA9IHtcbiAgICAgIHVpZDogYGJfJHtub3d9XyR7TWF0aC5yYW5kb20oKS50b1N0cmluZygzNikuc2xpY2UoMiwgNil9YCxcbiAgICAgIHR5cGUsXG4gICAgICBneCxcbiAgICAgIGd6LFxuICAgICAgcm90YXRpb246ICgocm90YXRpb24gJSA0KSArIDQpICUgNCxcbiAgICAgIGxldmVsOiAxLFxuICAgICAgaHA6IGRlZi5iYXNlSHAsXG4gICAgICBtYXhIcDogZGVmLmJhc2VIcCxcbiAgICAgIGJ1aWxkQ29tcGxldGVBdDogYnVpbGRTZWMgPiAwID8gbm93ICsgYnVpbGRTZWMgKiAxMDAwIDogMCxcbiAgICAgIGJ1aWxkRHVyYXRpb25TZWM6IGJ1aWxkU2VjLFxuICAgICAgc3RvcmVkUHJvZHVjdGlvbjogMCxcbiAgICAgIGxhc3RUaWNrQXQ6IG5vdyxcbiAgICB9O1xuICAgIGFjYy5idWlsZGluZ3MucHVzaChiKTtcbiAgICByZWNvbXB1dGVQb3B1bGF0aW9uKGFjYyk7XG4gICAgdGhpcy5hZGRYcChhY2MsIHR5cGUgPT09ICdyb2FkJyA/IDUgOiAzNSk7XG4gICAgaWYgKHR5cGUgIT09ICdyb2FkJykgdGhpcy5pbmNyZW1lbnRNaXNzaW9uKGFjYywgJ21fYnVpbGRfMicsIDEpO1xuICAgIGF3YWl0IHRoaXMucGVyc2lzdCgpO1xuICAgIHRoaXMuZW1pdCgpO1xuICAgIHJldHVybiB7IG9rOiB0cnVlLCBkYXRhOiBiIH07XG4gIH1cblxuICBhc3luYyB1cGdyYWRlQnVpbGRpbmcodWlkOiBzdHJpbmcpOiBQcm9taXNlPEFwaVJlc3BvbnNlPFBsYWNlZEJ1aWxkaW5nPj4ge1xuICAgIGNvbnN0IGFjYyA9IHRoaXMuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIGNvbnN0IGIgPSBhY2MuYnVpbGRpbmdzLmZpbmQoKHgpID0+IHgudWlkID09PSB1aWQpO1xuICAgIGlmICghYikgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ0J1aWxkaW5nIG5vdCBmb3VuZC4nIH07XG4gICAgY29uc3QgZGVmID0gQlVJTERJTkdTW2IudHlwZV07XG4gICAgaWYgKGIubGV2ZWwgPj0gZGVmLm1heExldmVsKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnQnVpbGRpbmcgaXMgYWxyZWFkeSBhdCBtYXggbGV2ZWwuJyB9O1xuICAgIGlmIChiLmJ1aWxkQ29tcGxldGVBdCA+IERhdGUubm93KCkpIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6ICdCdWlsZGluZyBpcyBjdXJyZW50bHkgdW5kZXIgY29uc3RydWN0aW9uLicgfTtcblxuICAgIGNvbnN0IGNvc3QgPSBnZXRVcGdyYWRlQ29zdChiLnR5cGUsIGIubGV2ZWwpO1xuICAgIGlmIChhY2MucmVzb3VyY2VzLmNvaW5zIDwgY29zdC5jb2lucykgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogYE5lZWQgJHtjb3N0LmNvaW5zfSBDb2lucy5gIH07XG4gICAgaWYgKGFjYy5yZXNvdXJjZXMubWF0ZXJpYWxzIDwgY29zdC5tYXRlcmlhbHMpIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6IGBOZWVkICR7Y29zdC5tYXRlcmlhbHN9IE1hdGVyaWFscy5gIH07XG5cbiAgICBhY2MucmVzb3VyY2VzLmNvaW5zIC09IGNvc3QuY29pbnM7XG4gICAgYWNjLnJlc291cmNlcy5tYXRlcmlhbHMgLT0gY29zdC5tYXRlcmlhbHM7XG4gICAgYi5sZXZlbCArPSAxO1xuICAgIGIubWF4SHAgPSBNYXRoLnJvdW5kKGRlZi5iYXNlSHAgKiAoMSArIChiLmxldmVsIC0gMSkgKiAwLjM1KSk7XG4gICAgYi5ocCA9IGIubWF4SHA7XG4gICAgY29uc3QgZHVyID0gTWF0aC5tYXgoNCwgZGVmLmJ1aWxkVGltZVNlYyArIGIubGV2ZWwgKiAyKTtcbiAgICBiLmJ1aWxkRHVyYXRpb25TZWMgPSBkdXI7XG4gICAgYi5idWlsZENvbXBsZXRlQXQgPSBEYXRlLm5vdygpICsgZHVyICogMTAwMDtcblxuICAgIHJlY29tcHV0ZVBvcHVsYXRpb24oYWNjKTtcbiAgICB0aGlzLmFkZFhwKGFjYywgNTUgKiBiLmxldmVsKTtcbiAgICB0aGlzLmluY3JlbWVudE1pc3Npb24oYWNjLCAnbV91cGdyYWRlXzEnLCAxKTtcbiAgICBhd2FpdCB0aGlzLnBlcnNpc3QoKTtcbiAgICB0aGlzLmVtaXQoKTtcbiAgICByZXR1cm4geyBvazogdHJ1ZSwgZGF0YTogYiB9O1xuICB9XG5cbiAgYXN5bmMgcm90YXRlQnVpbGRpbmcodWlkOiBzdHJpbmcpOiBQcm9taXNlPEFwaVJlc3BvbnNlPFBsYWNlZEJ1aWxkaW5nPj4ge1xuICAgIGNvbnN0IGFjYyA9IHRoaXMuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIGNvbnN0IGIgPSBhY2MuYnVpbGRpbmdzLmZpbmQoKHgpID0+IHgudWlkID09PSB1aWQpO1xuICAgIGlmICghYikgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ0J1aWxkaW5nIG5vdCBmb3VuZC4nIH07XG4gICAgYi5yb3RhdGlvbiA9IChiLnJvdGF0aW9uICsgMSkgJSA0O1xuICAgIGF3YWl0IHRoaXMucGVyc2lzdCgpO1xuICAgIHRoaXMuZW1pdCgpO1xuICAgIHJldHVybiB7IG9rOiB0cnVlLCBkYXRhOiBiIH07XG4gIH1cblxuICBhc3luYyByZXBhaXJCdWlsZGluZyh1aWQ6IHN0cmluZyk6IFByb21pc2U8QXBpUmVzcG9uc2U8UGxhY2VkQnVpbGRpbmc+PiB7XG4gICAgY29uc3QgYWNjID0gdGhpcy5nZXRBY3RpdmVBY2NvdW50KCk7XG4gICAgY29uc3QgYiA9IGFjYy5idWlsZGluZ3MuZmluZCgoeCkgPT4geC51aWQgPT09IHVpZCk7XG4gICAgaWYgKCFiKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnQnVpbGRpbmcgbm90IGZvdW5kLicgfTtcbiAgICBpZiAoYi5ocCA+PSBiLm1heEhwKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnQnVpbGRpbmcgaXMgYWxyZWFkeSBhdCBmdWxsIGhlYWx0aC4nIH07XG4gICAgY29uc3QgY29zdCA9IDQwO1xuICAgIGlmIChhY2MucmVzb3VyY2VzLmNvaW5zIDwgY29zdCkgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ05lZWQgNDAgQ29pbnMgdG8gcmVwYWlyLicgfTtcbiAgICBhY2MucmVzb3VyY2VzLmNvaW5zIC09IGNvc3Q7XG4gICAgYi5ocCA9IGIubWF4SHA7XG4gICAgYXdhaXQgdGhpcy5wZXJzaXN0KCk7XG4gICAgdGhpcy5lbWl0KCk7XG4gICAgcmV0dXJuIHsgb2s6IHRydWUsIGRhdGE6IGIgfTtcbiAgfVxuXG4gIGFzeW5jIGRlbW9saXNoQnVpbGRpbmcodWlkOiBzdHJpbmcpOiBQcm9taXNlPEFwaVJlc3BvbnNlPHZvaWQ+PiB7XG4gICAgY29uc3QgYWNjID0gdGhpcy5nZXRBY3RpdmVBY2NvdW50KCk7XG4gICAgY29uc3QgaWR4ID0gYWNjLmJ1aWxkaW5ncy5maW5kSW5kZXgoKHgpID0+IHgudWlkID09PSB1aWQpO1xuICAgIGlmIChpZHggPCAwKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnQnVpbGRpbmcgbm90IGZvdW5kLicgfTtcbiAgICBjb25zdCBiID0gYWNjLmJ1aWxkaW5nc1tpZHhdO1xuICAgIGlmIChiLnR5cGUgPT09ICdjaXR5X2hhbGwnKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnQ2l0eSBIYWxsIGNhbm5vdCBiZSBkZW1vbGlzaGVkLicgfTtcbiAgICBjb25zdCBkZWYgPSBCVUlMRElOR1NbYi50eXBlXTtcbiAgICBhY2MucmVzb3VyY2VzLmNvaW5zICs9IE1hdGgucm91bmQoZGVmLmNvc3QuY29pbnMgKiAwLjQpO1xuICAgIGFjYy5yZXNvdXJjZXMubWF0ZXJpYWxzICs9IE1hdGgucm91bmQoZGVmLmNvc3QubWF0ZXJpYWxzICogMC40KTtcbiAgICBhY2MuYnVpbGRpbmdzLnNwbGljZShpZHgsIDEpO1xuICAgIHJlY29tcHV0ZVBvcHVsYXRpb24oYWNjKTtcbiAgICBhd2FpdCB0aGlzLnBlcnNpc3QoKTtcbiAgICB0aGlzLmVtaXQoKTtcbiAgICByZXR1cm4geyBvazogdHJ1ZSB9O1xuICB9XG5cbiAgYXN5bmMgdW5sb2NrWm9uZSh6b25lSWQ6IHN0cmluZyk6IFByb21pc2U8QXBpUmVzcG9uc2U8c3RyaW5nPj4ge1xuICAgIGNvbnN0IGFjYyA9IHRoaXMuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIGNvbnN0IHpvbmUgPSBMQU5EX1pPTkVTLmZpbmQoKHopID0+IHouaWQgPT09IHpvbmVJZCk7XG4gICAgaWYgKCF6b25lKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnWm9uZSBub3QgZm91bmQuJyB9O1xuICAgIGlmIChhY2MudW5sb2NrZWRab25lcy5pbmNsdWRlcyh6b25lSWQpKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnWm9uZSBhbHJlYWR5IHVubG9ja2VkLicgfTtcbiAgICBpZiAoYWNjLnJlc291cmNlcy5jb2lucyA8IHpvbmUuY29zdENvaW5zKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiBgTmVlZCAke3pvbmUuY29zdENvaW5zfSBDb2lucy5gIH07XG4gICAgaWYgKGFjYy5yZXNvdXJjZXMubWF0ZXJpYWxzIDwgem9uZS5jb3N0TWF0ZXJpYWxzKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiBgTmVlZCAke3pvbmUuY29zdE1hdGVyaWFsc30gTWF0ZXJpYWxzLmAgfTtcblxuICAgIGFjYy5yZXNvdXJjZXMuY29pbnMgLT0gem9uZS5jb3N0Q29pbnM7XG4gICAgYWNjLnJlc291cmNlcy5tYXRlcmlhbHMgLT0gem9uZS5jb3N0TWF0ZXJpYWxzO1xuICAgIGFjYy51bmxvY2tlZFpvbmVzLnB1c2goem9uZUlkKTtcbiAgICB0aGlzLmFkZFhwKGFjYywgMTIwKTtcbiAgICB0aGlzLnB1c2hOb3RpZmljYXRpb24oYWNjLCBgRXhwYW5kZWQgdGVycml0b3J5OiAke3pvbmUubmFtZX0gdW5sb2NrZWQhYCk7XG4gICAgYXdhaXQgdGhpcy5wZXJzaXN0KCk7XG4gICAgdGhpcy5lbWl0KCk7XG4gICAgcmV0dXJuIHsgb2s6IHRydWUsIGRhdGE6IHpvbmUubmFtZSB9O1xuICB9XG5cbiAgYXN5bmMgY29sbGVjdEZyb21CdWlsZGluZyh1aWQ6IHN0cmluZyk6IFByb21pc2U8QXBpUmVzcG9uc2U8eyByZXNvdXJjZTogc3RyaW5nOyBhbW91bnQ6IG51bWJlciB9Pj4ge1xuICAgIGNvbnN0IGFjYyA9IHRoaXMuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIGNvbnN0IGIgPSBhY2MuYnVpbGRpbmdzLmZpbmQoKHgpID0+IHgudWlkID09PSB1aWQpO1xuICAgIGlmICghYikgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ0J1aWxkaW5nIG5vdCBmb3VuZC4nIH07XG4gICAgY29uc3QgZGVmID0gQlVJTERJTkdTW2IudHlwZV07XG4gICAgaWYgKCFkZWYucHJvZHVjZXMpIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6ICdUaGlzIGJ1aWxkaW5nIGRvZXMgbm90IHByb2R1Y2UgcmVzb3VyY2VzLicgfTtcbiAgICBjb25zdCByYXcgPSBNYXRoLmZsb29yKGIuc3RvcmVkUHJvZHVjdGlvbik7XG4gICAgaWYgKHJhdyA8IDEpIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6ICdOb3RoaW5nIHJlYWR5IHRvIGNvbGxlY3QgeWV0LicgfTtcblxuICAgIGNvbnN0IGJvbnVzTXVsdCA9IGFjYy5wdXJjaGFzZWRTaG9wSWRzLmluY2x1ZGVzKCdjaXZpY19vdmVyY2xvY2snKSA/IDEuMjUgOiAxLjA7XG4gICAgY29uc3QgYW1vdW50ID0gTWF0aC5yb3VuZChyYXcgKiBib251c011bHQpO1xuICAgIGFjYy5yZXNvdXJjZXNbZGVmLnByb2R1Y2VzLnJlc291cmNlXSArPSBhbW91bnQ7XG4gICAgYi5zdG9yZWRQcm9kdWN0aW9uID0gMDtcbiAgICB0aGlzLmFkZFhwKGFjYywgMTApO1xuICAgIHRoaXMuaW5jcmVtZW50TWlzc2lvbihhY2MsICdtX2NvbGxlY3RfMycsIDEpO1xuICAgIGF3YWl0IHRoaXMucGVyc2lzdCgpO1xuICAgIHRoaXMuZW1pdCgpO1xuICAgIHJldHVybiB7IG9rOiB0cnVlLCBkYXRhOiB7IHJlc291cmNlOiBkZWYucHJvZHVjZXMucmVzb3VyY2UsIGFtb3VudCB9IH07XG4gIH1cblxuICBhc3luYyBjb2xsZWN0QWxsKCk6IFByb21pc2U8QXBpUmVzcG9uc2U8eyB0b3RhbENvbGxlY3RlZDogbnVtYmVyOyBicmVha2Rvd246IFJlY29yZDxzdHJpbmcsIG51bWJlcj4gfT4+IHtcbiAgICBjb25zdCBhY2MgPSB0aGlzLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICBjb25zdCBib251c011bHQgPSBhY2MucHVyY2hhc2VkU2hvcElkcy5pbmNsdWRlcygnY2l2aWNfb3ZlcmNsb2NrJykgPyAxLjI1IDogMS4wO1xuICAgIGNvbnN0IGJyZWFrZG93bjogUmVjb3JkPHN0cmluZywgbnVtYmVyPiA9IHsgY29pbnM6IDAsIG1hdGVyaWFsczogMCwgZm9vZDogMCwgZW5lcmd5OiAwIH07XG4gICAgbGV0IHRvdGFsID0gMDtcbiAgICBmb3IgKGNvbnN0IGIgb2YgYWNjLmJ1aWxkaW5ncykge1xuICAgICAgY29uc3QgZGVmID0gQlVJTERJTkdTW2IudHlwZV07XG4gICAgICBpZiAoIWRlZi5wcm9kdWNlcyB8fCBiLmJ1aWxkQ29tcGxldGVBdCA+IERhdGUubm93KCkpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgcmF3ID0gTWF0aC5mbG9vcihiLnN0b3JlZFByb2R1Y3Rpb24pO1xuICAgICAgaWYgKHJhdyA+PSAxKSB7XG4gICAgICAgIGNvbnN0IGFtdCA9IE1hdGgucm91bmQocmF3ICogYm9udXNNdWx0KTtcbiAgICAgICAgYWNjLnJlc291cmNlc1tkZWYucHJvZHVjZXMucmVzb3VyY2VdICs9IGFtdDtcbiAgICAgICAgYnJlYWtkb3duW2RlZi5wcm9kdWNlcy5yZXNvdXJjZV0gKz0gYW10O1xuICAgICAgICB0b3RhbCArPSBhbXQ7XG4gICAgICAgIGIuc3RvcmVkUHJvZHVjdGlvbiA9IDA7XG4gICAgICB9XG4gICAgfVxuICAgIGlmICh0b3RhbCA9PT0gMCkgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ05vIHJlYWR5IHJlc291cmNlcyB0byBjb2xsZWN0IHlldC4nIH07XG4gICAgdGhpcy5hZGRYcChhY2MsIDE4KTtcbiAgICB0aGlzLmluY3JlbWVudE1pc3Npb24oYWNjLCAnbV9jb2xsZWN0XzMnLCAxKTtcbiAgICBhd2FpdCB0aGlzLnBlcnNpc3QoKTtcbiAgICB0aGlzLmVtaXQoKTtcbiAgICByZXR1cm4geyBvazogdHJ1ZSwgZGF0YTogeyB0b3RhbENvbGxlY3RlZDogdG90YWwsIGJyZWFrZG93biB9IH07XG4gIH1cblxuICAvLyAtLS0gQXJteSBUcmFpbmluZyAtLS1cbiAgYXN5bmMgdHJhaW5Vbml0KHVuaXRUeXBlOiBVbml0VHlwZUlkKTogUHJvbWlzZTxBcGlSZXNwb25zZTx2b2lkPj4ge1xuICAgIGNvbnN0IGFjYyA9IHRoaXMuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIGNvbnN0IGhhc0JhcnJhY2tzID0gYWNjLmJ1aWxkaW5ncy5zb21lKChiKSA9PiBiLnR5cGUgPT09ICdiYXJyYWNrcycgJiYgYi5idWlsZENvbXBsZXRlQXQgPT09IDApO1xuICAgIGlmICghaGFzQmFycmFja3MpIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6ICdCdWlsZCBhIE1pbGl0YXJ5IEJhcnJhY2tzIGZpcnN0LicgfTtcbiAgICBjb25zdCBkZWYgPSBVTklUU1t1bml0VHlwZV07XG4gICAgaWYgKGFjYy5yZXNvdXJjZXMuY29pbnMgPCBkZWYuY29zdC5jb2lucykgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogYE5lZWQgJHtkZWYuY29zdC5jb2luc30gQ29pbnMuYCB9O1xuICAgIGlmIChhY2MucmVzb3VyY2VzLm1hdGVyaWFscyA8IGRlZi5jb3N0Lm1hdGVyaWFscykgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogYE5lZWQgJHtkZWYuY29zdC5tYXRlcmlhbHN9IE1hdGVyaWFscy5gIH07XG4gICAgaWYgKChkZWYuY29zdC5mb29kID8/IDApID4gYWNjLnJlc291cmNlcy5mb29kKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiBgTmVlZCAke2RlZi5jb3N0LmZvb2R9IEZvb2QuYCB9O1xuICAgIGlmICgoZGVmLmNvc3QuZW5lcmd5ID8/IDApID4gYWNjLnJlc291cmNlcy5lbmVyZ3kpIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6IGBOZWVkICR7ZGVmLmNvc3QuZW5lcmd5fSBFbmVyZ3kuYCB9O1xuXG4gICAgYWNjLnJlc291cmNlcy5jb2lucyAtPSBkZWYuY29zdC5jb2lucztcbiAgICBhY2MucmVzb3VyY2VzLm1hdGVyaWFscyAtPSBkZWYuY29zdC5tYXRlcmlhbHM7XG4gICAgYWNjLnJlc291cmNlcy5mb29kIC09IGRlZi5jb3N0LmZvb2QgPz8gMDtcbiAgICBhY2MucmVzb3VyY2VzLmVuZXJneSAtPSBkZWYuY29zdC5lbmVyZ3kgPz8gMDtcblxuICAgIGNvbnN0IG5vdyA9IERhdGUubm93KCk7XG4gICAgY29uc3QgbGFzdEVuZCA9IGFjYy50cmFpbmluZ1F1ZXVlLmxlbmd0aCA+IDAgPyBhY2MudHJhaW5pbmdRdWV1ZVthY2MudHJhaW5pbmdRdWV1ZS5sZW5ndGggLSAxXS5jb21wbGV0ZUF0IDogbm93O1xuICAgIGNvbnN0IHN0YXJ0QXQgPSBNYXRoLm1heChub3csIGxhc3RFbmQpO1xuICAgIGFjYy50cmFpbmluZ1F1ZXVlLnB1c2goe1xuICAgICAgaWQ6IGB0cl8ke25vd31fJHtNYXRoLnJhbmRvbSgpLnRvU3RyaW5nKDM2KS5zbGljZSgyLCA1KX1gLFxuICAgICAgdW5pdFR5cGUsXG4gICAgICBjb21wbGV0ZUF0OiBzdGFydEF0ICsgZGVmLnRyYWluVGltZVNlYyAqIDEwMDAsXG4gICAgICBkdXJhdGlvblNlYzogZGVmLnRyYWluVGltZVNlYyxcbiAgICB9KTtcbiAgICBhd2FpdCB0aGlzLnBlcnNpc3QoKTtcbiAgICB0aGlzLmVtaXQoKTtcbiAgICByZXR1cm4geyBvazogdHJ1ZSB9O1xuICB9XG5cbiAgLy8gLS0tIFBsYXllcnMgRGlyZWN0b3J5LCBTZWFyY2gsIFZpc2l0LCBDb2luIFRyYW5zZmVyIC0tLVxuICBwcml2YXRlIGZpbmRBbnlQbGF5ZXIocGxheWVySWQ6IHN0cmluZyk6IFBsYXllckFjY291bnQgfCBudWxsIHtcbiAgICBjb25zdCBpZCA9IHBsYXllcklkLnRyaW0oKS50b1VwcGVyQ2FzZSgpO1xuICAgIHJldHVybiB0aGlzLmRiLmFjY291bnRzW2lkXSA/PyB0aGlzLmRiLnJpdmFsc1tpZF0gPz8gbnVsbDtcbiAgfVxuXG4gIGdldERpcmVjdG9yeVBsYXllcnMoKTogUml2YWxDaXR5U3VtbWFyeVtdIHtcbiAgICBjb25zdCBhY3RpdmVJZCA9IHRoaXMuZGIuYWN0aXZlUGxheWVySWQ7XG4gICAgY29uc3QgYWxsOiBQbGF5ZXJBY2NvdW50W10gPSBbXG4gICAgICAuLi5PYmplY3QudmFsdWVzKHRoaXMuZGIucml2YWxzKSxcbiAgICAgIC4uLk9iamVjdC52YWx1ZXModGhpcy5kYi5hY2NvdW50cykuZmlsdGVyKChhKSA9PiBhLnBsYXllcklkICE9PSBhY3RpdmVJZCksXG4gICAgXTtcbiAgICByZXR1cm4gYWxsLm1hcCgocCkgPT4ge1xuICAgICAgY29uc3QgdG93ZXJzID0gcC5idWlsZGluZ3MuZmlsdGVyKChiKSA9PiBiLnR5cGUgPT09ICdkZWZlbnNlX3Rvd2VyJykubGVuZ3RoO1xuICAgICAgcmV0dXJuIHtcbiAgICAgICAgcGxheWVySWQ6IHAucGxheWVySWQsXG4gICAgICAgIHVzZXJuYW1lOiBwLnVzZXJuYW1lLFxuICAgICAgICBsZXZlbDogcC5sZXZlbCxcbiAgICAgICAgdHJvcGhpZXM6IHAudHJvcGhpZXMsXG4gICAgICAgIGJ1aWxkaW5nQ291bnQ6IHAuYnVpbGRpbmdzLmZpbHRlcigoYikgPT4gYi50eXBlICE9PSAncm9hZCcpLmxlbmd0aCxcbiAgICAgICAgZGVmZW5zZVJhdGluZzogdG93ZXJzICogMTAwICsgcC5sZXZlbCAqIDQ1LFxuICAgICAgICBpc05wY1JpdmFsOiBCb29sZWFuKHRoaXMuZGIucml2YWxzW3AucGxheWVySWRdKSxcbiAgICAgICAgb25saW5lOiB0cnVlLFxuICAgICAgfTtcbiAgICB9KTtcbiAgfVxuXG4gIHNlYXJjaFBsYXllckJ5SWQocGxheWVySWQ6IHN0cmluZyk6IEFwaVJlc3BvbnNlPFJpdmFsQ2l0eVN1bW1hcnk+IHtcbiAgICBjb25zdCBwID0gdGhpcy5maW5kQW55UGxheWVyKHBsYXllcklkKTtcbiAgICBpZiAoIXApIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6IGBQbGF5ZXIgSUQgXCIke3BsYXllcklkLnRyaW0oKS50b1VwcGVyQ2FzZSgpfVwiIG5vdCBmb3VuZC5gIH07XG4gICAgY29uc3QgdG93ZXJzID0gcC5idWlsZGluZ3MuZmlsdGVyKChiKSA9PiBiLnR5cGUgPT09ICdkZWZlbnNlX3Rvd2VyJykubGVuZ3RoO1xuICAgIHJldHVybiB7XG4gICAgICBvazogdHJ1ZSxcbiAgICAgIGRhdGE6IHtcbiAgICAgICAgcGxheWVySWQ6IHAucGxheWVySWQsXG4gICAgICAgIHVzZXJuYW1lOiBwLnVzZXJuYW1lLFxuICAgICAgICBsZXZlbDogcC5sZXZlbCxcbiAgICAgICAgdHJvcGhpZXM6IHAudHJvcGhpZXMsXG4gICAgICAgIGJ1aWxkaW5nQ291bnQ6IHAuYnVpbGRpbmdzLmZpbHRlcigoYikgPT4gYi50eXBlICE9PSAncm9hZCcpLmxlbmd0aCxcbiAgICAgICAgZGVmZW5zZVJhdGluZzogdG93ZXJzICogMTAwICsgcC5sZXZlbCAqIDQ1LFxuICAgICAgICBpc05wY1JpdmFsOiBCb29sZWFuKHRoaXMuZGIucml2YWxzW3AucGxheWVySWRdKSxcbiAgICAgICAgb25saW5lOiB0cnVlLFxuICAgICAgfSxcbiAgICB9O1xuICB9XG5cbiAgZ2V0UGxheWVyQ2l0eVNuYXBzaG90KHBsYXllcklkOiBzdHJpbmcpOiBBcGlSZXNwb25zZTxQbGF5ZXJBY2NvdW50PiB7XG4gICAgY29uc3QgcCA9IHRoaXMuZmluZEFueVBsYXllcihwbGF5ZXJJZCk7XG4gICAgaWYgKCFwKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnQ2l0eSBub3QgZm91bmQuJyB9O1xuICAgIHJldHVybiB7IG9rOiB0cnVlLCBkYXRhOiBzdHJ1Y3R1cmVkQ2xvbmUocCkgfTtcbiAgfVxuXG4gIGFzeW5jIHRyYW5zZmVyQ29pbnMoXG4gICAgcmVjaXBpZW50SWQ6IHN0cmluZyxcbiAgICBhbW91bnRSYXc6IG51bWJlcixcbiAgICB0eENsaWVudEtleTogc3RyaW5nXG4gICk6IFByb21pc2U8QXBpUmVzcG9uc2U8VHJhbnNhY3Rpb25SZWNvcmQ+PiB7XG4gICAgY29uc3Qgc2VuZGVyID0gdGhpcy5nZXRBY3RpdmVBY2NvdW50KCk7XG4gICAgY29uc3QgY2xlYW5JZCA9IHJlY2lwaWVudElkLnRyaW0oKS50b1VwcGVyQ2FzZSgpO1xuICAgIGNvbnN0IGFtb3VudCA9IE1hdGguZmxvb3IoTnVtYmVyKGFtb3VudFJhdykpO1xuXG4gICAgLy8gU3RyaWN0IHNlcnZlci1zdHlsZSB2YWxpZGF0aW9uXG4gICAgaWYgKCFOdW1iZXIuaXNGaW5pdGUoYW1vdW50KSB8fCBhbW91bnQgPD0gMCkge1xuICAgICAgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ1RyYW5zZmVyIGFtb3VudCBtdXN0IGJlIGEgcG9zaXRpdmUgd2hvbGUgbnVtYmVyLicgfTtcbiAgICB9XG4gICAgaWYgKHRoaXMuZGIucHJvY2Vzc2VkVHhLZXlzLmluY2x1ZGVzKHR4Q2xpZW50S2V5KSkge1xuICAgICAgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ0R1cGxpY2F0ZSB0cmFuc2FjdGlvbiBibG9ja2VkLicgfTtcbiAgICB9XG4gICAgaWYgKGNsZWFuSWQgPT09IHNlbmRlci5wbGF5ZXJJZCkge1xuICAgICAgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ1lvdSBjYW5ub3QgdHJhbnNmZXIgY29pbnMgdG8geW91ciBvd24gUGxheWVyIElELicgfTtcbiAgICB9XG4gICAgY29uc3QgcmVjaXBpZW50ID0gdGhpcy5maW5kQW55UGxheWVyKGNsZWFuSWQpO1xuICAgIGlmICghcmVjaXBpZW50KSB7XG4gICAgICByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiBgUmVjaXBpZW50IFBsYXllciBJRCAke2NsZWFuSWR9IGRvZXMgbm90IGV4aXN0LmAgfTtcbiAgICB9XG4gICAgaWYgKHNlbmRlci5yZXNvdXJjZXMuY29pbnMgPCBhbW91bnQpIHtcbiAgICAgIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6IGBJbnN1ZmZpY2llbnQgYmFsYW5jZS4gQXZhaWxhYmxlOiAke3NlbmRlci5yZXNvdXJjZXMuY29pbnN9IENvaW5zLmAgfTtcbiAgICB9XG5cbiAgICAvLyBBdG9taWMgYmFsYW5jZSB1cGRhdGVcbiAgICBzZW5kZXIucmVzb3VyY2VzLmNvaW5zIC09IGFtb3VudDtcbiAgICByZWNpcGllbnQucmVzb3VyY2VzLmNvaW5zICs9IGFtb3VudDtcbiAgICB0aGlzLmRiLnByb2Nlc3NlZFR4S2V5cy5wdXNoKHR4Q2xpZW50S2V5KTtcbiAgICBpZiAodGhpcy5kYi5wcm9jZXNzZWRUeEtleXMubGVuZ3RoID4gMjAwKSB0aGlzLmRiLnByb2Nlc3NlZFR4S2V5cy5zaGlmdCgpO1xuXG4gICAgY29uc3QgdHg6IFRyYW5zYWN0aW9uUmVjb3JkID0ge1xuICAgICAgaWQ6IGBUWC0ke0RhdGUubm93KCkudG9TdHJpbmcoMzYpLnRvVXBwZXJDYXNlKCl9YCxcbiAgICAgIHRpbWVzdGFtcDogRGF0ZS5ub3coKSxcbiAgICAgIGZyb21JZDogc2VuZGVyLnBsYXllcklkLFxuICAgICAgZnJvbU5hbWU6IHNlbmRlci51c2VybmFtZSxcbiAgICAgIHRvSWQ6IHJlY2lwaWVudC5wbGF5ZXJJZCxcbiAgICAgIHRvTmFtZTogcmVjaXBpZW50LnVzZXJuYW1lLFxuICAgICAgYW1vdW50LFxuICAgICAgbm90ZTogJ1BsYXllci10by1QbGF5ZXIgQ29pbiBUcmFuc2ZlcicsXG4gICAgfTtcbiAgICBzZW5kZXIudHJhbnNhY3Rpb25zLnVuc2hpZnQodHgpO1xuICAgIHJlY2lwaWVudC50cmFuc2FjdGlvbnMudW5zaGlmdCh0eCk7XG4gICAgaWYgKHNlbmRlci50cmFuc2FjdGlvbnMubGVuZ3RoID4gNDApIHNlbmRlci50cmFuc2FjdGlvbnMubGVuZ3RoID0gNDA7XG4gICAgaWYgKHJlY2lwaWVudC50cmFuc2FjdGlvbnMubGVuZ3RoID4gNDApIHJlY2lwaWVudC50cmFuc2FjdGlvbnMubGVuZ3RoID0gNDA7XG5cbiAgICB0aGlzLmluY3JlbWVudE1pc3Npb24oc2VuZGVyLCAnbV90cmFuc2Zlcl9jb2luJywgMSk7XG4gICAgdGhpcy5wdXNoTm90aWZpY2F0aW9uKHNlbmRlciwgYFNlbnQgJHthbW91bnR9IENvaW5zIHRvICR7cmVjaXBpZW50LnVzZXJuYW1lfSAoJHtyZWNpcGllbnQucGxheWVySWR9KS5gKTtcbiAgICB0aGlzLnB1c2hOb3RpZmljYXRpb24ocmVjaXBpZW50LCBgUmVjZWl2ZWQgJHthbW91bnR9IENvaW5zIGZyb20gJHtzZW5kZXIudXNlcm5hbWV9ICgke3NlbmRlci5wbGF5ZXJJZH0pLmApO1xuXG4gICAgYXdhaXQgdGhpcy5wZXJzaXN0KCk7XG4gICAgdGhpcy5lbWl0KCk7XG4gICAgcmV0dXJuIHsgb2s6IHRydWUsIGRhdGE6IHR4IH07XG4gIH1cblxuICAvLyAtLS0gTWlzc2lvbnMgJiBTaG9wIC0tLVxuICBhc3luYyBjbGFpbU1pc3Npb24obWlzc2lvbklkOiBzdHJpbmcpOiBQcm9taXNlPEFwaVJlc3BvbnNlPHsgY29pbnM6IG51bWJlcjsgbWF0ZXJpYWxzOiBudW1iZXI7IHhwOiBudW1iZXIgfT4+IHtcbiAgICBjb25zdCBhY2MgPSB0aGlzLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICBjb25zdCBtID0gYWNjLm1pc3Npb25zLmZpbmQoKHgpID0+IHguaWQgPT09IG1pc3Npb25JZCk7XG4gICAgaWYgKCFtKSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnTWlzc2lvbiBub3QgZm91bmQuJyB9O1xuICAgIGlmIChtLmNsYWltZWQpIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6ICdSZXdhcmQgYWxyZWFkeSBjbGFpbWVkLicgfTtcbiAgICBpZiAobS5wcm9ncmVzcyA8IG0udGFyZ2V0KSByZXR1cm4geyBvazogZmFsc2UsIGVycm9yOiAnTWlzc2lvbiBpcyBub3QgeWV0IGNvbXBsZXRlLicgfTtcblxuICAgIG0uY2xhaW1lZCA9IHRydWU7XG4gICAgYWNjLnJlc291cmNlcy5jb2lucyArPSBtLnJld2FyZENvaW5zO1xuICAgIGFjYy5yZXNvdXJjZXMubWF0ZXJpYWxzICs9IG0ucmV3YXJkTWF0ZXJpYWxzO1xuICAgIHRoaXMuYWRkWHAoYWNjLCBtLnJld2FyZFhwKTtcbiAgICBhd2FpdCB0aGlzLnBlcnNpc3QoKTtcbiAgICB0aGlzLmVtaXQoKTtcbiAgICByZXR1cm4geyBvazogdHJ1ZSwgZGF0YTogeyBjb2luczogbS5yZXdhcmRDb2lucywgbWF0ZXJpYWxzOiBtLnJld2FyZE1hdGVyaWFscywgeHA6IG0ucmV3YXJkWHAgfSB9O1xuICB9XG5cbiAgYXN5bmMgYnV5U2hvcEl0ZW0oaXRlbUlkOiBzdHJpbmcpOiBQcm9taXNlPEFwaVJlc3BvbnNlPHN0cmluZz4+IHtcbiAgICBjb25zdCBhY2MgPSB0aGlzLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICBjb25zdCBpdGVtID0gU0hPUF9JVEVNUy5maW5kKChpKSA9PiBpLmlkID09PSBpdGVtSWQpO1xuICAgIGlmICghaXRlbSkgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ0l0ZW0gbm90IGZvdW5kLicgfTtcbiAgICBpZiAoaXRlbS5ncmFudFVubG9jayAmJiBhY2MucHVyY2hhc2VkU2hvcElkcy5pbmNsdWRlcyhpdGVtLmdyYW50VW5sb2NrKSkge1xuICAgICAgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogJ1lvdSBhbHJlYWR5IG93biB0aGlzIHBlcm1hbmVudCB1cGdyYWRlLicgfTtcbiAgICB9XG4gICAgaWYgKGFjYy5yZXNvdXJjZXMuY29pbnMgPCBpdGVtLmNvc3RDb2lucykgcmV0dXJuIHsgb2s6IGZhbHNlLCBlcnJvcjogYE5lZWQgJHtpdGVtLmNvc3RDb2luc30gQ29pbnMuYCB9O1xuICAgIGlmICgoaXRlbS5jb3N0TWF0ZXJpYWxzID8/IDApID4gYWNjLnJlc291cmNlcy5tYXRlcmlhbHMpIHtcbiAgICAgIHJldHVybiB7IG9rOiBmYWxzZSwgZXJyb3I6IGBOZWVkICR7aXRlbS5jb3N0TWF0ZXJpYWxzfSBNYXRlcmlhbHMuYCB9O1xuICAgIH1cblxuICAgIGFjYy5yZXNvdXJjZXMuY29pbnMgLT0gaXRlbS5jb3N0Q29pbnM7XG4gICAgYWNjLnJlc291cmNlcy5tYXRlcmlhbHMgLT0gaXRlbS5jb3N0TWF0ZXJpYWxzID8/IDA7XG5cbiAgICBpZiAoaXRlbS5ncmFudENvaW5zKSBhY2MucmVzb3VyY2VzLmNvaW5zICs9IGl0ZW0uZ3JhbnRDb2lucztcbiAgICBpZiAoaXRlbS5ncmFudE1hdGVyaWFscykgYWNjLnJlc291cmNlcy5tYXRlcmlhbHMgKz0gaXRlbS5ncmFudE1hdGVyaWFscztcbiAgICBpZiAoaXRlbS5ncmFudEZvb2QpIGFjYy5yZXNvdXJjZXMuZm9vZCArPSBpdGVtLmdyYW50Rm9vZDtcbiAgICBpZiAoaXRlbS5ncmFudEVuZXJneSkgYWNjLnJlc291cmNlcy5lbmVyZ3kgKz0gaXRlbS5ncmFudEVuZXJneTtcbiAgICBpZiAoaXRlbS5ncmFudFVuaXRzKSB7XG4gICAgICBmb3IgKGNvbnN0IFtrLCB2XSBvZiBPYmplY3QuZW50cmllcyhpdGVtLmdyYW50VW5pdHMpKSB7XG4gICAgICAgIGNvbnN0IGtleSA9IGsgYXMgVW5pdFR5cGVJZDtcbiAgICAgICAgYWNjLmFybXlba2V5XSA9IChhY2MuYXJteVtrZXldIHx8IDApICsgKHYgPz8gMCk7XG4gICAgICB9XG4gICAgfVxuICAgIGlmIChpdGVtLmdyYW50VW5sb2NrKSB7XG4gICAgICBhY2MucHVyY2hhc2VkU2hvcElkcy5wdXNoKGl0ZW0uZ3JhbnRVbmxvY2spO1xuICAgIH1cblxuICAgIHRoaXMuYWRkWHAoYWNjLCA0MCk7XG4gICAgYXdhaXQgdGhpcy5wZXJzaXN0KCk7XG4gICAgdGhpcy5lbWl0KCk7XG4gICAgcmV0dXJuIHsgb2s6IHRydWUsIGRhdGE6IGl0ZW0ubmFtZSB9O1xuICB9XG5cbiAgLy8gLS0tIEJhdHRsZSBWYWxpZGF0aW9uICYgUmVzb2x1dGlvbiAtLS1cbiAgYXN5bmMgY29uc3VtZURlcGxveWVkVW5pdCh1bml0VHlwZTogVW5pdFR5cGVJZCk6IFByb21pc2U8Ym9vbGVhbj4ge1xuICAgIGNvbnN0IGFjYyA9IHRoaXMuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIGlmICgoYWNjLmFybXlbdW5pdFR5cGVdIHx8IDApIDw9IDApIHJldHVybiBmYWxzZTtcbiAgICBhY2MuYXJteVt1bml0VHlwZV0gLT0gMTtcbiAgICB0aGlzLmVtaXQoKTtcbiAgICByZXR1cm4gdHJ1ZTtcbiAgfVxuXG4gIGFzeW5jIHJlc29sdmVCYXR0bGUocGFyYW1zOiB7XG4gICAgZGVmZW5kZXJJZDogc3RyaW5nO1xuICAgIGRlc3RydWN0aW9uUGVyY2VudDogbnVtYmVyO1xuICAgIGNpdHlIYWxsRGVzdHJveWVkOiBib29sZWFuO1xuICAgIGR1cmF0aW9uRWxhcHNlZFNlYzogbnVtYmVyO1xuICB9KTogUHJvbWlzZTxCYXR0bGVSZXN1bHRTdW1tYXJ5PiB7XG4gICAgY29uc3QgYWNjID0gdGhpcy5nZXRBY3RpdmVBY2NvdW50KCk7XG4gICAgY29uc3QgZGVmZW5kZXIgPSB0aGlzLmZpbmRBbnlQbGF5ZXIocGFyYW1zLmRlZmVuZGVySWQpO1xuICAgIGNvbnN0IGRlZmVuZGVyTmFtZSA9IGRlZmVuZGVyPy51c2VybmFtZSA/PyAnUml2YWwgQ2l0eSc7XG4gICAgY29uc3QgcGN0ID0gTWF0aC5tYXgoMCwgTWF0aC5taW4oMTAwLCBNYXRoLnJvdW5kKHBhcmFtcy5kZXN0cnVjdGlvblBlcmNlbnQpKSk7XG4gICAgY29uc3QgdmljdG9yeSA9IHBhcmFtcy5jaXR5SGFsbERlc3Ryb3llZCB8fCBwY3QgPj0gNTA7XG5cbiAgICBjb25zdCBkZWZMZXZlbCA9IGRlZmVuZGVyPy5sZXZlbCA/PyAxO1xuICAgIGNvbnN0IHJld2FyZENvaW5zID0gdmljdG9yeVxuICAgICAgPyBNYXRoLnJvdW5kKDI4MCArIGRlZkxldmVsICogMTIwICsgcGN0ICogMy41KVxuICAgICAgOiBNYXRoLnJvdW5kKDYwICsgcGN0ICogMS40KTtcbiAgICBjb25zdCByZXdhcmRNYXRlcmlhbHMgPSB2aWN0b3J5XG4gICAgICA/IE1hdGgucm91bmQoMTQwICsgZGVmTGV2ZWwgKiA2MCArIHBjdCAqIDEuOClcbiAgICAgIDogTWF0aC5yb3VuZCgzMCArIHBjdCAqIDAuOCk7XG4gICAgY29uc3QgcmV3YXJkWHAgPSB2aWN0b3J5ID8gMTQwICsgZGVmTGV2ZWwgKiAzNSA6IDQ1O1xuICAgIGNvbnN0IHRyb3BoaWVzRGVsdGEgPSB2aWN0b3J5ID8gMjQgKyBkZWZMZXZlbCAqIDQgOiAtMTA7XG5cbiAgICBhY2MucmVzb3VyY2VzLmNvaW5zICs9IHJld2FyZENvaW5zO1xuICAgIGFjYy5yZXNvdXJjZXMubWF0ZXJpYWxzICs9IHJld2FyZE1hdGVyaWFscztcbiAgICBhY2MudHJvcGhpZXMgPSBNYXRoLm1heCgwLCBhY2MudHJvcGhpZXMgKyB0cm9waGllc0RlbHRhKTtcbiAgICBpZiAodmljdG9yeSkgYWNjLmJhdHRsZXNXb24gKz0gMTtcbiAgICBlbHNlIGFjYy5iYXR0bGVzTG9zdCArPSAxO1xuXG4gICAgdGhpcy5hZGRYcChhY2MsIHJld2FyZFhwKTtcbiAgICB0aGlzLmluY3JlbWVudE1pc3Npb24oYWNjLCAnbV93aW5fYmF0dGxlJywgMSk7XG4gICAgdGhpcy5wdXNoTm90aWZpY2F0aW9uKFxuICAgICAgYWNjLFxuICAgICAgYCR7dmljdG9yeSA/ICdWaWN0b3J5JyA6ICdEZWZlYXQnfSB2cyAke2RlZmVuZGVyTmFtZX0gKCR7cGN0fSUgZGVzdHJveWVkKTogKyR7cmV3YXJkQ29pbnN9IENvaW5zLCArJHtyZXdhcmRNYXRlcmlhbHN9IE1hdGVyaWFscy5gXG4gICAgKTtcblxuICAgIGF3YWl0IHRoaXMucGVyc2lzdCgpO1xuICAgIHRoaXMuZW1pdCgpO1xuXG4gICAgcmV0dXJuIHtcbiAgICAgIHZpY3RvcnksXG4gICAgICBkZXN0cnVjdGlvblBlcmNlbnQ6IHBjdCxcbiAgICAgIGNpdHlIYWxsRGVzdHJveWVkOiBwYXJhbXMuY2l0eUhhbGxEZXN0cm95ZWQsXG4gICAgICBkdXJhdGlvbkVsYXBzZWRTZWM6IE1hdGgucm91bmQocGFyYW1zLmR1cmF0aW9uRWxhcHNlZFNlYyksXG4gICAgICByZXdhcmRDb2lucyxcbiAgICAgIHJld2FyZE1hdGVyaWFscyxcbiAgICAgIHJld2FyZFhwLFxuICAgICAgdHJvcGhpZXNEZWx0YSxcbiAgICAgIGRlZmVuZGVyTmFtZSxcbiAgICB9O1xuICB9XG59XG4iLCAiLyoqXG4gKiBAZmlsZW92ZXJ2aWV3IEVuZ2luZS1hZ25vc3RpYyBXZWIgQXVkaW8gcGx1bWJpbmcgZm9yIFBpbGxvd2ZvcnQgV2ViIGdhbWVzLlxuICpcbiAqIEhhbmRsZXMgZmlyc3QtZ2VzdHVyZSBBdWRpb0NvbnRleHQgdW5sb2NrLCBpZnJhbWUtc2FmZSBgZmV0Y2goc3RyaW5nKWAgYXVkaW9cbiAqIGxvYWRpbmcsIGxvb3BpbmcgQkdNIHdpdGggY3Jvc3NmYWRlL3N0b3AsIHJhdGUtbGltaXRlZCBvbmUtc2hvdCBTRlgsIHZvbHVtZVxuICogYnVzZXMsIGFuZCBvcHRpb25hbCBtdXRlIHBlcnNpc3RlbmNlLiBDb250YWlucyBubyBwcmVzZXQgc291bmRzOyBleHBvc2VzXG4gKiBgY29udGV4dGAgYW5kIGBzZnhHYWluYC9gYmdtR2FpbmAgc28gZ2FtZXMgd2l0aCBjdXN0b20gV2ViIEF1ZGlvIHN5bnRocyBjYW5cbiAqIGNvbm5lY3QgaW50byB0aGUgc2FtZSB1bmxvY2tlZCwgbXV0ZS1hd2FyZSBidXMuXG4gKi9cblxuaW1wb3J0IHtsb2FkU3RhdGUsIHNhdmVTdGF0ZX0gZnJvbSAnQHBpbGxvd2ZvcnQvd2ViLWtpdC9wbGF0Zm9ybSc7XG5cbi8qKiBPcHRpb25zIGZvciBjcmVhdGVBdWRpbygpLiAqL1xuZXhwb3J0IGludGVyZmFjZSBBdWRpb09wdGlvbnMge1xuICAvKiogSW5pdGlhbCBCR00gYnVzIGdhaW4gaW4gWzAsIDFdLiBEZWZhdWx0IDAuNS4gKi9cbiAgYmdtVm9sdW1lPzogbnVtYmVyO1xuICAvKiogSW5pdGlhbCBTRlggYnVzIGdhaW4gaW4gWzAsIDFdLiBEZWZhdWx0IDAuOC4gKi9cbiAgc2Z4Vm9sdW1lPzogbnVtYmVyO1xuICAvKiogSW5pdGlhbCBtdXRlIHN0YXRlIChvdmVycmlkZGVuIGlmIGBtdXRlU3RvcmFnZUtleWAgaGFzIGEgc2F2ZWQgdmFsdWUpLiAqL1xuICBtdXRlZD86IGJvb2xlYW47XG4gIC8qKiBXaGVuIHNldCwgbG9hZHMgYW5kIHBlcnNpc3RzIHRoZSBtdXRlIGJvb2xlYW4gdW5kZXIgdGhpcyBzdG9yYWdlIGtleS4gKi9cbiAgbXV0ZVN0b3JhZ2VLZXk/OiBzdHJpbmc7XG4gIC8qKiBEZWZhdWx0IG1pbmltdW0gbXMgYmV0d2VlbiBpZGVudGljYWwgU0ZYIHBsYXlzLiBEZWZhdWx0IDQwLiAqL1xuICBkZWZhdWx0U2Z4TWluR2FwTXM/OiBudW1iZXI7XG4gIC8qKiBUZXN0IGhvb2sgZm9yIHN1cHBseWluZyBhIGZha2UgQXVkaW9Db250ZXh0LiAqL1xuICBjcmVhdGVDb250ZXh0PzogKCkgPT4gQXVkaW9Db250ZXh0O1xuICAvKiogVGVzdCBob29rIGZvciB0aGUgbW9ub3RvbmljIGNsb2NrIChtcykuIERlZmF1bHRzIHRvIGBwZXJmb3JtYW5jZS5ub3dgLiAqL1xuICBub3c/OiAoKSA9PiBudW1iZXI7XG59XG5cbi8qKiBPcHRpb25zIGZvciBwbGF5QmdtKCkuICovXG5leHBvcnQgaW50ZXJmYWNlIEJnbVBsYXlPcHRpb25zIHtcbiAgbG9vcD86IGJvb2xlYW47XG4gIC8qKiBQZXItdHJhY2sgZ2FpbiBtdWx0aXBsaWVyIGluIFswLCAxXS4gRGVmYXVsdCAxLiAqL1xuICB2b2x1bWU/OiBudW1iZXI7XG4gIC8qKiBPcHRpb25hbCBmYWRlLWluL291dCBkdXJhdGlvbiBpbiBtcy4gRGVmYXVsdCAwLiAqL1xuICBmYWRlTXM/OiBudW1iZXI7XG59XG5cbi8qKiBPcHRpb25zIGZvciBwbGF5U2Z4KCkuICovXG5leHBvcnQgaW50ZXJmYWNlIFNmeFBsYXlPcHRpb25zIHtcbiAgLyoqIFBlci1wbGF5IGdhaW4gbXVsdGlwbGllciBpbiBbMCwgMV0uIERlZmF1bHQgMS4gKi9cbiAgdm9sdW1lPzogbnVtYmVyO1xuICAvKiogQmFzZSBwbGF5YmFjayByYXRlLiBEZWZhdWx0IDEuICovXG4gIHJhdGU/OiBudW1iZXI7XG4gIC8qKiBSYW5kb20gXHUwMEIxIHBsYXliYWNrIHJhdGUgc3ByZWFkIChlLmcuIDAuMDggXHUyMTkyIFtyYXRlLTAuMDgsIHJhdGUrMC4wOF0pLiAqL1xuICBqaXR0ZXI/OiBudW1iZXI7XG4gIC8qKiBNaW5pbXVtIG1zIGJldHdlZW4gcGxheXMgb2YgdGhlIHNhbWUga2V5LiBEZWZhdWx0cyB0byBgZGVmYXVsdFNmeE1pbkdhcE1zYC4gKi9cbiAgbWluR2FwTXM/OiBudW1iZXI7XG59XG5cbi8qKiBIYW5kbGUgcmV0dXJuZWQgYnkgY3JlYXRlQXVkaW8oKS4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgQXVkaW9NYW5hZ2VyIHtcbiAgLyoqIFVubG9ja2VkIEF1ZGlvQ29udGV4dCAobnVsbCBiZWZvcmUgZmlyc3QgdW5sb2NrIG9yIHdoZW4gdW5zdXBwb3J0ZWQpLiAqL1xuICByZWFkb25seSBjb250ZXh0OiBBdWRpb0NvbnRleHQgfCBudWxsO1xuICAvKiogQkdNIGdhaW4gYnVzIGZvciBjdXN0b20gcm91dGluZy4gKi9cbiAgcmVhZG9ubHkgYmdtR2FpbjogR2Fpbk5vZGUgfCBudWxsO1xuICAvKiogU0ZYIGdhaW4gYnVzIGZvciBjdXN0b20gV2ViIEF1ZGlvIHN5bnRocy4gKi9cbiAgcmVhZG9ubHkgc2Z4R2FpbjogR2Fpbk5vZGUgfCBudWxsO1xuICAvKiogTGF6aWx5IGNyZWF0ZXMgYW5kIHJlc3VtZXMgdGhlIEF1ZGlvQ29udGV4dDsgc2FmZSB0byBjYWxsIHJlcGVhdGVkbHkuICovXG4gIHVubG9jaygpOiBQcm9taXNlPHZvaWQ+O1xuICAvKiogUHJlbG9hZHMgbmFtZWQgYXVkaW8gVVJMcyBpbiBwYXJhbGxlbDsgbmV2ZXIgcmVqZWN0cyBvbiBtaXNzaW5nIGZpbGVzLiAqL1xuICBsb2FkKFxuICAgIHRyYWNrczogUmVjb3JkPHN0cmluZywgc3RyaW5nIHwgVVJMPixcbiAgKTogUHJvbWlzZTx7bG9hZGVkOiBzdHJpbmdbXTsgZmFpbGVkOiBzdHJpbmdbXX0+O1xuICAvKiogUGxheXMgYSBwcmVsb2FkZWQga2V5IG9yIFVSTCBhcyBsb29waW5nIEJHTS4gKi9cbiAgcGxheUJnbShrZXlPclVybDogc3RyaW5nLCBvcHRpb25zPzogQmdtUGxheU9wdGlvbnMpOiB2b2lkO1xuICAvKiogU3RvcHMgYWN0aXZlIEJHTSAod2l0aCBvcHRpb25hbCBmYWRlLW91dCBpbiBtcykuICovXG4gIHN0b3BCZ20oZmFkZU1zPzogbnVtYmVyKTogdm9pZDtcbiAgLyoqIFBsYXlzIGEgcHJlbG9hZGVkIGtleSBvciBVUkwgYXMgYSBvbmUtc2hvdCBTRlguICovXG4gIHBsYXlTZngoa2V5T3JVcmw6IHN0cmluZywgb3B0aW9ucz86IFNmeFBsYXlPcHRpb25zKTogdm9pZDtcbiAgc2V0TXV0ZWQobXV0ZWQ6IGJvb2xlYW4pOiB2b2lkO1xuICB0b2dnbGVNdXRlKCk6IGJvb2xlYW47XG4gIGlzTXV0ZWQoKTogYm9vbGVhbjtcbiAgc2V0QmdtVm9sdW1lKHZvbHVtZTogbnVtYmVyKTogdm9pZDtcbiAgc2V0U2Z4Vm9sdW1lKHZvbHVtZTogbnVtYmVyKTogdm9pZDtcbiAgLyoqIFN0b3BzIGF1ZGlvLCByZW1vdmVzIGdlc3R1cmUgbGlzdGVuZXJzLCBhbmQgY2xvc2VzIHRoZSBBdWRpb0NvbnRleHQuICovXG4gIGRpc3Bvc2UoKTogdm9pZDtcbn1cblxuZnVuY3Rpb24gY2xhbXAwMSh2OiBudW1iZXIpOiBudW1iZXIge1xuICByZXR1cm4gTnVtYmVyLmlzRmluaXRlKHYpID8gTWF0aC5taW4oMSwgTWF0aC5tYXgoMCwgdikpIDogMDtcbn1cblxuYXN5bmMgZnVuY3Rpb24gcmVhZFNhdmVkTXV0ZShrZXk6IHN0cmluZyk6IFByb21pc2U8Ym9vbGVhbiB8IG51bGw+IHtcbiAgY29uc3QgdmFsID0gYXdhaXQgbG9hZFN0YXRlPGJvb2xlYW4gfCBudWxsPihrZXksIG51bGwpO1xuICByZXR1cm4gdHlwZW9mIHZhbCA9PT0gJ2Jvb2xlYW4nID8gdmFsIDogbnVsbDtcbn1cblxuZnVuY3Rpb24gd3JpdGVTYXZlZE11dGUoa2V5OiBzdHJpbmcsIG11dGVkOiBib29sZWFuKTogdm9pZCB7XG4gIHZvaWQgc2F2ZVN0YXRlKGtleSwgbXV0ZWQpO1xufVxuXG4vKiogQ3JlYXRlcyBhbiBlbmdpbmUtYWdub3N0aWMgV2ViIEF1ZGlvIG1hbmFnZXIgd2l0aCBhdXRvbWF0aWMgZ2VzdHVyZSB1bmxvY2suICovXG5leHBvcnQgZnVuY3Rpb24gY3JlYXRlQXVkaW8ob3B0aW9uczogQXVkaW9PcHRpb25zID0ge30pOiBBdWRpb01hbmFnZXIge1xuICBsZXQgYmdtVm9sdW1lID0gY2xhbXAwMShvcHRpb25zLmJnbVZvbHVtZSA/PyAwLjUpO1xuICBsZXQgc2Z4Vm9sdW1lID0gY2xhbXAwMShvcHRpb25zLnNmeFZvbHVtZSA/PyAwLjgpO1xuICBsZXQgbXV0ZWQgPSBCb29sZWFuKG9wdGlvbnMubXV0ZWQgPz8gZmFsc2UpO1xuICBjb25zdCBtdXRlU3RvcmFnZUtleSA9IG9wdGlvbnMubXV0ZVN0b3JhZ2VLZXk7XG4gIGNvbnN0IGRlZmF1bHRTZnhNaW5HYXBNcyA9IE1hdGgubWF4KDAsIG9wdGlvbnMuZGVmYXVsdFNmeE1pbkdhcE1zID8/IDQwKTtcbiAgY29uc3Qgbm93ID0gb3B0aW9ucy5ub3cgPz8gKCgpID0+IHBlcmZvcm1hbmNlLm5vdygpKTtcblxuICBsZXQgY3R4OiBBdWRpb0NvbnRleHQgfCBudWxsID0gbnVsbDtcbiAgbGV0IG1hc3RlckdhaW46IEdhaW5Ob2RlIHwgbnVsbCA9IG51bGw7XG4gIGxldCBiZ21HYWluOiBHYWluTm9kZSB8IG51bGwgPSBudWxsO1xuICBsZXQgc2Z4R2FpbjogR2Fpbk5vZGUgfCBudWxsID0gbnVsbDtcbiAgbGV0IGRpc3Bvc2VkID0gZmFsc2U7XG4gIGxldCBtdXRlRXhwbGljaXRseVNldCA9IGZhbHNlO1xuXG4gIGNvbnN0IHJhd0J5dGVzID0gbmV3IE1hcDxzdHJpbmcsIEFycmF5QnVmZmVyPigpO1xuICBjb25zdCBkZWNvZGVkID0gbmV3IE1hcDxzdHJpbmcsIEF1ZGlvQnVmZmVyPigpO1xuICBjb25zdCBwZW5kaW5nTG9hZHMgPSBuZXcgTWFwPHN0cmluZywgUHJvbWlzZTx2b2lkPj4oKTtcbiAgY29uc3QgcmVnaXN0ZXJlZEtleXMgPSBuZXcgU2V0PHN0cmluZz4oKTtcbiAgY29uc3QgcGVuZGluZ0RlY29kZXMgPSBuZXcgTWFwPHN0cmluZywgUHJvbWlzZTxBdWRpb0J1ZmZlciB8IG51bGw+PigpO1xuICBjb25zdCBsYXN0U2Z4QXQgPSBuZXcgTWFwPHN0cmluZywgbnVtYmVyPigpO1xuXG4gIGxldCBjdXJyZW50QmdtOiB7XG4gICAga2V5OiBzdHJpbmc7XG4gICAgc291cmNlOiBBdWRpb0J1ZmZlclNvdXJjZU5vZGU7XG4gICAgZ2FpbjogR2Fpbk5vZGU7XG4gIH0gfCBudWxsID0gbnVsbDtcbiAgbGV0IHBlbmRpbmdCZ206IHtrZXk6IHN0cmluZzsgb3B0czogQmdtUGxheU9wdGlvbnN9IHwgbnVsbCA9IG51bGw7XG4gIGxldCBsb2FkaW5nQmdtS2V5OiBzdHJpbmcgfCBudWxsID0gbnVsbDtcbiAgbGV0IGJnbUdlbmVyYXRpb24gPSAwO1xuXG4gIGlmIChtdXRlU3RvcmFnZUtleSkge1xuICAgIHZvaWQgcmVhZFNhdmVkTXV0ZShtdXRlU3RvcmFnZUtleSkudGhlbigoc2F2ZWQpID0+IHtcbiAgICAgIGlmICghZGlzcG9zZWQgJiYgIW11dGVFeHBsaWNpdGx5U2V0ICYmIHNhdmVkICE9PSBudWxsKSB7XG4gICAgICAgIG11dGVkID0gc2F2ZWQ7XG4gICAgICAgIHN5bmNHYWlucygpO1xuICAgICAgfVxuICAgIH0pO1xuICB9XG5cbiAgZnVuY3Rpb24gc3luY0dhaW5zKCk6IHZvaWQge1xuICAgIGlmIChtYXN0ZXJHYWluKSBtYXN0ZXJHYWluLmdhaW4udmFsdWUgPSBtdXRlZCA/IDAgOiAxO1xuICAgIGlmIChiZ21HYWluKSBiZ21HYWluLmdhaW4udmFsdWUgPSBiZ21Wb2x1bWU7XG4gICAgaWYgKHNmeEdhaW4pIHNmeEdhaW4uZ2Fpbi52YWx1ZSA9IHNmeFZvbHVtZTtcbiAgfVxuXG4gIGZ1bmN0aW9uIGVuc3VyZUNvbnRleHQoKTogQXVkaW9Db250ZXh0IHwgbnVsbCB7XG4gICAgaWYgKGRpc3Bvc2VkKSByZXR1cm4gbnVsbDtcbiAgICBpZiAoY3R4KSByZXR1cm4gY3R4O1xuICAgIGNvbnN0IGN0b3IgPVxuICAgICAgb3B0aW9ucy5jcmVhdGVDb250ZXh0ID8/XG4gICAgICAoKCkgPT4ge1xuICAgICAgICBjb25zdCBBdWRpb0N0eCA9XG4gICAgICAgICAgZ2xvYmFsVGhpcy5BdWRpb0NvbnRleHQgPz9cbiAgICAgICAgICAoZ2xvYmFsVGhpcyBhcyB7d2Via2l0QXVkaW9Db250ZXh0PzogdHlwZW9mIEF1ZGlvQ29udGV4dH0pXG4gICAgICAgICAgICAud2Via2l0QXVkaW9Db250ZXh0O1xuICAgICAgICBpZiAoIUF1ZGlvQ3R4KSB0aHJvdyBuZXcgRXJyb3IoJ0F1ZGlvQ29udGV4dCB1bmF2YWlsYWJsZScpO1xuICAgICAgICByZXR1cm4gbmV3IEF1ZGlvQ3R4KCk7XG4gICAgICB9KTtcbiAgICB0cnkge1xuICAgICAgY3R4ID0gY3RvcigpO1xuICAgICAgbWFzdGVyR2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgICBiZ21HYWluID0gY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICAgIHNmeEdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgYmdtR2Fpbi5jb25uZWN0KG1hc3RlckdhaW4pO1xuICAgICAgc2Z4R2Fpbi5jb25uZWN0KG1hc3RlckdhaW4pO1xuICAgICAgbWFzdGVyR2Fpbi5jb25uZWN0KGN0eC5kZXN0aW5hdGlvbik7XG4gICAgICBzeW5jR2FpbnMoKTtcbiAgICAgIHJldHVybiBjdHg7XG4gICAgfSBjYXRjaCB7XG4gICAgICBjdHggPSBudWxsO1xuICAgICAgcmV0dXJuIG51bGw7XG4gICAgfVxuICB9XG5cbiAgYXN5bmMgZnVuY3Rpb24gZmV0Y2hCeXRlcyh1cmw6IHN0cmluZyB8IFVSTCk6IFByb21pc2U8QXJyYXlCdWZmZXIgfCBudWxsPiB7XG4gICAgdHJ5IHtcbiAgICAgIC8vIFBsYWluIHN0cmluZyBmZXRjaCgpIHdvcmtzIGluc2lkZSB0aGUgYmxvYjogcHJldmlldyBpZnJhbWUgYnJpZGdlLlxuICAgICAgY29uc3QgcmVzID0gYXdhaXQgZmV0Y2goU3RyaW5nKHVybCkpO1xuICAgICAgaWYgKCFyZXMub2spIHJldHVybiBudWxsO1xuICAgICAgcmV0dXJuIGF3YWl0IHJlcy5hcnJheUJ1ZmZlcigpO1xuICAgIH0gY2F0Y2gge1xuICAgICAgcmV0dXJuIG51bGw7XG4gICAgfVxuICB9XG5cbiAgYXN5bmMgZnVuY3Rpb24gcmVzb2x2ZUJ1ZmZlcihrZXlPclVybDogc3RyaW5nKTogUHJvbWlzZTxBdWRpb0J1ZmZlciB8IG51bGw+IHtcbiAgICBpZiAoZGlzcG9zZWQpIHJldHVybiBudWxsO1xuICAgIGNvbnN0IGNhY2hlZCA9IGRlY29kZWQuZ2V0KGtleU9yVXJsKTtcbiAgICBpZiAoY2FjaGVkKSByZXR1cm4gY2FjaGVkO1xuICAgIGNvbnN0IGluZmxpZ2h0ID0gcGVuZGluZ0RlY29kZXMuZ2V0KGtleU9yVXJsKTtcbiAgICBpZiAoaW5mbGlnaHQpIHJldHVybiBpbmZsaWdodDtcblxuICAgIGNvbnN0IHRhc2sgPSAoYXN5bmMgKCkgPT4ge1xuICAgICAgdHJ5IHtcbiAgICAgICAgY29uc3QgcGVuZGluZ0xvYWQgPSBwZW5kaW5nTG9hZHMuZ2V0KGtleU9yVXJsKTtcbiAgICAgICAgaWYgKHBlbmRpbmdMb2FkKSB7XG4gICAgICAgICAgYXdhaXQgcGVuZGluZ0xvYWQ7XG4gICAgICAgICAgaWYgKGRpc3Bvc2VkKSByZXR1cm4gbnVsbDtcbiAgICAgICAgICBjb25zdCBhZnRlckxvYWQgPSBkZWNvZGVkLmdldChrZXlPclVybCk7XG4gICAgICAgICAgaWYgKGFmdGVyTG9hZCkgcmV0dXJuIGFmdGVyTG9hZDtcbiAgICAgICAgfVxuICAgICAgICBjb25zdCBhdWRpb0N0eCA9IGVuc3VyZUNvbnRleHQoKTtcbiAgICAgICAgaWYgKCFhdWRpb0N0eCkgcmV0dXJuIG51bGw7XG4gICAgICAgIGxldCBieXRlcyA9IHJhd0J5dGVzLmdldChrZXlPclVybCk7XG4gICAgICAgIGlmICghYnl0ZXMpIHtcbiAgICAgICAgICBpZiAocmVnaXN0ZXJlZEtleXMuaGFzKGtleU9yVXJsKSkgcmV0dXJuIG51bGw7XG4gICAgICAgICAgY29uc3QgZmV0Y2hlZCA9IGF3YWl0IGZldGNoQnl0ZXMoa2V5T3JVcmwpO1xuICAgICAgICAgIGlmICghZmV0Y2hlZCB8fCBkaXNwb3NlZCkgcmV0dXJuIG51bGw7XG4gICAgICAgICAgYnl0ZXMgPSBmZXRjaGVkO1xuICAgICAgICB9XG4gICAgICAgIC8vIFNsaWNlIHNvIGRlY29kZUF1ZGlvRGF0YSBkZXRhY2hpbmcgdGhlIGJ1ZmZlciBkb2VzIG5vdCBjb3JydXB0IGNhY2hlLlxuICAgICAgICBjb25zdCBidWYgPSBhd2FpdCBhdWRpb0N0eC5kZWNvZGVBdWRpb0RhdGEoYnl0ZXMuc2xpY2UoMCkpO1xuICAgICAgICBpZiAoZGlzcG9zZWQpIHJldHVybiBudWxsO1xuICAgICAgICByYXdCeXRlcy5kZWxldGUoa2V5T3JVcmwpO1xuICAgICAgICBkZWNvZGVkLnNldChrZXlPclVybCwgYnVmKTtcbiAgICAgICAgcmV0dXJuIGJ1ZjtcbiAgICAgIH0gY2F0Y2gge1xuICAgICAgICByYXdCeXRlcy5kZWxldGUoa2V5T3JVcmwpO1xuICAgICAgICByZXR1cm4gbnVsbDtcbiAgICAgIH0gZmluYWxseSB7XG4gICAgICAgIHBlbmRpbmdEZWNvZGVzLmRlbGV0ZShrZXlPclVybCk7XG4gICAgICB9XG4gICAgfSkoKTtcbiAgICBwZW5kaW5nRGVjb2Rlcy5zZXQoa2V5T3JVcmwsIHRhc2spO1xuICAgIHJldHVybiB0YXNrO1xuICB9XG5cbiAgZnVuY3Rpb24gc3RvcEJnbShmYWRlTXMgPSAwKTogdm9pZCB7XG4gICAgYmdtR2VuZXJhdGlvbisrO1xuICAgIHBlbmRpbmdCZ20gPSBudWxsO1xuICAgIGxvYWRpbmdCZ21LZXkgPSBudWxsO1xuICAgIGlmICghY3VycmVudEJnbSkgcmV0dXJuO1xuICAgIGNvbnN0IGFjdGl2ZSA9IGN1cnJlbnRCZ207XG4gICAgY3VycmVudEJnbSA9IG51bGw7XG4gICAgdHJ5IHtcbiAgICAgIGlmIChmYWRlTXMgPiAwICYmIGN0eCAmJiBhY3RpdmUuZ2Fpbi5nYWluLmxpbmVhclJhbXBUb1ZhbHVlQXRUaW1lKSB7XG4gICAgICAgIGNvbnN0IHQgPSBjdHguY3VycmVudFRpbWU7XG4gICAgICAgIGFjdGl2ZS5nYWluLmdhaW4uY2FuY2VsU2NoZWR1bGVkVmFsdWVzPy4odCk7XG4gICAgICAgIGFjdGl2ZS5nYWluLmdhaW4uc2V0VmFsdWVBdFRpbWU/LihhY3RpdmUuZ2Fpbi5nYWluLnZhbHVlLCB0KTtcbiAgICAgICAgYWN0aXZlLmdhaW4uZ2Fpbi5saW5lYXJSYW1wVG9WYWx1ZUF0VGltZSgwLCB0ICsgZmFkZU1zIC8gMTAwMCk7XG4gICAgICAgIGFjdGl2ZS5zb3VyY2Uuc3RvcCh0ICsgZmFkZU1zIC8gMTAwMCk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBhY3RpdmUuc291cmNlLnN0b3AoKTtcbiAgICAgIH1cbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIFNvdXJjZSBtYXkgYWxyZWFkeSBoYXZlIGVuZGVkLlxuICAgIH1cbiAgfVxuXG4gIGZ1bmN0aW9uIHN0YXJ0QmdtTm93KGtleTogc3RyaW5nLCBvcHRzOiBCZ21QbGF5T3B0aW9ucywgZ2VuOiBudW1iZXIpOiB2b2lkIHtcbiAgICBsb2FkaW5nQmdtS2V5ID0ga2V5O1xuICAgIHZvaWQgcmVzb2x2ZUJ1ZmZlcihrZXkpLnRoZW4oKGJ1ZmZlcikgPT4ge1xuICAgICAgaWYgKGdlbiA9PT0gYmdtR2VuZXJhdGlvbiAmJiBsb2FkaW5nQmdtS2V5ID09PSBrZXkpIHtcbiAgICAgICAgbG9hZGluZ0JnbUtleSA9IG51bGw7XG4gICAgICB9XG4gICAgICBpZiAoZGlzcG9zZWQgfHwgZ2VuICE9PSBiZ21HZW5lcmF0aW9uIHx8ICFidWZmZXIgfHwgIWN0eCB8fCAhYmdtR2Fpbikge1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgICBpZiAoY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgICBwZW5kaW5nQmdtID0ge2tleSwgb3B0c307XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIGNvbnN0IHNvdXJjZSA9IGN0eC5jcmVhdGVCdWZmZXJTb3VyY2UoKTtcbiAgICAgIGNvbnN0IGdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgY29uc3QgdGFyZ2V0Vm9sID0gY2xhbXAwMShvcHRzLnZvbHVtZSA/PyAxKTtcbiAgICAgIHNvdXJjZS5idWZmZXIgPSBidWZmZXI7XG4gICAgICBzb3VyY2UubG9vcCA9IG9wdHMubG9vcCA/PyB0cnVlO1xuICAgICAgc291cmNlLmNvbm5lY3QoZ2Fpbik7XG4gICAgICBnYWluLmNvbm5lY3QoYmdtR2Fpbik7XG4gICAgICBjb25zdCBmYWRlTXMgPSBNYXRoLm1heCgwLCBvcHRzLmZhZGVNcyA/PyAwKTtcbiAgICAgIGlmIChmYWRlTXMgPiAwICYmIGdhaW4uZ2Fpbi5saW5lYXJSYW1wVG9WYWx1ZUF0VGltZSkge1xuICAgICAgICBjb25zdCB0ID0gY3R4LmN1cnJlbnRUaW1lO1xuICAgICAgICBnYWluLmdhaW4uc2V0VmFsdWVBdFRpbWU/LigwLCB0KTtcbiAgICAgICAgZ2Fpbi5nYWluLmxpbmVhclJhbXBUb1ZhbHVlQXRUaW1lKHRhcmdldFZvbCwgdCArIGZhZGVNcyAvIDEwMDApO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgZ2Fpbi5nYWluLnZhbHVlID0gdGFyZ2V0Vm9sO1xuICAgICAgfVxuICAgICAgc291cmNlLm9uZW5kZWQgPSAoKSA9PiB7XG4gICAgICAgIGlmIChjdXJyZW50QmdtPy5zb3VyY2UgPT09IHNvdXJjZSkge1xuICAgICAgICAgIGN1cnJlbnRCZ20gPSBudWxsO1xuICAgICAgICB9XG4gICAgICB9O1xuICAgICAgc291cmNlLnN0YXJ0KCk7XG4gICAgICBjdXJyZW50QmdtID0ge2tleSwgc291cmNlLCBnYWlufTtcbiAgICB9KTtcbiAgfVxuXG4gIGZ1bmN0aW9uIHBsYXlCZ20oa2V5T3JVcmw6IHN0cmluZywgb3B0czogQmdtUGxheU9wdGlvbnMgPSB7fSk6IHZvaWQge1xuICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuO1xuICAgIGlmIChjdXJyZW50QmdtPy5rZXkgPT09IGtleU9yVXJsIHx8IGxvYWRpbmdCZ21LZXkgPT09IGtleU9yVXJsKSByZXR1cm47XG4gICAgc3RvcEJnbShvcHRzLmZhZGVNcyA/PyAwKTtcbiAgICBjb25zdCBnZW4gPSArK2JnbUdlbmVyYXRpb247XG4gICAgY29uc3QgYXVkaW9DdHggPSBlbnN1cmVDb250ZXh0KCk7XG4gICAgaWYgKCFhdWRpb0N0eCB8fCBhdWRpb0N0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHBlbmRpbmdCZ20gPSB7a2V5OiBrZXlPclVybCwgb3B0c307XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIHN0YXJ0QmdtTm93KGtleU9yVXJsLCBvcHRzLCBnZW4pO1xuICB9XG5cbiAgYXN5bmMgZnVuY3Rpb24gdW5sb2NrKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuO1xuICAgIGNvbnN0IGF1ZGlvQ3R4ID0gZW5zdXJlQ29udGV4dCgpO1xuICAgIGlmICghYXVkaW9DdHgpIHJldHVybjtcbiAgICBpZiAoYXVkaW9DdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICB0cnkge1xuICAgICAgICBhd2FpdCBhdWRpb0N0eC5yZXN1bWUoKTtcbiAgICAgIH0gY2F0Y2gge1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgfVxuICAgIGlmIChhdWRpb0N0eC5zdGF0ZSA9PT0gJ3J1bm5pbmcnKSB7XG4gICAgICBhYm9ydC5hYm9ydCgpO1xuICAgICAgaWYgKHBlbmRpbmdCZ20gJiYgIWRpc3Bvc2VkKSB7XG4gICAgICAgIGNvbnN0IHtrZXksIG9wdHN9ID0gcGVuZGluZ0JnbTtcbiAgICAgICAgcGVuZGluZ0JnbSA9IG51bGw7XG4gICAgICAgIHN0YXJ0QmdtTm93KGtleSwgb3B0cywgYmdtR2VuZXJhdGlvbik7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgY29uc3QgYWJvcnQgPSBuZXcgQWJvcnRDb250cm9sbGVyKCk7XG4gIGNvbnN0IHdpbiA9IChnbG9iYWxUaGlzIGFzIHt3aW5kb3c/OiBXaW5kb3d9KS53aW5kb3c7XG4gIGlmICh3aW4/LmFkZEV2ZW50TGlzdGVuZXIpIHtcbiAgICBjb25zdCBvbkdlc3R1cmUgPSAoKSA9PiB7XG4gICAgICB2b2lkIHVubG9jaygpO1xuICAgIH07XG4gICAgd2luLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgb25HZXN0dXJlLCB7c2lnbmFsOiBhYm9ydC5zaWduYWx9KTtcbiAgICB3aW4uYWRkRXZlbnRMaXN0ZW5lcigna2V5ZG93bicsIG9uR2VzdHVyZSwge3NpZ25hbDogYWJvcnQuc2lnbmFsfSk7XG4gIH1cblxuICByZXR1cm4ge1xuICAgIGdldCBjb250ZXh0KCkge1xuICAgICAgcmV0dXJuIGN0eDtcbiAgICB9LFxuICAgIGdldCBiZ21HYWluKCkge1xuICAgICAgcmV0dXJuIGJnbUdhaW47XG4gICAgfSxcbiAgICBnZXQgc2Z4R2FpbigpIHtcbiAgICAgIHJldHVybiBzZnhHYWluO1xuICAgIH0sXG4gICAgdW5sb2NrLFxuICAgIGFzeW5jIGxvYWQodHJhY2tzKSB7XG4gICAgICBpZiAoZGlzcG9zZWQpIHJldHVybiB7bG9hZGVkOiBbXSwgZmFpbGVkOiBPYmplY3Qua2V5cyh0cmFja3MpfTtcbiAgICAgIGNvbnN0IGxvYWRlZDogc3RyaW5nW10gPSBbXTtcbiAgICAgIGNvbnN0IGZhaWxlZDogc3RyaW5nW10gPSBbXTtcbiAgICAgIGF3YWl0IFByb21pc2UuYWxsKFxuICAgICAgICBPYmplY3QuZW50cmllcyh0cmFja3MpLm1hcCgoW2tleSwgdXJsXSkgPT4ge1xuICAgICAgICAgIHJlZ2lzdGVyZWRLZXlzLmFkZChrZXkpO1xuICAgICAgICAgIGNvbnN0IHRhc2sgPSAoYXN5bmMgKCkgPT4ge1xuICAgICAgICAgICAgY29uc3QgYnl0ZXMgPSBhd2FpdCBmZXRjaEJ5dGVzKHVybCk7XG4gICAgICAgICAgICBpZiAoIWJ5dGVzIHx8IGRpc3Bvc2VkKSB7XG4gICAgICAgICAgICAgIGZhaWxlZC5wdXNoKGtleSk7XG4gICAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIGlmIChjdHgpIHtcbiAgICAgICAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgICAgICBjb25zdCBidWYgPSBhd2FpdCBjdHguZGVjb2RlQXVkaW9EYXRhKGJ5dGVzLnNsaWNlKDApKTtcbiAgICAgICAgICAgICAgICBpZiAoZGlzcG9zZWQpIHtcbiAgICAgICAgICAgICAgICAgIGZhaWxlZC5wdXNoKGtleSk7XG4gICAgICAgICAgICAgICAgICByZXR1cm47XG4gICAgICAgICAgICAgICAgfVxuICAgICAgICAgICAgICAgIGRlY29kZWQuc2V0KGtleSwgYnVmKTtcbiAgICAgICAgICAgICAgICBsb2FkZWQucHVzaChrZXkpO1xuICAgICAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICAgICAgfSBjYXRjaCB7XG4gICAgICAgICAgICAgICAgZmFpbGVkLnB1c2goa2V5KTtcbiAgICAgICAgICAgICAgICByZXR1cm47XG4gICAgICAgICAgICAgIH1cbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIHJhd0J5dGVzLnNldChrZXksIGJ5dGVzKTtcbiAgICAgICAgICAgIGxvYWRlZC5wdXNoKGtleSk7XG4gICAgICAgICAgfSkoKTtcbiAgICAgICAgICBjb25zdCB0cmFja2VkID0gdGFzay5maW5hbGx5KCgpID0+IHtcbiAgICAgICAgICAgIGlmIChwZW5kaW5nTG9hZHMuZ2V0KGtleSkgPT09IHRyYWNrZWQpIHtcbiAgICAgICAgICAgICAgcGVuZGluZ0xvYWRzLmRlbGV0ZShrZXkpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgIH0pO1xuICAgICAgICAgIHBlbmRpbmdMb2Fkcy5zZXQoa2V5LCB0cmFja2VkKTtcbiAgICAgICAgICByZXR1cm4gdHJhY2tlZDtcbiAgICAgICAgfSksXG4gICAgICApO1xuICAgICAgcmV0dXJuIHtsb2FkZWQsIGZhaWxlZH07XG4gICAgfSxcbiAgICBwbGF5QmdtLFxuICAgIHN0b3BCZ20sXG4gICAgcGxheVNmeChrZXlPclVybCwgb3B0cyA9IHt9KSB7XG4gICAgICBpZiAoZGlzcG9zZWQgfHwgbXV0ZWQpIHJldHVybjtcbiAgICAgIGNvbnN0IGF1ZGlvQ3R4ID0gZW5zdXJlQ29udGV4dCgpO1xuICAgICAgaWYgKCFhdWRpb0N0eCB8fCBhdWRpb0N0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcgfHwgIXNmeEdhaW4pIHJldHVybjtcbiAgICAgIGNvbnN0IG1pbkdhcCA9IG9wdHMubWluR2FwTXMgPz8gZGVmYXVsdFNmeE1pbkdhcE1zO1xuICAgICAgY29uc3QgdCA9IG5vdygpO1xuICAgICAgY29uc3QgcHJldiA9IGxhc3RTZnhBdC5nZXQoa2V5T3JVcmwpO1xuICAgICAgaWYgKG1pbkdhcCA+IDAgJiYgcHJldiAhPT0gdW5kZWZpbmVkICYmIHQgLSBwcmV2IDwgbWluR2FwKSByZXR1cm47XG4gICAgICBsYXN0U2Z4QXQuc2V0KGtleU9yVXJsLCB0KTtcblxuICAgICAgdm9pZCByZXNvbHZlQnVmZmVyKGtleU9yVXJsKS50aGVuKChidWZmZXIpID0+IHtcbiAgICAgICAgaWYgKGRpc3Bvc2VkIHx8IG11dGVkIHx8ICFidWZmZXIgfHwgIWN0eCB8fCAhc2Z4R2FpbikgcmV0dXJuO1xuICAgICAgICBjb25zdCBzb3VyY2UgPSBjdHguY3JlYXRlQnVmZmVyU291cmNlKCk7XG4gICAgICAgIGNvbnN0IGdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgICBzb3VyY2UuYnVmZmVyID0gYnVmZmVyO1xuICAgICAgICBjb25zdCBiYXNlUmF0ZSA9IG9wdHMucmF0ZSA/PyAxO1xuICAgICAgICBjb25zdCBqaXR0ZXIgPSBvcHRzLmppdHRlciA/PyAwO1xuICAgICAgICBpZiAoc291cmNlLnBsYXliYWNrUmF0ZSkge1xuICAgICAgICAgIHNvdXJjZS5wbGF5YmFja1JhdGUudmFsdWUgPVxuICAgICAgICAgICAgaml0dGVyID4gMFxuICAgICAgICAgICAgICA/IE1hdGgubWF4KDAuMjUsIGJhc2VSYXRlICsgKE1hdGgucmFuZG9tKCkgKiAyIC0gMSkgKiBqaXR0ZXIpXG4gICAgICAgICAgICAgIDogYmFzZVJhdGU7XG4gICAgICAgIH1cbiAgICAgICAgZ2Fpbi5nYWluLnZhbHVlID0gY2xhbXAwMShvcHRzLnZvbHVtZSA/PyAxKTtcbiAgICAgICAgc291cmNlLmNvbm5lY3QoZ2Fpbik7XG4gICAgICAgIGdhaW4uY29ubmVjdChzZnhHYWluKTtcbiAgICAgICAgc291cmNlLnN0YXJ0KCk7XG4gICAgICB9KTtcbiAgICB9LFxuICAgIHNldE11dGVkKG5leHQpIHtcbiAgICAgIG11dGVFeHBsaWNpdGx5U2V0ID0gdHJ1ZTtcbiAgICAgIG11dGVkID0gQm9vbGVhbihuZXh0KTtcbiAgICAgIHN5bmNHYWlucygpO1xuICAgICAgaWYgKG11dGVTdG9yYWdlS2V5KSB3cml0ZVNhdmVkTXV0ZShtdXRlU3RvcmFnZUtleSwgbXV0ZWQpO1xuICAgIH0sXG4gICAgdG9nZ2xlTXV0ZSgpIHtcbiAgICAgIG11dGVFeHBsaWNpdGx5U2V0ID0gdHJ1ZTtcbiAgICAgIG11dGVkID0gIW11dGVkO1xuICAgICAgc3luY0dhaW5zKCk7XG4gICAgICBpZiAobXV0ZVN0b3JhZ2VLZXkpIHdyaXRlU2F2ZWRNdXRlKG11dGVTdG9yYWdlS2V5LCBtdXRlZCk7XG4gICAgICByZXR1cm4gbXV0ZWQ7XG4gICAgfSxcbiAgICBpc011dGVkOiAoKSA9PiBtdXRlZCxcbiAgICBzZXRCZ21Wb2x1bWUodm9sdW1lKSB7XG4gICAgICBiZ21Wb2x1bWUgPSBjbGFtcDAxKHZvbHVtZSk7XG4gICAgICBzeW5jR2FpbnMoKTtcbiAgICB9LFxuICAgIHNldFNmeFZvbHVtZSh2b2x1bWUpIHtcbiAgICAgIHNmeFZvbHVtZSA9IGNsYW1wMDEodm9sdW1lKTtcbiAgICAgIHN5bmNHYWlucygpO1xuICAgIH0sXG4gICAgZGlzcG9zZSgpIHtcbiAgICAgIGRpc3Bvc2VkID0gdHJ1ZTtcbiAgICAgIHN0b3BCZ20oKTtcbiAgICAgIGFib3J0LmFib3J0KCk7XG4gICAgICBjb25zdCB0b0Nsb3NlID0gY3R4O1xuICAgICAgY3R4ID0gbnVsbDtcbiAgICAgIG1hc3RlckdhaW4gPSBudWxsO1xuICAgICAgYmdtR2FpbiA9IG51bGw7XG4gICAgICBzZnhHYWluID0gbnVsbDtcbiAgICAgIHZvaWQgdG9DbG9zZT8uY2xvc2U/LigpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9LFxuICB9O1xufVxuIiwgImltcG9ydCB7IGNyZWF0ZUF1ZGlvLCB0eXBlIEF1ZGlvTWFuYWdlciB9IGZyb20gJ0BwaWxsb3dmb3J0L3dlYi1raXQvYXVkaW8nO1xuaW1wb3J0IHR5cGUgeyBHYW1lU2V0dGluZ3MgfSBmcm9tICcuLi90eXBlcyc7XG5cbmV4cG9ydCB0eXBlIFNmeEtleSA9XG4gIHwgJ2NsaWNrJ1xuICB8ICdwbGFjZSdcbiAgfCAndXBncmFkZSdcbiAgfCAnY29sbGVjdCdcbiAgfCAndHJhaW4nXG4gIHwgJ2Nhbm5vbidcbiAgfCAnaGl0J1xuICB8ICdleHBsb2RlJ1xuICB8ICd2aWN0b3J5J1xuICB8ICdkZWZlYXQnXG4gIHwgJ2NvaW5fdHJhbnNmZXInO1xuXG5leHBvcnQgY2xhc3MgU291bmRFbmdpbmUge1xuICBwcml2YXRlIGF1ZGlvOiBBdWRpb01hbmFnZXI7XG4gIHByaXZhdGUgY3VycmVudEJnbTogJ2NpdHknIHwgJ2JhdHRsZScgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSB1bmxvY2tlZCA9IGZhbHNlO1xuICBwcml2YXRlIGxvYWRlZCA9IGZhbHNlO1xuXG4gIGNvbnN0cnVjdG9yKCkge1xuICAgIHRoaXMuYXVkaW8gPSBjcmVhdGVBdWRpbyh7XG4gICAgICBiZ21Wb2x1bWU6IDAuNDUsXG4gICAgICBzZnhWb2x1bWU6IDAuNzUsXG4gICAgICBkZWZhdWx0U2Z4TWluR2FwTXM6IDU1LFxuICAgICAgbXV0ZVN0b3JhZ2VLZXk6ICdteV9jaXR5X211dGVkJyxcbiAgICB9KTtcbiAgfVxuXG4gIGFzeW5jIHByZWxvYWQoKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgaWYgKHRoaXMubG9hZGVkKSByZXR1cm47XG4gICAgdGhpcy5sb2FkZWQgPSB0cnVlO1xuICAgIGF3YWl0IHRoaXMuYXVkaW8ubG9hZCh7XG4gICAgICBiZ21fY2l0eTogJ2Fzc2V0cy9hdWRpby9iZ21fY2l0eS5tcDMnLFxuICAgICAgYmdtX2JhdHRsZTogJ2Fzc2V0cy9hdWRpby9iZ21fYmF0dGxlLm1wMycsXG4gICAgICBjbGljazogJ2Fzc2V0cy9hdWRpby9jbGljay53YXYnLFxuICAgICAgcGxhY2U6ICdhc3NldHMvYXVkaW8vcGxhY2Uud2F2JyxcbiAgICAgIHVwZ3JhZGU6ICdhc3NldHMvYXVkaW8vdXBncmFkZS53YXYnLFxuICAgICAgY29sbGVjdDogJ2Fzc2V0cy9hdWRpby9jb2xsZWN0LndhdicsXG4gICAgICB0cmFpbjogJ2Fzc2V0cy9hdWRpby90cmFpbi53YXYnLFxuICAgICAgY2Fubm9uOiAnYXNzZXRzL2F1ZGlvL2Nhbm5vbi53YXYnLFxuICAgICAgaGl0OiAnYXNzZXRzL2F1ZGlvL2hpdC53YXYnLFxuICAgICAgZXhwbG9kZTogJ2Fzc2V0cy9hdWRpby9leHBsb2RlLndhdicsXG4gICAgICB2aWN0b3J5OiAnYXNzZXRzL2F1ZGlvL3ZpY3Rvcnkud2F2JyxcbiAgICAgIGRlZmVhdDogJ2Fzc2V0cy9hdWRpby9kZWZlYXQud2F2JyxcbiAgICAgIGNvaW5fdHJhbnNmZXI6ICdhc3NldHMvYXVkaW8vY29pbl90cmFuc2Zlci53YXYnLFxuICAgIH0pO1xuICB9XG5cbiAgdW5sb2NrQW5kU3RhcnQobW9kZTogJ2NpdHknIHwgJ2JhdHRsZScgPSAnY2l0eScpOiB2b2lkIHtcbiAgICB0aGlzLmF1ZGlvLnVubG9jaygpO1xuICAgIHRoaXMudW5sb2NrZWQgPSB0cnVlO1xuICAgIHRoaXMucGxheUJnbShtb2RlKTtcbiAgfVxuXG4gIHBsYXlCZ20obW9kZTogJ2NpdHknIHwgJ2JhdHRsZScpOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMudW5sb2NrZWQpIHJldHVybjtcbiAgICBpZiAodGhpcy5jdXJyZW50QmdtID09PSBtb2RlKSByZXR1cm47XG4gICAgdGhpcy5jdXJyZW50QmdtID0gbW9kZTtcbiAgICB0aGlzLmF1ZGlvLnBsYXlCZ20obW9kZSA9PT0gJ2JhdHRsZScgPyAnYmdtX2JhdHRsZScgOiAnYmdtX2NpdHknLCB7XG4gICAgICBsb29wOiB0cnVlLFxuICAgICAgZmFkZU1zOiA0NTAsXG4gICAgfSk7XG4gIH1cblxuICBwbGF5U2Z4KGtleTogU2Z4S2V5LCByYXRlID0gMS4wKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLnVubG9ja2VkKSByZXR1cm47XG4gICAgdGhpcy5hdWRpby5wbGF5U2Z4KGtleSwge1xuICAgICAgcmF0ZSxcbiAgICAgIGppdHRlcjoga2V5ID09PSAnY2Fubm9uJyB8fCBrZXkgPT09ICdoaXQnID8gMC4xIDogMC4wNCxcbiAgICAgIG1pbkdhcE1zOiBrZXkgPT09ICdoaXQnIHx8IGtleSA9PT0gJ2Nhbm5vbicgPyA4NSA6IDQwLFxuICAgIH0pO1xuICB9XG5cbiAgYXBwbHlTZXR0aW5ncyhzZXR0aW5nczogR2FtZVNldHRpbmdzKTogdm9pZCB7XG4gICAgdGhpcy5hdWRpby5zZXRCZ21Wb2x1bWUoc2V0dGluZ3MubXVzaWNWb2x1bWUpO1xuICAgIHRoaXMuYXVkaW8uc2V0U2Z4Vm9sdW1lKHNldHRpbmdzLnNmeFZvbHVtZSk7XG4gICAgdGhpcy5hdWRpby5zZXRNdXRlZChzZXR0aW5ncy5tdXRlZCk7XG4gIH1cblxuICB0b2dnbGVNdXRlKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLmF1ZGlvLnRvZ2dsZU11dGUoKTtcbiAgfVxuXG4gIGlzTXV0ZWQoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMuYXVkaW8uaXNNdXRlZCgpO1xuICB9XG5cbiAgZGlzcG9zZSgpOiB2b2lkIHtcbiAgICB0aGlzLmF1ZGlvLmRpc3Bvc2UoKTtcbiAgfVxufVxuIiwgImltcG9ydCB7IEJVSUxESU5HUywgR1JJRF9TSVpFLCBUSUxFX1NJWkUsIFVOSVRTIH0gZnJvbSAnLi4vZGF0YS9jYXRhbG9nJztcbmltcG9ydCB0eXBlIHsgR2FtZUJhY2tlbmQgfSBmcm9tICcuLi9hcGkvR2FtZUJhY2tlbmQnO1xuaW1wb3J0IHR5cGUgeyBTb3VuZEVuZ2luZSB9IGZyb20gJy4uL2F1ZGlvL1NvdW5kRW5naW5lJztcbmltcG9ydCB0eXBlIHsgQmF0dGxlUmVzdWx0U3VtbWFyeSwgUGxhY2VkQnVpbGRpbmcsIFBsYXllckFjY291bnQsIFVuaXRUeXBlSWQgfSBmcm9tICcuLi90eXBlcyc7XG5pbXBvcnQgdHlwZSB7IEFjdGl2ZVNvbGRpZXJWaXN1YWwsIENpdHlTY2VuZSB9IGZyb20gJy4uL3dvcmxkL0NpdHlTY2VuZSc7XG5cbmV4cG9ydCBjb25zdCBCQVRUTEVfRFVSQVRJT05fU0VDID0gOTA7IC8vID49IDYwIHNlY29uZHMgYXMgcmVxdWlyZWRcblxuaW50ZXJmYWNlIEJhdHRsZVNvbGRpZXIge1xuICBpZDogc3RyaW5nO1xuICB1bml0VHlwZTogVW5pdFR5cGVJZDtcbiAgeDogbnVtYmVyO1xuICB6OiBudW1iZXI7XG4gIGhwOiBudW1iZXI7XG4gIG1heEhwOiBudW1iZXI7XG4gIGRwczogbnVtYmVyO1xuICBzcGVlZDogbnVtYmVyO1xuICByYW5nZTogbnVtYmVyO1xuICBwcmVmZXJzRGVmZW5zZTogYm9vbGVhbjtcbiAgYXR0YWNrQ29vbGRvd246IG51bWJlcjtcbiAgdmlzdWFsOiBBY3RpdmVTb2xkaWVyVmlzdWFsO1xufVxuXG5pbnRlcmZhY2UgVG93ZXJTdGF0ZSB7XG4gIHVpZDogc3RyaW5nO1xuICB4OiBudW1iZXI7XG4gIHo6IG51bWJlcjtcbiAgcmFuZ2U6IG51bWJlcjtcbiAgZHBzOiBudW1iZXI7XG4gIGNvb2xkb3duOiBudW1iZXI7XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgQmF0dGxlU25hcHNob3Qge1xuICBhY3RpdmU6IGJvb2xlYW47XG4gIGRlZmVuZGVySWQ6IHN0cmluZztcbiAgZGVmZW5kZXJOYW1lOiBzdHJpbmc7XG4gIGF0dGFja2VyTmFtZTogc3RyaW5nO1xuICB0aW1lUmVtYWluaW5nU2VjOiBudW1iZXI7XG4gIGVsYXBzZWRTZWM6IG51bWJlcjtcbiAgZGVzdHJ1Y3Rpb25QZXJjZW50OiBudW1iZXI7XG4gIGNpdHlIYWxsRGVzdHJveWVkOiBib29sZWFuO1xuICBzZWxlY3RlZFVuaXQ6IFVuaXRUeXBlSWQ7XG4gIHNvbGRpZXJzOiBBcnJheTx7IHg6IG51bWJlcjsgejogbnVtYmVyOyB1bml0VHlwZTogVW5pdFR5cGVJZCB9Pjtcbn1cblxuZXhwb3J0IGNsYXNzIEJhdHRsZVN5c3RlbSB7XG4gIHByaXZhdGUgYWN0aXZlID0gZmFsc2U7XG4gIHByaXZhdGUgZGVmZW5kZXJDaXR5OiBQbGF5ZXJBY2NvdW50IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgYmF0dGxlQnVpbGRpbmdzOiBQbGFjZWRCdWlsZGluZ1tdID0gW107XG4gIHByaXZhdGUgc29sZGllcnM6IEJhdHRsZVNvbGRpZXJbXSA9IFtdO1xuICBwcml2YXRlIHRvd2VyczogVG93ZXJTdGF0ZVtdID0gW107XG4gIHByaXZhdGUgdGltZVJlbWFpbmluZyA9IEJBVFRMRV9EVVJBVElPTl9TRUM7XG4gIHByaXZhdGUgZWxhcHNlZCA9IDA7XG4gIHByaXZhdGUgc2VsZWN0ZWRVbml0OiBVbml0VHlwZUlkID0gJ2luZmFudHJ5JztcbiAgcHJpdmF0ZSB0b3RhbFRhcmdldGFibGVDb3VudCA9IDE7XG4gIHByaXZhdGUgZGVzdHJveWVkQ291bnQgPSAwO1xuICBwcml2YXRlIGNpdHlIYWxsRGVzdHJveWVkID0gZmFsc2U7XG4gIHByaXZhdGUgcmVzb2x2aW5nID0gZmFsc2U7XG5cbiAgcHVibGljIG9uQmF0dGxlRW5kOiAoKHJlc3VsdDogQmF0dGxlUmVzdWx0U3VtbWFyeSkgPT4gdm9pZCkgfCBudWxsID0gbnVsbDtcbiAgcHVibGljIG9uSHVkVXBkYXRlOiAoKHNuYXA6IEJhdHRsZVNuYXBzaG90KSA9PiB2b2lkKSB8IG51bGwgPSBudWxsO1xuXG4gIGNvbnN0cnVjdG9yKFxuICAgIHByaXZhdGUgYmFja2VuZDogR2FtZUJhY2tlbmQsXG4gICAgcHJpdmF0ZSBzY2VuZTogQ2l0eVNjZW5lLFxuICAgIHByaXZhdGUgc291bmQ6IFNvdW5kRW5naW5lXG4gICkge31cblxuICBpc0FjdGl2ZSgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy5hY3RpdmU7XG4gIH1cblxuICBnZXRTZWxlY3RlZFVuaXQoKTogVW5pdFR5cGVJZCB7XG4gICAgcmV0dXJuIHRoaXMuc2VsZWN0ZWRVbml0O1xuICB9XG5cbiAgc2V0U2VsZWN0ZWRVbml0KHU6IFVuaXRUeXBlSWQpOiB2b2lkIHtcbiAgICB0aGlzLnNlbGVjdGVkVW5pdCA9IHU7XG4gICAgdGhpcy5lbWl0SHVkKCk7XG4gIH1cblxuICBnZXRBY3RpdmVTb2xkaWVyc1Zpc3VhbHMoKTogQWN0aXZlU29sZGllclZpc3VhbFtdIHtcbiAgICByZXR1cm4gdGhpcy5zb2xkaWVycy5tYXAoKHMpID0+IHMudmlzdWFsKTtcbiAgfVxuXG4gIGdldEJhdHRsZUJ1aWxkaW5ncygpOiBQbGFjZWRCdWlsZGluZ1tdIHtcbiAgICByZXR1cm4gdGhpcy5iYXR0bGVCdWlsZGluZ3M7XG4gIH1cblxuICBnZXRTbmFwc2hvdCgpOiBCYXR0bGVTbmFwc2hvdCB7XG4gICAgY29uc3QgYWNjID0gdGhpcy5iYWNrZW5kLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICByZXR1cm4ge1xuICAgICAgYWN0aXZlOiB0aGlzLmFjdGl2ZSxcbiAgICAgIGRlZmVuZGVySWQ6IHRoaXMuZGVmZW5kZXJDaXR5Py5wbGF5ZXJJZCA/PyAnJyxcbiAgICAgIGRlZmVuZGVyTmFtZTogdGhpcy5kZWZlbmRlckNpdHk/LnVzZXJuYW1lID8/ICcnLFxuICAgICAgYXR0YWNrZXJOYW1lOiBhY2MudXNlcm5hbWUsXG4gICAgICB0aW1lUmVtYWluaW5nU2VjOiBNYXRoLm1heCgwLCB0aGlzLnRpbWVSZW1haW5pbmcpLFxuICAgICAgZWxhcHNlZFNlYzogdGhpcy5lbGFwc2VkLFxuICAgICAgZGVzdHJ1Y3Rpb25QZXJjZW50OiBNYXRoLnJvdW5kKCh0aGlzLmRlc3Ryb3llZENvdW50IC8gTWF0aC5tYXgoMSwgdGhpcy50b3RhbFRhcmdldGFibGVDb3VudCkpICogMTAwKSxcbiAgICAgIGNpdHlIYWxsRGVzdHJveWVkOiB0aGlzLmNpdHlIYWxsRGVzdHJveWVkLFxuICAgICAgc2VsZWN0ZWRVbml0OiB0aGlzLnNlbGVjdGVkVW5pdCxcbiAgICAgIHNvbGRpZXJzOiB0aGlzLnNvbGRpZXJzLm1hcCgocykgPT4gKHsgeDogcy54LCB6OiBzLnosIHVuaXRUeXBlOiBzLnVuaXRUeXBlIH0pKSxcbiAgICB9O1xuICB9XG5cbiAgc3RhcnRCYXR0bGUoZGVmZW5kZXJTbmFwc2hvdDogUGxheWVyQWNjb3VudCk6IHZvaWQge1xuICAgIHRoaXMuYWN0aXZlID0gdHJ1ZTtcbiAgICB0aGlzLnJlc29sdmluZyA9IGZhbHNlO1xuICAgIHRoaXMuZGVmZW5kZXJDaXR5ID0gc3RydWN0dXJlZENsb25lKGRlZmVuZGVyU25hcHNob3QpO1xuICAgIHRoaXMuYmF0dGxlQnVpbGRpbmdzID0gdGhpcy5kZWZlbmRlckNpdHkuYnVpbGRpbmdzLm1hcCgoYikgPT4gKHsgLi4uYiwgaHA6IGIubWF4SHAsIGJ1aWxkQ29tcGxldGVBdDogMCB9KSk7XG4gICAgdGhpcy5zb2xkaWVycyA9IFtdO1xuICAgIHRoaXMudG93ZXJzID0gW107XG4gICAgdGhpcy50aW1lUmVtYWluaW5nID0gQkFUVExFX0RVUkFUSU9OX1NFQztcbiAgICB0aGlzLmVsYXBzZWQgPSAwO1xuICAgIHRoaXMuZGVzdHJveWVkQ291bnQgPSAwO1xuICAgIHRoaXMuY2l0eUhhbGxEZXN0cm95ZWQgPSBmYWxzZTtcblxuICAgIGNvbnN0IHRhcmdldGFibGVzID0gdGhpcy5iYXR0bGVCdWlsZGluZ3MuZmlsdGVyKChiKSA9PiBiLnR5cGUgIT09ICdyb2FkJyk7XG4gICAgdGhpcy50b3RhbFRhcmdldGFibGVDb3VudCA9IE1hdGgubWF4KDEsIHRhcmdldGFibGVzLmxlbmd0aCk7XG5cbiAgICBmb3IgKGNvbnN0IGIgb2YgdGhpcy5iYXR0bGVCdWlsZGluZ3MpIHtcbiAgICAgIGNvbnN0IGRlZiA9IEJVSUxESU5HU1tiLnR5cGVdO1xuICAgICAgaWYgKGIudHlwZSA9PT0gJ2RlZmVuc2VfdG93ZXInICYmIGRlZi5kZWZlbnNlUmFuZ2UgJiYgZGVmLmRlZmVuc2VEcHMpIHtcbiAgICAgICAgY29uc3QgcG9zID0gdGhpcy5zY2VuZS5ncmlkVG9Xb3JsZChiLmd4LCBiLmd6LCBkZWYuZm9vdHByaW50KTtcbiAgICAgICAgdGhpcy50b3dlcnMucHVzaCh7XG4gICAgICAgICAgdWlkOiBiLnVpZCxcbiAgICAgICAgICB4OiBwb3MueCxcbiAgICAgICAgICB6OiBwb3MueixcbiAgICAgICAgICByYW5nZTogZGVmLmRlZmVuc2VSYW5nZSxcbiAgICAgICAgICBkcHM6IGRlZi5kZWZlbnNlRHBzICogKDEgKyAoYi5sZXZlbCAtIDEpICogMC4yNSksXG4gICAgICAgICAgY29vbGRvd246IDAuNCxcbiAgICAgICAgfSk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgdGhpcy5zY2VuZS5jbGVhckFsbFNvbGRpZXJzKCk7XG4gICAgdGhpcy5zY2VuZS5zeW5jVW5sb2NrZWRab25lcyhbJ2NlbnRlcicsICdub3J0aCcsICdzb3V0aCcsICdlYXN0JywgJ3dlc3QnXSk7XG4gICAgdGhpcy5zY2VuZS5zeW5jQnVpbGRpbmdzKHRoaXMuYmF0dGxlQnVpbGRpbmdzLCBudWxsKTtcbiAgICB0aGlzLnNjZW5lLnNldEJhdHRsZURlcGxveVJpbmdWaXNpYmxlKHRydWUpO1xuICAgIHRoaXMuc291bmQucGxheUJnbSgnYmF0dGxlJyk7XG4gICAgdGhpcy5lbWl0SHVkKCk7XG4gIH1cblxuICBhc3luYyBkZXBsb3lVbml0QXQod3g6IG51bWJlciwgd3o6IG51bWJlciwgdW5pdE92ZXJyaWRlPzogVW5pdFR5cGVJZCk6IFByb21pc2U8Ym9vbGVhbj4ge1xuICAgIGlmICghdGhpcy5hY3RpdmUgfHwgdGhpcy5yZXNvbHZpbmcpIHJldHVybiBmYWxzZTtcbiAgICBjb25zdCB1VHlwZSA9IHVuaXRPdmVycmlkZSA/PyB0aGlzLnNlbGVjdGVkVW5pdDtcbiAgICBjb25zdCBjb25zdW1lZCA9IGF3YWl0IHRoaXMuYmFja2VuZC5jb25zdW1lRGVwbG95ZWRVbml0KHVUeXBlKTtcbiAgICBpZiAoIWNvbnN1bWVkKSByZXR1cm4gZmFsc2U7XG5cbiAgICAvLyBDbGFtcCBzcGF3biBvbnRvIHRoZSBvdXRlciBkZXBsb3ltZW50IHJpbmcgc28gdHJvb3BzIGFsd2F5cyBtYXJjaCBpbiBjbGVhbmx5XG4gICAgY29uc3QgaGFsZiA9IChHUklEX1NJWkUgKiBUSUxFX1NJWkUpICogMC41IC0gMS4xO1xuICAgIGxldCBzeCA9IE1hdGgubWF4KC1oYWxmLCBNYXRoLm1pbihoYWxmLCB3eCkpO1xuICAgIGxldCBzeiA9IE1hdGgubWF4KC1oYWxmLCBNYXRoLm1pbihoYWxmLCB3eikpO1xuICAgIGNvbnN0IGlubmVyID0gaGFsZiAtIDIuNjtcbiAgICBpZiAoTWF0aC5hYnMoc3gpIDwgaW5uZXIgJiYgTWF0aC5hYnMoc3opIDwgaW5uZXIpIHtcbiAgICAgIC8vIFNuYXAgdG8gbmVhcmVzdCBwZXJpbWV0ZXIgZWRnZVxuICAgICAgaWYgKE1hdGguYWJzKHN4KSA+IE1hdGguYWJzKHN6KSkgc3ggPSBNYXRoLnNpZ24oc3ggfHwgMSkgKiBoYWxmO1xuICAgICAgZWxzZSBzeiA9IE1hdGguc2lnbihzeiB8fCAxKSAqIGhhbGY7XG4gICAgfVxuXG4gICAgY29uc3QgZGVmID0gVU5JVFNbdVR5cGVdO1xuICAgIGNvbnN0IGlkID0gYHNfJHtEYXRlLm5vdygpfV8ke01hdGgucmFuZG9tKCkudG9TdHJpbmcoMzYpLnNsaWNlKDIsIDYpfWA7XG4gICAgY29uc3QgdmlzID0gdGhpcy5zY2VuZS5zcGF3blNvbGRpZXJWaXN1YWwoaWQsIHVUeXBlLCBzeCwgc3osIGRlZi5ocCk7XG4gICAgdGhpcy5zb2xkaWVycy5wdXNoKHtcbiAgICAgIGlkLFxuICAgICAgdW5pdFR5cGU6IHVUeXBlLFxuICAgICAgeDogc3gsXG4gICAgICB6OiBzeixcbiAgICAgIGhwOiBkZWYuaHAsXG4gICAgICBtYXhIcDogZGVmLmhwLFxuICAgICAgZHBzOiBkZWYuZHBzLFxuICAgICAgc3BlZWQ6IGRlZi5zcGVlZCxcbiAgICAgIHJhbmdlOiBkZWYucmFuZ2UsXG4gICAgICBwcmVmZXJzRGVmZW5zZTogQm9vbGVhbihkZWYucHJlZmVyc0RlZmVuc2UpLFxuICAgICAgYXR0YWNrQ29vbGRvd246IDAuMixcbiAgICAgIHZpc3VhbDogdmlzLFxuICAgIH0pO1xuICAgIHRoaXMuc2NlbmUuc3Bhd25CdXJzdChzeCwgMC41LCBzeiwgMHgzOGJkZjgsIDYpO1xuICAgIHRoaXMuc291bmQucGxheVNmeCgndHJhaW4nKTtcbiAgICB0aGlzLmVtaXRIdWQoKTtcbiAgICByZXR1cm4gdHJ1ZTtcbiAgfVxuXG4gIGFzeW5jIGRlcGxveVNxdWFkV2F2ZSgpOiBQcm9taXNlPG51bWJlcj4ge1xuICAgIGlmICghdGhpcy5hY3RpdmUpIHJldHVybiAwO1xuICAgIGNvbnN0IGFjYyA9IHRoaXMuYmFja2VuZC5nZXRBY3RpdmVBY2NvdW50KCk7XG4gICAgbGV0IGRlcGxveWVkID0gMDtcbiAgICBjb25zdCBoYWxmID0gKEdSSURfU0laRSAqIFRJTEVfU0laRSkgKiAwLjUgLSAxLjI7XG4gICAgY29uc3Qgb3JkZXI6IFVuaXRUeXBlSWRbXSA9IFsndGFuaycsICdpbmZhbnRyeScsICdkcm9uZSddO1xuICAgIGZvciAoY29uc3QgdSBvZiBvcmRlcikge1xuICAgICAgY29uc3QgYXZhaWwgPSBhY2MuYXJteVt1XSB8fCAwO1xuICAgICAgY29uc3QgdG9TZW5kID0gTWF0aC5taW4oYXZhaWwsIHUgPT09ICdpbmZhbnRyeScgPyAzIDogMik7XG4gICAgICBmb3IgKGxldCBpID0gMDsgaSA8IHRvU2VuZDsgaSsrKSB7XG4gICAgICAgIGNvbnN0IGFuZ2xlID0gKGRlcGxveWVkIC8gNykgKiBNYXRoLlBJICogMjtcbiAgICAgICAgY29uc3Qgc3ggPSBNYXRoLmNvcyhhbmdsZSkgKiBoYWxmO1xuICAgICAgICBjb25zdCBzeiA9IE1hdGguc2luKGFuZ2xlKSAqIGhhbGY7XG4gICAgICAgIGNvbnN0IG9rID0gYXdhaXQgdGhpcy5kZXBsb3lVbml0QXQoc3gsIHN6LCB1KTtcbiAgICAgICAgaWYgKG9rKSBkZXBsb3llZCsrO1xuICAgICAgfVxuICAgIH1cbiAgICByZXR1cm4gZGVwbG95ZWQ7XG4gIH1cblxuICB1cGRhdGUoZHQ6IG51bWJlcik6IHZvaWQge1xuICAgIGlmICghdGhpcy5hY3RpdmUgfHwgdGhpcy5yZXNvbHZpbmcpIHJldHVybjtcblxuICAgIHRoaXMuZWxhcHNlZCArPSBkdDtcbiAgICB0aGlzLnRpbWVSZW1haW5pbmcgPSBNYXRoLm1heCgwLCB0aGlzLnRpbWVSZW1haW5pbmcgLSBkdCk7XG5cbiAgICAvLyAxLiBVcGRhdGUgc29sZGllcnMgbW92ZW1lbnQgJiBhdHRhY2tzXG4gICAgZm9yIChjb25zdCBzIG9mIHRoaXMuc29sZGllcnMpIHtcbiAgICAgIGlmIChzLmhwIDw9IDApIGNvbnRpbnVlO1xuICAgICAgY29uc3QgdGFyZ2V0ID0gdGhpcy5waWNrVGFyZ2V0QnVpbGRpbmcocyk7XG4gICAgICBpZiAoIXRhcmdldCkgY29udGludWU7XG5cbiAgICAgIGNvbnN0IGRlZiA9IEJVSUxESU5HU1t0YXJnZXQudHlwZV07XG4gICAgICBjb25zdCB0UG9zID0gdGhpcy5zY2VuZS5ncmlkVG9Xb3JsZCh0YXJnZXQuZ3gsIHRhcmdldC5neiwgZGVmLmZvb3RwcmludCk7XG4gICAgICBjb25zdCBkeCA9IHRQb3MueCAtIHMueDtcbiAgICAgIGNvbnN0IGR6ID0gdFBvcy56IC0gcy56O1xuICAgICAgY29uc3QgZGlzdCA9IE1hdGguaHlwb3QoZHgsIGR6KTtcblxuICAgICAgLy8gRmFjZSB0YXJnZXRcbiAgICAgIHMudmlzdWFsLmdyb3VwLnJvdGF0aW9uLnkgPSBNYXRoLmF0YW4yKGR4LCBkeikgKyBNYXRoLlBJO1xuICAgICAgcy52aXN1YWwuYm9iUGhhc2UgKz0gZHQgKiAocy51bml0VHlwZSA9PT0gJ2Ryb25lJyA/IDYgOiA5KTtcblxuICAgICAgaWYgKGRpc3QgPiBzLnJhbmdlKSB7XG4gICAgICAgIGNvbnN0IHN0ZXAgPSBNYXRoLm1pbihkaXN0IC0gcy5yYW5nZSAqIDAuODUsIHMuc3BlZWQgKiBkdCk7XG4gICAgICAgIHMueCArPSAoZHggLyBkaXN0KSAqIHN0ZXA7XG4gICAgICAgIHMueiArPSAoZHogLyBkaXN0KSAqIHN0ZXA7XG4gICAgICAgIGNvbnN0IGJhc2VZID0gcy51bml0VHlwZSA9PT0gJ2Ryb25lJyA/IDEuMzUgOiAwLjAyO1xuICAgICAgICBjb25zdCBib2IgPSBNYXRoLmFicyhNYXRoLnNpbihzLnZpc3VhbC5ib2JQaGFzZSkpICogKHMudW5pdFR5cGUgPT09ICd0YW5rJyA/IDAuMDMgOiAwLjEyKTtcbiAgICAgICAgcy52aXN1YWwuZ3JvdXAucG9zaXRpb24uc2V0KHMueCwgYmFzZVkgKyBib2IsIHMueik7XG4gICAgICAgIHMudmlzdWFsLnggPSBzLng7XG4gICAgICAgIHMudmlzdWFsLnogPSBzLno7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICAvLyBBdHRhY2sgdGFyZ2V0IGJ1aWxkaW5nXG4gICAgICAgIHMuYXR0YWNrQ29vbGRvd24gLT0gZHQ7XG4gICAgICAgIGlmIChzLmF0dGFja0Nvb2xkb3duIDw9IDApIHtcbiAgICAgICAgICBzLmF0dGFja0Nvb2xkb3duID0gcy51bml0VHlwZSA9PT0gJ3RhbmsnID8gMS4xNSA6IDAuNjU7XG4gICAgICAgICAgY29uc3QgZG1nID0gcy5kcHMgKiBzLmF0dGFja0Nvb2xkb3duO1xuICAgICAgICAgIHRhcmdldC5ocCA9IE1hdGgubWF4KDAsIHRhcmdldC5ocCAtIGRtZyk7XG4gICAgICAgICAgY29uc3QgY29sb3IgPSBzLnVuaXRUeXBlID09PSAnZHJvbmUnID8gMHgzOGJkZjggOiBzLnVuaXRUeXBlID09PSAndGFuaycgPyAweGY5NzMxNiA6IDB4ZmRlMDQ3O1xuICAgICAgICAgIHRoaXMuc2NlbmUuc3Bhd25Qcm9qZWN0aWxlKFxuICAgICAgICAgICAgcy54LFxuICAgICAgICAgICAgcy51bml0VHlwZSA9PT0gJ2Ryb25lJyA/IDEuNCA6IDAuNzUsXG4gICAgICAgICAgICBzLnosXG4gICAgICAgICAgICB0UG9zLngsXG4gICAgICAgICAgICAxLjEsXG4gICAgICAgICAgICB0UG9zLnosXG4gICAgICAgICAgICBjb2xvclxuICAgICAgICAgICk7XG4gICAgICAgICAgdGhpcy5zY2VuZS5zcGF3bkJ1cnN0KHRQb3MueCwgMS4wLCB0UG9zLnosIGNvbG9yLCA0KTtcbiAgICAgICAgICB0aGlzLnNvdW5kLnBsYXlTZngocy51bml0VHlwZSA9PT0gJ3RhbmsnID8gJ2Nhbm5vbicgOiAnaGl0Jyk7XG5cbiAgICAgICAgICBpZiAodGFyZ2V0LmhwIDw9IDApIHtcbiAgICAgICAgICAgIHRoaXMuaGFuZGxlQnVpbGRpbmdEZXN0cm95ZWQodGFyZ2V0LCB0UG9zLngsIHRQb3Mueik7XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9XG4gICAgICBzLnZpc3VhbC5ocCA9IHMuaHA7XG4gICAgfVxuXG4gICAgLy8gMi4gVXBkYXRlIGVuZW15IERlZmVuc2UgVG93ZXJzIGZpcmluZyBhdCBuZWFyZXN0IHNvbGRpZXJzXG4gICAgZm9yIChjb25zdCB0dyBvZiB0aGlzLnRvd2Vycykge1xuICAgICAgY29uc3QgYiA9IHRoaXMuYmF0dGxlQnVpbGRpbmdzLmZpbmQoKHgpID0+IHgudWlkID09PSB0dy51aWQpO1xuICAgICAgaWYgKCFiIHx8IGIuaHAgPD0gMCkgY29udGludWU7XG5cbiAgICAgIGxldCBuZWFyZXN0OiBCYXR0bGVTb2xkaWVyIHwgbnVsbCA9IG51bGw7XG4gICAgICBsZXQgYmVzdERpc3QgPSB0dy5yYW5nZTtcbiAgICAgIGZvciAoY29uc3QgcyBvZiB0aGlzLnNvbGRpZXJzKSB7XG4gICAgICAgIGlmIChzLmhwIDw9IDApIGNvbnRpbnVlO1xuICAgICAgICBjb25zdCBkID0gTWF0aC5oeXBvdChzLnggLSB0dy54LCBzLnogLSB0dy56KTtcbiAgICAgICAgaWYgKGQgPCBiZXN0RGlzdCkge1xuICAgICAgICAgIGJlc3REaXN0ID0gZDtcbiAgICAgICAgICBuZWFyZXN0ID0gcztcbiAgICAgICAgfVxuICAgICAgfVxuXG4gICAgICBpZiAobmVhcmVzdCkge1xuICAgICAgICB0aGlzLnNjZW5lLnJvdGF0ZVRvd2VyVG93YXJkKHR3LnVpZCwgbmVhcmVzdC54LCBuZWFyZXN0LnopO1xuICAgICAgICB0dy5jb29sZG93biAtPSBkdDtcbiAgICAgICAgaWYgKHR3LmNvb2xkb3duIDw9IDApIHtcbiAgICAgICAgICB0dy5jb29sZG93biA9IDAuODU7XG4gICAgICAgICAgbmVhcmVzdC5ocCA9IE1hdGgubWF4KDAsIG5lYXJlc3QuaHAgLSB0dy5kcHMgKiAwLjg1KTtcbiAgICAgICAgICBuZWFyZXN0LnZpc3VhbC5ocCA9IG5lYXJlc3QuaHA7XG4gICAgICAgICAgdGhpcy5zY2VuZS5zcGF3blByb2plY3RpbGUodHcueCwgMS43LCB0dy56LCBuZWFyZXN0LngsIDAuNywgbmVhcmVzdC56LCAweGVmNDQ0NCk7XG4gICAgICAgICAgdGhpcy5zb3VuZC5wbGF5U2Z4KCdjYW5ub24nLCAxLjE4KTtcbiAgICAgICAgICBpZiAobmVhcmVzdC5ocCA8PSAwKSB7XG4gICAgICAgICAgICB0aGlzLnNjZW5lLnNwYXduQnVyc3QobmVhcmVzdC54LCAwLjUsIG5lYXJlc3QueiwgMHhlZjQ0NDQsIDEwKTtcbiAgICAgICAgICAgIHRoaXMuc2NlbmUucmVtb3ZlU29sZGllclZpc3VhbChuZWFyZXN0LnZpc3VhbCk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gUmVtb3ZlIGRlYWQgc29sZGllcnMgZnJvbSBsaXN0XG4gICAgdGhpcy5zb2xkaWVycyA9IHRoaXMuc29sZGllcnMuZmlsdGVyKChzKSA9PiBzLmhwID4gMCk7XG5cbiAgICAvLyBTeW5jIGRlc3Ryb3llZCBidWlsZGluZyBzY2FsZXNcbiAgICB0aGlzLnNjZW5lLnN5bmNCdWlsZGluZ3ModGhpcy5iYXR0bGVCdWlsZGluZ3MsIG51bGwpO1xuICAgIHRoaXMuZW1pdEh1ZCgpO1xuXG4gICAgLy8gRW5kIGNvbmRpdGlvbnM6XG4gICAgLy8gMS4gUHJpbWFyeSBvYmplY3RpdmUgKENpdHkgSGFsbCkgZGVzdHJveWVkLCBPUlxuICAgIC8vIDIuIEJhdHRsZSB0aW1lciBleHBpcmVzICgwOjAwKVxuICAgIGlmICh0aGlzLmNpdHlIYWxsRGVzdHJveWVkIHx8IHRoaXMudGltZVJlbWFpbmluZyA8PSAwKSB7XG4gICAgICB2b2lkIHRoaXMuZmluaXNoQmF0dGxlKCk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBwaWNrVGFyZ2V0QnVpbGRpbmcoczogQmF0dGxlU29sZGllcik6IFBsYWNlZEJ1aWxkaW5nIHwgbnVsbCB7XG4gICAgY29uc3QgYWxpdmUgPSB0aGlzLmJhdHRsZUJ1aWxkaW5ncy5maWx0ZXIoKGIpID0+IGIudHlwZSAhPT0gJ3JvYWQnICYmIGIuaHAgPiAwKTtcbiAgICBpZiAoYWxpdmUubGVuZ3RoID09PSAwKSByZXR1cm4gbnVsbDtcblxuICAgIGxldCBwb29sID0gYWxpdmU7XG4gICAgaWYgKHMucHJlZmVyc0RlZmVuc2UpIHtcbiAgICAgIGNvbnN0IGRlZnMgPSBhbGl2ZS5maWx0ZXIoKGIpID0+IGIudHlwZSA9PT0gJ2RlZmVuc2VfdG93ZXInKTtcbiAgICAgIGlmIChkZWZzLmxlbmd0aCA+IDApIHBvb2wgPSBkZWZzO1xuICAgIH1cblxuICAgIGxldCBiZXN0OiBQbGFjZWRCdWlsZGluZyB8IG51bGwgPSBudWxsO1xuICAgIGxldCBiZXN0RGlzdCA9IEluZmluaXR5O1xuICAgIGZvciAoY29uc3QgYiBvZiBwb29sKSB7XG4gICAgICBjb25zdCBwb3MgPSB0aGlzLnNjZW5lLmdyaWRUb1dvcmxkKGIuZ3gsIGIuZ3osIEJVSUxESU5HU1tiLnR5cGVdLmZvb3RwcmludCk7XG4gICAgICBjb25zdCBkID0gTWF0aC5oeXBvdChwb3MueCAtIHMueCwgcG9zLnogLSBzLnopO1xuICAgICAgaWYgKGQgPCBiZXN0RGlzdCkge1xuICAgICAgICBiZXN0RGlzdCA9IGQ7XG4gICAgICAgIGJlc3QgPSBiO1xuICAgICAgfVxuICAgIH1cbiAgICByZXR1cm4gYmVzdDtcbiAgfVxuXG4gIHByaXZhdGUgaGFuZGxlQnVpbGRpbmdEZXN0cm95ZWQoYjogUGxhY2VkQnVpbGRpbmcsIHd4OiBudW1iZXIsIHd6OiBudW1iZXIpOiB2b2lkIHtcbiAgICB0aGlzLmRlc3Ryb3llZENvdW50ICs9IDE7XG4gICAgdGhpcy5zY2VuZS5zcGF3bkJ1cnN0KHd4LCAxLjIsIHd6LCAweGY5NzMxNiwgMTgpO1xuICAgIHRoaXMuc291bmQucGxheVNmeCgnZXhwbG9kZScpO1xuICAgIGlmIChiLnR5cGUgPT09ICdjaXR5X2hhbGwnKSB7XG4gICAgICB0aGlzLmNpdHlIYWxsRGVzdHJveWVkID0gdHJ1ZTtcbiAgICB9XG4gIH1cblxuICBhc3luYyByZXRyZWF0KCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGlmICghdGhpcy5hY3RpdmUgfHwgdGhpcy5yZXNvbHZpbmcpIHJldHVybjtcbiAgICBhd2FpdCB0aGlzLmZpbmlzaEJhdHRsZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBhc3luYyBmaW5pc2hCYXR0bGUoKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgaWYgKHRoaXMucmVzb2x2aW5nIHx8ICF0aGlzLmRlZmVuZGVyQ2l0eSkgcmV0dXJuO1xuICAgIHRoaXMucmVzb2x2aW5nID0gdHJ1ZTtcbiAgICB0aGlzLmFjdGl2ZSA9IGZhbHNlO1xuICAgIHRoaXMuc2NlbmUuc2V0QmF0dGxlRGVwbG95UmluZ1Zpc2libGUoZmFsc2UpO1xuICAgIHRoaXMuc2NlbmUuY2xlYXJBbGxTb2xkaWVycygpO1xuICAgIHRoaXMuc29sZGllcnMgPSBbXTtcblxuICAgIGNvbnN0IHBjdCA9IE1hdGgucm91bmQoKHRoaXMuZGVzdHJveWVkQ291bnQgLyBNYXRoLm1heCgxLCB0aGlzLnRvdGFsVGFyZ2V0YWJsZUNvdW50KSkgKiAxMDApO1xuICAgIGNvbnN0IHJlc3VsdCA9IGF3YWl0IHRoaXMuYmFja2VuZC5yZXNvbHZlQmF0dGxlKHtcbiAgICAgIGRlZmVuZGVySWQ6IHRoaXMuZGVmZW5kZXJDaXR5LnBsYXllcklkLFxuICAgICAgZGVzdHJ1Y3Rpb25QZXJjZW50OiBwY3QsXG4gICAgICBjaXR5SGFsbERlc3Ryb3llZDogdGhpcy5jaXR5SGFsbERlc3Ryb3llZCxcbiAgICAgIGR1cmF0aW9uRWxhcHNlZFNlYzogdGhpcy5lbGFwc2VkLFxuICAgIH0pO1xuXG4gICAgdGhpcy5zb3VuZC5wbGF5U2Z4KHJlc3VsdC52aWN0b3J5ID8gJ3ZpY3RvcnknIDogJ2RlZmVhdCcpO1xuICAgIHRoaXMuc291bmQucGxheUJnbSgnY2l0eScpO1xuICAgIHRoaXMub25CYXR0bGVFbmQ/LihyZXN1bHQpO1xuICB9XG5cbiAgcHJpdmF0ZSBlbWl0SHVkKCk6IHZvaWQge1xuICAgIHRoaXMub25IdWRVcGRhdGU/Lih0aGlzLmdldFNuYXBzaG90KCkpO1xuICB9XG59XG4iLCAiaW1wb3J0IHtcbiAgQlVJTERJTkdTLFxuICBMQU5EX1pPTkVTLFxuICBTSE9QX0lURU1TLFxuICBVTklUUyxcbiAgZ2V0VXBncmFkZUNvc3QsXG4gIGdldFhwRm9yTmV4dExldmVsLFxufSBmcm9tICcuLi9kYXRhL2NhdGFsb2cnO1xuaW1wb3J0IHR5cGUgeyBHYW1lQmFja2VuZCB9IGZyb20gJy4uL2FwaS9HYW1lQmFja2VuZCc7XG5pbXBvcnQgdHlwZSB7IFNvdW5kRW5naW5lIH0gZnJvbSAnLi4vYXVkaW8vU291bmRFbmdpbmUnO1xuaW1wb3J0IHR5cGUgeyBCYXR0bGVTbmFwc2hvdCB9IGZyb20gJy4uL2JhdHRsZS9CYXR0bGVTeXN0ZW0nO1xuaW1wb3J0IHR5cGUge1xuICBCYXR0bGVSZXN1bHRTdW1tYXJ5LFxuICBCdWlsZGluZ0NhdGVnb3J5LFxuICBCdWlsZGluZ1R5cGVJZCxcbiAgUGxhY2VkQnVpbGRpbmcsXG4gIFBsYXllckFjY291bnQsXG4gIFJpdmFsQ2l0eVN1bW1hcnksXG4gIFVuaXRUeXBlSWQsXG59IGZyb20gJy4uL3R5cGVzJztcblxuZXhwb3J0IGludGVyZmFjZSBHYW1lVUlDYWxsYmFja3Mge1xuICBvblN0YXJ0R2FtZTogKCkgPT4gdm9pZDtcbiAgb25CZWdpblBsYWNlbWVudDogKHR5cGU6IEJ1aWxkaW5nVHlwZUlkKSA9PiB2b2lkO1xuICBvbkNhbmNlbFBsYWNlbWVudDogKCkgPT4gdm9pZDtcbiAgb25Sb3RhdGVQbGFjZW1lbnQ6ICgpID0+IHZvaWQ7XG4gIG9uVmlzaXRDaXR5OiAocGxheWVySWQ6IHN0cmluZykgPT4gdm9pZDtcbiAgb25SZXR1cm5Ib21lOiAoKSA9PiB2b2lkO1xuICBvblN0YXJ0QmF0dGxlOiAocGxheWVySWQ6IHN0cmluZykgPT4gdm9pZDtcbiAgb25TZWxlY3RCYXR0bGVVbml0OiAodW5pdDogVW5pdFR5cGVJZCkgPT4gdm9pZDtcbiAgb25EZXBsb3lXYXZlOiAoKSA9PiB2b2lkO1xuICBvblJldHJlYXRCYXR0bGU6ICgpID0+IHZvaWQ7XG4gIG9uU2VsZWN0QnVpbGRpbmc6ICh1aWQ6IHN0cmluZyB8IG51bGwpID0+IHZvaWQ7XG4gIG9uU2V0dGluZ3NDaGFuZ2VkOiAoKSA9PiB2b2lkO1xufVxuXG5leHBvcnQgY2xhc3MgR2FtZVVJIHtcbiAgcHJpdmF0ZSBhY3RpdmVNb2RhbDogc3RyaW5nIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgYnVpbGRDYXRlZ29yeTogQnVpbGRpbmdDYXRlZ29yeSB8ICdhbGwnIHwgJ2xhbmQnID0gJ2FsbCc7XG4gIHByaXZhdGUgcGxheWVyc1RhYjogJ2RpcmVjdG9yeScgfCAndHJhbnNmZXInIHwgJ2hpc3RvcnknID0gJ2RpcmVjdG9yeSc7XG4gIHByaXZhdGUgdHJhbnNmZXJUYXJnZXQ6IFJpdmFsQ2l0eVN1bW1hcnkgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBzZWFyY2hSZXN1bHQ6IFJpdmFsQ2l0eVN1bW1hcnkgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBzZWFyY2hFcnJvciA9ICcnO1xuXG4gIC8vIENhY2hlZCBET00gcmVmc1xuICBwcml2YXRlIHRpdGxlU2NyZWVuID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3RpdGxlLXNjcmVlbicpITtcbiAgcHJpdmF0ZSBidG5TdGFydCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tc3RhcnQnKSBhcyBIVE1MQnV0dG9uRWxlbWVudDtcbiAgcHJpdmF0ZSB0aXRsZUFjY0NoaXAgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgndGl0bGUtYWNjb3VudC1jaGlwJykhO1xuICBwcml2YXRlIGh1ZFJvb3QgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHVkLXJvb3QnKSE7XG4gIHByaXZhdGUgaHVkTGV2ZWwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHVkLWxldmVsJykhO1xuICBwcml2YXRlIGh1ZFVzZXJuYW1lID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2h1ZC11c2VybmFtZScpITtcbiAgcHJpdmF0ZSBodWRQbGF5ZXJJZCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdodWQtcGxheWVyLWlkJykhO1xuICBwcml2YXRlIHJlc0NvaW5zID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Jlcy1jb2lucycpITtcbiAgcHJpdmF0ZSByZXNNYXRlcmlhbHMgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmVzLW1hdGVyaWFscycpITtcbiAgcHJpdmF0ZSByZXNGb29kID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Jlcy1mb29kJykhO1xuICBwcml2YXRlIHJlc0VuZXJneSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdyZXMtZW5lcmd5JykhO1xuICBwcml2YXRlIHJlc1BvcHVsYXRpb24gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmVzLXBvcHVsYXRpb24nKSE7XG4gIHByaXZhdGUgbm90aWZEb3QgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbm90aWYtZG90JykhO1xuICBwcml2YXRlIGJ0bk11dGUgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLW11dGUnKSE7XG4gIHByaXZhdGUgY29udGV4dEJhbm5lciA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdjb250ZXh0LWJhbm5lcicpITtcbiAgcHJpdmF0ZSBpbnNwZWN0b3JFbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidWlsZGluZy1pbnNwZWN0b3InKSE7XG4gIHByaXZhdGUgdG9hc3RTdGFjayA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCd0b2FzdC1zdGFjaycpITtcbiAgcHJpdmF0ZSBodWROYXYgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHVkLW5hdicpITtcbiAgcHJpdmF0ZSBtb2RhbEJhY2tkcm9wID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21vZGFsLWJhY2tkcm9wJykhO1xuICBwcml2YXRlIG1vZGFsVGl0bGUgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbW9kYWwtdGl0bGUnKSE7XG4gIHByaXZhdGUgbW9kYWxCb2R5ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21vZGFsLWJvZHknKSE7XG4gIHByaXZhdGUgYmF0dGxlSHVkID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2JhdHRsZS1odWQnKSE7XG4gIHByaXZhdGUgbWluaW1hcFBhbmVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21pbmltYXAtcGFuZWwnKSE7XG4gIHByaXZhdGUgbWluaW1hcFRpdGxlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21pbmltYXAtdGl0bGUnKSE7XG5cbiAgY29uc3RydWN0b3IoXG4gICAgcHJpdmF0ZSBiYWNrZW5kOiBHYW1lQmFja2VuZCxcbiAgICBwcml2YXRlIHNvdW5kOiBTb3VuZEVuZ2luZSxcbiAgICBwcml2YXRlIGNiOiBHYW1lVUlDYWxsYmFja3NcbiAgKSB7XG4gICAgdGhpcy5iaW5kU3RhdGljRXZlbnRzKCk7XG4gICAgdGhpcy51cGRhdGVEZXZpY2VDb250cm9sQ29weSgpO1xuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVEZXZpY2VDb250cm9sQ29weSgpOiB2b2lkIHtcbiAgICBjb25zdCBoaW50ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3RpdGxlLWNvbnRyb2xzLWhpbnQnKTtcbiAgICBpZiAoIWhpbnQpIHJldHVybjtcbiAgICBjb25zdCBpc1RvdWNoID0gd2luZG93Lm1hdGNoTWVkaWE/LignKHBvaW50ZXI6IGNvYXJzZSknKS5tYXRjaGVzO1xuICAgIGhpbnQudGV4dENvbnRlbnQgPSBpc1RvdWNoXG4gICAgICA/ICdEcmFnIHRvIHJvdGF0ZSBcdTIwMjIgUGluY2ggdG8gem9vbSBcdTIwMjIgVHdvLWZpbmdlciBkcmFnIHRvIHBhbiBcdTIwMjIgVGFwIGJ1aWxkaW5ncyB0byBtYW5hZ2UnXG4gICAgICA6ICdEcmFnIHRvIHJvdGF0ZSBcdTIwMjIgUmlnaHQtZHJhZyB0byBwYW4gXHUyMDIyIFNjcm9sbCB0byB6b29tIFx1MjAyMiBDbGljayBidWlsZGluZ3MgdG8gbWFuYWdlJztcbiAgfVxuXG4gIHByaXZhdGUgYmluZFN0YXRpY0V2ZW50cygpOiB2b2lkIHtcbiAgICB0aGlzLmJ0blN0YXJ0LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgaWYgKHRoaXMuYnRuU3RhcnQuZGlzYWJsZWQpIHJldHVybjtcbiAgICAgIHRoaXMuY2Iub25TdGFydEdhbWUoKTtcbiAgICB9KTtcblxuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcHJvZmlsZS1waWxsJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5zb3VuZC5wbGF5U2Z4KCdjbGljaycpO1xuICAgICAgdGhpcy5vcGVuTW9kYWwoJ3Byb2ZpbGUnKTtcbiAgICB9KTtcblxuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tY29sbGVjdC1hbGwnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBhc3luYyAoKSA9PiB7XG4gICAgICBjb25zdCByZXMgPSBhd2FpdCB0aGlzLmJhY2tlbmQuY29sbGVjdEFsbCgpO1xuICAgICAgaWYgKHJlcy5vayAmJiByZXMuZGF0YSkge1xuICAgICAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ2NvbGxlY3QnKTtcbiAgICAgICAgdGhpcy50b2FzdChgQ29sbGVjdGVkICR7cmVzLmRhdGEudG90YWxDb2xsZWN0ZWR9IHRvdGFsIHJlc291cmNlcyFgLCAnc3VjY2VzcycpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy50b2FzdChyZXMuZXJyb3IgPz8gJ05vdGhpbmcgcmVhZHkgeWV0LicsICd3YXJuJyk7XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLW5vdGlmaWNhdGlvbnMnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ2NsaWNrJyk7XG4gICAgICB0aGlzLmJhY2tlbmQubWFya05vdGlmaWNhdGlvbnNSZWFkKCk7XG4gICAgICB0aGlzLm9wZW5Nb2RhbCgnbm90aWZpY2F0aW9ucycpO1xuICAgIH0pO1xuXG4gICAgdGhpcy5idG5NdXRlLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgYXN5bmMgKCkgPT4ge1xuICAgICAgY29uc3QgbXV0ZWQgPSB0aGlzLnNvdW5kLnRvZ2dsZU11dGUoKTtcbiAgICAgIHRoaXMuYnRuTXV0ZS50ZXh0Q29udGVudCA9IG11dGVkID8gJ1x1RDgzRFx1REQwNycgOiAnXHVEODNEXHVERDBBJztcbiAgICAgIGF3YWl0IHRoaXMuYmFja2VuZC51cGRhdGVTZXR0aW5ncyh7IG11dGVkIH0pO1xuICAgIH0pO1xuXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1zZXR0aW5ncy10b3AnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ2NsaWNrJyk7XG4gICAgICB0aGlzLm9wZW5Nb2RhbCgnc2V0dGluZ3MnKTtcbiAgICB9KTtcblxuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tbWluaW1hcC10b2dnbGUnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoZSkgPT4ge1xuICAgICAgY29uc3QgY29sbGFwc2VkID0gdGhpcy5taW5pbWFwUGFuZWwuY2xhc3NMaXN0LnRvZ2dsZSgnY29sbGFwc2VkJyk7XG4gICAgICAoZS5jdXJyZW50VGFyZ2V0IGFzIEhUTUxCdXR0b25FbGVtZW50KS50ZXh0Q29udGVudCA9IGNvbGxhcHNlZCA/ICcrJyA6ICdcdTIyMTInO1xuICAgIH0pO1xuXG4gICAgdGhpcy5odWROYXYucXVlcnlTZWxlY3RvckFsbDxIVE1MQnV0dG9uRWxlbWVudD4oJy5uYXYtYnRuJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuc291bmQucGxheVNmeCgnY2xpY2snKTtcbiAgICAgICAgY29uc3QgbmF2ID0gYnRuLmRhdGFzZXQubmF2ID8/ICdjaXR5JztcbiAgICAgICAgaWYgKG5hdiA9PT0gJ2NpdHknKSB7XG4gICAgICAgICAgdGhpcy5jbG9zZU1vZGFsKCk7XG4gICAgICAgICAgdGhpcy5jYi5vbkNhbmNlbFBsYWNlbWVudCgpO1xuICAgICAgICAgIHRoaXMuY2Iub25SZXR1cm5Ib21lKCk7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgdGhpcy5vcGVuTW9kYWwobmF2KTtcbiAgICAgICAgfVxuICAgICAgfSk7XG4gICAgfSk7XG5cbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbW9kYWwtY2xvc2UnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ2NsaWNrJyk7XG4gICAgICB0aGlzLmNsb3NlTW9kYWwoKTtcbiAgICB9KTtcblxuICAgIHRoaXMubW9kYWxCYWNrZHJvcC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIChlKSA9PiB7XG4gICAgICBpZiAoZS50YXJnZXQgPT09IHRoaXMubW9kYWxCYWNrZHJvcCkgdGhpcy5jbG9zZU1vZGFsKCk7XG4gICAgfSk7XG5cbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWRlcGxveS13YXZlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5jYi5vbkRlcGxveVdhdmUoKTtcbiAgICB9KTtcblxuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcmV0cmVhdCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuc291bmQucGxheVNmeCgnY2xpY2snKTtcbiAgICAgIHRoaXMuY2Iub25SZXRyZWF0QmF0dGxlKCk7XG4gICAgfSk7XG4gIH1cblxuICBzZXRSZWFkeVRvU3RhcnQoYWNjOiBQbGF5ZXJBY2NvdW50KTogdm9pZCB7XG4gICAgdGhpcy50aXRsZUFjY0NoaXAudGV4dENvbnRlbnQgPSBgTWF5b3IgJHthY2MudXNlcm5hbWV9IFx1MjAyMiAke2FjYy5wbGF5ZXJJZH0gXHUyMDIyIExWICR7YWNjLmxldmVsfWA7XG4gICAgdGhpcy5idG5TdGFydC5kaXNhYmxlZCA9IGZhbHNlO1xuICAgIHRoaXMuYnRuU3RhcnQuZGF0YXNldC5nYXRlID0gJ3JlYWR5JztcbiAgICB0aGlzLmJ0blN0YXJ0LnRleHRDb250ZW50ID0gJ0VOVEVSIE1ZIENJVFknO1xuICB9XG5cbiAgc2hvd0dhbWVwbGF5KCk6IHZvaWQge1xuICAgIHRoaXMudGl0bGVTY3JlZW4uY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgdGhpcy5odWRSb290LmNsYXNzTGlzdC5yZW1vdmUoJ2hpZGRlbicpO1xuICAgIHRoaXMucmVmcmVzaEh1ZCgpO1xuICB9XG5cbiAgc2hvd1RpdGxlKGFjYzogUGxheWVyQWNjb3VudCk6IHZvaWQge1xuICAgIHRoaXMuY2xvc2VNb2RhbCgpO1xuICAgIHRoaXMuaHVkUm9vdC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICB0aGlzLnRpdGxlU2NyZWVuLmNsYXNzTGlzdC5yZW1vdmUoJ2hpZGRlbicpO1xuICAgIHRoaXMuc2V0UmVhZHlUb1N0YXJ0KGFjYyk7XG4gIH1cblxuICB0b2FzdChtZXNzYWdlOiBzdHJpbmcsIGtpbmQ6ICdpbmZvJyB8ICdzdWNjZXNzJyB8ICdlcnJvcicgfCAnd2FybicgPSAnaW5mbycpOiB2b2lkIHtcbiAgICBjb25zdCBlbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xuICAgIGVsLmNsYXNzTmFtZSA9IGB0b2FzdCAke2tpbmR9YDtcbiAgICBlbC50ZXh0Q29udGVudCA9IG1lc3NhZ2U7XG4gICAgdGhpcy50b2FzdFN0YWNrLmFwcGVuZENoaWxkKGVsKTtcbiAgICBzZXRUaW1lb3V0KCgpID0+IHtcbiAgICAgIGVsLnJlbW92ZSgpO1xuICAgIH0sIDM0MDApO1xuICB9XG5cbiAgcmVmcmVzaEh1ZCgpOiB2b2lkIHtcbiAgICBjb25zdCBhY2MgPSB0aGlzLmJhY2tlbmQuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIHRoaXMuaHVkTGV2ZWwudGV4dENvbnRlbnQgPSBgTFYgJHthY2MubGV2ZWx9YDtcbiAgICB0aGlzLmh1ZFVzZXJuYW1lLnRleHRDb250ZW50ID0gYWNjLnVzZXJuYW1lO1xuICAgIHRoaXMuaHVkUGxheWVySWQudGV4dENvbnRlbnQgPSBhY2MucGxheWVySWQ7XG4gICAgdGhpcy5yZXNDb2lucy50ZXh0Q29udGVudCA9IE1hdGguZmxvb3IoYWNjLnJlc291cmNlcy5jb2lucykudG9Mb2NhbGVTdHJpbmcoKTtcbiAgICB0aGlzLnJlc01hdGVyaWFscy50ZXh0Q29udGVudCA9IE1hdGguZmxvb3IoYWNjLnJlc291cmNlcy5tYXRlcmlhbHMpLnRvTG9jYWxlU3RyaW5nKCk7XG4gICAgdGhpcy5yZXNGb29kLnRleHRDb250ZW50ID0gTWF0aC5mbG9vcihhY2MucmVzb3VyY2VzLmZvb2QpLnRvTG9jYWxlU3RyaW5nKCk7XG4gICAgdGhpcy5yZXNFbmVyZ3kudGV4dENvbnRlbnQgPSBNYXRoLmZsb29yKGFjYy5yZXNvdXJjZXMuZW5lcmd5KS50b0xvY2FsZVN0cmluZygpO1xuICAgIHRoaXMucmVzUG9wdWxhdGlvbi50ZXh0Q29udGVudCA9IGAke2FjYy5yZXNvdXJjZXMucG9wdWxhdGlvbn0vJHthY2MucmVzb3VyY2VzLnBvcHVsYXRpb25DYXB9YDtcbiAgICB0aGlzLmJ0bk11dGUudGV4dENvbnRlbnQgPSBhY2Muc2V0dGluZ3MubXV0ZWQgPyAnXHVEODNEXHVERDA3JyA6ICdcdUQ4M0RcdUREMEEnO1xuXG4gICAgY29uc3QgdW5yZWFkID0gYWNjLm5vdGlmaWNhdGlvbnMuZmlsdGVyKChuKSA9PiAhbi5yZWFkKS5sZW5ndGg7XG4gICAgaWYgKHVucmVhZCA+IDApIHtcbiAgICAgIHRoaXMubm90aWZEb3QudGV4dENvbnRlbnQgPSBTdHJpbmcodW5yZWFkKTtcbiAgICAgIHRoaXMubm90aWZEb3QuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMubm90aWZEb3QuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuYWN0aXZlTW9kYWwpIHtcbiAgICAgIHRoaXMucmVuZGVyTW9kYWxDb250ZW50KHRoaXMuYWN0aXZlTW9kYWwpO1xuICAgIH1cbiAgfVxuXG4gIHNldENvbnRleHRCYW5uZXIoaHRtbDogc3RyaW5nIHwgbnVsbCwgYmluZEZuPzogKGVsOiBIVE1MRWxlbWVudCkgPT4gdm9pZCk6IHZvaWQge1xuICAgIGlmICghaHRtbCkge1xuICAgICAgdGhpcy5jb250ZXh0QmFubmVyLmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgICAgdGhpcy5jb250ZXh0QmFubmVyLmlubmVySFRNTCA9ICcnO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICB0aGlzLmNvbnRleHRCYW5uZXIuaW5uZXJIVE1MID0gaHRtbDtcbiAgICB0aGlzLmNvbnRleHRCYW5uZXIuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgYmluZEZuPy4odGhpcy5jb250ZXh0QmFubmVyKTtcbiAgfVxuXG4gIHNob3dCdWlsZGluZ0luc3BlY3RvcihidWlsZGluZzogUGxhY2VkQnVpbGRpbmcgfCBudWxsLCBpc0hvbWVDaXR5OiBib29sZWFuKTogdm9pZCB7XG4gICAgaWYgKCFidWlsZGluZykge1xuICAgICAgdGhpcy5pbnNwZWN0b3JFbC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgIHRoaXMuaW5zcGVjdG9yRWwuaW5uZXJIVE1MID0gJyc7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIGNvbnN0IGRlZiA9IEJVSUxESU5HU1tidWlsZGluZy50eXBlXTtcbiAgICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xuICAgIGNvbnN0IHVuZGVyQ29uc3QgPSBidWlsZGluZy5idWlsZENvbXBsZXRlQXQgPiBub3c7XG4gICAgY29uc3QgcmVtU2VjID0gdW5kZXJDb25zdCA/IE1hdGguY2VpbCgoYnVpbGRpbmcuYnVpbGRDb21wbGV0ZUF0IC0gbm93KSAvIDEwMDApIDogMDtcbiAgICBjb25zdCB1cGdDb3N0ID0gZ2V0VXBncmFkZUNvc3QoYnVpbGRpbmcudHlwZSwgYnVpbGRpbmcubGV2ZWwpO1xuICAgIGNvbnN0IGNhblVwZ3JhZGUgPSBpc0hvbWVDaXR5ICYmICF1bmRlckNvbnN0ICYmIGJ1aWxkaW5nLmxldmVsIDwgZGVmLm1heExldmVsO1xuICAgIGNvbnN0IHJlYWR5QW10ID0gTWF0aC5mbG9vcihidWlsZGluZy5zdG9yZWRQcm9kdWN0aW9uKTtcblxuICAgIHRoaXMuaW5zcGVjdG9yRWwuaW5uZXJIVE1MID0gYFxuICAgICAgPGRpdiBjbGFzcz1cImluc3AtaGVhZFwiPlxuICAgICAgICA8ZGl2PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJpbnNwLXRpdGxlXCI+JHtkZWYubmFtZX08L2Rpdj5cbiAgICAgICAgICA8c3BhbiBjbGFzcz1cImluc3AtYmFkZ2VcIj5MZXZlbCAke2J1aWxkaW5nLmxldmVsfS8ke2RlZi5tYXhMZXZlbH08L3NwYW4+XG4gICAgICAgIDwvZGl2PlxuICAgICAgICA8YnV0dG9uIGNsYXNzPVwibW9kYWwtY2xvc2VcIiBpZD1cImluc3AtY2xvc2VcIiBzdHlsZT1cIndpZHRoOjMycHg7aGVpZ2h0OjMycHg7Zm9udC1zaXplOjE0cHhcIj5cdTI3MTU8L2J1dHRvbj5cbiAgICAgIDwvZGl2PlxuICAgICAgPGRpdiBjbGFzcz1cImluc3Atc3RhdHNcIj5cbiAgICAgICAgPGRpdj5cdTI3NjRcdUZFMEYgSFA6ICR7TWF0aC5yb3VuZChidWlsZGluZy5ocCl9LyR7YnVpbGRpbmcubWF4SHB9PC9kaXY+XG4gICAgICAgIDxkaXY+XHVEODNEXHVEQ0QwIFNpemU6ICR7ZGVmLmZvb3RwcmludH1cdTAwRDcke2RlZi5mb290cHJpbnR9PC9kaXY+XG4gICAgICAgICR7ZGVmLnByb2R1Y2VzID8gYDxkaXY+XHVEODNEXHVEQ0U2IFJlYWR5OiArJHtyZWFkeUFtdH0gJHtkZWYucHJvZHVjZXMucmVzb3VyY2V9PC9kaXY+YCA6ICc8ZGl2Plx1RDgzRFx1REVFMVx1RkUwRiBVdGlsaXR5IC8gRGVmZW5zZTwvZGl2Pid9XG4gICAgICAgIDxkaXY+JHt1bmRlckNvbnN0ID8gYFx1RDgzRFx1REQyOCBCdWlsZGluZyAoJHtyZW1TZWN9cylgIDogJ1x1MjcwNSBPcGVyYXRpb25hbCd9PC9kaXY+XG4gICAgICA8L2Rpdj5cbiAgICAgIDxkaXYgY2xhc3M9XCJpbnNwLWFjdGlvbnNcIj5cbiAgICAgICAgJHtpc0hvbWVDaXR5ICYmIGRlZi5wcm9kdWNlcyAmJiByZWFkeUFtdCA+PSAxID8gYDxidXR0b24gY2xhc3M9XCJidG4tc3VjY2Vzc1wiIGlkPVwiaW5zcC1jb2xsZWN0XCI+Q29sbGVjdCArJHtyZWFkeUFtdH08L2J1dHRvbj5gIDogJyd9XG4gICAgICAgICR7Y2FuVXBncmFkZSA/IGA8YnV0dG9uIGNsYXNzPVwiYnRuLXByaW1hcnlcIiBpZD1cImluc3AtdXBncmFkZVwiPlVwZ3JhZGUgKFx1RDgzRVx1REU5OSR7dXBnQ29zdC5jb2luc30gXHVEODNFXHVEREYxJHt1cGdDb3N0Lm1hdGVyaWFsc30pPC9idXR0b24+YCA6ICcnfVxuICAgICAgICAke2lzSG9tZUNpdHkgJiYgYnVpbGRpbmcuaHAgPCBidWlsZGluZy5tYXhIcCA/IGA8YnV0dG9uIGNsYXNzPVwiYnRuLXNlY29uZGFyeVwiIGlkPVwiaW5zcC1yZXBhaXJcIj5SZXBhaXIgKFx1RDgzRVx1REU5OTQwKTwvYnV0dG9uPmAgOiAnJ31cbiAgICAgICAgJHtpc0hvbWVDaXR5ID8gYDxidXR0b24gY2xhc3M9XCJidG4tc2Vjb25kYXJ5XCIgaWQ9XCJpbnNwLXJvdGF0ZVwiPlJvdGF0ZTwvYnV0dG9uPmAgOiAnJ31cbiAgICAgICAgJHtpc0hvbWVDaXR5ICYmIGJ1aWxkaW5nLnR5cGUgIT09ICdjaXR5X2hhbGwnID8gYDxidXR0b24gY2xhc3M9XCJidG4tZGFuZ2VyXCIgaWQ9XCJpbnNwLWRlbW9saXNoXCI+RGVtb2xpc2g8L2J1dHRvbj5gIDogJyd9XG4gICAgICA8L2Rpdj5cbiAgICBgO1xuICAgIHRoaXMuaW5zcGVjdG9yRWwuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG5cbiAgICB0aGlzLmluc3BlY3RvckVsLnF1ZXJ5U2VsZWN0b3IoJyNpbnNwLWNsb3NlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4gdGhpcy5jYi5vblNlbGVjdEJ1aWxkaW5nKG51bGwpKTtcbiAgICB0aGlzLmluc3BlY3RvckVsLnF1ZXJ5U2VsZWN0b3IoJyNpbnNwLWNvbGxlY3QnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBhc3luYyAoKSA9PiB7XG4gICAgICBjb25zdCByID0gYXdhaXQgdGhpcy5iYWNrZW5kLmNvbGxlY3RGcm9tQnVpbGRpbmcoYnVpbGRpbmcudWlkKTtcbiAgICAgIGlmIChyLm9rICYmIHIuZGF0YSkge1xuICAgICAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ2NvbGxlY3QnKTtcbiAgICAgICAgdGhpcy50b2FzdChgQ29sbGVjdGVkICske3IuZGF0YS5hbW91bnR9ICR7ci5kYXRhLnJlc291cmNlfSFgLCAnc3VjY2VzcycpO1xuICAgICAgfVxuICAgIH0pO1xuICAgIHRoaXMuaW5zcGVjdG9yRWwucXVlcnlTZWxlY3RvcignI2luc3AtdXBncmFkZScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIGFzeW5jICgpID0+IHtcbiAgICAgIGNvbnN0IHIgPSBhd2FpdCB0aGlzLmJhY2tlbmQudXBncmFkZUJ1aWxkaW5nKGJ1aWxkaW5nLnVpZCk7XG4gICAgICBpZiAoci5vaykge1xuICAgICAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ3VwZ3JhZGUnKTtcbiAgICAgICAgdGhpcy50b2FzdChgVXBncmFkaW5nICR7ZGVmLm5hbWV9IHRvIExldmVsICR7YnVpbGRpbmcubGV2ZWx9IWAsICdzdWNjZXNzJyk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLnRvYXN0KHIuZXJyb3IgPz8gJ1VwZ3JhZGUgZmFpbGVkLicsICdlcnJvcicpO1xuICAgICAgfVxuICAgIH0pO1xuICAgIHRoaXMuaW5zcGVjdG9yRWwucXVlcnlTZWxlY3RvcignI2luc3AtcmVwYWlyJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgYXN5bmMgKCkgPT4ge1xuICAgICAgY29uc3QgciA9IGF3YWl0IHRoaXMuYmFja2VuZC5yZXBhaXJCdWlsZGluZyhidWlsZGluZy51aWQpO1xuICAgICAgaWYgKHIub2spIHtcbiAgICAgICAgdGhpcy5zb3VuZC5wbGF5U2Z4KCdwbGFjZScpO1xuICAgICAgICB0aGlzLnRvYXN0KGAke2RlZi5uYW1lfSByZXBhaXJlZCB0byAxMDAlIWAsICdzdWNjZXNzJyk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLnRvYXN0KHIuZXJyb3IgPz8gJ1JlcGFpciBmYWlsZWQuJywgJ2Vycm9yJyk7XG4gICAgICB9XG4gICAgfSk7XG4gICAgdGhpcy5pbnNwZWN0b3JFbC5xdWVyeVNlbGVjdG9yKCcjaW5zcC1yb3RhdGUnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBhc3luYyAoKSA9PiB7XG4gICAgICBhd2FpdCB0aGlzLmJhY2tlbmQucm90YXRlQnVpbGRpbmcoYnVpbGRpbmcudWlkKTtcbiAgICAgIHRoaXMuc291bmQucGxheVNmeCgnY2xpY2snKTtcbiAgICB9KTtcbiAgICB0aGlzLmluc3BlY3RvckVsLnF1ZXJ5U2VsZWN0b3IoJyNpbnNwLWRlbW9saXNoJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgYXN5bmMgKCkgPT4ge1xuICAgICAgY29uc3QgciA9IGF3YWl0IHRoaXMuYmFja2VuZC5kZW1vbGlzaEJ1aWxkaW5nKGJ1aWxkaW5nLnVpZCk7XG4gICAgICBpZiAoci5vaykge1xuICAgICAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ2V4cGxvZGUnKTtcbiAgICAgICAgdGhpcy5jYi5vblNlbGVjdEJ1aWxkaW5nKG51bGwpO1xuICAgICAgICB0aGlzLnRvYXN0KGBEZW1vbGlzaGVkICR7ZGVmLm5hbWV9ICg0MCUgcmVzb3VyY2VzIHJlZnVuZGVkKS5gLCAnd2FybicpO1xuICAgICAgfVxuICAgIH0pO1xuICB9XG5cbiAgLy8gLS0tIEJhdHRsZSBIVUQgLS0tXG4gIHNldEJhdHRsZU1vZGVWaXNpYmxlKGFjdGl2ZTogYm9vbGVhbik6IHZvaWQge1xuICAgIHRoaXMuYmF0dGxlSHVkLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsICFhY3RpdmUpO1xuICAgIHRoaXMuaHVkTmF2LmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIGFjdGl2ZSk7XG4gICAgZG9jdW1lbnQucXVlcnlTZWxlY3RvcignLmh1ZC10b3AnKT8uY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgYWN0aXZlKTtcbiAgICB0aGlzLm1pbmltYXBUaXRsZS50ZXh0Q29udGVudCA9IGFjdGl2ZSA/ICdCQVRUTEUgUkFEQVInIDogJ0NJVFkgTUFQJztcbiAgICBpZiAoYWN0aXZlKSB7XG4gICAgICB0aGlzLmNsb3NlTW9kYWwoKTtcbiAgICAgIHRoaXMuc2hvd0J1aWxkaW5nSW5zcGVjdG9yKG51bGwsIGZhbHNlKTtcbiAgICB9XG4gIH1cblxuICB1cGRhdGVCYXR0bGVIdWQoc25hcDogQmF0dGxlU25hcHNob3QpOiB2b2lkIHtcbiAgICBjb25zdCBhY2MgPSB0aGlzLmJhY2tlbmQuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdiYXR0bGUtYXR0YWNrZXItbmFtZScpIS50ZXh0Q29udGVudCA9IHNuYXAuYXR0YWNrZXJOYW1lO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdiYXR0bGUtZGVmZW5kZXItbmFtZScpIS50ZXh0Q29udGVudCA9IHNuYXAuZGVmZW5kZXJOYW1lO1xuXG4gICAgY29uc3Qgc2VjcyA9IE1hdGguY2VpbChzbmFwLnRpbWVSZW1haW5pbmdTZWMpO1xuICAgIGNvbnN0IG1tID0gU3RyaW5nKE1hdGguZmxvb3Ioc2VjcyAvIDYwKSkucGFkU3RhcnQoMiwgJzAnKTtcbiAgICBjb25zdCBzcyA9IFN0cmluZyhzZWNzICUgNjApLnBhZFN0YXJ0KDIsICcwJyk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2JhdHRsZS10aW1lcicpIS50ZXh0Q29udGVudCA9IGAke21tfToke3NzfWA7XG4gICAgKGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdiYXR0bGUtcHJvZ3Jlc3MtYmFyJykgYXMgSFRNTEVsZW1lbnQpLnN0eWxlLndpZHRoID0gYCR7c25hcC5kZXN0cnVjdGlvblBlcmNlbnR9JWA7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2JhdHRsZS1wcm9ncmVzcy10ZXh0JykhLnRleHRDb250ZW50ID1cbiAgICAgIGAke3NuYXAuZGVzdHJ1Y3Rpb25QZXJjZW50fSUgRGVzdHJveWVkIFx1MjAyMiBBY3RpdmUgVHJvb3BzOiAke3NuYXAuc29sZGllcnMubGVuZ3RofSBcdTIwMjIgVGFwIGdyZWVuIGJvcmRlciB0byBkZXBsb3lgO1xuXG4gICAgY29uc3QgY2FyZHNFbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdiYXR0bGUtdHJvb3AtY2FyZHMnKSE7XG4gICAgY2FyZHNFbC5pbm5lckhUTUwgPSAoT2JqZWN0LmtleXMoVU5JVFMpIGFzIFVuaXRUeXBlSWRbXSlcbiAgICAgIC5tYXAoKHVJZCkgPT4ge1xuICAgICAgICBjb25zdCB1ID0gVU5JVFNbdUlkXTtcbiAgICAgICAgY29uc3QgY291bnQgPSBhY2MuYXJteVt1SWRdIHx8IDA7XG4gICAgICAgIGNvbnN0IHNlbCA9IHNuYXAuc2VsZWN0ZWRVbml0ID09PSB1SWQgPyAnc2VsZWN0ZWQnIDogJyc7XG4gICAgICAgIHJldHVybiBgPGJ1dHRvbiBjbGFzcz1cInRyb29wLXNlbGVjdC1idG4gJHtzZWx9XCIgZGF0YS11bml0PVwiJHt1SWR9XCI+XG4gICAgICAgICAgPHNwYW4+JHt1Lmljb259PC9zcGFuPlxuICAgICAgICAgIDxzcGFuPjxzdHJvbmc+JHt1Lm5hbWV9PC9zdHJvbmc+PGJyLz48c21hbGw+UmVhZHk6ICR7Y291bnR9PC9zbWFsbD48L3NwYW4+XG4gICAgICAgIDwvYnV0dG9uPmA7XG4gICAgICB9KVxuICAgICAgLmpvaW4oJycpO1xuXG4gICAgY2FyZHNFbC5xdWVyeVNlbGVjdG9yQWxsPEhUTUxCdXR0b25FbGVtZW50PignW2RhdGEtdW5pdF0nKS5mb3JFYWNoKChidG4pID0+IHtcbiAgICAgIGJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgdGhpcy5jYi5vblNlbGVjdEJhdHRsZVVuaXQoYnRuLmRhdGFzZXQudW5pdCBhcyBVbml0VHlwZUlkKTtcbiAgICAgIH0pO1xuICAgIH0pO1xuICB9XG5cbiAgc2hvd0JhdHRsZVJlc3VsdE1vZGFsKHJlc3VsdDogQmF0dGxlUmVzdWx0U3VtbWFyeSk6IHZvaWQge1xuICAgIHRoaXMuYWN0aXZlTW9kYWwgPSAnYmF0dGxlX3Jlc3VsdCc7XG4gICAgdGhpcy5tb2RhbFRpdGxlLnRleHRDb250ZW50ID0gcmVzdWx0LnZpY3RvcnkgPyAnXHVEODNDXHVERkM2IFZJQ1RPUlkhJyA6ICdcdUQ4M0RcdURFRTFcdUZFMEYgQkFUVExFIEVOREVEJztcbiAgICB0aGlzLm1vZGFsQm9keS5pbm5lckhUTUwgPSBgXG4gICAgICA8ZGl2IGNsYXNzPVwicGFuZWwtYm94XCIgc3R5bGU9XCJ0ZXh0LWFsaWduOmNlbnRlclwiPlxuICAgICAgICA8ZGl2IHN0eWxlPVwiZm9udC1zaXplOjE4cHg7Zm9udC13ZWlnaHQ6NzAwO2NvbG9yOiR7cmVzdWx0LnZpY3RvcnkgPyAnIzg2ZWZhYycgOiAnI2ZjYTVhNSd9XCI+XG4gICAgICAgICAgJHtyZXN1bHQudmljdG9yeSA/IGBZb3UgY29ucXVlcmVkICR7cmVzdWx0LmRlZmVuZGVyTmFtZX0ncyBzdHJvbmdob2xkIWAgOiBgUmFpZCBhZ2FpbnN0ICR7cmVzdWx0LmRlZmVuZGVyTmFtZX0gZW5kZWQuYH1cbiAgICAgICAgPC9kaXY+XG4gICAgICAgIDxkaXYgY2xhc3M9XCJzdGF0LWdyaWRcIj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwic3RhdC10aWxlXCI+PHN0cm9uZz4ke3Jlc3VsdC5kZXN0cnVjdGlvblBlcmNlbnR9JTwvc3Ryb25nPjxzcGFuPkRlc3RydWN0aW9uPC9zcGFuPjwvZGl2PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJzdGF0LXRpbGVcIj48c3Ryb25nPiR7cmVzdWx0LmNpdHlIYWxsRGVzdHJveWVkID8gJ1lFUycgOiAnTk8nfTwvc3Ryb25nPjxzcGFuPkNpdHkgSGFsbCBEb3duPC9zcGFuPjwvZGl2PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJzdGF0LXRpbGVcIj48c3Ryb25nPiR7cmVzdWx0LmR1cmF0aW9uRWxhcHNlZFNlY31zPC9zdHJvbmc+PHNwYW4+QmF0dGxlIFRpbWU8L3NwYW4+PC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInN0YXQtdGlsZVwiPjxzdHJvbmc+JHtyZXN1bHQudHJvcGhpZXNEZWx0YSA+PSAwID8gJysnIDogJyd9JHtyZXN1bHQudHJvcGhpZXNEZWx0YX08L3N0cm9uZz48c3Bhbj5Ucm9waGllczwvc3Bhbj48L2Rpdj5cbiAgICAgICAgPC9kaXY+XG4gICAgICAgIDxkaXYgY2xhc3M9XCJwYW5lbC1ib3hcIj5cbiAgICAgICAgICA8c3Ryb25nPlZhbGlkYXRlZCBCYXR0bGUgUmV3YXJkczwvc3Ryb25nPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJjb3N0LXJvd1wiIHN0eWxlPVwianVzdGlmeS1jb250ZW50OmNlbnRlcjtmb250LXNpemU6MTZweFwiPlxuICAgICAgICAgICAgPHNwYW4+XHVEODNFXHVERTk5ICske3Jlc3VsdC5yZXdhcmRDb2luc30gQ29pbnM8L3NwYW4+XG4gICAgICAgICAgICA8c3Bhbj5cdUQ4M0VcdURERjEgKyR7cmVzdWx0LnJld2FyZE1hdGVyaWFsc30gTWF0ZXJpYWxzPC9zcGFuPlxuICAgICAgICAgICAgPHNwYW4+XHUyQjUwICske3Jlc3VsdC5yZXdhcmRYcH0gWFA8L3NwYW4+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgIDwvZGl2PlxuICAgICAgICA8YnV0dG9uIGNsYXNzPVwiYnRuLXByaW1hcnlcIiBpZD1cImJ0bi1iYXR0bGUtZG9uZVwiPlJldHVybiB0byBNeSBDaXR5PC9idXR0b24+XG4gICAgICA8L2Rpdj5cbiAgICBgO1xuICAgIHRoaXMubW9kYWxCYWNrZHJvcC5jbGFzc0xpc3QucmVtb3ZlKCdoaWRkZW4nKTtcbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yKCcjYnRuLWJhdHRsZS1kb25lJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5jbG9zZU1vZGFsKCk7XG4gICAgICB0aGlzLmNiLm9uUmV0dXJuSG9tZSgpO1xuICAgIH0pO1xuICB9XG5cbiAgLy8gLS0tIE1vZGFsIE5hdmlnYXRpb24gLS0tXG4gIG9wZW5Nb2RhbChuYW1lOiBzdHJpbmcpOiB2b2lkIHtcbiAgICB0aGlzLmFjdGl2ZU1vZGFsID0gbmFtZTtcbiAgICB0aGlzLm1vZGFsQmFja2Ryb3AuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgdGhpcy5odWROYXYucXVlcnlTZWxlY3RvckFsbDxIVE1MQnV0dG9uRWxlbWVudD4oJy5uYXYtYnRuJykuZm9yRWFjaCgoYikgPT4ge1xuICAgICAgYi5jbGFzc0xpc3QudG9nZ2xlKCdhY3RpdmUnLCBiLmRhdGFzZXQubmF2ID09PSBuYW1lKTtcbiAgICB9KTtcbiAgICB0aGlzLnJlbmRlck1vZGFsQ29udGVudChuYW1lKTtcbiAgfVxuXG4gIGNsb3NlTW9kYWwoKTogdm9pZCB7XG4gICAgdGhpcy5hY3RpdmVNb2RhbCA9IG51bGw7XG4gICAgdGhpcy5tb2RhbEJhY2tkcm9wLmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgIHRoaXMuaHVkTmF2LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCcubmF2LWJ0bicpLmZvckVhY2goKGIpID0+IHtcbiAgICAgIGIuY2xhc3NMaXN0LnRvZ2dsZSgnYWN0aXZlJywgYi5kYXRhc2V0Lm5hdiA9PT0gJ2NpdHknKTtcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyTW9kYWxDb250ZW50KG5hbWU6IHN0cmluZyk6IHZvaWQge1xuICAgIHN3aXRjaCAobmFtZSkge1xuICAgICAgY2FzZSAnYnVpbGQnOlxuICAgICAgICB0aGlzLnJlbmRlckJ1aWxkTW9kYWwoKTtcbiAgICAgICAgYnJlYWs7XG4gICAgICBjYXNlICdhcm15JzpcbiAgICAgICAgdGhpcy5yZW5kZXJBcm15TW9kYWwoKTtcbiAgICAgICAgYnJlYWs7XG4gICAgICBjYXNlICdtaXNzaW9ucyc6XG4gICAgICAgIHRoaXMucmVuZGVyTWlzc2lvbnNNb2RhbCgpO1xuICAgICAgICBicmVhaztcbiAgICAgIGNhc2UgJ3Nob3AnOlxuICAgICAgICB0aGlzLnJlbmRlclNob3BNb2RhbCgpO1xuICAgICAgICBicmVhaztcbiAgICAgIGNhc2UgJ3BsYXllcnMnOlxuICAgICAgICB0aGlzLnJlbmRlclBsYXllcnNNb2RhbCgpO1xuICAgICAgICBicmVhaztcbiAgICAgIGNhc2UgJ3Byb2ZpbGUnOlxuICAgICAgICB0aGlzLnJlbmRlclByb2ZpbGVNb2RhbCgpO1xuICAgICAgICBicmVhaztcbiAgICAgIGNhc2UgJ3NldHRpbmdzJzpcbiAgICAgICAgdGhpcy5yZW5kZXJTZXR0aW5nc01vZGFsKCk7XG4gICAgICAgIGJyZWFrO1xuICAgICAgY2FzZSAnbm90aWZpY2F0aW9ucyc6XG4gICAgICAgIHRoaXMucmVuZGVyTm90aWZpY2F0aW9uc01vZGFsKCk7XG4gICAgICAgIGJyZWFrO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyQnVpbGRNb2RhbCgpOiB2b2lkIHtcbiAgICB0aGlzLm1vZGFsVGl0bGUudGV4dENvbnRlbnQgPSAnXHVEODNDXHVERkQ3XHVGRTBGIENpdHkgQ29uc3RydWN0aW9uICYgRXhwYW5zaW9uJztcbiAgICBjb25zdCBhY2MgPSB0aGlzLmJhY2tlbmQuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIGNvbnN0IHRhYnM6IEFycmF5PHsgaWQ6IHR5cGVvZiB0aGlzLmJ1aWxkQ2F0ZWdvcnk7IGxhYmVsOiBzdHJpbmcgfT4gPSBbXG4gICAgICB7IGlkOiAnYWxsJywgbGFiZWw6ICdBbGwnIH0sXG4gICAgICB7IGlkOiAncmVzaWRlbnRpYWwnLCBsYWJlbDogJ1Jlc2lkZW50aWFsJyB9LFxuICAgICAgeyBpZDogJ2NvbW1lcmNpYWwnLCBsYWJlbDogJ0NvbW1lcmNpYWwnIH0sXG4gICAgICB7IGlkOiAnaW5kdXN0cmlhbCcsIGxhYmVsOiAnSW5kdXN0cmlhbCcgfSxcbiAgICAgIHsgaWQ6ICdtaWxpdGFyeScsIGxhYmVsOiAnTWlsaXRhcnknIH0sXG4gICAgICB7IGlkOiAnZGVmZW5zaXZlJywgbGFiZWw6ICdEZWZlbnNpdmUnIH0sXG4gICAgICB7IGlkOiAnc3BlY2lhbCcsIGxhYmVsOiAnU3BlY2lhbCcgfSxcbiAgICAgIHsgaWQ6ICdsYW5kJywgbGFiZWw6ICdFeHBhbmQgTGFuZCcgfSxcbiAgICBdO1xuXG4gICAgY29uc3QgdGFiSHRtbCA9IGA8ZGl2IGNsYXNzPVwidGFiLXJvd1wiPiR7dGFic1xuICAgICAgLm1hcCgodCkgPT4gYDxidXR0b24gY2xhc3M9XCJ0YWItYnRuICR7dGhpcy5idWlsZENhdGVnb3J5ID09PSB0LmlkID8gJ2FjdGl2ZScgOiAnJ31cIiBkYXRhLWJjYXQ9XCIke3QuaWR9XCI+JHt0LmxhYmVsfTwvYnV0dG9uPmApXG4gICAgICAuam9pbignJyl9PC9kaXY+YDtcblxuICAgIGxldCBib2R5SHRtbCA9ICcnO1xuICAgIGlmICh0aGlzLmJ1aWxkQ2F0ZWdvcnkgPT09ICdsYW5kJykge1xuICAgICAgYm9keUh0bWwgPSBgPGRpdiBjbGFzcz1cImNhcmQtZ3JpZFwiPiR7TEFORF9aT05FUy5tYXAoKHopID0+IHtcbiAgICAgICAgY29uc3Qgb3duZWQgPSBhY2MudW5sb2NrZWRab25lcy5pbmNsdWRlcyh6LmlkKTtcbiAgICAgICAgcmV0dXJuIGA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkXCI+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZC1oZWFkXCI+PHNwYW4gY2xhc3M9XCJpdGVtLWNhcmQtdGl0bGVcIj4ke3oubmFtZX08L3NwYW4+PHNwYW4+JHtvd25lZCA/ICdcdTI3MDUgVW5sb2NrZWQnIDogJ1x1RDgzRFx1REQxMiBMb2NrZWQnfTwvc3Bhbj48L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPkV4cGFuZHMgeW91ciBidWlsZGFibGUgM0QgY2l0eSBncmlkIHdpdGggbmV3IGRpc3RyaWN0cy48L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiY29zdC1yb3dcIj4ke293bmVkID8gJ1RlcnJpdG9yeSBhY3RpdmUnIDogYDxzcGFuPlx1RDgzRVx1REU5OSAke3ouY29zdENvaW5zfTwvc3Bhbj48c3Bhbj5cdUQ4M0VcdURERjEgJHt6LmNvc3RNYXRlcmlhbHN9PC9zcGFuPmB9PC9kaXY+XG4gICAgICAgICAgJHtvd25lZCA/ICcnIDogYDxidXR0b24gY2xhc3M9XCJidG4tcHJpbWFyeVwiIGRhdGEtdW5sb2NrLXpvbmU9XCIke3ouaWR9XCI+VW5sb2NrIExhbmQ8L2J1dHRvbj5gfVxuICAgICAgICA8L2Rpdj5gO1xuICAgICAgfSkuam9pbignJyl9PC9kaXY+YDtcbiAgICB9IGVsc2Uge1xuICAgICAgY29uc3QgaXRlbXMgPSBPYmplY3QudmFsdWVzKEJVSUxESU5HUykuZmlsdGVyKFxuICAgICAgICAoYikgPT4gYi5pZCAhPT0gJ2NpdHlfaGFsbCcgJiYgKHRoaXMuYnVpbGRDYXRlZ29yeSA9PT0gJ2FsbCcgfHwgYi5jYXRlZ29yeSA9PT0gdGhpcy5idWlsZENhdGVnb3J5KVxuICAgICAgKTtcbiAgICAgIGJvZHlIdG1sID0gYDxkaXYgY2xhc3M9XCJjYXJkLWdyaWRcIj4ke2l0ZW1zXG4gICAgICAgIC5tYXAoKGIpID0+IHtcbiAgICAgICAgICBjb25zdCBsb2NrZWQgPSBhY2MubGV2ZWwgPCBiLnVubG9ja0xldmVsO1xuICAgICAgICAgIHJldHVybiBgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZFwiPlxuICAgICAgICAgICAgPGRpdj5cbiAgICAgICAgICAgICAgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZC1oZWFkXCI+XG4gICAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJpdGVtLWNhcmQtdGl0bGVcIj4ke2IubmFtZX08L3NwYW4+XG4gICAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJpbnNwLWJhZGdlXCI+JHtiLmNhdGVnb3J5fTwvc3Bhbj5cbiAgICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICAgIDxwIGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPiR7Yi5kZXNjcmlwdGlvbn08L3A+XG4gICAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICAgIDxkaXY+XG4gICAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJjb3N0LXJvd1wiPlxuICAgICAgICAgICAgICAgIDxzcGFuPlx1RDgzRVx1REU5OSAke2IuY29zdC5jb2luc308L3NwYW4+XG4gICAgICAgICAgICAgICAgPHNwYW4+XHVEODNFXHVEREYxICR7Yi5jb3N0Lm1hdGVyaWFsc308L3NwYW4+XG4gICAgICAgICAgICAgICAgPHNwYW4+XHUyM0YxXHVGRTBGICR7Yi5idWlsZFRpbWVTZWN9czwvc3Bhbj5cbiAgICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJidG4tcHJpbWFyeVwiIHN0eWxlPVwid2lkdGg6MTAwJTttYXJnaW4tdG9wOjhweFwiIGRhdGEtcGxhY2UtdHlwZT1cIiR7Yi5pZH1cIiAke2xvY2tlZCA/ICdkaXNhYmxlZCcgOiAnJ30+XG4gICAgICAgICAgICAgICAgJHtsb2NrZWQgPyBgUmVxdWlyZXMgTFYgJHtiLnVubG9ja0xldmVsfWAgOiAnUGxhY2UgaW4gM0QgQ2l0eSd9XG4gICAgICAgICAgICAgIDwvYnV0dG9uPlxuICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPC9kaXY+YDtcbiAgICAgICAgfSlcbiAgICAgICAgLmpvaW4oJycpfTwvZGl2PmA7XG4gICAgfVxuXG4gICAgdGhpcy5tb2RhbEJvZHkuaW5uZXJIVE1MID0gdGFiSHRtbCArIGJvZHlIdG1sO1xuICAgIHRoaXMubW9kYWxCb2R5LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdbZGF0YS1iY2F0XScpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmJ1aWxkQ2F0ZWdvcnkgPSBidG4uZGF0YXNldC5iY2F0IGFzIHR5cGVvZiB0aGlzLmJ1aWxkQ2F0ZWdvcnk7XG4gICAgICAgIHRoaXMucmVuZGVyQnVpbGRNb2RhbCgpO1xuICAgICAgfSk7XG4gICAgfSk7XG4gICAgdGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvckFsbDxIVE1MQnV0dG9uRWxlbWVudD4oJ1tkYXRhLXBsYWNlLXR5cGVdJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIGNvbnN0IHR5cGUgPSBidG4uZGF0YXNldC5wbGFjZVR5cGUgYXMgQnVpbGRpbmdUeXBlSWQ7XG4gICAgICAgIHRoaXMuc291bmQucGxheVNmeCgnY2xpY2snKTtcbiAgICAgICAgdGhpcy5jbG9zZU1vZGFsKCk7XG4gICAgICAgIHRoaXMuY2Iub25CZWdpblBsYWNlbWVudCh0eXBlKTtcbiAgICAgIH0pO1xuICAgIH0pO1xuICAgIHRoaXMubW9kYWxCb2R5LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdbZGF0YS11bmxvY2stem9uZV0nKS5mb3JFYWNoKChidG4pID0+IHtcbiAgICAgIGJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIGFzeW5jICgpID0+IHtcbiAgICAgICAgY29uc3QgcmVzID0gYXdhaXQgdGhpcy5iYWNrZW5kLnVubG9ja1pvbmUoYnRuLmRhdGFzZXQudW5sb2NrWm9uZSEpO1xuICAgICAgICBpZiAocmVzLm9rKSB7XG4gICAgICAgICAgdGhpcy5zb3VuZC5wbGF5U2Z4KCd1cGdyYWRlJyk7XG4gICAgICAgICAgdGhpcy50b2FzdChgVW5sb2NrZWQgJHtyZXMuZGF0YX0hYCwgJ3N1Y2Nlc3MnKTtcbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICB0aGlzLnRvYXN0KHJlcy5lcnJvciA/PyAnQ2Fubm90IHVubG9jayBsYW5kLicsICdlcnJvcicpO1xuICAgICAgICB9XG4gICAgICB9KTtcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyQXJteU1vZGFsKCk6IHZvaWQge1xuICAgIHRoaXMubW9kYWxUaXRsZS50ZXh0Q29udGVudCA9ICdcdTI2OTRcdUZFMEYgQXJteSAmIEJhdHRsZSBDb21tYW5kJztcbiAgICBjb25zdCBhY2MgPSB0aGlzLmJhY2tlbmQuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIGNvbnN0IHJpdmFscyA9IHRoaXMuYmFja2VuZC5nZXREaXJlY3RvcnlQbGF5ZXJzKCk7XG4gICAgY29uc3Qgbm93ID0gRGF0ZS5ub3coKTtcblxuICAgIGNvbnN0IHF1ZXVlSHRtbCA9XG4gICAgICBhY2MudHJhaW5pbmdRdWV1ZS5sZW5ndGggPT09IDBcbiAgICAgICAgPyAnPHNwYW4gY2xhc3M9XCJpdGVtLWNhcmQtc3ViXCI+Tm8gc29sZGllcnMgY3VycmVudGx5IHRyYWluaW5nLjwvc3Bhbj4nXG4gICAgICAgIDogYWNjLnRyYWluaW5nUXVldWVcbiAgICAgICAgICAgIC5tYXAoKHEpID0+IHtcbiAgICAgICAgICAgICAgY29uc3QgcmVtID0gTWF0aC5tYXgoMSwgTWF0aC5jZWlsKChxLmNvbXBsZXRlQXQgLSBub3cpIC8gMTAwMCkpO1xuICAgICAgICAgICAgICByZXR1cm4gYDxzcGFuIGNsYXNzPVwiaW5zcC1iYWRnZVwiPiR7VU5JVFNbcS51bml0VHlwZV0uaWNvbn0gJHtVTklUU1txLnVuaXRUeXBlXS5uYW1lfSAoJHtyZW19cyk8L3NwYW4+YDtcbiAgICAgICAgICAgIH0pXG4gICAgICAgICAgICAuam9pbignICcpO1xuXG4gICAgdGhpcy5tb2RhbEJvZHkuaW5uZXJIVE1MID0gYFxuICAgICAgPGRpdiBjbGFzcz1cInBhbmVsLWJveFwiPlxuICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLWhlYWRcIj5cbiAgICAgICAgICA8c3Ryb25nPlN0YW5kaW5nIEFybXkgUmVhZHkgZm9yIERlcGxveW1lbnQ8L3N0cm9uZz5cbiAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwiYnRuLWRhbmdlclwiIGlkPVwiYnRuLXF1aWNrLXJhaWRcIj5MYXVuY2ggM0QgUmFpZCBcdTI2OTRcdUZFMEY8L2J1dHRvbj5cbiAgICAgICAgPC9kaXY+XG4gICAgICAgIDxkaXYgY2xhc3M9XCJzdGF0LWdyaWRcIj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwic3RhdC10aWxlXCI+PHN0cm9uZz4ke2FjYy5hcm15LmluZmFudHJ5fTwvc3Ryb25nPjxzcGFuPlx1RDgzRVx1REU5NiBSaWZsZSBUcm9vcGVyczwvc3Bhbj48L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwic3RhdC10aWxlXCI+PHN0cm9uZz4ke2FjYy5hcm15LnRhbmt9PC9zdHJvbmc+PHNwYW4+XHVEODNEXHVERTlDIEFybW9yZWQgVGFua3M8L3NwYW4+PC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInN0YXQtdGlsZVwiPjxzdHJvbmc+JHthY2MuYXJteS5kcm9uZX08L3N0cm9uZz48c3Bhbj5cdUQ4M0RcdURFRjggU3RyaWtlIERyb25lczwvc3Bhbj48L2Rpdj5cbiAgICAgICAgPC9kaXY+XG4gICAgICAgIDxkaXY+PHN0cm9uZz5UcmFpbmluZyBRdWV1ZTo8L3N0cm9uZz4gJHtxdWV1ZUh0bWx9PC9kaXY+XG4gICAgICA8L2Rpdj5cbiAgICAgIDxkaXYgY2xhc3M9XCJjYXJkLWdyaWRcIj5cbiAgICAgICAgJHtPYmplY3QudmFsdWVzKFVOSVRTKVxuICAgICAgICAgIC5tYXAoXG4gICAgICAgICAgICAodSkgPT4gYDxkaXYgY2xhc3M9XCJpdGVtLWNhcmRcIj5cbiAgICAgICAgICA8ZGl2PlxuICAgICAgICAgICAgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZC1oZWFkXCI+PHNwYW4gY2xhc3M9XCJpdGVtLWNhcmQtdGl0bGVcIj4ke3UuaWNvbn0gJHt1Lm5hbWV9PC9zcGFuPjxzcGFuIGNsYXNzPVwiaW5zcC1iYWRnZVwiPkhQICR7dS5ocH08L3NwYW4+PC9kaXY+XG4gICAgICAgICAgICA8cCBjbGFzcz1cIml0ZW0tY2FyZC1zdWJcIj4ke3UuZGVzY3JpcHRpb259PC9wPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgIDxkaXY+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiY29zdC1yb3dcIj5cbiAgICAgICAgICAgICAgPHNwYW4+XHVEODNFXHVERTk5ICR7dS5jb3N0LmNvaW5zfTwvc3Bhbj5cbiAgICAgICAgICAgICAgJHt1LmNvc3QubWF0ZXJpYWxzID8gYDxzcGFuPlx1RDgzRVx1RERGMSAke3UuY29zdC5tYXRlcmlhbHN9PC9zcGFuPmAgOiAnJ31cbiAgICAgICAgICAgICAgJHt1LmNvc3QuZm9vZCA/IGA8c3Bhbj5cdUQ4M0NcdURGM0UgJHt1LmNvc3QuZm9vZH08L3NwYW4+YCA6ICcnfVxuICAgICAgICAgICAgICAke3UuY29zdC5lbmVyZ3kgPyBgPHNwYW4+XHUyNkExICR7dS5jb3N0LmVuZXJneX08L3NwYW4+YCA6ICcnfVxuICAgICAgICAgICAgICA8c3Bhbj5cdTIzRjFcdUZFMEYgJHt1LnRyYWluVGltZVNlY31zPC9zcGFuPlxuICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwiYnRuLXN1Y2Nlc3NcIiBzdHlsZT1cIndpZHRoOjEwMCU7bWFyZ2luLXRvcDo4cHhcIiBkYXRhLXRyYWluLXVuaXQ9XCIke3UuaWR9XCI+VHJhaW4gJHt1Lm5hbWV9PC9idXR0b24+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgIDwvZGl2PmBcbiAgICAgICAgICApXG4gICAgICAgICAgLmpvaW4oJycpfVxuICAgICAgPC9kaXY+XG4gICAgYDtcblxuICAgIHRoaXMubW9kYWxCb2R5LnF1ZXJ5U2VsZWN0b3IoJyNidG4tcXVpY2stcmFpZCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIGNvbnN0IHRvdGFsID0gYWNjLmFybXkuaW5mYW50cnkgKyBhY2MuYXJteS50YW5rICsgYWNjLmFybXkuZHJvbmU7XG4gICAgICBpZiAodG90YWwgPD0gMCkge1xuICAgICAgICB0aGlzLnRvYXN0KCdUcmFpbiBhdCBsZWFzdCAxIHNvbGRpZXIgYmVmb3JlIGxhdW5jaGluZyBhIHJhaWQhJywgJ3dhcm4nKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgaWYgKHJpdmFscy5sZW5ndGggPiAwKSB7XG4gICAgICAgIHRoaXMuY2xvc2VNb2RhbCgpO1xuICAgICAgICB0aGlzLmNiLm9uU3RhcnRCYXR0bGUocml2YWxzWzBdLnBsYXllcklkKTtcbiAgICAgIH1cbiAgICB9KTtcblxuICAgIHRoaXMubW9kYWxCb2R5LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdbZGF0YS10cmFpbi11bml0XScpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgYXN5bmMgKCkgPT4ge1xuICAgICAgICBjb25zdCByZXMgPSBhd2FpdCB0aGlzLmJhY2tlbmQudHJhaW5Vbml0KGJ0bi5kYXRhc2V0LnRyYWluVW5pdCBhcyBVbml0VHlwZUlkKTtcbiAgICAgICAgaWYgKHJlcy5vaykge1xuICAgICAgICAgIHRoaXMuc291bmQucGxheVNmeCgndHJhaW4nKTtcbiAgICAgICAgICB0aGlzLnRvYXN0KCdVbml0IHF1ZXVlZCBpbiBCYXJyYWNrcyEnLCAnc3VjY2VzcycpO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIHRoaXMudG9hc3QocmVzLmVycm9yID8/ICdUcmFpbmluZyBmYWlsZWQuJywgJ2Vycm9yJyk7XG4gICAgICAgIH1cbiAgICAgIH0pO1xuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXJNaXNzaW9uc01vZGFsKCk6IHZvaWQge1xuICAgIHRoaXMubW9kYWxUaXRsZS50ZXh0Q29udGVudCA9ICdcdUQ4M0NcdURGQUYgTWlzc2lvbnMgJiBBY2hpZXZlbWVudHMnO1xuICAgIGNvbnN0IGFjYyA9IHRoaXMuYmFja2VuZC5nZXRBY3RpdmVBY2NvdW50KCk7XG4gICAgdGhpcy5tb2RhbEJvZHkuaW5uZXJIVE1MID0gYDxkaXYgY2xhc3M9XCJjYXJkLWdyaWRcIj4ke2FjYy5taXNzaW9uc1xuICAgICAgLm1hcCgobSkgPT4ge1xuICAgICAgICBjb25zdCBwY3QgPSBNYXRoLm1pbigxMDAsIE1hdGgucm91bmQoKG0ucHJvZ3Jlc3MgLyBtLnRhcmdldCkgKiAxMDApKTtcbiAgICAgICAgY29uc3QgcmVhZHkgPSBtLnByb2dyZXNzID49IG0udGFyZ2V0ICYmICFtLmNsYWltZWQ7XG4gICAgICAgIHJldHVybiBgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZFwiPlxuICAgICAgICAgIDxkaXY+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLWhlYWRcIj5cbiAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJpdGVtLWNhcmQtdGl0bGVcIj4ke20udGl0bGV9PC9zcGFuPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cImluc3AtYmFkZ2VcIj4ke20udHlwZX08L3NwYW4+XG4gICAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICAgIDxwIGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPiR7bS5kZXNjcmlwdGlvbn08L3A+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiYmF0dGxlLXByb2dyZXNzLXdyYXBcIj48ZGl2IGNsYXNzPVwiYmF0dGxlLXByb2dyZXNzLWJhclwiIHN0eWxlPVwid2lkdGg6JHtwY3R9JTtiYWNrZ3JvdW5kOiMzOGJkZjhcIj48L2Rpdj48L2Rpdj5cbiAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJpdGVtLWNhcmQtc3ViXCI+UHJvZ3Jlc3M6ICR7bS5wcm9ncmVzc30vJHttLnRhcmdldH08L2Rpdj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICA8ZGl2PlxuICAgICAgICAgICAgPGRpdiBjbGFzcz1cImNvc3Qtcm93XCI+PHNwYW4+XHVEODNFXHVERTk5ICske20ucmV3YXJkQ29pbnN9PC9zcGFuPjxzcGFuPlx1RDgzRVx1RERGMSArJHttLnJld2FyZE1hdGVyaWFsc308L3NwYW4+PHNwYW4+XHUyQjUwICske20ucmV3YXJkWHB9IFhQPC9zcGFuPjwvZGl2PlxuICAgICAgICAgICAgPGJ1dHRvbiBjbGFzcz1cIiR7cmVhZHkgPyAnYnRuLXN1Y2Nlc3MnIDogJ2J0bi1zZWNvbmRhcnknfVwiIHN0eWxlPVwid2lkdGg6MTAwJTttYXJnaW4tdG9wOjhweFwiIGRhdGEtY2xhaW0tbWlzc2lvbj1cIiR7bS5pZH1cIiAke3JlYWR5ID8gJycgOiAnZGlzYWJsZWQnfT5cbiAgICAgICAgICAgICAgJHttLmNsYWltZWQgPyAnQ2xhaW1lZCBcdTI3MTMnIDogcmVhZHkgPyAnQ2xhaW0gUmV3YXJkJyA6ICdJbiBQcm9ncmVzcyd9XG4gICAgICAgICAgICA8L2J1dHRvbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgPC9kaXY+YDtcbiAgICAgIH0pXG4gICAgICAuam9pbignJyl9PC9kaXY+YDtcblxuICAgIHRoaXMubW9kYWxCb2R5LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdbZGF0YS1jbGFpbS1taXNzaW9uXScpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgYXN5bmMgKCkgPT4ge1xuICAgICAgICBjb25zdCByZXMgPSBhd2FpdCB0aGlzLmJhY2tlbmQuY2xhaW1NaXNzaW9uKGJ0bi5kYXRhc2V0LmNsYWltTWlzc2lvbiEpO1xuICAgICAgICBpZiAocmVzLm9rICYmIHJlcy5kYXRhKSB7XG4gICAgICAgICAgdGhpcy5zb3VuZC5wbGF5U2Z4KCd1cGdyYWRlJyk7XG4gICAgICAgICAgdGhpcy50b2FzdChgUmV3YXJkIGNsYWltZWQ6ICske3Jlcy5kYXRhLmNvaW5zfSBDb2lucywgKyR7cmVzLmRhdGEubWF0ZXJpYWxzfSBNYXRlcmlhbHMhYCwgJ3N1Y2Nlc3MnKTtcbiAgICAgICAgfVxuICAgICAgfSk7XG4gICAgfSk7XG4gIH1cblxuICBwcml2YXRlIHJlbmRlclNob3BNb2RhbCgpOiB2b2lkIHtcbiAgICB0aGlzLm1vZGFsVGl0bGUudGV4dENvbnRlbnQgPSAnXHVEODNEXHVERUQyIE11bmljaXBhbCBTaG9wJztcbiAgICBjb25zdCBhY2MgPSB0aGlzLmJhY2tlbmQuZ2V0QWN0aXZlQWNjb3VudCgpO1xuICAgIHRoaXMubW9kYWxCb2R5LmlubmVySFRNTCA9IGA8ZGl2IGNsYXNzPVwiY2FyZC1ncmlkXCI+JHtTSE9QX0lURU1TLm1hcCgoaXRlbSkgPT4ge1xuICAgICAgY29uc3Qgb3duZWQgPSBCb29sZWFuKGl0ZW0uZ3JhbnRVbmxvY2sgJiYgYWNjLnB1cmNoYXNlZFNob3BJZHMuaW5jbHVkZXMoaXRlbS5ncmFudFVubG9jaykpO1xuICAgICAgcmV0dXJuIGA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkXCI+XG4gICAgICAgIDxkaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZC1oZWFkXCI+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cIml0ZW0tY2FyZC10aXRsZVwiPiR7aXRlbS5uYW1lfTwvc3Bhbj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwiaW5zcC1iYWRnZVwiPiR7aXRlbS5jYXRlZ29yeX08L3NwYW4+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPHAgY2xhc3M9XCJpdGVtLWNhcmQtc3ViXCI+JHtpdGVtLmRlc2NyaXB0aW9ufTwvcD5cbiAgICAgICAgPC9kaXY+XG4gICAgICAgIDxkaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cImNvc3Qtcm93XCI+XG4gICAgICAgICAgICA8c3Bhbj5cdUQ4M0VcdURFOTkgJHtpdGVtLmNvc3RDb2luc308L3NwYW4+XG4gICAgICAgICAgICAke2l0ZW0uY29zdE1hdGVyaWFscyA/IGA8c3Bhbj5cdUQ4M0VcdURERjEgJHtpdGVtLmNvc3RNYXRlcmlhbHN9PC9zcGFuPmAgOiAnJ31cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwiYnRuLXByaW1hcnlcIiBzdHlsZT1cIndpZHRoOjEwMCU7bWFyZ2luLXRvcDo4cHhcIiBkYXRhLWJ1eS1pdGVtPVwiJHtpdGVtLmlkfVwiICR7b3duZWQgPyAnZGlzYWJsZWQnIDogJyd9PlxuICAgICAgICAgICAgJHtvd25lZCA/ICdPd25lZCBcdTI3MTMnIDogJ1B1cmNoYXNlJ31cbiAgICAgICAgICA8L2J1dHRvbj5cbiAgICAgICAgPC9kaXY+XG4gICAgICA8L2Rpdj5gO1xuICAgIH0pLmpvaW4oJycpfTwvZGl2PmA7XG5cbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yQWxsPEhUTUxCdXR0b25FbGVtZW50PignW2RhdGEtYnV5LWl0ZW1dJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBhc3luYyAoKSA9PiB7XG4gICAgICAgIGNvbnN0IHJlcyA9IGF3YWl0IHRoaXMuYmFja2VuZC5idXlTaG9wSXRlbShidG4uZGF0YXNldC5idXlJdGVtISk7XG4gICAgICAgIGlmIChyZXMub2spIHtcbiAgICAgICAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ2NvbGxlY3QnKTtcbiAgICAgICAgICB0aGlzLnRvYXN0KGBQdXJjaGFzZWQgJHtyZXMuZGF0YX0hYCwgJ3N1Y2Nlc3MnKTtcbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICB0aGlzLnRvYXN0KHJlcy5lcnJvciA/PyAnUHVyY2hhc2UgZmFpbGVkLicsICdlcnJvcicpO1xuICAgICAgICB9XG4gICAgICB9KTtcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyUGxheWVyc01vZGFsKCk6IHZvaWQge1xuICAgIHRoaXMubW9kYWxUaXRsZS50ZXh0Q29udGVudCA9ICdcdUQ4M0NcdURGMEQgT25saW5lIFBsYXllcnMsIFJhaWRzICYgQ29pbiBUcmFuc2Zlcic7XG4gICAgY29uc3QgYWNjID0gdGhpcy5iYWNrZW5kLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICBjb25zdCBwbGF5ZXJzID0gdGhpcy5iYWNrZW5kLmdldERpcmVjdG9yeVBsYXllcnMoKTtcblxuICAgIGNvbnN0IHRhYnNIdG1sID0gYFxuICAgICAgPGRpdiBjbGFzcz1cInRhYi1yb3dcIj5cbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cInRhYi1idG4gJHt0aGlzLnBsYXllcnNUYWIgPT09ICdkaXJlY3RvcnknID8gJ2FjdGl2ZScgOiAnJ31cIiBkYXRhLXB0YWI9XCJkaXJlY3RvcnlcIj5QbGF5ZXIgRGlyZWN0b3J5ICZhbXA7IFNlYXJjaDwvYnV0dG9uPlxuICAgICAgICA8YnV0dG9uIGNsYXNzPVwidGFiLWJ0biAke3RoaXMucGxheWVyc1RhYiA9PT0gJ3RyYW5zZmVyJyA/ICdhY3RpdmUnIDogJyd9XCIgZGF0YS1wdGFiPVwidHJhbnNmZXJcIj5cdUQ4M0VcdURFOTkgVHJhbnNmZXIgQ29pbnM8L2J1dHRvbj5cbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cInRhYi1idG4gJHt0aGlzLnBsYXllcnNUYWIgPT09ICdoaXN0b3J5JyA/ICdhY3RpdmUnIDogJyd9XCIgZGF0YS1wdGFiPVwiaGlzdG9yeVwiPlx1RDgzRFx1RENEQyBUcmFuc2FjdGlvbiBIaXN0b3J5ICgke2FjYy50cmFuc2FjdGlvbnMubGVuZ3RofSk8L2J1dHRvbj5cbiAgICAgIDwvZGl2PlxuICAgIGA7XG5cbiAgICBsZXQgY29udGVudEh0bWwgPSAnJztcbiAgICBpZiAodGhpcy5wbGF5ZXJzVGFiID09PSAnZGlyZWN0b3J5Jykge1xuICAgICAgY29udGVudEh0bWwgPSBgXG4gICAgICAgIDxkaXYgY2xhc3M9XCJwYW5lbC1ib3hcIj5cbiAgICAgICAgICA8c3Ryb25nPlNlYXJjaCBQbGF5ZXIgYnkgVW5pcXVlIFBsYXllciBJRDwvc3Ryb25nPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJmb3JtLXJvd1wiPlxuICAgICAgICAgICAgPGlucHV0IGlkPVwiaW5wdXQtcGxheWVyLXNlYXJjaFwiIGNsYXNzPVwidGV4dC1pbnB1dFwiIHBsYWNlaG9sZGVyPVwiZS5nLiBNQy0xMDAyMDRcIiB2YWx1ZT1cIiR7dGhpcy5zZWFyY2hSZXN1bHQ/LnBsYXllcklkID8/ICcnfVwiIC8+XG4gICAgICAgICAgICA8YnV0dG9uIGlkPVwiYnRuLXBsYXllci1zZWFyY2hcIiBjbGFzcz1cImJ0bi1wcmltYXJ5XCI+U2VhcmNoIElEPC9idXR0b24+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgJHt0aGlzLnNlYXJjaEVycm9yID8gYDxkaXYgc3R5bGU9XCJjb2xvcjojZmNhNWE1O2ZvbnQtc2l6ZToxM3B4XCI+JHt0aGlzLnNlYXJjaEVycm9yfTwvZGl2PmAgOiAnJ31cbiAgICAgICAgICAke1xuICAgICAgICAgICAgdGhpcy5zZWFyY2hSZXN1bHRcbiAgICAgICAgICAgICAgPyBgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZFwiIHN0eWxlPVwiYm9yZGVyLWNvbG9yOnZhcigtLWFjY2VudC1nb2xkKVwiPlxuICAgICAgICAgICAgICAgICAgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZC1oZWFkXCI+XG4gICAgICAgICAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwiaXRlbS1jYXJkLXRpdGxlXCI+JHt0aGlzLnNlYXJjaFJlc3VsdC51c2VybmFtZX0gKCR7dGhpcy5zZWFyY2hSZXN1bHQucGxheWVySWR9KTwvc3Bhbj5cbiAgICAgICAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJpbnNwLWJhZGdlXCI+TFYgJHt0aGlzLnNlYXJjaFJlc3VsdC5sZXZlbH0gXHUyMDIyIFx1RDgzQ1x1REZDNiAke3RoaXMuc2VhcmNoUmVzdWx0LnRyb3BoaWVzfTwvc3Bhbj5cbiAgICAgICAgICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgICAgICAgICAgPGRpdiBjbGFzcz1cImZvcm0tcm93XCI+XG4gICAgICAgICAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJidG4tc2Vjb25kYXJ5XCIgZGF0YS12aXNpdC1pZD1cIiR7dGhpcy5zZWFyY2hSZXN1bHQucGxheWVySWR9XCI+VmlzaXQgM0QgQ2l0eTwvYnV0dG9uPlxuICAgICAgICAgICAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwiYnRuLWRhbmdlclwiIGRhdGEtYXR0YWNrLWlkPVwiJHt0aGlzLnNlYXJjaFJlc3VsdC5wbGF5ZXJJZH1cIj5BdHRhY2sgQ2l0eSBcdTI2OTRcdUZFMEY8L2J1dHRvbj5cbiAgICAgICAgICAgICAgICAgICAgPGJ1dHRvbiBjbGFzcz1cImJ0bi1zdWNjZXNzXCIgZGF0YS1zZW5kLXRvPVwiJHt0aGlzLnNlYXJjaFJlc3VsdC5wbGF5ZXJJZH1cIj5TZW5kIENvaW5zIFx1RDgzRVx1REU5OTwvYnV0dG9uPlxuICAgICAgICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICAgICAgPC9kaXY+YFxuICAgICAgICAgICAgICA6ICcnXG4gICAgICAgICAgfVxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cImNhcmQtZ3JpZFwiPlxuICAgICAgICAgICR7cGxheWVyc1xuICAgICAgICAgICAgLm1hcChcbiAgICAgICAgICAgICAgKHApID0+IGA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkXCI+XG4gICAgICAgICAgICA8ZGl2PlxuICAgICAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLWhlYWRcIj5cbiAgICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cIml0ZW0tY2FyZC10aXRsZVwiPiR7cC51c2VybmFtZX08L3NwYW4+XG4gICAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJpbnNwLWJhZGdlXCI+XHVEODNEXHVERkUyIExWICR7cC5sZXZlbH08L3NwYW4+XG4gICAgICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPklEOiA8c3Ryb25nPiR7cC5wbGF5ZXJJZH08L3N0cm9uZz4gJmJ1bGw7IFx1RDgzQ1x1REZDNiAke3AudHJvcGhpZXN9ICZidWxsOyBcdUQ4M0NcdURGREJcdUZFMEYgJHtwLmJ1aWxkaW5nQ291bnR9IEJ1aWxkaW5nczwvZGl2PlxuICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiZm9ybS1yb3dcIj5cbiAgICAgICAgICAgICAgPGJ1dHRvbiBjbGFzcz1cImJ0bi1zZWNvbmRhcnlcIiBzdHlsZT1cImZsZXg6MVwiIGRhdGEtdmlzaXQtaWQ9XCIke3AucGxheWVySWR9XCI+VmlzaXQ8L2J1dHRvbj5cbiAgICAgICAgICAgICAgPGJ1dHRvbiBjbGFzcz1cImJ0bi1kYW5nZXJcIiBzdHlsZT1cImZsZXg6MVwiIGRhdGEtYXR0YWNrLWlkPVwiJHtwLnBsYXllcklkfVwiPkF0dGFjazwvYnV0dG9uPlxuICAgICAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwiYnRuLXN1Y2Nlc3NcIiBzdHlsZT1cImZsZXg6MVwiIGRhdGEtc2VuZC10bz1cIiR7cC5wbGF5ZXJJZH1cIj5TZW5kIFx1RDgzRVx1REU5OTwvYnV0dG9uPlxuICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPC9kaXY+YFxuICAgICAgICAgICAgKVxuICAgICAgICAgICAgLmpvaW4oJycpfVxuICAgICAgICA8L2Rpdj5cbiAgICAgIGA7XG4gICAgfSBlbHNlIGlmICh0aGlzLnBsYXllcnNUYWIgPT09ICd0cmFuc2ZlcicpIHtcbiAgICAgIGNvbnRlbnRIdG1sID0gYFxuICAgICAgICA8ZGl2IGNsYXNzPVwicGFuZWwtYm94XCI+XG4gICAgICAgICAgPHN0cm9uZz5QbGF5ZXItdG8tUGxheWVyIENvaW4gVHJhbnNmZXI8L3N0cm9uZz5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPllvdXIgQmFsYW5jZTogPHN0cm9uZyBzdHlsZT1cImNvbG9yOiNmZGUwNDdcIj5cdUQ4M0VcdURFOTkgJHtNYXRoLmZsb29yKGFjYy5yZXNvdXJjZXMuY29pbnMpfSBDb2luczwvc3Ryb25nPiAmYnVsbDsgWW91ciBJRDogPHN0cm9uZz4ke2FjYy5wbGF5ZXJJZH08L3N0cm9uZz48L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZm9ybS1yb3dcIj5cbiAgICAgICAgICAgIDxpbnB1dCBpZD1cInR4LXJlY2lwaWVudC1pZFwiIGNsYXNzPVwidGV4dC1pbnB1dFwiIHBsYWNlaG9sZGVyPVwiRW50ZXIgUmVjaXBpZW50IFBsYXllciBJRCAoZS5nLiBNQy0xMDAyMDQpXCIgdmFsdWU9XCIke3RoaXMudHJhbnNmZXJUYXJnZXQ/LnBsYXllcklkID8/ICcnfVwiIC8+XG4gICAgICAgICAgICA8YnV0dG9uIGlkPVwidHgtbG9va3VwLWJ0blwiIGNsYXNzPVwiYnRuLXNlY29uZGFyeVwiPlZlcmlmeSBSZWNpcGllbnQ8L2J1dHRvbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICAke1xuICAgICAgICAgICAgdGhpcy50cmFuc2ZlclRhcmdldFxuICAgICAgICAgICAgICA/IGA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkXCIgc3R5bGU9XCJib3JkZXItY29sb3I6dmFyKC0tYWNjZW50LWdyZWVuKVwiPlxuICAgICAgICAgICAgICAgICAgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZC1oZWFkXCI+XG4gICAgICAgICAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwiaXRlbS1jYXJkLXRpdGxlXCI+VmVyaWZpZWQgUmVjaXBpZW50OiAke3RoaXMudHJhbnNmZXJUYXJnZXQudXNlcm5hbWV9PC9zcGFuPlxuICAgICAgICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cImluc3AtYmFkZ2VcIj4ke3RoaXMudHJhbnNmZXJUYXJnZXQucGxheWVySWR9IFx1MjAyMiBMViAke3RoaXMudHJhbnNmZXJUYXJnZXQubGV2ZWx9PC9zcGFuPlxuICAgICAgICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICAgICAgICA8ZGl2IGNsYXNzPVwiZm9ybS1yb3dcIj5cbiAgICAgICAgICAgICAgICAgICAgPGlucHV0IGlkPVwidHgtYW1vdW50XCIgY2xhc3M9XCJ0ZXh0LWlucHV0XCIgdHlwZT1cIm51bWJlclwiIG1pbj1cIjFcIiBzdGVwPVwiMVwiIHBsYWNlaG9sZGVyPVwiRW50ZXIgQ29pbnMgdG8gc2VuZFwiIHZhbHVlPVwiMTAwXCIgLz5cbiAgICAgICAgICAgICAgICAgICAgPGJ1dHRvbiBpZD1cInR4LWNvbmZpcm0tYnRuXCIgY2xhc3M9XCJidG4tc3VjY2Vzc1wiPkNvbmZpcm0gVHJhbnNmZXI8L2J1dHRvbj5cbiAgICAgICAgICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgICAgICAgIDwvZGl2PmBcbiAgICAgICAgICAgICAgOiAnPGRpdiBjbGFzcz1cIml0ZW0tY2FyZC1zdWJcIj5TdGVwIDE6IEVudGVyIGEgdmFsaWQgUGxheWVyIElEIGFuZCBjbGljayBWZXJpZnkgUmVjaXBpZW50IHRvIGNvbmZpcm0gdGhlaXIgcHJvZmlsZS48L2Rpdj4nXG4gICAgICAgICAgfVxuICAgICAgICA8L2Rpdj5cbiAgICAgIGA7XG4gICAgfSBlbHNlIHtcbiAgICAgIGNvbnRlbnRIdG1sID1cbiAgICAgICAgYWNjLnRyYW5zYWN0aW9ucy5sZW5ndGggPT09IDBcbiAgICAgICAgICA/ICc8ZGl2IGNsYXNzPVwicGFuZWwtYm94XCI+Tm8gY29pbiB0cmFuc2ZlcnMgcmVjb3JkZWQgeWV0LjwvZGl2PidcbiAgICAgICAgICA6IGA8ZGl2IGNsYXNzPVwicGFuZWwtYm94XCI+JHthY2MudHJhbnNhY3Rpb25zXG4gICAgICAgICAgICAgIC5tYXAoXG4gICAgICAgICAgICAgICAgKHQpID0+IGA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkXCI+XG4gICAgICAgICAgICAgICAgPGRpdiBjbGFzcz1cIml0ZW0tY2FyZC1oZWFkXCI+XG4gICAgICAgICAgICAgICAgICA8c3Ryb25nPiR7dC5pZH08L3N0cm9uZz5cbiAgICAgICAgICAgICAgICAgIDxzcGFuIHN0eWxlPVwiY29sb3I6I2ZkZTA0N1wiPlx1RDgzRVx1REU5OSAke3QuYW1vdW50fSBDb2luczwvc3Bhbj5cbiAgICAgICAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPkZyb20gPHN0cm9uZz4ke3QuZnJvbU5hbWV9ICgke3QuZnJvbUlkfSk8L3N0cm9uZz4gXHUyMTkyIFRvIDxzdHJvbmc+JHt0LnRvTmFtZX0gKCR7dC50b0lkfSk8L3N0cm9uZz48L2Rpdj5cbiAgICAgICAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPiR7bmV3IERhdGUodC50aW1lc3RhbXApLnRvTG9jYWxlU3RyaW5nKCl9PC9kaXY+XG4gICAgICAgICAgICAgIDwvZGl2PmBcbiAgICAgICAgICAgICAgKVxuICAgICAgICAgICAgICAuam9pbignJyl9PC9kaXY+YDtcbiAgICB9XG5cbiAgICB0aGlzLm1vZGFsQm9keS5pbm5lckhUTUwgPSB0YWJzSHRtbCArIGNvbnRlbnRIdG1sO1xuXG4gICAgdGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvckFsbDxIVE1MQnV0dG9uRWxlbWVudD4oJ1tkYXRhLXB0YWJdJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMucGxheWVyc1RhYiA9IGJ0bi5kYXRhc2V0LnB0YWIgYXMgdHlwZW9mIHRoaXMucGxheWVyc1RhYjtcbiAgICAgICAgdGhpcy5yZW5kZXJQbGF5ZXJzTW9kYWwoKTtcbiAgICAgIH0pO1xuICAgIH0pO1xuXG4gICAgdGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvcignI2J0bi1wbGF5ZXItc2VhcmNoJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgY29uc3QgdmFsID0gKHRoaXMubW9kYWxCb2R5LnF1ZXJ5U2VsZWN0b3IoJyNpbnB1dC1wbGF5ZXItc2VhcmNoJykgYXMgSFRNTElucHV0RWxlbWVudCkudmFsdWU7XG4gICAgICBjb25zdCByZXMgPSB0aGlzLmJhY2tlbmQuc2VhcmNoUGxheWVyQnlJZCh2YWwpO1xuICAgICAgaWYgKHJlcy5vayAmJiByZXMuZGF0YSkge1xuICAgICAgICB0aGlzLnNlYXJjaFJlc3VsdCA9IHJlcy5kYXRhO1xuICAgICAgICB0aGlzLnNlYXJjaEVycm9yID0gJyc7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLnNlYXJjaFJlc3VsdCA9IG51bGw7XG4gICAgICAgIHRoaXMuc2VhcmNoRXJyb3IgPSByZXMuZXJyb3IgPz8gJ1BsYXllciBub3QgZm91bmQuJztcbiAgICAgIH1cbiAgICAgIHRoaXMucmVuZGVyUGxheWVyc01vZGFsKCk7XG4gICAgfSk7XG5cbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yQWxsPEhUTUxCdXR0b25FbGVtZW50PignW2RhdGEtdmlzaXQtaWRdJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuY2xvc2VNb2RhbCgpO1xuICAgICAgICB0aGlzLmNiLm9uVmlzaXRDaXR5KGJ0bi5kYXRhc2V0LnZpc2l0SWQhKTtcbiAgICAgIH0pO1xuICAgIH0pO1xuXG4gICAgdGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvckFsbDxIVE1MQnV0dG9uRWxlbWVudD4oJ1tkYXRhLWF0dGFjay1pZF0nKS5mb3JFYWNoKChidG4pID0+IHtcbiAgICAgIGJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgY29uc3QgdG90YWwgPSBhY2MuYXJteS5pbmZhbnRyeSArIGFjYy5hcm15LnRhbmsgKyBhY2MuYXJteS5kcm9uZTtcbiAgICAgICAgaWYgKHRvdGFsIDw9IDApIHtcbiAgICAgICAgICB0aGlzLnRvYXN0KCdUcmFpbiB0cm9vcHMgaW4gQXJteSBiZWZvcmUgYXR0YWNraW5nIScsICd3YXJuJyk7XG4gICAgICAgICAgcmV0dXJuO1xuICAgICAgICB9XG4gICAgICAgIHRoaXMuY2xvc2VNb2RhbCgpO1xuICAgICAgICB0aGlzLmNiLm9uU3RhcnRCYXR0bGUoYnRuLmRhdGFzZXQuYXR0YWNrSWQhKTtcbiAgICAgIH0pO1xuICAgIH0pO1xuXG4gICAgdGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvckFsbDxIVE1MQnV0dG9uRWxlbWVudD4oJ1tkYXRhLXNlbmQtdG9dJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIGNvbnN0IHJlcyA9IHRoaXMuYmFja2VuZC5zZWFyY2hQbGF5ZXJCeUlkKGJ0bi5kYXRhc2V0LnNlbmRUbyEpO1xuICAgICAgICBpZiAocmVzLm9rICYmIHJlcy5kYXRhKSB7XG4gICAgICAgICAgdGhpcy50cmFuc2ZlclRhcmdldCA9IHJlcy5kYXRhO1xuICAgICAgICAgIHRoaXMucGxheWVyc1RhYiA9ICd0cmFuc2Zlcic7XG4gICAgICAgICAgdGhpcy5yZW5kZXJQbGF5ZXJzTW9kYWwoKTtcbiAgICAgICAgfVxuICAgICAgfSk7XG4gICAgfSk7XG5cbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yKCcjdHgtbG9va3VwLWJ0bicpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIGNvbnN0IGlkID0gKHRoaXMubW9kYWxCb2R5LnF1ZXJ5U2VsZWN0b3IoJyN0eC1yZWNpcGllbnQtaWQnKSBhcyBIVE1MSW5wdXRFbGVtZW50KS52YWx1ZTtcbiAgICAgIGNvbnN0IHJlcyA9IHRoaXMuYmFja2VuZC5zZWFyY2hQbGF5ZXJCeUlkKGlkKTtcbiAgICAgIGlmIChyZXMub2sgJiYgcmVzLmRhdGEpIHtcbiAgICAgICAgdGhpcy50cmFuc2ZlclRhcmdldCA9IHJlcy5kYXRhO1xuICAgICAgICB0aGlzLnRvYXN0KGBWZXJpZmllZCByZWNpcGllbnQ6ICR7cmVzLmRhdGEudXNlcm5hbWV9YCwgJ3N1Y2Nlc3MnKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMudHJhbnNmZXJUYXJnZXQgPSBudWxsO1xuICAgICAgICB0aGlzLnRvYXN0KHJlcy5lcnJvciA/PyAnUmVjaXBpZW50IG5vdCBmb3VuZC4nLCAnZXJyb3InKTtcbiAgICAgIH1cbiAgICAgIHRoaXMucmVuZGVyUGxheWVyc01vZGFsKCk7XG4gICAgfSk7XG5cbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yKCcjdHgtY29uZmlybS1idG4nKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBhc3luYyAoKSA9PiB7XG4gICAgICBpZiAoIXRoaXMudHJhbnNmZXJUYXJnZXQpIHJldHVybjtcbiAgICAgIGNvbnN0IGFtdCA9IE51bWJlcigodGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvcignI3R4LWFtb3VudCcpIGFzIEhUTUxJbnB1dEVsZW1lbnQpLnZhbHVlKTtcbiAgICAgIGNvbnN0IHR4S2V5ID0gYCR7YWNjLnBsYXllcklkfV8ke3RoaXMudHJhbnNmZXJUYXJnZXQucGxheWVySWR9XyR7YW10fV8ke0RhdGUubm93KCl9YDtcbiAgICAgIGNvbnN0IHJlcyA9IGF3YWl0IHRoaXMuYmFja2VuZC50cmFuc2ZlckNvaW5zKHRoaXMudHJhbnNmZXJUYXJnZXQucGxheWVySWQsIGFtdCwgdHhLZXkpO1xuICAgICAgaWYgKHJlcy5vayAmJiByZXMuZGF0YSkge1xuICAgICAgICB0aGlzLnNvdW5kLnBsYXlTZngoJ2NvaW5fdHJhbnNmZXInKTtcbiAgICAgICAgdGhpcy50b2FzdChgU2VudCBcdUQ4M0VcdURFOTkke3Jlcy5kYXRhLmFtb3VudH0gdG8gJHtyZXMuZGF0YS50b05hbWV9IWAsICdzdWNjZXNzJyk7XG4gICAgICAgIHRoaXMucGxheWVyc1RhYiA9ICdoaXN0b3J5JztcbiAgICAgICAgdGhpcy5yZW5kZXJQbGF5ZXJzTW9kYWwoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMudG9hc3QocmVzLmVycm9yID8/ICdUcmFuc2ZlciBmYWlsZWQuJywgJ2Vycm9yJyk7XG4gICAgICB9XG4gICAgfSk7XG4gIH1cblxuICBwcml2YXRlIHJlbmRlclByb2ZpbGVNb2RhbCgpOiB2b2lkIHtcbiAgICB0aGlzLm1vZGFsVGl0bGUudGV4dENvbnRlbnQgPSAnXHVEODNEXHVEQzY0IE1heW9yIFByb2ZpbGUgJiBBY2NvdW50cyc7XG4gICAgY29uc3QgYWNjID0gdGhpcy5iYWNrZW5kLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICBjb25zdCBsb2NhbEFjY3MgPSB0aGlzLmJhY2tlbmQuZ2V0QWxsTG9jYWxBY2NvdW50cygpO1xuICAgIGNvbnN0IHhwTmVlZCA9IGdldFhwRm9yTmV4dExldmVsKGFjYy5sZXZlbCk7XG5cbiAgICB0aGlzLm1vZGFsQm9keS5pbm5lckhUTUwgPSBgXG4gICAgICA8ZGl2IGNsYXNzPVwicGFuZWwtYm94XCI+XG4gICAgICAgIDxkaXYgY2xhc3M9XCJpdGVtLWNhcmQtaGVhZFwiPlxuICAgICAgICAgIDxkaXY+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLXRpdGxlXCI+JHthY2MudXNlcm5hbWV9PC9kaXY+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPlVuaXF1ZSBQbGF5ZXIgSUQ6IDxzdHJvbmcgc3R5bGU9XCJjb2xvcjojN2RkM2ZjXCI+JHthY2MucGxheWVySWR9PC9zdHJvbmc+PC9kaXY+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPHNwYW4gY2xhc3M9XCJsdmwtYmFkZ2VcIj5MZXZlbCAke2FjYy5sZXZlbH0gKCR7YWNjLnhwfS8ke3hwTmVlZH0gWFApPC9zcGFuPlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cInN0YXQtZ3JpZFwiPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJzdGF0LXRpbGVcIj48c3Ryb25nPiR7YWNjLmJ1aWxkaW5ncy5maWx0ZXIoKGIpID0+IGIudHlwZSAhPT0gJ3JvYWQnKS5sZW5ndGh9PC9zdHJvbmc+PHNwYW4+QnVpbGRpbmdzPC9zcGFuPjwvZGl2PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJzdGF0LXRpbGVcIj48c3Ryb25nPiR7YWNjLnRyb3BoaWVzfTwvc3Ryb25nPjxzcGFuPlRyb3BoaWVzPC9zcGFuPjwvZGl2PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJzdGF0LXRpbGVcIj48c3Ryb25nPiR7YWNjLmJhdHRsZXNXb259PC9zdHJvbmc+PHNwYW4+QmF0dGxlcyBXb248L3NwYW4+PC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInN0YXQtdGlsZVwiPjxzdHJvbmc+JHthY2MuYmF0dGxlc0xvc3R9PC9zdHJvbmc+PHNwYW4+QmF0dGxlcyBMb3N0PC9zcGFuPjwvZGl2PlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cImZvcm0tcm93XCI+XG4gICAgICAgICAgPGlucHV0IGlkPVwicHJvZi1yZW5hbWUtaW5wdXRcIiBjbGFzcz1cInRleHQtaW5wdXRcIiB2YWx1ZT1cIiR7YWNjLnVzZXJuYW1lfVwiIG1heGxlbmd0aD1cIjE4XCIgcGxhY2Vob2xkZXI9XCJNYXlvciBVc2VybmFtZVwiIC8+XG4gICAgICAgICAgPGJ1dHRvbiBpZD1cInByb2YtcmVuYW1lLWJ0blwiIGNsYXNzPVwiYnRuLXNlY29uZGFyeVwiPlVwZGF0ZSBOYW1lPC9idXR0b24+XG4gICAgICAgIDwvZGl2PlxuICAgICAgPC9kaXY+XG5cbiAgICAgIDxkaXYgY2xhc3M9XCJwYW5lbC1ib3hcIj5cbiAgICAgICAgPHN0cm9uZz5TaWduIFVwIE5ldyBDaXR5IEFjY291bnQ8L3N0cm9uZz5cbiAgICAgICAgPGRpdiBjbGFzcz1cImZvcm0tcm93XCI+XG4gICAgICAgICAgPGlucHV0IGlkPVwic2lnbnVwLW5hbWUtaW5wdXRcIiBjbGFzcz1cInRleHQtaW5wdXRcIiBwbGFjZWhvbGRlcj1cIk5ldyBNYXlvciBVc2VybmFtZVwiIG1heGxlbmd0aD1cIjE4XCIgLz5cbiAgICAgICAgICA8YnV0dG9uIGlkPVwiYnRuLXNpZ251cFwiIGNsYXNzPVwiYnRuLXN1Y2Nlc3NcIj5TaWduIFVwPC9idXR0b24+XG4gICAgICAgIDwvZGl2PlxuICAgICAgPC9kaXY+XG5cbiAgICAgIDxkaXYgY2xhc3M9XCJwYW5lbC1ib3hcIj5cbiAgICAgICAgPHN0cm9uZz5Mb2dpbiAvIFN3aXRjaCBTYXZlZCBBY2NvdW50ICgke2xvY2FsQWNjcy5sZW5ndGh9KTwvc3Ryb25nPlxuICAgICAgICA8ZGl2IGNsYXNzPVwiZm9ybS1yb3dcIj5cbiAgICAgICAgICA8aW5wdXQgaWQ9XCJsb2dpbi1pZC1pbnB1dFwiIGNsYXNzPVwidGV4dC1pbnB1dFwiIHBsYWNlaG9sZGVyPVwiRW50ZXIgUGxheWVyIElEIChlLmcuICR7YWNjLnBsYXllcklkfSlcIiAvPlxuICAgICAgICAgIDxidXR0b24gaWQ9XCJidG4tbG9naW5cIiBjbGFzcz1cImJ0bi1wcmltYXJ5XCI+TG9naW48L2J1dHRvbj5cbiAgICAgICAgICA8YnV0dG9uIGlkPVwiYnRuLWxvZ291dFwiIGNsYXNzPVwiYnRuLXNlY29uZGFyeVwiPkxvZ291dCB0byBUaXRsZTwvYnV0dG9uPlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cInRhYi1yb3dcIj5cbiAgICAgICAgICAke2xvY2FsQWNjc1xuICAgICAgICAgICAgLm1hcChcbiAgICAgICAgICAgICAgKGEpID0+IGA8YnV0dG9uIGNsYXNzPVwidGFiLWJ0biAke2EucGxheWVySWQgPT09IGFjYy5wbGF5ZXJJZCA/ICdhY3RpdmUnIDogJyd9XCIgZGF0YS1zd2l0Y2gtaWQ9XCIke2EucGxheWVySWR9XCI+XG4gICAgICAgICAgICAgICR7YS51c2VybmFtZX0gKCR7YS5wbGF5ZXJJZH0pXG4gICAgICAgICAgICA8L2J1dHRvbj5gXG4gICAgICAgICAgICApXG4gICAgICAgICAgICAuam9pbignJyl9XG4gICAgICAgIDwvZGl2PlxuICAgICAgPC9kaXY+XG4gICAgYDtcblxuICAgIHRoaXMubW9kYWxCb2R5LnF1ZXJ5U2VsZWN0b3IoJyNwcm9mLXJlbmFtZS1idG4nKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBhc3luYyAoKSA9PiB7XG4gICAgICBjb25zdCB2YWwgPSAodGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvcignI3Byb2YtcmVuYW1lLWlucHV0JykgYXMgSFRNTElucHV0RWxlbWVudCkudmFsdWU7XG4gICAgICBjb25zdCByID0gYXdhaXQgdGhpcy5iYWNrZW5kLnVwZGF0ZVVzZXJuYW1lKHZhbCk7XG4gICAgICB0aGlzLnRvYXN0KHIub2sgPyAnVXNlcm5hbWUgdXBkYXRlZCEnIDogci5lcnJvciA/PyAnRXJyb3InLCByLm9rID8gJ3N1Y2Nlc3MnIDogJ2Vycm9yJyk7XG4gICAgfSk7XG5cbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yKCcjYnRuLXNpZ251cCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIGFzeW5jICgpID0+IHtcbiAgICAgIGNvbnN0IHZhbCA9ICh0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yKCcjc2lnbnVwLW5hbWUtaW5wdXQnKSBhcyBIVE1MSW5wdXRFbGVtZW50KS52YWx1ZTtcbiAgICAgIGNvbnN0IHIgPSBhd2FpdCB0aGlzLmJhY2tlbmQuc2lnblVwKHZhbCk7XG4gICAgICBpZiAoci5vayAmJiByLmRhdGEpIHtcbiAgICAgICAgdGhpcy5zb3VuZC5wbGF5U2Z4KCd1cGdyYWRlJyk7XG4gICAgICAgIHRoaXMudG9hc3QoYENyZWF0ZWQgYWNjb3VudCAke3IuZGF0YS51c2VybmFtZX0gKCR7ci5kYXRhLnBsYXllcklkfSkhYCwgJ3N1Y2Nlc3MnKTtcbiAgICAgICAgdGhpcy5jYi5vblJldHVybkhvbWUoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMudG9hc3Qoci5lcnJvciA/PyAnU2lnbiBVcCBmYWlsZWQuJywgJ2Vycm9yJyk7XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yKCcjYnRuLWxvZ2luJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgYXN5bmMgKCkgPT4ge1xuICAgICAgY29uc3QgaWQgPSAodGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvcignI2xvZ2luLWlkLWlucHV0JykgYXMgSFRNTElucHV0RWxlbWVudCkudmFsdWU7XG4gICAgICBjb25zdCByID0gYXdhaXQgdGhpcy5iYWNrZW5kLmxvZ2luQnlQbGF5ZXJJZChpZCk7XG4gICAgICBpZiAoci5vayAmJiByLmRhdGEpIHtcbiAgICAgICAgdGhpcy50b2FzdChgTG9nZ2VkIGluIGFzICR7ci5kYXRhLnVzZXJuYW1lfSFgLCAnc3VjY2VzcycpO1xuICAgICAgICB0aGlzLmNiLm9uUmV0dXJuSG9tZSgpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy50b2FzdChyLmVycm9yID8/ICdMb2dpbiBmYWlsZWQuJywgJ2Vycm9yJyk7XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yKCcjYnRuLWxvZ291dCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuc2hvd1RpdGxlKHRoaXMuYmFja2VuZC5nZXRBY3RpdmVBY2NvdW50KCkpO1xuICAgIH0pO1xuXG4gICAgdGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvckFsbDxIVE1MQnV0dG9uRWxlbWVudD4oJ1tkYXRhLXN3aXRjaC1pZF0nKS5mb3JFYWNoKChidG4pID0+IHtcbiAgICAgIGJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIGFzeW5jICgpID0+IHtcbiAgICAgICAgY29uc3QgciA9IGF3YWl0IHRoaXMuYmFja2VuZC5sb2dpbkJ5UGxheWVySWQoYnRuLmRhdGFzZXQuc3dpdGNoSWQhKTtcbiAgICAgICAgaWYgKHIub2sgJiYgci5kYXRhKSB7XG4gICAgICAgICAgdGhpcy50b2FzdChgU3dpdGNoZWQgdG8gJHtyLmRhdGEudXNlcm5hbWV9YCwgJ3N1Y2Nlc3MnKTtcbiAgICAgICAgICB0aGlzLmNiLm9uUmV0dXJuSG9tZSgpO1xuICAgICAgICB9XG4gICAgICB9KTtcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyU2V0dGluZ3NNb2RhbCgpOiB2b2lkIHtcbiAgICB0aGlzLm1vZGFsVGl0bGUudGV4dENvbnRlbnQgPSAnXHUyNjk5XHVGRTBGIFNldHRpbmdzJztcbiAgICBjb25zdCBzID0gdGhpcy5iYWNrZW5kLmdldEFjdGl2ZUFjY291bnQoKS5zZXR0aW5ncztcblxuICAgIHRoaXMubW9kYWxCb2R5LmlubmVySFRNTCA9IGBcbiAgICAgIDxkaXYgY2xhc3M9XCJwYW5lbC1ib3hcIj5cbiAgICAgICAgPGxhYmVsIGNsYXNzPVwiZm9ybS1yb3dcIj5cbiAgICAgICAgICA8c3BhbiBzdHlsZT1cIm1pbi13aWR0aDoxNTBweFwiPkdyYXBoaWNzIFF1YWxpdHk8L3NwYW4+XG4gICAgICAgICAgPHNlbGVjdCBpZD1cInNldC1nZnhcIiBjbGFzcz1cInNlbGVjdC1pbnB1dFwiPlxuICAgICAgICAgICAgPG9wdGlvbiB2YWx1ZT1cImxvd1wiICR7cy5ncmFwaGljc1F1YWxpdHkgPT09ICdsb3cnID8gJ3NlbGVjdGVkJyA6ICcnfT5Mb3cgKEJhdHRlcnkgU2F2ZXIpPC9vcHRpb24+XG4gICAgICAgICAgICA8b3B0aW9uIHZhbHVlPVwibWVkaXVtXCIgJHtzLmdyYXBoaWNzUXVhbGl0eSA9PT0gJ21lZGl1bScgPyAnc2VsZWN0ZWQnIDogJyd9Pk1lZGl1bSAoQmFsYW5jZWQpPC9vcHRpb24+XG4gICAgICAgICAgICA8b3B0aW9uIHZhbHVlPVwiaGlnaFwiICR7cy5ncmFwaGljc1F1YWxpdHkgPT09ICdoaWdoJyA/ICdzZWxlY3RlZCcgOiAnJ30+SGlnaCAoU2hhZG93cyArIENyaXNwKTwvb3B0aW9uPlxuICAgICAgICAgIDwvc2VsZWN0PlxuICAgICAgICA8L2xhYmVsPlxuICAgICAgICA8bGFiZWwgY2xhc3M9XCJmb3JtLXJvd1wiPlxuICAgICAgICAgIDxzcGFuIHN0eWxlPVwibWluLXdpZHRoOjE1MHB4XCI+TXVzaWMgVm9sdW1lICgke01hdGgucm91bmQocy5tdXNpY1ZvbHVtZSAqIDEwMCl9JSk8L3NwYW4+XG4gICAgICAgICAgPGlucHV0IGlkPVwic2V0LWJnbVwiIHR5cGU9XCJyYW5nZVwiIG1pbj1cIjBcIiBtYXg9XCIxXCIgc3RlcD1cIjAuMDVcIiB2YWx1ZT1cIiR7cy5tdXNpY1ZvbHVtZX1cIiBzdHlsZT1cImZsZXg6MVwiIC8+XG4gICAgICAgIDwvbGFiZWw+XG4gICAgICAgIDxsYWJlbCBjbGFzcz1cImZvcm0tcm93XCI+XG4gICAgICAgICAgPHNwYW4gc3R5bGU9XCJtaW4td2lkdGg6MTUwcHhcIj5TRlggVm9sdW1lICgke01hdGgucm91bmQocy5zZnhWb2x1bWUgKiAxMDApfSUpPC9zcGFuPlxuICAgICAgICAgIDxpbnB1dCBpZD1cInNldC1zZnhcIiB0eXBlPVwicmFuZ2VcIiBtaW49XCIwXCIgbWF4PVwiMVwiIHN0ZXA9XCIwLjA1XCIgdmFsdWU9XCIke3Muc2Z4Vm9sdW1lfVwiIHN0eWxlPVwiZmxleDoxXCIgLz5cbiAgICAgICAgPC9sYWJlbD5cbiAgICAgICAgPGxhYmVsIGNsYXNzPVwiZm9ybS1yb3dcIj5cbiAgICAgICAgICA8c3BhbiBzdHlsZT1cIm1pbi13aWR0aDoxNTBweFwiPkNhbWVyYSBTZW5zaXRpdml0eSAoJHtzLmNhbWVyYVNlbnNpdGl2aXR5LnRvRml4ZWQoMSl9XHUwMEQ3KTwvc3Bhbj5cbiAgICAgICAgICA8aW5wdXQgaWQ9XCJzZXQtY2FtXCIgdHlwZT1cInJhbmdlXCIgbWluPVwiMC41XCIgbWF4PVwiMi4wXCIgc3RlcD1cIjAuMVwiIHZhbHVlPVwiJHtzLmNhbWVyYVNlbnNpdGl2aXR5fVwiIHN0eWxlPVwiZmxleDoxXCIgLz5cbiAgICAgICAgPC9sYWJlbD5cbiAgICAgICAgPGxhYmVsIGNsYXNzPVwiZm9ybS1yb3dcIj5cbiAgICAgICAgICA8c3BhbiBzdHlsZT1cIm1pbi13aWR0aDoxNTBweFwiPkxhbmd1YWdlPC9zcGFuPlxuICAgICAgICAgIDxzZWxlY3QgaWQ9XCJzZXQtbGFuZ1wiIGNsYXNzPVwic2VsZWN0LWlucHV0XCI+XG4gICAgICAgICAgICA8b3B0aW9uIHZhbHVlPVwiZW5cIiBzZWxlY3RlZD5FbmdsaXNoIChFTik8L29wdGlvbj5cbiAgICAgICAgICA8L3NlbGVjdD5cbiAgICAgICAgPC9sYWJlbD5cbiAgICAgIDwvZGl2PlxuICAgICAgPGRpdiBjbGFzcz1cInBhbmVsLWJveFwiPlxuICAgICAgICA8c3Ryb25nPkJhY2tlbmQgJmFtcDsgQXV0by1TYXZlIFN0YXR1czwvc3Ryb25nPlxuICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPiR7dGhpcy5iYWNrZW5kLmJhY2tlbmRNb2RlfS4gQWxsIGNpdHkgYnVpbGRpbmdzLCByZXNvdXJjZXMsIGFjY291bnRzLCBtaXNzaW9ucywgYW5kIHRyYW5zYWN0aW9ucyBhdXRvLXNhdmUgcGVyc2lzdGVudGx5LjwvZGl2PlxuICAgICAgPC9kaXY+XG4gICAgYDtcblxuICAgIHRoaXMubW9kYWxCb2R5LnF1ZXJ5U2VsZWN0b3IoJyNzZXQtZ2Z4Jyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NoYW5nZScsIGFzeW5jIChlKSA9PiB7XG4gICAgICBhd2FpdCB0aGlzLmJhY2tlbmQudXBkYXRlU2V0dGluZ3MoeyBncmFwaGljc1F1YWxpdHk6IChlLnRhcmdldCBhcyBIVE1MU2VsZWN0RWxlbWVudCkudmFsdWUgYXMgJ2xvdycgfCAnbWVkaXVtJyB8ICdoaWdoJyB9KTtcbiAgICAgIHRoaXMuY2Iub25TZXR0aW5nc0NoYW5nZWQoKTtcbiAgICB9KTtcbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yKCcjc2V0LWJnbScpPy5hZGRFdmVudExpc3RlbmVyKCdpbnB1dCcsIGFzeW5jIChlKSA9PiB7XG4gICAgICBhd2FpdCB0aGlzLmJhY2tlbmQudXBkYXRlU2V0dGluZ3MoeyBtdXNpY1ZvbHVtZTogTnVtYmVyKChlLnRhcmdldCBhcyBIVE1MSW5wdXRFbGVtZW50KS52YWx1ZSkgfSk7XG4gICAgICB0aGlzLmNiLm9uU2V0dGluZ3NDaGFuZ2VkKCk7XG4gICAgfSk7XG4gICAgdGhpcy5tb2RhbEJvZHkucXVlcnlTZWxlY3RvcignI3NldC1zZngnKT8uYWRkRXZlbnRMaXN0ZW5lcignaW5wdXQnLCBhc3luYyAoZSkgPT4ge1xuICAgICAgYXdhaXQgdGhpcy5iYWNrZW5kLnVwZGF0ZVNldHRpbmdzKHsgc2Z4Vm9sdW1lOiBOdW1iZXIoKGUudGFyZ2V0IGFzIEhUTUxJbnB1dEVsZW1lbnQpLnZhbHVlKSB9KTtcbiAgICAgIHRoaXMuY2Iub25TZXR0aW5nc0NoYW5nZWQoKTtcbiAgICB9KTtcbiAgICB0aGlzLm1vZGFsQm9keS5xdWVyeVNlbGVjdG9yKCcjc2V0LWNhbScpPy5hZGRFdmVudExpc3RlbmVyKCdpbnB1dCcsIGFzeW5jIChlKSA9PiB7XG4gICAgICBhd2FpdCB0aGlzLmJhY2tlbmQudXBkYXRlU2V0dGluZ3MoeyBjYW1lcmFTZW5zaXRpdml0eTogTnVtYmVyKChlLnRhcmdldCBhcyBIVE1MSW5wdXRFbGVtZW50KS52YWx1ZSkgfSk7XG4gICAgICB0aGlzLmNiLm9uU2V0dGluZ3NDaGFuZ2VkKCk7XG4gICAgfSk7XG4gIH1cblxuICBwcml2YXRlIHJlbmRlck5vdGlmaWNhdGlvbnNNb2RhbCgpOiB2b2lkIHtcbiAgICB0aGlzLm1vZGFsVGl0bGUudGV4dENvbnRlbnQgPSAnXHVEODNEXHVERDE0IENpdHkgTm90aWZpY2F0aW9ucyc7XG4gICAgY29uc3QgYWNjID0gdGhpcy5iYWNrZW5kLmdldEFjdGl2ZUFjY291bnQoKTtcbiAgICB0aGlzLm1vZGFsQm9keS5pbm5lckhUTUwgPVxuICAgICAgYWNjLm5vdGlmaWNhdGlvbnMubGVuZ3RoID09PSAwXG4gICAgICAgID8gJzxkaXYgY2xhc3M9XCJwYW5lbC1ib3hcIj5ObyBub3RpZmljYXRpb25zIHlldC48L2Rpdj4nXG4gICAgICAgIDogYDxkaXYgY2xhc3M9XCJwYW5lbC1ib3hcIj4ke2FjYy5ub3RpZmljYXRpb25zXG4gICAgICAgICAgICAubWFwKFxuICAgICAgICAgICAgICAobikgPT4gYDxkaXYgY2xhc3M9XCJpdGVtLWNhcmRcIj5cbiAgICAgICAgICAgIDxkaXY+JHtuLnRleHR9PC9kaXY+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbS1jYXJkLXN1YlwiPiR7bmV3IERhdGUobi50aW1lc3RhbXApLnRvTG9jYWxlVGltZVN0cmluZygpfTwvZGl2PlxuICAgICAgICAgIDwvZGl2PmBcbiAgICAgICAgICAgIClcbiAgICAgICAgICAgIC5qb2luKCcnKX08L2Rpdj5gO1xuICB9XG59XG4iLCAiaW1wb3J0IHsgQlVJTERJTkdTLCBHUklEX1NJWkUsIFRJTEVfU0laRSB9IGZyb20gJy4uL2RhdGEvY2F0YWxvZyc7XG5pbXBvcnQgdHlwZSB7IFBsYWNlZEJ1aWxkaW5nLCBVbml0VHlwZUlkIH0gZnJvbSAnLi4vdHlwZXMnO1xuXG5leHBvcnQgaW50ZXJmYWNlIE1pbmltYXBVbml0RG90IHtcbiAgeDogbnVtYmVyO1xuICB6OiBudW1iZXI7XG4gIHVuaXRUeXBlOiBVbml0VHlwZUlkO1xufVxuXG5leHBvcnQgY2xhc3MgTWluaW1hcCB7XG4gIHByaXZhdGUgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQ7XG4gIHByaXZhdGUgb25QYW46IChneDogbnVtYmVyLCBnejogbnVtYmVyKSA9PiB2b2lkO1xuXG4gIGNvbnN0cnVjdG9yKHByaXZhdGUgY2FudmFzOiBIVE1MQ2FudmFzRWxlbWVudCwgb25QYW46IChneDogbnVtYmVyLCBnejogbnVtYmVyKSA9PiB2b2lkKSB7XG4gICAgY29uc3QgY3R4ID0gY2FudmFzLmdldENvbnRleHQoJzJkJyk7XG4gICAgaWYgKCFjdHgpIHRocm93IG5ldyBFcnJvcignTWluaW1hcCAyRCBjb250ZXh0IHVuYXZhaWxhYmxlJyk7XG4gICAgdGhpcy5jdHggPSBjdHg7XG4gICAgdGhpcy5vblBhbiA9IG9uUGFuO1xuXG4gICAgY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgKGUpID0+IHtcbiAgICAgIGNvbnN0IHJlY3QgPSBjYW52YXMuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7XG4gICAgICBjb25zdCBueCA9IChlLmNsaWVudFggLSByZWN0LmxlZnQpIC8gcmVjdC53aWR0aDtcbiAgICAgIGNvbnN0IG56ID0gKGUuY2xpZW50WSAtIHJlY3QudG9wKSAvIHJlY3QuaGVpZ2h0O1xuICAgICAgY29uc3QgZ3ggPSBNYXRoLm1heCgwLCBNYXRoLm1pbihHUklEX1NJWkUgLSAxLCBNYXRoLmZsb29yKG54ICogR1JJRF9TSVpFKSkpO1xuICAgICAgY29uc3QgZ3ogPSBNYXRoLm1heCgwLCBNYXRoLm1pbihHUklEX1NJWkUgLSAxLCBNYXRoLmZsb29yKG56ICogR1JJRF9TSVpFKSkpO1xuICAgICAgdGhpcy5vblBhbihneCwgZ3opO1xuICAgIH0pO1xuICB9XG5cbiAgcmVuZGVyKFxuICAgIGJ1aWxkaW5nczogUGxhY2VkQnVpbGRpbmdbXSxcbiAgICBzb2xkaWVyczogTWluaW1hcFVuaXREb3RbXSxcbiAgICBiYXR0bGVBY3RpdmU6IGJvb2xlYW4sXG4gICAgY2FtZXJhVGFyZ2V0OiB7IHg6IG51bWJlcjsgejogbnVtYmVyIH1cbiAgKTogdm9pZCB7XG4gICAgY29uc3QgdyA9IHRoaXMuY2FudmFzLndpZHRoO1xuICAgIGNvbnN0IGggPSB0aGlzLmNhbnZhcy5oZWlnaHQ7XG4gICAgY29uc3QgY2VsbCA9IHcgLyBHUklEX1NJWkU7XG4gICAgY29uc3QgY3R4ID0gdGhpcy5jdHg7XG5cbiAgICAvLyBCYWNrZ3JvdW5kIGdyYXNzXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjMjU0YTMyJztcbiAgICBjdHguZmlsbFJlY3QoMCwgMCwgdywgaCk7XG5cbiAgICAvLyBTdWJ0bGUgZ3JpZFxuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDI1NSwyNTUsMjU1LDAuMDYpJztcbiAgICBjdHgubGluZVdpZHRoID0gMTtcbiAgICBmb3IgKGxldCBpID0gMTsgaSA8IEdSSURfU0laRTsgaSsrKSB7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKGkgKiBjZWxsLCAwKTtcbiAgICAgIGN0eC5saW5lVG8oaSAqIGNlbGwsIGgpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4Lm1vdmVUbygwLCBpICogY2VsbCk7XG4gICAgICBjdHgubGluZVRvKHcsIGkgKiBjZWxsKTtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICB9XG5cbiAgICAvLyBSaXZlciBzdHJpcCBvbiByaWdodCBib3JkZXJcbiAgICBjdHguZmlsbFN0eWxlID0gJyMxZTdmYjgnO1xuICAgIGN0eC5maWxsUmVjdCh3IC0gNSwgMCwgNSwgaCk7XG5cbiAgICAvLyBCdWlsZGluZ3NcbiAgICBmb3IgKGNvbnN0IGIgb2YgYnVpbGRpbmdzKSB7XG4gICAgICBpZiAoYi5ocCA8PSAwKSBjb250aW51ZTtcbiAgICAgIGNvbnN0IGRlZiA9IEJVSUxESU5HU1tiLnR5cGVdO1xuICAgICAgY29uc3Qgc2l6ZSA9IGRlZi5mb290cHJpbnQgKiBjZWxsO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IGRlZi5jb2xvckhleDtcbiAgICAgIGN0eC5maWxsUmVjdChiLmd4ICogY2VsbCArIDEsIGIuZ3ogKiBjZWxsICsgMSwgc2l6ZSAtIDIsIHNpemUgLSAyKTtcblxuICAgICAgLy8gT2JqZWN0aXZlIHN0YXIgb24gQ2l0eSBIYWxsXG4gICAgICBpZiAoYi50eXBlID09PSAnY2l0eV9oYWxsJykge1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSAnI2ZmZmZmZic7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAxLjU7XG4gICAgICAgIGN0eC5zdHJva2VSZWN0KGIuZ3ggKiBjZWxsICsgMS41LCBiLmd6ICogY2VsbCArIDEuNSwgc2l6ZSAtIDMsIHNpemUgLSAzKTtcbiAgICAgIH1cbiAgICAgIC8vIERlZmVuc2UgdG93ZXIgcmluZyBkdXJpbmcgYmF0dGxlXG4gICAgICBpZiAoYmF0dGxlQWN0aXZlICYmIGIudHlwZSA9PT0gJ2RlZmVuc2VfdG93ZXInKSB7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDIzOSwgNjgsIDY4LCAwLjQ1KSc7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAxO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoKGIuZ3ggKyAwLjUpICogY2VsbCwgKGIuZ3ogKyAwLjUpICogY2VsbCwgY2VsbCAqIDIuNCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gUmVhbC10aW1lIG1vdmluZyBzb2xkaWVycyBvbiBtaW5pbWFwXG4gICAgY29uc3Qgd29ybGRTcGFuID0gR1JJRF9TSVpFICogVElMRV9TSVpFO1xuICAgIGZvciAoY29uc3QgcyBvZiBzb2xkaWVycykge1xuICAgICAgY29uc3QgbXggPSAoKHMueCArIHdvcmxkU3BhbiAqIDAuNSkgLyB3b3JsZFNwYW4pICogdztcbiAgICAgIGNvbnN0IG16ID0gKChzLnogKyB3b3JsZFNwYW4gKiAwLjUpIC8gd29ybGRTcGFuKSAqIGg7XG4gICAgICBjdHguZmlsbFN0eWxlID0gcy51bml0VHlwZSA9PT0gJ2Ryb25lJyA/ICcjMzhiZGY4JyA6IHMudW5pdFR5cGUgPT09ICd0YW5rJyA/ICcjZmJiZjI0JyA6ICcjZmZmZmZmJztcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMobXgsIG16LCBzLnVuaXRUeXBlID09PSAndGFuaycgPyAzLjUgOiAyLjYsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzBmMTcyYSc7XG4gICAgICBjdHgubGluZVdpZHRoID0gMC44O1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgIH1cblxuICAgIC8vIENhbWVyYSB2aWV3cG9ydCBpbmRpY2F0b3JcbiAgICBjb25zdCBjeCA9ICgoY2FtZXJhVGFyZ2V0LnggKyB3b3JsZFNwYW4gKiAwLjUpIC8gd29ybGRTcGFuKSAqIHc7XG4gICAgY29uc3QgY3ogPSAoKGNhbWVyYVRhcmdldC56ICsgd29ybGRTcGFuICogMC41KSAvIHdvcmxkU3BhbikgKiBoO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuNzUpJztcbiAgICBjdHgubGluZVdpZHRoID0gMS4yO1xuICAgIGN0eC5zdHJva2VSZWN0KGN4IC0gMTIsIGN6IC0gMTAsIDI0LCAyMCk7XG4gIH1cbn1cbiIsICJpbXBvcnQgKiBhcyBUSFJFRSBmcm9tICd0aHJlZSc7XG5pbXBvcnQgeyBPcmJpdENvbnRyb2xzIH0gZnJvbSAndGhyZWUvYWRkb25zL2NvbnRyb2xzL09yYml0Q29udHJvbHMuanMnO1xuaW1wb3J0IHsgR0xURkxvYWRlciB9IGZyb20gJ3RocmVlL2FkZG9ucy9sb2FkZXJzL0dMVEZMb2FkZXIuanMnO1xuaW1wb3J0IHsgQlVJTERJTkdTLCBHUklEX1NJWkUsIExBTkRfWk9ORVMsIFRJTEVfU0laRSB9IGZyb20gJy4uL2RhdGEvY2F0YWxvZyc7XG5pbXBvcnQgdHlwZSB7IEJ1aWxkaW5nVHlwZUlkLCBHYW1lU2V0dGluZ3MsIFBsYWNlZEJ1aWxkaW5nLCBVbml0VHlwZUlkIH0gZnJvbSAnLi4vdHlwZXMnO1xuaW1wb3J0IHsgd2FybXVwU2hhZGVycyB9IGZyb20gJy4vc2hhZGVyV2FybXVwJztcblxuZXhwb3J0IGludGVyZmFjZSBBY3RpdmVTb2xkaWVyVmlzdWFsIHtcbiAgaWQ6IHN0cmluZztcbiAgdW5pdFR5cGU6IFVuaXRUeXBlSWQ7XG4gIGdyb3VwOiBUSFJFRS5Hcm91cDtcbiAgeDogbnVtYmVyO1xuICB6OiBudW1iZXI7XG4gIGhwOiBudW1iZXI7XG4gIG1heEhwOiBudW1iZXI7XG4gIGJvYlBoYXNlOiBudW1iZXI7XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgUHJvamVjdGlsZVZpc3VhbCB7XG4gIG1lc2g6IFRIUkVFLk1lc2g7XG4gIGFjdGl2ZTogYm9vbGVhbjtcbiAgc3RhcnRYOiBudW1iZXI7XG4gIHN0YXJ0WTogbnVtYmVyO1xuICBzdGFydFo6IG51bWJlcjtcbiAgZW5kWDogbnVtYmVyO1xuICBlbmRZOiBudW1iZXI7XG4gIGVuZFo6IG51bWJlcjtcbiAgdDogbnVtYmVyO1xuICBkdXJhdGlvbjogbnVtYmVyO1xuICBjb2xvcjogbnVtYmVyO1xufVxuXG5pbnRlcmZhY2UgUGFydGljbGUge1xuICBtZXNoOiBUSFJFRS5NZXNoO1xuICBhY3RpdmU6IGJvb2xlYW47XG4gIHZ4OiBudW1iZXI7XG4gIHZ5OiBudW1iZXI7XG4gIHZ6OiBudW1iZXI7XG4gIGxpZmU6IG51bWJlcjtcbiAgbWF4TGlmZTogbnVtYmVyO1xufVxuXG5leHBvcnQgY2xhc3MgQ2l0eVNjZW5lIHtcbiAgcHVibGljIHJlYWRvbmx5IHJlbmRlcmVyOiBUSFJFRS5XZWJHTFJlbmRlcmVyO1xuICBwdWJsaWMgcmVhZG9ubHkgc2NlbmU6IFRIUkVFLlNjZW5lO1xuICBwdWJsaWMgcmVhZG9ubHkgY2FtZXJhOiBUSFJFRS5QZXJzcGVjdGl2ZUNhbWVyYTtcbiAgcHVibGljIHJlYWRvbmx5IGNvbnRyb2xzOiBPcmJpdENvbnRyb2xzO1xuXG4gIHByaXZhdGUgYnVpbGRpbmdQcm90b3R5cGVzID0gbmV3IE1hcDxzdHJpbmcsIFRIUkVFLk9iamVjdDNEPigpO1xuICBwcml2YXRlIHVuaXRQcm90b3R5cGVzID0gbmV3IE1hcDxzdHJpbmcsIFRIUkVFLk9iamVjdDNEPigpO1xuICBwcml2YXRlIGVudlByb3RvdHlwZXMgPSBuZXcgTWFwPHN0cmluZywgVEhSRUUuT2JqZWN0M0Q+KCk7XG5cbiAgcHJpdmF0ZSBjaXR5R3JvdXAgPSBuZXcgVEhSRUUuR3JvdXAoKTtcbiAgcHJpdmF0ZSB6b25lT3ZlcmxheUdyb3VwID0gbmV3IFRIUkVFLkdyb3VwKCk7XG4gIHByaXZhdGUgZGVwbG95UmluZ0dyb3VwID0gbmV3IFRIUkVFLkdyb3VwKCk7XG4gIHByaXZhdGUgdW5pdEdyb3VwID0gbmV3IFRIUkVFLkdyb3VwKCk7XG4gIHByaXZhdGUgZW52R3JvdXAgPSBuZXcgVEhSRUUuR3JvdXAoKTtcbiAgcHJpdmF0ZSB2ZnhHcm91cCA9IG5ldyBUSFJFRS5Hcm91cCgpO1xuXG4gIHByaXZhdGUgYnVpbGRpbmdNZXNoZXMgPSBuZXcgTWFwPHN0cmluZywgeyBncm91cDogVEhSRUUuR3JvdXA7IGRhdGE6IFBsYWNlZEJ1aWxkaW5nOyBpc0NvbnN0cnVjdGluZzogYm9vbGVhbiB9PigpO1xuICBwcml2YXRlIGJvYXRzOiBBcnJheTx7IG9iajogVEhSRUUuT2JqZWN0M0Q7IHo6IG51bWJlcjsgc3BlZWQ6IG51bWJlcjsgZGlyOiBudW1iZXIgfT4gPSBbXTtcblxuICBwcml2YXRlIHdhdGVyVW5pZm9ybXMgPSB7IHVUaW1lOiB7IHZhbHVlOiAwIH0gfTtcbiAgcHJpdmF0ZSBrZXlMaWdodCE6IFRIUkVFLkRpcmVjdGlvbmFsTGlnaHQ7XG4gIHByaXZhdGUgZ3JvdW5kUGxhbmUhOiBUSFJFRS5NZXNoO1xuICBwcml2YXRlIHJvYWRUZXghOiBUSFJFRS5UZXh0dXJlO1xuICBwcml2YXRlIGdyYXNzVGV4ITogVEhSRUUuVGV4dHVyZTtcblxuICAvLyBQbGFjZW1lbnQgZ2hvc3RcbiAgcHJpdmF0ZSBnaG9zdEdyb3VwID0gbmV3IFRIUkVFLkdyb3VwKCk7XG4gIHByaXZhdGUgZ2hvc3RNYXRWYWxpZCA9IG5ldyBUSFJFRS5NZXNoQmFzaWNNYXRlcmlhbCh7IGNvbG9yOiAweDIyYzU1ZSwgdHJhbnNwYXJlbnQ6IHRydWUsIG9wYWNpdHk6IDAuNDgsIGRlcHRoV3JpdGU6IGZhbHNlIH0pO1xuICBwcml2YXRlIGdob3N0TWF0SW52YWxpZCA9IG5ldyBUSFJFRS5NZXNoQmFzaWNNYXRlcmlhbCh7IGNvbG9yOiAweGVmNDQ0NCwgdHJhbnNwYXJlbnQ6IHRydWUsIG9wYWNpdHk6IDAuNDgsIGRlcHRoV3JpdGU6IGZhbHNlIH0pO1xuICBwcml2YXRlIGdob3N0VHlwZTogQnVpbGRpbmdUeXBlSWQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBnaG9zdFJvdGF0aW9uID0gMDtcbiAgcHJpdmF0ZSBnaG9zdEdyaWRYID0gNztcbiAgcHJpdmF0ZSBnaG9zdEdyaWRaID0gNztcblxuICAvLyBTZWxlY3Rpb24gcmluZ1xuICBwcml2YXRlIHNlbGVjdGlvblJpbmc6IFRIUkVFLk1lc2g7XG5cbiAgLy8gUG9vbGVkIHBhcnRpY2xlcyAmIHByb2plY3RpbGVzXG4gIHByaXZhdGUgcGFydGljbGVzOiBQYXJ0aWNsZVtdID0gW107XG4gIHByaXZhdGUgcHJvamVjdGlsZXM6IFByb2plY3RpbGVWaXN1YWxbXSA9IFtdO1xuXG4gIC8vIFJheWNhc3RpbmdcbiAgcHJpdmF0ZSByYXljYXN0ZXIgPSBuZXcgVEhSRUUuUmF5Y2FzdGVyKCk7XG4gIHByaXZhdGUgcG9pbnRlck5kYyA9IG5ldyBUSFJFRS5WZWN0b3IyKCk7XG4gIHByaXZhdGUgcG9pbnRlckRvd25Qb3MgPSB7IHg6IDAsIHk6IDAgfTtcbiAgcHJpdmF0ZSBwb2ludGVyTW92ZWQgPSBmYWxzZTtcblxuICAvLyBDYWxsYmFja3NcbiAgcHVibGljIG9uVGlsZUNsaWNrOiAoKGd4OiBudW1iZXIsIGd6OiBudW1iZXIsIHd4OiBudW1iZXIsIHd6OiBudW1iZXIpID0+IHZvaWQpIHwgbnVsbCA9IG51bGw7XG4gIHB1YmxpYyBvbkJ1aWxkaW5nQ2xpY2s6ICgodWlkOiBzdHJpbmcpID0+IHZvaWQpIHwgbnVsbCA9IG51bGw7XG4gIHB1YmxpYyBvbkNvbGxlY3RCYWRnZUNsaWNrOiAoKHVpZDogc3RyaW5nKSA9PiB2b2lkKSB8IG51bGwgPSBudWxsO1xuXG4gIHByaXZhdGUgdGl0bGVBdXRvT3JiaXQgPSB0cnVlO1xuICBwcml2YXRlIG92ZXJsYXlFbDogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgcmVzaXplSGFuZGxlcjogKCkgPT4gdm9pZDtcblxuICBjb25zdHJ1Y3Rvcihwcml2YXRlIGNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQsIG92ZXJsYXlFbDogSFRNTEVsZW1lbnQpIHtcbiAgICB0aGlzLm92ZXJsYXlFbCA9IG92ZXJsYXlFbDtcblxuICAgIHRoaXMucmVuZGVyZXIgPSBuZXcgVEhSRUUuV2ViR0xSZW5kZXJlcih7IGNhbnZhcywgYW50aWFsaWFzOiB0cnVlLCBwb3dlclByZWZlcmVuY2U6ICdoaWdoLXBlcmZvcm1hbmNlJyB9KTtcbiAgICB0aGlzLnJlbmRlcmVyLnNldFBpeGVsUmF0aW8oTWF0aC5taW4od2luZG93LmRldmljZVBpeGVsUmF0aW8gfHwgMSwgMikpO1xuICAgIHRoaXMucmVuZGVyZXIuc2V0U2l6ZSh3aW5kb3cuaW5uZXJXaWR0aCwgd2luZG93LmlubmVySGVpZ2h0LCBmYWxzZSk7XG4gICAgdGhpcy5yZW5kZXJlci5vdXRwdXRDb2xvclNwYWNlID0gVEhSRUUuU1JHQkNvbG9yU3BhY2U7XG4gICAgdGhpcy5yZW5kZXJlci50b25lTWFwcGluZyA9IFRIUkVFLkFnWFRvbmVNYXBwaW5nO1xuICAgIHRoaXMucmVuZGVyZXIudG9uZU1hcHBpbmdFeHBvc3VyZSA9IDEuMDY7XG4gICAgdGhpcy5yZW5kZXJlci5zaGFkb3dNYXAuZW5hYmxlZCA9IHRydWU7XG4gICAgdGhpcy5yZW5kZXJlci5zaGFkb3dNYXAudHlwZSA9IFRIUkVFLlBDRlNoYWRvd01hcDtcblxuICAgIHRoaXMuc2NlbmUgPSBuZXcgVEhSRUUuU2NlbmUoKTtcbiAgICB0aGlzLnNjZW5lLmZvZyA9IG5ldyBUSFJFRS5Gb2coJyNjOGUxZjUnLCA0NiwgMTI1KTtcblxuICAgIHRoaXMuY2FtZXJhID0gbmV3IFRIUkVFLlBlcnNwZWN0aXZlQ2FtZXJhKDQyLCB3aW5kb3cuaW5uZXJXaWR0aCAvIHdpbmRvdy5pbm5lckhlaWdodCwgMC41LCAyMjApO1xuICAgIHRoaXMuY2FtZXJhLnBvc2l0aW9uLnNldCgyNCwgMjQsIDI2KTtcblxuICAgIHRoaXMuY29udHJvbHMgPSBuZXcgT3JiaXRDb250cm9scyh0aGlzLmNhbWVyYSwgY2FudmFzKTtcbiAgICB0aGlzLmNvbnRyb2xzLmVuYWJsZURhbXBpbmcgPSB0cnVlO1xuICAgIHRoaXMuY29udHJvbHMuZGFtcGluZ0ZhY3RvciA9IDAuMDg7XG4gICAgdGhpcy5jb250cm9scy5tYXhQb2xhckFuZ2xlID0gTWF0aC5QSSAqIDAuNDM7XG4gICAgdGhpcy5jb250cm9scy5taW5Qb2xhckFuZ2xlID0gTWF0aC5QSSAqIDAuMTQ7XG4gICAgdGhpcy5jb250cm9scy5taW5EaXN0YW5jZSA9IDExO1xuICAgIHRoaXMuY29udHJvbHMubWF4RGlzdGFuY2UgPSA1MjtcbiAgICB0aGlzLmNvbnRyb2xzLnRhcmdldC5zZXQoMCwgMCwgMCk7XG5cbiAgICAvLyBTZWxlY3Rpb24gcmluZ1xuICAgIGNvbnN0IHJpbmdHZW8gPSBuZXcgVEhSRUUuUmluZ0dlb21ldHJ5KDAuOTUsIDEuMTgsIDMyKTtcbiAgICByaW5nR2VvLnJvdGF0ZVgoLU1hdGguUEkgLyAyKTtcbiAgICBjb25zdCByaW5nTWF0ID0gbmV3IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsKHtcbiAgICAgIGNvbG9yOiAweGZiYmYyNCxcbiAgICAgIHNpZGU6IFRIUkVFLkRvdWJsZVNpZGUsXG4gICAgICB0cmFuc3BhcmVudDogdHJ1ZSxcbiAgICAgIG9wYWNpdHk6IDAuOSxcbiAgICAgIGRlcHRoV3JpdGU6IGZhbHNlLFxuICAgIH0pO1xuICAgIHRoaXMuc2VsZWN0aW9uUmluZyA9IG5ldyBUSFJFRS5NZXNoKHJpbmdHZW8sIHJpbmdNYXQpO1xuICAgIHRoaXMuc2VsZWN0aW9uUmluZy5wb3NpdGlvbi55ID0gMC4wNztcbiAgICB0aGlzLnNlbGVjdGlvblJpbmcudmlzaWJsZSA9IGZhbHNlO1xuICAgIHRoaXMuc2NlbmUuYWRkKHRoaXMuc2VsZWN0aW9uUmluZyk7XG5cbiAgICB0aGlzLnNjZW5lLmFkZCh0aGlzLmNpdHlHcm91cCk7XG4gICAgdGhpcy5zY2VuZS5hZGQodGhpcy56b25lT3ZlcmxheUdyb3VwKTtcbiAgICB0aGlzLnNjZW5lLmFkZCh0aGlzLmRlcGxveVJpbmdHcm91cCk7XG4gICAgdGhpcy5zY2VuZS5hZGQodGhpcy51bml0R3JvdXApO1xuICAgIHRoaXMuc2NlbmUuYWRkKHRoaXMuZW52R3JvdXApO1xuICAgIHRoaXMuc2NlbmUuYWRkKHRoaXMudmZ4R3JvdXApO1xuICAgIHRoaXMuc2NlbmUuYWRkKHRoaXMuZ2hvc3RHcm91cCk7XG4gICAgdGhpcy5naG9zdEdyb3VwLnZpc2libGUgPSBmYWxzZTtcblxuICAgIHRoaXMuc2V0dXBMaWdodGluZ0FuZFNreSgpO1xuICAgIHRoaXMuaW5pdFBvb2xzKCk7XG5cbiAgICB0aGlzLnJlc2l6ZUhhbmRsZXIgPSAoKSA9PiB0aGlzLmhhbmRsZVJlc2l6ZSgpO1xuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLCB0aGlzLnJlc2l6ZUhhbmRsZXIpO1xuICAgIGNhbnZhcy5hZGRFdmVudExpc3RlbmVyKCd3ZWJnbGNvbnRleHRsb3N0JywgKGUpID0+IHtcbiAgICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgICB9KTtcbiAgICB0aGlzLmJpbmRQb2ludGVyRXZlbnRzKCk7XG4gIH1cblxuICBwcml2YXRlIHNldHVwTGlnaHRpbmdBbmRTa3koKTogdm9pZCB7XG4gICAgLy8gQXRtb3NwaGVyaWMgc2t5IGRvbWUgc2hhZGVyXG4gICAgY29uc3Qgc2t5R2VvID0gbmV3IFRIUkVFLlNwaGVyZUdlb21ldHJ5KDE0MCwgMjQsIDE2KTtcbiAgICBjb25zdCBza3lNYXQgPSBuZXcgVEhSRUUuU2hhZGVyTWF0ZXJpYWwoe1xuICAgICAgc2lkZTogVEhSRUUuQmFja1NpZGUsXG4gICAgICBkZXB0aFdyaXRlOiBmYWxzZSxcbiAgICAgIHVuaWZvcm1zOiB7XG4gICAgICAgIHVaZW5pdGg6IHsgdmFsdWU6IG5ldyBUSFJFRS5Db2xvcignIzI4NzRjNicpIH0sXG4gICAgICAgIHVIb3Jpem9uOiB7IHZhbHVlOiBuZXcgVEhSRUUuQ29sb3IoJyNjOGUxZjUnKSB9LFxuICAgICAgICB1R3JvdW5kOiB7IHZhbHVlOiBuZXcgVEhSRUUuQ29sb3IoJyM0YTdjNTknKSB9LFxuICAgICAgfSxcbiAgICAgIHZlcnRleFNoYWRlcjogYFxuICAgICAgICB2YXJ5aW5nIHZlYzMgdldvcmxkRGlyO1xuICAgICAgICB2b2lkIG1haW4oKSB7XG4gICAgICAgICAgdmVjNCB3cCA9IG1vZGVsTWF0cml4ICogdmVjNChwb3NpdGlvbiwgMS4wKTtcbiAgICAgICAgICB2V29ybGREaXIgPSBub3JtYWxpemUobWF0Myhtb2RlbE1hdHJpeCkgKiBwb3NpdGlvbik7XG4gICAgICAgICAgZ2xfUG9zaXRpb24gPSBwcm9qZWN0aW9uTWF0cml4ICogdmlld01hdHJpeCAqIHdwO1xuICAgICAgICB9XG4gICAgICBgLFxuICAgICAgZnJhZ21lbnRTaGFkZXI6IGBcbiAgICAgICAgdW5pZm9ybSB2ZWMzIHVaZW5pdGg7XG4gICAgICAgIHVuaWZvcm0gdmVjMyB1SG9yaXpvbjtcbiAgICAgICAgdW5pZm9ybSB2ZWMzIHVHcm91bmQ7XG4gICAgICAgIHZhcnlpbmcgdmVjMyB2V29ybGREaXI7XG4gICAgICAgIHZvaWQgbWFpbigpIHtcbiAgICAgICAgICBmbG9hdCBoID0gY2xhbXAodldvcmxkRGlyLnksIC0xLjAsIDEuMCk7XG4gICAgICAgICAgdmVjMyBjb2wgPSBoID49IDAuMFxuICAgICAgICAgICAgPyBtaXgodUhvcml6b24sIHVaZW5pdGgsIHBvdyhtYXgoaCwgMWUtNCksIDAuNTIpKVxuICAgICAgICAgICAgOiBtaXgodUhvcml6b24sIHVHcm91bmQsIHBvdyhtYXgoLWgsIDFlLTQpLCAwLjQ1KSk7XG4gICAgICAgICAgZ2xfRnJhZ0NvbG9yID0gdmVjNChjb2wsIDEuMCk7XG4gICAgICAgICAgI2luY2x1ZGUgPHRvbmVtYXBwaW5nX2ZyYWdtZW50PlxuICAgICAgICAgICNpbmNsdWRlIDxjb2xvcnNwYWNlX2ZyYWdtZW50PlxuICAgICAgICB9XG4gICAgICBgLFxuICAgIH0pO1xuICAgIHRoaXMuc2NlbmUuYWRkKG5ldyBUSFJFRS5NZXNoKHNreUdlbywgc2t5TWF0KSk7XG5cbiAgICAvLyBCYWxhbmNlZCAzLXBvaW50IHdvcmxkIHJpZ1xuICAgIGNvbnN0IGhlbWkgPSBuZXcgVEhSRUUuSGVtaXNwaGVyZUxpZ2h0KDB4ZGZmMGZmLCAweDVjN2E1MiwgMS4zNSk7XG4gICAgdGhpcy5zY2VuZS5hZGQoaGVtaSk7XG5cbiAgICB0aGlzLmtleUxpZ2h0ID0gbmV3IFRIUkVFLkRpcmVjdGlvbmFsTGlnaHQoMHhmZmY1ZTAsIDIuMzUpO1xuICAgIHRoaXMua2V5TGlnaHQucG9zaXRpb24uc2V0KDIyLCAzNCwgMTgpO1xuICAgIHRoaXMua2V5TGlnaHQuY2FzdFNoYWRvdyA9IHRydWU7XG4gICAgdGhpcy5rZXlMaWdodC5zaGFkb3cubWFwU2l6ZS5zZXQoMjA0OCwgMjA0OCk7XG4gICAgdGhpcy5rZXlMaWdodC5zaGFkb3cuY2FtZXJhLm5lYXIgPSA2O1xuICAgIHRoaXMua2V5TGlnaHQuc2hhZG93LmNhbWVyYS5mYXIgPSA5NTtcbiAgICBjb25zdCBkID0gMjY7XG4gICAgdGhpcy5rZXlMaWdodC5zaGFkb3cuY2FtZXJhLmxlZnQgPSAtZDtcbiAgICB0aGlzLmtleUxpZ2h0LnNoYWRvdy5jYW1lcmEucmlnaHQgPSBkO1xuICAgIHRoaXMua2V5TGlnaHQuc2hhZG93LmNhbWVyYS50b3AgPSBkO1xuICAgIHRoaXMua2V5TGlnaHQuc2hhZG93LmNhbWVyYS5ib3R0b20gPSAtZDtcbiAgICB0aGlzLmtleUxpZ2h0LnNoYWRvdy5iaWFzID0gLTAuMDAwNTtcbiAgICB0aGlzLnNjZW5lLmFkZCh0aGlzLmtleUxpZ2h0KTtcblxuICAgIGNvbnN0IHJpbUxpZ2h0ID0gbmV3IFRIUkVFLkRpcmVjdGlvbmFsTGlnaHQoMHg5YmM4ZmYsIDAuNTUpO1xuICAgIHJpbUxpZ2h0LnBvc2l0aW9uLnNldCgtMjQsIDE4LCAtMjApO1xuICAgIHRoaXMuc2NlbmUuYWRkKHJpbUxpZ2h0KTtcbiAgfVxuXG4gIHByaXZhdGUgaW5pdFBvb2xzKCk6IHZvaWQge1xuICAgIGNvbnN0IHBHZW8gPSBuZXcgVEhSRUUuU3BoZXJlR2VvbWV0cnkoMC4xNiwgNiwgNik7XG4gICAgY29uc3QgcE1hdCA9IG5ldyBUSFJFRS5NZXNoQmFzaWNNYXRlcmlhbCh7IGNvbG9yOiAweGZmZDE2NiB9KTtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IDkwOyBpKyspIHtcbiAgICAgIGNvbnN0IG0gPSBuZXcgVEhSRUUuTWVzaChwR2VvLCBwTWF0LmNsb25lKCkpO1xuICAgICAgbS52aXNpYmxlID0gZmFsc2U7XG4gICAgICB0aGlzLnZmeEdyb3VwLmFkZChtKTtcbiAgICAgIHRoaXMucGFydGljbGVzLnB1c2goeyBtZXNoOiBtLCBhY3RpdmU6IGZhbHNlLCB2eDogMCwgdnk6IDAsIHZ6OiAwLCBsaWZlOiAwLCBtYXhMaWZlOiAwLjUgfSk7XG4gICAgfVxuXG4gICAgY29uc3QgcHJHZW8gPSBuZXcgVEhSRUUuU3BoZXJlR2VvbWV0cnkoMC4xNCwgOCwgOCk7XG4gICAgY29uc3QgcHJNYXQgPSBuZXcgVEhSRUUuTWVzaEJhc2ljTWF0ZXJpYWwoeyBjb2xvcjogMHhmZjlmMWMgfSk7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCAzNjsgaSsrKSB7XG4gICAgICBjb25zdCBtID0gbmV3IFRIUkVFLk1lc2gocHJHZW8sIHByTWF0LmNsb25lKCkpO1xuICAgICAgbS52aXNpYmxlID0gZmFsc2U7XG4gICAgICB0aGlzLnZmeEdyb3VwLmFkZChtKTtcbiAgICAgIHRoaXMucHJvamVjdGlsZXMucHVzaCh7XG4gICAgICAgIG1lc2g6IG0sXG4gICAgICAgIGFjdGl2ZTogZmFsc2UsXG4gICAgICAgIHN0YXJ0WDogMCxcbiAgICAgICAgc3RhcnRZOiAwLFxuICAgICAgICBzdGFydFo6IDAsXG4gICAgICAgIGVuZFg6IDAsXG4gICAgICAgIGVuZFk6IDAsXG4gICAgICAgIGVuZFo6IDAsXG4gICAgICAgIHQ6IDAsXG4gICAgICAgIGR1cmF0aW9uOiAwLjM1LFxuICAgICAgICBjb2xvcjogMHhmZjlmMWMsXG4gICAgICB9KTtcbiAgICB9XG4gIH1cblxuICBhc3luYyBsb2FkQXNzZXRzKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGNvbnN0IHRleExvYWRlciA9IG5ldyBUSFJFRS5UZXh0dXJlTG9hZGVyKCk7XG4gICAgY29uc3QgZ2x0ZkxvYWRlciA9IG5ldyBHTFRGTG9hZGVyKCk7XG5cbiAgICBjb25zdCBbZ3Jhc3NUZXgsIHJvYWRUZXgsIGJ1aWxkaW5nc0dsdGYsIHVuaXRzR2x0ZiwgZW52R2x0Zl0gPSBhd2FpdCBQcm9taXNlLmFsbChbXG4gICAgICB0ZXhMb2FkZXIubG9hZEFzeW5jKCdhc3NldHMvdGV4dHVyZXMvZ3Jhc3NfYWxiZWRvLnBuZycpLFxuICAgICAgdGV4TG9hZGVyLmxvYWRBc3luYygnYXNzZXRzL3RleHR1cmVzL3JvYWRfYWxiZWRvLnBuZycpLFxuICAgICAgZ2x0ZkxvYWRlci5sb2FkQXN5bmMoJ2Fzc2V0cy9tb2RlbHMvYnVpbGRpbmdzLmdsYicpLFxuICAgICAgZ2x0ZkxvYWRlci5sb2FkQXN5bmMoJ2Fzc2V0cy9tb2RlbHMvdW5pdHMuZ2xiJyksXG4gICAgICBnbHRmTG9hZGVyLmxvYWRBc3luYygnYXNzZXRzL21vZGVscy9lbnZpcm9ubWVudC5nbGInKSxcbiAgICBdKTtcblxuICAgIGdyYXNzVGV4LmNvbG9yU3BhY2UgPSBUSFJFRS5TUkdCQ29sb3JTcGFjZTtcbiAgICBncmFzc1RleC53cmFwUyA9IGdyYXNzVGV4LndyYXBUID0gVEhSRUUuUmVwZWF0V3JhcHBpbmc7XG4gICAgZ3Jhc3NUZXgucmVwZWF0LnNldCgxNiwgMTYpO1xuICAgIHRoaXMuZ3Jhc3NUZXggPSBncmFzc1RleDtcblxuICAgIHJvYWRUZXguY29sb3JTcGFjZSA9IFRIUkVFLlNSR0JDb2xvclNwYWNlO1xuICAgIHJvYWRUZXgud3JhcFMgPSByb2FkVGV4LndyYXBUID0gVEhSRUUuUmVwZWF0V3JhcHBpbmc7XG4gICAgdGhpcy5yb2FkVGV4ID0gcm9hZFRleDtcblxuICAgIGNvbnN0IHJlZ2lzdGVyUHJvdG90eXBlcyA9IChyb290OiBUSFJFRS5PYmplY3QzRCwgdGFyZ2V0OiBNYXA8c3RyaW5nLCBUSFJFRS5PYmplY3QzRD4pID0+IHtcbiAgICAgIGZvciAoY29uc3QgY2hpbGQgb2Ygcm9vdC5jaGlsZHJlbikge1xuICAgICAgICBjaGlsZC50cmF2ZXJzZSgobykgPT4ge1xuICAgICAgICAgIGlmIChvIGluc3RhbmNlb2YgVEhSRUUuTWVzaCkge1xuICAgICAgICAgICAgby5jYXN0U2hhZG93ID0gdHJ1ZTtcbiAgICAgICAgICAgIG8ucmVjZWl2ZVNoYWRvdyA9IHRydWU7XG4gICAgICAgICAgfVxuICAgICAgICB9KTtcbiAgICAgICAgdGFyZ2V0LnNldChjaGlsZC5uYW1lLCBjaGlsZCk7XG4gICAgICB9XG4gICAgfTtcblxuICAgIHJlZ2lzdGVyUHJvdG90eXBlcyhidWlsZGluZ3NHbHRmLnNjZW5lLCB0aGlzLmJ1aWxkaW5nUHJvdG90eXBlcyk7XG4gICAgcmVnaXN0ZXJQcm90b3R5cGVzKHVuaXRzR2x0Zi5zY2VuZSwgdGhpcy51bml0UHJvdG90eXBlcyk7XG4gICAgcmVnaXN0ZXJQcm90b3R5cGVzKGVudkdsdGYuc2NlbmUsIHRoaXMuZW52UHJvdG90eXBlcyk7XG5cbiAgICB0aGlzLmJ1aWxkVGVycmFpbkFuZEVudmlyb25tZW50KCk7XG4gICAgdGhpcy5idWlsZERlcGxveW1lbnRSaW5nKCk7XG5cbiAgICBhd2FpdCB3YXJtdXBTaGFkZXJzKHtcbiAgICAgIHJlbmRlcmVyOiB0aGlzLnJlbmRlcmVyLFxuICAgICAgc2NlbmU6IHRoaXMuc2NlbmUsXG4gICAgICBjYW1lcmE6IHRoaXMuY2FtZXJhLFxuICAgICAgdGV4dHVyZXM6IFt0aGlzLmdyYXNzVGV4LCB0aGlzLnJvYWRUZXhdLFxuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSBidWlsZFRlcnJhaW5BbmRFbnZpcm9ubWVudCgpOiB2b2lkIHtcbiAgICAvLyBCcm9hZCBvdXRlciB2YWxsZXkgZmxvb3JcbiAgICBjb25zdCBvdXRlckdlbyA9IG5ldyBUSFJFRS5QbGFuZUdlb21ldHJ5KDE4MCwgMTgwKTtcbiAgICBvdXRlckdlby5yb3RhdGVYKC1NYXRoLlBJIC8gMik7XG4gICAgY29uc3Qgb3V0ZXJNYXQgPSBuZXcgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWwoe1xuICAgICAgbWFwOiB0aGlzLmdyYXNzVGV4LFxuICAgICAgY29sb3I6IDB4OGNjODdjLFxuICAgICAgcm91Z2huZXNzOiAwLjksXG4gICAgfSk7XG4gICAgY29uc3Qgb3V0ZXJGbG9vciA9IG5ldyBUSFJFRS5NZXNoKG91dGVyR2VvLCBvdXRlck1hdCk7XG4gICAgb3V0ZXJGbG9vci5wb3NpdGlvbi55ID0gLTAuMTg7XG4gICAgb3V0ZXJGbG9vci5yZWNlaXZlU2hhZG93ID0gdHJ1ZTtcbiAgICB0aGlzLmVudkdyb3VwLmFkZChvdXRlckZsb29yKTtcblxuICAgIC8vIFBsYXlhYmxlIGNpdHkgcGxhdGVhdSAoMzIgeCAzMiB1bml0cyBmb3IgMTZ4MTYgZ3JpZCBvZiBzaXplIDIuMClcbiAgICBjb25zdCBjaXR5U3BhbiA9IEdSSURfU0laRSAqIFRJTEVfU0laRTtcbiAgICBjb25zdCBwbGF0R2VvID0gbmV3IFRIUkVFLkJveEdlb21ldHJ5KGNpdHlTcGFuICsgMS4yLCAwLjM2LCBjaXR5U3BhbiArIDEuMik7XG4gICAgY29uc3QgcGxhdE1hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7XG4gICAgICBtYXA6IHRoaXMuZ3Jhc3NUZXgsXG4gICAgICBjb2xvcjogMHhhNGRjOGMsXG4gICAgICByb3VnaG5lc3M6IDAuODUsXG4gICAgfSk7XG4gICAgdGhpcy5ncm91bmRQbGFuZSA9IG5ldyBUSFJFRS5NZXNoKHBsYXRHZW8sIHBsYXRNYXQpO1xuICAgIHRoaXMuZ3JvdW5kUGxhbmUucG9zaXRpb24ueSA9IC0wLjE4O1xuICAgIHRoaXMuZ3JvdW5kUGxhbmUucmVjZWl2ZVNoYWRvdyA9IHRydWU7XG4gICAgdGhpcy5lbnZHcm91cC5hZGQodGhpcy5ncm91bmRQbGFuZSk7XG5cbiAgICAvLyBTdWJ0bGUgYnVpbGQgZ3JpZCBsaW5lc1xuICAgIGNvbnN0IGdyaWRIZWxwZXIgPSBuZXcgVEhSRUUuR3JpZEhlbHBlcihjaXR5U3BhbiwgR1JJRF9TSVpFLCAweGZmZmZmZiwgMHhmZmZmZmYpO1xuICAgIGdyaWRIZWxwZXIucG9zaXRpb24ueSA9IDAuMDE1O1xuICAgIGNvbnN0IGdyaWRNYXQgPSBncmlkSGVscGVyLm1hdGVyaWFsIGFzIFRIUkVFLk1hdGVyaWFsO1xuICAgIGdyaWRNYXQudHJhbnNwYXJlbnQgPSB0cnVlO1xuICAgIGdyaWRNYXQub3BhY2l0eSA9IDAuMTY7XG4gICAgdGhpcy5lbnZHcm91cC5hZGQoZ3JpZEhlbHBlcik7XG5cbiAgICAvLyBTdHlsaXplZCBhbmltYXRlZCByaXZlciBhbG9uZyB0aGUgRWFzdCBzaWRlICh4ID0gKzIyKVxuICAgIGNvbnN0IHJpdmVyR2VvID0gbmV3IFRIUkVFLlBsYW5lR2VvbWV0cnkoMTEsIDE0MCwgMTIsIDMyKTtcbiAgICByaXZlckdlby5yb3RhdGVYKC1NYXRoLlBJIC8gMik7XG4gICAgY29uc3Qgcml2ZXJNYXQgPSBuZXcgVEhSRUUuU2hhZGVyTWF0ZXJpYWwoe1xuICAgICAgdW5pZm9ybXM6IHtcbiAgICAgICAgdVRpbWU6IHRoaXMud2F0ZXJVbmlmb3Jtcy51VGltZSxcbiAgICAgICAgdURlZXA6IHsgdmFsdWU6IG5ldyBUSFJFRS5Db2xvcignIzEzNmNhOCcpIH0sXG4gICAgICAgIHVTaGFsbG93OiB7IHZhbHVlOiBuZXcgVEhSRUUuQ29sb3IoJyMzOGJkZjgnKSB9LFxuICAgICAgfSxcbiAgICAgIHZlcnRleFNoYWRlcjogYFxuICAgICAgICB1bmlmb3JtIGZsb2F0IHVUaW1lO1xuICAgICAgICB2YXJ5aW5nIHZlYzIgdlV2O1xuICAgICAgICB2b2lkIG1haW4oKSB7XG4gICAgICAgICAgdlV2ID0gdXY7XG4gICAgICAgICAgdmVjMyBwID0gcG9zaXRpb247XG4gICAgICAgICAgcC55ICs9IHNpbihwLnogKiAwLjQ1ICsgdVRpbWUgKiAxLjgpICogMC4wNiArIGNvcyhwLnggKiAwLjkgKyB1VGltZSAqIDEuMykgKiAwLjA0O1xuICAgICAgICAgIGdsX1Bvc2l0aW9uID0gcHJvamVjdGlvbk1hdHJpeCAqIG1vZGVsVmlld01hdHJpeCAqIHZlYzQocCwgMS4wKTtcbiAgICAgICAgfVxuICAgICAgYCxcbiAgICAgIGZyYWdtZW50U2hhZGVyOiBgXG4gICAgICAgIHVuaWZvcm0gZmxvYXQgdVRpbWU7XG4gICAgICAgIHVuaWZvcm0gdmVjMyB1RGVlcDtcbiAgICAgICAgdW5pZm9ybSB2ZWMzIHVTaGFsbG93O1xuICAgICAgICB2YXJ5aW5nIHZlYzIgdlV2O1xuICAgICAgICB2b2lkIG1haW4oKSB7XG4gICAgICAgICAgZmxvYXQgd2F2ZSA9IHNpbih2VXYueSAqIDQyLjAgLSB1VGltZSAqIDIuNCArIHNpbih2VXYueCAqIDEwLjApICogMS41KSAqIDAuNSArIDAuNTtcbiAgICAgICAgICBmbG9hdCBmb2FtID0gc21vb3Roc3RlcCgwLjg0LCAwLjk3LCB3YXZlKSAqIDAuMzI7XG4gICAgICAgICAgZmxvYXQgZWRnZSA9IHNtb290aHN0ZXAoMC4wLCAwLjE0LCB2VXYueCkgKiBzbW9vdGhzdGVwKDEuMCwgMC44NiwgdlV2LngpO1xuICAgICAgICAgIHZlYzMgY29sID0gbWl4KHVTaGFsbG93LCB1RGVlcCwgZWRnZSAqIDAuNzIpICsgdmVjMyhmb2FtKTtcbiAgICAgICAgICBnbF9GcmFnQ29sb3IgPSB2ZWM0KGNvbCwgMS4wKTtcbiAgICAgICAgICAjaW5jbHVkZSA8dG9uZW1hcHBpbmdfZnJhZ21lbnQ+XG4gICAgICAgICAgI2luY2x1ZGUgPGNvbG9yc3BhY2VfZnJhZ21lbnQ+XG4gICAgICAgIH1cbiAgICAgIGAsXG4gICAgfSk7XG4gICAgY29uc3Qgcml2ZXIgPSBuZXcgVEhSRUUuTWVzaChyaXZlckdlbywgcml2ZXJNYXQpO1xuICAgIHJpdmVyLnBvc2l0aW9uLnNldChjaXR5U3BhbiAqIDAuNSArIDYuNSwgLTAuMDUsIDApO1xuICAgIHRoaXMuZW52R3JvdXAuYWRkKHJpdmVyKTtcblxuICAgIC8vIEJyaWRnZSBvdmVyIHRoZSByaXZlclxuICAgIGNvbnN0IGJyaWRnZU1hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7IGNvbG9yOiAweGQ2ZDllMCwgcm91Z2huZXNzOiAwLjcgfSk7XG4gICAgY29uc3QgYnJpZGdlID0gbmV3IFRIUkVFLk1lc2gobmV3IFRIUkVFLkJveEdlb21ldHJ5KDEyLjIsIDAuMzUsIDIuOCksIGJyaWRnZU1hdCk7XG4gICAgYnJpZGdlLnBvc2l0aW9uLnNldChjaXR5U3BhbiAqIDAuNSArIDYuNSwgMC4zMiwgMCk7XG4gICAgYnJpZGdlLmNhc3RTaGFkb3cgPSB0cnVlO1xuICAgIGJyaWRnZS5yZWNlaXZlU2hhZG93ID0gdHJ1ZTtcbiAgICB0aGlzLmVudkdyb3VwLmFkZChicmlkZ2UpO1xuXG4gICAgLy8gQW5pbWF0ZWQgcml2ZXIgYm9hdHNcbiAgICBjb25zdCBib2F0UHJvdG8gPSB0aGlzLmVudlByb3RvdHlwZXMuZ2V0KCdCb2F0Jyk7XG4gICAgaWYgKGJvYXRQcm90bykge1xuICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCAzOyBpKyspIHtcbiAgICAgICAgY29uc3QgYiA9IGJvYXRQcm90by5jbG9uZSgpO1xuICAgICAgICBiLnBvc2l0aW9uLnNldChjaXR5U3BhbiAqIDAuNSArIDQuNSArIGkgKiAyLjAsIC0wLjAzLCAtMjQgKyBpICogMjIpO1xuICAgICAgICBjb25zdCBkaXIgPSBpICUgMiA9PT0gMCA/IDEgOiAtMTtcbiAgICAgICAgaWYgKGRpciA8IDApIGIucm90YXRpb24ueSA9IE1hdGguUEk7XG4gICAgICAgIHRoaXMuZW52R3JvdXAuYWRkKGIpO1xuICAgICAgICB0aGlzLmJvYXRzLnB1c2goeyBvYmo6IGIsIHo6IGIucG9zaXRpb24ueiwgc3BlZWQ6IDEuNCArIGkgKiAwLjM1LCBkaXIgfSk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gUGVyaW1ldGVyIHRyZWVzIGFuZCByb2NrcyBmb3IgcmljaCAzLWxheWVyIGRlcHRoIHN0YWdpbmdcbiAgICBjb25zdCBwaW5lID0gdGhpcy5lbnZQcm90b3R5cGVzLmdldCgnUGluZVRyZWUnKTtcbiAgICBjb25zdCBvYWsgPSB0aGlzLmVudlByb3RvdHlwZXMuZ2V0KCdPYWtUcmVlJyk7XG4gICAgY29uc3Qgcm9jayA9IHRoaXMuZW52UHJvdG90eXBlcy5nZXQoJ1JvY2snKTtcbiAgICBjb25zdCBoYWxmID0gY2l0eVNwYW4gKiAwLjUgKyAyLjU7XG4gICAgbGV0IHNlZWQgPSAxMzM3O1xuICAgIGNvbnN0IHJhbmQgPSAoKSA9PiB7XG4gICAgICBzZWVkID0gKHNlZWQgKiAxNjgwNykgJSAyMTQ3NDgzNjQ3O1xuICAgICAgcmV0dXJuIChzZWVkIC0gMSkgLyAyMTQ3NDgzNjQ2O1xuICAgIH07XG5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IDU4OyBpKyspIHtcbiAgICAgIGNvbnN0IHNpZGUgPSBpICUgNDtcbiAgICAgIGxldCB4ID0gMDtcbiAgICAgIGxldCB6ID0gMDtcbiAgICAgIGlmIChzaWRlID09PSAwKSB7XG4gICAgICAgIHggPSAtaGFsZiAtIDEuNSAtIHJhbmQoKSAqIDE0O1xuICAgICAgICB6ID0gKHJhbmQoKSAtIDAuNSkgKiA2MjtcbiAgICAgIH0gZWxzZSBpZiAoc2lkZSA9PT0gMSkge1xuICAgICAgICB4ID0gKHJhbmQoKSAtIDAuNSkgKiA0NjtcbiAgICAgICAgeiA9IC1oYWxmIC0gMS41IC0gcmFuZCgpICogMTQ7XG4gICAgICB9IGVsc2UgaWYgKHNpZGUgPT09IDIpIHtcbiAgICAgICAgeCA9IChyYW5kKCkgLSAwLjUpICogNDY7XG4gICAgICAgIHogPSBoYWxmICsgMS41ICsgcmFuZCgpICogMTQ7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB4ID0gY2l0eVNwYW4gKiAwLjUgKyAxMy41ICsgcmFuZCgpICogMTI7XG4gICAgICAgIHogPSAocmFuZCgpIC0gMC41KSAqIDYyO1xuICAgICAgfVxuICAgICAgY29uc3QgcHJvdG8gPSByYW5kKCkgPiAwLjQ1ID8gcGluZSA6IG9haztcbiAgICAgIGlmIChwcm90bykge1xuICAgICAgICBjb25zdCB0ID0gcHJvdG8uY2xvbmUoKTtcbiAgICAgICAgY29uc3QgcyA9IDAuODUgKyByYW5kKCkgKiAwLjY1O1xuICAgICAgICB0LnNjYWxlLnNldFNjYWxhcihzKTtcbiAgICAgICAgdC5wb3NpdGlvbi5zZXQoeCwgLTAuMTYsIHopO1xuICAgICAgICB0LnJvdGF0aW9uLnkgPSByYW5kKCkgKiBNYXRoLlBJICogMjtcbiAgICAgICAgdGhpcy5lbnZHcm91cC5hZGQodCk7XG4gICAgICB9XG4gICAgICBpZiAocm9jayAmJiByYW5kKCkgPiAwLjcyKSB7XG4gICAgICAgIGNvbnN0IHIgPSByb2NrLmNsb25lKCk7XG4gICAgICAgIHIuc2NhbGUuc2V0U2NhbGFyKDAuNyArIHJhbmQoKSAqIDAuOCk7XG4gICAgICAgIHIucG9zaXRpb24uc2V0KHggKyAxLjQsIC0wLjE2LCB6ICsgMC44KTtcbiAgICAgICAgci5yb3RhdGlvbi55ID0gcmFuZCgpICogTWF0aC5QSTtcbiAgICAgICAgdGhpcy5lbnZHcm91cC5hZGQocik7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gRGlzdGFudCBsb3ctcG9seSBob3Jpem9uIGhpbGxzXG4gICAgY29uc3QgaGlsbEdlbyA9IG5ldyBUSFJFRS5Db25lR2VvbWV0cnkoMTYsIDExLCA3KTtcbiAgICBjb25zdCBoaWxsTWF0ID0gbmV3IFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsKHsgY29sb3I6IDB4NWM4ZjY2LCByb3VnaG5lc3M6IDAuOTIgfSk7XG4gICAgY29uc3QgaGlsbFBvc2l0aW9uczogQXJyYXk8W251bWJlciwgbnVtYmVyLCBudW1iZXJdPiA9IFtcbiAgICAgIFstNDgsIC00MiwgMS40XSxcbiAgICAgIFstMTIsIC01MiwgMS43XSxcbiAgICAgIFsyNiwgLTQ4LCAxLjNdLFxuICAgICAgWy01MiwgOCwgMS41XSxcbiAgICAgIFstNDYsIDQ0LCAxLjNdLFxuICAgICAgWzQ4LCAtMzYsIDEuNV0sXG4gICAgICBbNTAsIDMyLCAxLjRdLFxuICAgIF07XG4gICAgZm9yIChjb25zdCBbaHgsIGh6LCBoc10gb2YgaGlsbFBvc2l0aW9ucykge1xuICAgICAgY29uc3QgaCA9IG5ldyBUSFJFRS5NZXNoKGhpbGxHZW8sIGhpbGxNYXQpO1xuICAgICAgaC5wb3NpdGlvbi5zZXQoaHgsIDMuOCAqIGhzIC0gMiwgaHopO1xuICAgICAgaC5zY2FsZS5zZXQoaHMsIGhzICogMC44NSwgaHMpO1xuICAgICAgdGhpcy5lbnZHcm91cC5hZGQoaCk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBidWlsZERlcGxveW1lbnRSaW5nKCk6IHZvaWQge1xuICAgIGNvbnN0IHNwYW4gPSBHUklEX1NJWkUgKiBUSUxFX1NJWkU7XG4gICAgY29uc3QgbWF0ID0gbmV3IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsKHtcbiAgICAgIGNvbG9yOiAweDIyYzU1ZSxcbiAgICAgIHRyYW5zcGFyZW50OiB0cnVlLFxuICAgICAgb3BhY2l0eTogMC4yOCxcbiAgICAgIHNpZGU6IFRIUkVFLkRvdWJsZVNpZGUsXG4gICAgICBkZXB0aFdyaXRlOiBmYWxzZSxcbiAgICB9KTtcbiAgICBjb25zdCBib3JkZXJXaWR0aCA9IDIuNDtcbiAgICBjb25zdCBzdHJpcHM6IEFycmF5PFtudW1iZXIsIG51bWJlciwgbnVtYmVyLCBudW1iZXJdPiA9IFtcbiAgICAgIFswLCAtc3BhbiAqIDAuNSArIGJvcmRlcldpZHRoICogMC41LCBzcGFuLCBib3JkZXJXaWR0aF0sXG4gICAgICBbMCwgc3BhbiAqIDAuNSAtIGJvcmRlcldpZHRoICogMC41LCBzcGFuLCBib3JkZXJXaWR0aF0sXG4gICAgICBbLXNwYW4gKiAwLjUgKyBib3JkZXJXaWR0aCAqIDAuNSwgMCwgYm9yZGVyV2lkdGgsIHNwYW4gLSBib3JkZXJXaWR0aCAqIDJdLFxuICAgICAgW3NwYW4gKiAwLjUgLSBib3JkZXJXaWR0aCAqIDAuNSwgMCwgYm9yZGVyV2lkdGgsIHNwYW4gLSBib3JkZXJXaWR0aCAqIDJdLFxuICAgIF07XG4gICAgZm9yIChjb25zdCBbeCwgeiwgdywgaF0gb2Ygc3RyaXBzKSB7XG4gICAgICBjb25zdCBnID0gbmV3IFRIUkVFLlBsYW5lR2VvbWV0cnkodywgaCk7XG4gICAgICBnLnJvdGF0ZVgoLU1hdGguUEkgLyAyKTtcbiAgICAgIGNvbnN0IG0gPSBuZXcgVEhSRUUuTWVzaChnLCBtYXQpO1xuICAgICAgbS5wb3NpdGlvbi5zZXQoeCwgMC4wNCwgeik7XG4gICAgICB0aGlzLmRlcGxveVJpbmdHcm91cC5hZGQobSk7XG4gICAgfVxuICAgIHRoaXMuZGVwbG95UmluZ0dyb3VwLnZpc2libGUgPSBmYWxzZTtcbiAgfVxuXG4gIHNldEJhdHRsZURlcGxveVJpbmdWaXNpYmxlKHZpc2libGU6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICB0aGlzLmRlcGxveVJpbmdHcm91cC52aXNpYmxlID0gdmlzaWJsZTtcbiAgfVxuXG4gIHNldFRpdGxlQXV0b09yYml0KGVuYWJsZWQ6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICB0aGlzLnRpdGxlQXV0b09yYml0ID0gZW5hYmxlZDtcbiAgfVxuXG4gIGFwcGx5U2V0dGluZ3Moc2V0dGluZ3M6IEdhbWVTZXR0aW5ncyk6IHZvaWQge1xuICAgIGNvbnN0IG1heERwciA9IHNldHRpbmdzLmdyYXBoaWNzUXVhbGl0eSA9PT0gJ2xvdycgPyAxIDogc2V0dGluZ3MuZ3JhcGhpY3NRdWFsaXR5ID09PSAnbWVkaXVtJyA/IDEuNSA6IDI7XG4gICAgdGhpcy5yZW5kZXJlci5zZXRQaXhlbFJhdGlvKE1hdGgubWluKHdpbmRvdy5kZXZpY2VQaXhlbFJhdGlvIHx8IDEsIG1heERwcikpO1xuICAgIHRoaXMucmVuZGVyZXIuc2hhZG93TWFwLmVuYWJsZWQgPSBzZXR0aW5ncy5ncmFwaGljc1F1YWxpdHkgIT09ICdsb3cnO1xuICAgIHRoaXMuY29udHJvbHMucm90YXRlU3BlZWQgPSAwLjc1ICogc2V0dGluZ3MuY2FtZXJhU2Vuc2l0aXZpdHk7XG4gICAgdGhpcy5jb250cm9scy5wYW5TcGVlZCA9IDAuODUgKiBzZXR0aW5ncy5jYW1lcmFTZW5zaXRpdml0eTtcbiAgICB0aGlzLmNvbnRyb2xzLnpvb21TcGVlZCA9IDAuOSAqIHNldHRpbmdzLmNhbWVyYVNlbnNpdGl2aXR5O1xuICB9XG5cbiAgZ3JpZFRvV29ybGQoZ3g6IG51bWJlciwgZ3o6IG51bWJlciwgZm9vdHByaW50OiAxIHwgMiA9IDEpOiB7IHg6IG51bWJlcjsgejogbnVtYmVyIH0ge1xuICAgIGNvbnN0IGhhbGYgPSAoR1JJRF9TSVpFICogVElMRV9TSVpFKSAvIDI7XG4gICAgY29uc3Qgb2Zmc2V0ID0gZm9vdHByaW50ID09PSAyID8gVElMRV9TSVpFIDogVElMRV9TSVpFICogMC41O1xuICAgIHJldHVybiB7XG4gICAgICB4OiAtaGFsZiArIGd4ICogVElMRV9TSVpFICsgb2Zmc2V0LFxuICAgICAgejogLWhhbGYgKyBneiAqIFRJTEVfU0laRSArIG9mZnNldCxcbiAgICB9O1xuICB9XG5cbiAgd29ybGRUb0dyaWQod3g6IG51bWJlciwgd3o6IG51bWJlcik6IHsgZ3g6IG51bWJlcjsgZ3o6IG51bWJlciB9IHtcbiAgICBjb25zdCBoYWxmID0gKEdSSURfU0laRSAqIFRJTEVfU0laRSkgLyAyO1xuICAgIGNvbnN0IGd4ID0gTWF0aC5mbG9vcigod3ggKyBoYWxmKSAvIFRJTEVfU0laRSk7XG4gICAgY29uc3QgZ3ogPSBNYXRoLmZsb29yKCh3eiArIGhhbGYpIC8gVElMRV9TSVpFKTtcbiAgICByZXR1cm4geyBneCwgZ3ogfTtcbiAgfVxuXG4gIHBhbkNhbWVyYVRvR3JpZChneDogbnVtYmVyLCBnejogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgcG9zID0gdGhpcy5ncmlkVG9Xb3JsZChneCwgZ3osIDEpO1xuICAgIGNvbnN0IGRlbHRhWCA9IHBvcy54IC0gdGhpcy5jb250cm9scy50YXJnZXQueDtcbiAgICBjb25zdCBkZWx0YVogPSBwb3MueiAtIHRoaXMuY29udHJvbHMudGFyZ2V0Lno7XG4gICAgdGhpcy5jb250cm9scy50YXJnZXQuc2V0KHBvcy54LCAwLCBwb3Mueik7XG4gICAgdGhpcy5jYW1lcmEucG9zaXRpb24ueCArPSBkZWx0YVg7XG4gICAgdGhpcy5jYW1lcmEucG9zaXRpb24ueiArPSBkZWx0YVo7XG4gICAgdGhpcy5jb250cm9scy51cGRhdGUoKTtcbiAgfVxuXG4gIHN5bmNVbmxvY2tlZFpvbmVzKHVubG9ja2VkWm9uZXM6IHN0cmluZ1tdKTogdm9pZCB7XG4gICAgd2hpbGUgKHRoaXMuem9uZU92ZXJsYXlHcm91cC5jaGlsZHJlbi5sZW5ndGggPiAwKSB7XG4gICAgICB0aGlzLnpvbmVPdmVybGF5R3JvdXAucmVtb3ZlKHRoaXMuem9uZU92ZXJsYXlHcm91cC5jaGlsZHJlblswXSk7XG4gICAgfVxuICAgIGNvbnN0IGxvY2tlZE1hdCA9IG5ldyBUSFJFRS5NZXNoQmFzaWNNYXRlcmlhbCh7XG4gICAgICBjb2xvcjogMHgwZjE3MmEsXG4gICAgICB0cmFuc3BhcmVudDogdHJ1ZSxcbiAgICAgIG9wYWNpdHk6IDAuMjgsXG4gICAgICBkZXB0aFdyaXRlOiBmYWxzZSxcbiAgICB9KTtcbiAgICBmb3IgKGNvbnN0IHogb2YgTEFORF9aT05FUykge1xuICAgICAgaWYgKHVubG9ja2VkWm9uZXMuaW5jbHVkZXMoei5pZCkpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgdyA9ICh6Lm1heFggLSB6Lm1pblggKyAxKSAqIFRJTEVfU0laRTtcbiAgICAgIGNvbnN0IGggPSAoei5tYXhaIC0gei5taW5aICsgMSkgKiBUSUxFX1NJWkU7XG4gICAgICBjb25zdCBjZW50ZXIgPSB0aGlzLmdyaWRUb1dvcmxkKHoubWluWCwgei5taW5aLCAxKTtcbiAgICAgIGNvbnN0IGN4ID0gY2VudGVyLnggKyAodyAtIFRJTEVfU0laRSkgKiAwLjU7XG4gICAgICBjb25zdCBjeiA9IGNlbnRlci56ICsgKGggLSBUSUxFX1NJWkUpICogMC41O1xuICAgICAgY29uc3QgZ2VvID0gbmV3IFRIUkVFLlBsYW5lR2VvbWV0cnkodyAtIDAuMDgsIGggLSAwLjA4KTtcbiAgICAgIGdlby5yb3RhdGVYKC1NYXRoLlBJIC8gMik7XG4gICAgICBjb25zdCBtZXNoID0gbmV3IFRIUkVFLk1lc2goZ2VvLCBsb2NrZWRNYXQpO1xuICAgICAgbWVzaC5wb3NpdGlvbi5zZXQoY3gsIDAuMDI1LCBjeik7XG4gICAgICB0aGlzLnpvbmVPdmVybGF5R3JvdXAuYWRkKG1lc2gpO1xuICAgIH1cbiAgfVxuXG4gIHN5bmNCdWlsZGluZ3MoYnVpbGRpbmdzOiBQbGFjZWRCdWlsZGluZ1tdLCBzZWxlY3RlZFVpZDogc3RyaW5nIHwgbnVsbCk6IHZvaWQge1xuICAgIGNvbnN0IG5vdyA9IERhdGUubm93KCk7XG4gICAgY29uc3Qgc2VlbiA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuXG4gICAgZm9yIChjb25zdCBiIG9mIGJ1aWxkaW5ncykge1xuICAgICAgc2Vlbi5hZGQoYi51aWQpO1xuICAgICAgY29uc3QgaXNDb25zdHJ1Y3RpbmcgPSBiLmJ1aWxkQ29tcGxldGVBdCA+IG5vdztcbiAgICAgIGNvbnN0IGV4aXN0aW5nID0gdGhpcy5idWlsZGluZ01lc2hlcy5nZXQoYi51aWQpO1xuXG4gICAgICBpZiAoZXhpc3RpbmcgJiYgZXhpc3RpbmcuaXNDb25zdHJ1Y3RpbmcgPT09IGlzQ29uc3RydWN0aW5nICYmIGV4aXN0aW5nLmRhdGEudHlwZSA9PT0gYi50eXBlKSB7XG4gICAgICAgIGV4aXN0aW5nLmRhdGEgPSBiO1xuICAgICAgICBleGlzdGluZy5ncm91cC5yb3RhdGlvbi55ID0gYi5yb3RhdGlvbiAqIChNYXRoLlBJIC8gMik7XG4gICAgICAgIHRoaXMuYXBwbHlCdWlsZGluZ0xldmVsU2NhbGUoZXhpc3RpbmcuZ3JvdXAsIGIpO1xuICAgICAgICB0aGlzLmFwcGx5QnVpbGRpbmdEYW1hZ2VUaW50KGV4aXN0aW5nLmdyb3VwLCBiKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGlmIChleGlzdGluZykge1xuICAgICAgICAgIHRoaXMuY2l0eUdyb3VwLnJlbW92ZShleGlzdGluZy5ncm91cCk7XG4gICAgICAgIH1cbiAgICAgICAgY29uc3QgZ3JwID0gdGhpcy5jcmVhdGVCdWlsZGluZ09iamVjdChiLCBpc0NvbnN0cnVjdGluZyk7XG4gICAgICAgIHRoaXMuY2l0eUdyb3VwLmFkZChncnApO1xuICAgICAgICB0aGlzLmJ1aWxkaW5nTWVzaGVzLnNldChiLnVpZCwgeyBncm91cDogZ3JwLCBkYXRhOiBiLCBpc0NvbnN0cnVjdGluZyB9KTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBmb3IgKGNvbnN0IFt1aWQsIGVudHJ5XSBvZiBbLi4udGhpcy5idWlsZGluZ01lc2hlcy5lbnRyaWVzKCldKSB7XG4gICAgICBpZiAoIXNlZW4uaGFzKHVpZCkpIHtcbiAgICAgICAgdGhpcy5jaXR5R3JvdXAucmVtb3ZlKGVudHJ5Lmdyb3VwKTtcbiAgICAgICAgdGhpcy5idWlsZGluZ01lc2hlcy5kZWxldGUodWlkKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBVcGRhdGUgc2VsZWN0aW9uIHJpbmdcbiAgICBpZiAoc2VsZWN0ZWRVaWQgJiYgdGhpcy5idWlsZGluZ01lc2hlcy5oYXMoc2VsZWN0ZWRVaWQpKSB7XG4gICAgICBjb25zdCBlbnRyeSA9IHRoaXMuYnVpbGRpbmdNZXNoZXMuZ2V0KHNlbGVjdGVkVWlkKSE7XG4gICAgICBjb25zdCBkZWYgPSBCVUlMRElOR1NbZW50cnkuZGF0YS50eXBlXTtcbiAgICAgIGNvbnN0IHBvcyA9IHRoaXMuZ3JpZFRvV29ybGQoZW50cnkuZGF0YS5neCwgZW50cnkuZGF0YS5neiwgZGVmLmZvb3RwcmludCk7XG4gICAgICB0aGlzLnNlbGVjdGlvblJpbmcucG9zaXRpb24uc2V0KHBvcy54LCAwLjA3LCBwb3Mueik7XG4gICAgICB0aGlzLnNlbGVjdGlvblJpbmcuc2NhbGUuc2V0U2NhbGFyKGRlZi5mb290cHJpbnQgPT09IDIgPyAxLjk1IDogMS4wKTtcbiAgICAgIHRoaXMuc2VsZWN0aW9uUmluZy52aXNpYmxlID0gdHJ1ZTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5zZWxlY3Rpb25SaW5nLnZpc2libGUgPSBmYWxzZTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGNyZWF0ZUJ1aWxkaW5nT2JqZWN0KGI6IFBsYWNlZEJ1aWxkaW5nLCBpc0NvbnN0cnVjdGluZzogYm9vbGVhbik6IFRIUkVFLkdyb3VwIHtcbiAgICBjb25zdCBkZWYgPSBCVUlMRElOR1NbYi50eXBlXTtcbiAgICBjb25zdCBncnAgPSBuZXcgVEhSRUUuR3JvdXAoKTtcbiAgICBjb25zdCBwb3MgPSB0aGlzLmdyaWRUb1dvcmxkKGIuZ3gsIGIuZ3osIGRlZi5mb290cHJpbnQpO1xuICAgIGdycC5wb3NpdGlvbi5zZXQocG9zLngsIDAsIHBvcy56KTtcbiAgICBncnAucm90YXRpb24ueSA9IGIucm90YXRpb24gKiAoTWF0aC5QSSAvIDIpO1xuICAgIGdycC51c2VyRGF0YS5idWlsZGluZ1VpZCA9IGIudWlkO1xuXG4gICAgaWYgKGIudHlwZSA9PT0gJ3JvYWQnKSB7XG4gICAgICBjb25zdCByb2FkR2VvID0gbmV3IFRIUkVFLkJveEdlb21ldHJ5KFRJTEVfU0laRSAtIDAuMDQsIDAuMDYsIFRJTEVfU0laRSAtIDAuMDQpO1xuICAgICAgY29uc3Qgcm9hZE1hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7XG4gICAgICAgIG1hcDogdGhpcy5yb2FkVGV4LFxuICAgICAgICByb3VnaG5lc3M6IDAuODUsXG4gICAgICB9KTtcbiAgICAgIGNvbnN0IG1lc2ggPSBuZXcgVEhSRUUuTWVzaChyb2FkR2VvLCByb2FkTWF0KTtcbiAgICAgIG1lc2gucG9zaXRpb24ueSA9IDAuMDM7XG4gICAgICBtZXNoLnJlY2VpdmVTaGFkb3cgPSB0cnVlO1xuICAgICAgZ3JwLmFkZChtZXNoKTtcbiAgICAgIHJldHVybiBncnA7XG4gICAgfVxuXG4gICAgY29uc3QgcHJvdG9OYW1lID0gaXNDb25zdHJ1Y3RpbmcgPyAnQ29uc3RydWN0aW9uU2l0ZScgOiBkZWYubW9kZWxOYW1lO1xuICAgIGNvbnN0IHByb3RvID0gdGhpcy5idWlsZGluZ1Byb3RvdHlwZXMuZ2V0KHByb3RvTmFtZSk7XG4gICAgaWYgKHByb3RvKSB7XG4gICAgICBjb25zdCBjbG9uZSA9IHByb3RvLmNsb25lKCk7XG4gICAgICBpZiAoaXNDb25zdHJ1Y3RpbmcgJiYgZGVmLmZvb3RwcmludCA9PT0gMikge1xuICAgICAgICBjbG9uZS5zY2FsZS5zZXQoMS45LCAxLjMsIDEuOSk7XG4gICAgICB9XG4gICAgICBncnAuYWRkKGNsb25lKTtcbiAgICB9XG5cbiAgICB0aGlzLmFwcGx5QnVpbGRpbmdMZXZlbFNjYWxlKGdycCwgYik7XG4gICAgdGhpcy5hcHBseUJ1aWxkaW5nRGFtYWdlVGludChncnAsIGIpO1xuICAgIHJldHVybiBncnA7XG4gIH1cblxuICBwcml2YXRlIGFwcGx5QnVpbGRpbmdMZXZlbFNjYWxlKGdycDogVEhSRUUuR3JvdXAsIGI6IFBsYWNlZEJ1aWxkaW5nKTogdm9pZCB7XG4gICAgaWYgKGIudHlwZSA9PT0gJ3JvYWQnKSByZXR1cm47XG4gICAgY29uc3Qgbm93ID0gRGF0ZS5ub3coKTtcbiAgICBpZiAoYi5idWlsZENvbXBsZXRlQXQgPiBub3cgJiYgYi5idWlsZER1cmF0aW9uU2VjID4gMCkge1xuICAgICAgY29uc3QgcmVtID0gKGIuYnVpbGRDb21wbGV0ZUF0IC0gbm93KSAvIDEwMDA7XG4gICAgICBjb25zdCBwcm9nID0gTWF0aC5tYXgoMC4xNSwgTWF0aC5taW4oMSwgMSAtIHJlbSAvIGIuYnVpbGREdXJhdGlvblNlYykpO1xuICAgICAgZ3JwLnNjYWxlLnNldCgxLCAwLjM1ICsgcHJvZyAqIDAuNjUsIDEpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBsdmxTY2FsZSA9IDEgKyAoYi5sZXZlbCAtIDEpICogMC4wNjtcbiAgICBncnAuc2NhbGUuc2V0KDEsIGx2bFNjYWxlLCAxKTtcbiAgfVxuXG4gIHByaXZhdGUgYXBwbHlCdWlsZGluZ0RhbWFnZVRpbnQoZ3JwOiBUSFJFRS5Hcm91cCwgYjogUGxhY2VkQnVpbGRpbmcpOiB2b2lkIHtcbiAgICBpZiAoYi5ocCA8PSAwKSB7XG4gICAgICBncnAuc2NhbGUueSA9IDAuMTQ7XG4gICAgfVxuICB9XG5cbiAgLy8gLS0tIEdob3N0IFBsYWNlbWVudCBQcmV2aWV3IC0tLVxuICBzZXRQbGFjZW1lbnRHaG9zdCh0eXBlOiBCdWlsZGluZ1R5cGVJZCB8IG51bGwsIHJvdGF0aW9uOiBudW1iZXIpOiB2b2lkIHtcbiAgICB0aGlzLmdob3N0VHlwZSA9IHR5cGU7XG4gICAgdGhpcy5naG9zdFJvdGF0aW9uID0gcm90YXRpb247XG4gICAgd2hpbGUgKHRoaXMuZ2hvc3RHcm91cC5jaGlsZHJlbi5sZW5ndGggPiAwKSB7XG4gICAgICB0aGlzLmdob3N0R3JvdXAucmVtb3ZlKHRoaXMuZ2hvc3RHcm91cC5jaGlsZHJlblswXSk7XG4gICAgfVxuICAgIGlmICghdHlwZSkge1xuICAgICAgdGhpcy5naG9zdEdyb3VwLnZpc2libGUgPSBmYWxzZTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgY29uc3QgZGVmID0gQlVJTERJTkdTW3R5cGVdO1xuICAgIGNvbnN0IHNpemUgPSBkZWYuZm9vdHByaW50ICogVElMRV9TSVpFIC0gMC4xMjtcbiAgICBjb25zdCBib3ggPSBuZXcgVEhSRUUuTWVzaChuZXcgVEhSRUUuQm94R2VvbWV0cnkoc2l6ZSwgMC4yNSwgc2l6ZSksIHRoaXMuZ2hvc3RNYXRWYWxpZCk7XG4gICAgYm94LnBvc2l0aW9uLnkgPSAwLjE0O1xuICAgIHRoaXMuZ2hvc3RHcm91cC5hZGQoYm94KTtcblxuICAgIGlmICh0eXBlICE9PSAncm9hZCcpIHtcbiAgICAgIGNvbnN0IHByb3RvID0gdGhpcy5idWlsZGluZ1Byb3RvdHlwZXMuZ2V0KGRlZi5tb2RlbE5hbWUpO1xuICAgICAgaWYgKHByb3RvKSB7XG4gICAgICAgIGNvbnN0IGNsb25lID0gcHJvdG8uY2xvbmUoKTtcbiAgICAgICAgY2xvbmUudHJhdmVyc2UoKG8pID0+IHtcbiAgICAgICAgICBpZiAobyBpbnN0YW5jZW9mIFRIUkVFLk1lc2gpIHtcbiAgICAgICAgICAgIG8uY2FzdFNoYWRvdyA9IGZhbHNlO1xuICAgICAgICAgICAgby5tYXRlcmlhbCA9IHRoaXMuZ2hvc3RNYXRWYWxpZDtcbiAgICAgICAgICB9XG4gICAgICAgIH0pO1xuICAgICAgICB0aGlzLmdob3N0R3JvdXAuYWRkKGNsb25lKTtcbiAgICAgIH1cbiAgICB9XG4gICAgdGhpcy5naG9zdEdyb3VwLnZpc2libGUgPSB0cnVlO1xuICAgIHRoaXMudXBkYXRlR2hvc3RQb3NpdGlvbih0aGlzLmdob3N0R3JpZFgsIHRoaXMuZ2hvc3RHcmlkWiwgdHJ1ZSk7XG4gIH1cblxuICB1cGRhdGVHaG9zdFBvc2l0aW9uKGd4OiBudW1iZXIsIGd6OiBudW1iZXIsIGlzVmFsaWQ6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMuZ2hvc3RUeXBlKSByZXR1cm47XG4gICAgdGhpcy5naG9zdEdyaWRYID0gZ3g7XG4gICAgdGhpcy5naG9zdEdyaWRaID0gZ3o7XG4gICAgY29uc3QgZGVmID0gQlVJTERJTkdTW3RoaXMuZ2hvc3RUeXBlXTtcbiAgICBjb25zdCBwb3MgPSB0aGlzLmdyaWRUb1dvcmxkKGd4LCBneiwgZGVmLmZvb3RwcmludCk7XG4gICAgdGhpcy5naG9zdEdyb3VwLnBvc2l0aW9uLnNldChwb3MueCwgMCwgcG9zLnopO1xuICAgIHRoaXMuZ2hvc3RHcm91cC5yb3RhdGlvbi55ID0gdGhpcy5naG9zdFJvdGF0aW9uICogKE1hdGguUEkgLyAyKTtcbiAgICBjb25zdCBtYXQgPSBpc1ZhbGlkID8gdGhpcy5naG9zdE1hdFZhbGlkIDogdGhpcy5naG9zdE1hdEludmFsaWQ7XG4gICAgdGhpcy5naG9zdEdyb3VwLnRyYXZlcnNlKChvKSA9PiB7XG4gICAgICBpZiAobyBpbnN0YW5jZW9mIFRIUkVFLk1lc2gpIG8ubWF0ZXJpYWwgPSBtYXQ7XG4gICAgfSk7XG4gIH1cblxuICAvLyAtLS0gU29sZGllciAmIENvbWJhdCBWaXN1YWxzIC0tLVxuICBzcGF3blNvbGRpZXJWaXN1YWwoaWQ6IHN0cmluZywgdW5pdFR5cGU6IFVuaXRUeXBlSWQsIHg6IG51bWJlciwgejogbnVtYmVyLCBtYXhIcDogbnVtYmVyKTogQWN0aXZlU29sZGllclZpc3VhbCB7XG4gICAgY29uc3QgZ3JwID0gbmV3IFRIUkVFLkdyb3VwKCk7XG4gICAgY29uc3QgbW9kZWxOYW1lID0gdW5pdFR5cGUgPT09ICdpbmZhbnRyeScgPyAnSW5mYW50cnknIDogdW5pdFR5cGUgPT09ICd0YW5rJyA/ICdIZWF2eVRhbmsnIDogJ0Ryb25lJztcbiAgICBjb25zdCBwcm90byA9IHRoaXMudW5pdFByb3RvdHlwZXMuZ2V0KG1vZGVsTmFtZSk7XG4gICAgaWYgKHByb3RvKSB7XG4gICAgICBjb25zdCBjbG9uZSA9IHByb3RvLmNsb25lKCk7XG4gICAgICBjbG9uZS5zY2FsZS5zZXRTY2FsYXIodW5pdFR5cGUgPT09ICdpbmZhbnRyeScgPyAxLjE1IDogdW5pdFR5cGUgPT09ICd0YW5rJyA/IDEuMDUgOiAxLjApO1xuICAgICAgZ3JwLmFkZChjbG9uZSk7XG4gICAgfVxuICAgIGdycC5wb3NpdGlvbi5zZXQoeCwgdW5pdFR5cGUgPT09ICdkcm9uZScgPyAxLjM1IDogMC4wMiwgeik7XG4gICAgdGhpcy51bml0R3JvdXAuYWRkKGdycCk7XG4gICAgcmV0dXJuIHsgaWQsIHVuaXRUeXBlLCBncm91cDogZ3JwLCB4LCB6LCBocDogbWF4SHAsIG1heEhwLCBib2JQaGFzZTogTWF0aC5yYW5kb20oKSAqIE1hdGguUEkgKiAyIH07XG4gIH1cblxuICByZW1vdmVTb2xkaWVyVmlzdWFsKHZpczogQWN0aXZlU29sZGllclZpc3VhbCk6IHZvaWQge1xuICAgIHRoaXMudW5pdEdyb3VwLnJlbW92ZSh2aXMuZ3JvdXApO1xuICB9XG5cbiAgY2xlYXJBbGxTb2xkaWVycygpOiB2b2lkIHtcbiAgICB3aGlsZSAodGhpcy51bml0R3JvdXAuY2hpbGRyZW4ubGVuZ3RoID4gMCkge1xuICAgICAgdGhpcy51bml0R3JvdXAucmVtb3ZlKHRoaXMudW5pdEdyb3VwLmNoaWxkcmVuWzBdKTtcbiAgICB9XG4gIH1cblxuICBzcGF3blByb2plY3RpbGUoc3g6IG51bWJlciwgc3k6IG51bWJlciwgc3o6IG51bWJlciwgZXg6IG51bWJlciwgZXk6IG51bWJlciwgZXo6IG51bWJlciwgY29sb3IgPSAweGZmYjcwMyk6IHZvaWQge1xuICAgIGNvbnN0IHNsb3QgPSB0aGlzLnByb2plY3RpbGVzLmZpbmQoKHApID0+ICFwLmFjdGl2ZSk7XG4gICAgaWYgKCFzbG90KSByZXR1cm47XG4gICAgc2xvdC5hY3RpdmUgPSB0cnVlO1xuICAgIHNsb3Quc3RhcnRYID0gc3g7XG4gICAgc2xvdC5zdGFydFkgPSBzeTtcbiAgICBzbG90LnN0YXJ0WiA9IHN6O1xuICAgIHNsb3QuZW5kWCA9IGV4O1xuICAgIHNsb3QuZW5kWSA9IGV5O1xuICAgIHNsb3QuZW5kWiA9IGV6O1xuICAgIHNsb3QudCA9IDA7XG4gICAgc2xvdC5kdXJhdGlvbiA9IDAuMjg7XG4gICAgc2xvdC5jb2xvciA9IGNvbG9yO1xuICAgIChzbG90Lm1lc2gubWF0ZXJpYWwgYXMgVEhSRUUuTWVzaEJhc2ljTWF0ZXJpYWwpLmNvbG9yLnNldEhleChjb2xvcik7XG4gICAgc2xvdC5tZXNoLnBvc2l0aW9uLnNldChzeCwgc3ksIHN6KTtcbiAgICBzbG90Lm1lc2gudmlzaWJsZSA9IHRydWU7XG4gIH1cblxuICBzcGF3bkJ1cnN0KHg6IG51bWJlciwgeTogbnVtYmVyLCB6OiBudW1iZXIsIGNvbG9yID0gMHhmYmJmMjQsIGNvdW50ID0gMTApOiB2b2lkIHtcbiAgICBsZXQgc3Bhd25lZCA9IDA7XG4gICAgZm9yIChjb25zdCBwIG9mIHRoaXMucGFydGljbGVzKSB7XG4gICAgICBpZiAocC5hY3RpdmUpIGNvbnRpbnVlO1xuICAgICAgcC5hY3RpdmUgPSB0cnVlO1xuICAgICAgcC5saWZlID0gMDtcbiAgICAgIHAubWF4TGlmZSA9IDAuMzUgKyBNYXRoLnJhbmRvbSgpICogMC4zNTtcbiAgICAgIHAudnggPSAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiA0LjU7XG4gICAgICBwLnZ5ID0gMS44ICsgTWF0aC5yYW5kb20oKSAqIDMuODtcbiAgICAgIHAudnogPSAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiA0LjU7XG4gICAgICBwLm1lc2gucG9zaXRpb24uc2V0KHgsIHksIHopO1xuICAgICAgcC5tZXNoLnNjYWxlLnNldFNjYWxhcigwLjcgKyBNYXRoLnJhbmRvbSgpICogMC45KTtcbiAgICAgIChwLm1lc2gubWF0ZXJpYWwgYXMgVEhSRUUuTWVzaEJhc2ljTWF0ZXJpYWwpLmNvbG9yLnNldEhleChjb2xvcik7XG4gICAgICBwLm1lc2gudmlzaWJsZSA9IHRydWU7XG4gICAgICBzcGF3bmVkKys7XG4gICAgICBpZiAoc3Bhd25lZCA+PSBjb3VudCkgYnJlYWs7XG4gICAgfVxuICB9XG5cbiAgcm90YXRlVG93ZXJUb3dhcmQodWlkOiBzdHJpbmcsIHRhcmdldFg6IG51bWJlciwgdGFyZ2V0WjogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgZW50cnkgPSB0aGlzLmJ1aWxkaW5nTWVzaGVzLmdldCh1aWQpO1xuICAgIGlmICghZW50cnkpIHJldHVybjtcbiAgICBjb25zdCBkeCA9IHRhcmdldFggLSBlbnRyeS5ncm91cC5wb3NpdGlvbi54O1xuICAgIGNvbnN0IGR6ID0gdGFyZ2V0WiAtIGVudHJ5Lmdyb3VwLnBvc2l0aW9uLno7XG4gICAgZW50cnkuZ3JvdXAucm90YXRpb24ueSA9IE1hdGguYXRhbjIoZHgsIGR6KSArIE1hdGguUEk7XG4gIH1cblxuICAvLyAtLS0gUG9pbnRlciBQaWNraW5nIC0tLVxuICBwcml2YXRlIGJpbmRQb2ludGVyRXZlbnRzKCk6IHZvaWQge1xuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgKGUpID0+IHtcbiAgICAgIHRoaXMucG9pbnRlckRvd25Qb3MgPSB7IHg6IGUuY2xpZW50WCwgeTogZS5jbGllbnRZIH07XG4gICAgICB0aGlzLnBvaW50ZXJNb3ZlZCA9IGZhbHNlO1xuICAgIH0pO1xuXG4gICAgdGhpcy5jYW52YXMuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcm1vdmUnLCAoZSkgPT4ge1xuICAgICAgY29uc3QgZHggPSBlLmNsaWVudFggLSB0aGlzLnBvaW50ZXJEb3duUG9zLng7XG4gICAgICBjb25zdCBkeSA9IGUuY2xpZW50WSAtIHRoaXMucG9pbnRlckRvd25Qb3MueTtcbiAgICAgIGlmIChNYXRoLmh5cG90KGR4LCBkeSkgPiA4KSB0aGlzLnBvaW50ZXJNb3ZlZCA9IHRydWU7XG5cbiAgICAgIGlmICh0aGlzLmdob3N0VHlwZSkge1xuICAgICAgICBjb25zdCBoaXQgPSB0aGlzLnJheWNhc3RHcm91bmQoZS5jbGllbnRYLCBlLmNsaWVudFkpO1xuICAgICAgICBpZiAoaGl0KSB7XG4gICAgICAgICAgY29uc3QgeyBneCwgZ3ogfSA9IHRoaXMud29ybGRUb0dyaWQoaGl0LngsIGhpdC56KTtcbiAgICAgICAgICB0aGlzLmdob3N0R3JpZFggPSBNYXRoLm1heCgwLCBNYXRoLm1pbihHUklEX1NJWkUgLSAxLCBneCkpO1xuICAgICAgICAgIHRoaXMuZ2hvc3RHcmlkWiA9IE1hdGgubWF4KDAsIE1hdGgubWluKEdSSURfU0laRSAtIDEsIGd6KSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9KTtcblxuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJ1cCcsIChlKSA9PiB7XG4gICAgICBpZiAodGhpcy5wb2ludGVyTW92ZWQpIHJldHVybjtcbiAgICAgIGlmIChlLmJ1dHRvbiAhPT0gMCAmJiBlLnBvaW50ZXJUeXBlID09PSAnbW91c2UnKSByZXR1cm47XG5cbiAgICAgIGNvbnN0IGhpdEdyb3VuZCA9IHRoaXMucmF5Y2FzdEdyb3VuZChlLmNsaWVudFgsIGUuY2xpZW50WSk7XG4gICAgICBpZiAoIWhpdEdyb3VuZCkgcmV0dXJuO1xuXG4gICAgICAvLyBJZiBwbGFjaW5nIGEgYnVpbGRpbmcgb3IgZGVwbG95aW5nIGluIGJhdHRsZSwgcHJpb3JpdGl6ZSB0aWxlIGNsaWNrXG4gICAgICBpZiAodGhpcy5naG9zdFR5cGUgfHwgdGhpcy5kZXBsb3lSaW5nR3JvdXAudmlzaWJsZSkge1xuICAgICAgICBjb25zdCB7IGd4LCBneiB9ID0gdGhpcy53b3JsZFRvR3JpZChoaXRHcm91bmQueCwgaGl0R3JvdW5kLnopO1xuICAgICAgICB0aGlzLm9uVGlsZUNsaWNrPy4oZ3gsIGd6LCBoaXRHcm91bmQueCwgaGl0R3JvdW5kLnopO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG5cbiAgICAgIC8vIENoZWNrIGJ1aWxkaW5nIGhpdCBmaXJzdFxuICAgICAgY29uc3QgdWlkID0gdGhpcy5yYXljYXN0QnVpbGRpbmcoZS5jbGllbnRYLCBlLmNsaWVudFkpO1xuICAgICAgaWYgKHVpZCkge1xuICAgICAgICB0aGlzLm9uQnVpbGRpbmdDbGljaz8uKHVpZCk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBjb25zdCB7IGd4LCBneiB9ID0gdGhpcy53b3JsZFRvR3JpZChoaXRHcm91bmQueCwgaGl0R3JvdW5kLnopO1xuICAgICAgICB0aGlzLm9uVGlsZUNsaWNrPy4oZ3gsIGd6LCBoaXRHcm91bmQueCwgaGl0R3JvdW5kLnopO1xuICAgICAgfVxuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSByYXljYXN0R3JvdW5kKGNsaWVudFg6IG51bWJlciwgY2xpZW50WTogbnVtYmVyKTogVEhSRUUuVmVjdG9yMyB8IG51bGwge1xuICAgIGNvbnN0IHJlY3QgPSB0aGlzLmNhbnZhcy5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTtcbiAgICB0aGlzLnBvaW50ZXJOZGMueCA9ICgoY2xpZW50WCAtIHJlY3QubGVmdCkgLyByZWN0LndpZHRoKSAqIDIgLSAxO1xuICAgIHRoaXMucG9pbnRlck5kYy55ID0gLSgoY2xpZW50WSAtIHJlY3QudG9wKSAvIHJlY3QuaGVpZ2h0KSAqIDIgKyAxO1xuICAgIHRoaXMucmF5Y2FzdGVyLnNldEZyb21DYW1lcmEodGhpcy5wb2ludGVyTmRjLCB0aGlzLmNhbWVyYSk7XG4gICAgY29uc3QgaGl0cyA9IHRoaXMucmF5Y2FzdGVyLmludGVyc2VjdE9iamVjdCh0aGlzLmdyb3VuZFBsYW5lLCBmYWxzZSk7XG4gICAgcmV0dXJuIGhpdHMubGVuZ3RoID4gMCA/IGhpdHNbMF0ucG9pbnQgOiBudWxsO1xuICB9XG5cbiAgcHJpdmF0ZSByYXljYXN0QnVpbGRpbmcoY2xpZW50WDogbnVtYmVyLCBjbGllbnRZOiBudW1iZXIpOiBzdHJpbmcgfCBudWxsIHtcbiAgICBjb25zdCByZWN0ID0gdGhpcy5jYW52YXMuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7XG4gICAgdGhpcy5wb2ludGVyTmRjLnggPSAoKGNsaWVudFggLSByZWN0LmxlZnQpIC8gcmVjdC53aWR0aCkgKiAyIC0gMTtcbiAgICB0aGlzLnBvaW50ZXJOZGMueSA9IC0oKGNsaWVudFkgLSByZWN0LnRvcCkgLyByZWN0LmhlaWdodCkgKiAyICsgMTtcbiAgICB0aGlzLnJheWNhc3Rlci5zZXRGcm9tQ2FtZXJhKHRoaXMucG9pbnRlck5kYywgdGhpcy5jYW1lcmEpO1xuICAgIGNvbnN0IGhpdHMgPSB0aGlzLnJheWNhc3Rlci5pbnRlcnNlY3RPYmplY3RzKHRoaXMuY2l0eUdyb3VwLmNoaWxkcmVuLCB0cnVlKTtcbiAgICBmb3IgKGNvbnN0IGggb2YgaGl0cykge1xuICAgICAgbGV0IGN1cjogVEhSRUUuT2JqZWN0M0QgfCBudWxsID0gaC5vYmplY3Q7XG4gICAgICB3aGlsZSAoY3VyKSB7XG4gICAgICAgIGlmIChjdXIudXNlckRhdGE/LmJ1aWxkaW5nVWlkKSByZXR1cm4gY3VyLnVzZXJEYXRhLmJ1aWxkaW5nVWlkIGFzIHN0cmluZztcbiAgICAgICAgY3VyID0gY3VyLnBhcmVudDtcbiAgICAgIH1cbiAgICB9XG4gICAgcmV0dXJuIG51bGw7XG4gIH1cblxuICBnZXRHaG9zdEdyaWRDb29yZHMoKTogeyBneDogbnVtYmVyOyBnejogbnVtYmVyIH0ge1xuICAgIHJldHVybiB7IGd4OiB0aGlzLmdob3N0R3JpZFgsIGd6OiB0aGlzLmdob3N0R3JpZFogfTtcbiAgfVxuXG4gIC8vIC0tLSBGcmFtZSBVcGRhdGUgJiBQcm9qZWN0ZWQgT3ZlcmxheXMgLS0tXG4gIHVwZGF0ZShkdDogbnVtYmVyLCBiYXR0bGVNb2RlOiBib29sZWFuLCBpc0hvbWVDaXR5OiBib29sZWFuLCBzb2xkaWVyczogQWN0aXZlU29sZGllclZpc3VhbFtdKTogdm9pZCB7XG4gICAgdGhpcy53YXRlclVuaWZvcm1zLnVUaW1lLnZhbHVlICs9IGR0O1xuXG4gICAgLy8gR2VudGxlIHRpdGxlIGF1dG8tb3JiaXRcbiAgICBpZiAodGhpcy50aXRsZUF1dG9PcmJpdCkge1xuICAgICAgY29uc3QgYW5nbGUgPSBkdCAqIDAuMTg7XG4gICAgICBjb25zdCB4ID0gdGhpcy5jYW1lcmEucG9zaXRpb24ueDtcbiAgICAgIGNvbnN0IHogPSB0aGlzLmNhbWVyYS5wb3NpdGlvbi56O1xuICAgICAgdGhpcy5jYW1lcmEucG9zaXRpb24ueCA9IHggKiBNYXRoLmNvcyhhbmdsZSkgLSB6ICogTWF0aC5zaW4oYW5nbGUpO1xuICAgICAgdGhpcy5jYW1lcmEucG9zaXRpb24ueiA9IHggKiBNYXRoLnNpbihhbmdsZSkgKyB6ICogTWF0aC5jb3MoYW5nbGUpO1xuICAgICAgdGhpcy5jYW1lcmEubG9va0F0KDAsIDAsIDApO1xuICAgIH0gZWxzZSB7XG4gICAgICAvLyBDbGFtcCBvcmJpdCB0YXJnZXQgaW5zaWRlIHBsYXlhYmxlIHdvcmxkXG4gICAgICBjb25zdCBsaW0gPSAxNztcbiAgICAgIHRoaXMuY29udHJvbHMudGFyZ2V0LnggPSBNYXRoLm1heCgtbGltLCBNYXRoLm1pbihsaW0sIHRoaXMuY29udHJvbHMudGFyZ2V0LngpKTtcbiAgICAgIHRoaXMuY29udHJvbHMudGFyZ2V0LnogPSBNYXRoLm1heCgtbGltLCBNYXRoLm1pbihsaW0sIHRoaXMuY29udHJvbHMudGFyZ2V0LnopKTtcbiAgICAgIHRoaXMuY29udHJvbHMudGFyZ2V0LnkgPSAwO1xuICAgICAgdGhpcy5jb250cm9scy51cGRhdGUoKTtcbiAgICB9XG5cbiAgICAvLyBNb3ZlIGJvYXRzIGFsb25nIHRoZSByaXZlclxuICAgIGZvciAoY29uc3QgYiBvZiB0aGlzLmJvYXRzKSB7XG4gICAgICBiLnogKz0gYi5zcGVlZCAqIGIuZGlyICogZHQ7XG4gICAgICBpZiAoYi56ID4gMzIpIGIueiA9IC0zMjtcbiAgICAgIGlmIChiLnogPCAtMzIpIGIueiA9IDMyO1xuICAgICAgYi5vYmoucG9zaXRpb24ueiA9IGIuejtcbiAgICB9XG5cbiAgICAvLyBVcGRhdGUgcGFydGljbGVzXG4gICAgZm9yIChjb25zdCBwIG9mIHRoaXMucGFydGljbGVzKSB7XG4gICAgICBpZiAoIXAuYWN0aXZlKSBjb250aW51ZTtcbiAgICAgIHAubGlmZSArPSBkdDtcbiAgICAgIGlmIChwLmxpZmUgPj0gcC5tYXhMaWZlKSB7XG4gICAgICAgIHAuYWN0aXZlID0gZmFsc2U7XG4gICAgICAgIHAubWVzaC52aXNpYmxlID0gZmFsc2U7XG4gICAgICAgIGNvbnRpbnVlO1xuICAgICAgfVxuICAgICAgcC52eSAtPSA5LjUgKiBkdDtcbiAgICAgIHAubWVzaC5wb3NpdGlvbi54ICs9IHAudnggKiBkdDtcbiAgICAgIHAubWVzaC5wb3NpdGlvbi55ID0gTWF0aC5tYXgoMC4wNSwgcC5tZXNoLnBvc2l0aW9uLnkgKyBwLnZ5ICogZHQpO1xuICAgICAgcC5tZXNoLnBvc2l0aW9uLnogKz0gcC52eiAqIGR0O1xuICAgICAgY29uc3QgZmFkZSA9IDEgLSBwLmxpZmUgLyBwLm1heExpZmU7XG4gICAgICBwLm1lc2guc2NhbGUuc2V0U2NhbGFyKE1hdGgubWF4KDAuMDUsIGZhZGUpKTtcbiAgICB9XG5cbiAgICAvLyBVcGRhdGUgcHJvamVjdGlsZXNcbiAgICBmb3IgKGNvbnN0IHByIG9mIHRoaXMucHJvamVjdGlsZXMpIHtcbiAgICAgIGlmICghcHIuYWN0aXZlKSBjb250aW51ZTtcbiAgICAgIHByLnQgKz0gZHQgLyBwci5kdXJhdGlvbjtcbiAgICAgIGlmIChwci50ID49IDEpIHtcbiAgICAgICAgcHIuYWN0aXZlID0gZmFsc2U7XG4gICAgICAgIHByLm1lc2gudmlzaWJsZSA9IGZhbHNlO1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cbiAgICAgIGNvbnN0IHUgPSBwci50O1xuICAgICAgY29uc3QgYXJjID0gTWF0aC5zaW4odSAqIE1hdGguUEkpICogMS4xO1xuICAgICAgcHIubWVzaC5wb3NpdGlvbi5zZXQoXG4gICAgICAgIHByLnN0YXJ0WCArIChwci5lbmRYIC0gcHIuc3RhcnRYKSAqIHUsXG4gICAgICAgIHByLnN0YXJ0WSArIChwci5lbmRZIC0gcHIuc3RhcnRZKSAqIHUgKyBhcmMsXG4gICAgICAgIHByLnN0YXJ0WiArIChwci5lbmRaIC0gcHIuc3RhcnRaKSAqIHVcbiAgICAgICk7XG4gICAgfVxuXG4gICAgLy8gVXBkYXRlIGJ1aWxkaW5nIGNvbnN0cnVjdGlvbiByaXNlIGFuaW1hdGlvblxuICAgIGNvbnN0IG5vdyA9IERhdGUubm93KCk7XG4gICAgZm9yIChjb25zdCBlbnRyeSBvZiB0aGlzLmJ1aWxkaW5nTWVzaGVzLnZhbHVlcygpKSB7XG4gICAgICBpZiAoZW50cnkuZGF0YS5idWlsZENvbXBsZXRlQXQgPiBub3cpIHtcbiAgICAgICAgdGhpcy5hcHBseUJ1aWxkaW5nTGV2ZWxTY2FsZShlbnRyeS5ncm91cCwgZW50cnkuZGF0YSk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgdGhpcy51cGRhdGVXb3JsZE92ZXJsYXlzKGJhdHRsZU1vZGUsIGlzSG9tZUNpdHksIHNvbGRpZXJzKTtcbiAgfVxuXG4gIHByaXZhdGUgcHJvalZlYyA9IG5ldyBUSFJFRS5WZWN0b3IzKCk7XG4gIHByaXZhdGUgb3ZlcmxheVRocm90dGxlID0gMDtcblxuICBwcml2YXRlIHVwZGF0ZVdvcmxkT3ZlcmxheXMoYmF0dGxlTW9kZTogYm9vbGVhbiwgaXNIb21lQ2l0eTogYm9vbGVhbiwgc29sZGllcnM6IEFjdGl2ZVNvbGRpZXJWaXN1YWxbXSk6IHZvaWQge1xuICAgIGlmICh0aGlzLnRpdGxlQXV0b09yYml0KSB7XG4gICAgICBpZiAodGhpcy5vdmVybGF5RWwuaW5uZXJIVE1MICE9PSAnJykgdGhpcy5vdmVybGF5RWwuaW5uZXJIVE1MID0gJyc7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgdGhpcy5vdmVybGF5VGhyb3R0bGUrKztcbiAgICBpZiAodGhpcy5vdmVybGF5VGhyb3R0bGUgJSAyICE9PSAwKSByZXR1cm47XG5cbiAgICBjb25zdCB3ID0gdGhpcy5jYW52YXMuY2xpZW50V2lkdGg7XG4gICAgY29uc3QgaCA9IHRoaXMuY2FudmFzLmNsaWVudEhlaWdodDtcbiAgICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xuICAgIGNvbnN0IGZyYWdtZW50czogc3RyaW5nW10gPSBbXTtcbiAgICBjb25zdCBwbGFjZWRCb3hlczogQXJyYXk8eyB4OiBudW1iZXI7IHk6IG51bWJlcjsgaHc6IG51bWJlcjsgaGg6IG51bWJlciB9PiA9IFtdO1xuXG4gICAgY29uc3Qgb3ZlcmxhcHNFeGlzdGluZyA9IChjeDogbnVtYmVyLCBjeTogbnVtYmVyLCBodzogbnVtYmVyLCBoaDogbnVtYmVyKTogYm9vbGVhbiA9PiB7XG4gICAgICBmb3IgKGNvbnN0IGJveCBvZiBwbGFjZWRCb3hlcykge1xuICAgICAgICBpZiAoTWF0aC5hYnMoY3ggLSBib3gueCkgPCBodyArIGJveC5odyArIDYgJiYgTWF0aC5hYnMoY3kgLSBib3gueSkgPCBoaCArIGJveC5oaCArIDYpIHtcbiAgICAgICAgICByZXR1cm4gdHJ1ZTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgcmV0dXJuIGZhbHNlO1xuICAgIH07XG5cbiAgICAvLyAxLiBCdWlsZGluZ3M6IGNvbnN0cnVjdGlvbiB0aW1lcnMsIHJlYWR5LXRvLWNvbGxlY3QgYmFkZ2VzIChob21lKSwgb3IgSFAgYmFycyAoYmF0dGxlL2RhbWFnZWQpXG4gICAgZm9yIChjb25zdCBlbnRyeSBvZiB0aGlzLmJ1aWxkaW5nTWVzaGVzLnZhbHVlcygpKSB7XG4gICAgICBjb25zdCBiID0gZW50cnkuZGF0YTtcbiAgICAgIGlmIChiLnR5cGUgPT09ICdyb2FkJykgY29udGludWU7XG4gICAgICBjb25zdCBkZWYgPSBCVUlMRElOR1NbYi50eXBlXTtcbiAgICAgIGNvbnN0IHdvcmxkWSA9IGIudHlwZSA9PT0gJ2NpdHlfaGFsbCcgPyAzLjkgOiAyLjM7XG4gICAgICB0aGlzLnByb2pWZWMuc2V0KGVudHJ5Lmdyb3VwLnBvc2l0aW9uLngsIHdvcmxkWSwgZW50cnkuZ3JvdXAucG9zaXRpb24ueik7XG4gICAgICB0aGlzLnByb2pWZWMucHJvamVjdCh0aGlzLmNhbWVyYSk7XG4gICAgICBpZiAodGhpcy5wcm9qVmVjLnogPiAxKSBjb250aW51ZTtcbiAgICAgIGNvbnN0IHN4ID0gKHRoaXMucHJvalZlYy54ICogMC41ICsgMC41KSAqIHc7XG4gICAgICBjb25zdCBzeSA9ICgtdGhpcy5wcm9qVmVjLnkgKiAwLjUgKyAwLjUpICogaDtcbiAgICAgIGlmIChzeCA8IDYwIHx8IHN4ID4gdyAtIDYwIHx8IHN5IDwgOTUgfHwgc3kgPiBoIC0gOTUpIGNvbnRpbnVlO1xuXG4gICAgICBpZiAoYmF0dGxlTW9kZSB8fCBiLmhwIDwgYi5tYXhIcCkge1xuICAgICAgICBpZiAoYi5ocCA+IDAgJiYgKGIuaHAgPCBiLm1heEhwIHx8IGIudHlwZSA9PT0gJ2NpdHlfaGFsbCcpKSB7XG4gICAgICAgICAgY29uc3QgcGN0ID0gTWF0aC5tYXgoMCwgTWF0aC5taW4oMTAwLCBNYXRoLnJvdW5kKChiLmhwIC8gYi5tYXhIcCkgKiAxMDApKSk7XG4gICAgICAgICAgY29uc3QgYmFyQ29sID0gcGN0ID4gNTUgPyAnIzIyYzU1ZScgOiBwY3QgPiAyNSA/ICcjZjU5ZTBiJyA6ICcjZWY0NDQ0JztcbiAgICAgICAgICBmcmFnbWVudHMucHVzaChcbiAgICAgICAgICAgIGA8ZGl2IGNsYXNzPVwiaHAtYmFyLWZsb2F0XCIgc3R5bGU9XCJsZWZ0OiR7c3gudG9GaXhlZCgxKX1weDt0b3A6JHtzeS50b0ZpeGVkKDEpfXB4XCI+PGRpdiBjbGFzcz1cImhwLWJhci1maWxsXCIgc3R5bGU9XCJ3aWR0aDoke3BjdH0lO2JhY2tncm91bmQ6JHtiYXJDb2x9XCI+PC9kaXY+PC9kaXY+YFxuICAgICAgICAgICk7XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSBpZiAoaXNIb21lQ2l0eSkge1xuICAgICAgICBpZiAoYi5idWlsZENvbXBsZXRlQXQgPiBub3cpIHtcbiAgICAgICAgICBpZiAob3ZlcmxhcHNFeGlzdGluZyhzeCwgc3kgLSAxNCwgMzQsIDE0KSkgY29udGludWU7XG4gICAgICAgICAgcGxhY2VkQm94ZXMucHVzaCh7IHg6IHN4LCB5OiBzeSAtIDE0LCBodzogMzQsIGhoOiAxNCB9KTtcbiAgICAgICAgICBjb25zdCByZW0gPSBNYXRoLmNlaWwoKGIuYnVpbGRDb21wbGV0ZUF0IC0gbm93KSAvIDEwMDApO1xuICAgICAgICAgIGZyYWdtZW50cy5wdXNoKFxuICAgICAgICAgICAgYDxkaXYgY2xhc3M9XCJidWlsZC1wcm9ncmVzcy1mbG9hdFwiIHN0eWxlPVwibGVmdDoke3N4LnRvRml4ZWQoMSl9cHg7dG9wOiR7c3kudG9GaXhlZCgxKX1weFwiPlx1RDgzRFx1REQyOCAke3JlbX1zPC9kaXY+YFxuICAgICAgICAgICk7XG4gICAgICAgIH0gZWxzZSBpZiAoZGVmLnByb2R1Y2VzICYmIGIuc3RvcmVkUHJvZHVjdGlvbiA+PSAxNSkge1xuICAgICAgICAgIGlmIChvdmVybGFwc0V4aXN0aW5nKHN4LCBzeSAtIDE2LCA0MiwgMTYpKSBjb250aW51ZTtcbiAgICAgICAgICBwbGFjZWRCb3hlcy5wdXNoKHsgeDogc3gsIHk6IHN5IC0gMTYsIGh3OiA0MiwgaGg6IDE2IH0pO1xuICAgICAgICAgIGNvbnN0IGljbyA9XG4gICAgICAgICAgICBkZWYucHJvZHVjZXMucmVzb3VyY2UgPT09ICdjb2lucydcbiAgICAgICAgICAgICAgPyAnXHVEODNFXHVERTk5J1xuICAgICAgICAgICAgICA6IGRlZi5wcm9kdWNlcy5yZXNvdXJjZSA9PT0gJ21hdGVyaWFscydcbiAgICAgICAgICAgICAgPyAnXHVEODNFXHVEREYxJ1xuICAgICAgICAgICAgICA6IGRlZi5wcm9kdWNlcy5yZXNvdXJjZSA9PT0gJ2Zvb2QnXG4gICAgICAgICAgICAgID8gJ1x1RDgzQ1x1REYzRSdcbiAgICAgICAgICAgICAgOiAnXHUyNkExJztcbiAgICAgICAgICBmcmFnbWVudHMucHVzaChcbiAgICAgICAgICAgIGA8YnV0dG9uIGNsYXNzPVwiY29sbGVjdC1iYWRnZVwiIGRhdGEtY29sbGVjdC11aWQ9XCIke2IudWlkfVwiIHN0eWxlPVwibGVmdDoke3N4LnRvRml4ZWQoMSl9cHg7dG9wOiR7c3kudG9GaXhlZCgxKX1weFwiPiR7aWNvfSArJHtNYXRoLmZsb29yKGIuc3RvcmVkUHJvZHVjdGlvbil9PC9idXR0b24+YFxuICAgICAgICAgICk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyAyLiBBY3RpdmUgYmF0dGxlIHNvbGRpZXJzIEhQIGJhcnNcbiAgICBpZiAoYmF0dGxlTW9kZSkge1xuICAgICAgZm9yIChjb25zdCBzIG9mIHNvbGRpZXJzKSB7XG4gICAgICAgIGlmIChzLmhwIDw9IDAgfHwgcy5ocCA+PSBzLm1heEhwKSBjb250aW51ZTtcbiAgICAgICAgdGhpcy5wcm9qVmVjLnNldChzLngsIHMudW5pdFR5cGUgPT09ICdkcm9uZScgPyAyLjEgOiAxLjM1LCBzLnopO1xuICAgICAgICB0aGlzLnByb2pWZWMucHJvamVjdCh0aGlzLmNhbWVyYSk7XG4gICAgICAgIGlmICh0aGlzLnByb2pWZWMueiA+IDEpIGNvbnRpbnVlO1xuICAgICAgICBjb25zdCBzeCA9ICh0aGlzLnByb2pWZWMueCAqIDAuNSArIDAuNSkgKiB3O1xuICAgICAgICBjb25zdCBzeSA9ICgtdGhpcy5wcm9qVmVjLnkgKiAwLjUgKyAwLjUpICogaDtcbiAgICAgICAgY29uc3QgcGN0ID0gTWF0aC5tYXgoMCwgTWF0aC5yb3VuZCgocy5ocCAvIHMubWF4SHApICogMTAwKSk7XG4gICAgICAgIGZyYWdtZW50cy5wdXNoKFxuICAgICAgICAgIGA8ZGl2IGNsYXNzPVwiaHAtYmFyLWZsb2F0XCIgc3R5bGU9XCJsZWZ0OiR7c3gudG9GaXhlZCgxKX1weDt0b3A6JHtzeS50b0ZpeGVkKDEpfXB4O3dpZHRoOjM2cHg7aGVpZ2h0OjVweFwiPjxkaXYgY2xhc3M9XCJocC1iYXItZmlsbFwiIHN0eWxlPVwid2lkdGg6JHtwY3R9JTtiYWNrZ3JvdW5kOiMzOGJkZjhcIj48L2Rpdj48L2Rpdj5gXG4gICAgICAgICk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgdGhpcy5vdmVybGF5RWwuaW5uZXJIVE1MID0gZnJhZ21lbnRzLmpvaW4oJycpO1xuICAgIHRoaXMub3ZlcmxheUVsLnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdbZGF0YS1jb2xsZWN0LXVpZF0nKS5mb3JFYWNoKChidG4pID0+IHtcbiAgICAgIGJ0bi5vbmNsaWNrID0gKGV2KSA9PiB7XG4gICAgICAgIGV2LnN0b3BQcm9wYWdhdGlvbigpO1xuICAgICAgICBjb25zdCB1aWQgPSBidG4uZGF0YXNldC5jb2xsZWN0VWlkO1xuICAgICAgICBpZiAodWlkKSB0aGlzLm9uQ29sbGVjdEJhZGdlQ2xpY2s/Lih1aWQpO1xuICAgICAgfTtcbiAgICB9KTtcbiAgfVxuXG4gIHJlbmRlcigpOiB2b2lkIHtcbiAgICB0aGlzLnJlbmRlcmVyLnJlbmRlcih0aGlzLnNjZW5lLCB0aGlzLmNhbWVyYSk7XG4gIH1cblxuICBoYW5kbGVSZXNpemUoKTogdm9pZCB7XG4gICAgY29uc3QgdyA9IHdpbmRvdy5pbm5lcldpZHRoO1xuICAgIGNvbnN0IGggPSB3aW5kb3cuaW5uZXJIZWlnaHQ7XG4gICAgdGhpcy5jYW1lcmEuYXNwZWN0ID0gdyAvIGg7XG4gICAgdGhpcy5jYW1lcmEudXBkYXRlUHJvamVjdGlvbk1hdHJpeCgpO1xuICAgIHRoaXMucmVuZGVyZXIuc2V0U2l6ZSh3LCBoLCBmYWxzZSk7XG4gIH1cblxuICBkaXNwb3NlKCk6IHZvaWQge1xuICAgIHdpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKCdyZXNpemUnLCB0aGlzLnJlc2l6ZUhhbmRsZXIpO1xuICAgIHRoaXMuY29udHJvbHMuZGlzcG9zZSgpO1xuICAgIHRoaXMucmVuZGVyZXIuZGlzcG9zZSgpO1xuICB9XG59XG4iLCAiaW1wb3J0ICogYXMgVEhSRUUgZnJvbSAndGhyZWUnO1xuXG5leHBvcnQgaW50ZXJmYWNlIFdhcm11cE9wdGlvbnMge1xuICByZW5kZXJlcjogVEhSRUUuV2ViR0xSZW5kZXJlcjtcbiAgc2NlbmU6IFRIUkVFLlNjZW5lO1xuICBjYW1lcmE6IFRIUkVFLkNhbWVyYTtcbiAgZGVmZXJyZWRPYmplY3RzPzogVEhSRUUuT2JqZWN0M0RbXTtcbiAgdGV4dHVyZXM/OiBUSFJFRS5UZXh0dXJlW107XG59XG5cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiB3YXJtdXBTaGFkZXJzKHtcbiAgcmVuZGVyZXIsXG4gIHNjZW5lLFxuICBjYW1lcmEsXG4gIGRlZmVycmVkT2JqZWN0cyA9IFtdLFxuICB0ZXh0dXJlcyA9IFtdLFxufTogV2FybXVwT3B0aW9ucyk6IFByb21pc2U8dm9pZD4ge1xuICBjb25zdCBzYXZlZFN0YXRlOiBBcnJheTx7XG4gICAgb2JqOiBUSFJFRS5PYmplY3QzRDtcbiAgICB2aXNpYmxlOiBib29sZWFuO1xuICAgIGZydXN0dW1DdWxsZWQ6IGJvb2xlYW47XG4gIH0+ID0gW107XG5cbiAgY29uc3QgbGl2ZVZpc2libGVMaWdodHMgPSBuZXcgU2V0PFRIUkVFLkxpZ2h0PigpO1xuICBzY2VuZS50cmF2ZXJzZVZpc2libGUoKG9iaikgPT4ge1xuICAgIGlmIChvYmogaW5zdGFuY2VvZiBUSFJFRS5MaWdodCkgbGl2ZVZpc2libGVMaWdodHMuYWRkKG9iaik7XG4gIH0pO1xuXG4gIGNvbnN0IHN0YWdpbmdHcm91cCA9IG5ldyBUSFJFRS5Hcm91cCgpO1xuICBzdGFnaW5nR3JvdXAubmFtZSA9ICdfU2hhZGVyV2FybXVwU3RhZ2luZyc7XG4gIGZvciAoY29uc3Qgb2JqIG9mIGRlZmVycmVkT2JqZWN0cykge1xuICAgIGlmICghb2JqLnBhcmVudCkgc3RhZ2luZ0dyb3VwLmFkZChvYmopO1xuICB9XG4gIGlmIChzdGFnaW5nR3JvdXAuY2hpbGRyZW4ubGVuZ3RoID4gMCkgc2NlbmUuYWRkKHN0YWdpbmdHcm91cCk7XG5cbiAgdHJ5IHtcbiAgICBzY2VuZS50cmF2ZXJzZSgob2JqKSA9PiB7XG4gICAgICBpZiAob2JqIGluc3RhbmNlb2YgVEhSRUUuTGlnaHQpIHtcbiAgICAgICAgaWYgKG9iai52aXNpYmxlICYmICFsaXZlVmlzaWJsZUxpZ2h0cy5oYXMob2JqKSkge1xuICAgICAgICAgIHNhdmVkU3RhdGUucHVzaCh7IG9iaiwgdmlzaWJsZTogb2JqLnZpc2libGUsIGZydXN0dW1DdWxsZWQ6IG9iai5mcnVzdHVtQ3VsbGVkIH0pO1xuICAgICAgICAgIG9iai52aXNpYmxlID0gZmFsc2U7XG4gICAgICAgIH1cbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgaWYgKG9iaiBpbnN0YW5jZW9mIFRIUkVFLkNhbWVyYSkgcmV0dXJuO1xuICAgICAgaWYgKCFvYmoudmlzaWJsZSB8fCBvYmouZnJ1c3R1bUN1bGxlZCkge1xuICAgICAgICBzYXZlZFN0YXRlLnB1c2goeyBvYmosIHZpc2libGU6IG9iai52aXNpYmxlLCBmcnVzdHVtQ3VsbGVkOiBvYmouZnJ1c3R1bUN1bGxlZCB9KTtcbiAgICAgICAgb2JqLnZpc2libGUgPSB0cnVlO1xuICAgICAgICBvYmouZnJ1c3R1bUN1bGxlZCA9IGZhbHNlO1xuICAgICAgfVxuICAgIH0pO1xuXG4gICAgZm9yIChjb25zdCB0ZXggb2YgdGV4dHVyZXMpIHJlbmRlcmVyLmluaXRUZXh0dXJlKHRleCk7XG5cbiAgICBhd2FpdCByZW5kZXJlci5jb21waWxlQXN5bmMoc2NlbmUsIGNhbWVyYSk7XG4gICAgcmVuZGVyZXIucmVuZGVyKHNjZW5lLCBjYW1lcmEpO1xuICAgIGF3YWl0IG5ldyBQcm9taXNlPHZvaWQ+KChyZXNvbHZlKSA9PiByZXF1ZXN0QW5pbWF0aW9uRnJhbWUoKCkgPT4gcmVzb2x2ZSgpKSk7XG4gIH0gZmluYWxseSB7XG4gICAgZm9yIChjb25zdCBlbnRyeSBvZiBzYXZlZFN0YXRlKSB7XG4gICAgICBlbnRyeS5vYmoudmlzaWJsZSA9IGVudHJ5LnZpc2libGU7XG4gICAgICBlbnRyeS5vYmouZnJ1c3R1bUN1bGxlZCA9IGVudHJ5LmZydXN0dW1DdWxsZWQ7XG4gICAgfVxuICAgIGlmIChzdGFnaW5nR3JvdXAucGFyZW50KSB7XG4gICAgICBmb3IgKGNvbnN0IGNoaWxkIG9mIFsuLi5zdGFnaW5nR3JvdXAuY2hpbGRyZW5dKSBzdGFnaW5nR3JvdXAucmVtb3ZlKGNoaWxkKTtcbiAgICAgIHNjZW5lLnJlbW92ZShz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
