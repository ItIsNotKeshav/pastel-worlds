import * as THREE from 'three';
import { paperTexture } from './textures';

/**
 * Final pass: renders the scene to a target, then draws it through a sheet of
 * paper. A fixed screen-space warp roughens every edge like pastel on tooth,
 * and the paper grain shows through in the lightest pits.
 */
export class PaperPass implements Post {
  target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  enabled = true;

  constructor(private renderer: THREE.WebGLRenderer, samples: number, cfg: { warp: number; grain: number; vignette: number }) {
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      samples,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.target.texture.colorSpace = THREE.NoColorSpace;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.target.texture },
        tPaper: { value: paperTexture(256) },
        uRes: { value: new THREE.Vector2(4, 4) },
        uDpr: { value: 1 },
        uWarp: { value: cfg.warp },
        uGrain: { value: cfg.grain },
        uVignette: { value: cfg.vignette },
        uFade: { value: 1 },
        uFadeColor: { value: new THREE.Color(0, 0, 0) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene; uniform sampler2D tPaper;
        uniform vec2 uRes; uniform float uDpr; uniform float uWarp; uniform float uGrain; uniform float uVignette;
        uniform float uFade; uniform vec3 uFadeColor;
        varying vec2 vUv;
        void main(){
          vec2 px = gl_FragCoord.xy / uDpr;           // CSS pixels, so the paper looks the same on every screen
          vec4 p = texture2D(tPaper, px / 300.0);
          vec4 p2 = texture2D(tPaper, px / 90.0 + 0.37);
          vec2 warp = (vec2(p.r, p.g) - 0.5) * 2.0 + (vec2(p2.r, p2.g) - 0.5) * 0.8;
          vec2 uv = vUv + warp * uWarp * uDpr / uRes;
          vec3 c = texture2D(tScene, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
          // paper tooth catches less pigment: lighten the pits a little
          float tooth = texture2D(tPaper, px / 24.0).b;
          float pit = smoothstep(0.62, 0.9, tooth) * uGrain;
          c = mix(c, c * 0.82 + 0.16, pit);
          // fibres and uneven pressure
          float fib = texture2D(tPaper, px / 140.0 + 0.11).a;
          c *= 1.0 + (fib - 0.5) * 0.09 * uGrain;
          // vignette
          vec2 q = vUv - 0.5;
          q.x *= uRes.x / uRes.y;
          float vig = smoothstep(1.05, 0.25, length(q));
          c *= mix(1.0 - uVignette, 1.0, vig);
          c = mix(uFadeColor, c, uFade);
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    const mesh = new THREE.Mesh(tri, this.mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  setSize(w: number, h: number, dpr: number) {
    const W = Math.max(1, Math.floor(w * dpr));
    const H = Math.max(1, Math.floor(h * dpr));
    this.target.setSize(W, H);
    this.mat.uniforms.uRes.value.set(W, H);
    this.mat.uniforms.uDpr.value = dpr;
  }

  get fade() {
    return this.mat.uniforms.uFade.value;
  }
  set fade(v: number) {
    this.mat.uniforms.uFade.value = v;
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer;
    if (!this.enabled) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.render(this.scene, this.cam);
  }

  dispose() {
    this.target.dispose();
    this.mat.dispose();
  }
}

export interface Post {
  setSize(w: number, h: number, dpr: number): void;
  setLight?(uv: THREE.Vector2, strength: number): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  fade: number;
  dispose(): void;
}

const FS_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * Anime pass: soft two-level bloom so moons, suns, stars and glowing things
 * bleed light the way painted backgrounds do, plus a light grade and vignette.
 */
export class AnimePass implements Post {
  private target: THREE.WebGLRenderTarget;
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private c: THREE.WebGLRenderTarget;
  private d: THREE.WebGLRenderTarget;
  private e: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private rays: THREE.ShaderMaterial;
  private bright: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private comp: THREE.ShaderMaterial;
  private _fade = 1;

  constructor(
    private renderer: THREE.WebGLRenderer,
    samples: number,
    cfg: { vignette: number; bloom?: number; threshold?: number; saturation?: number; rays?: number; flare?: number; lightColor?: THREE.ColorRepresentation },
  ) {
    const opts = { type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.target = new THREE.WebGLRenderTarget(4, 4, { samples, type: THREE.UnsignedByteType, depthBuffer: true, stencilBuffer: false });
    this.a = new THREE.WebGLRenderTarget(4, 4, opts);
    this.b = new THREE.WebGLRenderTarget(4, 4, opts);
    this.c = new THREE.WebGLRenderTarget(4, 4, opts);
    this.d = new THREE.WebGLRenderTarget(4, 4, opts);
    this.e = new THREE.WebGLRenderTarget(4, 4, opts);
    [this.target, this.a, this.b, this.c, this.d, this.e].forEach((t) => (t.texture.colorSpace = THREE.NoColorSpace));
    this.rays = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uL: { value: new THREE.Vector2(0.5, 0.5) } },
      vertexShader: FS_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tSrc; uniform vec2 uL; varying vec2 vUv;
        void main(){
          vec2 d = (vUv - uL) * (0.92 / 36.0);
          vec2 uv = vUv;
          float w = 1.0;
          vec3 acc = vec3(0.0);
          for (int i = 0; i < 36; i++) {
            uv -= d;
            acc += texture2D(tSrc, uv).rgb * w;
            w *= 0.955;
          }
          gl_FragColor = vec4(acc / 13.0, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });

    this.bright = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: cfg.threshold ?? 0.68 } },
      vertexShader: FS_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold; varying vec2 vUv;
        void main(){
          vec3 s = texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
                 + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
          s *= 0.25;
          float l = max(s.r, max(s.g, s.b));
          float k = smoothstep(uThreshold, uThreshold + 0.25, l);
          gl_FragColor = vec4(s * k, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.blur = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
      vertexShader: FS_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tSrc, vUv).rgb * 0.2270;
          c += (texture2D(tSrc, vUv + uDir * 1.3846).rgb + texture2D(tSrc, vUv - uDir * 1.3846).rgb) * 0.3162;
          c += (texture2D(tSrc, vUv + uDir * 3.2308).rgb + texture2D(tSrc, vUv - uDir * 3.2308).rgb) * 0.0703;
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.comp = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.target.texture },
        tA: { value: this.a.texture },
        tC: { value: this.c.texture },
        tE: { value: this.e.texture },
        uL: { value: new THREE.Vector2(0.5, 0.5) },
        uLS: { value: 0 },
        uLCol: { value: new THREE.Color(cfg.lightColor ?? '#ffd8a0') },
        uRays: { value: cfg.rays ?? 0 },
        uFlare: { value: cfg.flare ?? 0 },
        uRes: { value: new THREE.Vector2(4, 4) },
        uBloom: { value: cfg.bloom ?? 0.9 },
        uSat: { value: cfg.saturation ?? 1.08 },
        uVignette: { value: cfg.vignette },
        uFade: { value: 1 },
        uTime: { value: 0 },
      },
      vertexShader: FS_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene; uniform sampler2D tA; uniform sampler2D tC; uniform sampler2D tE;
        uniform vec2 uL; uniform float uLS; uniform vec3 uLCol; uniform float uRays; uniform float uFlare;
        uniform vec2 uRes; uniform float uBloom; uniform float uSat; uniform float uVignette; uniform float uFade; uniform float uTime;
        varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          vec3 c = texture2D(tScene, vUv).rgb;
          vec3 g = texture2D(tA, vUv).rgb * 0.55 + texture2D(tC, vUv).rgb * 0.75;
          c += g * uBloom;
          if (uLS > 0.001) {
            float asp = uRes.x / uRes.y;
            // light shafts through gaps in the trees
            c += texture2D(tE, vUv).rgb * uLCol * uRays * uLS;
            // lens ghosts and a soft horizontal streak, dimmed when the light is hidden
            vec3 lp = texture2D(tA, uL).rgb;
            float vis = clamp(max(lp.r, max(lp.g, lp.b)) * 2.2, 0.0, 1.0) * uLS * uFlare;
            if (vis > 0.001) {
              vec2 toC = vec2(0.5) - uL;
              vec3 fl = vec3(0.0);
              for (int k = 0; k < 4; k++) {
                float fk = float(k);
                float t = 0.45 + fk * 0.42;
                vec2 gp = uL + toC * 2.0 * t;
                float r = 0.025 + fk * 0.018 + (k == 2 ? 0.05 : 0.0);
                float dd = length((vUv - gp) * vec2(asp, 1.0));
                float disc = smoothstep(r, r * 0.55, dd) * (k == 2 ? 0.35 : 1.0) + smoothstep(r * 1.02, r * 0.9, dd) * smoothstep(r * 0.8, r * 0.95, dd) * 0.6;
                vec3 tint = k == 0 ? vec3(1.0, 0.75, 0.5) : k == 1 ? vec3(0.55, 0.85, 1.0) : k == 2 ? vec3(0.9, 0.6, 1.0) : vec3(0.6, 1.0, 0.75);
                fl += disc * tint * 0.07;
              }
              float streak = exp(-abs(vUv.y - uL.y) * 90.0) * exp(-abs((vUv.x - uL.x) * asp) * 1.6) * 0.22;
              c += (fl + streak * uLCol) * vis;
            }
          }
          // gentle shoulder on the brightest channel, so hues do not shift as they clip
          float m = max(c.r, max(c.g, c.b));
          c *= (m / (1.0 + max(m - 0.9, 0.0) * 1.2)) / max(m, 1e-4);
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          c = mix(vec3(l), c, uSat);
          vec2 q = vUv - 0.5;
          q.x *= uRes.x / uRes.y;
          c *= mix(1.0 - uVignette, 1.0, smoothstep(1.1, 0.3, length(q)));
          c += (h(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.012;
          gl_FragColor = vec4(clamp(c, 0.0, 1.0) * uFade, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(tri, this.comp);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  setLight(uv: THREE.Vector2, strength: number) {
    this.comp.uniforms.uL.value.copy(uv);
    this.rays.uniforms.uL.value.copy(uv);
    this.comp.uniforms.uLS.value = strength;
  }

  setSize(w: number, h: number, dpr: number) {
    const W = Math.max(1, Math.floor(w * dpr));
    const H = Math.max(1, Math.floor(h * dpr));
    this.target.setSize(W, H);
    const qw = Math.max(1, Math.floor(W / 4)), qh = Math.max(1, Math.floor(H / 4));
    this.a.setSize(qw, qh);
    this.b.setSize(qw, qh);
    this.e.setSize(Math.max(1, Math.floor(W / 6)), Math.max(1, Math.floor(H / 6)));
    const ew = Math.max(1, Math.floor(W / 10)), eh = Math.max(1, Math.floor(H / 10));
    this.c.setSize(ew, eh);
    this.d.setSize(ew, eh);
    this.comp.uniforms.uRes.value.set(W, H);
  }

  get fade() {
    return this._fade;
  }
  set fade(v: number) {
    this._fade = v;
    this.comp.uniforms.uFade.value = v;
  }

  private pass(mat: THREE.ShaderMaterial, out: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(out);
    this.renderer.render(this.scene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    // bright pass, quarter resolution
    this.bright.uniforms.tSrc.value = this.target.texture;
    this.bright.uniforms.uTexel.value.set(1 / this.target.width, 1 / this.target.height);
    this.pass(this.bright, this.a);
    if (this.comp.uniforms.uLS.value > 0.001 && this.comp.uniforms.uRays.value > 0) {
      this.rays.uniforms.tSrc.value = this.a.texture;
      this.pass(this.rays, this.e);
    }
    this.blur.uniforms.tSrc.value = this.a.texture;
    this.blur.uniforms.uDir.value.set(1 / this.a.width, 0);
    this.pass(this.blur, this.b);
    this.blur.uniforms.tSrc.value = this.b.texture;
    this.blur.uniforms.uDir.value.set(0, 1 / this.a.height);
    this.pass(this.blur, this.a);
    // wide glow at a tenth
    this.blur.uniforms.tSrc.value = this.a.texture;
    this.blur.uniforms.uDir.value.set(1.5 / this.c.width, 0);
    this.pass(this.blur, this.d);
    this.blur.uniforms.tSrc.value = this.d.texture;
    this.blur.uniforms.uDir.value.set(0, 1.5 / this.c.height);
    this.pass(this.blur, this.c);
    this.comp.uniforms.uTime.value += 0.016;
    this.pass(this.comp, null);
  }

  dispose() {
    [this.target, this.a, this.b, this.c, this.d, this.e].forEach((t) => t.dispose());
    this.rays.dispose();
    this.bright.dispose();
    this.blur.dispose();
    this.comp.dispose();
  }
}
