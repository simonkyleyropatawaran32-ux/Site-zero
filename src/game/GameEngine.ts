import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BUNKER_ORIGIN,
  PAD_ORIGIN,
  WATER_LEVEL,
  groundHeightAt,
} from './noise';
import { deformedGroundHeightAt, clearAllCraters, updateCraters } from './terrainDeform';
import { CloudSaveRecord, FacilitySaveSnapshot } from './cloudSave';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import { createWorldMaterials, WorldMaterials } from './materials';
import { buildWorld, WorldHandles } from './worldBuilder';
import { JoystickInput, PlayerController } from './playerController';
import { MissileSequenceController } from './missileSequence';
import {
  BunkerMarkerState,
  DEFAULT_SETTINGS,
  GameHudState,
  GameSettings,
  InteractableType,
  MISSILE_SPECS,
  MissileTypeId,
  PRESET_TARGETS,
  TargetCoords,
  calculateRequiredFuel,
  getMissileSpec,
} from './types';
import { soundEngine } from './audio';

const LEGACY_SAVE_KEY = 'site_zero_save_v1';
const SETTINGS_STORAGE_KEY = 'site_zero_settings_v1';
const URANIUM_PRICE_PER_KG = 12;
const SILO_FUEL_CAPACITY = 350;

function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<GameSettings>;
      return {
        lookSensitivity:
          typeof p.lookSensitivity === 'number' && Number.isFinite(p.lookSensitivity)
            ? Math.max(0.4, Math.min(2.5, p.lookSensitivity))
            : DEFAULT_SETTINGS.lookSensitivity,
        invertY: typeof p.invertY === 'boolean' ? p.invertY : DEFAULT_SETTINGS.invertY,
        fov:
          typeof p.fov === 'number' && Number.isFinite(p.fov)
            ? Math.max(55, Math.min(95, Math.round(p.fov)))
            : DEFAULT_SETTINGS.fov,
        headBob: typeof p.headBob === 'boolean' ? p.headBob : DEFAULT_SETTINGS.headBob,
        masterVolume:
          typeof p.masterVolume === 'number' && Number.isFinite(p.masterVolume)
            ? Math.max(0, Math.min(1, p.masterVolume))
            : DEFAULT_SETTINGS.masterVolume,
        sirensEnabled:
          typeof p.sirensEnabled === 'boolean' ? p.sirensEnabled : DEFAULT_SETTINGS.sirensEnabled,
        ambientAudio:
          typeof p.ambientAudio === 'boolean' ? p.ambientAudio : DEFAULT_SETTINGS.ambientAudio,
        showGrass: typeof p.showGrass === 'boolean' ? p.showGrass : DEFAULT_SETTINGS.showGrass,
        shadowsEnabled:
          typeof p.shadowsEnabled === 'boolean'
            ? p.shadowsEnabled
            : DEFAULT_SETTINGS.shadowsEnabled,
        resolutionScale:
          typeof p.resolutionScale === 'number' && Number.isFinite(p.resolutionScale)
            ? Math.max(0.75, Math.min(1.5, p.resolutionScale))
            : DEFAULT_SETTINGS.resolutionScale,
        exposure:
          typeof p.exposure === 'number' && Number.isFinite(p.exposure)
            ? Math.max(0.75, Math.min(1.45, p.exposure))
            : DEFAULT_SETTINGS.exposure,
        showHints: typeof p.showHints === 'boolean' ? p.showHints : DEFAULT_SETTINGS.showHints,
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return { ...DEFAULT_SETTINGS };
}

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  private materials: WorldMaterials;
  private world: WorldHandles;
  private player: PlayerController;
  private missileCtrl: MissileSequenceController;
  private pmremEnvTex: THREE.Texture | null = null;
  private skyDome: THREE.Mesh;
  private sunLight: THREE.DirectionalLight;

  private isSoftwareGl: boolean;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private contextLost = false;
  private hudEmitAccum = 0;

  // Interactive Bunker, Keypad, Economy & Launch Sequence States (Always start at 0% on open)
  private bunkerDoorOpen = false;
  private bunkerDoorProgress = 0;
  private bunkerPassword: string | null = null;
  private keypadOpen = false;
  private generatorOpen = false;
  private fuelModalOpen = false;
  private missileTerminalOpen = false;
  private settingsOpen = false;
  private settings: GameSettings = loadSettings();
  private cash = 0;
  private hasEarnedCash = false;
  private hasFueledSilo = false;
  private uraniumKg = 0;
  private generatorLevel = 1;
  private siloFuelLiters = 0;
  private fuelBufferLiters = 0;
  private fuelGenLevel = 1;
  private unlockedMissiles: MissileTypeId[] = ['fission_mk1'];
  private selectedMissileId: MissileTypeId = 'fission_mk1';

  private keyInserted = false;
  private keyTurnProgress = 0;
  private buttonPressProgress = 0;
  private buttonPressedLatch = false;
  private gantryRetracted = false;
  private gantryRetractProgress = 0;
  private warheadArmed = false;
  private consoleOpen = false;
  private playerIntegrity = 100;
  private hasInteractedOnce = false;
  private targetCoords: TargetCoords;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private markerAnchor = new THREE.Vector3(
    BUNKER_ORIGIN.x,
    BUNKER_ORIGIN.y + 6.1,
    BUNKER_ORIGIN.z + 9.6,
  );
  private markerCamPos = new THREE.Vector3();
  private markerNdc = new THREE.Vector3();
  private deskNotice: string | null = null;
  private deskNoticeTimer = 0;

  private onHudUpdate: (state: GameHudState) => void;
  private onContextStatus: (lost: boolean) => void;
  private onBunkerMarkerUpdate?: (marker: BunkerMarkerState) => void;

  // Listeners bound for cleanup
  private onResizeBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onPointerLockChangeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (state: GameHudState) => void,
    onContextStatus: (lost: boolean) => void,
    onBunkerMarkerUpdate?: (marker: BunkerMarkerState) => void,
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onContextStatus = onContextStatus;
    this.onBunkerMarkerUpdate = onBunkerMarkerUpdate;

    // Guarantee fresh 0% starting progress every time the app opens
    try {
      localStorage.removeItem(LEGACY_SAVE_KEY);
    } catch {
      // Ignore storage access errors
    }

    // 1. Detect software WebGL (SwiftShader, llvmpipe, WARP)
    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // 2. Renderer (Capped pixel ratio <= 1.5 for high-FPS smoothness across displays)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5),
    );
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 3. Scene, Camera, Sky & Horizon Fog
    this.scene = new THREE.Scene();
    const fogColor = new THREE.Color(0x9fb4c4);
    this.scene.background = fogColor;
    this.scene.fog = new THREE.FogExp2(fogColor.getHex(), 0.0046);

    this.camera = new THREE.PerspectiveCamera(
      70,
      (container.clientWidth || window.innerWidth) /
        (container.clientHeight || window.innerHeight),
      0.15,
      580,
    );

    // Studio & Daylight PMREM Environment
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremEnvTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.pmremEnvTex;
    this.scene.environmentIntensity = 0.55;
    pmremGenerator.dispose();

    // Procedural Gradient Sky Dome
    const skyGeo = new THREE.SphereGeometry(420, 20, 14);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x3a6a98) },
        horizonColor: { value: fogColor },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          float t = pow(max(h, 0.0), 0.55);
          gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);

    // 4. Warm Key Sunlight (1024 shadow map for crisp shadows without lag) + Hemisphere Fill
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
    this.sunLight.position.set(85, 115, 65);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 300;
    const d = 85;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    const hemiLight = new THREE.HemisphereLight(0xaad0ee, 0x3b442b, 0.78);
    this.scene.add(hemiLight);

    // 5. Build Procedural World, Player & Missile Controllers
    this.textures = createProceduralTextures(this.renderer);
    this.textures.updateKeypadNote(this.bunkerPassword);
    this.materials = createWorldMaterials(this.textures, this.isSoftwareGl);
    this.world = buildWorld(this.materials, this.textures, this.isSoftwareGl);
    this.scene.add(this.world.root);

    const initialSpec = getMissileSpec(this.selectedMissileId);
    this.world.setMissileVisualType(this.selectedMissileId, initialSpec.exhaustColorHex);

    this.player = new PlayerController();
    this.missileCtrl = new MissileSequenceController(this.scene, this.textures);
    this.applySettings();

    // Default Target: North Ridge Radar
    const firstPreset = PRESET_TARGETS[0];
    this.targetCoords = {
      x: firstPreset.x,
      y: Math.max(WATER_LEVEL, groundHeightAt(firstPreset.x, firstPreset.z)),
      z: firstPreset.z,
      label: firstPreset.name,
    };
    this.missileCtrl.setTargetBeacon(this.targetCoords);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 6. Bind Global Events
    this.onResizeBound = () => this.handleResize();
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onPointerLockChangeBound = () => this.emitHudState();
    this.onContextLostBound = (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.onContextStatus(true);
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.onContextStatus(false);
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.emitHudState();
    this.startLoop();
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage quota errors
    }
  }

  private applySettings(): void {
    this.player.sensitivityScale = this.settings.lookSensitivity;
    this.player.invertY = this.settings.invertY;
    this.player.headBobEnabled = this.settings.headBob;

    if (this.camera.fov !== this.settings.fov) {
      this.camera.fov = this.settings.fov;
      this.camera.updateProjectionMatrix();
    }

    soundEngine.setMasterVolume(this.settings.masterVolume);
    soundEngine.setSirensEnabled(this.settings.sirensEnabled);
    soundEngine.setAmbientEnabled(this.settings.ambientAudio);

    this.world.grassMesh.visible = this.settings.showGrass;

    const shadowsOn = !this.isSoftwareGl && this.settings.shadowsEnabled;
    this.renderer.shadowMap.enabled = shadowsOn;
    this.sunLight.castShadow = shadowsOn;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, this.settings.resolutionScale),
    );
    this.renderer.toneMappingExposure = this.settings.exposure;
  }

  public openSettings(): void {
    soundEngine.init();
    this.closeAllModals();
    this.settingsOpen = true;
    this.player.clearKeys();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    soundEngine.playKeypadBeep(880, 0.06);
    this.emitHudState();
  }

  public closeSettings(): void {
    this.settingsOpen = false;
    soundEngine.playKeypadBeep(620, 0.06);
    this.emitHudState();
  }

  public updateSettings(partial: Partial<GameSettings>): void {
    soundEngine.init();
    this.settings = {
      ...this.settings,
      ...partial,
      lookSensitivity: Math.max(
        0.4,
        Math.min(2.5, partial.lookSensitivity ?? this.settings.lookSensitivity),
      ),
      fov: Math.max(55, Math.min(95, Math.round(partial.fov ?? this.settings.fov))),
      masterVolume: Math.max(
        0,
        Math.min(1, partial.masterVolume ?? this.settings.masterVolume),
      ),
      resolutionScale: Math.max(
        0.75,
        Math.min(1.5, partial.resolutionScale ?? this.settings.resolutionScale),
      ),
      exposure: Math.max(
        0.75,
        Math.min(1.45, partial.exposure ?? this.settings.exposure),
      ),
    };
    this.applySettings();
    this.saveSettings();
    this.emitHudState();
  }

  public notifyUser(msg: string): void {
    this.showDeskNotice(msg);
  }

  public getFacilitySaveSnapshot(): FacilitySaveSnapshot {
    return {
      progressPercent: this.getProgressPercent(),
      cash: Math.round(this.cash),
      uraniumKg: Number(this.uraniumKg.toFixed(1)),
      generatorLevel: this.generatorLevel,
      siloFuelLiters: Number(this.siloFuelLiters.toFixed(1)),
      fuelBufferLiters: Number(this.fuelBufferLiters.toFixed(1)),
      fuelGenLevel: this.fuelGenLevel,
      bunkerPassword: this.bunkerPassword,
      unlockedMissiles: [...this.unlockedMissiles],
      selectedMissileId: this.selectedMissileId,
      blastCount: this.missileCtrl.blastCount,
      hasEarnedCash: this.hasEarnedCash,
      hasFueledSilo: this.hasFueledSilo,
    };
  }

  public loadCloudSaveSnapshot(save: CloudSaveRecord): void {
    soundEngine.init();
    soundEngine.stopLaunchSiren();
    clearAllCraters();
    this.bunkerPassword = save.bunkerPassword;
    this.textures.updateKeypadNote(this.bunkerPassword);
    this.cash = save.cash;
    this.uraniumKg = save.uraniumKg;
    this.generatorLevel = save.generatorLevel;
    this.siloFuelLiters = save.siloFuelLiters;
    this.fuelBufferLiters = save.fuelBufferLiters;
    this.fuelGenLevel = save.fuelGenLevel;
    this.unlockedMissiles = [...save.unlockedMissiles];
    this.selectedMissileId = save.selectedMissileId;
    this.hasEarnedCash = save.hasEarnedCash;
    this.hasFueledSilo = save.hasFueledSilo;
    this.missileCtrl.resetPad(this.world);
    this.missileCtrl.blastCount = save.blastCount;
    const spec = getMissileSpec(this.selectedMissileId);
    this.world.setMissileVisualType(this.selectedMissileId, spec.exhaustColorHex);
    this.keyInserted = false;
    this.keyTurnProgress = 0;
    this.buttonPressProgress = 0;
    this.buttonPressedLatch = false;
    this.gantryRetracted = false;
    this.gantryRetractProgress = 0;
    this.warheadArmed = false;
    this.settingsOpen = false;
    soundEngine.playKeypadBeep(1120, 0.12);
    this.showDeskNotice(`Loaded cloud save (${save.progressPercent}% · $${save.cash})`);
  }

  public resetSettings(): void {
    soundEngine.init();
    this.settings = { ...DEFAULT_SETTINGS };
    this.applySettings();
    this.saveSettings();
    soundEngine.playKeypadBeep(760, 0.08);
    this.showDeskNotice('Settings reset to defaults');
  }

  public resetAllProgress(): void {
    soundEngine.init();
    soundEngine.stopLaunchSiren();
    clearAllCraters();
    this.bunkerDoorOpen = false;
    this.bunkerDoorProgress = 0;
    this.bunkerPassword = null;
    this.textures.updateKeypadNote(null);
    this.cash = 0;
    this.hasEarnedCash = false;
    this.hasFueledSilo = false;
    this.uraniumKg = 0;
    this.generatorLevel = 1;
    this.siloFuelLiters = 0;
    this.fuelBufferLiters = 0;
    this.fuelGenLevel = 1;
    this.unlockedMissiles = ['fission_mk1'];
    this.selectedMissileId = 'fission_mk1';
    this.missileCtrl.resetPad(this.world);
    this.missileCtrl.blastCount = 0;
    this.missileCtrl.lastBlastDistance = null;
    this.missileCtrl.radiationLevel = 0.12;
    const spec = getMissileSpec('fission_mk1');
    this.world.setMissileVisualType('fission_mk1', spec.exhaustColorHex);
    this.keyInserted = false;
    this.keyTurnProgress = 0;
    this.buttonPressProgress = 0;
    this.buttonPressedLatch = false;
    this.gantryRetracted = false;
    this.gantryRetractProgress = 0;
    this.warheadArmed = false;
    this.playerIntegrity = 100;
    this.player.resetToSpawn();
    this.settingsOpen = false;
    soundEngine.playKeypadBeep(760, 0.1);
    this.showDeskNotice('Facility progress reset to 0%');
  }

  private getProgressPercent(): number {
    let pct = 0;
    if (this.bunkerPassword !== null) pct += 10;
    if (this.hasEarnedCash || this.cash > 0 || this.generatorLevel > 1) pct += 10;
    if (this.hasFueledSilo || this.siloFuelLiters > 0 || this.missileCtrl.blastCount > 0) {
      pct += 10;
    }
    if (this.missileCtrl.blastCount >= 1) pct += 20;
    const extraMissiles = Math.max(0, this.unlockedMissiles.length - 1);
    pct += Math.min(45, extraMissiles * 15);
    const upgrades = Math.max(0, this.generatorLevel - 1 + (this.fuelGenLevel - 1));
    pct += Math.min(5, upgrades);
    return Math.min(100, pct);
  }

  private get anyModalOpen(): boolean {
    return (
      this.consoleOpen ||
      this.keypadOpen ||
      this.generatorOpen ||
      this.fuelModalOpen ||
      this.missileTerminalOpen ||
      this.settingsOpen
    );
  }

  private getUraniumRate(): number {
    return Number((2.5 * (1 + (this.generatorLevel - 1) * 0.65)).toFixed(1));
  }

  private getUraniumCapacity(): number {
    return 80 + (this.generatorLevel - 1) * 50;
  }

  private getGeneratorUpgradeCost(): number {
    return 250 * this.generatorLevel;
  }

  private getFuelGenRate(): number {
    return Number((2.2 * (1 + (this.fuelGenLevel - 1) * 0.65)).toFixed(1));
  }

  private getFuelBufferCapacity(): number {
    return 120 + (this.fuelGenLevel - 1) * 60;
  }

  private getFuelGenUpgradeCost(): number {
    return 200 * this.fuelGenLevel;
  }

  private getRequiredFuelLiters(): number {
    return calculateRequiredFuel(
      this.targetCoords.x,
      this.targetCoords.z,
      PAD_ORIGIN.x,
      PAD_ORIGIN.z,
      getMissileSpec(this.selectedMissileId),
    );
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, this.settings.resolutionScale),
    );
  }

  private handleKeyDown(e: KeyboardEvent): void {
    soundEngine.init();
    this.hasInteractedOnce = true;

    if (e.code === 'Escape' && this.anyModalOpen) {
      this.closeAllModals();
      return;
    }

    if (e.code === 'KeyE') {
      if (this.anyModalOpen) {
        this.closeAllModals();
      } else {
        this.triggerNearbyInteract();
      }
      return;
    }

    this.player.setKey(e.code, true);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.player.setKey(e.code, false);
  }

  public setJoystick(input: JoystickInput): void {
    if (Math.hypot(input.x, input.y) > 0.05) {
      soundEngine.init();
      this.hasInteractedOnce = true;
    }
    this.player.setJoystick(input);
  }

  public addLookDelta(dx: number, dy: number): void {
    if (this.anyModalOpen) return;
    soundEngine.init();
    this.hasInteractedOnce = true;
    this.player.addLookDelta(dx, dy);
  }

  public jump(): void {
    if (this.anyModalOpen) return;
    soundEngine.init();
    this.player.jump();
  }

  public requestPointerLock(): void {
    if (this.anyModalOpen) return;
    try {
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // Ignore if pointer lock unsupported or blocked by iframe sandbox
    }
  }

  private showDeskNotice(msg: string): void {
    this.deskNotice = msg;
    clearTimeout(this.deskNoticeTimer);
    this.deskNoticeTimer = window.setTimeout(() => {
      this.deskNotice = null;
      if (!this.disposed) this.emitHudState();
    }, 2600);
    this.emitHudState();
  }

  private closeAllModals(): void {
    this.consoleOpen = false;
    this.keypadOpen = false;
    this.generatorOpen = false;
    this.fuelModalOpen = false;
    this.missileTerminalOpen = false;
    this.settingsOpen = false;
    soundEngine.playKeypadBeep(620, 0.06);
    this.emitHudState();
  }

  public handleCanvasClick(clientX: number, clientY: number): void {
    if (this.anyModalOpen || this.disposed) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    // Check 3D Red Launch Button first (small target inside bunker)
    const btnHits = this.raycaster.intersectObjects(this.world.consoleButtonMeshes, false);
    if (btnHits.length > 0 && btnHits[0].distance < 7.5) {
      this.pressRedLaunchButton();
      return;
    }

    // Check 3D Key Slot
    const keyHits = this.raycaster.intersectObjects(this.world.consoleKeyMeshes, false);
    if (keyHits.length > 0 && keyHits[0].distance < 7.5) {
      this.insertLaunchKey();
      return;
    }

    // Check 3D Targeting Monitor
    const monHits = this.raycaster.intersectObjects(this.world.consoleMonitorMeshes, false);
    if (monHits.length > 0 && monHits[0].distance < 9.5) {
      this.openConsole();
      return;
    }

    // Check Exterior 3D Keypad & Sticky Note
    const noteHits = this.raycaster.intersectObjects(this.world.doorNoteMeshes, false);
    if (noteHits.length > 0 && noteHits[0].distance < 6.0) {
      this.showDeskNotice(
        this.bunkerPassword
          ? `Wall Note: Bunker PIN is ${this.bunkerPassword}`
          : 'Wall Note: Enter any 4 digits on keypad to set your PIN',
      );
      return;
    }

    const keypadHits = this.raycaster.intersectObjects(this.world.doorKeypadMeshes, false);
    if (keypadHits.length > 0 && keypadHits[0].distance < 6.5) {
      if (this.bunkerDoorOpen) {
        this.toggleBunkerDoorFree();
      } else {
        this.openKeypad();
      }
      return;
    }

    // Check Bunker-Side Missile Selector Terminal
    const termHits = this.raycaster.intersectObjects(this.world.missileTerminalMeshes, false);
    if (termHits.length > 0 && termHits[0].distance < 7.5) {
      this.openMissileTerminal();
      return;
    }

    // Check Exterior Uranium Generator
    const genHits = this.raycaster.intersectObjects(this.world.uraniumGeneratorMeshes, false);
    if (genHits.length > 0 && genHits[0].distance < 7.5) {
      this.openGenerator();
      return;
    }

    // Check Exterior Fuel Generator Station
    const fuelHits = this.raycaster.intersectObjects(this.world.fuelGeneratorMeshes, false);
    if (fuelHits.length > 0 && fuelHits[0].distance < 8.0) {
      this.openFuelModal();
    }
  }

  public toggleMute(): void {
    soundEngine.init();
    soundEngine.setMuted(!soundEngine.isMuted());
    this.emitHudState();
  }

  public getNearbyInteractable(): { type: InteractableType; prompt: string | null; atDesk: boolean } {
    const pos = this.player.position;
    const atDesk = pos.distanceTo(this.world.consoleWorldPos) < 3.6;

    if (atDesk) {
      // Raycast center crosshair to see which desk hardware the player is aiming at
      this.pointerNdc.set(0, 0);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);

      const btnHits = this.raycaster.intersectObjects(this.world.consoleButtonMeshes, false);
      if (btnHits.length > 0 && btnHits[0].distance < 5.0) {
        return {
          type: 'console_button',
          prompt: this.keyInserted
            ? 'Press Red Launch Button [Click / E]'
            : 'Red Launch Button Locked · Turn Key First',
          atDesk: true,
        };
      }

      const keyHits = this.raycaster.intersectObjects(this.world.consoleKeyMeshes, false);
      if (keyHits.length > 0 && keyHits[0].distance < 5.0) {
        return {
          type: 'console_key',
          prompt: this.keyInserted
            ? 'Launch Key Armed (90°)'
            : 'Insert & Turn Red Launch Key [Click / E]',
          atDesk: true,
        };
      }

      return {
        type: 'console_monitor',
        prompt: 'Open Target Location Monitor [Click / E]',
        atDesk: true,
      };
    }

    if (!this.player.isInsideBunker && pos.distanceTo(this.world.missileTerminalPos) < 3.6) {
      const spec = getMissileSpec(this.selectedMissileId);
      return {
        type: 'missile_terminal',
        prompt: `Missile Selector (${spec.name}) [E]`,
        atDesk: false,
      };
    }

    if (!this.player.isInsideBunker && pos.distanceTo(this.world.fuelGeneratorPos) < 4.0) {
      return {
        type: 'fuel_generator',
        prompt: `Fuel Plant (${Math.round(this.fuelBufferLiters)}L ready) · Refuel Silo [E]`,
        atDesk: false,
      };
    }

    if (!this.player.isInsideBunker && pos.distanceTo(this.world.uraniumGeneratorPos) < 3.8) {
      return {
        type: 'uranium_generator',
        prompt: `Uranium Refinery (${this.uraniumKg.toFixed(1)}kg) · Sell & Arsenal [E]`,
        atDesk: false,
      };
    }

    if (!this.player.isInsideBunker && pos.distanceTo(this.world.doorExteriorKeypadPos) < 3.5) {
      return {
        type: 'door_exterior',
        prompt: this.bunkerDoorOpen
          ? 'Seal Bunker Blast Door [E]'
          : this.bunkerPassword
            ? 'Enter Bunker Keypad PIN [E]'
            : 'Set 4-Digit Bunker Keypad PIN [E]',
        atDesk: false,
      };
    }

    if (this.player.isInsideBunker && pos.distanceTo(this.world.doorInteriorSwitchPos) < 3.5) {
      return {
        type: 'door_interior',
        prompt: this.bunkerDoorOpen ? 'Seal Bunker Blast Door [E]' : 'Open Bunker Blast Door [E]',
        atDesk: false,
      };
    }

    if (pos.distanceTo(this.world.padInspectPos) < 4.5) {
      const spec = getMissileSpec(this.selectedMissileId);
      return {
        type: 'pad_inspect',
        prompt: `${spec.name} Armed on Pad-01 · Launch Inside Bunker`,
        atDesk: false,
      };
    }

    return { type: null, prompt: null, atDesk: false };
  }

  public triggerNearbyInteract(): void {
    soundEngine.init();
    this.hasInteractedOnce = true;
    const { type } = this.getNearbyInteractable();

    if (type === 'door_interior') {
      this.toggleBunkerDoorFree();
    } else if (type === 'door_exterior') {
      if (this.bunkerDoorOpen) {
        this.toggleBunkerDoorFree();
      } else {
        this.openKeypad();
      }
    } else if (type === 'uranium_generator') {
      this.openGenerator();
    } else if (type === 'fuel_generator') {
      this.openFuelModal();
    } else if (type === 'missile_terminal') {
      this.openMissileTerminal();
    } else if (type === 'console_monitor') {
      this.openConsole();
    } else if (type === 'console_key') {
      this.insertLaunchKey();
    } else if (type === 'console_button') {
      this.pressRedLaunchButton();
    }
  }

  private toggleBunkerDoorFree(): void {
    soundEngine.init();
    this.bunkerDoorOpen = !this.bunkerDoorOpen;
    soundEngine.playDoorHydraulic(this.bunkerDoorOpen);
    this.emitHudState();
  }

  public openKeypad(): void {
    soundEngine.init();
    this.closeAllModals();
    this.keypadOpen = true;
    this.player.clearKeys();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    soundEngine.playKeypadBeep(860, 0.07);
    this.emitHudState();
  }

  public closeKeypad(): void {
    this.keypadOpen = false;
    soundEngine.playKeypadBeep(620, 0.06);
    this.emitHudState();
  }

  public submitKeypadCode(code: string): { ok: boolean; isNewPin: boolean; message: string } {
    soundEngine.init();
    if (!/^\d{4}$/.test(code)) {
      soundEngine.playKeypadBeep(300, 0.16);
      return { ok: false, isNewPin: false, message: 'Enter all 4 digits.' };
    }

    if (!this.bunkerPassword) {
      this.bunkerPassword = code;
      this.textures.updateKeypadNote(code);
      this.bunkerDoorOpen = true;
      this.keypadOpen = false;
      soundEngine.playKeypadBeep(1180, 0.12);
      soundEngine.playDoorHydraulic(true);
      this.showDeskNotice(`Bunker PIN set to ${code} · Noted on wall beside keypad`);
      this.emitHudState();
      return { ok: true, isNewPin: true, message: `PIN ${code} saved! Door opening.` };
    }

    if (code === this.bunkerPassword) {
      this.bunkerDoorOpen = true;
      this.keypadOpen = false;
      soundEngine.playKeypadBeep(1140, 0.12);
      soundEngine.playDoorHydraulic(true);
      this.showDeskNotice('Access granted · Blast door opening');
      this.emitHudState();
      return { ok: true, isNewPin: false, message: 'Access granted.' };
    }

    soundEngine.playKeypadBeep(260, 0.22);
    return {
      ok: false,
      isNewPin: false,
      message: 'Wrong PIN — check the yellow note on the wall beside the keypad.',
    };
  }

  public openGenerator(): void {
    soundEngine.init();
    this.closeAllModals();
    this.generatorOpen = true;
    this.player.clearKeys();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    soundEngine.playKeypadBeep(920, 0.07);
    this.emitHudState();
  }

  public closeGenerator(): void {
    this.generatorOpen = false;
    soundEngine.playKeypadBeep(620, 0.06);
    this.emitHudState();
  }

  public sellUranium(): void {
    soundEngine.init();
    const soldKg = Math.floor(this.uraniumKg * 10) / 10;
    if (soldKg < 0.5) {
      soundEngine.playKeypadBeep(320, 0.12);
      this.showDeskNotice('Wait for more uranium to refine before selling');
      return;
    }
    const payout = Math.round(soldKg * URANIUM_PRICE_PER_KG);
    this.uraniumKg = 0;
    this.cash += payout;
    this.hasEarnedCash = true;
    soundEngine.playKeypadBeep(1180, 0.11);
    this.showDeskNotice(`Sold ${soldKg.toFixed(1)}kg U-235 for $${payout}`);
    this.emitHudState();
  }

  public upgradeGenerator(): void {
    soundEngine.init();
    if (this.generatorLevel >= 6) return;
    const cost = this.getGeneratorUpgradeCost();
    if (this.cash < cost) {
      soundEngine.playKeypadBeep(300, 0.15);
      return;
    }
    this.cash -= cost;
    this.generatorLevel += 1;
    soundEngine.playKeypadBeep(1240, 0.14);
    this.showDeskNotice(`Uranium Centrifuge upgraded to Level ${this.generatorLevel}`);
    this.emitHudState();
  }

  public unlockOrSelectMissile(id: MissileTypeId): void {
    soundEngine.init();
    const spec = getMissileSpec(id);
    if (!this.unlockedMissiles.includes(id)) {
      if (this.cash < spec.cost) {
        soundEngine.playKeypadBeep(300, 0.15);
        this.showDeskNotice(`Need $${spec.cost} to unlock ${spec.name}`);
        return;
      }
      this.cash -= spec.cost;
      this.unlockedMissiles = [...this.unlockedMissiles, id];
    }

    if (this.missileCtrl.phase !== 'idle' && this.missileCtrl.phase !== 'aftermath') {
      soundEngine.playKeypadBeep(320, 0.15);
      this.showDeskNotice('Wait until current missile finishes flight to swap');
      this.emitHudState();
      return;
    }

    this.selectedMissileId = id;
    this.world.setMissileVisualType(id, spec.exhaustColorHex);
    soundEngine.playKeypadBeep(1120, 0.12);
    this.showDeskNotice(`${spec.name} mounted on Launch Pad-01`);
    this.emitHudState();
  }

  public openFuelModal(): void {
    soundEngine.init();
    this.closeAllModals();
    this.fuelModalOpen = true;
    this.player.clearKeys();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    soundEngine.playKeypadBeep(900, 0.07);
    this.emitHudState();
  }

  public closeFuelModal(): void {
    this.fuelModalOpen = false;
    soundEngine.playKeypadBeep(620, 0.06);
    this.emitHudState();
  }

  public transferFuelToSilo(): void {
    soundEngine.init();
    const siloSpace = Math.max(0, SILO_FUEL_CAPACITY - this.siloFuelLiters);
    const amount = Math.min(this.fuelBufferLiters, siloSpace);
    if (amount < 0.5) {
      soundEngine.playKeypadBeep(320, 0.12);
      this.showDeskNotice(
        siloSpace < 0.5
          ? 'Launch Silo tank is already full'
          : 'Wait for fuel generator to synthesize propellant',
      );
      return;
    }
    this.fuelBufferLiters -= amount;
    this.siloFuelLiters += amount;
    this.hasFueledSilo = true;
    soundEngine.playDoorHydraulic(true);
    this.showDeskNotice(`Pumped ${Math.round(amount)} L RP-1 propellant into Pad-01 Silo`);
    this.emitHudState();
  }

  public buyEmergencyFuel(): void {
    soundEngine.init();
    const siloSpace = Math.max(0, SILO_FUEL_CAPACITY - this.siloFuelLiters);
    const liters = Math.min(45, Math.floor(siloSpace));
    if (liters < 1) {
      soundEngine.playKeypadBeep(320, 0.12);
      this.showDeskNotice('Launch Silo tank is already full');
      return;
    }
    const cost = liters; // $1 per liter
    if (this.cash < cost) {
      soundEngine.playKeypadBeep(300, 0.14);
      this.showDeskNotice(`Need $${cost} to purchase ${liters} L propellant`);
      return;
    }
    this.cash -= cost;
    this.siloFuelLiters += liters;
    this.hasFueledSilo = true;
    soundEngine.playKeypadBeep(1120, 0.1);
    this.showDeskNotice(`Purchased +${liters} L fuel for Pad-01 Silo (-$${cost})`);
    this.emitHudState();
  }

  public upgradeFuelGenerator(): void {
    soundEngine.init();
    if (this.fuelGenLevel >= 6) return;
    const cost = this.getFuelGenUpgradeCost();
    if (this.cash < cost) {
      soundEngine.playKeypadBeep(300, 0.15);
      return;
    }
    this.cash -= cost;
    this.fuelGenLevel += 1;
    soundEngine.playKeypadBeep(1240, 0.14);
    this.showDeskNotice(`Fuel Plant upgraded to Level ${this.fuelGenLevel}`);
    this.emitHudState();
  }

  public openMissileTerminal(): void {
    soundEngine.init();
    this.closeAllModals();
    this.missileTerminalOpen = true;
    this.player.clearKeys();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    soundEngine.playKeypadBeep(960, 0.07);
    this.emitHudState();
  }

  public closeMissileTerminal(): void {
    this.missileTerminalOpen = false;
    soundEngine.playKeypadBeep(620, 0.06);
    this.emitHudState();
  }

  public openConsole(): void {
    soundEngine.init();
    this.closeAllModals();
    this.consoleOpen = true;
    this.player.clearKeys();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    soundEngine.playKeypadBeep(980, 0.08);
    this.emitHudState();
  }

  public closeConsole(): void {
    this.consoleOpen = false;
    soundEngine.playKeypadBeep(620, 0.06);
    this.emitHudState();
  }

  public insertLaunchKey(): void {
    soundEngine.init();
    if (this.anyModalOpen) {
      this.showDeskNotice('Close the monitor first');
      return;
    }
    if (this.missileCtrl.phase !== 'idle') return;
    this.keyInserted = !this.keyInserted;
    this.warheadArmed = this.keyInserted;
    this.gantryRetracted = this.keyInserted;
    soundEngine.playKeypadBeep(this.keyInserted ? 1120 : 520, 0.14);
    if (this.keyInserted) {
      soundEngine.playDoorHydraulic(true);
      this.showDeskNotice('Key turned 90° · Press the Red Button to launch');
    } else {
      this.showDeskNotice('Launch key returned to OFF position');
    }
    this.emitHudState();
  }

  public pressRedLaunchButton(): void {
    soundEngine.init();
    if (this.anyModalOpen) {
      this.showDeskNotice('Close the monitor first');
      return;
    }
    if (this.missileCtrl.phase !== 'idle') return;

    if (!this.keyInserted) {
      soundEngine.playKeypadBeep(320, 0.18);
      this.showDeskNotice('Turn the launch key beside the monitor first');
      return;
    }

    const reqFuel = this.getRequiredFuelLiters();
    if (this.siloFuelLiters < reqFuel) {
      soundEngine.playKeypadBeep(280, 0.22);
      this.showDeskNotice(
        `Low Fuel: ${Math.floor(this.siloFuelLiters)}/${reqFuel} L needed for ${this.targetCoords.label} · Visit Fuel Plant`,
      );
      return;
    }

    this.siloFuelLiters = Math.max(0, this.siloFuelLiters - reqFuel);

    this.buttonPressedLatch = true;
    this.warheadArmed = true;
    if (!this.gantryRetracted) {
      this.gantryRetracted = true;
      soundEngine.playDoorHydraulic(true);
    }
    const spec = getMissileSpec(this.selectedMissileId);
    this.missileCtrl.initiateLaunch(this.world, this.targetCoords, spec);
    soundEngine.playKlaxon();
    this.showDeskNotice(`${spec.name} launch initiated! (-${reqFuel} L fuel)`);
    this.emitHudState();
  }

  public setTargetPoint(worldX: number, worldZ: number, customLabel?: string): void {
    soundEngine.init();
    if (this.missileCtrl.phase !== 'idle') return;

    let tx = THREE.MathUtils.clamp(worldX, -205, 205);
    let tz = THREE.MathUtils.clamp(worldZ, -205, 205);

    const distToPad = Math.hypot(tx - PAD_ORIGIN.x, tz - PAD_ORIGIN.z);
    if (distToPad < 38) {
      const ang = Math.atan2(tz - PAD_ORIGIN.z, tx - PAD_ORIGIN.x) || -Math.PI / 2;
      tx = PAD_ORIGIN.x + Math.cos(ang) * 38;
      tz = PAD_ORIGIN.z + Math.sin(ang) * 38;
    }

    const ty = Math.max(WATER_LEVEL, deformedGroundHeightAt(tx, tz));
    this.targetCoords = {
      x: Math.round(tx * 10) / 10,
      y: Math.round(ty * 10) / 10,
      z: Math.round(tz * 10) / 10,
      label: customLabel ?? `Custom Grid (${Math.round(tx)}E, ${Math.round(-tz)}N)`,
    };
    this.missileCtrl.setTargetBeacon(this.targetCoords);
    soundEngine.playKeypadBeep(840, 0.06);
    this.emitHudState();
  }

  public resetMissilePad(): void {
    soundEngine.init();
    clearTimeout(this.deskNoticeTimer);
    this.deskNotice = null;
    this.missileCtrl.resetPad(this.world);
    const spec = getMissileSpec(this.selectedMissileId);
    this.world.setMissileVisualType(this.selectedMissileId, spec.exhaustColorHex);
    this.keyInserted = false;
    this.buttonPressedLatch = false;
    this.warheadArmed = false;
    this.gantryRetracted = false;
    this.playerIntegrity = 100;
    soundEngine.playKeypadBeep(760, 0.1);
    this.emitHudState();
  }

  private emitHudState(): void {
    const pos = this.player.position;
    const near = this.getNearbyInteractable();

    let playerLocation: GameHudState['playerLocation'] = 'Outdoor Valley';
    if (this.player.isInsideBunker) playerLocation = 'Inside Bunker';
    else if (this.player.isOnLaunchPad) playerLocation = 'Launch Pad Apron';
    else if (this.player.isInWater) playerLocation = 'Shoreline';

    const distToBunker = Math.round(
      Math.hypot(pos.x - BUNKER_ORIGIN.x, pos.z - (BUNKER_ORIGIN.z + 10)),
    );
    const distToPad = Math.round(
      Math.hypot(pos.x - PAD_ORIGIN.x, pos.z - PAD_ORIGIN.z),
    );

    const headingDeg =
      ((Math.round((-this.player.yaw * 180) / Math.PI) % 360) + 360) % 360;

    this.onHudUpdate({
      playerLocation,
      playerX: pos.x,
      playerZ: pos.z,
      bunkerDoorOpen: this.bunkerDoorOpen,
      bunkerDoorProgress: this.bunkerDoorProgress,
      bunkerPasswordSet: this.bunkerPassword !== null,
      bunkerPassword: this.bunkerPassword,
      keypadOpen: this.keypadOpen,
      generatorOpen: this.generatorOpen,
      fuelModalOpen: this.fuelModalOpen,
      missileTerminalOpen: this.missileTerminalOpen,
      settingsOpen: this.settingsOpen,
      settings: this.settings,
      progressPercent: this.getProgressPercent(),
      cash: Math.round(this.cash),
      uraniumKg: Number(this.uraniumKg.toFixed(1)),
      uraniumCapacity: this.getUraniumCapacity(),
      uraniumRate: this.getUraniumRate(),
      uraniumPricePerKg: URANIUM_PRICE_PER_KG,
      generatorLevel: this.generatorLevel,
      generatorUpgradeCost: this.getGeneratorUpgradeCost(),
      siloFuelLiters: Math.floor(this.siloFuelLiters),
      siloFuelCapacity: SILO_FUEL_CAPACITY,
      requiredFuelLiters: this.getRequiredFuelLiters(),
      fuelBufferLiters: Number(this.fuelBufferLiters.toFixed(1)),
      fuelBufferCapacity: this.getFuelBufferCapacity(),
      fuelGenRate: this.getFuelGenRate(),
      fuelGenLevel: this.fuelGenLevel,
      fuelGenUpgradeCost: this.getFuelGenUpgradeCost(),
      unlockedMissiles: this.unlockedMissiles,
      selectedMissileId: this.selectedMissileId,
      missilePhase: this.missileCtrl.phase,
      countdownSeconds: this.missileCtrl.countdownSeconds,
      flightProgress: this.missileCtrl.flightProgress,
      keyInserted: this.keyInserted,
      gantryRetracted: this.gantryRetracted,
      warheadArmed: this.warheadArmed,
      targetCoords: this.targetCoords,
      nearbyInteractable: near.type,
      interactPrompt: near.prompt,
      atConsoleDesk: near.atDesk,
      deskNotice: this.deskNotice,
      distanceToBunker: distToBunker,
      distanceToPad: distToPad,
      radiationLevel: this.missileCtrl.radiationLevel,
      shockwaveIncoming: this.missileCtrl.shockwaveIncoming,
      playerProtected: this.player.isInsideBunker && !this.bunkerDoorOpen,
      playerIntegrity: this.playerIntegrity,
      consoleOpen: this.consoleOpen,
      audioMuted: soundEngine.isMuted(),
      headingDeg,
      isPointerLocked: document.pointerLockElement === this.renderer.domElement,
      hasInteractedOnce: this.hasInteractedOnce,
      blastCount: this.missileCtrl.blastCount,
      lastBlastDistance: this.missileCtrl.lastBlastDistance,
    });
  }

  private emitBunkerMarker(): void {
    if (!this.onBunkerMarkerUpdate) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    if (width <= 0 || height <= 0) return;

    const pos = this.player.position;
    const distanceMeters = Math.round(
      Math.hypot(pos.x - BUNKER_ORIGIN.x, pos.z - (BUNKER_ORIGIN.z + 10)),
    );

    if (this.player.isInsideBunker || this.anyModalOpen) {
      this.onBunkerMarkerUpdate({
        visible: false,
        x: 0,
        y: 0,
        onScreen: false,
        angleDeg: 0,
        distanceMeters,
      });
      return;
    }

    this.markerCamPos
      .copy(this.markerAnchor)
      .applyMatrix4(this.camera.matrixWorldInverse);
    const isInFront = this.markerCamPos.z < -0.15;

    const padX = 56;
    const padTop = 82;
    const padBottom = 88;
    const minX = padX;
    const maxX = Math.max(padX + 1, width - padX);
    const minY = padTop;
    const maxY = Math.max(padTop + 1, height - padBottom);
    const cx = width * 0.5;
    const cy = height * 0.5;

    let sx = cx;
    let sy = cy;

    if (isInFront) {
      this.markerNdc.copy(this.markerAnchor).project(this.camera);
      sx = (this.markerNdc.x * 0.5 + 0.5) * width;
      sy = (-this.markerNdc.y * 0.5 + 0.5) * height;
      if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) {
        this.onBunkerMarkerUpdate({
          visible: true,
          x: sx,
          y: sy,
          onScreen: true,
          angleDeg: 0,
          distanceMeters,
        });
        return;
      }
    }

    let vx = isInFront ? sx - cx : this.markerCamPos.x;
    let vy = isInFront ? sy - cy : -this.markerCamPos.y;
    if (Math.hypot(vx, vy) < 1e-4) {
      vx = 0;
      vy = 1;
    }

    const tx =
      vx > 0 ? (maxX - cx) / vx : vx < 0 ? (minX - cx) / vx : Infinity;
    const ty =
      vy > 0 ? (maxY - cy) / vy : vy < 0 ? (minY - cy) / vy : Infinity;
    const t = Math.min(tx, ty);

    const finalX = cx + vx * t;
    const finalY = cy + vy * t;
    const angleDeg = (Math.atan2(vy, vx) * 180) / Math.PI;

    this.onBunkerMarkerUpdate({
      visible: true,
      x: finalX,
      y: finalY,
      onScreen: false,
      angleDeg,
      distanceMeters,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;

      const dt = Math.min(this.clock.getDelta(), 0.1);
      const elapsed = this.clock.elapsedTime;

      if (!this.contextLost) {
        // Auto-refine uranium and synthesize RP-1 fuel passively up to capacities
        const cap = this.getUraniumCapacity();
        if (this.uraniumKg < cap) {
          this.uraniumKg = Math.min(cap, this.uraniumKg + this.getUraniumRate() * dt);
        }
        const fuelCap = this.getFuelBufferCapacity();
        if (this.fuelBufferLiters < fuelCap) {
          this.fuelBufferLiters = Math.min(
            fuelCap,
            this.fuelBufferLiters + this.getFuelGenRate() * dt,
          );
        }

        // Animate blast door & umbilical retraction smoothly
        this.bunkerDoorProgress = THREE.MathUtils.damp(
          this.bunkerDoorProgress,
          this.bunkerDoorOpen ? 1 : 0,
          4.2,
          dt,
        );
        this.gantryRetractProgress = THREE.MathUtils.damp(
          this.gantryRetractProgress,
          this.gantryRetracted ? 1 : 0,
          3.4,
          dt,
        );
        this.keyTurnProgress = THREE.MathUtils.damp(
          this.keyTurnProgress,
          this.keyInserted ? 1 : 0,
          8.5,
          dt,
        );
        this.buttonPressProgress = THREE.MathUtils.damp(
          this.buttonPressProgress,
          this.buttonPressedLatch ? 1 : 0,
          14.0,
          dt,
        );

        // Update terrain craters & natural land regeneration timers
        updateCraters(dt);

        // Update player movement & collisions (walks smoothly inside deformed craters)
        this.player.update(dt, this.camera, this.world, this.anyModalOpen);

        // Keep sky dome centered on camera
        this.skyDome.position.copy(this.camera.position);

        // Update missile flight & nuclear detonation
        this.missileCtrl.update(
          dt,
          elapsed,
          this.world,
          this.player,
          this.bunkerDoorOpen,
          (dmg) => {
            this.playerIntegrity = Math.max(0, this.playerIntegrity - dmg);
          },
          (spec) => {
            this.cash += spec.bountyCash;
            this.hasEarnedCash = true;
            this.showDeskNotice(`Impact confirmed! +$${spec.bountyCash} strike bounty`);
          },
        );

        // Thermal flash temporarily boosts exposure & sunlight
        const flash = this.missileCtrl.blastFlashIntensity;
        this.renderer.toneMappingExposure = this.settings.exposure + flash * 1.35;

        const sirensActive =
          this.missileCtrl.phase === 'countdown' ||
          this.missileCtrl.phase === 'launching';
        const fuelFillRatio = this.fuelBufferLiters / Math.max(1, fuelCap);

        this.world.updateDynamic(
          elapsed,
          dt,
          this.bunkerDoorProgress,
          this.bunkerDoorOpen,
          this.gantryRetractProgress,
          this.keyTurnProgress,
          this.buttonPressProgress,
          this.keyInserted,
          this.warheadArmed,
          this.generatorLevel,
          sirensActive,
          fuelFillRatio,
        );
        this.materials.update(
          elapsed,
          flash,
          this.missileCtrl.blastOrigin,
        );

        this.renderer.render(this.scene, this.camera);
        this.emitBunkerMarker();
      }

      // Throttle HUD snapshots to ~10 Hz so React never churns every frame
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.1) {
        this.hudEmitAccum = 0;
        this.emitHudState();
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    soundEngine.stopLaunchSiren();
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    clearTimeout(this.deskNoticeTimer);

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.missileCtrl.dispose();
    this.world.dispose();
    this.materials.dispose();
    this.textures.dispose();
    this.pmremEnvTex?.dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
