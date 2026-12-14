import {
  BUNKER_ORIGIN,
  FUEL_GEN_ORIGIN,
  PAD_ORIGIN,
  PLAYER_SPAWN,
  fbm2D,
  groundHeightAt,
} from './noise';

export interface ActiveCrater {
  x: number;
  z: number;
  radius: number;
  maxDepth: number;
  rimHeight: number;
  age: number;
  holdDuration: number;
  regenDuration: number;
}

export interface TerrainDeformSample {
  dy: number;
  scorch: number;
  glow: number;
}

const MAX_CRATERS = 6;
const craters: ActiveCrater[] = [];
let dirtyNeedsSync = false;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Protect bunker slab, launch pad, fuel plant, and spawn from structural terrain breaks
function structureProtectionMask(x: number, z: number): number {
  let mask = 1.0;

  // Bunker compound
  const bx = Math.max(0, Math.abs(x - BUNKER_ORIGIN.x) - 11.5);
  const bz = Math.max(0, Math.abs(z - (BUNKER_ORIGIN.z + 2.5)) - 14.0);
  const bDist = Math.hypot(bx, bz);
  mask = Math.min(mask, smoothstep(0, 7.5, bDist));

  // Launch Pad-01
  const padDist = Math.hypot(x - PAD_ORIGIN.x, z - PAD_ORIGIN.z);
  mask = Math.min(mask, smoothstep(13, 21, padDist));

  // Fuel Generator Station
  const fuelDist = Math.hypot(x - FUEL_GEN_ORIGIN.x, z - FUEL_GEN_ORIGIN.z);
  mask = Math.min(mask, smoothstep(4.2, 8.5, fuelDist));

  // Player Spawn clearing
  const spawnDist = Math.hypot(x - PLAYER_SPAWN.x, z - PLAYER_SPAWN.z);
  mask = Math.min(mask, smoothstep(4.5, 9.5, spawnDist));

  return mask;
}

export function spawnTerrainCrater(
  x: number,
  z: number,
  blastRadius: number,
  cloudScale: number,
): void {
  const radius = Math.min(54, 15 + blastRadius * 0.22);
  const maxDepth = Math.min(12.5, 4.5 + cloudScale * 3.2);
  const rimHeight = maxDepth * 0.28;

  if (craters.length >= MAX_CRATERS) {
    craters.shift();
  }
  craters.push({
    x,
    z,
    radius,
    maxDepth,
    rimHeight,
    age: 0,
    holdDuration: 10.0,
    regenDuration: 22.0,
  });
  dirtyNeedsSync = true;
}

export function getActiveCraters(): readonly ActiveCrater[] {
  return craters;
}

export function hasPendingTerrainSync(): boolean {
  return dirtyNeedsSync || craters.length > 0;
}

export function consumeTerrainSyncFlag(): boolean {
  const wasPending = dirtyNeedsSync;
  dirtyNeedsSync = false;
  return wasPending;
}

export function clearAllCraters(): void {
  if (craters.length > 0) {
    craters.length = 0;
    dirtyNeedsSync = true;
  }
}

export function updateCraters(dt: number): boolean {
  if (craters.length === 0) {
    return dirtyNeedsSync;
  }

  for (let i = craters.length - 1; i >= 0; i--) {
    const c = craters[i];
    c.age += dt;
    if (c.age >= c.holdDuration + c.regenDuration) {
      craters.splice(i, 1);
      dirtyNeedsSync = true;
    }
  }
  return true;
}

const _deformHeightTmp: TerrainDeformSample = { dy: 0, scorch: 0, glow: 0 };

export function getTerrainDeformAt(
  x: number,
  z: number,
  out: TerrainDeformSample = { dy: 0, scorch: 0, glow: 0 },
): TerrainDeformSample {
  if (craters.length === 0) {
    out.dy = 0;
    out.scorch = 0;
    out.glow = 0;
    return out;
  }

  let totalDy = 0;
  let maxScorch = 0;
  let maxGlow = 0;

  for (let i = 0; i < craters.length; i++) {
    const c = craters[i];
    const outerReach = c.radius * 1.48;
    const dx = x - c.x;
    const dz = z - c.z;
    if (Math.abs(dx) > outerReach || Math.abs(dz) > outerReach) continue;

    const dist = Math.hypot(dx, dz);
    if (dist > outerReach) continue;

    const excavate = smoothstep(0.0, 0.65, c.age);
    const regen =
      c.age <= c.holdDuration
        ? 1.0
        : 1.0 -
          smoothstep(
            c.holdDuration,
            c.holdDuration + c.regenDuration,
            c.age,
          );
    const life = excavate * regen;
    if (life <= 0.001) continue;

    // Subtle jagged irregularity on crater rim & bowl wall
    const normR = dist / c.radius;
    const wobble = 1.0 + fbm2D(x * 0.09, z * 0.09, 2) * 0.12;
    const rW = normR / wobble;

    let dy = 0;
    if (rW < 0.85) {
      // Smooth parabolic blast bowl
      const bowl = 1.0 - (rW / 0.85) * (rW / 0.85);
      dy -= c.maxDepth * Math.pow(bowl, 0.82);
    }
    // Raised ejecta rim peaking around rW = 0.96
    const rimDist = (rW - 0.96) / 0.24;
    dy += c.rimHeight * Math.exp(-rimDist * rimDist);

    totalDy += dy * life;

    // Scorch extends slightly beyond the rim
    const scorchFalloff = 1.0 - smoothstep(0.55, 1.42, rW);
    const scorch = scorchFalloff * life;
    if (scorch > maxScorch) maxScorch = scorch;

    // Molten/vitreous glow at crater center during first 7 seconds
    if (c.age < 7.5) {
      const heatFade = 1.0 - smoothstep(1.2, 7.5, c.age);
      const centerHeat = (1.0 - smoothstep(0.0, 0.58, rW)) * excavate * heatFade;
      if (centerHeat > maxGlow) maxGlow = centerHeat;
    }
  }

  if (totalDy !== 0 || maxScorch > 0 || maxGlow > 0) {
    const prot = structureProtectionMask(x, z);
    totalDy *= prot;
    maxScorch *= prot;
    maxGlow *= prot;
  }

  out.dy = totalDy;
  out.scorch = maxScorch;
  out.glow = maxGlow;
  return out;
}

export function deformedGroundHeightAt(x: number, z: number): number {
  const base = groundHeightAt(x, z);
  if (craters.length === 0) return base;
  return base + getTerrainDeformAt(x, z, _deformHeightTmp).dy;
}
