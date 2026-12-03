import * as THREE from 'three';
import { NOISE, SHARED_DECL, FOG_APPLY, SHADOW } from './glsl';
import type { Rand } from './noise';

/**
 * A world's look: shared uniforms plus a GLSL chunk that declares its own
 * uniforms and defines `vec3 skyColor(vec3 dir)` and `vec3 fogColor(vec3 dir)`.
 */
export interface Kit {
  uniforms: Record<string, THREE.IUniform>;
  sky: string;
  /** preprocessor lines placed before everything else (quality switches) */
  pre: string;
}

export function makeKit(sky: string, extra: Record<string, THREE.IUniform>, fog: [number, number], low = false): Kit {
  return {
    sky,
    pre: low ? '#define FBM_OCT 3\n#define FBM3_OCT 2\n' : '',
    uniforms: {
      uTime: { value: 0 },
      uFogNear: { value: fog[0] },
      uFogFar: { value: fog[1] },
      uCamFwd: { value: new THREE.Vector3(0, 0, -1) },
      uCamRight: { value: new THREE.Vector3(1, 0, 0) },
      uPixelRatio: { value: 1 },
      uShadowMap: { value: null },
      uShadowMatrix: { value: new THREE.Matrix4() },
      uShadowOn: { value: 0 },
      uShadowTexel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) },
      uShadowTint: { value: new THREE.Color(0.5, 0.5, 0.62) },
      uShadowDir: { value: new THREE.Vector3(0, 1, 0) },
      uGDetail: { value: null },
      uLawnR: { value: 0 },
      uLawnTex: { value: null },
      uLawnRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      ...extra,
    },
  };
}

export const header = (kit: Kit) =>
  kit.pre + NOISE + SHARED_DECL + 'uniform vec3 uCamFwd; uniform vec3 uCamRight; uniform float uPixelRatio; uniform sampler2D uGDetail; uniform float uLawnR; uniform sampler2D uLawnTex; uniform vec4 uLawnRect;\n' + 'float lawnFar(vec3 wp){ if (uLawnR <= 0.0) return 1.0; float d = texture2D(uLawnTex, (wp.xz - uLawnRect.xy) / uLawnRect.zw).g; return smoothstep(uLawnR * 0.55, uLawnR * 0.95, length(wp.xz - cameraPosition.xz)) * smoothstep(0.1, 0.6, d); }\n' + kit.sky + FOG_APPLY + SHADOW;

/* ------------------------------------------------------------------ sky */

export function skyDome(kit: Kit) {
  const mat = new THREE.ShaderMaterial({
    uniforms: kit.uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: header(kit) + /* glsl */ `
      varying vec3 vDir;
      void main(){ gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0); }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.matrixAutoUpdate = true;
  return mesh;
}

/* ----------------------------------------------------------- silhouette */

export interface SilhouetteOpts {
  color: THREE.ColorRepresentation;
  map?: THREE.Texture;
  alphaTest?: number;
  sway?: number;
  swayFreq?: number;
  swayHeight?: number;
  fogMax?: number;
  side?: THREE.Side;
  grain?: number;
  /** geometry carries a per-vertex `aOrigin` (merged trees) */
  merged?: boolean;
  /** direction toward the main light (sun or moon) for the anime extras below */
  light?: THREE.Vector3;
  /** coloured edge light on surfaces facing the light */
  rim?: THREE.ColorRepresentation;
  rimPower?: number;
  /** light glowing through thin leaves when you look toward the light */
  trans?: THREE.ColorRepresentation;
  /** two-tone cel shading: colour in shadow */
  shade?: THREE.ColorRepresentation;
  /** third cel tone for surfaces facing the light */
  hi?: THREE.ColorRepresentation;
  /** use the map's red channel as painted shading, scaled between these */
  mapShade?: [number, number];
  /** horizontal bark rings along the tube length (palm trunks) */
  rings?: number;
  /** vertical bark fissures (old trees) */
  bark?: boolean;
  /** colour at the top of a card (uv.y = 1), for grass blades */
  tip?: THREE.ColorRepresentation;
  /** set false to keep this out of the shadow pass */
  shadow?: boolean;
  /** multiply by the geometry's per-vertex colour */
  vertexColors?: boolean;
  /** surface texture along the uv (bark): texture, repeat, strength */
  detail?: { tex: THREE.Texture; repeat: [number, number]; amount: number };
  /** world-space texture for rocks: scale (uses the kit's detail texture) */
  triplanar?: number;
  /** lighter colour on surfaces facing down (animal bellies) */
  under?: THREE.ColorRepresentation;
}

const SIL_VERT = /* glsl */ `
      uniform float uTime; uniform float uSway; uniform float uSwayFreq; uniform float uSwayH;
      varying vec3 vWP; varying vec2 vUv; varying vec3 vN; varying vec3 vICol;
      #ifdef MERGED_ORIGIN
      attribute vec3 aOrigin;
      #endif
      void main(){
        vUv = uv;
        vec4 wp = vec4(position, 1.0);
        vec3 nrm = normal;
        vec3 origin = vec3(0.0);
        float localY = position.y;
        #ifdef MERGED_ORIGIN
          origin = aOrigin;
          localY = position.y - aOrigin.y;
        #elif defined(USE_INSTANCING)
          wp = instanceMatrix * wp;
          nrm = mat3(instanceMatrix) * nrm;
          origin = (modelMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
        #else
          origin = (modelMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
        #endif
        vICol = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vICol = instanceColor;
        #endif
        #ifdef USE_COLOR
          vICol *= color;
        #endif
        wp = modelMatrix * wp;
        vN = normalize(mat3(modelMatrix) * nrm);
        if (uSway > 0.0) {
          float h = max(localY, 0.0) / uSwayH;
          float k = h * h;
          float ph = origin.x * 0.37 + origin.z * 0.23;
          vec2 s = vec2(sin(uTime * uSwayFreq + ph), cos(uTime * uSwayFreq * 0.77 + ph * 1.3) * 0.6);
          float gust = 0.6 + 0.4 * sin(uTime * 0.31 + origin.x * 0.04);
          wp.xz += s * uSway * k * gust;
        }
        vWP = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`;

export function silhouette(kit: Kit, o: SilhouetteOpts) {
  const uniforms = {
    ...kit.uniforms,
    uColor: { value: new THREE.Color(o.color) },
    uMap: { value: o.map ?? null },
    uAlphaTest: { value: o.alphaTest ?? 0.5 },
    uSway: { value: o.sway ?? 0 },
    uSwayFreq: { value: o.swayFreq ?? 1.1 },
    uSwayH: { value: o.swayHeight ?? 10 },
    uFogMax: { value: o.fogMax ?? 1 },
    uGrain: { value: o.grain ?? 0.04 },
    uLightDir: { value: (o.light ?? new THREE.Vector3(0, 1, 0)).clone().normalize() },
    uRimCol: { value: new THREE.Color(o.rim ?? 0) },
    uRimPow: { value: o.rimPower ?? 2.5 },
    uTransCol: { value: new THREE.Color(o.trans ?? 0) },
    uShade: { value: new THREE.Color(o.shade ?? 0) },
    uHi: { value: new THREE.Color(o.hi ?? 0) },
    uMapShade: { value: new THREE.Vector2(...(o.mapShade ?? [1, 1])) },
    uRings: { value: o.rings ?? 0 },
    uTip: { value: new THREE.Color(o.tip ?? 0) },
    uDetail: { value: o.detail?.tex ?? null },
    uDetailRep: { value: new THREE.Vector2(...(o.detail?.repeat ?? [1, 1])) },
    uDetailAmt: { value: o.detail?.amount ?? 0 },
    uTri: { value: o.triplanar ?? 0 },
    uUnder: { value: new THREE.Color(o.under ?? 0) },
  };
  const defines: Record<string, string> = {};
  if (o.map) defines.USE_ALPHA_TEX = '';
  if (o.merged) defines.MERGED_ORIGIN = '';
  if (o.rim !== undefined) defines.USE_RIM = '';
  if (o.trans !== undefined) defines.USE_TRANS = '';
  if (o.shade !== undefined) defines.USE_TOON = '';
  if (o.hi !== undefined) defines.USE_HI = '';
  if (o.mapShade) defines.USE_MAP_SHADE = '';
  if (o.rings) defines.USE_RINGS = '';
  if (o.bark) defines.USE_BARK = '';
  if (o.tip !== undefined) defines.USE_TIP = '';
  if (o.detail) defines.USE_DETAIL = '';
  if (o.triplanar) defines.USE_TRI = '';
  if (o.under !== undefined) defines.USE_UNDER = '';
  const mat = new THREE.ShaderMaterial({
    uniforms,
    defines,
    vertexColors: !!o.vertexColors,
    side: o.side ?? THREE.FrontSide,
    vertexShader: SIL_VERT,
    fragmentShader: header(kit) + /* glsl */ `
      uniform vec3 uColor; uniform sampler2D uMap; uniform float uAlphaTest; uniform float uFogMax; uniform float uGrain;
      uniform vec3 uLightDir; uniform vec3 uRimCol; uniform float uRimPow; uniform vec3 uTransCol; uniform vec3 uShade;
      uniform vec3 uHi; uniform vec2 uMapShade; uniform float uRings; uniform vec3 uTip;
      uniform sampler2D uDetail; uniform vec2 uDetailRep; uniform float uDetailAmt; uniform float uTri; uniform vec3 uUnder;
      varying vec3 vWP; varying vec2 vUv; varying vec3 vN; varying vec3 vICol;
      void main(){
        float paint = 1.0;
        #ifdef USE_ALPHA_TEX
          vec4 tx = texture2D(uMap, vUv);
          if (tx.a < uAlphaTest) discard;
          #ifdef USE_MAP_SHADE
            paint = mix(uMapShade.x, uMapShade.y, tx.r);
          #endif
        #endif
        vec3 v = normalize(vWP - cameraPosition);
        vec3 n = normalize(vN);
        if (dot(n, v) > 0.0) n = -n; // two-sided
        vec3 base = uColor;
        #ifdef USE_TIP
          base = mix(uColor, uTip, smoothstep(0.0, 1.0, vUv.y));
        #endif
        #ifdef USE_UNDER
          base = mix(base, uUnder, smoothstep(0.05, -0.45, normalize(vN).y));
        #endif
        vec3 col = base * vICol;
        float sh = shadowAt(vWP, normalize(vN));
        #ifdef USE_TOON
          float ndl = dot(n, uLightDir);
          col = mix(uShade * vICol, col, smoothstep(-0.05, 0.22, ndl) * sh);
          #ifdef USE_HI
            col = mix(col, uHi * vICol, smoothstep(0.5, 0.68, ndl) * sh);
          #endif
        #endif
        col *= paint;
        #ifdef USE_RINGS
          float ring = abs(fract(vUv.x * uRings) - 0.5) * 2.0;
          col *= 0.84 + 0.2 * smoothstep(0.15, 0.6, ring);
        #endif
        #ifdef USE_DETAIL
          float dt = texture2D(uDetail, vUv * uDetailRep).r;
          col *= mix(1.0 - uDetailAmt, 1.0 + uDetailAmt * 0.35, dt);
        #endif
        #ifdef USE_TRI
          vec3 bw = abs(normalize(vN));
          bw /= (bw.x + bw.y + bw.z);
          vec4 tx1 = texture2D(uGDetail, vWP.yz * uTri), tx2 = texture2D(uGDetail, vWP.xz * uTri), tx3 = texture2D(uGDetail, vWP.xy * uTri);
          vec4 tri = tx1 * bw.x + tx2 * bw.y + tx3 * bw.z;
          col *= (0.78 + 0.3 * tri.g) * (0.9 + 0.2 * tri.r) * (1.0 - tri.a * 0.35);
        #endif
        #ifdef USE_BARK
          float fis = vnoise(vec2(vUv.y * 26.0, vUv.x * 3.0)) * 0.65 + vnoise(vec2(vUv.y * 60.0, vUv.x * 9.0)) * 0.35;
          col *= 0.62 + 0.55 * smoothstep(0.2, 0.75, fis);
        #endif
        col += (vnoise(vWP.xy * 7.0 + vWP.z * 3.0) - 0.5) * uGrain;
        #ifdef USE_RIM
          float edge = pow(1.0 - clamp(dot(n, -v), 0.0, 1.0), uRimPow);
          col += uRimCol * edge * (0.25 + 0.75 * max(dot(n, uLightDir), 0.0) * sh);
        #endif
        #ifdef USE_TRANS
          col += uTransCol * pow(max(dot(v, uLightDir), 0.0), 8.0) * (0.35 + 0.65 * sh);
        #endif
        col = applyFog(col, vWP, uFogMax);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  if (o.shadow !== false) {
    // companion material for the shadow pass: same motion, only depth
    mat.userData.depthMat = new THREE.ShaderMaterial({
      uniforms,
      defines,
      vertexColors: !!o.vertexColors,
      side: o.map ? THREE.DoubleSide : THREE.FrontSide,
      vertexShader: SIL_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform float uAlphaTest; varying vec2 vUv;
        void main(){
          #ifdef USE_ALPHA_TEX
            if (texture2D(uMap, vUv).a < uAlphaTest) discard;
          #endif
          gl_FragColor = vec4(1.0);
        }`,
    });
  }
  return mat;
}

/* --------------------------------------------------------------- ground */

/** `body` must define `vec3 groundColor(vec3 wp, vec3 n, vec3 v)`. */
export function groundMaterial(kit: Kit, body: string, fogMax = 1, extra: Record<string, THREE.IUniform> = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...kit.uniforms, uGroundFog: { value: fogMax }, ...extra },
    vertexShader: /* glsl */ `
      varying vec3 vWP; varying vec3 vN;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: header(kit) + body + /* glsl */ `
      uniform float uGroundFog;
      varying vec3 vWP; varying vec3 vN;
      void main(){
        vec3 v = normalize(vWP - cameraPosition);
        vec3 nn = normalize(vN);
        vec3 col = groundColor(vWP, nn, v);
        float sh = shadowAt(vWP, nn);
        col = mix(col * uShadowTint, col, sh);
        col = applyFog(col, vWP, uGroundFog);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/* ---------------------------------------------------------------- water */

/** `extra` may define `vec3 waterExtra(vec3 col, vec3 wp, vec3 v)` (foam and the like). */
export function waterMaterial(kit: Kit, o: { tint: THREE.ColorRepresentation; dark: number; waveAmp: number; scale?: number; extra?: string; stroke?: number }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...kit.uniforms,
      uTint: { value: new THREE.Color(o.tint) },
      uDark: { value: o.dark },
      uWaveAmp: { value: o.waveAmp },
      uWScale: { value: o.scale ?? 1 },
      uStroke: { value: o.stroke ?? 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWP;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    defines: o.extra ? { USE_WATER_EXTRA: '' } : {},
    fragmentShader: header(kit) + (o.extra ?? '') + /* glsl */ `
      uniform vec3 uTint; uniform float uDark; uniform float uWaveAmp; uniform float uWScale; uniform float uStroke;
      varying vec3 vWP;
      void main(){
        vec3 v = normalize(vWP - cameraPosition);
        vec2 q = vWP.xz * uWScale;
        float t = uTime;
        float nx = vnoise(q * vec2(0.35, 0.12) + vec2(t * 0.25, 0.0)) + 0.5 * vnoise(q * vec2(1.3, 0.5) - vec2(0.0, t * 0.45));
        float nz = vnoise(q * vec2(0.12, 0.35) + vec2(0.0, t * 0.2)) + 0.5 * vnoise(q * vec2(0.5, 1.3) + vec2(t * 0.35, 0.0));
        vec3 n = normalize(vec3((nx - 0.75) * uWaveAmp, 1.0, (nz - 0.75) * uWaveAmp));
        vec3 r = reflect(v, n);
        r.y = max(abs(r.y), 0.003);
        vec3 col = skyColor(r);
        float az = atan(dot(v, uCamRight), dot(v, uCamFwd));
        float s = vnoise(vec2(az * 55.0, v.y * 320.0 + t * 0.15));
        col *= 1.0 + (s - 0.5) * 0.28 * uStroke;
        float fres = pow(1.0 - max(dot(-v, n), 0.0), 3.0);
        col = mix(col * uDark, col, 0.3 + 0.7 * fres) * uTint;
        #ifdef USE_WATER_EXTRA
          col = waterExtra(col, vWP, v);
        #endif
        col = applyFog(col, vWP, 1.0);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/* ---------------------------------------------------------------- stars */

export interface StarOpts {
  count: number;
  rand: Rand;
  radius?: number;
  minY?: number;
  size: [number, number];
  color?: THREE.ColorRepresentation;
  /** return false to skip a direction (e.g. inside the moon) */
  accept?: (dir: THREE.Vector3) => boolean;
  atlas: THREE.Texture;
  bigShare?: number;
  /** 'splat' = flicked paint; 'dot' = small sharp stars with glints (anime) */
  look?: 'splat' | 'dot';
}

export function stars(kit: Kit, o: StarOpts) {
  const R = o.radius ?? 420;
  const pos: number[] = [], size: number[] = [], rot: number[] = [], vari: number[] = [], tw: number[] = [];
  const d = new THREE.Vector3();
  let guard = 0;
  while (size.length < o.count && guard++ < o.count * 20) {
    const u = o.rand() * 2 - 1;
    const th = o.rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    d.set(s * Math.cos(th), u, s * Math.sin(th));
    if (d.y < (o.minY ?? 0.03)) continue;
    if (o.accept && !o.accept(d)) continue;
    pos.push(d.x * R, d.y * R, d.z * R);
    const big = o.rand() < (o.bigShare ?? 0.08);
    const sz = big ? o.size[1] * (0.6 + o.rand() * 0.4) : o.size[0] * (0.6 + o.rand() * 1.2);
    size.push(sz);
    rot.push(o.rand() * Math.PI * 2);
    vari.push(big ? Math.floor(o.rand() * 4) : o.rand() < 0.7 ? 0 : Math.floor(o.rand() * 4));
    tw.push(o.rand());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  g.setAttribute('aRot', new THREE.Float32BufferAttribute(rot, 1));
  g.setAttribute('aVar', new THREE.Float32BufferAttribute(vari, 1));
  g.setAttribute('aTw', new THREE.Float32BufferAttribute(tw, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...kit.uniforms, uTex: { value: o.atlas }, uColor: { value: new THREE.Color(o.color ?? '#f4f2ee') } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uPixelRatio;
      attribute float aSize; attribute float aRot; attribute float aVar; attribute float aTw;
      varying float vRot; varying float vVar; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.7 + 0.3 * sin(uTime * (0.8 + aTw * 2.2) + aTw * 40.0);
        float small = step(aSize, 4.0);
        gl_PointSize = aSize * uPixelRatio * mix(1.0, tw, small);
        vRot = aRot; vVar = aVar; vA = mix(1.0, tw, small);
      }`,
    defines: o.look === 'dot' ? { DOT_STARS: '' } : {},
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex; uniform vec3 uColor;
      varying float vRot; varying float vVar; varying float vA;
      void main(){
        #ifdef DOT_STARS
          vec2 p = (gl_PointCoord - 0.5) * 2.0;
          float r = length(p);
          float core = exp(-r * r * 14.0);
          float glint = vVar > 2.5 ? (exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 2.6) + exp(-abs(p.y) * 26.0) * exp(-abs(p.x) * 2.6)) * 0.8 : 0.0;
          float a = clamp(core + glint, 0.0, 1.0);
          if (a * vA < 0.02) discard;
        #else
          vec2 c = gl_PointCoord - 0.5;
          float s = sin(vRot), co = cos(vRot);
          c = mat2(co, -s, s, co) * c + 0.5;
          if (c.x < 0.0 || c.y < 0.0 || c.x > 1.0 || c.y > 1.0) discard;
          vec2 cell = vec2(mod(vVar, 2.0), floor(vVar / 2.0));
          float a = texture2D(uTex, (c + cell) * 0.5).a;
          if (a < 0.03) discard;
        #endif
        gl_FragColor = vec4(uColor, a * vA);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = -500;
  return pts;
}

/* ---------------------------------------------------- drifting particles */

export interface DriftOpts {
  count: number;
  rand: Rand;
  box: [number, number, number]; // extent around the camera
  color: THREE.ColorRepresentation;
  size: [number, number];
  fall?: number; // units per second downward (snow)
  wander?: number;
  additive?: boolean;
  glow: THREE.Texture;
  yMin?: number;
  /** keep particles glued near the terrain: pass a coarse height lookup */
  follow?: boolean;
  flicker?: number;
}

/** Particles that wrap around the camera so they are always nearby (snow, fireflies, dust). */
export function drift(kit: Kit, o: DriftOpts) {
  const pos: number[] = [], seed: number[] = [], size: number[] = [];
  for (let i = 0; i < o.count; i++) {
    pos.push(o.rand() * o.box[0], o.rand() * o.box[1], o.rand() * o.box[2]);
    seed.push(o.rand());
    size.push(o.size[0] + o.rand() * (o.size[1] - o.size[0]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...kit.uniforms,
      uTex: { value: o.glow },
      uColor: { value: new THREE.Color(o.color) },
      uBox: { value: new THREE.Vector3(...o.box) },
      uCenter: { value: new THREE.Vector3() },
      uFall: { value: o.fall ?? 0 },
      uWander: { value: o.wander ?? 0.5 },
      uFlicker: { value: o.flicker ?? 0 },
      uYBase: { value: o.yMin ?? 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uPixelRatio; uniform vec3 uBox; uniform vec3 uCenter; uniform float uFall; uniform float uWander; uniform float uFlicker; uniform float uYBase;
      attribute float aSeed; attribute float aSize;
      varying float vA;
      void main(){
        vec3 p = position;
        p.y -= uTime * uFall * (0.6 + aSeed * 0.8);
        p.x += sin(uTime * 0.5 + aSeed * 31.0) * uWander + uTime * uFall * 0.15;
        p.z += cos(uTime * 0.37 + aSeed * 17.0) * uWander;
        p.y += sin(uTime * 0.8 + aSeed * 11.0) * uWander * 0.5;
        // wrap into a box centred on the camera
        vec3 lo = uCenter - uBox * 0.5;
        p = lo + mod(p - lo, uBox);
        p.y = max(p.y, uYBase);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        gl_PointSize = aSize * uPixelRatio * 60.0 / max(dist, 0.5);
        float edge = 1.0 - smoothstep(0.35, 0.5, length((p - uCenter).xz / uBox.xz));
        float fl = mix(1.0, 0.5 + 0.5 * sin(uTime * (1.5 + aSeed * 3.0) + aSeed * 50.0), uFlicker);
        vA = edge * fl;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex; uniform vec3 uColor;
      varying float vA;
      void main(){
        float a = texture2D(uTex, gl_PointCoord).a * vA;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  return pts;
}

/* ---------------------------------------------------------------- outline */

/** Inverted-hull outline: draw back faces pushed out along their normals. */
export function outlineMaterial(color: THREE.ColorRepresentation = '#07050a', thickness = 0.014) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uThick: { value: thickness } },
    side: THREE.BackSide,
    vertexShader: /* glsl */ `
      uniform float uThick;
      void main(){
        vec3 p = position + normalize(normal) * uThick;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.0); }`,
  });
}

/** Give every mesh under `root` an outline hull. */
export function addOutlines(root: THREE.Object3D, mat: THREE.Material, minR = 0.03) {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.material === mat) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    if (m.geometry.boundingSphere!.radius * Math.max(m.scale.x, m.scale.y, m.scale.z) < minR) return; // eyes, glints
    meshes.push(m);
  });
  for (const m of meshes) {
    const hull = new THREE.Mesh(m.geometry, mat);
    hull.renderOrder = -1;
    m.add(hull);
  }
}

/* ----------------------------------------------------------------- clouds */

export interface CloudItem {
  pos: THREE.Vector3;
  w: number;
  h: number;
  cell: number;
  flip?: boolean;
  /** 0 = lit from the front, 1 = backlit (between you and the light) */
  back?: number;
  opacity?: number;
}

export interface CloudPalette {
  lit: THREE.ColorRepresentation;
  shade: THREE.ColorRepresentation;
  rim: THREE.ColorRepresentation;
  bottom: THREE.ColorRepresentation;
  backBody: THREE.ColorRepresentation;
  backRim: THREE.ColorRepresentation;
}

/** Painted cumulus billboards from the cloud atlas, one draw call. */
export function cloudLayer(kit: Kit, atlas: THREE.Texture, items: CloudItem[], pal: CloudPalette, fogMax = 0) {
  const base = new THREE.PlaneGeometry(1, 1);
  base.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('uv', base.attributes.uv);
  const pos: number[] = [], size: number[] = [], cell: number[] = [], misc: number[] = [];
  for (const it of items) {
    pos.push(it.pos.x, it.pos.y, it.pos.z);
    size.push(it.w, it.h);
    cell.push((it.cell % 2) * 0.5, Math.floor(it.cell / 2) === 0 ? 0.5 : 0.0);
    misc.push(it.flip ? 1 : 0, it.back ?? 0, it.opacity ?? 1);
  }
  g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(size), 2));
  g.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(cell), 2));
  g.setAttribute('aMisc', new THREE.InstancedBufferAttribute(new Float32Array(misc), 3));
  g.instanceCount = items.length;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...kit.uniforms,
      uTex: { value: atlas },
      uLit: { value: new THREE.Color(pal.lit) },
      uShadeC: { value: new THREE.Color(pal.shade) },
      uRim: { value: new THREE.Color(pal.rim) },
      uBottom: { value: new THREE.Color(pal.bottom) },
      uBackBody: { value: new THREE.Color(pal.backBody) },
      uBackRim: { value: new THREE.Color(pal.backRim) },
      uCloudFog: { value: fogMax },
    },
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      attribute vec3 aPos; attribute vec2 aSize; attribute vec2 aCell; attribute vec3 aMisc;
      varying vec2 vUv; varying vec3 vMisc; varying vec3 vWP; varying float vLocal;
      void main(){
        vLocal = uv.y;
        vec3 c = (modelMatrix * vec4(aPos, 1.0)).xyz;
        vec3 toCam = cameraPosition - c;
        toCam.y = 0.0;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), normalize(toCam + vec3(1e-4, 0.0, 0.0))));
        vec3 wp = c + right * position.x * aSize.x + vec3(0.0, 1.0, 0.0) * position.y * aSize.y;
        float u = aMisc.x > 0.5 ? 1.0 - uv.x : uv.x;
        vUv = aCell + vec2(u, uv.y) * 0.5;
        vMisc = aMisc;
        vWP = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: header(kit) + /* glsl */ `
      uniform sampler2D uTex; uniform vec3 uLit; uniform vec3 uShadeC; uniform vec3 uRim; uniform vec3 uBottom;
      uniform vec3 uBackBody; uniform vec3 uBackRim; uniform float uCloudFog;
      varying vec2 vUv; varying vec3 vMisc; varying vec3 vWP; varying float vLocal;
      void main(){
        vec4 t = texture2D(uTex, vUv);
        if (t.a < 0.004) discard;
        vec3 d = t.rgb / max(t.a, 0.004);
        float bottom = smoothstep(0.42, 0.12, vLocal);
        vec3 front = mix(uShadeC, uLit, d.r) + uRim * d.g * 0.6 + uRim * d.b * 0.12;
        vec3 back = uBackBody * (0.82 + 0.18 * d.r) + uBackRim * (d.b * 0.95 + d.g * 0.55);
        vec3 col = mix(front, back, vMisc.y);
        col = mix(col, uBottom, bottom * 0.5 * (1.0 - vMisc.y * 0.5));
        if (uCloudFog > 0.0) col = applyFog(col, vWP, uCloudFog);
        float a = t.a * vMisc.z;
        gl_FragColor = vec4(col * a, a);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -400;
  return mesh;
}
