import * as THREE from 'three';
import { Input } from './input';
import { Player } from './player';
import { PaperPass, AnimePass, type Post } from './post';
import type { Style } from './style';
import { Shadows } from './shadow';
import { Ambience } from './audio';
import { Memories } from './memories';
import type { Interactable, Quality, World, WorldFactory } from './types';

export interface RuntimeUI {
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  joyBase: HTMLElement;
  joyKnob: HTMLElement;
  onCount(found: number, total: number): void;
  onPrompt(label: string | null, seated: boolean): void;
  onComplete(): void;
  onPause(): void;
  onRecenter?(): void;
  /** how much the drawing's framing is widened to fit a narrow screen (1 = exact) */
  onPhotoFit?(k: number): void;
  onFps?(fps: number, dpr: number): void;
}

export class Runtime {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  input: Input;
  audio = new Ambience();
  world!: World;
  player!: Player;
  memories!: Memories;
  post!: Post;
  style: Style = 'pastel';
  shadows: Shadows | null = null;
  quality: Quality;
  isTouch: boolean;
  private dpr = 1;
  private maxDpr = 1;
  private raf = 0;
  private last = 0;
  private time = 0;
  private running = false;
  entered = false;
  private frameTimes: number[] = [];
  private perfClock = 0;
  private dprIncreases = 0;
  private near: Interactable | null = null;
  private promptKey = '';
  private completed = false;
  private fadeIn = new URLSearchParams(location.search).has('shot') ? 1 : 0;

  constructor(private ui: RuntimeUI) {
    THREE.ColorManagement.enabled = false;
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    const mem = (navigator as any).deviceMemory ?? 8;
    const cores = navigator.hardwareConcurrency ?? 8;
    this.quality = this.isTouch && (mem <= 4 || cores <= 4) ? 'low' : 'high';
    if (new URLSearchParams(location.search).get('q') === 'low') this.quality = 'low';

    this.renderer = new THREE.WebGLRenderer({
      canvas: ui.canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);

    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1600);
    this.camera.rotation.order = 'YXZ';

    this.maxDpr = Math.min(window.devicePixelRatio || 1, this.isTouch ? 2 : 2);
    this.dpr = this.isTouch ? Math.min(this.maxDpr, this.quality === 'low' ? 1.25 : 1.6) : this.maxDpr;

    this.input = new Input(ui.stage, ui.joyBase, ui.joyKnob);
    this.input.onMute = () => this.toggleMute();
    document.addEventListener('pointerlockchange', () => {
      if (!this.input.locked && this.entered && !this.isTouch) this.pause();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.audio.suspend();
        this.input.release();
      } else if (this.entered) this.audio.resume();
    });
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
  }

  build(factory: WorldFactory, style: Style) {
    this.style = style;
    this.world = factory({
      scene: this.scene,
      camera: this.camera,
      renderer: this.renderer,
      quality: this.quality,
      isTouch: this.isTouch,
      audio: this.audio,
      style,
    });
    const samples = this.quality === 'high' && !this.isTouch ? 4 : 0;
    this.post = style === 'anime' ? new AnimePass(this.renderer, samples, this.world.post) : new PaperPass(this.renderer, samples, this.world.post);
    if (this.fadeIn >= 1) this.post.fade = 1;
    this.player = new Player(this.world);
    this.player.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.memories = new Memories(this.world.memories, this.world.memoryColor);
    this.scene.add(this.memories.group);
    this.shadows?.dispose();
    this.shadows = null;
    const noShadow = new URLSearchParams(location.search).has('noshadow');
    if (style === 'anime' && this.world.shadowDir && this.quality === 'high' && !noShadow) {
      this.shadows = new Shadows(this.world.kit, this.isTouch ? 1024 : 2048, this.isTouch ? 34 : 44);
      this.shadows.collect(this.scene);
    }
    this.ui.onCount(0, this.memories.total);
    this.resize();
    // warm up shaders so the first real frame does not hitch
    this.player.update(0, this.input.frame(), this.camera);
    this.syncCamera();
    this.renderer.compile(this.scene, this.camera);
  }

  /** Swap the look of the world in place, keeping where you stand and what you found. */
  rebuild(factory: WorldFactory, style: Style) {
    const keep = {
      pos: this.player.pos.clone(),
      yaw: this.player.yaw,
      pitch: this.player.pitch,
      found: this.memories.items.map((i) => i.taken),
    };
    this.player.stand();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        for (const v of Object.values((mat as THREE.ShaderMaterial).uniforms ?? {})) {
          if ((v as THREE.IUniform).value?.isTexture) (v as THREE.IUniform).value.dispose();
        }
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        (mat.userData.depthMat as THREE.Material | undefined)?.dispose();
        mat.dispose();
      }
    });
    this.scene.clear();
    this.post.dispose();
    this.build(factory, style);
    this.player.pos.copy(keep.pos);
    this.player.pos.y = this.world.surfaceAt(keep.pos.x, keep.pos.z);
    this.player.setView(keep.yaw, keep.pitch);
    this.memories.restore(keep.found);
    this.ui.onCount(this.memories.found, this.memories.total);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.0001, (now - this.last) / 1000));
      this.last = now;
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }

  enter() {
    this.entered = true;
    this.input.enabled = true;
    this.audio.start(this.world.ambience);
    this.audio.resume();
    if (!this.isTouch) this.input.requestLock();
  }

  pause() {
    this.entered = false;
    this.input.enabled = false;
    this.input.release();
    this.ui.onPause();
  }

  toggleMute() {
    this.audio.setMuted(!this.audio.muted);
    try {
      localStorage.setItem('pw-muted', this.audio.muted ? '1' : '0');
    } catch {}
    return this.audio.muted;
  }

  recenter() {
    this.player.stand();
    this.player.reset();
    this.photo = 1;
    this.photoHold = true;
    this.applyFov();
    this.ui.onRecenter?.();
  }

  /** 1 while the camera holds the drawing's framing; eases to 0 once you move. */
  private photo = 1;
  private photoHold = true;
  private gameFov = 70;
  /** width / height of the original drawing, so narrow screens can still fit most of it */
  photoAspect = 0;
  private photoK = 1;
  private applyFov() {
    let pf = this.world?.spawn.fov;
    if (pf && this.photoK > 1) pf = (2 * Math.atan(Math.tan((pf * Math.PI) / 360) * this.photoK) * 180) / Math.PI;
    const e = this.photo * this.photo * (3 - 2 * this.photo);
    const fov = pf ? this.gameFov + (pf - this.gameFov) * e : this.gameFov;
    if (Math.abs(fov - this.camera.fov) > 1e-3) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  interact() {
    this.input.pressInteract();
  }

  private syncCamera() {
    const k = this.world.kit.uniforms;
    const fwd = k.uCamFwd.value as THREE.Vector3;
    const right = k.uCamRight.value as THREE.Vector3;
    const yaw = this.camera.rotation.y;
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    for (const o of this.world.followCamera) o.position.copy(this.camera.position);
  }

  private frame(dt: number) {
    this.time += dt;
    const t = this.time;
    const inp = this.input.frame();

    if (inp.recenter) this.recenter();

    // interactions
    if (this.entered && inp.interact) {
      if (this.player.seat) this.player.stand();
      else if (this.near) {
        if (this.near.kind === 'seat') this.player.sit(this.near);
        else this.near.onStart?.();
      }
    }

    const moveInp = this.entered ? inp : { ...inp, moveX: 0, moveY: 0, lookX: 0, lookY: 0, jump: false };
    if (this.photoHold && this.entered && (Math.abs(moveInp.moveX) + Math.abs(moveInp.moveY) > 0.05 || Math.abs(moveInp.lookX) + Math.abs(moveInp.lookY) > 1.5 || moveInp.jump || this.player.seat)) this.photoHold = false;
    if (!this.photoHold && this.photo > 0) {
      this.photo = Math.max(0, this.photo - dt / 1.4);
      this.applyFov();
    }
    this.player.update(dt, moveInp, this.camera);
    this.syncCamera();

    const feet = this.player.pos;
    this.world.kit.uniforms.uTime.value = t;
    this.world.update(t, dt, { camera: this.camera, playerPos: feet, seated: this.player.seat?.id ?? null });

    const got = this.memories.update(t, dt, this.camera, feet, this.entered && !this.player.seat);
    if (got > 0) {
      this.audio.chime();
      this.ui.onCount(this.memories.found, this.memories.total);
      if (this.memories.found === this.memories.total && !this.completed) {
        this.completed = true;
        setTimeout(() => this.ui.onComplete(), 900);
      }
    }

    // nearest interactable
    let best: Interactable | null = null;
    if (!this.player.seat && this.entered) {
      let bd = Infinity;
      for (const it of this.world.interactables) {
        if (it.available && !it.available()) continue;
        const d = Math.hypot(feet.x - it.pos.x, feet.z - it.pos.z);
        if (d < it.radius && d < bd && Math.abs(feet.y - it.pos.y) < 3) {
          bd = d;
          best = it;
        }
      }
    }
    this.near = best;
    const seated = !!this.player.seat;
    const label = seated ? this.player.seat!.leaveLabel ?? 'Stand up' : best?.label ?? null;
    const key = `${label}|${seated}`;
    if (key !== this.promptKey) {
      this.promptKey = key;
      this.ui.onPrompt(label, seated);
    }

    if (this.fadeIn < 1) {
      this.fadeIn = Math.min(1, this.fadeIn + dt * 0.8);
      this.post.fade = this.fadeIn * this.fadeIn;
    }

    if (this.post.setLight && this.world.lightDir) this.updateLight();
    if (this.shadows && this.world.shadowDir) {
      this.camera.getWorldDirection(this.fwd);
      this.lp.copy(this.camera.position).addScaledVector(this.fwd.setY(0).normalize(), this.isTouch ? 10 : 14);
      this.lp.y = feet.y;
      this.shadows.render(this.renderer, this.scene, this.lp, this.world.shadowDir);
    }
    this.post.render(this.scene, this.camera);
    this.adapt(dt);
  }

  private lp = new THREE.Vector3();
  private luv = new THREE.Vector2();
  private fwd = new THREE.Vector3();
  /** Where the sun or moon sits on screen, for light shafts and flare. */
  private updateLight() {
    const d = this.world.lightDir!;
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(this.fwd);
    const facing = this.fwd.dot(d);
    let strength = 0;
    if (facing > 0.05) {
      this.lp.copy(this.camera.position).addScaledVector(d, 100).project(this.camera);
      this.luv.set(this.lp.x * 0.5 + 0.5, this.lp.y * 0.5 + 0.5);
      const edge = Math.max(Math.abs(this.lp.x), Math.abs(this.lp.y));
      strength = THREE.MathUtils.clamp(1 - (edge - 0.75) / 0.6, 0, 1) * THREE.MathUtils.clamp((facing - 0.05) / 0.25, 0, 1);
    }
    this.post.setLight!(this.luv, strength);
  }

  /** Lower the render resolution on slow devices so movement stays smooth. */
  private adapt(dt: number) {
    this.perfClock += dt;
    if (this.perfClock < 2.5) return; // ignore start-up hitches
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    this.ui.onFps?.(1 / avg, this.dpr);
    if (avg > 1 / 45 && this.dpr > 0.7) {
      this.dpr = Math.max(0.7, this.dpr * 0.82);
      this.resize();
    } else if (avg < 1 / 57 && this.dpr < this.maxDpr && this.dprIncreases < 2 && !this.isTouch) {
      this.dprIncreases++;
      this.dpr = Math.min(this.maxDpr, this.dpr * 1.15);
      this.resize();
    }
  }

  resize() {
    const vv = window.visualViewport;
    const w = Math.round(this.ui.stage.clientWidth || vv?.width || window.innerWidth);
    const h = Math.round(this.ui.stage.clientHeight || vv?.height || window.innerHeight);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // keep a comfortable horizontal field of view on tall phone screens
    const hfov = 78 * (Math.PI / 180);
    let vfov = (2 * Math.atan(Math.tan(hfov / 2) / aspect) * 180) / Math.PI;
    vfov = THREE.MathUtils.clamp(vfov, 62, 92);
    this.gameFov = vfov;
    const k = this.photoAspect ? THREE.MathUtils.clamp(this.photoAspect / aspect, 1, 1.6) : 1;
    if (k !== this.photoK) {
      this.photoK = k;
      this.ui.onPhotoFit?.(k);
    }
    this.camera.fov = vfov;
    this.applyFov();
    this.camera.updateProjectionMatrix();
    this.post?.setSize(w, h, this.dpr);
    if (this.world) this.world.kit.uniforms.uPixelRatio.value = this.dpr * (h / 900) * 1.0 + 0.0001;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.audio.dispose();
    this.renderer.dispose();
  }
}
