import * as THREE from 'three';
import { makeKit, skyDome, silhouette, groundMaterial, waterMaterial, stars, cloudLayer, outlineMaterial, addOutlines, type CloudItem } from '../engine/materials';
import { palm, terrain, merge, placed, instanced, scatter, taperedTube } from '../engine/geo';
import { frondTexture, frondTextureAnime, grassTexture, splatAtlas, cloudAtlas, leafCluster, barkTexture, detailTexture } from '../engine/textures';
import { rng, simplex2, fbm2, smoothstep, range } from '../engine/noise';
import { flock, circle } from './common';
import { bush, rock, foliageBall } from './flora';
import { crab, dolphins, wanderer, type Creature } from './fauna';
import type { BuildCtx, Interactable, World } from '../engine/types';
import { lawnRings, bakeField, meshHeight } from '../engine/grass';

/*
 * Palm Dusk: palms against a sky that runs from royal blue down to crimson.
 * Spawn reproduces the drawing's view; the sea, a rope swing, crabs and
 * dolphins lie to the east. Two looks: pastel (the drawing) and anime.
 */

/* ------------------------------------------------------------ pastel look */

const SKY_PASTEL = /* glsl */ `
uniform vec3 uSunDir;
vec3 band(float e){
  vec3 c0 = vec3(0.80, 0.20, 0.30);
  vec3 c1 = vec3(0.89, 0.33, 0.22);
  vec3 c2 = vec3(0.95, 0.53, 0.17);
  vec3 c3 = vec3(0.97, 0.77, 0.24);
  vec3 c4 = vec3(0.33, 0.62, 0.56);
  vec3 c5 = vec3(0.16, 0.45, 0.74);
  vec3 c6 = vec3(0.12, 0.27, 0.60);
  vec3 c = c0;
  c = mix(c, c1, smoothstep(0.00, 0.10, e));
  c = mix(c, c2, smoothstep(0.08, 0.20, e));
  c = mix(c, c3, smoothstep(0.18, 0.30, e));
  c = mix(c, c4, smoothstep(0.31, 0.42, e));
  c = mix(c, c5, smoothstep(0.40, 0.56, e));
  c = mix(c, c6, smoothstep(0.58, 1.05, e));
  return c;
}
vec3 skyColor(vec3 dir){
  float e = asin(clamp(dir.y, -1.0, 1.0));
  float n = fbm3(dir * vec3(5.0, 46.0, 5.0));
  float n2 = vnoise3(dir * vec3(30.0, 160.0, 30.0));
  float eb = max(e, 0.0) + (n - 0.5) * 0.04;
  vec3 c = band(eb);
  c *= 0.95 + 0.1 * n + (n2 - 0.5) * 0.035;
  float s = max(dot(dir, uSunDir), 0.0);
  c += vec3(1.0, 0.55, 0.25) * pow(s, 10.0) * 0.22 * (1.0 - smoothstep(0.0, 0.35, e));
  float disc = smoothstep(0.9988, 0.9993, s);
  c = mix(c, vec3(1.0, 0.86, 0.5), disc);
  c += vec3(1.0, 0.7, 0.35) * pow(s, 300.0) * 0.5;
  c = mix(c, vec3(0.05, 0.035, 0.05), smoothstep(0.0, -0.012, dir.y));
  return c;
}
vec3 fogColor(vec3 dir){
  float e = max(asin(clamp(dir.y, -1.0, 1.0)), 0.0);
  return band(e * 0.6 + 0.01);
}
`;

const GROUND_PASTEL = /* glsl */ `
vec3 groundColor(vec3 wp, vec3 n, vec3 v){
  float s = fbm(wp.xz * vec2(0.5, 2.6));
  float s2 = vnoise(wp.xz * vec2(4.0, 0.7));
  vec3 base = vec3(0.045, 0.034, 0.05) + (s - 0.5) * 0.022 + (s2 - 0.5) * 0.008;
  vec3 sunFlat = normalize(vec3(uSunDir.x, 0.35, uSunDir.z));
  float rim = pow(max(dot(n, sunFlat), 0.0), 3.0);
  base += vec3(0.22, 0.08, 0.06) * rim * 0.22;
  float wet = 1.0 - smoothstep(-0.05, 0.24, wp.y);
  if (wet > 0.001) {
    vec3 r = reflect(v, vec3(0.0, 1.0, 0.0));
    float fres = pow(1.0 - max(-v.y, 0.0), 4.0);
    base = mix(base, skyColor(vec3(r.x, abs(r.y), r.z)) * 0.55, wet * (0.25 + 0.6 * fres));
  }
  return base;
}
`;

/* ------------------------------------------------------------- anime look */

const SKY_ANIME = /* glsl */ `
uniform vec3 uSunDir;
uniform sampler2D uCoast;
float coastX(float z){ return texture2D(uCoast, vec2((z + 400.0) / 800.0, 0.5)).r * 25.0 + 25.0; }
vec3 baseSky(vec3 dir){
  float e = asin(clamp(dir.y, -1.0, 1.0));
  vec3 hdir = normalize(vec3(dir.x, 0.0001, dir.z));
  vec3 sflat = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
  float toward = max(dot(hdir, sflat), 0.0);
  // the drawing's bands: crimson at the horizon, orange, a yellow belt, teal, then deep blue
  float eb = max(e, 0.0) + (fbm3(dir * vec3(4.0, 30.0, 4.0)) - 0.5) * 0.03;
  vec3 c = vec3(0.80, 0.19, 0.30);
  c = mix(c, vec3(0.92, 0.34, 0.24), smoothstep(0.00, 0.11, eb));
  c = mix(c, vec3(0.98, 0.55, 0.19), smoothstep(0.07, 0.21, eb));
  c = mix(c, vec3(1.00, 0.79, 0.30), smoothstep(0.17, 0.30, eb));
  c = mix(c, vec3(0.36, 0.62, 0.57), smoothstep(0.30, 0.44, eb));
  c = mix(c, vec3(0.17, 0.43, 0.75), smoothstep(0.40, 0.58, eb));
  c = mix(c, vec3(0.09, 0.21, 0.52), smoothstep(0.58, 1.15, eb));
  // warmer and brighter toward the sun, a touch more magenta away from it
  float low = 1.0 - smoothstep(0.0, 0.32, eb);
  c = mix(c, c * vec3(1.08, 1.06, 0.9) + vec3(0.04, 0.03, 0.0), pow(toward, 2.0) * low);
  c = mix(c, c * vec3(0.95, 0.85, 1.08), (1.0 - toward) * low * 0.5);
  c = mix(c, vec3(1.0, 0.82, 0.45), (1.0 - smoothstep(0.0, 0.1, e)) * pow(toward, 8.0) * 0.5);
  float s = max(dot(dir, uSunDir), 0.0);
  c += vec3(1.0, 0.55, 0.22) * pow(s, 24.0) * 0.32 + vec3(1.0, 0.85, 0.6) * pow(s, 600.0) * 0.45;
  c = mix(c, vec3(1.0, 0.96, 0.8), smoothstep(0.99955, 0.9997, s));
  return c;
}
vec3 skyColor(vec3 dir){
  vec3 c = baseSky(dir);
  if (dir.y > 0.015) {
    vec2 uv = dir.xz / dir.y * 0.8 + vec2(uTime * 0.003, 0.0);
    float m = smoothstep(0.02, 0.1, dir.y) * (1.0 - smoothstep(0.3, 0.75, dir.y));
    float d = smoothstep(0.6, 0.85, fbm(uv * vec2(0.75, 1.35))) * m * 0.7;
    if (d > 0.002) {
      vec2 toSun = normalize(uSunDir.xz) * 0.22;
      float d2 = smoothstep(0.6, 0.85, fbm((uv + toSun) * vec2(0.75, 1.35))) * 0.7;
      float lit = clamp(0.5 + (d / max(m, 0.01) - d2) * 1.4, 0.0, 1.0);
      float s = max(dot(dir, uSunDir), 0.0);
      vec3 dark = mix(vec3(0.24, 0.17, 0.3), vec3(0.42, 0.22, 0.28), pow(s, 3.0));
      vec3 edge = mix(vec3(0.98, 0.5, 0.4), vec3(1.0, 0.8, 0.45), pow(s, 5.0));
      c = mix(c, mix(dark, edge, lit * lit), d * 0.92);
    }
  }
  c = mix(c, vec3(0.05, 0.035, 0.05), smoothstep(0.0, -0.01, dir.y));
  return c;
}
vec3 fogColor(vec3 dir){ return baseSky(normalize(vec3(dir.x, 0.02, dir.z))); }
`;

const GROUND_ANIME = /* glsl */ `
vec3 groundColor(vec3 wp, vec3 n, vec3 v){
  float dd = wp.x - coastX(wp.z) + 1.6;  // 0 at the waterline, negative on land
  float s = fbm(wp.xz * 0.3);
  vec4 gd = texture2D(uGDetail, wp.xz * 0.09);
  vec3 soil = vec3(0.07, 0.075, 0.035) * (0.8 + 0.4 * gd.g);
  vec3 turf = vec3(0.19, 0.25, 0.08) * (0.78 + 0.3 * gd.g + 0.25 * texture2D(uGDetail, wp.xz * vec2(0.6, 0.15)).b) + (s - 0.5) * 0.05;
  vec3 grass = mix(soil, turf, lawnFar(wp));
  float rip = sin(dot(wp.xz, vec2(0.8, 0.6)) * 5.0 + vnoise(wp.xz * 0.7) * 6.0);
  vec4 dt = texture2D(uGDetail, wp.xz * 0.6);
  vec4 dt2 = texture2D(uGDetail, wp.xz * 0.07);
  vec3 sand = vec3(0.42, 0.27, 0.19) * (0.92 + rip * 0.04) * (0.88 + 0.22 * dt.r) * (0.9 + 0.2 * dt2.g);
  float beach = smoothstep(-22.0, -12.0, dd);
  vec3 c = mix(grass, sand, beach);
  vec3 L = normalize(vec3(uSunDir.x, 0.3, uSunDir.z));
  float ndl = dot(n, L);
  c *= 0.55 + 0.6 * clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
  c += vec3(0.3, 0.12, 0.05) * pow(max(ndl, 0.0), 3.0) * 0.35 * beach;
  float wet = smoothstep(-3.5, -0.3, dd);
  if (wet > 0.001) {
    vec3 r = reflect(v, vec3(0.0, 1.0, 0.0));
    r.y = abs(r.y);
    c = mix(c, baseSky(r) * 0.62 + c * 0.2, wet * 0.75);
  }
  float sw = -1.2 + sin(uTime * 0.55) * 1.1;
  float foam = smoothstep(0.35, 0.0, abs(dd - sw) + (vnoise(wp.xz * vec2(0.6, 2.5) + uTime * 0.2) - 0.5) * 0.5);
  c = mix(c, vec3(1.0, 0.9, 0.82), foam * 0.85 * step(dd, 0.3));
  return c;
}
`;

const WATER_ANIME = /* glsl */ `
vec3 waterExtra(vec3 col, vec3 wp, vec3 v){
  float dd = wp.x - coastX(wp.z) + 1.6;
  float n = vnoise(wp.xz * vec2(0.15, 0.5) + uTime * 0.1);
  float crest = sin(dd * 0.42 + uTime * 1.5 + n * 3.0);
  float band = smoothstep(0.86, 1.0, crest) * (1.0 - smoothstep(3.0, 26.0, dd)) * smoothstep(-0.5, 1.0, dd);
  float shore = smoothstep(2.2, 0.0, dd) * (0.55 + 0.45 * vnoise(wp.xz * 1.5 + uTime));
  float foam = max(band * (0.6 + 0.4 * n), shore);
  // shallow water near the beach shows warm sand through it
  col = mix(mix(col, vec3(0.55, 0.4, 0.34), 0.4), col, smoothstep(0.0, 9.0, dd));
  // glitter along the sun's path
  vec2 sp = wp.xz * vec2(1.4, 4.2);
  float nn = vnoise(sp + vec2(uTime * 0.9, uTime * 0.3)) * vnoise(sp * 1.7 - uTime * 0.6);
  float path = pow(max(dot(reflect(v, vec3(0.0, 1.0, 0.0)), uSunDir), 0.0), 40.0);
  col += vec3(1.0, 0.86, 0.6) * smoothstep(0.5, 0.72, nn) * path * 2.6;
  // gentle crest lines
  float wl = smoothstep(0.94, 1.0, sin(dd * 1.2 + vnoise(wp.xz * 0.2) * 4.0 + uTime * 0.8)) * (1.0 - smoothstep(10.0, 70.0, length(wp - cameraPosition)));
  col += vec3(1.0, 0.85, 0.75) * wl * 0.2;
  return mix(col, vec3(1.0, 0.9, 0.84), foam * 0.85);
}
`;

export default function build(ctx: BuildCtx): World {
  const { scene, quality } = ctx;
  const low = quality === 'low';
  const A = ctx.style === 'anime';
  const rand = rng(1984);
  const n1 = simplex2(11);
  const n2 = simplex2(12);

  const sunDir = A ? new THREE.Vector3(0.95, 0.028, -0.3).normalize() : new THREE.Vector3(0.95, -0.006, -0.3).normalize();

  /* ------------------------------------------------------------ terrain */
  const coastX = (z: number) => 36 + n2(z * 0.015, 3.7) * 7;
  const heightAt = (x: number, z: number) => {
    let h = 0.75 + fbm2(n1, x * 0.022, z * 0.022, 3) * 1.4 + n1(x * 0.09 + 40, z * 0.09) * 0.18;
    h += smoothstep(60, 160, Math.hypot(x + 20, z + 30)) * (2.5 + n2(x * 0.01, z * 0.01) * 2);
    h = Math.max(h, 0.3 + n1(x * 0.05, z * 0.05) * 0.1);
    const cx = coastX(z);
    const beach = smoothstep(cx - 22, cx - 4, x);
    h = h * (1 - beach * 0.75) + beach * 0.15;
    const sea = smoothstep(cx - 4, cx + 10, x);
    return h * (1 - sea) - sea * 2.4;
  };

  // the coastline as a texture, so shaders know where the surf is
  const coastData = new Uint8Array(1024 * 4);
  for (let i = 0; i < 1024; i++) {
    const z = (i / 1023) * 800 - 400;
    coastData[i * 4] = Math.round(THREE.MathUtils.clamp((coastX(z) - 25) / 25, 0, 1) * 255);
  }
  const coastTex = new THREE.DataTexture(coastData, 1024, 1, THREE.RGBAFormat);
  coastTex.magFilter = coastTex.minFilter = THREE.LinearFilter;
  coastTex.needsUpdate = true;

  const kit = A
    ? makeKit(SKY_ANIME, { uSunDir: { value: sunDir }, uCoast: { value: coastTex } }, [45, 260], low)
    : makeKit(SKY_PASTEL, { uSunDir: { value: sunDir } }, [38, 230], low);
  (kit.uniforms.uShadowTint.value as THREE.Color).setRGB(0.52, 0.48, 0.7);
  if (A) kit.uniforms.uGDetail.value = detailTexture();

  const tSegs = low ? 128 : 176;
  scene.add(new THREE.Mesh(terrain(heightAt, 640, tSegs, 40, -20), groundMaterial(kit, A ? GROUND_ANIME : GROUND_PASTEL, A ? 0.55 : 0.42)));
  const bladeCount = A ? (low ? 0 : ctx.isTouch ? 26000 : 64000) : 0;
  let lawn: ReturnType<typeof lawnRings> | null = null;
  if (bladeCount) {
    const surf = meshHeight(heightAt, 640, tSegs, 40, -20);
    const field = bakeField(surf, (x, z) => smoothstep(-11, -19, x - coastX(z)), -20, -20, 280, 320);
    lawn = lawnRings(kit, {
      field, height: [0.2, 0.55], width: 0.055,
      root: '#0b170a', tip: '#56722a', dry: '#9a8640', trans: '#5a4214', light: sunDir, fogMax: 0.7,
    }, ctx.isTouch);
    scene.add(lawn.group);
    kit.uniforms.uLawnR.value = lawn.radius;
    kit.uniforms.uLawnTex.value = field.tex;
    kit.uniforms.uLawnRect.value = field.rect;
  }

  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(3200, 3200).rotateX(-Math.PI / 2),
    A
      ? waterMaterial(kit, { tint: '#f4f6ff', dark: 0.28, waveAmp: 0.26, extra: WATER_ANIME, stroke: 0.35 })
      : waterMaterial(kit, { tint: '#ffffff', dark: 0.35, waveAmp: 0.3, stroke: 0.55 }),
  );
  sea.position.set(1612, 0, 0);
  scene.add(sea);

  const sky = skyDome(kit);
  scene.add(sky);
  const follow: THREE.Object3D[] = [sky];

  if (A) {
    // towering painted cumulus on the horizon; backlit near the sun
    const R = 420;
    const sunTheta = Math.atan2(sunDir.x, -sunDir.z);
    const cl: CloudItem[] = [];
    const add = (deg: number, elev: number, wDeg: number, hDeg: number, cell: number, op = 1) => {
      const th = (deg * Math.PI) / 180;
      let rel = sunTheta - th;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const w = 2 * R * Math.tan(((wDeg * Math.PI) / 180) / 2);
      const h = 2 * R * Math.tan(((hDeg * Math.PI) / 180) / 2);
      const y = R * Math.tan((elev * Math.PI) / 180) - h * 0.12;
      cl.push({
        pos: new THREE.Vector3(Math.sin(th) * R, y, -Math.cos(th) * R),
        w, h, cell,
        flip: rel < 0,
        back: smoothstep(1.1, 0.25, Math.abs(rel)),
        opacity: op,
      });
    };
    add(46, 0.4, 26, 20, 0);
    add(100, 0.6, 24, 17, 0);
    add(124, 0.3, 34, 10, 1);
    add(-14, 0.2, 36, 12, 1);
    add(-48, 0.5, 22, 15, 0);
    add(18, 0.3, 30, 7, 2);
    add(-80, 0.2, 40, 6, 2);
    add(170, 0.4, 30, 14, 1);
    add(220, 0.3, 26, 18, 0);
    add(265, 0.2, 38, 8, 2);
    add(310, 0.5, 18, 9, 3);
    add(-30, 13, 22, 6, 2, 0.85);
    add(30, 18, 16, 5, 3, 0.8);
    add(64, 9, 20, 5, 2, 0.9);
    const clouds = cloudLayer(kit, cloudAtlas(5), cl, {
      lit: '#ffb48a', shade: '#6a5288', rim: '#fff0c8', bottom: '#43386a', backBody: '#4a2c4c', backRim: '#ffcf70',
    });
    scene.add(clouds);
    follow.push(clouds);
    // a few early stars high above the dusk
    const st = stars(kit, { count: low ? 90 : 160, rand, size: [2.4, 5.5], atlas: splatAtlas(), look: 'dot', minY: 0.58, bigShare: 0.06, color: '#fff6e8' });
    scene.add(st);
    follow.push(st);
  }

  /* --------------------------------------------------------------- materials */
  const frondTex = A ? frondTextureAnime() : frondTexture();
  const sway = { sway: 0.35, swayHeight: 12, swayFreq: 0.9 };
  const trunkLook = A
    ? { color: '#5c4636', shade: '#160f12', hi: '#a0724e', light: sunDir, rim: '#ff9a50', rimPower: 2.6, rings: 46, fogMax: 0.8, grain: 0.0, detail: { tex: barkTexture(), repeat: [10, 2] as [number, number], amount: 0.45 } }
    : { color: '#120d14', fogMax: 0.8, grain: 0.02 };
  const frondLook = A
    ? { color: '#3a5424', shade: '#0b150d', hi: '#8c8436', light: sunDir, trans: '#4a3a0e', rim: '#ffa850', rimPower: 3, mapShade: [0.45, 1.15] as [number, number], fogMax: 0.8, grain: 0.0, vertexColors: true }
    : { color: '#110c13', fogMax: 0.8, grain: 0.02 };
  const nutMat = A
    ? silhouette(kit, { color: '#5a6a24', shade: '#1a1e10', hi: '#9a8a3a', light: sunDir, rim: '#ffb060', fogMax: 0.8, merged: true, ...{ sway: 0.35, swayHeight: 12, swayFreq: 0.9 } })
    : null;
  const heroNuts: THREE.BufferGeometry[] = [];
  const trunkMat = silhouette(kit, { ...trunkLook, ...sway });
  const frondMat = silhouette(kit, { ...frondLook, ...sway, map: frondTex, alphaTest: A ? 0.5 : 0.45, side: THREE.DoubleSide });
  const trunkMatM = silhouette(kit, { ...trunkLook, ...sway, merged: true });
  const frondMatM = silhouette(kit, { ...frondLook, ...sway, map: frondTex, alphaTest: A ? 0.5 : 0.45, side: THREE.DoubleSide, merged: true });

  const colliders: { x: number; z: number; r: number }[] = [];
  // the drawing looks up into tall palms with the sunset glowing right down to the horizon
  const spawn = { x: 0, z: 10, yaw: 0, pitch: 0.36, fov: 60 };
  const HERO_SCALE = 1.5;

  /* ---------------------------------------------------------------- palms */
  // Hand-placed palms that recreate the drawing from the spawn point.
  // [x, z, height, lean, bow, rotY]
  const hero: [number, number, number, number, number, number][] = [
    [-8.2, -3, 8.6, 2.3, -0.6, 0],
    [-5.0, -5, 11.5, 2.6, -2.2, 0],
    [1.3, -5, 9.6, -2.3, 1.8, 0],
    [2.6, -3, 9.4, 5.0, -2.4, 0],
    [7.6, -9, 7.0, -0.9, 0.9, 0],
    [13.2, -9, 6.4, -1.8, 1.1, 0],
    [-3.9, -14, 5.8, 1.3, 0.3, 0],
    [-9.2, -8, 5.0, -1.2, 0.6, 0],
    [-15.5, -10, 4.4, -0.8, 0.4, 0],
    [-10.5, -14, 1.8, 0.3, 0.1, 0.5],
    [-2.1, -16, 1.6, 0.2, 0.1, 1.5],
    [2.4, -15, 1.9, -0.3, 0.1, 2.2],
    [16.0, -16, 2.0, 0.3, 0.1, 0.9],
  ];
  const heroTrunks: THREE.BufferGeometry[] = [];
  const heroFronds: THREE.BufferGeometry[] = [];
  for (const [x, z, h0, lean, bow, ry] of hero) {
    const small = h0 < 3;
    const h = small ? h0 : h0 * HERO_SCALE;
    const p = palm(rand, {
      height: h, lean, bow,
      rBase: small ? 0.09 : 0.22 + h * 0.012, rTop: small ? 0.05 : 0.13,
      fronds: small ? 7 : A ? 12 : 9, frondLen: small ? 1.4 : 2.2 + h * 0.1, droop: small ? 0.5 : 0.7,
    });
    const y = heightAt(x, z) - 0.2;
    heroTrunks.push(placed(p.trunk, x, y, z, ry));
    if (p.nuts) {
      if (A) heroNuts.push(placed(p.nuts, x, y, z, ry));
      p.nuts.dispose();
    }
    heroFronds.push(placed(p.fronds, x, y, z, ry));
    p.trunk.dispose();
    p.fronds.dispose();
    if (!small) colliders.push(circle(x, z, 0.45));
  }
  scene.add(new THREE.Mesh(merge(heroTrunks, ['aOrigin']), trunkMatM));
  scene.add(new THREE.Mesh(merge(heroFronds, ['aOrigin', 'color']), frondMatM));

  // The swing palm leans out over the beach toward the sunken sun.
  const swingBase = new THREE.Vector3(coastX(-24) - 14, 0, -24);
  swingBase.y = heightAt(swingBase.x, swingBase.z) - 0.2;
  const swingPalm = palm(rand, {
    height: 9, lean: 0, bow: 0, rBase: 0.36, rTop: 0.16, fronds: 10, frondLen: 3.6, droop: 0.8,
    points: [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(1.4, 2.6, 0),
      new THREE.Vector3(3.6, 4.4, 0),
      new THREE.Vector3(6.4, 5.4, 0),
      new THREE.Vector3(8.8, 6.6, 0),
    ],
  });
  const swingYaw = 0.3;
  scene.add(new THREE.Mesh(merge([placed(swingPalm.trunk, swingBase.x, swingBase.y, swingBase.z, swingYaw)], ['aOrigin']), trunkMatM));
  scene.add(new THREE.Mesh(merge([placed(swingPalm.fronds, swingBase.x, swingBase.y, swingBase.z, swingYaw)], ['aOrigin', 'color']), frondMatM));
  if (swingPalm.nuts && A) heroNuts.push(placed(swingPalm.nuts, swingBase.x, swingBase.y, swingBase.z, swingYaw));
  if (nutMat && heroNuts.length) scene.add(new THREE.Mesh(merge(heroNuts, ['aOrigin']), nutMat));
  colliders.push(circle(swingBase.x, swingBase.z, 0.55));
  const pivotLocal = swingPalm.curve.getPointAt(0.66).clone();
  pivotLocal.y -= 0.25;
  const pivot = pivotLocal.applyAxisAngle(new THREE.Vector3(0, 1, 0), swingYaw).add(swingBase);

  // Grove variants, instanced.
  const variants = [
    { height: 10, lean: 2.8, bow: -1.4 },
    { height: 12, lean: 1.2, bow: 1.2 },
    { height: 8, lean: 3.0, bow: -0.8 },
    { height: 6.5, lean: 1.0, bow: 0.6 },
    { height: 9, lean: -2.0, bow: 1.8 },
    { height: 2.2, lean: 0.3, bow: 0.1 },
  ].map((v) => {
    const small = v.height < 3;
    return palm(rand, { ...v, rBase: small ? 0.1 : 0.24, rTop: small ? 0.06 : 0.13, fronds: small ? 7 : A ? 11 : 9, frondLen: small ? 1.5 : 3.2, droop: 0.75 });
  });

  const heroXZ: [number, number][] = hero.map(([x, z]) => [x, z]);
  heroXZ.push([swingBase.x, swingBase.z]);
  const inView = (x: number, z: number) => z < spawn.z && z > -34 && Math.abs(x) < 24;
  const groveSpots = scatter(
    rand,
    low ? 70 : 120,
    () => [range(rand, -110, 40), range(rand, -130, 80)],
    (x, z) => {
      if (x > coastX(z) - 8) return false;
      if (Math.hypot(x, z + 10) > 125) return false;
      if (Math.hypot(x - spawn.x, z - spawn.z) < 6) return false;
      if (inView(x, z)) return false;
      if (Math.abs(z + 24) < 4 && x > 0) return false;
      return true;
    },
    4.2,
    heroXZ,
  );
  const perVariant: { x: number; y: number; z: number; ry: number; s: number }[][] = variants.map(() => []);
  groveSpots.forEach(([x, z]) => {
    const vi = rand() < 0.18 ? 5 : Math.floor(rand() * 5);
    const s = vi === 5 ? 0.7 + rand() * 0.8 : 0.75 + rand() * 0.45;
    perVariant[vi].push({ x, y: heightAt(x, z) - 0.2, z, ry: rand() * Math.PI * 2, s });
    if (vi !== 5) colliders.push(circle(x, z, 0.45 * s));
  });
  variants.forEach((v, i) => {
    if (!perVariant[i].length) return;
    scene.add(instanced(v.trunk, trunkMat, perVariant[i]));
    scene.add(instanced(v.fronds, frondMat, perVariant[i]));
  });

  /* ------------------------------------------------------- undergrowth */
  // ferns: palms with almost no trunk
  const fern = palm(rand, { height: 0.25, lean: 0, bow: 0, rBase: 0.05, rTop: 0.04, fronds: 8, frondLen: 1.2, droop: 0.45 });
  const fernSpots: { x: number; y: number; z: number; ry: number; s: number }[] = [];
  for (let i = 0; i < (low ? 60 : 130); i++) {
    const x = range(rand, -95, 30), z = range(rand, -115, 70);
    if (x > coastX(z) - 16 || inView(x, z) || Math.hypot(x - spawn.x, z - spawn.z) < 4) continue;
    fernSpots.push({ x, y: heightAt(x, z) - 0.05, z, ry: rand() * 6.28, s: 0.7 + rand() * 0.8 });
  }
  scene.add(instanced(fern.fronds, frondMat, fernSpots));
  fern.trunk.dispose();

  const bushMat = A
    ? silhouette(kit, { color: '#3c6a2a', shade: '#0e1a10', hi: '#8a9a3a', light: sunDir, rim: '#ffa050', rimPower: 2.4, map: leafCluster(), alphaTest: 0.5, mapShade: [0.55, 1.2], side: THREE.DoubleSide, fogMax: 0.75, sway: 0.05, swayHeight: 1.5 })
    : silhouette(kit, { color: '#120d14', fogMax: 0.7 });
  const bushes = [0, 1, 2].map((i) => (A ? foliageBall(rand, 0.7 + i * 0.2, 20 + i * 6) : bush(rand)));
  const bushSpots: { x: number; y: number; z: number; ry: number; s: number }[][] = [[], [], []];
  for (let i = 0; i < (low ? 40 : 80); i++) {
    const x = range(rand, -100, 30), z = range(rand, -120, 75);
    if (x > coastX(z) - 14 || Math.hypot(x - spawn.x, z - spawn.z) < 5) continue;
    if (inView(x, z) && z > -20) continue;
    bushSpots[i % 3].push({ x, y: heightAt(x, z) - 0.1, z, ry: rand() * 6.28, s: 0.7 + rand() * 0.9 });
  }
  bushes.forEach((g, i) => bushSpots[i].length && scene.add(instanced(g, bushMat, bushSpots[i])));

  /* ------------------------------------------------------------- the beach */
  const rockMat = A
    ? silhouette(kit, { color: '#5a4034', shade: '#1a1014', hi: '#9a6a4e', light: sunDir, rim: '#ff9a55', rimPower: 2, fogMax: 0.8, triplanar: 0.35 })
    : silhouette(kit, { color: '#120d14', fogMax: 0.75 });
  const rockGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 18; i++) {
    const z = range(rand, -110, 60);
    const x = coastX(z) - range(rand, -1, 12);
    const s = 0.3 + rand() * 0.9;
    const g = placed(rock(rand, 0.6), x, heightAt(x, z) - s * 0.25, z, rand() * 6, s);
    g.deleteAttribute('aOrigin');
    rockGeos.push(g);
    if (s > 0.6) colliders.push(circle(x, z, s));
  }
  // driftwood logs
  for (let i = 0; i < 3; i++) {
    const z = range(rand, -70, 40);
    const x = coastX(z) - range(rand, 5, 11);
    const y = heightAt(x, z) + 0.12;
    const a = rand() * Math.PI;
    const L = 2 + rand() * 2;
    const p0 = new THREE.Vector3(x - Math.cos(a) * L / 2, y, z - Math.sin(a) * L / 2);
    const p1 = new THREE.Vector3(x + Math.cos(a) * L / 2, y + 0.08, z + Math.sin(a) * L / 2);
    rockGeos.push(taperedTube(new THREE.LineCurve3(p0, p1), 4, 6, 0.16, 0.1, 0.2, rand));
  }
  scene.add(new THREE.Mesh(merge(rockGeos), rockMat));

  /* --------------------------------------------------------------- grass */
  const grassGeo = (() => {
    const a = new THREE.PlaneGeometry(1, 1);
    a.translate(0, 0.5, 0);
    const b = a.clone().rotateY(Math.PI / 2);
    return merge([a, b]);
  })();
  const grassMat = silhouette(
    kit,
    A
      ? { color: '#0a1308', tip: '#3c4c1c', map: grassTexture(), alphaTest: 0.5, sway: 0.12, swayHeight: 1, swayFreq: 1.6, fogMax: 0.7, side: THREE.DoubleSide, light: sunDir, trans: '#24180a' }
      : { color: '#120d14', map: grassTexture(), alphaTest: 0.5, sway: 0.12, swayHeight: 1, swayFreq: 1.6, fogMax: 0.6, side: THREE.DoubleSide },
  );
  const tufts: { x: number; y: number; z: number; ry: number; s: number; sy: number }[] = [];
  for (let i = 0; i < (low ? 500 : 1100); i++) {
    const x = range(rand, -90, 40);
    const z = range(rand, -110, 60);
    if (x > coastX(z) - 10) continue;
    tufts.push({ x, y: heightAt(x, z) - 0.05, z, ry: rand() * Math.PI, s: 0.5 + rand() * 0.8, sy: 0.6 + rand() * 0.8 });
  }
  if (!lawn) scene.add(instanced(grassGeo, grassMat, tufts));

  /* ------------------------------------------------------------- the swing */
  const swing = new THREE.Group();
  swing.position.copy(pivot);
  const ropeLen = pivot.y - heightAt(pivot.x, pivot.z) - 0.62;
  const ropeMat = A ? silhouette(kit, { color: '#2a1a14', light: sunDir, rim: '#ff9a50', fogMax: 0.8 }) : silhouette(kit, { color: '#0f0b10', fogMax: 0.8 });
  const rope = new THREE.CylinderGeometry(0.025, 0.025, ropeLen, 4);
  rope.translate(0, -ropeLen / 2, 0);
  const r1 = new THREE.Mesh(rope, ropeMat);
  const r2 = new THREE.Mesh(rope, ropeMat);
  r1.position.z = -0.32;
  r2.position.z = 0.32;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.8), ropeMat);
  seat.position.y = -ropeLen;
  swing.add(r1, r2, seat);
  swing.rotation.y = swingYaw;
  scene.add(swing);
  let swingAmp = 0.04;
  let swingTarget = 0.04;
  let swingPhase = 0;
  let lastCreakSign = 1;
  let currentAngle = 0;
  const omega = Math.sqrt(9.8 / ropeLen);
  const seatLocal = new THREE.Vector3();
  const swingAxis = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), swingYaw);

  const swingSeat: Interactable = {
    id: 'swing',
    label: 'Sit on the swing',
    leaveLabel: 'Get off the swing',
    kind: 'seat',
    pos: new THREE.Vector3(pivot.x, heightAt(pivot.x, pivot.z), pivot.z),
    radius: 2.6,
    seatYaw: Math.atan2(-Math.cos(swingYaw), Math.sin(swingYaw)),
    seatPitch: 0.08,
    exit: new THREE.Vector3(-1.9, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), swingYaw).add(pivot),
    seat: (_t, out) => {
      seatLocal.set(0, -ropeLen + 0.95, 0).applyAxisAngle(swingAxis, currentAngle);
      out.copy(pivot).add(seatLocal);
    },
    onStart: () => {
      swingTarget = 0.62;
    },
    onEnd: () => {
      swingTarget = 0.04;
    },
  };

  /* ---------------------------------------------------------------- fauna */
  const birds = flock(kit, rand, low ? 9 : 16, new THREE.Vector3(10, 30, -60), 45, A ? '#1a1218' : '#140e16');
  scene.add(birds.mesh);

  const inkLine = outlineMaterial('#1a0a08', 0.012);
  const crabMats = A
    ? {
        body: silhouette(kit, { color: '#c4502e', shade: '#4a1712', hi: '#f08a50', under: '#e8b080', light: sunDir, rim: '#ffb070', fogMax: 0.8 }),
        accent: silhouette(kit, { color: '#d85a32', shade: '#561a12', hi: '#ff9a60', light: sunDir, rim: '#ffb070', fogMax: 0.8 }),
        dark: silhouette(kit, { color: '#2a1410', shade: '#100606', light: sunDir, fogMax: 0.8 }),
        eye: silhouette(kit, { color: '#0a0606', fogMax: 0.8, shadow: false }),
        glint: silhouette(kit, { color: '#ffffff', fogMax: 0.8, shadow: false }),
      }
    : { body: silhouette(kit, { color: '#120d14', fogMax: 0.75 }) };
  const critters: Creature[] = [];
  for (let i = 0; i < (low ? 4 : 7); i++) {
    const z = range(rand, -60, 30);
    const c = wanderer(crab(crabMats), {
      home: { x: coastX(z) - 6, z, r: 9 },
      speed: 0.9,
      fleeSpeed: 2.6,
      flee: 2.6,
      sideways: true,
      surfaceAt: heightAt,
      ok: (x, zz) => x > coastX(zz) - 13 && x < coastX(zz) - 1.8,
      idle: [0.8, 4],
      rand,
      scale: 0.9 + rand() * 0.6,
      cull: 60,
    });
    if (A) addOutlines(c.root, inkLine);
    scene.add(c.root);
    critters.push(c);
  }

  const dolphinMat = A
    ? {
        body: silhouette(kit, { color: '#4a5a76', shade: '#141a2a', hi: '#7a8aa6', under: '#c8c0cc', light: sunDir, rim: '#ffb070', rimPower: 2, fogMax: 0.9 }),
        eye: silhouette(kit, { color: '#05050a', fogMax: 0.9, shadow: false }),
        glint: silhouette(kit, { color: '#ffffff', fogMax: 0.9, shadow: false }),
      }
    : { body: silhouette(kit, { color: '#120d14', fogMax: 0.85 }) };
  const pod = dolphins(dolphinMat, rand, 3, { x0: 70, x1: 150, z0: -90, z1: 40 });
  if (A) addOutlines(pod.group, outlineMaterial('#0a0a14', 0.02));
  scene.add(pod.group);

  /* ------------------------------------------------------------- memories */
  const mem = (x: number, z: number, lift = 1.3) => new THREE.Vector3(x, heightAt(x, z) + lift, z);
  const memories = [mem(-1.6, -9.5), mem(coastX(8) - 2, 8, 1.1), mem(-46, -38), mem(pivot.x + 2.5, pivot.z - 3), mem(-30, 42), mem(coastX(-70) - 3, -70, 1.1)];

  return {
    kit,
    surfaceAt: heightAt,
    walkable: (x, z) => heightAt(x, z) > -0.35,
    colliders,
    bounds: { x: 0, z: -10, r: 128 },
    spawn,
    memories,
    memoryColor: '#ffd36b',
    interactables: [swingSeat],
    ambience: 'shore',
    post: A
      ? { warp: 0, grain: 0, vignette: 0.24, bloom: 0.7, threshold: 0.8, saturation: 1.1, rays: 0.55, flare: 0.8, lightColor: '#ffc880' }
      : { warp: 1.1, grain: 0.5, vignette: 0.2 },
    lightDir: sunDir,
    shadowDir: A ? new THREE.Vector3(sunDir.x, 0, sunDir.z).normalize().multiplyScalar(Math.cos((20 * Math.PI) / 180)).setY(Math.sin((20 * Math.PI) / 180)) : undefined,
    followCamera: follow,
    update(t, dt, f) {
      birds.update(t, dt);
      lawn?.update(f.camera.position);
      pod.update(dt);
      for (const c of critters) c.update(t, dt, f.playerPos);
      swingAmp += (swingTarget - swingAmp) * (1 - Math.exp(-dt * 0.6));
      swingPhase += omega * dt;
      currentAngle = Math.sin(swingPhase) * swingAmp;
      swing.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), swingYaw);
      swing.rotateOnWorldAxis(swingAxis, currentAngle);
      if (f.seated === 'swing') {
        const sgn = Math.sign(Math.cos(swingPhase));
        if (sgn !== lastCreakSign) {
          lastCreakSign = sgn;
          ctx.audio.creak();
        }
      }
    },
  };
}
