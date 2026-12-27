export type BuildingCategory =
  | 'residential'
  | 'commercial'
  | 'industrial'
  | 'military'
  | 'defensive'
  | 'special';

export type BuildingTypeId =
  | 'city_hall'
  | 'residential'
  | 'commercial'
  | 'industrial'
  | 'power_plant'
  | 'farm'
  | 'barracks'
  | 'defense_tower'
  | 'wall'
  | 'park'
  | 'monument'
  | 'road';

export type UnitTypeId = 'infantry' | 'tank' | 'drone';

export interface ResourceCost {
  coins: number;
  materials: number;
  food?: number;
  energy?: number;
}

export interface Resources {
  coins: number;
  materials: number;
  food: number;
  energy: number;
  population: number;
  populationCap: number;
}

export interface BuildingDefinition {
  id: BuildingTypeId;
  name: string;
  category: BuildingCategory;
  modelName: string;
  footprint: 1 | 2;
  description: string;
  cost: ResourceCost;
  buildTimeSec: number;
  baseHp: number;
  maxLevel: number;
  unlockLevel: number;
  produces?: {
    resource: 'coins' | 'materials' | 'food' | 'energy';
    amountPerCycle: number;
    cycleSec: number;
  };
  populationBonus?: number;
  energyUse?: number;
  defenseRange?: number;
  defenseDps?: number;
  colorHex: string;
}

export interface PlacedBuilding {
  uid: string;
  type: BuildingTypeId;
  gx: number;
  gz: number;
  rotation: number; // 0, 1, 2, 3 (90 deg steps)
  level: number;
  hp: number;
  maxHp: number;
  /** Timestamp (ms) when construction/upgrade completes; 0 if complete */
  buildCompleteAt: number;
  buildDurationSec: number;
  /** Accumulated uncollected production */
  storedProduction: number;
  lastTickAt: number;
}

export interface UnitDefinition {
  id: UnitTypeId;
  name: string;
  modelName: string;
  description: string;
  hp: number;
  dps: number;
  speed: number;
  range: number;
  cost: ResourceCost;
  trainTimeSec: number;
  unlockLevel: number;
  prefersDefense?: boolean;
  icon: string;
}

export interface TrainingOrder {
  id: string;
  unitType: UnitTypeId;
  completeAt: number;
  durationSec: number;
}

export interface TransactionRecord {
  id: string;
  timestamp: number;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  amount: number;
  note: string;
}

export interface MissionProgress {
  id: string;
  title: string;
  description: string;
  type: 'daily' | 'achievement' | 'milestone';
  target: number;
  progress: number;
  rewardCoins: number;
  rewardMaterials: number;
  rewardXp: number;
  claimed: boolean;
}

export interface ShopItem {
  id: string;
  name: string;
  category: 'resources' | 'decor' | 'upgrades' | 'military';
  description: string;
  costCoins: number;
  costMaterials?: number;
  grantCoins?: number;
  grantMaterials?: number;
  grantFood?: number;
  grantEnergy?: number;
  grantUnits?: Partial<Record<UnitTypeId, number>>;
  grantUnlock?: string;
}

export interface GameSettings {
  graphicsQuality: 'low' | 'medium' | 'high';
  sfxVolume: number;
  musicVolume: number;
  cameraSensitivity: number;
  language: 'en';
  muted: boolean;
}

export interface PlayerAccount {
  playerId: string;
  username: string;
  level: number;
  xp: number;
  trophies: number;
  battlesWon: number;
  battlesLost: number;
  createdAt: number;
  resources: Resources;
  buildings: PlacedBuilding[];
  unlockedZones: string[]; // 'center', 'north', 'south', 'east', 'west'
  army: Record<UnitTypeId, number>;
  trainingQueue: TrainingOrder[];
  missions: MissionProgress[];
  transactions: TransactionRecord[];
  purchasedShopIds: string[];
  notifications: Array<{ id: string; text: string; timestamp: number; read: boolean }>;
  settings: GameSettings;
}

export interface RivalCitySummary {
  playerId: string;
  username: string;
  level: number;
  trophies: number;
  buildingCount: number;
  defenseRating: number;
  isNpcRival: boolean;
  online: boolean;
}

export interface BattleResultSummary {
  victory: boolean;
  destructionPercent: number;
  cityHallDestroyed: boolean;
  durationElapsedSec: number;
  rewardCoins: number;
  rewardMaterials: number;
  rewardXp: number;
  trophiesDelta: number;
  defenderName: string;
}

export interface GameHandle {
  state: {
    screen: 'title' | 'playing' | 'gameover';
    mode: 'home' | 'visiting' | 'battle';
    score: number;
    coins: number;
    materials: number;
    level: number;
    buildingCount: number;
    battleActive: boolean;
    battleTimeRemaining: number;
    battleDestruction: number;
    activeSoldiers: number;
    playerId: string;
    username: string;
    [key: string]: unknown;
  };
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  startBattleWithFirstRival(): void;
  openModal(tab: string): void;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
