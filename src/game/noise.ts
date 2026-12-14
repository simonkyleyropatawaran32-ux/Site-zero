// Deterministic 2D/3D procedural noise, fBm terrain heightfield, and world zone layout

export const WORLD_SIZE = 480;
export const WATER_LEVEL = -1.6;

export const BUNKER_ORIGIN = { x: -16, y: 1.0, z: 2 };
export const PAD_ORIGIN = { x: 24, y: 1.2, z: -28 };
export const FUEL_GEN_ORIGIN = { x: 4.5, y: 1.05, z: 7.5 };
export const PLAYER_SPAWN = { x: -4, y: 1.0, z: 28 };

// Deterministic hash-based value noise
function hash2(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function noise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x: number, z: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * (noise2D(x * freq, z * freq) * 2 - 1);
    norm += amp;
    freq *= 2.07;
    amp *= 0.48;
  }
  return value / norm;
}

export function ridgedNoise2D(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2D(x * freq, z * freq) * 2 - 1);
    value += amp * n * n;
    norm += amp;
    freq *= 2.1;
    amp *= 0.5;
  }
  return value / norm;
}

// Distance from point (px, pz) to line segment (ax, az)-(bx, bz)
function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq)) : 0;
  const cx = ax + t * vx;
  const cz = az + t * vz;
  return Math.hypot(px - cx, pz - cz);
}

// Road factor (0 = not on road, 1 = center of road)
export function roadMaskAt(x: number, z: number): number {
  // Path from spawn (-4, 26) -> fork (-4, 15) -> bunker entrance (-16, 15) & pad (20, -20)
  const d1 = distToSegment(x, z, -4, 28, -8, 15);
  const d2 = distToSegment(x, z, -8, 15, -16, 14);
  const d3 = distToSegment(x, z, -8, 15, 16, -18);
  const d = Math.min(d1, d2, d3);
  return 1 - smoothstep(2.4, 5.8, d);
}

// Returns natural terrain height at world (x, z)
export function groundHeightAt(x: number, z: number): number {
  // Base rolling alpine valley
  const macro = fbm2D(x * 0.0085 + 11.3, z * 0.0085 - 7.1, 4) * 9.5;
  const detail = fbm2D(x * 0.035 - 3.7, z * 0.035 + 19.2, 3) * 1.4;
  let h = 1.6 + macro + detail;

  // Scenic mountain ring around perimeter (r > 125m)
  const distFromCenter = Math.hypot(x, z);
  const rimFactor = smoothstep(115, 225, distFromCenter);
  const mountainRidge = ridgedNoise2D(x * 0.012 + 5.2, z * 0.012 + 2.8, 4) * 58;
  h += rimFactor * (14 + mountainRidge);

  // North ridge target zone elevation boost
  const distNorthRidge = Math.hypot(x - 18, z + 182);
  h += (1 - smoothstep(14, 52, distNorthRidge)) * 12;

  // Carve West/Northwest mountain lake & river channel
  // Lake centered around (-82, -55) with organic wobble
  const lakeWarp = fbm2D(x * 0.025 + 4.1, z * 0.025 - 2.3, 3) * 16;
  const lakeDist = Math.hypot((x + 84) * 0.88, (z + 48) * 0.68) + lakeWarp;
  const lakeFactor = 1 - smoothstep(32, 68, lakeDist);
  h = h * (1 - lakeFactor) + -6.8 * lakeFactor;

  // Winding river flowing northeast out of the lake across z = -88
  const riverCenterZ = -88 + Math.sin(x * 0.035) * 14 + fbm2D(x * 0.02, 1.5, 2) * 8;
  const riverMask =
    x > -60 && x < 165
      ? (1 - smoothstep(6, 20, Math.abs(z - riverCenterZ))) *
        smoothstep(-65, -35, x) *
        (1 - smoothstep(120, 165, x))
      : 0;
  h = h * (1 - riverMask) + -4.5 * riverMask;

  // Flatten Playable Valley Meadow near spawn (-4, 28) -> (0, 20)
  const spawnDist = Math.hypot(x - PLAYER_SPAWN.x, z - PLAYER_SPAWN.z);
  const spawnFlat = 1 - smoothstep(7, 20, spawnDist);
  h = h * (1 - spawnFlat) + 1.0 * spawnFlat;

  // Flatten Bunker compound & entrance apron: x in [-26.5, -5.5], z in [-10.5, 16]
  // Grade terrain 0.14m below concrete slab top (BUNKER_ORIGIN.y = 1.0) so terrain never pokes through or z-fights
  const bx = Math.max(0, Math.abs(x - BUNKER_ORIGIN.x) - 10.5);
  const bz = Math.max(0, Math.abs(z - (BUNKER_ORIGIN.z + 2.5)) - 13.0);
  const bunkerDist = Math.hypot(bx, bz);
  const bunkerFlat = 1 - smoothstep(0, 12, bunkerDist);

  // Gentle earth mound / hillside outside the west concrete wall ONLY (x < -27)
  const westMoundDist = Math.hypot((x + 36) * 0.85, (z - 1) * 0.85);
  const westMound = (1 - smoothstep(2, 10, westMoundDist)) * (1 - bunkerFlat);
  h += westMound * 4.6;

  h = h * (1 - bunkerFlat) + (BUNKER_ORIGIN.y - 0.14) * bunkerFlat;

  // Flatten Launch Pad area around (24, -28)
  const padDist = Math.hypot(x - PAD_ORIGIN.x, z - PAD_ORIGIN.z);
  const padFlat = 1 - smoothstep(14, 26, padDist);
  h = h * (1 - padFlat) + PAD_ORIGIN.y * padFlat;

  // Flatten Fuel Generator station pad around (4.5, 7.5)
  const fuelDist = Math.hypot(x - FUEL_GEN_ORIGIN.x, z - FUEL_GEN_ORIGIN.z);
  const fuelFlat = 1 - smoothstep(4.2, 10.5, fuelDist);
  h = h * (1 - fuelFlat) + (FUEL_GEN_ORIGIN.y - 0.08) * fuelFlat;

  // Smooth grading along connecting road
  const rMask = roadMaskAt(x, z);
  if (rMask > 0.01) {
    const targetRoadY =
      1.0 +
      smoothstep(15, -28, z) * 0.2; // subtle rise from 1.0 at bunker to 1.2 at pad
    h = h * (1 - rMask * 0.85) + targetRoadY * (rMask * 0.85);
  }

  return h;
}

export function terrainSlopeAt(x: number, z: number): number {
  const eps = 0.75;
  const hx1 = groundHeightAt(x + eps, z);
  const hx0 = groundHeightAt(x - eps, z);
  const hz1 = groundHeightAt(x, z + eps);
  const hz0 = groundHeightAt(x, z - eps);
  const dx = (hx1 - hx0) / (2 * eps);
  const dz = (hz1 - hz0) / (2 * eps);
  return Math.hypot(dx, dz);
}
