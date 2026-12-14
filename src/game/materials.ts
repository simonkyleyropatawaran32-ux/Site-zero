import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';
import { WATER_LEVEL } from './noise';

export interface WorldMaterials {
  terrain: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  bunkerDarkConcrete: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  trussSteel: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  grate: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  foliagePine: THREE.MeshStandardMaterial;
  foliageOak: THREE.MeshStandardMaterial;
  missileBody: THREE.MeshStandardMaterial;
  missileAccent: THREE.MeshStandardMaterial;
  missileWarhead: THREE.MeshStandardMaterial;
  titaniumBody: THREE.MeshStandardMaterial;
  cobaltRed: THREE.MeshStandardMaterial;
  stealthBody: THREE.MeshStandardMaterial;
  goldTrim: THREE.MeshStandardMaterial;
  uraniumGlow: THREE.MeshStandardMaterial;
  blastGlass: THREE.MeshPhysicalMaterial;
  update: (elapsed: number, blastFlashIntensity: number, blastOrigin: THREE.Vector3) => void;
  dispose: () => void;
}

export function createWorldMaterials(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): WorldMaterials {
  // Shared dynamic uniforms for custom shaders
  const sharedUniforms = {
    uTime: { value: 0 },
    uBlastFlash: { value: 0 },
    uBlastOrigin: { value: new THREE.Vector3(18, 10, -182) },
  };

  // 1. Hyper-realistic Terrain Material with height/slope/road/moisture shader blending
  const terrain = new THREE.MeshStandardMaterial({
    map: textures.terrainDetail,
    roughness: 0.9,
    metalness: 0.02,
    vertexColors: true,
  });

  terrain.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterLevel = { value: WATER_LEVEL };
    shader.vertexShader =
      `varying vec3 vWorldPos;\nvarying vec3 vWorldNormal;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader =
      `varying vec3 vWorldPos;\nvarying vec3 vWorldNormal;\nuniform float uWaterLevel;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float slope = 1.0 - clamp(vWorldNormal.y, 0.0, 1.0);
         float hAboveWater = vWorldPos.y - uWaterLevel;
         // Wet shoreline sand/pebbles near water
         float shoreMask = 1.0 - smoothstep(-0.2, 1.45, hAboveWater);
         vec3 wetSand = vec3(0.24, 0.21, 0.17);
         // Steep rocky granite cliffs
         float rockMask = smoothstep(0.18, 0.42, slope) + smoothstep(14.0, 28.0, vWorldPos.y) * 0.65;
         rockMask = clamp(rockMask, 0.0, 1.0);
         vec3 cliffRock = vec3(0.28, 0.29, 0.30);
         diffuseColor.rgb = mix(diffuseColor.rgb, wetSand, shoreMask * 0.82);
         diffuseColor.rgb = mix(diffuseColor.rgb, cliffRock, rockMask * 0.85);
        `,
      );
  };

  // 2. Realistic Animated Water Material (single-pass PBR + normal map scrolling + wave displacement)
  const water = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x164154),
    roughness: 0.1,
    metalness: 0.25,
    normalMap: textures.waterNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    transparent: true,
    opacity: 0.88,
    envMapIntensity: 1.5,
  });

  water.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.vertexShader =
      `uniform float uTime;\nvarying vec3 vWaterWorld;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wp = modelMatrix * vec4(transformed, 1.0);
         float w1 = sin(wp.x * 0.28 + uTime * 1.4) * cos(wp.z * 0.24 + uTime * 1.1) * 0.08;
         float w2 = sin(wp.x * 0.75 - uTime * 1.9 + wp.z * 0.6) * 0.035;
         transformed.y += w1 + w2;
         vWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader =
      `uniform float uTime;\nvarying vec3 vWaterWorld;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float ripple = sin(vWaterWorld.x * 1.1 + uTime * 1.7) * cos(vWaterWorld.z * 1.0 - uTime * 1.3);
         diffuseColor.rgb += vec3(0.02, 0.05, 0.07) * ripple;`,
      );
  };

  // 3. Wind-Swaying Grass Material (PBR + vertex wind + blast shockwave bend!)
  const grass = new THREE.MeshStandardMaterial({
    map: textures.grassBlade,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  grass.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uBlastFlash = sharedUniforms.uBlastFlash;
    shader.uniforms.uBlastOrigin = sharedUniforms.uBlastOrigin;

    shader.vertexShader =
      `uniform float uTime;
       uniform float uBlastFlash;
       uniform vec3 uBlastOrigin;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 instWorld = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           instWorld = instanceMatrix * instWorld;
         #endif
         float tipWeight = clamp(uv.y, 0.0, 1.0);
         float wind = sin(instWorld.x * 0.35 + uTime * 2.1) * cos(instWorld.z * 0.32 + uTime * 1.6) * 0.16;
         float gust = sin(instWorld.x * 0.08 + uTime * 0.9) * 0.09;
         transformed.x += (wind + gust) * tipWeight * tipWeight;
         transformed.z += (wind * 0.6) * tipWeight * tipWeight;
         if (uBlastFlash > 0.01) {
           vec2 away = normalize(instWorld.xz - uBlastOrigin.xz + vec2(0.001));
           transformed.x += away.x * uBlastFlash * 0.45 * tipWeight;
           transformed.z += away.y * uBlastFlash * 0.45 * tipWeight;
         }`,
      );
  };

  // 4. Concrete & Metal Materials
  const concrete = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.88,
    metalness: 0.05,
  });

  const bunkerDarkConcrete = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.8, 0.8),
    color: new THREE.Color(0x52575b),
    roughness: 0.92,
    metalness: 0.08,
  });

  const steel = new THREE.MeshStandardMaterial({
    map: textures.steelAlbedo,
    roughness: 0.36,
    metalness: 0.82,
    envMapIntensity: 1.1,
  });

  const trussSteel = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x636c75),
    roughness: 0.44,
    metalness: 0.78,
  });

  const hazard = new THREE.MeshStandardMaterial({
    map: textures.hazardAlbedo,
    roughness: 0.62,
    metalness: 0.18,
  });

  const grate = new THREE.MeshStandardMaterial({
    map: textures.grateAlbedo,
    roughness: 0.48,
    metalness: 0.76,
  });

  const bark = new THREE.MeshStandardMaterial({
    map: textures.barkAlbedo,
    normalMap: textures.barkNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.92,
    metalness: 0.02,
  });

  const foliagePine = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x284724),
    roughness: 0.86,
    metalness: 0.0,
  });

  const foliageOak = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x3b5e2a),
    roughness: 0.84,
    metalness: 0.0,
  });

  const missileBody = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd5dce2),
    roughness: 0.24,
    metalness: 0.65,
    envMapIntensity: 1.2,
  });

  const missileAccent = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc2410c),
    roughness: 0.42,
    metalness: 0.35,
  });

  const missileWarhead = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x23272e),
    roughness: 0.3,
    metalness: 0.85,
  });

  const titaniumBody = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x475569),
    roughness: 0.26,
    metalness: 0.82,
    envMapIntensity: 1.25,
  });

  const cobaltRed = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x991b1b),
    roughness: 0.35,
    metalness: 0.48,
  });

  const stealthBody = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x111827),
    roughness: 0.42,
    metalness: 0.58,
    envMapIntensity: 1.1,
  });

  const goldTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd97706),
    roughness: 0.22,
    metalness: 0.88,
    envMapIntensity: 1.3,
  });

  const uraniumGlow = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x10b981),
    emissive: new THREE.Color(0x059669),
    emissiveIntensity: 1.8,
    roughness: 0.2,
    metalness: 0.15,
  });

  // Single-pass clearcoat glass (avoids double-scene transmission render pass bottleneck)
  const blastGlass = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x88b4c9),
    roughness: 0.08,
    metalness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.7,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });

  return {
    terrain,
    water,
    grass,
    concrete,
    bunkerDarkConcrete,
    steel,
    trussSteel,
    hazard,
    grate,
    bark,
    foliagePine,
    foliageOak,
    missileBody,
    missileAccent,
    missileWarhead,
    titaniumBody,
    cobaltRed,
    stealthBody,
    goldTrim,
    uraniumGlow,
    blastGlass,
    update: (elapsed, blastFlashIntensity, blastOrigin) => {
      sharedUniforms.uTime.value = elapsed;
      sharedUniforms.uBlastFlash.value = blastFlashIntensity;
      sharedUniforms.uBlastOrigin.value.copy(blastOrigin);
      textures.waterNormal.offset.set(elapsed * 0.018, elapsed * 0.012);
    },
    dispose: () => {
      terrain.dispose();
      water.dispose();
      grass.dispose();
      concrete.dispose();
      bunkerDarkConcrete.dispose();
      steel.dispose();
      trussSteel.dispose();
      hazard.dispose();
      grate.dispose();
      bark.dispose();
      foliagePine.dispose();
      foliageOak.dispose();
      missileBody.dispose();
      missileAccent.dispose();
      missileWarhead.dispose();
      titaniumBody.dispose();
      cobaltRed.dispose();
      stealthBody.dispose();
      goldTrim.dispose();
      uraniumGlow.dispose();
      blastGlass.dispose();
    },
  };
}
