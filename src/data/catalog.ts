import type {
  BuildingDefinition,
  BuildingTypeId,
  MissionProgress,
  PlacedBuilding,
  ResourceCost,
  ShopItem,
  UnitDefinition,
  UnitTypeId,
} from '../types';

export const GRID_SIZE = 16; // 16x16 grid, tile size 2.0 world units
export const TILE_SIZE = 2.0;

export const LAND_ZONES: Array<{
  id: string;
  name: string;
  costCoins: number;
  costMaterials: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}> = [
  { id: 'center', name: 'Central District', costCoins: 0, costMaterials: 0, minX: 3, maxX: 12, minZ: 3, maxZ: 12 },
  { id: 'north', name: 'North Highlands', costCoins: 450, costMaterials: 220, minX: 3, maxX: 12, minZ: 0, maxZ: 2 },
  { id: 'south', name: 'South Harbor', costCoins: 450, costMaterials: 220, minX: 3, maxX: 12, minZ: 13, maxZ: 15 },
  { id: 'west', name: 'West Valley', costCoins: 550, costMaterials: 260, minX: 0, maxX: 2, minZ: 0, maxZ: 15 },
  { id: 'east', name: 'East Riverside', costCoins: 550, costMaterials: 260, minX: 13, maxX: 15, minZ: 0, maxZ: 15 },
];

export const BUILDINGS: Record<BuildingTypeId, BuildingDefinition> = {
  city_hall: {
    id: 'city_hall',
    name: 'City Hall',
    category: 'special',
    modelName: 'CityHall',
    footprint: 2,
    description: 'Heart of your metropolis and primary objective in battles. Unlocks higher building levels.',
    cost: { coins: 0, materials: 0 },
    buildTimeSec: 0,
    baseHp: 1400,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: 'coins', amountPerCycle: 60, cycleSec: 20 },
    populationBonus: 20,
    colorHex: '#f59e0b',
  },
  residential: {
    id: 'residential',
    name: 'Villa Residence',
    category: 'residential',
    modelName: 'Residential',
    footprint: 1,
    description: 'Houses citizens to increase your city population capacity and tax income.',
    cost: { coins: 120, materials: 60 },
    buildTimeSec: 6,
    baseHp: 380,
    maxLevel: 5,
    unlockLevel: 1,
    populationBonus: 18,
    produces: { resource: 'coins', amountPerCycle: 25, cycleSec: 18 },
    energyUse: 4,
    colorHex: '#f97316',
  },
  commercial: {
    id: 'commercial',
    name: 'Trade Plaza',
    category: 'commercial',
    modelName: 'Commercial',
    footprint: 1,
    description: 'Vibrant commercial center generating steady Coins for expansion and army training.',
    cost: { coins: 160, materials: 90 },
    buildTimeSec: 8,
    baseHp: 440,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: 'coins', amountPerCycle: 75, cycleSec: 16 },
    energyUse: 8,
    colorHex: '#06b6d4',
  },
  industrial: {
    id: 'industrial',
    name: 'Material Factory',
    category: 'industrial',
    modelName: 'Industrial',
    footprint: 1,
    description: 'Refines steel and concrete to produce Building Materials.',
    cost: { coins: 180, materials: 50 },
    buildTimeSec: 8,
    baseHp: 520,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: 'materials', amountPerCycle: 65, cycleSec: 16 },
    energyUse: 10,
    colorHex: '#ea580c',
  },
  power_plant: {
    id: 'power_plant',
    name: 'Solar Power Plant',
    category: 'industrial',
    modelName: 'PowerPlant',
    footprint: 1,
    description: 'Clean energy station producing Energy to power city districts.',
    cost: { coins: 170, materials: 95 },
    buildTimeSec: 7,
    baseHp: 460,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: 'energy', amountPerCycle: 50, cycleSec: 15 },
    colorHex: '#3b82f6',
  },
  farm: {
    id: 'farm',
    name: 'Hydro Farm',
    category: 'industrial',
    modelName: 'Farm',
    footprint: 1,
    description: 'Modern greenhouse and silo producing Food for citizens and troops.',
    cost: { coins: 130, materials: 70 },
    buildTimeSec: 6,
    baseHp: 390,
    maxLevel: 5,
    unlockLevel: 1,
    produces: { resource: 'food', amountPerCycle: 60, cycleSec: 15 },
    colorHex: '#22c55e',
  },
  barracks: {
    id: 'barracks',
    name: 'Military Barracks',
    category: 'military',
    modelName: 'Barracks',
    footprint: 1,
    description: 'Trains Rifle Troopers, Armored Tanks, and Strike Drones for real-time raids.',
    cost: { coins: 220, materials: 130 },
    buildTimeSec: 9,
    baseHp: 620,
    maxLevel: 5,
    unlockLevel: 1,
    energyUse: 8,
    colorHex: '#dc2626',
  },
  defense_tower: {
    id: 'defense_tower',
    name: 'Defense Turret',
    category: 'defensive',
    modelName: 'DefenseTower',
    footprint: 1,
    description: 'Automated dual-cannon turret that rotates and fires on enemy raiders.',
    cost: { coins: 240, materials: 150 },
    buildTimeSec: 8,
    baseHp: 680,
    maxLevel: 5,
    unlockLevel: 1,
    defenseRange: 9.5,
    defenseDps: 34,
    energyUse: 6,
    colorHex: '#ef4444',
  },
  wall: {
    id: 'wall',
    name: 'Reinforced Wall',
    category: 'defensive',
    modelName: 'Wall',
    footprint: 1,
    description: 'Heavy barrier that slows down enemy ground forces.',
    cost: { coins: 45, materials: 45 },
    buildTimeSec: 2,
    baseHp: 560,
    maxLevel: 5,
    unlockLevel: 1,
    colorHex: '#94a3b8',
  },
  park: {
    id: 'park',
    name: 'Central Park',
    category: 'special',
    modelName: 'Park',
    footprint: 1,
    description: 'Lush fountain plaza boosting citizen happiness and population.',
    cost: { coins: 110, materials: 45 },
    buildTimeSec: 4,
    baseHp: 280,
    maxLevel: 3,
    unlockLevel: 1,
    populationBonus: 10,
    colorHex: '#10b981',
  },
  monument: {
    id: 'monument',
    name: 'Victory Obelisk',
    category: 'special',
    modelName: 'Monument',
    footprint: 1,
    description: 'Prestigious city landmark generating bonus Coins and civic pride.',
    cost: { coins: 420, materials: 260 },
    buildTimeSec: 12,
    baseHp: 720,
    maxLevel: 5,
    unlockLevel: 2,
    produces: { resource: 'coins', amountPerCycle: 140, cycleSec: 22 },
    populationBonus: 15,
    colorHex: '#eab308',
  },
  road: {
    id: 'road',
    name: 'City Road',
    category: 'special',
    modelName: 'Road',
    footprint: 1,
    description: 'Connects city blocks and intersections cleanly.',
    cost: { coins: 15, materials: 10 },
    buildTimeSec: 0,
    baseHp: 200,
    maxLevel: 1,
    unlockLevel: 1,
    colorHex: '#475569',
  },
};

export const UNITS: Record<UnitTypeId, UnitDefinition> = {
  infantry: {
    id: 'infantry',
    name: 'Rifle Trooper',
    modelName: 'Infantry',
    description: 'Agile frontline soldier with rapid rifle fire.',
    hp: 150,
    dps: 26,
    speed: 3.1,
    range: 4.2,
    cost: { coins: 40, materials: 0, food: 25 },
    trainTimeSec: 4,
    unlockLevel: 1,
    icon: '🪖',
  },
  tank: {
    id: 'tank',
    name: 'Armored Tank',
    modelName: 'HeavyTank',
    description: 'Heavy siege armor that absorbs turret fire and smashes structures.',
    hp: 460,
    dps: 52,
    speed: 1.95,
    range: 5.0,
    cost: { coins: 110, materials: 45, food: 20, energy: 25 },
    trainTimeSec: 7,
    unlockLevel: 1,
    icon: '🚜',
  },
  drone: {
    id: 'drone',
    name: 'Strike Drone',
    modelName: 'Drone',
    description: 'Fast hovering unit that prioritizes enemy Defense Turrets.',
    hp: 190,
    dps: 44,
    speed: 3.8,
    range: 5.5,
    cost: { coins: 90, materials: 35, energy: 40 },
    trainTimeSec: 6,
    unlockLevel: 1,
    prefersDefense: true,
    icon: '🛸',
  },
};

export const SHOP_ITEMS: ShopItem[] = [
  {
    id: 'pack_materials_sm',
    name: 'Builder Crate',
    category: 'resources',
    description: 'Instant shipment of +350 Building Materials for rapid construction.',
    costCoins: 240,
    grantMaterials: 350,
  },
  {
    id: 'pack_food_energy',
    name: 'Supply Convoy',
    category: 'resources',
    description: 'Delivers +300 Food and +250 Energy straight to your depot.',
    costCoins: 220,
    grantFood: 300,
    grantEnergy: 250,
  },
  {
    id: 'pack_troop_reinforce',
    name: 'Vanguard Squad',
    category: 'military',
    description: 'Immediate deployment of 5 Rifle Troopers and 1 Armored Tank.',
    costCoins: 360,
    grantUnits: { infantry: 5, tank: 1 },
  },
  {
    id: 'pack_drone_wing',
    name: 'Aerial Drone Wing',
    category: 'military',
    description: 'Adds 3 Strike Drones directly to your standing army.',
    costCoins: 320,
    grantUnits: { drone: 3 },
  },
  {
    id: 'upgrade_overclock',
    name: 'Civic Overclock Permit',
    category: 'upgrades',
    description: 'Permanent +25% bonus to all collected resource yields.',
    costCoins: 650,
    costMaterials: 220,
    grantUnlock: 'civic_overclock',
  },
  {
    id: 'decor_golden_charter',
    name: 'Golden City Charter',
    category: 'decor',
    description: 'Grants +1200 Coins & +400 Materials municipal stimulus bonus.',
    costCoins: 450,
    costMaterials: 150,
    grantCoins: 1200,
    grantMaterials: 400,
  },
];

export function createStarterMissions(): MissionProgress[] {
  return [
    {
      id: 'm_build_2',
      title: 'Urban Planner',
      description: 'Construct or place 2 new buildings in your city.',
      type: 'daily',
      target: 2,
      progress: 0,
      rewardCoins: 280,
      rewardMaterials: 140,
      rewardXp: 80,
      claimed: false,
    },
    {
      id: 'm_collect_3',
      title: 'Booming Economy',
      description: 'Collect resource production 3 times.',
      type: 'daily',
      target: 3,
      progress: 0,
      rewardCoins: 240,
      rewardMaterials: 120,
      rewardXp: 70,
      claimed: false,
    },
    {
      id: 'm_upgrade_1',
      title: 'Skyline Upgrade',
      description: 'Upgrade any building to a higher level.',
      type: 'milestone',
      target: 1,
      progress: 0,
      rewardCoins: 350,
      rewardMaterials: 180,
      rewardXp: 110,
      claimed: false,
    },
    {
      id: 'm_train_3',
      title: 'Call to Arms',
      description: 'Train 3 military units in your Barracks.',
      type: 'daily',
      target: 3,
      progress: 0,
      rewardCoins: 260,
      rewardMaterials: 110,
      rewardXp: 90,
      claimed: false,
    },
    {
      id: 'm_win_battle',
      title: 'Tactical Commander',
      description: 'Complete a real-time battle raid against a rival city.',
      type: 'achievement',
      target: 1,
      progress: 0,
      rewardCoins: 500,
      rewardMaterials: 250,
      rewardXp: 180,
      claimed: false,
    },
    {
      id: 'm_transfer_coin',
      title: 'Global Trade',
      description: 'Send Coins to another player using their Player ID.',
      type: 'achievement',
      target: 1,
      progress: 0,
      rewardCoins: 300,
      rewardMaterials: 150,
      rewardXp: 100,
      claimed: false,
    },
  ];
}

export function createStarterBuildings(): PlacedBuilding[] {
  const now = Date.now();
  const make = (
    uid: string,
    type: BuildingTypeId,
    gx: number,
    gz: number,
    rotation = 0,
    level = 1,
    stored = 0
  ): PlacedBuilding => {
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
      lastTickAt: now,
    };
  };

  const list: PlacedBuilding[] = [
    // City Hall at center (7,7) 2x2 occupies (7,7), (8,7), (7,8), (8,8)
    make('b_hall', 'city_hall', 7, 7, 0, 1, 60),
    // Cross-avenue roads around central plaza
    make('r_1', 'road', 6, 6),
    make('r_2', 'road', 7, 6),
    make('r_3', 'road', 8, 6),
    make('r_4', 'road', 9, 6),
    make('r_5', 'road', 6, 7),
    make('r_6', 'road', 6, 8),
    make('r_7', 'road', 6, 9),
    make('r_8', 'road', 7, 9),
    make('r_9', 'road', 8, 9),
    make('r_10', 'road', 9, 9),
    make('r_11', 'road', 9, 7),
    make('r_12', 'road', 9, 8),
    // Starter districts
    make('b_res1', 'residential', 4, 5, 0, 1, 25),
    make('b_res2', 'residential', 5, 5, 0, 1, 25),
    make('b_com1', 'commercial', 10, 5, 0, 1, 75),
    make('b_ind1', 'industrial', 10, 10, 2, 1, 65),
    make('b_pwr1', 'power_plant', 11, 10, 2, 1, 50),
    make('b_frm1', 'farm', 4, 10, 0, 1, 60),
    make('b_bar1', 'barracks', 5, 10, 0, 1, 0),
    make('b_def1', 'defense_tower', 6, 4, 0, 1, 0),
    make('b_def2', 'defense_tower', 9, 11, 2, 1, 0),
    make('b_prk1', 'park', 10, 7, 0, 1, 0),
    make('b_wal1', 'wall', 7, 4, 0, 1, 0),
    make('b_wal2', 'wall', 8, 4, 0, 1, 0),
  ];
  return list;
}

export function createRivalCityLayout(seedIndex: number): PlacedBuilding[] {
  const base = createStarterBuildings();
  const lvl = 1 + (seedIndex % 3);
  for (const b of base) {
    b.level = b.type === 'road' ? 1 : lvl;
    const def = BUILDINGS[b.type];
    b.maxHp = Math.round(def.baseHp * (1 + (b.level - 1) * 0.30));
    b.hp = b.maxHp;
  }
  const now = Date.now();
  const extra = (uid: string, type: BuildingTypeId, gx: number, gz: number, rot = 0): PlacedBuilding => {
    const def = BUILDINGS[type];
    const maxHp = Math.round(def.baseHp * (1 + (lvl - 1) * 0.30));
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
      lastTickAt: now,
    };
  };

  if (seedIndex >= 1) {
    base.push(extra('rv_def3', 'defense_tower', 4, 7, 1));
    base.push(extra('rv_com2', 'commercial', 11, 6, 3));
    base.push(extra('rv_mon', 'monument', 5, 7, 0));
  }
  if (seedIndex >= 2) {
    base.push(extra('rv_def4', 'defense_tower', 11, 8, 3));
    base.push(extra('rv_wal3', 'wall', 6, 11, 0));
    base.push(extra('rv_wal4', 'wall', 7, 11, 0));
    base.push(extra('rv_wal5', 'wall', 8, 11, 0));
  }
  return base;
}

export function getUpgradeCost(type: BuildingTypeId, currentLevel: number): ResourceCost {
  const def = BUILDINGS[type];
  const mult = Math.pow(1.65, currentLevel);
  return {
    coins: Math.max(80, Math.round((def.cost.coins || 150) * mult)),
    materials: Math.max(50, Math.round((def.cost.materials || 100) * mult)),
  };
}

export function getXpForNextLevel(level: number): number {
  return 200 + (level - 1) * 160;
}
