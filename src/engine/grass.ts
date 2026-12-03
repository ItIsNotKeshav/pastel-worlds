import * as THREE from 'three';
import { header, type Kit } from './materials';
import { rng } from './noise';

/**
 * Height of the actual terrain mesh (PlaneGeometry triangles), so things
 * placed on it sit exactly on the rendered surface.
 */
export function meshHeight(heightAt: (x: number, z: number) => number, size: number, segs: number, cx = 0, cz = 0) {
  const n = segs + 1;
  const h = new Float32Array(n * n);
  const x0 = cx - size / 2, z0 = cz - size / 2, step = size / segs;
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) h[iz * n + ix] = heightAt(x0 + ix * step, z0 + iz * step);
  return (x: number, z: number) => {
    const gx = (x - x0) / step, gz = (z - z0) / step;
    const ix = Math.min(segs - 1, Math.max(0, Math.floor(gx))), iz = Math.min(segs - 1, Math.max(0, Math.floor(gz)));
    const fx = gx - ix, fz = gz - iz;
    const a = h[iz * n + ix], b = h[(iz + 1) * n + ix], c = h[(iz + 1) * n + ix + 1], d = h[iz * n + ix + 1];
    return fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
  };
}

export interface Field {
  tex: THREE.DataTexture;
  rect: THREE.Vector4;
}

/** Bake ground height (r) and grass density (g) into a half-float texture. */
export function bakeField(height: (x: number, z: number) => number, density: (x: number, z: number) => number, cx: number, cz: number, size: number, res: number): Field {
  const data = new Uint16Array(res * res * 4);
  const x0 = cx - size / 2, z0 = cz - size / 2;
  const one = THREE.DataUtils.toHalfFloat(1);
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const x = x0 + ((i + 0.5) / res) * size, z = z0 + ((j + 0.5) / res) * size;
      const k = (j * res + i) * 4;
      data[k] = THREE.DataUtils.toHalfFloat(height(x, z));
      data[k + 1] = THREE.DataUtils.toHalfFloat(Math.max(0, Math.min(1, density(x, z))));
      data[k + 2] = 0;
      data[k + 3] = one;
    }
  }
  const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { tex, rect: new THREE.Vector4(x0, z0, size, size) };
}

export interface GrassOpts {
  field: Field;
  count: number;
  patch: number;
  height: [number, number];
  width: number;
  root: THREE.ColorRepresentation;
  tip: THREE.ColorRepresentation;
  dry?: THREE.ColorRepresentation;
  trans: THREE.ColorRepresentation;
  light: THREE.Vector3;
  fogMax?: number;
  /** blades closer than this are hidden (for a far ring that sits outside a near lawn) */
  inner?: number;
  /** base width multiplier, for sparse far rings */
  widen?: number;
  segs?: number;
  seed?: number;
}

/**
 * A lawn of individual curved blades that travels with the camera. Blades
 * read the baked height and density, bend in the wind and receive shadows.
 */
export function grassField(kit: Kit, o: GrassOpts) {
  // one blade: a tapered strip, 4 segments
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const SEG = o.segs ?? 4;
  for (let r = 0; r <= SEG; r++) {
    const y = r / SEG;
    const hw = 0.5 * Math.pow(1 - y, 0.85);
    if (r < SEG) {
      pos.push(-hw, y, 0, hw, y, 0);
      uv.push(0, y, 1, y);
    } else {
      pos.push(0, 1, 0);
      uv.push(0.5, 1);
    }
  }
  for (let r = 0; r < SEG - 1; r++) {
    const a = r * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, b, d, a, d, c);
  }
  const last = (SEG - 1) * 2;
  idx.push(last, last + 1, last + 2);
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  blade.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  blade.setIndex(idx);

  const g = new THREE.InstancedBufferGeometry();
  g.index = blade.index;
  g.setAttribute('position', blade.attributes.position);
  g.setAttribute('uv', blade.attributes.uv);
  const r = rng(o.seed ?? 321);
  const off = new Float32Array(o.count * 2), rnd = new Float32Array(o.count * 4);
  for (let i = 0; i < o.count; i++) {
    off[i * 2] = r() * o.patch;
    off[i * 2 + 1] = r() * o.patch;
    rnd[i * 4] = r();
    rnd[i * 4 + 1] = r();
    rnd[i * 4 + 2] = r();
    rnd[i * 4 + 3] = r();
  }
  g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2));
  g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 4));
  g.instanceCount = o.count;

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...kit.uniforms,
      uField: { value: o.field.tex },
      uRect: { value: o.field.rect },
      uPatch: { value: o.patch },
      uCenter: { value: new THREE.Vector3() },
      uH: { value: new THREE.Vector2(...o.height) },
      uW: { value: o.width },
      uInner: { value: o.inner ?? 0 },
      uWiden: { value: o.widen ?? 1 },
      uRoot: { value: new THREE.Color(o.root) },
      uTip: { value: new THREE.Color(o.tip) },
      uDry: { value: new THREE.Color(o.dry ?? o.tip) },
      uTrans: { value: new THREE.Color(o.trans) },
      uLightDir: { value: o.light.clone().normalize() },
      uFogMax: { value: o.fogMax ?? 0.8 },
    },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform sampler2D uField; uniform vec4 uRect; uniform float uPatch; uniform vec3 uCenter;
      uniform vec2 uH; uniform float uW; uniform float uInner; uniform float uWiden;
      attribute vec2 aOff; attribute vec4 aRnd;
      varying vec3 vWP; varying float vH; varying vec4 vRnd; varying vec3 vSide;
      void main(){
        vec2 c = uCenter.xz - uPatch * 0.5;
        vec2 p = c + mod(aOff - c, uPatch);
        vec4 f = texture2D(uField, (p - uRect.xy) / uRect.zw);
        float keep = step(aRnd.w * 0.98, f.g);
        float dist = length(p - uCenter.xz);
        float fade = smoothstep(uPatch * 0.5, uPatch * 0.36, dist);
        float widen = uWiden * (1.0 + 1.6 * smoothstep(uPatch * 0.12, uPatch * 0.45, dist));
        fade *= uInner > 0.0 ? smoothstep(uInner, uInner + 4.0, dist) : 1.0;
        float H = mix(uH.x, uH.y, aRnd.y * aRnd.y) * keep * fade * (0.6 + 0.4 * f.g);
        float h = position.y;
        float ang = aRnd.x * 6.2831;
        vec3 side = vec3(cos(ang), 0.0, sin(ang));
        vec3 fwd = vec3(-side.z, 0.0, side.x);
        float wind = sin(uTime * 1.7 + p.x * 0.35 + p.y * 0.22) * 0.55 + sin(uTime * 0.63 + p.x * 0.07 - p.y * 0.05) * 0.45;
        float bend = (0.25 + aRnd.z * 0.55 + wind * 0.3) * h * h;
        vec3 wp = vec3(p.x, f.r - 0.05, p.y);
        wp += side * position.x * uW * widen * (0.7 + aRnd.y * 0.6) * (H > 0.0 ? 1.0 : 0.0);
        wp += vec3(0.0, h * H, 0.0) + fwd * bend * H + vec3(0.7, 0.0, 0.35) * wind * h * h * H * 0.25;
        vH = h;
        vRnd = aRnd;
        vSide = fwd;
        vWP = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: header(kit) + /* glsl */ `
      uniform vec3 uRoot; uniform vec3 uTip; uniform vec3 uDry; uniform vec3 uTrans; uniform vec3 uLightDir; uniform float uFogMax;
      varying vec3 vWP; varying float vH; varying vec4 vRnd; varying vec3 vSide;
      void main(){
        vec3 v = normalize(vWP - cameraPosition);
        vec3 tip = vRnd.z > 0.93 ? uDry : uTip;
        vec3 col = mix(uRoot, tip, pow(vH, 0.75));
        col *= 0.82 + 0.36 * vRnd.w;
        col *= mix(0.45, 1.0, pow(vH, 0.6));
        float facing = abs(dot(vSide, uLightDir)) * 0.6 + 0.4 * max(uLightDir.y, 0.0);
        float sh = shadowAt(vWP, vec3(0.0, 1.0, 0.0));
        col = mix(col * uShadowTint * 0.85, col * (0.75 + 0.45 * facing), sh);
        col += uTrans * pow(max(dot(v, uLightDir), 0.0), 6.0) * vH * (0.3 + 0.7 * sh);
        col = applyFog(col, vWP, uFogMax);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  const update = (camPos: THREE.Vector3) => {
    (mat.uniforms.uCenter.value as THREE.Vector3).copy(camPos);
  };
  return { mesh, update };
}

/**
 * Near lawn plus a sparser ring of wider blades out to ~50 m, so grass reaches
 * well into the distance without paying for full density everywhere.
 */
export function lawnRings(kit: Kit, o: Omit<GrassOpts, 'count' | 'patch'>, touch: boolean) {
  const nearPatch = touch ? 28 : 40;
  const near = grassField(kit, { ...o, count: touch ? 28000 : 72000, patch: nearPatch });
  const far = grassField(kit, {
    ...o,
    count: touch ? 16000 : 40000,
    patch: touch ? 72 : 104,
    inner: nearPatch * 0.36,
    widen: 2.4,
    segs: 3,
    seed: 777,
  });
  const group = new THREE.Group();
  group.add(near.mesh, far.mesh);
  return {
    group,
    radius: nearPatch * 0.5,
    update(cam: THREE.Vector3) {
      near.update(cam);
      far.update(cam);
    },
  };
}
