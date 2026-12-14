import * as THREE from 'three';
import {
  BUNKER_ORIGIN,
  PAD_ORIGIN,
  PLAYER_SPAWN,
  WATER_LEVEL,
  WORLD_SIZE,
} from './noise';
import { deformedGroundHeightAt } from './terrainDeform';
import { AABB, WorldHandles } from './worldBuilder';
import { soundEngine } from './audio';

export interface JoystickInput {
  x: number; // -1 left .. +1 right
  y: number; // -1 backward .. +1 forward
  sprint: boolean;
}

const EYE_HEIGHT = 1.72;
const PLAYER_RADIUS = 0.45;
const WALK_SPEED = 7.2;
const SPRINT_SPEED = 11.4;
const GRAVITY = 22.0;
const JUMP_VEL = 7.8;

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _moveDir = new THREE.Vector3();

export class PlayerController {
  public position = new THREE.Vector3(PLAYER_SPAWN.x, PLAYER_SPAWN.y + 0.1, PLAYER_SPAWN.z);
  public velocity = new THREE.Vector3();
  public yaw = 0.15; // Facing slightly toward the valley/bunker/pad
  public pitch = -0.04;
  public grounded = true;
  public isInsideBunker = false;
  public isOnLaunchPad = false;
  public isInWater = false;

  private keys: Record<string, boolean> = {};
  private joystick: JoystickInput = { x: 0, y: 0, sprint: false };
  private bobTimer = 0;
  private shakeIntensity = 0;
  public sensitivityScale = 1.0;
  public invertY = false;
  public headBobEnabled = true;

  public resetToSpawn(): void {
    this.position.set(PLAYER_SPAWN.x, PLAYER_SPAWN.y + 0.1, PLAYER_SPAWN.z);
    this.velocity.set(0, 0, 0);
    this.yaw = 0.15;
    this.pitch = -0.04;
    this.grounded = true;
    this.bobTimer = 0;
    this.shakeIntensity = 0;
  }

  public setJoystick(input: JoystickInput): void {
    this.joystick.x = input.x;
    this.joystick.y = input.y;
    this.joystick.sprint = input.sprint;
  }

  public setKey(code: string, down: boolean): void {
    this.keys[code] = down;
  }

  public clearKeys(): void {
    this.keys = {};
  }

  public addLookDelta(dx: number, dy: number, sensitivity = 0.0026): void {
    const eff = sensitivity * this.sensitivityScale;
    const ySign = this.invertY ? -1 : 1;
    this.yaw -= dx * eff;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - dy * eff * ySign,
      -Math.PI * 0.46,
      Math.PI * 0.46,
    );
  }

  public jump(): void {
    if (this.grounded) {
      this.velocity.y = JUMP_VEL;
      this.grounded = false;
    }
  }

  public addCameraShake(amount: number): void {
    this.shakeIntensity = Math.min(1.6, Math.max(this.shakeIntensity, amount));
  }

  public applyShockwavePush(origin: THREE.Vector3, strength: number): void {
    const dx = this.position.x - origin.x;
    const dz = this.position.z - origin.z;
    const len = Math.hypot(dx, dz) || 1;
    this.velocity.x += (dx / len) * strength;
    this.velocity.z += (dz / len) * strength;
    this.velocity.y += Math.min(6, strength * 0.35);
    this.grounded = false;
  }

  private getWalkableFloorAt(x: number, z: number): number {
    // Check bunker interior & entrance apron slab (strictly flat)
    const blx = x - BUNKER_ORIGIN.x;
    const blz = z - BUNKER_ORIGIN.z;
    if (blx > -9.4 && blx < 9.4 && blz > -9.8 && blz < 16.2) {
      return BUNKER_ORIGIN.y;
    }

    // Check launch pad concrete apron & SW walk-up ramp
    const plx = x - PAD_ORIGIN.x;
    const plz = z - PAD_ORIGIN.z;
    if (Math.abs(plx) <= 10.0 && Math.abs(plz) <= 10.0) {
      // Flame pit depression in very center
      if (Math.abs(plx) < 2.8 && Math.abs(plz) < 2.8) {
        return PAD_ORIGIN.y + 0.96;
      }
      return PAD_ORIGIN.y + 0.82;
    }
    // Ramp on SW side: plx in [-10.25, -4.75], plz in [9.0, 15.5]
    if (plx >= -10.3 && plx <= -4.7 && plz >= 9.0 && plz <= 15.5) {
      const t = 1 - THREE.MathUtils.clamp((plz - 9.0) / 6.5, 0, 1);
      return PAD_ORIGIN.y + t * 0.82;
    }

    return deformedGroundHeightAt(x, z);
  }

  private resolveAABB(box: AABB): void {
    if (
      box.maxY !== undefined &&
      this.position.y > box.maxY - 0.15
    ) {
      return;
    }
    if (
      box.minY !== undefined &&
      this.position.y + EYE_HEIGHT < box.minY
    ) {
      return;
    }

    const closestX = THREE.MathUtils.clamp(this.position.x, box.minX, box.maxX);
    const closestZ = THREE.MathUtils.clamp(this.position.z, box.minZ, box.maxZ);
    const dx = this.position.x - closestX;
    const dz = this.position.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < PLAYER_RADIUS * PLAYER_RADIUS) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const push = PLAYER_RADIUS - dist;
        this.position.x += (dx / dist) * push;
        this.position.z += (dz / dist) * push;
      } else {
        // Inside box center: push out nearest edge
        const leftPen = Math.abs(this.position.x - box.minX);
        const rightPen = Math.abs(box.maxX - this.position.x);
        const topPen = Math.abs(this.position.z - box.minZ);
        const botPen = Math.abs(box.maxZ - this.position.z);
        const m = Math.min(leftPen, rightPen, topPen, botPen);
        if (m === leftPen) this.position.x = box.minX - PLAYER_RADIUS;
        else if (m === rightPen) this.position.x = box.maxX + PLAYER_RADIUS;
        else if (m === topPen) this.position.z = box.minZ - PLAYER_RADIUS;
        else this.position.z = box.maxZ + PLAYER_RADIUS;
      }
    }
  }

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    world: WorldHandles,
    controlsLockedOut: boolean,
  ): void {
    const safeDt = Math.min(dt, 0.05);

    // Combine keyboard + virtual joystick inputs
    let inputX = this.joystick.x;
    let inputY = this.joystick.y;

    if (!controlsLockedOut) {
      if (this.keys['KeyW'] || this.keys['ArrowUp']) inputY += 1;
      if (this.keys['KeyS'] || this.keys['ArrowDown']) inputY -= 1;
      if (this.keys['KeyD'] || this.keys['ArrowRight']) inputX += 1;
      if (this.keys['KeyA'] || this.keys['ArrowLeft']) inputX -= 1;
      if (this.keys['Space']) this.jump();
    } else {
      inputX = 0;
      inputY = 0;
    }

    const mag = Math.hypot(inputX, inputY);
    if (mag > 1) {
      inputX /= mag;
      inputY /= mag;
    }

    const sprinting =
      this.joystick.sprint || Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']);
    const speed = sprinting ? SPRINT_SPEED : WALK_SPEED;

    _forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    _moveDir
      .set(0, 0, 0)
      .addScaledVector(_forward, inputY)
      .addScaledVector(_right, inputX);

    const targetVx = _moveDir.x * speed;
    const targetVz = _moveDir.z * speed;

    const accel = this.grounded ? 14.0 : 5.0;
    this.velocity.x = THREE.MathUtils.damp(this.velocity.x, targetVx, accel, safeDt);
    this.velocity.z = THREE.MathUtils.damp(this.velocity.z, targetVz, accel, safeDt);

    // Gravity
    this.velocity.y -= GRAVITY * safeDt;

    // Integrate position
    this.position.x += this.velocity.x * safeDt;
    this.position.z += this.velocity.z * safeDt;
    this.position.y += this.velocity.y * safeDt;

    // World bounds (natural mountain perimeter)
    const bound = WORLD_SIZE * 0.42;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -bound, bound);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -bound, bound);

    // Collisions against Bunker walls, closed door, and Launch Pad structures
    for (let i = 0; i < world.staticColliders.length; i++) {
      this.resolveAABB(world.staticColliders[i]);
    }
    this.resolveAABB(world.doorCollider);

    // Collisions against nearby Tree Trunks
    for (let i = 0; i < world.treeColliders.length; i++) {
      const tc = world.treeColliders[i];
      if (tc.radius <= 0.05) continue;
      const dx = this.position.x - tc.x;
      const dz = this.position.z - tc.z;
      const minDist = PLAYER_RADIUS + tc.radius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const push = minDist - d;
        this.position.x += (dx / d) * push;
        this.position.z += (dz / d) * push;
      }
    }

    // Ground & floor resolution
    const floorY = this.getWalkableFloorAt(this.position.x, this.position.z);
    if (this.position.y <= floorY) {
      this.position.y = floorY;
      this.velocity.y = 0;
      this.grounded = true;
    } else if (this.position.y - floorY > 0.12) {
      this.grounded = false;
    }

    // Location flags & footstep audio
    this.isInsideBunker = world.collidersCheckInsideBunker(
      this.position.x,
      this.position.y,
      this.position.z,
    );
    const plx = Math.abs(this.position.x - PAD_ORIGIN.x);
    const plz = Math.abs(this.position.z - PAD_ORIGIN.z);
    this.isOnLaunchPad = plx <= 10.2 && plz <= 10.2;
    this.isInWater = !this.isInsideBunker && this.position.y < WATER_LEVEL + 0.15;

    soundEngine.setIndoorAttenuation(this.isInsideBunker);

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && horizSpeed > 1.2) {
      this.bobTimer += safeDt * (sprinting ? 12.5 : 8.5);
      soundEngine.playFootstep(
        this.isInsideBunker || this.isOnLaunchPad
          ? 'concrete'
          : this.isInWater
            ? 'water'
            : 'grass',
      );
    } else {
      this.bobTimer = 0;
    }

    // Apply camera transform + subtle head-bob + shockwave camera shake
    const bobOffset =
      this.headBobEnabled && this.grounded && horizSpeed > 1.2
        ? Math.sin(this.bobTimer) * 0.045
        : 0;
    this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 3.2, safeDt);
    const shakeX = (Math.random() - 0.5) * this.shakeIntensity * 0.35;
    const shakeY = (Math.random() - 0.5) * this.shakeIntensity * 0.35;

    camera.position.set(
      this.position.x + shakeX,
      this.position.y + EYE_HEIGHT + bobOffset + shakeY,
      this.position.z,
    );
    camera.rotation.order = 'YXZ';
    camera.rotation.y = this.yaw;
    camera.rotation.x = this.pitch;
  }
}
