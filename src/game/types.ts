export type TargetZoneId = 'custom' | 'ridge_outpost' | 'coastal_peninsula' | 'valley_depot';

export type MissileTypeId =
  | 'fission_mk1'
  | 'mirv_vanguard'
  | 'cobalt_goliath'
  | 'helios_omega';

export interface MissileSpec {
  id: MissileTypeId;
  name: string;
  subtitle: string;
  cost: number;
  flightDuration: number;
  blastRadius: number;
  cloudScale: number;
  fuelMultiplier: number;
  fireballColorHex: number;
  exhaustColorHex: number;
  accentHex: string;
  bountyCash: number;
}

export const MISSILE_SPECS: MissileSpec[] = [
  {
    id: 'fission_mk1',
    name: 'Mark I Fission',
    subtitle: 'Standard tactical ICBM',
    cost: 0,
    flightDuration: 11.5,
    blastRadius: 65,
    cloudScale: 1.0,
    fuelMultiplier: 1.0,
    fireballColorHex: 0xff7b1c,
    exhaustColorHex: 0xff6b1a,
    accentHex: '#f59e0b',
    bountyCash: 120,
  },
  {
    id: 'mirv_vanguard',
    name: 'MIRV-3 Vanguard',
    subtitle: 'High-speed supersonic warhead',
    cost: 600,
    flightDuration: 7.2,
    blastRadius: 95,
    cloudScale: 1.35,
    fuelMultiplier: 1.25,
    fireballColorHex: 0xfb923c,
    exhaustColorHex: 0x60a5fa,
    accentHex: '#38bdf8',
    bountyCash: 250,
  },
  {
    id: 'cobalt_goliath',
    name: 'Cobalt Goliath',
    subtitle: 'Heavy twin-booster megaton yield',
    cost: 1500,
    flightDuration: 10.0,
    blastRadius: 135,
    cloudScale: 1.85,
    fuelMultiplier: 1.6,
    fireballColorHex: 0xef4444,
    exhaustColorHex: 0xf97316,
    accentHex: '#ef4444',
    bountyCash: 480,
  },
  {
    id: 'helios_omega',
    name: 'Helios Omega',
    subtitle: 'Hypersonic stealth plasma ICBM',
    cost: 3000,
    flightDuration: 4.8,
    blastRadius: 175,
    cloudScale: 2.3,
    fuelMultiplier: 1.45,
    fireballColorHex: 0x38bdf8,
    exhaustColorHex: 0x22d3ee,
    accentHex: '#22d3ee',
    bountyCash: 900,
  },
];

export function getMissileSpec(id: MissileTypeId): MissileSpec {
  return MISSILE_SPECS.find((m) => m.id === id) ?? MISSILE_SPECS[0];
}

export function calculateRequiredFuel(
  targetX: number,
  targetZ: number,
  padX: number,
  padZ: number,
  spec: MissileSpec,
): number {
  const dist = Math.hypot(targetX - padX, targetZ - padZ);
  return Math.round((18 + dist * 0.48) * spec.fuelMultiplier);
}

export interface TargetCoords {
  x: number;
  y: number;
  z: number;
  label: string;
}

export type MissilePhase =
  | 'idle'
  | 'countdown'
  | 'launching'
  | 'flight'
  | 'detonating'
  | 'aftermath';

export type InteractableType =
  | 'door_exterior'
  | 'door_note'
  | 'door_interior'
  | 'uranium_generator'
  | 'fuel_generator'
  | 'missile_terminal'
  | 'console_monitor'
  | 'console_key'
  | 'console_button'
  | 'pad_inspect'
  | null;

export interface GameSettings {
  lookSensitivity: number; // 0.4 .. 2.5
  invertY: boolean;
  fov: number; // 55 .. 95
  headBob: boolean;
  masterVolume: number; // 0 .. 1
  sirensEnabled: boolean;
  ambientAudio: boolean;
  showGrass: boolean;
  shadowsEnabled: boolean;
  resolutionScale: number; // 0.75 .. 1.5
  exposure: number; // 0.75 .. 1.45
  showHints: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  lookSensitivity: 1.0,
  invertY: false,
  fov: 70,
  headBob: true,
  masterVolume: 0.65,
  sirensEnabled: true,
  ambientAudio: true,
  showGrass: true,
  shadowsEnabled: true,
  resolutionScale: 1.25,
  exposure: 1.08,
  showHints: true,
};

export interface GameHudState {
  playerLocation: 'Outdoor Valley' | 'Launch Pad Apron' | 'Inside Bunker' | 'Shoreline';
  playerX: number;
  playerZ: number;
  bunkerDoorOpen: boolean;
  bunkerDoorProgress: number; // 0 = closed, 1 = open
  bunkerPasswordSet: boolean;
  bunkerPassword: string | null;
  keypadOpen: boolean;
  generatorOpen: boolean;
  fuelModalOpen: boolean;
  missileTerminalOpen: boolean;
  settingsOpen: boolean;
  settings: GameSettings;
  progressPercent: number;
  cash: number;
  uraniumKg: number;
  uraniumCapacity: number;
  uraniumRate: number;
  uraniumPricePerKg: number;
  generatorLevel: number;
  generatorUpgradeCost: number;
  siloFuelLiters: number;
  siloFuelCapacity: number;
  requiredFuelLiters: number;
  fuelBufferLiters: number;
  fuelBufferCapacity: number;
  fuelGenRate: number;
  fuelGenLevel: number;
  fuelGenUpgradeCost: number;
  unlockedMissiles: MissileTypeId[];
  selectedMissileId: MissileTypeId;
  missilePhase: MissilePhase;
  countdownSeconds: number;
  flightProgress: number; // 0..1
  keyInserted: boolean;
  gantryRetracted: boolean;
  warheadArmed: boolean;
  targetCoords: TargetCoords;
  nearbyInteractable: InteractableType;
  interactPrompt: string | null;
  atConsoleDesk: boolean;
  deskNotice: string | null;
  distanceToBunker: number;
  distanceToPad: number;
  radiationLevel: number; // mSv/h
  shockwaveIncoming: boolean;
  playerProtected: boolean;
  playerIntegrity: number; // 0 - 100
  consoleOpen: boolean;
  audioMuted: boolean;
  headingDeg: number;
  isPointerLocked: boolean;
  hasInteractedOnce: boolean;
  blastCount: number;
  lastBlastDistance: number | null;
}

export interface BunkerMarkerState {
  visible: boolean;
  x: number;
  y: number;
  onScreen: boolean;
  angleDeg: number;
  distanceMeters: number;
}

export interface PresetTarget {
  id: Exclude<TargetZoneId, 'custom'>;
  name: string;
  x: number;
  z: number;
}

export const PRESET_TARGETS: PresetTarget[] = [
  { id: 'ridge_outpost', name: 'North Ridge Radar', x: 18, z: -182 },
  { id: 'coastal_peninsula', name: 'West Lake Peninsula', x: -72, z: -148 },
  { id: 'valley_depot', name: 'East Basin Depot', x: 96, z: -175 },
];
