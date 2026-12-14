import * as THREE from 'three';
import {
  BUNKER_ORIGIN,
  FUEL_GEN_ORIGIN,
  PAD_ORIGIN,
  WORLD_SIZE,
  WATER_LEVEL,
  fbm2D,
  groundHeightAt,
  roadMaskAt,
  terrainSlopeAt,
} from './noise';
import {
  consumeTerrainSyncFlag,
  getActiveCraters,
  getTerrainDeformAt,
  hasPendingTerrainSync,
} from './terrainDeform';
import { WorldMaterials } from './materials';
import { ProceduralTextureSet } from './textures';

import { MissileTypeId } from './types';

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY?: number;
  maxY?: number;
}

export interface CylinderCollider {
  x: number;
  z: number;
  radius: number;
  baseRadius: number;
}

export interface WorldHandles {
  root: THREE.Group;
  terrainMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  grassMesh: THREE.InstancedMesh;
  blastDoorGroup: THREE.Group;
  blastDoorClosedX: number;
  blastDoorOpenX: number;
  doorCollider: AABB;
  staticColliders: AABB[];
  treeColliders: CylinderCollider[];
  consoleWorldPos: THREE.Vector3;
  consoleMonitorMeshes: THREE.Object3D[];
  consoleKeyMeshes: THREE.Object3D[];
  consoleButtonMeshes: THREE.Object3D[];
  doorExteriorKeypadPos: THREE.Vector3;
  doorKeypadMeshes: THREE.Object3D[];
  doorNoteMeshes: THREE.Object3D[];
  doorInteriorSwitchPos: THREE.Vector3;
  uraniumGeneratorPos: THREE.Vector3;
  uraniumGeneratorMeshes: THREE.Object3D[];
  fuelGeneratorPos: THREE.Vector3;
  fuelGeneratorMeshes: THREE.Object3D[];
  missileTerminalPos: THREE.Vector3;
  missileTerminalMeshes: THREE.Object3D[];
  padInspectPos: THREE.Vector3;
  missileGroup: THREE.Group;
  missileBasePos: THREE.Vector3;
  setMissileVisualType: (typeId: MissileTypeId, exhaustColorHex: number) => void;
  umbilicalArmUpper: THREE.Group;
  umbilicalArmLower: THREE.Group;
  exhaustGroup: THREE.Group;
  exhaustLight: THREE.PointLight;
  radarDish: THREE.Group;
  consoleKeyBeaconMat: THREE.MeshStandardMaterial;
  keypadLedMat: THREE.MeshStandardMaterial;
  bunkerLights: THREE.PointLight[];
  collidersCheckInsideBunker: (x: number, y: number, z: number) => boolean;
  updateDynamic: (
    elapsed: number,
    dt: number,
    doorProgress: number,
    doorOpen: boolean,
    retractProgress: number,
    keyTurnProgress: number,
    buttonPressProgress: number,
    keyInserted: boolean,
    warheadArmed: boolean,
    generatorRateScale: number,
    sirensActive: boolean,
    fuelFillRatio: number,
  ) => void;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildWorld(
  materials: WorldMaterials,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): WorldHandles {
  const root = new THREE.Group();
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const extraMaterialsToDispose: THREE.Material[] = [];
  const rand = seededRand(42077);

  // ---------------------------------------------------------------------------
  // 1. TERRAIN MESH (Balanced segments for crisp hills at high FPS)
  // ---------------------------------------------------------------------------
  const segs = isSoftwareGl ? 96 : 136;
  const terrainCols = segs + 1;
  const terrainStep = WORLD_SIZE / segs;
  const terrainGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const baseTerrainY = new Float32Array(posAttr.count);
  const colors = new Float32Array(posAttr.count * 3);
  const cMeadow = new THREE.Color(0x415b29);
  const cLush = new THREE.Color(0x2f491e);
  const cRoad = new THREE.Color(0x3a3d42);
  const cDry = new THREE.Color(0x575838);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);
    baseTerrainY[i] = y;

    const n = fbm2D(x * 0.045, z * 0.045, 3) * 0.5 + 0.5;
    const road = roadMaskAt(x, z);

    tmpColor.copy(cMeadow).lerp(cLush, n);
    if (y > 9) {
      tmpColor.lerp(cDry, Math.min(1, (y - 9) / 14));
    }
    if (road > 0.02) {
      tmpColor.lerp(cRoad, road * 0.92);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  const baseTerrainColors = new Float32Array(colors);
  const colorAttr = new THREE.BufferAttribute(colors, 3);
  terrainGeo.setAttribute('color', colorAttr);
  terrainGeo.computeVertexNormals();
  const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
  geometriesToDispose.push(terrainGeo);

  const terrainMesh = new THREE.Mesh(terrainGeo, materials.terrain);
  terrainMesh.receiveShadow = true;
  terrainMesh.frustumCulled = false;
  root.add(terrainMesh);

  // ---------------------------------------------------------------------------
  // 2. REALISTIC ANIMATED WATER
  // ---------------------------------------------------------------------------
  const waterSegs = isSoftwareGl ? 40 : 64;
  const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, waterSegs, waterSegs);
  waterGeo.rotateX(-Math.PI / 2);
  geometriesToDispose.push(waterGeo);

  const waterMesh = new THREE.Mesh(waterGeo, materials.water);
  waterMesh.position.y = WATER_LEVEL;
  waterMesh.receiveShadow = false;
  root.add(waterMesh);

  // ---------------------------------------------------------------------------
  // 3. FOREST TREES (Composite Multi-Part InstancedMesh: Pine & Oak)
  // ---------------------------------------------------------------------------
  const treeColliders: CylinderCollider[] = [];
  const pinePositions: {
    x: number;
    y: number;
    z: number;
    scale: number;
    rx: number;
    rot: number;
    rz: number;
    tint: number;
    colliderIdx: number;
  }[] = [];
  const oakPositions: {
    x: number;
    y: number;
    z: number;
    scale: number;
    rot: number;
    tint: number;
    colliderIdx: number;
  }[] = [];

  const isExcludedForProp = (x: number, z: number): boolean => {
    // Keep off bunker area, launch pad, roads, spawn meadow, and water
    if (roadMaskAt(x, z) > 0.12) return true;
    // Bunker + approach clearance
    if (x > BUNKER_ORIGIN.x - 14 && x < BUNKER_ORIGIN.x + 16 && z > BUNKER_ORIGIN.z - 15 && z < BUNKER_ORIGIN.z + 20) {
      return true;
    }
    // Launch pad clearance + fuel generator clearance + sightline corridor
    if (Math.hypot(x - PAD_ORIGIN.x, z - PAD_ORIGIN.z) < 23) return true;
    if (Math.hypot(x - FUEL_GEN_ORIGIN.x, z - FUEL_GEN_ORIGIN.z) < 6.5) return true;
    // Sightline corridor between bunker east window (-7, -2) and pad (24, -28)
    const dx = PAD_ORIGIN.x - (BUNKER_ORIGIN.x + 9);
    const dz = PAD_ORIGIN.z - (BUNKER_ORIGIN.z - 2);
    const len2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - (BUNKER_ORIGIN.x + 9)) * dx + (z - (BUNKER_ORIGIN.z - 2)) * dz) / len2));
    const cx = BUNKER_ORIGIN.x + 9 + t * dx;
    const cz = BUNKER_ORIGIN.z - 2 + t * dz;
    if (Math.hypot(x - cx, z - cz) < 11) return true;

    // Spawn clearing
    if (Math.hypot(x + 4, z - 28) < 11) return true;
    return false;
  };

  for (let attempt = 0; attempt < 1500 && pinePositions.length < 340; attempt++) {
    const x = (rand() - 0.5) * 340;
    const z = (rand() - 0.5) * 340;
    if (isExcludedForProp(x, z)) continue;
    const y = groundHeightAt(x, z);
    if (y < WATER_LEVEL + 0.85 || y > 24) continue;
    if (terrainSlopeAt(x, z) > 0.65) continue;

    // Cluster trees naturally using fBm density
    const grove = fbm2D(x * 0.032 + 5.7, z * 0.032 - 3.1, 2);
    if (grove < -0.22 && rand() > 0.25) continue;

    const scale = 0.82 + rand() * 0.48;
    const rot = rand() * Math.PI * 2;
    const tint = rand();
    const colliderIdx = treeColliders.length;
    if (rand() < 0.83) {
      pinePositions.push({
        x,
        y,
        z,
        scale,
        rx: (rand() - 0.5) * 0.04,
        rot,
        rz: (rand() - 0.5) * 0.04,
        tint,
        colliderIdx,
      });
    } else if (oakPositions.length < 65) {
      oakPositions.push({ x, y, z, scale, rot, tint, colliderIdx });
    } else {
      continue;
    }
    const baseRad = 0.45 * scale;
    treeColliders.push({ x, z, radius: baseRad, baseRadius: baseRad });
  }

  let pineInstMeshes: THREE.InstancedMesh[] = [];
  // Composite 5-Part Pine Tree InstancedMeshes (roots, trunk, 3 foliage tiers)
  if (pinePositions.length > 0) {
    const count = pinePositions.length;
    const rootGeo = new THREE.CylinderGeometry(0.28, 0.55, 0.7, 6);
    rootGeo.translate(0, 0.35, 0);
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.32, 5.8, 7);
    trunkGeo.translate(0, 2.9, 0);
    const tier1Geo = new THREE.ConeGeometry(2.3, 3.4, 9);
    tier1Geo.translate(0, 3.6, 0);
    const tier2Geo = new THREE.ConeGeometry(1.78, 3.0, 9);
    tier2Geo.translate(0, 5.4, 0);
    const tier3Geo = new THREE.ConeGeometry(1.15, 2.6, 8);
    tier3Geo.translate(0, 7.1, 0);

    geometriesToDispose.push(rootGeo, trunkGeo, tier1Geo, tier2Geo, tier3Geo);

    const rootInst = new THREE.InstancedMesh(rootGeo, materials.bark, count);
    const trunkInst = new THREE.InstancedMesh(trunkGeo, materials.bark, count);
    const tier1Inst = new THREE.InstancedMesh(tier1Geo, materials.foliagePine, count);
    const tier2Inst = new THREE.InstancedMesh(tier2Geo, materials.foliagePine, count);
    const tier3Inst = new THREE.InstancedMesh(tier3Geo, materials.foliagePine, count);
    pineInstMeshes = [rootInst, trunkInst, tier1Inst, tier2Inst, tier3Inst];

    pineInstMeshes.forEach((m) => {
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
    });

    const dummy = new THREE.Object3D();
    const pineCol = new THREE.Color();

    pinePositions.forEach((p, i) => {
      dummy.position.set(p.x, p.y - 0.12, p.z);
      dummy.rotation.set(p.rx, p.rot, p.rz);
      dummy.scale.set(p.scale, p.scale * (0.94 + p.tint * 0.18), p.scale);
      dummy.updateMatrix();

      rootInst.setMatrixAt(i, dummy.matrix);
      trunkInst.setMatrixAt(i, dummy.matrix);
      tier1Inst.setMatrixAt(i, dummy.matrix);
      tier2Inst.setMatrixAt(i, dummy.matrix);
      tier3Inst.setMatrixAt(i, dummy.matrix);

      // Subtle spruce/pine tint variation
      pineCol.setHSL(0.28 + (p.tint - 0.5) * 0.04, 0.34 + p.tint * 0.12, 0.18 + p.tint * 0.08);
      tier1Inst.setColorAt(i, pineCol);
      tier2Inst.setColorAt(i, pineCol);
      tier3Inst.setColorAt(i, pineCol);
    });

    pineInstMeshes.forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      root.add(m);
    });
  }

  let oakInstMeshes: THREE.InstancedMesh[] = [];
  // Composite 4-Part Deciduous Oak Trees (trunk + 3 organic canopy lobes)
  if (oakPositions.length > 0) {
    const count = oakPositions.length;
    const oTrunkGeo = new THREE.CylinderGeometry(0.18, 0.38, 3.6, 7);
    oTrunkGeo.translate(0, 1.8, 0);
    const lobeAGeo = new THREE.DodecahedronGeometry(1.75, 1);
    lobeAGeo.translate(0, 4.4, 0);
    const lobeBGeo = new THREE.DodecahedronGeometry(1.35, 1);
    lobeBGeo.translate(0.95, 3.8, 0.65);
    const lobeCGeo = new THREE.DodecahedronGeometry(1.25, 1);
    lobeCGeo.translate(-0.85, 3.9, -0.55);

    geometriesToDispose.push(oTrunkGeo, lobeAGeo, lobeBGeo, lobeCGeo);

    const oTrunk = new THREE.InstancedMesh(oTrunkGeo, materials.bark, count);
    const oLobeA = new THREE.InstancedMesh(lobeAGeo, materials.foliageOak, count);
    const oLobeB = new THREE.InstancedMesh(lobeBGeo, materials.foliageOak, count);
    const oLobeC = new THREE.InstancedMesh(lobeCGeo, materials.foliageOak, count);
    oakInstMeshes = [oTrunk, oLobeA, oLobeB, oLobeC];

    oakInstMeshes.forEach((m) => {
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
    });

    const dummy = new THREE.Object3D();
    const oakCol = new THREE.Color();

    oakPositions.forEach((p, i) => {
      dummy.position.set(p.x, p.y - 0.1, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.scale, p.scale, p.scale);
      dummy.updateMatrix();

      oTrunk.setMatrixAt(i, dummy.matrix);
      oLobeA.setMatrixAt(i, dummy.matrix);
      oLobeB.setMatrixAt(i, dummy.matrix);
      oLobeC.setMatrixAt(i, dummy.matrix);

      oakCol.setHSL(0.24 + (p.tint - 0.5) * 0.06, 0.42, 0.24 + p.tint * 0.09);
      oLobeA.setColorAt(i, oakCol);
      oLobeB.setColorAt(i, oakCol);
      oLobeC.setColorAt(i, oakCol);
    });

    oakInstMeshes.forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      root.add(m);
    });
  }

  // ---------------------------------------------------------------------------
  // 4. GRANITE BOULDERS ALONG SHORELINE & HILLS
  // ---------------------------------------------------------------------------
  const boulderGeo = new THREE.DodecahedronGeometry(1.0, 1);
  geometriesToDispose.push(boulderGeo);
  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0x575b5e,
    roughness: 0.92,
    metalness: 0.05,
  });
  extraMaterialsToDispose.push(boulderMat);

  const boulderPos: {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rx: number;
    ry: number;
    rz: number;
  }[] = [];
  for (let i = 0; i < 240 && boulderPos.length < 95; i++) {
    const x = (rand() - 0.5) * 280;
    const z = (rand() - 0.5) * 280;
    if (isExcludedForProp(x, z)) continue;
    const y = groundHeightAt(x, z);
    if (y < WATER_LEVEL - 0.4 || y > 18) continue;
    const s = 0.5 + rand() * 1.4;
    boulderPos.push({
      x,
      y: y - 0.25 * s,
      z,
      sx: s * (0.85 + rand() * 0.5),
      sy: s * (0.55 + rand() * 0.35),
      sz: s * (0.85 + rand() * 0.5),
      rx: rand() * 0.4,
      ry: rand() * Math.PI * 2,
      rz: rand() * 0.4,
    });
  }
  let boulderInst: THREE.InstancedMesh | null = null;
  if (boulderPos.length > 0) {
    boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderPos.length);
    boulderInst.castShadow = !isSoftwareGl;
    boulderInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    boulderPos.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(b.rx, b.ry, b.rz);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      boulderInst!.setMatrixAt(idx, dummy.matrix);
    });
    boulderInst.instanceMatrix.needsUpdate = true;
    boulderInst.computeBoundingSphere();
    root.add(boulderInst);
  }

  // ---------------------------------------------------------------------------
  // 5. OPTIMIZED WIND-SWAYING GRASS TUFT INSTANCES
  // ---------------------------------------------------------------------------
  const grassCount = isSoftwareGl ? 2400 : 5800;
  // Tapered 2-segment blade with slightly wider silhouette for dense look at low vertex cost
  const bladeA = new THREE.PlaneGeometry(0.21, 0.72, 1, 2);
  bladeA.translate(0, 0.36, 0);
  const bp = bladeA.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const vy = bp.getY(i);
    const t = vy / 0.72;
    bp.setX(i, bp.getX(i) * (1 - t * 0.85));
  }
  bladeA.computeVertexNormals();
  geometriesToDispose.push(bladeA);

  const grassInst = new THREE.InstancedMesh(bladeA, materials.grass, grassCount);
  grassInst.receiveShadow = false;
  const gDummy = new THREE.Object3D();
  const gCol = new THREE.Color();
  const grassMeta: {
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
    sx: number;
    sy: number;
    sz: number;
    r: number;
    g: number;
    b: number;
  }[] = [];
  let placedGrass = 0;

  for (let attempt = 0; attempt < grassCount * 4 && placedGrass < grassCount; attempt++) {
    const x = (rand() - 0.5) * 195;
    const z = (rand() - 0.5) * 195;
    if (roadMaskAt(x, z) > 0.25) continue;
    // Keep grass out of bunker interior, entrance apron & uranium generator pad
    if (
      x > BUNKER_ORIGIN.x - 10.5 &&
      x < BUNKER_ORIGIN.x + 10.5 &&
      z > BUNKER_ORIGIN.z - 10.5 &&
      z < BUNKER_ORIGIN.z + 17.0
    ) {
      continue;
    }
    if (Math.hypot(x - PAD_ORIGIN.x, z - PAD_ORIGIN.z) < 13.5) continue;
    if (Math.hypot(x - FUEL_GEN_ORIGIN.x, z - FUEL_GEN_ORIGIN.z) < 4.8) continue;

    const y = groundHeightAt(x, z);
    if (y < WATER_LEVEL + 0.45 || y > 13) continue;
    if (terrainSlopeAt(x, z) > 0.75) continue;

    const rx = (rand() - 0.5) * 0.25;
    const ry = rand() * Math.PI * 2;
    const rz = (rand() - 0.5) * 0.25;
    const gs = 0.78 + rand() * 0.85;
    const sy = gs * (0.8 + rand() * 0.6);

    gDummy.position.set(x, y - 0.04, z);
    gDummy.rotation.set(rx, ry, rz);
    gDummy.scale.set(gs, sy, gs);
    gDummy.updateMatrix();
    grassInst.setMatrixAt(placedGrass, gDummy.matrix);

    const tint = rand();
    gCol.setHSL(0.24 + (tint - 0.5) * 0.05, 0.42 + tint * 0.16, 0.35 + tint * 0.14);
    grassInst.setColorAt(placedGrass, gCol);
    grassMeta.push({
      x,
      y: y - 0.04,
      z,
      rx,
      ry,
      rz,
      sx: gs,
      sy,
      sz: gs,
      r: gCol.r,
      g: gCol.g,
      b: gCol.b,
    });
    placedGrass++;
  }
  grassInst.count = placedGrass;
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  grassInst.computeBoundingSphere();
  root.add(grassInst);

  // ---------------------------------------------------------------------------
  // 6. ENTERABLE REINFORCED CONCRETE BUNKER
  // ---------------------------------------------------------------------------
  const staticColliders: AABB[] = [];
  const bunkerGroup = new THREE.Group();
  bunkerGroup.position.set(BUNKER_ORIGIN.x, BUNKER_ORIGIN.y, BUNKER_ORIGIN.z);
  root.add(bunkerGroup);

  const addBunkerBox = (
    w: number,
    h: number,
    d: number,
    lx: number,
    ly: number,
    lz: number,
    mat: THREE.Material,
    collide = true,
    castShadow = !isSoftwareGl,
  ): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geometriesToDispose.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(lx, ly, lz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    bunkerGroup.add(mesh);

    if (collide) {
      staticColliders.push({
        minX: BUNKER_ORIGIN.x + lx - w / 2,
        maxX: BUNKER_ORIGIN.x + lx + w / 2,
        minZ: BUNKER_ORIGIN.z + lz - d / 2,
        maxZ: BUNKER_ORIGIN.z + lz + d / 2,
        minY: BUNKER_ORIGIN.y + ly - h / 2,
        maxY: BUNKER_ORIGIN.y + ly + h / 2,
      });
    }
    return mesh;
  };

  // Bunker floor & flush central steel grating (strictly flat at local y = 0)
  addBunkerBox(18.8, 0.42, 26.2, 0, -0.21, 3.0, materials.bunkerDarkConcrete, false, false);
  const grateGeo = new THREE.PlaneGeometry(10.0, 12.0);
  grateGeo.rotateX(-Math.PI / 2);
  geometriesToDispose.push(grateGeo);
  const grateMat = materials.grate.clone();
  grateMat.polygonOffset = true;
  grateMat.polygonOffsetFactor = -1;
  grateMat.polygonOffsetUnits = -1;
  extraMaterialsToDispose.push(grateMat);
  const grateMesh = new THREE.Mesh(grateGeo, grateMat);
  grateMesh.position.set(0, 0.005, -1.0);
  grateMesh.receiveShadow = true;
  bunkerGroup.add(grateMesh);

  // Ceiling / Reinforced Blast Roof (local y = 3.8..4.7)
  addBunkerBox(19.2, 0.9, 20.6, 0, 4.25, 0, materials.concrete, false, true);

  // West Wall (solid, local x = -9.0)
  addBunkerBox(0.9, 4.0, 20.0, -9.0, 2.0, 0, materials.concrete, true);
  // North Back Wall (solid, local z = -9.5)
  addBunkerBox(18.6, 4.0, 0.9, 0, 2.0, -9.5, materials.concrete, true);

  // South Entrance Front Wall (local z = +9.5) with 3.6m doorway opening (x in [-1.8, +1.8])
  addBunkerBox(7.7, 4.0, 1.0, -5.65, 2.0, 9.5, materials.concrete, true); // Left wing
  addBunkerBox(7.7, 4.0, 1.0, 5.65, 2.0, 9.5, materials.concrete, true); // Right wing
  addBunkerBox(3.8, 1.0, 1.0, 0, 3.5, 9.5, materials.concrete, true); // Lintel over door
  // Hazard steel doorway frame
  addBunkerBox(0.25, 3.0, 1.12, -1.85, 1.5, 9.5, materials.hazard, false);
  addBunkerBox(0.25, 3.0, 1.12, 1.85, 1.5, 9.5, materials.hazard, false);
  addBunkerBox(3.95, 0.22, 1.15, 0, 2.98, 9.5, materials.hazard, false);

  // Exterior Winged Retaining Blast Walls at entrance (flush with flat slab)
  addBunkerBox(0.7, 3.4, 4.2, -3.6, 1.7, 11.8, materials.concrete, true);
  addBunkerBox(0.7, 3.4, 4.2, 3.6, 1.7, 11.8, materials.concrete, true);

  // East Wall (local x = +9.0) with Panoramic Reinforced Observation Window (z in [-7.2, +2.8], y in [1.05, 2.65])
  addBunkerBox(0.9, 1.05, 20.0, 9.0, 0.525, 0, materials.concrete, true); // Lower wall
  addBunkerBox(0.9, 1.4, 20.0, 9.0, 3.3, 0, materials.concrete, true); // Upper wall
  addBunkerBox(0.9, 1.6, 2.8, 9.0, 1.85, -8.6, materials.concrete, true); // North pillar
  addBunkerBox(0.9, 1.6, 7.2, 9.0, 1.85, 6.4, materials.concrete, true); // South pillar
  // Window mullions & Armored Blast Glass
  addBunkerBox(0.32, 1.6, 0.25, 9.0, 1.85, -2.2, materials.steel, false);
  addBunkerBox(0.12, 1.58, 9.8, 9.0, 1.85, -2.2, materials.blastGlass, true, false);

  // Animated Hydraulic Blast Door (local x = 0 closed -> x = 3.7 open)
  const blastDoorGroup = new THREE.Group();
  const blastDoorClosedX = 0;
  const blastDoorOpenX = 3.7;
  blastDoorGroup.position.set(blastDoorClosedX, 1.5, 9.48);
  bunkerGroup.add(blastDoorGroup);

  const doorPlateGeo = new THREE.BoxGeometry(3.75, 2.95, 0.34);
  const doorRibGeo = new THREE.BoxGeometry(3.45, 0.16, 0.44);
  const doorWheelGeo = new THREE.TorusGeometry(0.32, 0.06, 8, 20);
  geometriesToDispose.push(doorPlateGeo, doorRibGeo, doorWheelGeo);

  const doorPlate = new THREE.Mesh(doorPlateGeo, materials.steel);
  doorPlate.castShadow = !isSoftwareGl;
  doorPlate.receiveShadow = true;
  blastDoorGroup.add(doorPlate);

  for (const ry of [-0.95, 0, 0.95]) {
    const rib = new THREE.Mesh(doorRibGeo, materials.hazard);
    rib.position.set(0, ry, 0);
    blastDoorGroup.add(rib);
  }
  const wheelOuter = new THREE.Mesh(doorWheelGeo, materials.missileAccent);
  wheelOuter.position.set(-0.8, 0, 0.22);
  blastDoorGroup.add(wheelOuter);
  const wheelInner = new THREE.Mesh(doorWheelGeo, materials.missileAccent);
  wheelInner.position.set(-0.8, 0, -0.22);
  blastDoorGroup.add(wheelInner);

  // Dynamic Door Collider in world space
  const doorCollider: AABB = {
    minX: BUNKER_ORIGIN.x - 1.85,
    maxX: BUNKER_ORIGIN.x + 1.85,
    minZ: BUNKER_ORIGIN.z + 9.2,
    maxZ: BUNKER_ORIGIN.z + 9.8,
  };

  // Exterior 4-Digit Security Keypad & Live Wall Sticky Note
  const keypadGroup = new THREE.Group();
  keypadGroup.position.set(-2.38, 1.44, 10.04);
  bunkerGroup.add(keypadGroup);

  const keypadBackGeo = new THREE.BoxGeometry(0.42, 0.66, 0.12);
  const keypadLcdGeo = new THREE.BoxGeometry(0.3, 0.11, 0.03);
  const keypadBtnGeo = new THREE.BoxGeometry(0.068, 0.068, 0.03);
  const keypadLedGeo = new THREE.SphereGeometry(0.024, 10, 8);
  geometriesToDispose.push(keypadBackGeo, keypadLcdGeo, keypadBtnGeo, keypadLedGeo);

  const extKeypadBody = new THREE.Mesh(keypadBackGeo, materials.steel);
  keypadGroup.add(extKeypadBody);

  const keypadLcdMat = new THREE.MeshStandardMaterial({
    color: 0x064e3b,
    emissive: 0x10b981,
    emissiveIntensity: 0.7,
    roughness: 0.2,
  });
  extraMaterialsToDispose.push(keypadLcdMat);
  const keypadLcd = new THREE.Mesh(keypadLcdGeo, keypadLcdMat);
  keypadLcd.position.set(0, 0.21, 0.06);
  keypadGroup.add(keypadLcd);

  const keypadLedMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.0,
  });
  extraMaterialsToDispose.push(keypadLedMat);
  const keypadLed = new THREE.Mesh(keypadLedGeo, keypadLedMat);
  keypadLed.position.set(0.14, 0.285, 0.065);
  keypadGroup.add(keypadLed);

  const keypadKeyMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.35,
    metalness: 0.45,
  });
  extraMaterialsToDispose.push(keypadKeyMat);

  const doorKeypadMeshes: THREE.Object3D[] = [extKeypadBody, keypadLcd];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const btn = new THREE.Mesh(keypadBtnGeo, keypadKeyMat);
      btn.position.set(-0.095 + col * 0.095, 0.08 - row * 0.095, 0.065);
      keypadGroup.add(btn);
      doorKeypadMeshes.push(btn);
    }
  }

  // Live Sticky Note mounted right beside the keypad showing the entered bunker password
  const stickyNoteGeo = new THREE.PlaneGeometry(0.5, 0.5);
  geometriesToDispose.push(stickyNoteGeo);
  const stickyNoteMat = new THREE.MeshStandardMaterial({
    map: textures.keypadNote,
    roughness: 0.85,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  extraMaterialsToDispose.push(stickyNoteMat);
  const stickyNoteMesh = new THREE.Mesh(stickyNoteGeo, stickyNoteMat);
  stickyNoteMesh.position.set(-2.93, 1.56, 10.02);
  stickyNoteMesh.rotation.z = 0.045;
  bunkerGroup.add(stickyNoteMesh);
  const doorNoteMeshes: THREE.Object3D[] = [stickyNoteMesh];

  // Interior Door Switch (one-press exit)
  const intSwitchGeo = new THREE.BoxGeometry(0.38, 0.62, 0.16);
  geometriesToDispose.push(intSwitchGeo);
  const intSwitch = new THREE.Mesh(intSwitchGeo, materials.steel);
  intSwitch.position.set(-2.55, 1.45, 8.88);
  bunkerGroup.add(intSwitch);

  const doorExteriorKeypadPos = new THREE.Vector3(
    BUNKER_ORIGIN.x - 2.38,
    BUNKER_ORIGIN.y + 1.44,
    BUNKER_ORIGIN.z + 10.18,
  );
  const doorInteriorSwitchPos = new THREE.Vector3(
    BUNKER_ORIGIN.x - 2.55,
    BUNKER_ORIGIN.y + 1.45,
    BUNKER_ORIGIN.z + 8.8,
  );

  // ---------------------------------------------------------------------------
  // 6B. EXTERIOR URANIUM GENERATOR & REFINERY STATION (Outside Bunker Entrance)
  // ---------------------------------------------------------------------------
  const genGroup = new THREE.Group();
  genGroup.position.set(-6.8, 0, 13.4);
  genGroup.rotation.y = Math.PI * 0.18;
  bunkerGroup.add(genGroup);

  const genBaseGeo = new THREE.BoxGeometry(2.45, 0.28, 2.05);
  const genCabinetGeo = new THREE.BoxGeometry(2.05, 1.72, 0.88);
  const genPipeGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.85, 10);
  const genCoreGlassGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.38, 16);
  const genCoreRodGeo = new THREE.CylinderGeometry(0.12, 0.12, 1.24, 12);
  const genRotorFinGeo = new THREE.BoxGeometry(0.56, 1.05, 0.06);
  const genCapGeo = new THREE.CylinderGeometry(0.48, 0.52, 0.24, 16);
  const genTerminalBoxGeo = new THREE.BoxGeometry(0.76, 1.15, 0.42);
  const genScreenGeo = new THREE.PlaneGeometry(0.64, 0.4);
  geometriesToDispose.push(
    genBaseGeo,
    genCabinetGeo,
    genPipeGeo,
    genCoreGlassGeo,
    genCoreRodGeo,
    genRotorFinGeo,
    genCapGeo,
    genTerminalBoxGeo,
    genScreenGeo,
  );

  const genBase = new THREE.Mesh(genBaseGeo, materials.hazard);
  genBase.position.set(0, 0.14, 0);
  genBase.receiveShadow = true;
  genGroup.add(genBase);

  const genCabinet = new THREE.Mesh(genCabinetGeo, materials.steel);
  genCabinet.position.set(0, 1.14, -0.45);
  genCabinet.castShadow = !isSoftwareGl;
  genCabinet.receiveShadow = true;
  genGroup.add(genCabinet);

  for (const px of [-0.82, 0.82]) {
    const pipe = new THREE.Mesh(genPipeGeo, materials.trussSteel);
    pipe.position.set(px, 1.2, 0.18);
    genGroup.add(pipe);
  }

  const genGlassMat = new THREE.MeshStandardMaterial({
    color: 0xa7f3d0,
    roughness: 0.12,
    metalness: 0.15,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const genScreenMat = new THREE.MeshStandardMaterial({
    map: textures.generatorScreen,
    emissiveMap: textures.generatorScreen,
    emissive: 0xffffff,
    emissiveIntensity: 0.9,
    roughness: 0.18,
  });
  extraMaterialsToDispose.push(genGlassMat, genScreenMat);

  const genCoreGlass = new THREE.Mesh(genCoreGlassGeo, genGlassMat);
  genCoreGlass.position.set(-0.28, 1.06, 0.42);
  genGroup.add(genCoreGlass);

  const genTopCap = new THREE.Mesh(genCapGeo, materials.bunkerDarkConcrete);
  genTopCap.position.set(-0.28, 1.84, 0.42);
  genGroup.add(genTopCap);

  const uraniumRotorGroup = new THREE.Group();
  uraniumRotorGroup.position.set(-0.28, 1.06, 0.42);
  genGroup.add(uraniumRotorGroup);

  const genCoreRod = new THREE.Mesh(genCoreRodGeo, materials.uraniumGlow);
  uraniumRotorGroup.add(genCoreRod);

  for (let r = 0; r < 3; r++) {
    const fin = new THREE.Mesh(genRotorFinGeo, materials.uraniumGlow);
    fin.rotation.y = (r * Math.PI) / 3;
    uraniumRotorGroup.add(fin);
  }

  const genTerminalBox = new THREE.Mesh(genTerminalBoxGeo, materials.bunkerDarkConcrete);
  genTerminalBox.position.set(0.62, 0.85, 0.52);
  genGroup.add(genTerminalBox);

  const genScreenMesh = new THREE.Mesh(genScreenGeo, genScreenMat);
  genScreenMesh.position.set(0.62, 1.18, 0.74);
  genScreenMesh.rotation.x = -0.18;
  genGroup.add(genScreenMesh);

  const genGlowLight = new THREE.PointLight(0x10b981, 4.5, 8.5, 1.6);
  genGlowLight.position.set(-0.28, 1.25, 0.7);
  genGroup.add(genGlowLight);

  const uraniumGeneratorMeshes: THREE.Object3D[] = [
    genBase,
    genCabinet,
    genCoreGlass,
    genCoreRod,
    genTerminalBox,
    genScreenMesh,
  ];
  const uraniumGeneratorPos = new THREE.Vector3(
    BUNKER_ORIGIN.x - 6.8,
    BUNKER_ORIGIN.y + 1.1,
    BUNKER_ORIGIN.z + 13.4,
  );
  staticColliders.push({
    minX: BUNKER_ORIGIN.x - 8.15,
    maxX: BUNKER_ORIGIN.x - 5.45,
    minZ: BUNKER_ORIGIN.z + 12.15,
    maxZ: BUNKER_ORIGIN.z + 14.65,
  });

  // ---------------------------------------------------------------------------
  // 6C. BUNKER-SIDE MISSILE SELECTOR TERMINAL (East Exterior Wall)
  // ---------------------------------------------------------------------------
  const missileTermGroup = new THREE.Group();
  missileTermGroup.position.set(9.92, 0, 6.4);
  missileTermGroup.rotation.y = Math.PI / 2;
  bunkerGroup.add(missileTermGroup);

  const mtPlinthGeo = new THREE.BoxGeometry(1.45, 0.34, 0.95);
  const mtPedestalGeo = new THREE.BoxGeometry(1.05, 1.32, 0.56);
  const mtHoodGeo = new THREE.BoxGeometry(1.12, 0.68, 0.62);
  const mtScreenGeo = new THREE.PlaneGeometry(0.86, 0.52);
  const mtDeckGeo = new THREE.BoxGeometry(1.02, 0.14, 0.36);
  const mtWhipGeo = new THREE.CylinderGeometry(0.02, 0.03, 0.85, 8);
  geometriesToDispose.push(mtPlinthGeo, mtPedestalGeo, mtHoodGeo, mtScreenGeo, mtDeckGeo, mtWhipGeo);

  const mtPlinth = new THREE.Mesh(mtPlinthGeo, materials.bunkerDarkConcrete);
  mtPlinth.position.set(0, -0.02, 0);
  mtPlinth.receiveShadow = true;
  missileTermGroup.add(mtPlinth);

  const mtPedestal = new THREE.Mesh(mtPedestalGeo, materials.steel);
  mtPedestal.position.set(0, 0.81, -0.06);
  mtPedestal.castShadow = !isSoftwareGl;
  mtPedestal.receiveShadow = true;
  missileTermGroup.add(mtPedestal);

  const mtHood = new THREE.Mesh(mtHoodGeo, materials.bunkerDarkConcrete);
  mtHood.position.set(0, 1.72, -0.04);
  mtHood.castShadow = !isSoftwareGl;
  missileTermGroup.add(mtHood);

  const mtScreenMat = new THREE.MeshStandardMaterial({
    map: textures.missileTerminalScreen,
    emissiveMap: textures.missileTerminalScreen,
    emissive: 0xffffff,
    emissiveIntensity: 0.92,
    roughness: 0.18,
  });
  extraMaterialsToDispose.push(mtScreenMat);
  const mtScreen = new THREE.Mesh(mtScreenGeo, mtScreenMat);
  mtScreen.position.set(0, 1.72, 0.28);
  missileTermGroup.add(mtScreen);

  const mtDeck = new THREE.Mesh(mtDeckGeo, materials.hazard);
  mtDeck.position.set(0, 1.12, 0.32);
  mtDeck.rotation.x = 0.24;
  missileTermGroup.add(mtDeck);

  const mtWhip = new THREE.Mesh(mtWhipGeo, materials.trussSteel);
  mtWhip.position.set(0.42, 2.42, -0.18);
  missileTermGroup.add(mtWhip);

  const mtAccentLight = new THREE.PointLight(0x38bdf8, 2.6, 6.5, 1.8);
  mtAccentLight.position.set(0, 1.8, 0.72);
  missileTermGroup.add(mtAccentLight);

  const missileTerminalMeshes: THREE.Object3D[] = [
    mtPlinth,
    mtPedestal,
    mtHood,
    mtScreen,
    mtDeck,
  ];
  const missileTerminalPos = new THREE.Vector3(
    BUNKER_ORIGIN.x + 10.65,
    BUNKER_ORIGIN.y + 1.2,
    BUNKER_ORIGIN.z + 6.4,
  );
  staticColliders.push({
    minX: BUNKER_ORIGIN.x + 9.4,
    maxX: BUNKER_ORIGIN.x + 10.48,
    minZ: BUNKER_ORIGIN.z + 5.6,
    maxZ: BUNKER_ORIGIN.z + 7.2,
  });

  // ---------------------------------------------------------------------------
  // 6D. RP-1 FUEL GENERATOR & STORAGE STATION (Valley Meadow)
  // ---------------------------------------------------------------------------
  const fuelGenGroup = new THREE.Group();
  fuelGenGroup.position.set(FUEL_GEN_ORIGIN.x, FUEL_GEN_ORIGIN.y, FUEL_GEN_ORIGIN.z);
  fuelGenGroup.rotation.y = -Math.PI * 0.14;
  root.add(fuelGenGroup);

  const fgPadGeo = new THREE.BoxGeometry(3.6, 0.36, 2.75);
  const fgTrimGeo = new THREE.BoxGeometry(3.7, 0.12, 2.85);
  const fgTankGeo = new THREE.CylinderGeometry(0.48, 0.48, 2.15, 16);
  fgTankGeo.rotateZ(Math.PI / 2);
  const fgTankCapGeo = new THREE.SphereGeometry(0.48, 14, 10);
  const fgCradleGeo = new THREE.BoxGeometry(0.24, 0.65, 0.85);
  const fgGaugeHousingGeo = new THREE.BoxGeometry(0.42, 1.68, 0.42);
  const fgGaugeFillGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.32, 12);
  fgGaugeFillGeo.translate(0, 0.66, 0);
  const fgPistonHousingGeo = new THREE.CylinderGeometry(0.22, 0.26, 0.9, 12);
  const fgPistonRodGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.65, 10);
  const fgKioskGeo = new THREE.BoxGeometry(0.84, 1.28, 0.48);
  const fgScreenGeo = new THREE.PlaneGeometry(0.7, 0.44);
  geometriesToDispose.push(
    fgPadGeo,
    fgTrimGeo,
    fgTankGeo,
    fgTankCapGeo,
    fgCradleGeo,
    fgGaugeHousingGeo,
    fgGaugeFillGeo,
    fgPistonHousingGeo,
    fgPistonRodGeo,
    fgKioskGeo,
    fgScreenGeo,
  );

  const fgPad = new THREE.Mesh(fgPadGeo, materials.bunkerDarkConcrete);
  fgPad.position.set(0, -0.02, 0);
  fgPad.receiveShadow = true;
  fuelGenGroup.add(fgPad);

  const fgTrim = new THREE.Mesh(fgTrimGeo, materials.hazard);
  fgTrim.position.set(0, 0.15, 0);
  fgTrim.receiveShadow = true;
  fuelGenGroup.add(fgTrim);

  // Two horizontal RP-1 propellant tanks
  const fgTanks: THREE.Mesh[] = [];
  for (const tz of [-0.62, 0.18]) {
    const tank = new THREE.Mesh(fgTankGeo, materials.titaniumBody);
    tank.position.set(-0.32, 0.96, tz);
    tank.castShadow = !isSoftwareGl;
    tank.receiveShadow = true;
    fuelGenGroup.add(tank);
    fgTanks.push(tank);

    for (const cx of [-1.39, 0.75]) {
      const cap = new THREE.Mesh(fgTankCapGeo, materials.goldTrim);
      cap.position.set(cx, 0.96, tz);
      fuelGenGroup.add(cap);
    }
    for (const sx of [-0.95, 0.3]) {
      const cradle = new THREE.Mesh(fgCradleGeo, materials.steel);
      cradle.position.set(sx, 0.52, tz);
      fuelGenGroup.add(cradle);
    }
  }

  // Sight-glass fuel level gauge column
  const fgGaugeHousing = new THREE.Mesh(fgGaugeHousingGeo, materials.steel);
  fgGaugeHousing.position.set(1.22, 1.02, -0.62);
  fuelGenGroup.add(fgGaugeHousing);

  const fuelGaugeMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  extraMaterialsToDispose.push(fuelGaugeMat);
  const fuelGaugeFill = new THREE.Mesh(fgGaugeFillGeo, fuelGaugeMat);
  fuelGaugeFill.position.set(1.22, 0.32, -0.38);
  fuelGenGroup.add(fuelGaugeFill);

  // Reciprocating synthesis pump piston
  const fgPistonHousing = new THREE.Mesh(fgPistonHousingGeo, materials.bunkerDarkConcrete);
  fgPistonHousing.position.set(-1.15, 0.65, 0.88);
  fuelGenGroup.add(fgPistonHousing);

  const fuelPistonRod = new THREE.Mesh(fgPistonRodGeo, materials.goldTrim);
  fuelPistonRod.position.set(-1.15, 1.15, 0.88);
  fuelGenGroup.add(fuelPistonRod);

  // Fuel Plant Operator Screen
  const fgKiosk = new THREE.Mesh(fgKioskGeo, materials.steel);
  fgKiosk.position.set(0.35, 0.85, 0.92);
  fgKiosk.castShadow = !isSoftwareGl;
  fuelGenGroup.add(fgKiosk);

  const fgScreenMat = new THREE.MeshStandardMaterial({
    map: textures.fuelGeneratorScreen,
    emissiveMap: textures.fuelGeneratorScreen,
    emissive: 0xffffff,
    emissiveIntensity: 0.9,
    roughness: 0.18,
  });
  extraMaterialsToDispose.push(fgScreenMat);
  const fgScreen = new THREE.Mesh(fgScreenGeo, fgScreenMat);
  fgScreen.position.set(0.35, 1.18, 1.17);
  fgScreen.rotation.x = -0.16;
  fuelGenGroup.add(fgScreen);

  const fgGlowLight = new THREE.PointLight(0xf59e0b, 3.2, 7.5, 1.7);
  fgGlowLight.position.set(0.35, 1.45, 1.35);
  fuelGenGroup.add(fgGlowLight);

  const fuelGeneratorMeshes: THREE.Object3D[] = [
    ...fgTanks,
    fgPad,
    fgTrim,
    fgGaugeHousing,
    fuelGaugeFill,
    fgPistonHousing,
    fgKiosk,
    fgScreen,
  ];
  const fuelGeneratorPos = new THREE.Vector3(
    FUEL_GEN_ORIGIN.x,
    FUEL_GEN_ORIGIN.y + 1.1,
    FUEL_GEN_ORIGIN.z,
  );
  staticColliders.push({
    minX: FUEL_GEN_ORIGIN.x - 1.95,
    maxX: FUEL_GEN_ORIGIN.x + 1.95,
    minZ: FUEL_GEN_ORIGIN.z - 1.55,
    maxZ: FUEL_GEN_ORIGIN.z + 1.55,
  });

  // ---------------------------------------------------------------------------
  // 6E. ROTATING LAUNCH SIREN WARNING BEACONS (Bunker Lintel + Gantry Spire)
  // ---------------------------------------------------------------------------
  const sirenMountGeo = new THREE.BoxGeometry(0.36, 0.16, 0.32);
  const sirenDomeGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.28, 14);
  const sirenReflectorGeo = new THREE.BoxGeometry(0.18, 0.18, 0.06);
  geometriesToDispose.push(sirenMountGeo, sirenDomeGeo, sirenReflectorGeo);

  const sirenDomeMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff1e1e,
    emissiveIntensity: 0.25,
    roughness: 0.2,
    metalness: 0.15,
  });
  extraMaterialsToDispose.push(sirenDomeMat);

  const bunkerSirenGroup = new THREE.Group();
  bunkerSirenGroup.position.set(0, 3.38, 10.06);
  bunkerGroup.add(bunkerSirenGroup);
  bunkerSirenGroup.add(new THREE.Mesh(sirenMountGeo, materials.steel));

  const bunkerSirenDome = new THREE.Mesh(sirenDomeGeo, sirenDomeMat);
  bunkerSirenDome.position.set(0, 0.2, 0);
  bunkerSirenGroup.add(bunkerSirenDome);

  const bunkerSirenHead = new THREE.Mesh(sirenReflectorGeo, materials.goldTrim);
  bunkerSirenHead.position.set(0, 0.2, 0);
  bunkerSirenGroup.add(bunkerSirenHead);

  const bunkerSirenLight = new THREE.PointLight(0xff2222, 0, 24, 1.4);
  bunkerSirenLight.position.set(0, 0.35, 0.4);
  bunkerSirenGroup.add(bunkerSirenLight);

  // Rooftop Entrance Mark Beacon above doorway so the bunker is visibly marked in 3D
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.35,
  });
  extraMaterialsToDispose.push(beaconMat);
  const beaconPostGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.75, 8);
  const beaconDiamondGeo = new THREE.OctahedronGeometry(0.42, 0);
  geometriesToDispose.push(beaconPostGeo, beaconDiamondGeo);

  const beaconPost = new THREE.Mesh(beaconPostGeo, materials.steel);
  beaconPost.position.set(0, 4.95, 9.6);
  bunkerGroup.add(beaconPost);

  const bunkerBeacon = new THREE.Mesh(beaconDiamondGeo, beaconMat);
  bunkerBeacon.position.set(0, 5.65, 9.6);
  bunkerGroup.add(bunkerBeacon);

  const padSirenLight = new THREE.PointLight(0xff2222, 0, 48, 1.3);
  padSirenLight.position.set(PAD_ORIGIN.x - 5.2, PAD_ORIGIN.y + 23.2, PAD_ORIGIN.z);
  root.add(padSirenLight);

  const padSirenDome = new THREE.Mesh(sirenDomeGeo, sirenDomeMat);
  padSirenDome.scale.setScalar(2.4);
  padSirenDome.position.set(PAD_ORIGIN.x - 5.2, PAD_ORIGIN.y + 22.8, PAD_ORIGIN.z);
  root.add(padSirenDome);

  // Bunker Interior Props: Server Racks, Wall Map, & Launch Control Console
  const rackMat = new THREE.MeshStandardMaterial({
    color: 0x1c2128,
    roughness: 0.45,
    metalness: 0.72,
  });
  extraMaterialsToDispose.push(rackMat);

  for (let r = 0; r < 4; r++) {
    addBunkerBox(1.2, 2.5, 0.85, -6.2 + r * 1.45, 1.25, -8.3, rackMat, true);
  }

  // Wall Tactical Map Display on North wall
  const mapScreenMat = new THREE.MeshStandardMaterial({
    map: textures.bunkerMapScreen,
    emissiveMap: textures.bunkerMapScreen,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  extraMaterialsToDispose.push(mapScreenMat);
  const wallMapGeo = new THREE.PlaneGeometry(4.4, 2.2);
  geometriesToDispose.push(wallMapGeo);
  const wallMap = new THREE.Mesh(wallMapGeo, mapScreenMat);
  wallMap.position.set(3.2, 2.15, -8.98);
  bunkerGroup.add(wallMap);

  // Interactive Launch Control Console Desk (near East Observation Window)
  // Positioned at local (6.4, 0, -2.4), rotated -90 deg so local +Z faces West (-X) toward the player
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(6.4, 0, -2.4);
  consoleGroup.rotation.y = -Math.PI / 2;
  bunkerGroup.add(consoleGroup);

  const deskBaseGeo = new THREE.BoxGeometry(3.4, 0.95, 1.15);
  const deskDeckGeo = new THREE.BoxGeometry(3.5, 0.14, 1.28);
  const monitorBoxGeo = new THREE.BoxGeometry(1.45, 0.88, 0.22);
  const screenGeo = new THREE.PlaneGeometry(1.32, 0.72);
  const keySlotHousingGeo = new THREE.BoxGeometry(0.42, 0.12, 0.42);
  const keyBeaconGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.04, 18);
  const buttonPedestalGeo = new THREE.BoxGeometry(0.42, 0.12, 0.42);
  const buttonDomeGeo = new THREE.CylinderGeometry(0.12, 0.14, 0.12, 18);
  geometriesToDispose.push(
    deskBaseGeo,
    deskDeckGeo,
    monitorBoxGeo,
    screenGeo,
    keySlotHousingGeo,
    keyBeaconGeo,
    buttonPedestalGeo,
    buttonDomeGeo,
  );

  const deskBase = new THREE.Mesh(deskBaseGeo, materials.steel);
  deskBase.position.set(0, 0.475, 0);
  consoleGroup.add(deskBase);

  const deskDeck = new THREE.Mesh(deskDeckGeo, materials.bunkerDarkConcrete);
  deskDeck.position.set(0, 1.0, 0);
  consoleGroup.add(deskDeck);

  // 1. Targeting Monitor on Left Side of Desk (facing +Z toward player)
  const monitorBox = new THREE.Mesh(monitorBoxGeo, rackMat);
  monitorBox.position.set(-0.75, 1.52, -0.08);
  monitorBox.rotation.x = -0.16;
  consoleGroup.add(monitorBox);

  const crtMat = new THREE.MeshStandardMaterial({
    map: textures.consoleScreen,
    emissiveMap: textures.consoleScreen,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.95,
    roughness: 0.15,
  });
  extraMaterialsToDispose.push(crtMat);
  const crtScreen = new THREE.Mesh(screenGeo, crtMat);
  crtScreen.position.set(-0.75, 1.52, 0.04);
  crtScreen.rotation.x = -0.16;
  consoleGroup.add(crtScreen);

  // 2. Blinking Red Launch Key Slot + 3D Turning Key beside Monitor
  const keySlotBox = new THREE.Mesh(keySlotHousingGeo, materials.hazard);
  keySlotBox.position.set(0.32, 1.11, 0.15);
  consoleGroup.add(keySlotBox);

  const consoleKeyBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.0,
    roughness: 0.2,
  });
  extraMaterialsToDispose.push(consoleKeyBeaconMat);
  const keyBeacon = new THREE.Mesh(keyBeaconGeo, consoleKeyBeaconMat);
  keyBeacon.position.set(0.32, 1.18, 0.15);
  consoleGroup.add(keyBeacon);

  // 3D Physical Key that inserts & turns 90 degrees
  const physicalKeyGroup = new THREE.Group();
  physicalKeyGroup.position.set(0.32, 1.32, 0.15);
  consoleGroup.add(physicalKeyGroup);

  const keyShaftGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.18, 10);
  const keyHandleGeo = new THREE.BoxGeometry(0.16, 0.095, 0.032);
  geometriesToDispose.push(keyShaftGeo, keyHandleGeo);

  const keyShaft = new THREE.Mesh(keyShaftGeo, materials.steel);
  keyShaft.position.y = 0.02;
  physicalKeyGroup.add(keyShaft);

  const keyHandleMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.4,
    roughness: 0.3,
    metalness: 0.25,
  });
  extraMaterialsToDispose.push(keyHandleMat);
  const keyHandle = new THREE.Mesh(keyHandleGeo, keyHandleMat);
  keyHandle.position.y = 0.12;
  physicalKeyGroup.add(keyHandle);

  // 3. Big Red Launch Button beside the Key
  const buttonPedestal = new THREE.Mesh(buttonPedestalGeo, materials.hazard);
  buttonPedestal.position.set(1.05, 1.11, 0.15);
  consoleGroup.add(buttonPedestal);

  const launchButtonMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.15,
  });
  extraMaterialsToDispose.push(launchButtonMat);
  const launchButtonDome = new THREE.Mesh(buttonDomeGeo, launchButtonMat);
  launchButtonDome.position.set(1.05, 1.22, 0.15);
  consoleGroup.add(launchButtonDome);

  const consoleMonitorMeshes: THREE.Object3D[] = [crtScreen, monitorBox];
  const consoleKeyMeshes: THREE.Object3D[] = [keySlotBox, keyBeacon, keyShaft, keyHandle];
  const consoleButtonMeshes: THREE.Object3D[] = [buttonPedestal, launchButtonDome];

  staticColliders.push({
    minX: BUNKER_ORIGIN.x + 5.7,
    maxX: BUNKER_ORIGIN.x + 7.1,
    minZ: BUNKER_ORIGIN.z - 4.2,
    maxZ: BUNKER_ORIGIN.z - 0.6,
  });

  const consoleWorldPos = new THREE.Vector3(
    BUNKER_ORIGIN.x + 5.2,
    BUNKER_ORIGIN.y + 1.2,
    BUNKER_ORIGIN.z - 2.4,
  );

  // Bunker Rooftop Radar Mast & Ventilation Stacks
  const ventGeo = new THREE.BoxGeometry(1.4, 1.2, 1.4);
  const mastGeo = new THREE.CylinderGeometry(0.14, 0.2, 3.6, 8);
  const dishGeo = new THREE.SphereGeometry(1.1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.42);
  geometriesToDispose.push(ventGeo, mastGeo, dishGeo);

  const vent1 = new THREE.Mesh(ventGeo, materials.steel);
  vent1.position.set(-5.2, 5.2, -4.5);
  bunkerGroup.add(vent1);

  const vent2 = new THREE.Mesh(ventGeo, materials.steel);
  vent2.position.set(-5.2, 5.2, 3.5);
  bunkerGroup.add(vent2);

  const mast = new THREE.Mesh(mastGeo, materials.steel);
  mast.position.set(4.5, 6.4, -5.5);
  bunkerGroup.add(mast);

  const radarDish = new THREE.Group();
  radarDish.position.set(4.5, 8.2, -5.5);
  const dishMesh = new THREE.Mesh(dishGeo, materials.missileBody);
  dishMesh.rotation.x = Math.PI * 0.68;
  radarDish.add(dishMesh);
  bunkerGroup.add(radarDish);

  // Bunker Interior Industrial Lighting
  const bunkerLight1 = new THREE.PointLight(0xffdfb0, 14, 22, 1.5);
  bunkerLight1.position.set(BUNKER_ORIGIN.x - 1.5, BUNKER_ORIGIN.y + 3.4, BUNKER_ORIGIN.z - 2.5);
  root.add(bunkerLight1);

  const bunkerLight2 = new THREE.PointLight(0x9bd3ff, 10, 18, 1.5);
  bunkerLight2.position.set(BUNKER_ORIGIN.x + 3.8, BUNKER_ORIGIN.y + 3.3, BUNKER_ORIGIN.z + 3.5);
  root.add(bunkerLight2);

  // ---------------------------------------------------------------------------
  // 7. HEAVY ICBM LAUNCH PAD, GANTRY TOWER & NUCLEAR MISSILE
  // ---------------------------------------------------------------------------
  const padGroup = new THREE.Group();
  padGroup.position.set(PAD_ORIGIN.x, PAD_ORIGIN.y, PAD_ORIGIN.z);
  root.add(padGroup);

  // Concrete Launch Apron (20m x 20m, top at local y = 0.8 -> world y = 2.0)
  const apronGeo = new THREE.BoxGeometry(20, 0.85, 20);
  const rampGeo = new THREE.BoxGeometry(5.5, 0.85, 6.5);
  const pitCurbGeo = new THREE.BoxGeometry(6.8, 0.35, 6.8);
  const deflectorGeo = new THREE.BoxGeometry(5.6, 0.5, 5.6);
  geometriesToDispose.push(apronGeo, rampGeo, pitCurbGeo, deflectorGeo);

  const apron = new THREE.Mesh(apronGeo, materials.concrete);
  apron.position.set(0, 0.4, 0);
  apron.receiveShadow = true;
  padGroup.add(apron);

  // Accessible sloped walk-up ramp on South-West corner
  const ramp = new THREE.Mesh(rampGeo, materials.concrete);
  ramp.position.set(-7.5, 0.0, 12.2);
  ramp.rotation.x = -0.13;
  ramp.receiveShadow = true;
  padGroup.add(ramp);

  // Flame Trench Curb & Blast Deflector
  const pitCurb = new THREE.Mesh(pitCurbGeo, materials.hazard);
  pitCurb.position.set(0, 0.92, 0);
  padGroup.add(pitCurb);

  const deflector = new THREE.Mesh(deflectorGeo, materials.bunkerDarkConcrete);
  deflector.position.set(0, 0.72, 0);
  padGroup.add(deflector);

  // Perimeter concrete blast walls on North & East edges
  const blastWallGeo = new THREE.BoxGeometry(18, 2.4, 0.8);
  geometriesToDispose.push(blastWallGeo);
  const northBlastWall = new THREE.Mesh(blastWallGeo, materials.concrete);
  northBlastWall.position.set(0, 2.0, -9.4);
  northBlastWall.castShadow = !isSoftwareGl;
  padGroup.add(northBlastWall);
  staticColliders.push({
    minX: PAD_ORIGIN.x - 9,
    maxX: PAD_ORIGIN.x + 9,
    minZ: PAD_ORIGIN.z - 9.8,
    maxZ: PAD_ORIGIN.z - 9.0,
  });

  // 4 Corner Floodlight Towers
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.16, 8.5, 8);
  const lampHeadGeo = new THREE.BoxGeometry(0.9, 0.45, 0.4);
  const lampLensMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffe4b5,
    emissiveIntensity: 1.8,
  });
  geometriesToDispose.push(poleGeo, lampHeadGeo);
  extraMaterialsToDispose.push(lampLensMat);

  for (const [lx, lz] of [
    [-8.8, -8.2],
    [8.8, -8.2],
    [-8.8, 8.2],
    [8.8, 8.2],
  ]) {
    const pole = new THREE.Mesh(poleGeo, materials.trussSteel);
    pole.position.set(lx, 5.0, lz);
    padGroup.add(pole);
    const head = new THREE.Mesh(lampHeadGeo, lampLensMat);
    head.position.set(lx, 9.2, lz);
    head.lookAt(0, 4, 0);
    padGroup.add(head);
  }

  // Service Gantry / Umbilical Tower (at local x = -5.2, z = 0)
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(-5.2, 0.8, 0);
  padGroup.add(gantryGroup);

  const colGeo = new THREE.BoxGeometry(0.32, 22.0, 0.32);
  const braceGeo = new THREE.BoxGeometry(2.6, 0.18, 2.6);
  const spireGeo = new THREE.CylinderGeometry(0.03, 0.1, 4.0, 6);
  geometriesToDispose.push(colGeo, braceGeo, spireGeo);

  for (const [cx, cz] of [
    [-1.1, -1.1],
    [1.1, -1.1],
    [-1.1, 1.1],
    [1.1, 1.1],
  ]) {
    const col = new THREE.Mesh(colGeo, materials.trussSteel);
    col.position.set(cx, 11.0, cz);
    col.castShadow = !isSoftwareGl;
    gantryGroup.add(col);
  }
  for (let y = 3.0; y <= 21.0; y += 3.0) {
    const brace = new THREE.Mesh(braceGeo, materials.trussSteel);
    brace.position.set(0, y, 0);
    gantryGroup.add(brace);
  }
  const spire = new THREE.Mesh(spireGeo, materials.steel);
  spire.position.set(0, 24.0, 0);
  gantryGroup.add(spire);

  staticColliders.push({
    minX: PAD_ORIGIN.x - 6.6,
    maxX: PAD_ORIGIN.x - 3.8,
    minZ: PAD_ORIGIN.z - 1.4,
    maxZ: PAD_ORIGIN.z + 1.4,
  });

  // Retractable Umbilical Arms
  const armGeo = new THREE.BoxGeometry(3.8, 0.28, 0.45);
  armGeo.translate(1.9, 0, 0);
  geometriesToDispose.push(armGeo);

  const umbilicalArmLower = new THREE.Group();
  umbilicalArmLower.position.set(1.1, 8.2, 0);
  const armLMesh = new THREE.Mesh(armGeo, materials.hazard);
  umbilicalArmLower.add(armLMesh);
  gantryGroup.add(umbilicalArmLower);

  const umbilicalArmUpper = new THREE.Group();
  umbilicalArmUpper.position.set(1.1, 14.8, 0);
  const armUMesh = new THREE.Mesh(armGeo, materials.hazard);
  umbilicalArmUpper.add(armUMesh);
  gantryGroup.add(umbilicalArmUpper);

  // 4 Distinct Unlockable 3D Missile Assemblies on Launch Pad-01
  const missileBasePos = new THREE.Vector3(PAD_ORIGIN.x, PAD_ORIGIN.y + 1.05, PAD_ORIGIN.z);
  const missileGroup = new THREE.Group();
  missileGroup.position.copy(missileBasePos);
  root.add(missileGroup);

  const nozzleGeo = new THREE.CylinderGeometry(0.28, 0.46, 1.1, 14);
  const skirtGeo = new THREE.CylinderGeometry(1.35, 1.48, 1.6, 20);
  const finGeo = new THREE.BoxGeometry(0.14, 2.2, 1.1);
  const stage1Geo = new THREE.CylinderGeometry(1.28, 1.35, 10.5, 20);
  const interstageGeo = new THREE.CylinderGeometry(1.12, 1.28, 1.4, 20);
  const stage2Geo = new THREE.CylinderGeometry(1.06, 1.12, 4.8, 20);
  const fairingGeo = new THREE.CylinderGeometry(0.68, 1.06, 1.6, 20);
  const warheadGeo = new THREE.ConeGeometry(0.68, 2.8, 20);
  const bandGeo = new THREE.CylinderGeometry(1.31, 1.31, 0.65, 20);

  // Variant-specific geometries (MIRV triple cones, Goliath strap-on boosters, Helios stealth fins/glide head)
  const mirvMiniConeGeo = new THREE.ConeGeometry(0.32, 1.9, 14);
  const goliathBoosterGeo = new THREE.CylinderGeometry(0.55, 0.62, 11.2, 16);
  const goliathBoosterCapGeo = new THREE.ConeGeometry(0.55, 1.4, 16);
  const heliosFinGeo = new THREE.BoxGeometry(0.12, 3.6, 1.75);
  const heliosRingGeo = new THREE.TorusGeometry(1.28, 0.1, 8, 24);
  const heliosNoseGeo = new THREE.ConeGeometry(0.92, 4.4, 8);

  geometriesToDispose.push(
    nozzleGeo,
    skirtGeo,
    finGeo,
    stage1Geo,
    interstageGeo,
    stage2Geo,
    fairingGeo,
    warheadGeo,
    bandGeo,
    mirvMiniConeGeo,
    goliathBoosterGeo,
    goliathBoosterCapGeo,
    heliosFinGeo,
    heliosRingGeo,
    heliosNoseGeo,
  );

  const buildStandardCore = (
    targetGroup: THREE.Group,
    bodyMat: THREE.Material,
    accentMat: THREE.Material,
    noseMat: THREE.Material,
    scaleXZ = 1,
    includeWarhead = true,
  ) => {
    for (const [nx, nz] of [
      [-0.55 * scaleXZ, -0.55 * scaleXZ],
      [0.55 * scaleXZ, -0.55 * scaleXZ],
      [-0.55 * scaleXZ, 0.55 * scaleXZ],
      [0.55 * scaleXZ, 0.55 * scaleXZ],
    ]) {
      const nozzle = new THREE.Mesh(nozzleGeo, materials.missileWarhead);
      nozzle.position.set(nx, 0.55, nz);
      targetGroup.add(nozzle);
    }

    const skirt = new THREE.Mesh(skirtGeo, materials.steel);
    skirt.position.set(0, 1.7, 0);
    skirt.scale.set(scaleXZ, 1, scaleXZ);
    skirt.castShadow = !isSoftwareGl;
    targetGroup.add(skirt);

    for (let f = 0; f < 4; f++) {
      const fin = new THREE.Mesh(finGeo, accentMat);
      const angle = (f * Math.PI) / 2;
      fin.position.set(Math.sin(angle) * 1.65 * scaleXZ, 1.9, Math.cos(angle) * 1.65 * scaleXZ);
      fin.rotation.y = angle;
      fin.castShadow = !isSoftwareGl;
      targetGroup.add(fin);
    }

    const stage1 = new THREE.Mesh(stage1Geo, bodyMat);
    stage1.position.set(0, 7.75, 0);
    stage1.scale.set(scaleXZ, 1, scaleXZ);
    stage1.castShadow = !isSoftwareGl;
    targetGroup.add(stage1);

    const hazardBand = new THREE.Mesh(bandGeo, materials.hazard);
    hazardBand.position.set(0, 5.2, 0);
    hazardBand.scale.set(scaleXZ, 1, scaleXZ);
    targetGroup.add(hazardBand);

    const interstage = new THREE.Mesh(interstageGeo, accentMat);
    interstage.position.set(0, 13.7, 0);
    interstage.scale.set(scaleXZ, 1, scaleXZ);
    targetGroup.add(interstage);

    const stage2 = new THREE.Mesh(stage2Geo, bodyMat);
    stage2.position.set(0, 16.8, 0);
    stage2.scale.set(scaleXZ, 1, scaleXZ);
    stage2.castShadow = !isSoftwareGl;
    targetGroup.add(stage2);

    const fairing = new THREE.Mesh(fairingGeo, materials.steel);
    fairing.position.set(0, 20.0, 0);
    fairing.scale.set(scaleXZ, 1, scaleXZ);
    targetGroup.add(fairing);

    if (includeWarhead) {
      const warhead = new THREE.Mesh(warheadGeo, noseMat);
      warhead.position.set(0, 22.2, 0);
      warhead.scale.set(scaleXZ, 1, scaleXZ);
      warhead.castShadow = !isSoftwareGl;
      targetGroup.add(warhead);
    }
  };

  // Tier 1: Mark I Fission
  const missileMk1 = new THREE.Group();
  buildStandardCore(missileMk1, materials.missileBody, materials.missileAccent, materials.missileWarhead);
  missileGroup.add(missileMk1);

  // Tier 2: MIRV-3 Vanguard (Titanium body + Gold accents + Triple MIRV warhead cluster)
  const missileVanguard = new THREE.Group();
  buildStandardCore(missileVanguard, materials.titaniumBody, materials.goldTrim, materials.goldTrim, 0.96, false);
  for (let m = 0; m < 3; m++) {
    const ang = (m * Math.PI * 2) / 3;
    const pod = new THREE.Mesh(mirvMiniConeGeo, materials.goldTrim);
    pod.position.set(Math.cos(ang) * 0.34, 21.8, Math.sin(ang) * 0.34);
    pod.castShadow = !isSoftwareGl;
    missileVanguard.add(pod);
  }
  missileVanguard.visible = false;
  missileGroup.add(missileVanguard);

  // Tier 3: Cobalt Goliath (Crimson wide-body + dual strap-on side boosters)
  const missileGoliath = new THREE.Group();
  buildStandardCore(missileGoliath, materials.cobaltRed, materials.steel, materials.missileWarhead, 1.18, true);
  for (const bx of [-1.95, 1.95]) {
    const booster = new THREE.Mesh(goliathBoosterGeo, materials.titaniumBody);
    booster.position.set(bx, 6.4, 0);
    booster.castShadow = !isSoftwareGl;
    missileGoliath.add(booster);

    const bCap = new THREE.Mesh(goliathBoosterCapGeo, materials.hazard);
    bCap.position.set(bx, 12.7, 0);
    missileGoliath.add(bCap);
  }
  missileGoliath.visible = false;
  missileGroup.add(missileGoliath);

  // Tier 4: Helios Omega (Matte-obsidian stealth airframe + plasma rings + swept glide nosecone)
  const missileHelios = new THREE.Group();
  buildStandardCore(missileHelios, materials.stealthBody, materials.uraniumGlow, materials.uraniumGlow, 1.02, false);
  for (let f = 0; f < 4; f++) {
    const ang = (f * Math.PI) / 2 + Math.PI / 4;
    const sFin = new THREE.Mesh(heliosFinGeo, materials.stealthBody);
    sFin.position.set(Math.sin(ang) * 1.75, 4.2, Math.cos(ang) * 1.75);
    sFin.rotation.y = ang;
    missileHelios.add(sFin);
  }
  for (const ry of [6.5, 14.5, 19.2]) {
    const ring = new THREE.Mesh(heliosRingGeo, materials.uraniumGlow);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = ry;
    missileHelios.add(ring);
  }
  const heliosNose = new THREE.Mesh(heliosNoseGeo, materials.stealthBody);
  heliosNose.position.set(0, 22.9, 0);
  heliosNose.castShadow = !isSoftwareGl;
  missileHelios.add(heliosNose);
  missileHelios.visible = false;
  missileGroup.add(missileHelios);

  const missileVariantGroups: Record<MissileTypeId, THREE.Group> = {
    fission_mk1: missileMk1,
    mirv_vanguard: missileVanguard,
    cobalt_goliath: missileGoliath,
    helios_omega: missileHelios,
  };

  // Dynamic Exhaust Plume attached below nozzles
  const exhaustGroup = new THREE.Group();
  exhaustGroup.visible = false;
  missileGroup.add(exhaustGroup);

  const innerFlameGeo = new THREE.ConeGeometry(0.95, 7.5, 14);
  innerFlameGeo.rotateX(Math.PI);
  innerFlameGeo.translate(0, -3.7, 0);
  const outerFlameGeo = new THREE.ConeGeometry(1.7, 13.0, 14);
  outerFlameGeo.rotateX(Math.PI);
  outerFlameGeo.translate(0, -6.2, 0);
  geometriesToDispose.push(innerFlameGeo, outerFlameGeo);

  const innerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c4,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const outerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xff6b1a,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  extraMaterialsToDispose.push(innerFlameMat, outerFlameMat);

  exhaustGroup.add(new THREE.Mesh(innerFlameGeo, innerFlameMat));
  exhaustGroup.add(new THREE.Mesh(outerFlameGeo, outerFlameMat));

  const exhaustLight = new THREE.PointLight(0xff8c2b, 0, 95, 1.4);
  exhaustLight.position.set(0, -2.5, 0);
  exhaustGroup.add(exhaustLight);

  const setMissileVisualType = (typeId: MissileTypeId, exhaustColorHex: number) => {
    (Object.keys(missileVariantGroups) as MissileTypeId[]).forEach((k) => {
      missileVariantGroups[k].visible = k === typeId;
    });
    outerFlameMat.color.setHex(exhaustColorHex);
    exhaustLight.color.setHex(exhaustColorHex);
  };

  staticColliders.push({
    minX: PAD_ORIGIN.x - 1.9,
    maxX: PAD_ORIGIN.x + 1.9,
    minZ: PAD_ORIGIN.z - 1.9,
    maxZ: PAD_ORIGIN.z + 1.9,
  });

  const padInspectPos = new THREE.Vector3(PAD_ORIGIN.x - 3.5, PAD_ORIGIN.y + 1.0, PAD_ORIGIN.z + 5.5);

  // Containment check: is player physically inside the bunker room?
  const collidersCheckInsideBunker = (x: number, y: number, z: number): boolean => {
    const lx = x - BUNKER_ORIGIN.x;
    const lz = z - BUNKER_ORIGIN.z;
    const ly = y - BUNKER_ORIGIN.y;
    return lx > -8.6 && lx < 8.6 && lz > -9.1 && lz < 9.2 && ly >= -0.4 && ly < 4.2;
  };

  // Real-time crater deformation + regeneration sync state
  let deformSyncAccum = 0;
  let wasTerrainDeformed = false;
  let prevMinCol = 0;
  let prevMaxCol = segs;
  let prevMinRow = 0;
  let prevMaxRow = segs;
  const deformDummy = new THREE.Object3D();
  const deformCol = new THREE.Color();
  const deformSample = { dy: 0, scorch: 0, glow: 0 };
  const pineDirty = new Uint8Array(pinePositions.length);
  const oakDirty = new Uint8Array(oakPositions.length);
  const boulderDirty = new Uint8Array(boulderPos.length);
  const grassDirty = new Uint8Array(grassMeta.length);

  const syncTerrainDeformation = (dt: number) => {
    const craters = getActiveCraters();
    const forceSync = consumeTerrainSyncFlag();

    if (craters.length === 0 && !wasTerrainDeformed) {
      return;
    }

    deformSyncAccum += dt;
    if (!forceSync && deformSyncAccum < 0.048) {
      return;
    }
    deformSyncAccum = 0;

    const half = WORLD_SIZE / 2;
    let minCol = segs;
    let maxCol = 0;
    let minRow = segs;
    let maxRow = 0;

    if (craters.length === 0) {
      minCol = prevMinCol;
      maxCol = prevMaxCol;
      minRow = prevMinRow;
      maxRow = prevMaxRow;
      wasTerrainDeformed = false;
    } else {
      for (let i = 0; i < craters.length; i++) {
        const c = craters[i];
        const reach = c.radius * 1.55;
        minCol = Math.min(minCol, Math.floor((c.x - reach + half) / terrainStep));
        maxCol = Math.max(maxCol, Math.ceil((c.x + reach + half) / terrainStep));
        minRow = Math.min(minRow, Math.floor((c.z - reach + half) / terrainStep));
        maxRow = Math.max(maxRow, Math.ceil((c.z + reach + half) / terrainStep));
      }
      minCol = Math.max(0, minCol - 2);
      maxCol = Math.min(segs, maxCol + 2);
      minRow = Math.max(0, minRow - 2);
      maxRow = Math.min(segs, maxRow + 2);

      if (wasTerrainDeformed) {
        minCol = Math.min(minCol, prevMinCol);
        maxCol = Math.max(maxCol, prevMaxCol);
        minRow = Math.min(minRow, prevMinRow);
        maxRow = Math.max(maxRow, prevMaxRow);
      }
      prevMinCol = minCol;
      prevMaxCol = maxCol;
      prevMinRow = minRow;
      prevMaxRow = maxRow;
      wasTerrainDeformed = true;
    }

    // 1. Update deformed terrain heights & scorched/glowing vertex colors
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const idx = row * terrainCols + col;
        const x = posAttr.getX(idx);
        const z = posAttr.getZ(idx);
        const { dy, scorch, glow } = getTerrainDeformAt(x, z, deformSample);

        posAttr.setY(idx, baseTerrainY[idx] + dy);

        let r = baseTerrainColors[idx * 3];
        let g = baseTerrainColors[idx * 3 + 1];
        let b = baseTerrainColors[idx * 3 + 2];

        if (scorch > 0.005) {
          // Dark charred crater floor & dusty ash rim
          const ashR = dy < -1.0 ? 0.075 : 0.22;
          const ashG = dy < -1.0 ? 0.07 : 0.19;
          const ashB = dy < -1.0 ? 0.068 : 0.16;
          const s = Math.min(1, scorch * 1.15);
          r = r + (ashR - r) * s;
          g = g + (ashG - g) * s;
          b = b + (ashB - b) * s;
        }
        if (glow > 0.005) {
          r = Math.min(1, r + glow * 0.92);
          g = Math.min(1, g + glow * 0.34);
          b = Math.min(1, b + glow * 0.04);
        }
        colorAttr.setXYZ(idx, r, g, b);
      }
    }

    // 2. Recompute smooth vertex normals over the deformed grid slice
    const nMinRow = Math.max(0, minRow - 1);
    const nMaxRow = Math.min(segs, maxRow + 1);
    const nMinCol = Math.max(0, minCol - 1);
    const nMaxCol = Math.min(segs, maxCol + 1);
    const doubleStep = terrainStep * 2;

    for (let row = nMinRow; row <= nMaxRow; row++) {
      const rUp = Math.max(0, row - 1);
      const rDn = Math.min(segs, row + 1);
      for (let col = nMinCol; col <= nMaxCol; col++) {
        const cLt = Math.max(0, col - 1);
        const cRt = Math.min(segs, col + 1);
        const hL = posAttr.getY(row * terrainCols + cLt);
        const hR = posAttr.getY(row * terrainCols + cRt);
        const hU = posAttr.getY(rUp * terrainCols + col);
        const hD = posAttr.getY(rDn * terrainCols + col);

        const nx = hL - hR;
        const ny = doubleStep;
        const nz = hU - hD;
        const invLen = 1 / Math.hypot(nx, ny, nz);
        normAttr.setXYZ(row * terrainCols + col, nx * invLen, ny * invLen, nz * invLen);
      }
    }

    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;

    // 3. Sync Pine Trees (shift ground height, vaporize in blast, regrow during healing)
    if (pinePositions.length > 0 && pineInstMeshes.length === 5) {
      let pineChanged = false;
      for (let i = 0; i < pinePositions.length; i++) {
        const p = pinePositions[i];
        const { dy, scorch } = getTerrainDeformAt(p.x, p.z, deformSample);
        const isAffected = dy !== 0 || scorch > 0;
        if (isAffected || pineDirty[i]) {
          pineDirty[i] = isAffected ? 1 : 0;
          const growth = isAffected ? Math.max(0.0, 1.0 - Math.min(1.0, scorch * 1.55)) : 1.0;
          const tc = treeColliders[p.colliderIdx];
          if (tc) tc.radius = tc.baseRadius * growth;

          deformDummy.position.set(p.x, p.y - 0.12 + dy, p.z);
          deformDummy.rotation.set(p.rx, p.rot, p.rz);
          const s = p.scale * growth;
          deformDummy.scale.set(s, s * (0.94 + p.tint * 0.18), s);
          deformDummy.updateMatrix();
          for (let m = 0; m < 5; m++) {
            pineInstMeshes[m].setMatrixAt(i, deformDummy.matrix);
          }
          pineChanged = true;
        }
      }
      if (pineChanged) {
        for (let m = 0; m < 5; m++) pineInstMeshes[m].instanceMatrix.needsUpdate = true;
      }
    }

    // 4. Sync Oak Trees
    if (oakPositions.length > 0 && oakInstMeshes.length === 4) {
      let oakChanged = false;
      for (let i = 0; i < oakPositions.length; i++) {
        const p = oakPositions[i];
        const { dy, scorch } = getTerrainDeformAt(p.x, p.z, deformSample);
        const isAffected = dy !== 0 || scorch > 0;
        if (isAffected || oakDirty[i]) {
          oakDirty[i] = isAffected ? 1 : 0;
          const growth = isAffected ? Math.max(0.0, 1.0 - Math.min(1.0, scorch * 1.55)) : 1.0;
          const tc = treeColliders[p.colliderIdx];
          if (tc) tc.radius = tc.baseRadius * growth;

          deformDummy.position.set(p.x, p.y - 0.1 + dy, p.z);
          deformDummy.rotation.set(0, p.rot, 0);
          deformDummy.scale.setScalar(p.scale * growth);
          deformDummy.updateMatrix();
          for (let m = 0; m < 4; m++) {
            oakInstMeshes[m].setMatrixAt(i, deformDummy.matrix);
          }
          oakChanged = true;
        }
      }
      if (oakChanged) {
        for (let m = 0; m < 4; m++) oakInstMeshes[m].instanceMatrix.needsUpdate = true;
      }
    }

    // 5. Sync Boulders on deformed terrain
    if (boulderInst && boulderPos.length > 0) {
      let bChanged = false;
      for (let i = 0; i < boulderPos.length; i++) {
        const b = boulderPos[i];
        const { dy } = getTerrainDeformAt(b.x, b.z, deformSample);
        const isAffected = dy !== 0;
        if (isAffected || boulderDirty[i]) {
          boulderDirty[i] = isAffected ? 1 : 0;
          deformDummy.position.set(b.x, b.y + dy, b.z);
          deformDummy.rotation.set(b.rx, b.ry, b.rz);
          deformDummy.scale.set(b.sx, b.sy, b.sz);
          deformDummy.updateMatrix();
          boulderInst.setMatrixAt(i, deformDummy.matrix);
          bChanged = true;
        }
      }
      if (bChanged) boulderInst.instanceMatrix.needsUpdate = true;
    }

    // 6. Sync Grass Blades (char & shrink on crater blast, regrow smoothly)
    if (grassMeta.length > 0) {
      let gChanged = false;
      for (let i = 0; i < grassMeta.length; i++) {
        const gm = grassMeta[i];
        const { dy, scorch } = getTerrainDeformAt(gm.x, gm.z, deformSample);
        const isAffected = dy !== 0 || scorch > 0;
        if (isAffected || grassDirty[i]) {
          grassDirty[i] = isAffected ? 1 : 0;
          const growth = isAffected ? Math.max(0.0, 1.0 - Math.min(1.0, scorch * 1.45)) : 1.0;
          deformDummy.position.set(gm.x, gm.y + dy, gm.z);
          deformDummy.rotation.set(gm.rx, gm.ry, gm.rz);
          deformDummy.scale.set(gm.sx * growth, gm.sy * growth, gm.sz * growth);
          deformDummy.updateMatrix();
          grassInst.setMatrixAt(i, deformDummy.matrix);

          const charFade = isAffected ? Math.min(1, scorch * 1.2) : 0;
          deformCol.setRGB(
            gm.r + (0.09 - gm.r) * charFade,
            gm.g + (0.08 - gm.g) * charFade,
            gm.b + (0.07 - gm.b) * charFade,
          );
          grassInst.setColorAt(i, deformCol);
          gChanged = true;
        }
      }
      if (gChanged) {
        grassInst.instanceMatrix.needsUpdate = true;
        if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
      }
    }
  };

  return {
    root,
    terrainMesh,
    waterMesh,
    grassMesh: grassInst,
    blastDoorGroup,
    blastDoorClosedX,
    blastDoorOpenX,
    doorCollider,
    staticColliders,
    treeColliders,
    consoleWorldPos,
    consoleMonitorMeshes,
    consoleKeyMeshes,
    consoleButtonMeshes,
    doorExteriorKeypadPos,
    doorKeypadMeshes,
    doorNoteMeshes,
    doorInteriorSwitchPos,
    uraniumGeneratorPos,
    uraniumGeneratorMeshes,
    fuelGeneratorPos,
    fuelGeneratorMeshes,
    missileTerminalPos,
    missileTerminalMeshes,
    padInspectPos,
    missileGroup,
    missileBasePos,
    setMissileVisualType,
    umbilicalArmUpper,
    umbilicalArmLower,
    exhaustGroup,
    exhaustLight,
    radarDish,
    consoleKeyBeaconMat,
    keypadLedMat,
    bunkerLights: [bunkerLight1, bunkerLight2],
    collidersCheckInsideBunker,
    updateDynamic: (
      elapsed,
      dt,
      doorProgress,
      doorOpen,
      retractProgress,
      keyTurnProgress,
      buttonPressProgress,
      keyInserted,
      warheadArmed,
      generatorRateScale,
      sirensActive,
      fuelFillRatio,
    ) => {
      if (hasPendingTerrainSync() || wasTerrainDeformed) {
        syncTerrainDeformation(dt);
      }

      // Slide hydraulic blast door smoothly
      const doorX = THREE.MathUtils.lerp(blastDoorClosedX, blastDoorOpenX, doorProgress);
      blastDoorGroup.position.x = doorX;
      doorCollider.minX = BUNKER_ORIGIN.x + doorX - 1.85;
      doorCollider.maxX = BUNKER_ORIGIN.x + doorX + 1.85;

      // Retract umbilical arms up & away
      const armRotZ = retractProgress * 1.15;
      umbilicalArmLower.rotation.z = armRotZ;
      umbilicalArmUpper.rotation.z = armRotZ;

      // 3D Key insertion drop + 90-degree turn animation
      physicalKeyGroup.position.y = THREE.MathUtils.lerp(1.34, 1.2, Math.min(1, keyTurnProgress * 2));
      physicalKeyGroup.rotation.y = keyTurnProgress * (Math.PI / 2);

      // 3D Red Launch Button depression + armed glow
      launchButtonDome.position.y = THREE.MathUtils.lerp(1.22, 1.175, buttonPressProgress);
      launchButtonMat.emissiveIntensity = keyInserted
        ? 1.6 + Math.sin(elapsed * 5.0) * 0.45
        : 0.35;

      // Spin Uranium Generator Centrifuge Core
      uraniumRotorGroup.rotation.y += dt * (2.2 + generatorRateScale * 1.4);
      genGlowLight.intensity = 3.8 + Math.sin(elapsed * 4.5) * 0.9;

      // Animate RP-1 Fuel Generator Piston & Sight-Glass Level
      fuelPistonRod.position.y = 1.12 + Math.sin(elapsed * 5.2) * 0.14;
      const clampedFuel = Math.max(0.06, Math.min(1, fuelFillRatio));
      fuelGaugeFill.scale.y = clampedFuel;
      fuelGaugeMat.color.setHex(clampedFuel < 0.25 ? 0xef4444 : 0xf59e0b);
      fuelGaugeMat.emissive.setHex(clampedFuel < 0.25 ? 0xdc2626 : 0xd97706);

      // Rotating & Flashing Warning Sirens when Launch Active
      if (sirensActive) {
        bunkerSirenHead.rotation.y += dt * 11.0;
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 12.0);
        sirenDomeMat.emissiveIntensity = 1.4 + pulse * 3.4;
        bunkerSirenLight.intensity = 4.0 + pulse * 14.0;
        padSirenLight.intensity = 6.0 + pulse * 22.0;
      } else {
        sirenDomeMat.emissiveIntensity = 0.22;
        bunkerSirenLight.intensity = 0;
        padSirenLight.intensity = 0;
      }

      // Exterior Keypad LED indicator
      if (doorOpen) {
        keypadLedMat.color.setHex(0x10b981);
        keypadLedMat.emissive.setHex(0x10b981);
        keypadLedMat.emissiveIntensity = 1.6;
      } else {
        const kpBlink = Math.sin(elapsed * 4.5) > 0 ? 2.1 : 0.4;
        keypadLedMat.color.setHex(0xf59e0b);
        keypadLedMat.emissive.setHex(0xf59e0b);
        keypadLedMat.emissiveIntensity = kpBlink;
      }

      // Rotate rooftop radar dish and bunker entrance mark beacon
      radarDish.rotation.y = elapsed * 0.55;
      bunkerBeacon.rotation.y = elapsed * 1.4;
      bunkerBeacon.position.y = 5.65 + Math.sin(elapsed * 2.4) * 0.14;
      beaconMat.emissiveIntensity = sirensActive
        ? 1.8 + Math.sin(elapsed * 10.0) * 0.9
        : 1.25 + Math.sin(elapsed * 3.0) * 0.3;

      // Blinking red key beacon on physical 3D bunker desk
      if (!keyInserted) {
        const blink = Math.sin(elapsed * 6.0) > 0 ? 2.6 : 0.2;
        consoleKeyBeaconMat.color.setHex(0xef4444);
        consoleKeyBeaconMat.emissive.setHex(0xef4444);
        consoleKeyBeaconMat.emissiveIntensity = blink;
      } else if (warheadArmed) {
        consoleKeyBeaconMat.color.setHex(0x10b981);
        consoleKeyBeaconMat.emissive.setHex(0x10b981);
        consoleKeyBeaconMat.emissiveIntensity = 1.6;
      } else {
        consoleKeyBeaconMat.color.setHex(0xf59e0b);
        consoleKeyBeaconMat.emissive.setHex(0xf59e0b);
        consoleKeyBeaconMat.emissiveIntensity = 1.4;
      }
    },
    dispose: () => {
      geometriesToDispose.forEach((g) => g.dispose());
      extraMaterialsToDispose.forEach((m) => m.dispose());
    },
  };
}
