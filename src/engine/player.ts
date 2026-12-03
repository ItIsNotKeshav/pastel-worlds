import * as THREE from 'three';
import type { InputFrame } from './input';
import type { Interactable, World } from './types';

const EYE = 1.62;
const WALK = 4.2;
const RUN = 7.6;
const GRAVITY = 22;
const JUMP_V = 6.8;

export class Player {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  private yawT = 0;
  private pitchT = 0;
  onGround = true;
  private bob = 0;
  private bobAmt = 0;
  private land = 0;
  seat: Interactable | null = null;
  private seatT = 0;
  private seatBlend = 0;
  private seatFrom = new THREE.Vector3();
  private seatEye = new THREE.Vector3();
  reducedMotion = false;

  constructor(private world: World) {
    this.reset();
  }

  reset() {
    const s = this.world.spawn;
    this.pos.set(s.x, this.world.surfaceAt(s.x, s.z), s.z);
    this.vel.set(0, 0, 0);
    const portrait = window.innerWidth / Math.max(1, window.innerHeight) < 0.8;
    const view = portrait && this.world.spawnPortrait && !s.fov ? this.world.spawnPortrait : s;
    this.yaw = this.yawT = view.yaw;
    this.pitch = this.pitchT = view.pitch;
    this.onGround = true;
    this.seat = null;
  }

  setView(yaw: number, pitch: number) {
    this.yaw = this.yawT = yaw;
    this.pitch = this.pitchT = pitch;
  }

  sit(it: Interactable) {
    this.seat = it;
    this.seatT = 0;
    this.seatBlend = 0;
    this.seatFrom.copy(this.pos).y += EYE;
    if (it.seatYaw !== undefined) this.yawT = it.seatYaw;
    if (it.seatPitch !== undefined) this.pitchT = it.seatPitch;
    this.vel.set(0, 0, 0);
    it.onStart?.();
  }

  stand() {
    const it = this.seat;
    if (!it) return;
    this.seat = null;
    if (it.exit) {
      this.pos.set(it.exit.x, this.world.surfaceAt(it.exit.x, it.exit.z), it.exit.z);
    }
    this.onGround = true;
    it.onEnd?.();
  }

  private blocked(x: number, z: number, fromY: number) {
    const w = this.world;
    const b = w.bounds;
    if ((x - b.x) ** 2 + (z - b.z) ** 2 > b.r * b.r) return true;
    if (w.walkable && !w.walkable(x, z)) return true;
    for (const c of w.colliders) {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < c.r * c.r) return true;
    }
    // refuse steps that are too tall to walk up
    const h = w.surfaceAt(x, z);
    if (this.onGround && h - fromY > 0.55) return true;
    return false;
  }

  update(dt: number, inp: InputFrame, camera: THREE.PerspectiveCamera) {
    // look
    this.yawT -= inp.lookX;
    this.pitchT -= inp.lookY;
    this.pitchT = THREE.MathUtils.clamp(this.pitchT, -1.4, 1.4);
    const rate = inp.touchLook ? 22 : 34;
    const k = 1 - Math.exp(-dt * rate);
    this.yaw += (this.yawT - this.yaw) * k;
    this.pitch += (this.pitchT - this.pitch) * k;

    if (this.seat) {
      this.seatT += dt;
      this.seatBlend = Math.min(1, this.seatBlend + dt * 1.6);
      this.seat.seat!(this.seatT, this.seatEye);
      const e = this.seatBlend * this.seatBlend * (3 - 2 * this.seatBlend);
      camera.position.lerpVectors(this.seatFrom, this.seatEye, e);
      camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      if (Math.hypot(inp.moveX, inp.moveY) > 0.5 && this.seatBlend >= 1) this.stand();
      return;
    }

    // move
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const fx = -sin, fz = -cos; // forward
    const rx = cos, rz = -sin; // right
    const speed = inp.sprint ? RUN : WALK;
    const tx = (fx * inp.moveY + rx * inp.moveX) * speed;
    const tz = (fz * inp.moveY + rz * inp.moveX) * speed;
    const acc = 1 - Math.exp(-dt * (this.onGround ? 11 : 2.5));
    this.vel.x += (tx - this.vel.x) * acc;
    this.vel.z += (tz - this.vel.z) * acc;

    const nx = this.pos.x + this.vel.x * dt;
    const nz = this.pos.z + this.vel.z * dt;
    if (!this.blocked(nx, nz, this.pos.y)) {
      this.pos.x = nx;
      this.pos.z = nz;
    } else if (!this.blocked(nx, this.pos.z, this.pos.y)) {
      this.pos.x = nx;
      this.vel.z *= 0.5;
    } else if (!this.blocked(this.pos.x, nz, this.pos.y)) {
      this.pos.z = nz;
      this.vel.x *= 0.5;
    } else {
      this.vel.x *= 0.2;
      this.vel.z *= 0.2;
    }

    // vertical
    const ground = this.world.surfaceAt(this.pos.x, this.pos.z);
    if (this.onGround) {
      if (inp.jump) {
        this.vel.y = JUMP_V;
        this.onGround = false;
      } else if (this.pos.y - ground > 0.45) {
        this.onGround = false; // walked off a ledge
        this.vel.y = 0;
      } else {
        this.pos.y = ground;
        this.vel.y = 0;
      }
    }
    if (!this.onGround) {
      this.vel.y -= GRAVITY * dt;
      this.pos.y += this.vel.y * dt;
      if (this.pos.y <= ground) {
        this.land = Math.min(1, -this.vel.y / 14);
        this.pos.y = ground;
        this.vel.y = 0;
        this.onGround = true;
      }
    }

    // head bob and landing dip
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const moving = this.onGround && hs > 0.4;
    this.bobAmt += ((moving ? Math.min(1, hs / RUN) : 0) - this.bobAmt) * (1 - Math.exp(-dt * 8));
    this.bob += dt * (5 + hs * 1.2);
    this.land += (0 - this.land) * (1 - Math.exp(-dt * 7));
    const bobY = this.reducedMotion ? 0 : Math.sin(this.bob * 2) * 0.045 * this.bobAmt - this.land * 0.18;
    const roll = this.reducedMotion ? 0 : Math.sin(this.bob) * 0.006 * this.bobAmt;

    camera.position.set(this.pos.x, this.pos.y + EYE + bobY, this.pos.z);
    camera.rotation.set(this.pitch, this.yaw, roll, 'YXZ');
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }
}
