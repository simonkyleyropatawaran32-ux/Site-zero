import * as THREE from 'three';
import { MISSILE_SPECS, MissilePhase, MissileSpec, TargetCoords } from './types';
import { WorldHandles } from './worldBuilder';
import { ProceduralTextureSet } from './textures';
import { PlayerController } from './playerController';
import { soundEngine } from './audio';
import { deformedGroundHeightAt, spawnTerrainCrater } from './terrainDeform';
import { WATER_LEVEL } from './noise';

interface SmokeParticle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  maxOpacity: number;
}

const _tmpVec = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

const GLSL_NOISE_LIB = `
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }
  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.04 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }
`;

function createVolumetricCloudMaterial(
  flowSpeed: number,
  dispAmp: number,
  noiseScale: number,
  isCapRoll = false,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAge: { value: 0 },
      uOpacity: { value: 0 },
      uHeat: { value: 1.0 },
      uFlowSpeed: { value: flowSpeed },
      uDispAmp: { value: dispAmp },
      uNoiseScale: { value: noiseScale },
      uIsCapRoll: { value: isCapRoll ? 1.0 : 0.0 },
      uGlowColor: { value: new THREE.Color(0xff7b1c) },
      uFogColor: { value: new THREE.Color(0x9fb4c4) },
      uFogDensity: { value: 0.0046 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uFlowSpeed;
      uniform float uDispAmp;
      uniform float uNoiseScale;
      uniform float uIsCapRoll;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      varying float vDisp;

      ${GLSL_NOISE_LIB}

      void main() {
        vec3 flowPos = position * uNoiseScale;
        if (uIsCapRoll > 0.5) {
          // Convective toroidal roll: upward inside, outward on crown
          float radial = length(position.xz);
          flowPos.y -= uTime * uFlowSpeed * 0.75;
          flowPos.xz += normalize(position.xz + vec2(0.0001)) * (-uTime * uFlowSpeed * 0.35 * step(0.85, radial));
        } else {
          flowPos.y -= uTime * uFlowSpeed;
        }

        float nBase = fbm3(flowPos);
        // Billowing cauliflower lobe shaping (sharp crevices, puffy tops)
        float lobe = pow(clamp(nBase * 1.15, 0.0, 1.0), 0.75);
        vec3 displaced = position + normal * ((lobe - 0.35) * uDispAmp);

        // Estimate perturbed normal via tiny offsets
        float eps = 0.08;
        float nx = fbm3(flowPos + vec3(eps, 0.0, 0.0));
        float ny = fbm3(flowPos + vec3(0.0, eps, 0.0));
        float nz = fbm3(flowPos + vec3(0.0, 0.0, eps));
        vec3 grad = vec3(nx - nBase, ny - nBase, nz - nBase) / eps;
        vec3 perturbedN = normalize(normal - grad * (uDispAmp * 0.55));

        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize((modelMatrix * vec4(perturbedN, 0.0)).xyz);
        vLocalPos = position;
        vDisp = lobe;

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uAge;
      uniform float uOpacity;
      uniform float uHeat;
      uniform float uFlowSpeed;
      uniform float uNoiseScale;
      uniform vec3 uGlowColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      varying float vDisp;

      ${GLSL_NOISE_LIB}

      void main() {
        if (uOpacity <= 0.005) discard;

        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 sunDir = normalize(vec3(0.55, 0.78, 0.42));

        // High-frequency detail turbulence inside fragment
        vec3 samplePt = vLocalPos * (uNoiseScale * 2.6) - vec3(0.0, uTime * uFlowSpeed * 1.2, 0.0);
        float detail = fbm3(samplePt);

        // Self-shadowing ambient occlusion in crevices + sunlit upper folds
        float sunWrap = clamp(dot(N, sunDir) * 0.55 + 0.45, 0.0, 1.0);
        float lobeAO = smoothstep(0.15, 0.85, vDisp * 0.7 + detail * 0.45);

        // Realistic soot/ash smoke albedo palette
        vec3 smokeShadow = vec3(0.14, 0.12, 0.11);
        vec3 smokeMid = vec3(0.42, 0.37, 0.34);
        vec3 smokeSun = vec3(0.84, 0.78, 0.72);

        vec3 smokeCol = mix(smokeShadow, smokeMid, lobeAO);
        smokeCol = mix(smokeCol, smokeSun, sunWrap * lobeAO * 0.85);

        // Internal nuclear blackbody glow shining through deep crevices
        float creviceMask = 1.0 - smoothstep(0.22, 0.66, vDisp * 0.65 + detail * 0.35);
        float coreTemp = uHeat * (0.35 + 0.65 * creviceMask);
        vec3 whiteHot = vec3(1.0, 0.96, 0.84);
        vec3 ember = mix(uGlowColor * 1.35, whiteHot, clamp((coreTemp - 0.55) * 1.8, 0.0, 1.0));
        vec3 finalCol = smokeCol + ember * (coreTemp * 2.1);

        // Rim scattering (warm backlit sun halo around edges)
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.2);
        finalCol += vec3(0.95, 0.78, 0.62) * fresnel * 0.22 * sunWrap;

        // Soft volumetric silhouette feathering
        float edgeAlpha = smoothstep(0.02, 0.38, abs(dot(N, V)));
        float alpha = uOpacity * mix(0.68, 1.0, edgeAlpha);

        // Apply scene exponential squared fog
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        finalCol = mix(finalCol, uFogColor, clamp(fogFactor * 0.85, 0.0, 1.0));

        gl_FragColor = vec4(finalCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
  });
}

function createFireballShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uHeat: { value: 1.0 },
      uFireColor: { value: new THREE.Color(0xff7b1c) },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      ${GLSL_NOISE_LIB}

      void main() {
        float n = fbm3(position * 2.2 - vec3(0.0, uTime * 2.4, 0.0));
        vec3 pos = position + normal * ((n - 0.4) * 0.22);
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
        vLocalPos = pos;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uHeat;
      uniform vec3 uFireColor;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      ${GLSL_NOISE_LIB}

      void main() {
        if (uOpacity <= 0.005) discard;
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float n = fbm3(vLocalPos * 3.4 - vec3(0.0, uTime * 3.2, 0.0));
        float centerFactor = clamp(abs(dot(N, V)), 0.0, 1.0);

        vec3 hotWhite = vec3(1.0, 0.98, 0.9);
        vec3 midFire = uFireColor * 1.45;
        vec3 darkCrust = vec3(0.28, 0.07, 0.02);

        float temp = clamp(n * 0.8 + centerFactor * 0.45 + uHeat * 0.65 - 0.35, 0.0, 1.0);
        vec3 col = mix(darkCrust, midFire, smoothstep(0.08, 0.55, temp));
        col = mix(col, hotWhite, smoothstep(0.52, 0.92, temp));

        float alpha = uOpacity * smoothstep(0.0, 0.35, centerFactor);
        gl_FragColor = vec4(col * (1.2 + uHeat * 1.4), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

function createWilsonRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
        vLocalPos = position;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      ${GLSL_NOISE_LIB}

      void main() {
        if (uOpacity <= 0.005) discard;
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float n = fbm3(vLocalPos * 3.5 + vec3(uTime * 0.4));
        float soft = pow(clamp(abs(dot(N, V)), 0.0, 1.0), 1.4);
        float alpha = uOpacity * soft * smoothstep(0.22, 0.72, n);
        gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

export class MissileSequenceController {
  public phase: MissilePhase = 'idle';
  public countdownSeconds = 10;
  public flightProgress = 0;
  public blastFlashIntensity = 0;
  public blastOrigin = new THREE.Vector3(18, 10, -182);
  public radiationLevel = 0.12;
  public shockwaveIncoming = false;
  public blastCount = 0;
  public lastBlastDistance: number | null = null;

  private activeSpec: MissileSpec = MISSILE_SPECS[0];
  private flightElapsed = 0;
  private flightDuration = 11.5;
  private detonationElapsed = 0;
  private lastCountdownBeep = 11;
  private shockwaveHitPlayer = false;

  private startPos = new THREE.Vector3();
  private ctrlPos = new THREE.Vector3();
  private endPos = new THREE.Vector3();

  private fxGroup = new THREE.Group();
  private fireballMesh: THREE.Mesh;
  private fireballMat: THREE.ShaderMaterial;

  private stemMesh: THREE.Mesh;
  private stemMat: THREE.ShaderMaterial;

  private capMesh: THREE.Mesh;
  private capCrownMesh: THREE.Mesh;
  private capMat: THREE.ShaderMaterial;

  private baseSurgeMesh: THREE.Mesh;
  private baseSurgeMat: THREE.ShaderMaterial;

  private wilsonRingMesh: THREE.Mesh;
  private wilsonMat: THREE.ShaderMaterial;

  private shockwaveRing: THREE.Mesh;
  private shockwaveMat: THREE.MeshBasicMaterial;
  private blastLight: THREE.PointLight;
  private targetBeaconGroup: THREE.Group;
  private targetRingMat: THREE.MeshBasicMaterial;

  private geometriesToDispose: THREE.BufferGeometry[] = [];
  private materialsToDispose: THREE.Material[] = [];

  private smokePool: SmokeParticle[] = [];
  private emberPool: SmokeParticle[] = [];
  private smokeEmitAccum = 0;
  private cloudEmitAccum = 0;

  constructor(
    scene: THREE.Scene,
    textures: ProceduralTextureSet,
  ) {
    scene.add(this.fxGroup);

    // 1. Target reticle marker in the 3D world
    this.targetBeaconGroup = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(4.5, 6.2, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.targetRingMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const tRing = new THREE.Mesh(ringGeo, this.targetRingMat);
    tRing.position.y = 0.25;
    this.targetBeaconGroup.add(tRing);

    const beamGeo = new THREE.CylinderGeometry(0.35, 0.35, 28, 8);
    beamGeo.translate(0, 14, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.targetBeaconGroup.add(new THREE.Mesh(beamGeo, beamMat));
    this.geometriesToDispose.push(ringGeo, beamGeo);
    this.materialsToDispose.push(this.targetRingMat, beamMat);
    scene.add(this.targetBeaconGroup);

    // 2. Hyper-Realistic Volumetric-Look Nuclear Cloud Assembly
    // 2A. Boiling Fireball Plasma Core
    const fireballGeo = new THREE.SphereGeometry(1, 32, 24);
    this.fireballMat = createFireballShaderMaterial();
    this.fireballMesh = new THREE.Mesh(fireballGeo, this.fireballMat);
    this.fireballMesh.visible = false;
    this.fireballMesh.renderOrder = 4;
    this.fxGroup.add(this.fireballMesh);

    // 2B. Flared Convective Stem Column (Lathe profile for authentic pinched waist & flared skirt)
    const stemPoints: THREE.Vector2[] = [];
    const stemSteps = 22;
    for (let i = 0; i <= stemSteps; i++) {
      const t = i / stemSteps;
      // Wide suction skirt at ground (t=0), pinched neck around t=0.45, widening into cap collar (t=1)
      const r =
        0.52 +
        Math.pow(1 - t, 2.4) * 0.85 +
        Math.pow(t, 2.2) * 0.62 -
        Math.sin(t * Math.PI) * 0.18;
      stemPoints.push(new THREE.Vector2(r * 5.2, t));
    }
    const stemGeo = new THREE.LatheGeometry(stemPoints, 34);
    this.stemMat = createVolumetricCloudMaterial(0.85, 1.35, 0.24, false);
    this.stemMesh = new THREE.Mesh(stemGeo, this.stemMat);
    this.stemMesh.visible = false;
    this.stemMesh.renderOrder = 2;
    this.fxGroup.add(this.stemMesh);

    // 2C. Billowing Toroidal Mushroom Cap + Upper Cauliflower Crown Dome
    const capGeo = new THREE.TorusGeometry(1.0, 0.58, 28, 46);
    capGeo.rotateX(Math.PI / 2);
    const capCrownGeo = new THREE.SphereGeometry(1.0, 30, 22);
    this.capMat = createVolumetricCloudMaterial(0.55, 0.34, 1.55, true);
    this.capMesh = new THREE.Mesh(capGeo, this.capMat);
    this.capMesh.visible = false;
    this.capMesh.renderOrder = 3;
    this.fxGroup.add(this.capMesh);

    this.capCrownMesh = new THREE.Mesh(capCrownGeo, this.capMat);
    this.capCrownMesh.visible = false;
    this.capCrownMesh.renderOrder = 3;
    this.fxGroup.add(this.capCrownMesh);

    // 2D. Ground-Hugging Base Surge Dust Torus
    const baseSurgeGeo = new THREE.TorusGeometry(1.0, 0.32, 18, 40);
    baseSurgeGeo.rotateX(Math.PI / 2);
    this.baseSurgeMat = createVolumetricCloudMaterial(0.65, 0.28, 1.85, true);
    this.baseSurgeMesh = new THREE.Mesh(baseSurgeGeo, this.baseSurgeMat);
    this.baseSurgeMesh.visible = false;
    this.baseSurgeMesh.renderOrder = 2;
    this.fxGroup.add(this.baseSurgeMesh);

    // 2E. Atmospheric Wilson Condensation Cloud Ring
    const wilsonGeo = new THREE.TorusGeometry(1.0, 0.14, 16, 48);
    wilsonGeo.rotateX(Math.PI / 2);
    this.wilsonMat = createWilsonRingMaterial();
    this.wilsonRingMesh = new THREE.Mesh(wilsonGeo, this.wilsonMat);
    this.wilsonRingMesh.visible = false;
    this.wilsonRingMesh.renderOrder = 5;
    this.fxGroup.add(this.wilsonRingMesh);

    // 3. Ground Shockwave Ring
    this.shockwaveMat = new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const swGeo = new THREE.RingGeometry(0.86, 1.0, 48);
    swGeo.rotateX(-Math.PI / 2);
    this.shockwaveRing = new THREE.Mesh(swGeo, this.shockwaveMat);
    this.shockwaveRing.visible = false;
    this.fxGroup.add(this.shockwaveRing);

    // 4. Dynamic Thermal Flash PointLight
    this.blastLight = new THREE.PointLight(0xffdfb0, 0, 460, 1.05);
    this.fxGroup.add(this.blastLight);

    this.geometriesToDispose.push(
      fireballGeo,
      stemGeo,
      capGeo,
      capCrownGeo,
      baseSurgeGeo,
      wilsonGeo,
      swGeo,
    );
    this.materialsToDispose.push(
      this.fireballMat,
      this.stemMat,
      this.capMat,
      this.baseSurgeMat,
      this.wilsonMat,
      this.shockwaveMat,
    );

    // 5. High-Density Reusable Volumetric Smoke Puff Pool (84 sprites)
    for (let i = 0; i < 84; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures.smokePuff,
        color: 0xd6d3d1,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      this.materialsToDispose.push(mat);
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 6;
      this.fxGroup.add(sprite);
      this.smokePool.push({
        sprite,
        vel: new THREE.Vector3(),
        age: 99,
        maxAge: 1,
        startScale: 2,
        endScale: 10,
        maxOpacity: 0.65,
      });
    }

    // 6. Incandescent Rising Ember & Plasma Spark Pool (32 additive sprites)
    for (let i = 0; i < 32; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures.smokePuff,
        color: 0xffa94d,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.materialsToDispose.push(mat);
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 7;
      this.fxGroup.add(sprite);
      this.emberPool.push({
        sprite,
        vel: new THREE.Vector3(),
        age: 99,
        maxAge: 1,
        startScale: 1.5,
        endScale: 0.4,
        maxOpacity: 0.9,
      });
    }
  }

  public setTargetBeacon(target: TargetCoords): void {
    this.targetBeaconGroup.position.set(target.x, target.y, target.z);
  }

  public initiateLaunch(world: WorldHandles, target: TargetCoords, spec: MissileSpec): void {
    if (this.phase !== 'idle') return;
    this.activeSpec = spec;
    this.flightDuration = spec.flightDuration;
    this.phase = 'countdown';
    this.countdownSeconds = 10.0;
    this.lastCountdownBeep = 11;
    this.flightProgress = 0;
    this.flightElapsed = 0;
    this.detonationElapsed = 0;
    this.cloudEmitAccum = 0;
    this.shockwaveHitPlayer = false;

    this.startPos.copy(world.missileBasePos);
    const groundY = Math.max(WATER_LEVEL, deformedGroundHeightAt(target.x, target.z));
    this.endPos.set(target.x, groundY, target.z);
    const midX = (this.startPos.x + this.endPos.x) * 0.5;
    const midZ = (this.startPos.z + this.endPos.z) * 0.5;
    this.ctrlPos.set(midX, 145, midZ);
    this.blastOrigin.copy(this.endPos);
    soundEngine.startLaunchSiren();
  }

  public resetPad(world: WorldHandles): void {
    soundEngine.stopLaunchSiren();
    this.phase = 'idle';
    this.countdownSeconds = 10.0;
    this.flightProgress = 0;
    this.blastFlashIntensity = 0;
    this.shockwaveIncoming = false;
    this.radiationLevel = Math.max(0.12, this.radiationLevel * 0.5);

    world.missileGroup.visible = true;
    world.missileGroup.position.copy(world.missileBasePos);
    world.missileGroup.quaternion.identity();
    world.exhaustGroup.visible = false;
    world.exhaustLight.intensity = 0;

    this.fireballMesh.visible = false;
    this.stemMesh.visible = false;
    this.capMesh.visible = false;
    this.capCrownMesh.visible = false;
    this.baseSurgeMesh.visible = false;
    this.wilsonRingMesh.visible = false;
    this.shockwaveRing.visible = false;
    this.blastLight.intensity = 0;
  }

  private emitSmoke(
    pos: THREE.Vector3,
    vx: number,
    vy: number,
    vz: number,
    startScale: number,
    endScale: number,
    maxAge: number,
    colorHex: number,
    maxOpacity = 0.68,
  ): void {
    for (let i = 0; i < this.smokePool.length; i++) {
      const p = this.smokePool[i];
      if (!p.sprite.visible) {
        p.sprite.visible = true;
        p.sprite.position.copy(pos);
        p.sprite.scale.setScalar(startScale);
        p.sprite.material.color.setHex(colorHex);
        p.sprite.material.opacity = maxOpacity;
        p.vel.set(vx, vy, vz);
        p.age = 0;
        p.maxAge = maxAge;
        p.startScale = startScale;
        p.endScale = endScale;
        p.maxOpacity = maxOpacity;
        return;
      }
    }
  }

  private emitEmber(
    pos: THREE.Vector3,
    vx: number,
    vy: number,
    vz: number,
    startScale: number,
    maxAge: number,
    colorHex: number,
  ): void {
    for (let i = 0; i < this.emberPool.length; i++) {
      const p = this.emberPool[i];
      if (!p.sprite.visible) {
        p.sprite.visible = true;
        p.sprite.position.copy(pos);
        p.sprite.scale.setScalar(startScale);
        p.sprite.material.color.setHex(colorHex);
        p.sprite.material.opacity = 0.92;
        p.vel.set(vx, vy, vz);
        p.age = 0;
        p.maxAge = maxAge;
        p.startScale = startScale;
        p.endScale = startScale * 0.25;
        p.maxOpacity = 0.92;
        return;
      }
    }
  }

  private evalQuadraticBezier(t: number, out: THREE.Vector3): THREE.Vector3 {
    const it = 1 - t;
    out.set(
      it * it * this.startPos.x + 2 * it * t * this.ctrlPos.x + t * t * this.endPos.x,
      it * it * this.startPos.y + 2 * it * t * this.ctrlPos.y + t * t * this.endPos.y,
      it * it * this.startPos.z + 2 * it * t * this.ctrlPos.z + t * t * this.endPos.z,
    );
    return out;
  }

  public update(
    dt: number,
    elapsed: number,
    world: WorldHandles,
    player: PlayerController,
    bunkerDoorOpen: boolean,
    onDamagePlayer: (amount: number) => void,
    onDetonate?: (spec: MissileSpec) => void,
  ): void {
    // Animate target beacon
    this.targetRingMat.opacity = 0.45 + Math.sin(elapsed * 3.5) * 0.2;

    // Update smoke & ember particle pools
    for (let i = 0; i < this.smokePool.length; i++) {
      const p = this.smokePool[i];
      if (!p.sprite.visible) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.sprite.visible = false;
        continue;
      }
      const k = p.age / p.maxAge;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(0.985);
      p.sprite.scale.setScalar(THREE.MathUtils.lerp(p.startScale, p.endScale, k));
      const fadeIn = Math.min(1, k * 4.5);
      p.sprite.material.opacity = fadeIn * (1 - k) * p.maxOpacity;
    }

    for (let i = 0; i < this.emberPool.length; i++) {
      const p = this.emberPool[i];
      if (!p.sprite.visible) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.sprite.visible = false;
        continue;
      }
      const k = p.age / p.maxAge;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.vel.y -= 3.2 * dt;
      p.sprite.scale.setScalar(THREE.MathUtils.lerp(p.startScale, p.endScale, k));
      p.sprite.material.opacity = (1 - k) * p.maxOpacity;
    }

    // Countdown Phase
    if (this.phase === 'countdown') {
      this.countdownSeconds = Math.max(0, this.countdownSeconds - dt);
      const secCeil = Math.ceil(this.countdownSeconds);
      if (secCeil < this.lastCountdownBeep && secCeil > 0) {
        this.lastCountdownBeep = secCeil;
        soundEngine.playKlaxon();
      }
      // Cryogenic vapor venting near pad
      this.smokeEmitAccum += dt;
      if (this.smokeEmitAccum > 0.14) {
        this.smokeEmitAccum = 0;
        _tmpVec.set(
          world.missileBasePos.x + (Math.random() - 0.5) * 2.5,
          world.missileBasePos.y + 4.5,
          world.missileBasePos.z + (Math.random() - 0.5) * 2.5,
        );
        this.emitSmoke(
          _tmpVec,
          (Math.random() - 0.5) * 2.2,
          1.5 + Math.random() * 1.4,
          (Math.random() - 0.5) * 2.2,
          1.5,
          5.5,
          2.4,
          0xe2e8f0,
          0.55,
        );
      }

      if (this.countdownSeconds <= 0) {
        this.phase = 'launching';
        this.flightElapsed = 0;
        world.exhaustGroup.visible = true;
        soundEngine.playRocketIgnition();
      }
      return;
    }

    // Launching -> Ballistic Flight
    if (this.phase === 'launching' || this.phase === 'flight') {
      this.flightElapsed += dt;

      if (this.phase === 'launching') {
        const climbT = Math.min(1, this.flightElapsed / 2.6);
        const climbHeight = climbT * climbT * 24;
        world.missileGroup.position.set(
          this.startPos.x,
          this.startPos.y + climbHeight,
          this.startPos.z,
        );
        world.exhaustLight.intensity = 38 + Math.sin(elapsed * 45) * 10;
        world.exhaustGroup.scale.set(
          1 + Math.sin(elapsed * 32) * 0.12,
          1 + Math.cos(elapsed * 28) * 0.18,
          1 + Math.sin(elapsed * 32) * 0.12,
        );

        const distToPad = player.position.distanceTo(world.missileBasePos);
        player.addCameraShake(Math.max(0.08, (1 - distToPad / 90) * 0.6));

        this.smokeEmitAccum += dt;
        if (this.smokeEmitAccum > 0.06) {
          this.smokeEmitAccum = 0;
          _tmpVec.set(
            this.startPos.x + (Math.random() - 0.5) * 4,
            this.startPos.y + 0.8,
            this.startPos.z + (Math.random() - 0.5) * 4,
          );
          this.emitSmoke(
            _tmpVec,
            (Math.random() - 0.5) * 9.5,
            1.5 + Math.random() * 5.8,
            (Math.random() - 0.5) * 9.5,
            3.8,
            16,
            4.2,
            0xd4d4d8,
          );
        }

        if (this.flightElapsed >= 2.6) {
          this.phase = 'flight';
          this.flightElapsed = 0;
          this.startPos.y += 24;
          soundEngine.stopLaunchSiren();
        }
        return;
      }

      // Ballistic Arc Flight
      this.flightProgress = Math.min(1, this.flightElapsed / this.flightDuration);
      const easeT = this.flightProgress;
      this.evalQuadraticBezier(easeT, world.missileGroup.position);

      const nextT = Math.min(1, easeT + 0.015);
      this.evalQuadraticBezier(nextT, _tmpVec);
      _tmpVec.sub(world.missileGroup.position).normalize();
      if (_tmpVec.lengthSq() > 0.0001) {
        world.missileGroup.quaternion.setFromUnitVectors(_up, _tmpVec);
      }

      world.exhaustLight.intensity = 28 + Math.sin(elapsed * 40) * 8;
      this.smokeEmitAccum += dt;
      if (this.smokeEmitAccum > 0.09) {
        this.smokeEmitAccum = 0;
        this.emitSmoke(
          world.missileGroup.position,
          (Math.random() - 0.5) * 2.5,
          1.5 + Math.random() * 1.6,
          (Math.random() - 0.5) * 2.5,
          2.0,
          9.5,
          3.2,
          0xe5e7eb,
        );
      }

      if (this.flightProgress >= 1) {
        // IMPACT, CRATER DEFORMATION & HYPER-REALISTIC NUCLEAR DETONATION!
        soundEngine.stopLaunchSiren();
        this.phase = 'detonating';
        this.detonationElapsed = 0;
        this.cloudEmitAccum = 0;
        this.blastCount += 1;
        world.missileGroup.visible = false;
        world.exhaustGroup.visible = false;
        world.exhaustLight.intensity = 0;

        // Carve physical terrain crater (regenerates automatically after hold phase)
        spawnTerrainCrater(
          this.endPos.x,
          this.endPos.z,
          this.activeSpec.blastRadius,
          this.activeSpec.cloudScale,
        );

        this.fireballMesh.visible = true;
        this.stemMesh.visible = true;
        this.capMesh.visible = true;
        this.capCrownMesh.visible = true;
        this.baseSurgeMesh.visible = true;
        this.wilsonRingMesh.visible = true;
        this.shockwaveRing.visible = true;

        this.fireballMesh.position.copy(this.endPos);
        this.stemMesh.position.copy(this.endPos);
        this.capMesh.position.copy(this.endPos);
        this.capCrownMesh.position.copy(this.endPos);
        this.baseSurgeMesh.position.set(this.endPos.x, this.endPos.y + 1.2, this.endPos.z);
        this.wilsonRingMesh.position.set(this.endPos.x, this.endPos.y + 18, this.endPos.z);
        this.shockwaveRing.position.set(this.endPos.x, this.endPos.y + 0.6, this.endPos.z);
        this.blastLight.position.set(this.endPos.x, this.endPos.y + 28, this.endPos.z);

        // Configure weapon color temperature
        this.fireballMat.uniforms.uFireColor.value.setHex(this.activeSpec.fireballColorHex);
        this.stemMat.uniforms.uGlowColor.value.setHex(this.activeSpec.fireballColorHex);
        this.capMat.uniforms.uGlowColor.value.setHex(this.activeSpec.fireballColorHex);
        this.baseSurgeMat.uniforms.uGlowColor.value.setHex(this.activeSpec.fireballColorHex);

        // Initial ejecta burst embers
        for (let e = 0; e < 18; e++) {
          const ang = (e / 18) * Math.PI * 2 + Math.random() * 0.3;
          const spd = 8 + Math.random() * 16;
          _tmpVec.set(
            this.endPos.x + Math.cos(ang) * 3,
            this.endPos.y + 2.5,
            this.endPos.z + Math.sin(ang) * 3,
          );
          this.emitEmber(
            _tmpVec,
            Math.cos(ang) * spd,
            14 + Math.random() * 22,
            Math.sin(ang) * spd,
            3.5 + Math.random() * 3.0,
            2.6 + Math.random() * 1.4,
            this.activeSpec.fireballColorHex,
          );
        }

        const dist = player.position.distanceTo(this.endPos);
        this.lastBlastDistance = Math.round(dist);
        const insideSafe = player.isInsideBunker && !bunkerDoorOpen;
        this.shockwaveIncoming = true;
        this.shockwaveMat.color.setHex(
          this.activeSpec.id === 'helios_omega' ? 0xbae6fd : 0xfef3c7,
        );
        soundEngine.playNuclearDetonation(insideSafe);
        onDetonate?.(this.activeSpec);
      }
      return;
    }

    // Hyper-Realistic Nuclear Detonation & Mushroom Cloud Evolution
    if (this.phase === 'detonating' || this.phase === 'aftermath') {
      this.detonationElapsed += dt;
      const t = this.detonationElapsed;
      const yieldScale = this.activeSpec.cloudScale;

      // Thermal flash fades over first ~3.8 seconds
      this.blastFlashIntensity = Math.max(0, 1 - t / (3.4 * Math.sqrt(yieldScale)));
      this.blastLight.color.setHex(
        t < 1.1 ? 0xfff8eb : this.activeSpec.fireballColorHex,
      );
      this.blastLight.intensity = Math.max(0, (1 - t / 7.5) * 460 * yieldScale);

      // Cloud thermal glow cools from blinding white-hot (1.0) down to dark ember ash (0.04)
      const cloudHeat = Math.max(0.03, Math.exp(-t * 0.16));
      const cloudFadeOut = Math.max(0, 1 - Math.max(0, t - 22) * 0.045);

      // 1. Rising Boiling Fireball Core
      const fbScale = Math.min(34 * yieldScale, (6 + t * 14.5) * yieldScale);
      const fbHeight = Math.min(88 * yieldScale, t * 8.4 * yieldScale);
      this.fireballMesh.position.set(this.endPos.x, this.endPos.y + fbHeight, this.endPos.z);
      this.fireballMesh.scale.setScalar(fbScale);
      this.fireballMat.uniforms.uTime.value = elapsed;
      this.fireballMat.uniforms.uHeat.value = Math.max(0, 1 - t / 5.5);
      const fbOpacity = t < 1.2 ? 0.96 : Math.max(0, 0.96 - (t - 1.2) * 0.14);
      this.fireballMat.uniforms.uOpacity.value = fbOpacity;
      this.fireballMesh.visible = fbOpacity > 0.01;

      // 2. Convective Stem Column (rises from ground suction skirt into the cap)
      const stemH = Math.min(92 * yieldScale, (6 + t * 9.0) * yieldScale);
      const stemRadiusScale = (0.75 + Math.min(1.4, t * 0.07)) * yieldScale;
      this.stemMesh.position.set(this.endPos.x, this.endPos.y - 2.0, this.endPos.z);
      this.stemMesh.scale.set(stemRadiusScale, Math.max(4, stemH), stemRadiusScale);
      this.stemMat.uniforms.uTime.value = elapsed;
      this.stemMat.uniforms.uAge.value = t;
      this.stemMat.uniforms.uHeat.value = cloudHeat * 0.72;
      const stemOpacity = Math.min(0.95, t * 0.85) * cloudFadeOut;
      this.stemMat.uniforms.uOpacity.value = stemOpacity;
      this.stemMat.depthWrite = stemOpacity > 0.6;

      // 3. Billowing Toroidal Cap + Cauliflower Upper Crown Dome
      const capR = Math.min(40 * yieldScale, (5 + t * 4.4) * yieldScale);
      const capY = this.endPos.y + stemH * 0.94;
      this.capMesh.position.set(this.endPos.x, capY, this.endPos.z);
      this.capMesh.scale.set(capR, capR * 0.56, capR);

      this.capCrownMesh.position.set(this.endPos.x, capY + capR * 0.24, this.endPos.z);
      this.capCrownMesh.scale.set(capR * 1.06, capR * 0.68, capR * 1.06);

      this.capMat.uniforms.uTime.value = elapsed;
      this.capMat.uniforms.uAge.value = t;
      this.capMat.uniforms.uHeat.value = cloudHeat * 1.1;
      const capOpacity = Math.min(0.96, t * 0.7) * cloudFadeOut;
      this.capMat.uniforms.uOpacity.value = capOpacity;
      this.capMat.depthWrite = capOpacity > 0.6;

      // 4. Ground-Hugging Base Surge Dust Torus
      const surgeR = Math.min(62 * yieldScale, (6 + t * 9.5) * yieldScale);
      this.baseSurgeMesh.position.set(this.endPos.x, this.endPos.y + 1.8 * yieldScale, this.endPos.z);
      this.baseSurgeMesh.scale.set(surgeR, Math.min(7.5 * yieldScale, 2.2 + t * 0.65), surgeR);
      this.baseSurgeMat.uniforms.uTime.value = elapsed;
      this.baseSurgeMat.uniforms.uAge.value = t;
      this.baseSurgeMat.uniforms.uHeat.value = Math.max(0, 0.45 - t * 0.08);
      const surgeOpacity = Math.min(0.84, t * 1.4) * Math.max(0, 1 - Math.max(0, t - 6.5) * 0.085);
      this.baseSurgeMat.uniforms.uOpacity.value = surgeOpacity;
      this.baseSurgeMat.depthWrite = surgeOpacity > 0.65;
      this.baseSurgeMesh.visible = surgeOpacity > 0.01;

      // 5. Atmospheric Wilson Condensation Cloud Ring (appears t = 0.25..4.6s)
      if (t > 0.2 && t < 4.8) {
        this.wilsonRingMesh.visible = true;
        const wT = (t - 0.2) / 4.6;
        const wRadius = (12 + wT * 58) * yieldScale;
        this.wilsonRingMesh.position.set(
          this.endPos.x,
          this.endPos.y + (16 + wT * 36) * yieldScale,
          this.endPos.z,
        );
        this.wilsonRingMesh.scale.set(wRadius, wRadius * 0.42, wRadius);
        this.wilsonMat.uniforms.uTime.value = elapsed;
        this.wilsonMat.uniforms.uOpacity.value =
          Math.sin(wT * Math.PI) * 0.58;
      } else {
        this.wilsonRingMesh.visible = false;
      }

      // 6. Volumetric Billowing Smoke Puffs & Embers along Stem & Cap Rim
      this.cloudEmitAccum += dt;
      if (t < 24 && this.cloudEmitAccum > 0.085) {
        this.cloudEmitAccum = 0;
        // Stem rising turbulence puff
        const hFrac = 0.15 + Math.random() * 0.72;
        const ang = Math.random() * Math.PI * 2;
        const sRad = stemRadiusScale * (3.5 + (1 - hFrac) * 2.5);
        _tmpVec.set(
          this.endPos.x + Math.cos(ang) * sRad,
          this.endPos.y + stemH * hFrac,
          this.endPos.z + Math.sin(ang) * sRad,
        );
        this.emitSmoke(
          _tmpVec,
          Math.cos(ang) * 1.4,
          4.5 + Math.random() * 4.5,
          Math.sin(ang) * 1.4,
          5.5 * yieldScale,
          17.0 * yieldScale,
          4.5,
          t < 6 ? 0x6b4c3b : 0x57534e,
          0.48 * cloudFadeOut,
        );

        // Cap outer rolling billows
        const capAng = Math.random() * Math.PI * 2;
        const capEmitR = capR * (0.75 + Math.random() * 0.35);
        _tmpVec.set(
          this.endPos.x + Math.cos(capAng) * capEmitR,
          capY + (Math.random() - 0.3) * capR * 0.45,
          this.endPos.z + Math.sin(capAng) * capEmitR,
        );
        this.emitSmoke(
          _tmpVec,
          Math.cos(capAng) * 2.4,
          1.2 + Math.random() * 2.0,
          Math.sin(capAng) * 2.4,
          7.0 * yieldScale,
          21.0 * yieldScale,
          5.2,
          t < 5 ? 0x7c543e : 0x78716c,
          0.42 * cloudFadeOut,
        );

        // Base surge rolling debris
        if (t < 11) {
          const bAng = Math.random() * Math.PI * 2;
          _tmpVec.set(
            this.endPos.x + Math.cos(bAng) * surgeR,
            this.endPos.y + 1.5 + Math.random() * 2.5,
            this.endPos.z + Math.sin(bAng) * surgeR,
          );
          this.emitSmoke(
            _tmpVec,
            Math.cos(bAng) * 5.2,
            0.8 + Math.random() * 1.5,
            Math.sin(bAng) * 5.2,
            5.0 * yieldScale,
            15.0 * yieldScale,
            3.4,
            0x44403c,
            0.46,
          );
        }
      }

      // Ground Shockwave Ring sweeping outward at 95 m/s
      const swRadius = t * (95 + (yieldScale - 1) * 28);
      this.shockwaveRing.scale.setScalar(Math.max(1, swRadius));
      this.shockwaveMat.opacity = Math.max(0, 0.78 - t * 0.2);
      if (this.shockwaveMat.opacity <= 0.01) {
        this.shockwaveRing.visible = false;
      }

      // Check shockwave arrival at player!
      const playerDist = player.position.distanceTo(this.endPos);
      if (!this.shockwaveHitPlayer && swRadius >= playerDist) {
        this.shockwaveHitPlayer = true;
        this.shockwaveIncoming = false;

        const isSealedInside = player.isInsideBunker && !bunkerDoorOpen;
        if (isSealedInside) {
          player.addCameraShake(0.32 * yieldScale);
          this.radiationLevel = Math.max(this.radiationLevel, 0.35);
        } else {
          const maxShockRange = 220 + this.activeSpec.blastRadius * 0.75;
          const severity = THREE.MathUtils.clamp(1 - playerDist / maxShockRange, 0.2, 1.0);
          const doorPenalty = player.isInsideBunker && bunkerDoorOpen ? 0.45 : 1.0;
          const pushForce = 18 * severity * doorPenalty * Math.min(1.5, yieldScale);
          player.applyShockwavePush(this.endPos, pushForce);
          player.addCameraShake(1.4 * severity);
          const dmg = Math.round(48 * severity * doorPenalty * Math.min(1.45, yieldScale));
          onDamagePlayer(dmg);
          this.radiationLevel = Math.max(
            this.radiationLevel,
            Number((4.5 * severity * doorPenalty * yieldScale).toFixed(2)),
          );
        }
      }

      if (this.phase === 'detonating' && t > 8.5) {
        this.phase = 'aftermath';
      }
    }
  }

  public dispose(): void {
    this.geometriesToDispose.forEach((g) => g.dispose());
    this.materialsToDispose.forEach((m) => m.dispose());
  }
}
