import * as THREE from 'three';
import { paperTexture } from './textures';

/**
 * Final pass: renders the scene to a target, then draws it through a sheet of
 * paper. A fixed screen-space warp roughens every edge like pastel on tooth,
 * and the paper grain shows through in the lightest pits.
 */
export class PaperPass {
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
