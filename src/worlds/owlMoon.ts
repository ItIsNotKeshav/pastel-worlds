import * as THREE from 'three';
import { makeKit, skyDome, silhouette, groundMaterial, waterMaterial, stars, drift, cloudLayer, outlineMaterial, addOutlines, type CloudItem } from '../engine/materials';
import { terrain, merge, placed, gnarledTree, taperedTube, instanced } from '../engine/geo';
import { splatAtlas, glowTexture, grassTexture, cloudAtlas, leafCluster, barkTexture, detailTexture } from '../engine/textures';
import { rng, simplex2, fbm2, smoothstep, range } from '../engine/noise';
import { circle, flock } from './common';
import { MOON } from '../engine/glsl';
import { mushroom, flower, lilyPad, bush, foliageBall } from './flora';
import { deer, hare, wanderer, ball, cone, bake, type Creature } from './fauna';
import type { BuildCtx, Interactable, World } from '../engine/types';
import { lawnRings, bakeField, meshHeight } from '../engine/grass';

/*
 * Owl Moon: an old twisted tree on a hill, its great branch curling across a
 * huge pink moon wrapped in rings of magenta, purple and violet. An owl sits
 * on a hanging twig. Spawn reproduces the drawing, looking up at the branch.
 */

const SKY = /* glsl */ `
uniform vec3 uMoonDir; uniform float uMoonR;
vec3 rings(float rr){
  vec3 c = vec3(0.95, 0.64, 0.80);                                   // pink just outside the moon
  c = mix(c, vec3(0.80, 0.43, 0.82), smoothstep(1.04, 1.5, rr));     // orchid
  c = mix(c, vec3(0.56, 0.26, 0.75), smoothstep(1.5, 2.2, rr));      // purple
  c = mix(c, vec3(0.32, 0.16, 0.62), smoothstep(2.2, 3.0, rr));      // violet
  c = mix(c, vec3(0.15, 0.08, 0.36), smoothstep(3.0, 4.3, rr));      // indigo
  c = mix(c, vec3(0.035, 0.02, 0.06), smoothstep(4.3, 6.5, rr));     // black corners
  return c;
}
vec3 skyColor(vec3 dir){
  float cm = clamp(dot(dir, uMoonDir), -1.0, 1.0);
  float r = acos(cm) / uMoonR;
  vec3 right = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, uMoonDir);
  vec3 off = dir - uMoonDir * cm;
  float ang = atan(dot(off, right), dot(off, up)); // seam points at the ground
  // strokes laid in circles round the moon, as in the drawing
  float circ = vnoise(vec2(ang * 3.2, r * 8.0)) * 0.6 + vnoise(vec2(ang * 10.0, r * 28.0)) * 0.4;
  float rr = r + (circ - 0.5) * 0.26;
  vec3 c = rings(rr);
  c *= 0.94 + 0.12 * circ;
  // the moon: chalky white with pink arcs inside the rim
  float arc = smoothstep(0.6, 0.97, r) * smoothstep(0.38, 0.72, vnoise(vec2(ang * 2.4, 5.0)));
  vec3 moon = mix(vec3(1.0, 0.985, 0.985), vec3(0.95, 0.68, 0.80), arc * 0.85);
  moon *= 0.965 + 0.05 * vnoise3(dir * 90.0);
  c = mix(c, moon, smoothstep(1.0, 0.985, r));
  c = mix(c, vec3(0.06, 0.03, 0.09), smoothstep(0.0, -0.02, dir.y));
  return c;
}
vec3 fogColor(vec3 dir){
  vec3 h = normalize(vec3(dir.x, 0.05, dir.z));
  return rings(acos(clamp(dot(h, uMoonDir), -1.0, 1.0)) / uMoonR) * 0.7;
}
`;

const GROUND = /* glsl */ `
vec3 groundColor(vec3 wp, vec3 n, vec3 v){
  float s = fbm(wp.xz * vec2(0.35, 1.5));
  float s2 = vnoise(wp.xz * vec2(3.0, 0.6));
  vec3 base = vec3(0.065, 0.035, 0.1) + (s - 0.5) * 0.03 + (s2 - 0.5) * 0.01;
  vec3 mflat = normalize(vec3(uMoonDir.x, 0.45, uMoonDir.z));
  float rim = pow(max(dot(n, mflat), 0.0), 5.0);
  base += vec3(0.34, 0.15, 0.4) * rim * 0.32;
  return base;
}
`;

/* ------------------------------------------------------------- anime look */

const SKY_ANIME = MOON + /* glsl */ `
uniform vec3 uMoonDir; uniform float uMoonR;
vec3 baseSky(vec3 dir){
  float e = asin(clamp(dir.y, -1.0, 1.0));
  vec3 c = mix(vec3(0.16, 0.07, 0.26), vec3(0.028, 0.014, 0.065), smoothstep(-0.02, 1.0, e));
  float md = acos(clamp(dot(dir, uMoonDir), -1.0, 1.0));
  c += vec3(0.62, 0.26, 0.78) * exp(-md * md / 0.3) * 0.6;
  c += vec3(0.95, 0.6, 1.0) * exp(-md * md / 0.07) * 0.42;
  return c;
}
vec3 skyColor(vec3 dir){
  vec3 c = baseSky(dir);
  vec2 uv = moonUV(dir, uMoonDir, uMoonR);
  float r = length(uv);
  if (r < 1.02 && dot(dir, uMoonDir) > 0.0) c = mix(c, moonSurface(uv, vec3(1.0, 0.93, 1.0)), smoothstep(1.0, 0.988, r));
  if (dir.y > 0.02) {
    vec2 cu = dir.xz / dir.y * 0.6 + vec2(uTime * 0.004, 0.0);
    float d = smoothstep(0.56, 0.86, fbm(cu * vec2(0.6, 1.5))) * smoothstep(0.03, 0.15, dir.y) * (1.0 - smoothstep(0.5, 0.9, dir.y));
    float md = acos(clamp(dot(dir, uMoonDir), -1.0, 1.0));
    vec3 cc = mix(vec3(0.17, 0.08, 0.25), vec3(0.88, 0.6, 0.96), exp(-md * md / 0.1));
    c = mix(c, cc, d * 0.65);
  }
  c = mix(c, vec3(0.05, 0.025, 0.08), smoothstep(0.0, -0.02, dir.y));
  return c;
}
vec3 fogColor(vec3 dir){ return baseSky(normalize(vec3(dir.x, 0.05, dir.z))) * 0.75; }
`;

const GROUND_ANIME = /* glsl */ `
vec3 groundColor(vec3 wp, vec3 n, vec3 v){
  float s = fbm(wp.xz * 0.25);
  vec4 dt = texture2D(uGDetail, wp.xz * 0.12);
  vec4 dt2 = texture2D(uGDetail, wp.xz * 0.9);
  vec3 base = vec3(0.1, 0.06, 0.15) * (0.75 + 0.4 * dt.g) * (0.9 + 0.2 * dt2.r) + (s - 0.5) * 0.03;
  vec3 turf = vec3(0.2, 0.12, 0.31) * (0.75 + 0.3 * dt.g + 0.25 * texture2D(uGDetail, wp.xz * vec2(0.6, 0.15)).b) + (s - 0.5) * 0.05;
  base = mix(base, turf, lawnFar(wp));
  vec3 L = normalize(vec3(uMoonDir.x, 0.4, uMoonDir.z));
  float ndl = dot(n, L);
  base *= 0.7 + 0.5 * clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
  base += vec3(0.4, 0.2, 0.5) * pow(max(ndl, 0.0), 4.0) * 0.25;
  return base;
}
`;

export default function build(ctx: BuildCtx): World {
  const { scene, quality, audio } = ctx;
  const low = quality === 'low';
  const A = ctx.style === 'anime';
  const rand = rng(1999);
  const n1 = simplex2(51);
  const n2 = simplex2(52);

  const el = (30 * Math.PI) / 180;
  const maz = (0.5 * Math.PI) / 180;
  const moonDir = new THREE.Vector3(Math.sin(maz) * Math.cos(el), Math.sin(el), -Math.cos(maz) * Math.cos(el));
  const moonR = 0.27;
  const kit = makeKit(A ? SKY_ANIME : SKY, { uMoonDir: { value: moonDir }, uMoonR: { value: moonR } }, A ? [35, 230] : [30, 210], low);
  (kit.uniforms.uShadowTint.value as THREE.Color).setRGB(0.6, 0.5, 0.72);
  if (A) kit.uniforms.uGDetail.value = detailTexture();
  const bark = A ? barkTexture() : null;

  /* ------------------------------------------------------------ terrain */
  const TREE = { x: -8.6, z: -12.8 };
  const POND = { x: 15, z: 8, r: 8 };
  const heightAt = (x: number, z: number) => {
    let h = fbm2(n1, x * 0.02, z * 0.02, 3) * 2.6 + n2(x * 0.07, z * 0.07) * 0.25;
    const dt = Math.hypot(x - TREE.x, z - TREE.z);
    h += 2.6 * Math.exp(-(dt * dt) / (2 * 13 * 13)); // the tree's hill
    h += smoothstep(80, 210, Math.hypot(x, z)) * (16 + n2(x * 0.012, z * 0.012) * 10); // ring of far hills
    const dp = Math.hypot(x - POND.x, z - POND.z);
    h -= 2.4 * smoothstep(POND.r + 3, 2, dp);
    return h;
  };
  const g0 = heightAt(0, 0);
  const pondLevel = heightAt(POND.x, POND.z) + 1.25;

  const tSegs = low ? 130 : 170;
  scene.add(new THREE.Mesh(terrain(heightAt, 520, tSegs), groundMaterial(kit, A ? GROUND_ANIME : GROUND, 0.75)));
  const bladeCount = A ? (low ? 0 : ctx.isTouch ? 26000 : 64000) : 0;
  let lawn: ReturnType<typeof lawnRings> | null = null;
  if (bladeCount) {
    const surf = meshHeight(heightAt, 520, tSegs);
    const field = bakeField(
      surf,
      (x, z) => smoothstep(pondLevel + 0.05, pondLevel + 0.35, surf(x, z)) * (0.55 + 0.45 * smoothstep(1.2, 4, Math.hypot(x - TREE.x, z - TREE.z))),
      0, 0, 260, 320,
    );
    lawn = lawnRings(kit, {
      field, height: [0.25, 0.68], width: 0.055,
      root: '#0a0614', tip: '#52307a', dry: '#8a6a9a', trans: '#4a2058', light: moonDir, fogMax: 0.75,
    }, ctx.isTouch);
    scene.add(lawn.group);
    kit.uniforms.uLawnR.value = lawn.radius;
    kit.uniforms.uLawnTex.value = field.tex;
    kit.uniforms.uLawnRect.value = field.rect;
  }
  const pond = new THREE.Mesh(new THREE.CircleGeometry(POND.r + 3.5, 40).rotateX(-Math.PI / 2), waterMaterial(kit, A ? { tint: '#efe4ff', dark: 0.2, waveAmp: 0.08, scale: 2.2, stroke: 0.3 } : { tint: '#f2e6f6', dark: 0.25, waveAmp: 0.12, scale: 2.2 }));
  pond.position.set(POND.x, pondLevel, POND.z);
  scene.add(pond);

  const sky = skyDome(kit);
  scene.add(sky);
  const starPts = stars(
    kit,
    A
      ? { count: low ? 380 : 650, rand, size: [2.2, 6], atlas: splatAtlas(), look: 'dot', bigShare: 0.08, color: '#fbf2ff', accept: (d) => Math.acos(Math.min(1, d.dot(moonDir))) > moonR * 1.6 }
      : { count: low ? 800 : 1500, rand, size: [3.6, 17], atlas: splatAtlas(), bigShare: 0.08, accept: (d) => Math.acos(Math.min(1, d.dot(moonDir))) > moonR * 1.06 },
  );
  scene.add(starPts);
  const follow: THREE.Object3D[] = [sky, starPts];
  if (A) {
    const R = 420;
    const cl: CloudItem[] = [];
    const add = (deg: number, elev: number, wDeg: number, hDeg: number, cell: number, op = 1) => {
      const th = (deg * Math.PI) / 180;
      const w = 2 * R * Math.tan(((wDeg * Math.PI) / 180) / 2), h = 2 * R * Math.tan(((hDeg * Math.PI) / 180) / 2);
      const relA = Math.atan2(Math.sin(-th), Math.cos(-th));
      const nearMoon = smoothstep(0.75, 0.15, Math.abs(relA)) * smoothstep(0.7, 0.3, Math.abs((elev * Math.PI) / 180 - 0.42));
      cl.push({ pos: new THREE.Vector3(Math.sin(th) * R, R * Math.tan((elev * Math.PI) / 180) - h * 0.12, -Math.cos(th) * R), w, h, cell, flip: relA > 0, back: nearMoon, opacity: op });
    };
    // thin banks drifting past the moon, cumulus low on the horizon
    add(-58, 4.5, 34, 13, 1);
    add(-30, 5, 22, 9, 3, 0.95);
    add(44, 5, 30, 16, 0);
    add(80, 4.5, 26, 10, 3);
    add(130, 5, 36, 12, 1);
    add(205, 4.5, 30, 17, 0);
    add(280, 5, 38, 11, 1);
    const clouds = cloudLayer(kit, cloudAtlas(11), cl, {
      lit: '#d2a8e6', shade: '#3a2258', rim: '#ffe6ff', bottom: '#24143c', backBody: '#3c2456', backRim: '#ffd8ff',
    });
    scene.add(clouds);
    follow.push(clouds);
  }

  /* ------------------------------------------------------- the great tree */
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const baseY = heightAt(TREE.x, TREE.z) - 0.3;
  // points traced from the drawing, projected to a depth of ~13 m from spawn
  const Z = -13;
  // y is height above the spawn point's ground
  const P = (x: number, y: number, dz = 0) => V(x, g0 + y, Z + dz);
  const limbs: { pts: THREE.Vector3[]; r0: number; r1: number; twigs: number }[] = [
    // trunk, rising off the left of the picture
    { pts: [V(TREE.x, baseY, TREE.z), V(TREE.x + 0.3, baseY + 3, TREE.z - 0.2), V(TREE.x + 0.1, baseY + 6, TREE.z), V(TREE.x - 0.4, baseY + 10, TREE.z + 0.3), V(TREE.x - 0.2, baseY + 13.5, TREE.z + 0.6)], r0: 1.0, r1: 0.35, twigs: 3 },
    // the S-shaped branch across the moon
    { pts: [V(TREE.x + 0.2, g0 + 7.0, TREE.z - 0.3), P(-4.2, 7.5, 0.3), P(-2.8, 7.75), P(-1.6, 8.05), P(-1.0, 8.3), P(-0.73, 9.1), P(-0.18, 9.9), P(0.73, 10.3), P(1.63, 10.0), P(2.4, 9.4), P(2.9, 8.3, 0.3)], r0: 0.44, r1: 0.12, twigs: 0 },
    // twigs reaching straight up from the top of the S
    { pts: [P(-0.3, 9.8), P(-0.7, 11.4), P(-0.55, 13.0), P(-0.95, 14.4)], r0: 0.13, r1: 0.035, twigs: 2 },
    { pts: [P(0.9, 10.3), P(0.75, 11.8), P(0.95, 13.2), P(0.7, 14.2)], r0: 0.12, r1: 0.035, twigs: 2 },
    // hanging twig where the owl perches
    { pts: [P(-0.95, 8.5), P(-0.2, 8.3), P(0.55, 8.2), P(1.0, 7.7), P(1.1, 7.2)], r0: 0.08, r1: 0.03, twigs: 1 },
    // lower limb forking down below the centre of the moon
    { pts: [P(-1.6, 8.05), P(-1.3, 6.9), P(-1.0, 6.0), P(-0.75, 5.35)], r0: 0.16, r1: 0.04, twigs: 3 },
    // upper-left twig
    { pts: [P(-2.6, 7.75), P(-2.9, 9.0), P(-3.1, 10.2), P(-3.35, 11.4)], r0: 0.12, r1: 0.03, twigs: 2 },
    // drooping twigs on the right side of the arc
    { pts: [P(1.6, 10.0), P(2.4, 9.5), P(3.0, 8.6), P(3.3, 7.8)], r0: 0.08, r1: 0.02, twigs: 3 },
    { pts: [P(2.4, 9.4), P(3.0, 8.4), P(3.2, 7.4), P(3.1, 6.6)], r0: 0.08, r1: 0.02, twigs: 2 },
    { pts: [P(2.9, 8.3), P(3.4, 7.6), P(3.6, 6.8), P(3.5, 6.2)], r0: 0.07, r1: 0.02, twigs: 2 },
    // a big limb reaching back and left, so the tree reads from behind
    { pts: [V(TREE.x, baseY + 7.5, TREE.z), V(TREE.x - 2, baseY + 9, TREE.z - 2.5), V(TREE.x - 3.5, baseY + 9.5, TREE.z - 5.5), V(TREE.x - 4, baseY + 11, TREE.z - 8)], r0: 0.35, r1: 0.1, twigs: 4 },
    { pts: [V(TREE.x, baseY + 10, TREE.z), V(TREE.x - 1.2, baseY + 12, TREE.z + 1.5), V(TREE.x - 2.2, baseY + 14, TREE.z + 2.5)], r0: 0.25, r1: 0.07, twigs: 3 },
  ];
  // surface roots gripping the hill
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.4;
    const L = 2.4 + (k % 3) * 0.7;
    limbs.push({
      pts: [V(TREE.x, baseY + 1.6, TREE.z), V(TREE.x + Math.cos(a) * L * 0.35, baseY + 0.6, TREE.z + Math.sin(a) * L * 0.35), V(TREE.x + Math.cos(a) * L * 0.75, baseY + 0.15, TREE.z + Math.sin(a) * L * 0.75), V(TREE.x + Math.cos(a) * L, baseY - 0.4, TREE.z + Math.sin(a) * L)],
      r0: 0.42, r1: 0.06, twigs: 0,
    });
  }
  const treeGeos: THREE.BufferGeometry[] = [];
  for (const L of limbs) {
    const curve = new THREE.CatmullRomCurve3(L.pts, false, 'catmullrom', 0.5);
    treeGeos.push(taperedTube(curve, L.pts.length * 6, L.r0 > 0.3 ? 9 : L.r0 > 0.1 ? 6 : 4, L.r0, L.r1, L.r0 > 0.3 ? 0.18 : 0.05, rand));
    for (let k = 0; k < L.twigs; k++) {
      const t = 0.5 + rand() * 0.5;
      const at = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      const d = tan.clone().add(V((rand() - 0.5) * 1.4, (rand() - 0.6) * 1.2, (rand() - 0.5) * 0.8)).normalize();
      treeGeos.push(gnarledTree(rand, { depth: 1, length: 0.9 + rand() * 1.2, radius: Math.max(0.025, L.r1 * 0.9), twist: 0.6, upBias: 0, children: [1, 2], spread: [25, 50] }, at, d));
    }
  }
  const barkMat = A
    ? silhouette(kit, { color: '#342434', shade: '#09060c', hi: '#5a4060', light: moonDir, rim: '#b07ae0', rimPower: 2.4, detail: { tex: bark!, repeat: [5, 2], amount: 0.55 }, fogMax: 0.7, grain: 0.0, sway: 0.05, swayHeight: 14 })
    : silhouette(kit, { color: '#0c0810', fogMax: 0.7, grain: 0.05, sway: 0.05, swayHeight: 14 });
  const tree = new THREE.Mesh(merge(treeGeos), barkMat);
  scene.add(tree);

  /* ------------------------------------------------------------- the owl */
  const owl = new THREE.Group();
  owl.name = 'owl';
  const inkM = A
    ? silhouette(kit, { color: '#3e2c2c', shade: '#0e080c', hi: '#6e5452', under: '#8a7262', light: moonDir, rim: '#d49af0', rimPower: 2.2, fogMax: 0.6 })
    : silhouette(kit, { color: '#0a0710', fogMax: 0.6 });
  const discM = A ? silhouette(kit, { color: '#9c8274', shade: '#3a2830', hi: '#c8aa98', light: moonDir, rim: '#e0b0ff', fogMax: 0.6 }) : inkM;
  const chestM = A ? silhouette(kit, { color: '#8a7062', shade: '#3e2c32', hi: '#b89a88', light: moonDir, rim: '#e0b0ff', fogMax: 0.6 }) : inkM;
  const featherM = A ? silhouette(kit, { color: '#2c2024', shade: '#080508', hi: '#54403e', light: moonDir, rim: '#c890e8', rimPower: 2.4, fogMax: 0.6 }) : inkM;
  const beakM = A ? silhouette(kit, { color: '#5a4c44', shade: '#1a1214', hi: '#a89078', light: moonDir, fogMax: 0.6 }) : inkM;
  const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // body: egg with a fuller chest, chest panel and talons gripping the twig
  const body = new THREE.Group();
  body.add(ball(0.2, inkM, V3(0, 0.22, 0), V3(1, 1.35, 0.92), 22));
  if (A) body.add(ball(0.15, chestM, V3(0, 0.2, 0.075), V3(0.95, 1.4, 0.62), 18));
  for (const s of [-1, 1]) {
    for (let k = -1; k <= 1; k++) body.add(cone(0.012, 0.06, beakM, V3(s * 0.06 + k * 0.016, -0.03, 0.05), 2.2, k * 0.25, 5));
    body.add(ball(0.035, A ? chestM : inkM, V3(s * 0.06, 0.0, 0.03), V3(1, 0.8, 1.2), 8));
  }
  bake(body);
  const headG = new THREE.Group();
  headG.position.y = 0.5;
  headG.add(ball(0.15, inkM, V3(0, 0, 0), V3(1.12, 0.95, 1), 22));
  for (const s of [-1, 1]) {
    if (A) headG.add(ball(0.072, discM, V3(s * 0.058, 0.005, 0.095), V3(1, 1.05, 0.42), 16));
    for (let k = 0; k < 2; k++) {
      const tuft = cone(0.04 - k * 0.012, 0.15 - k * 0.03, k ? featherM : inkM, V3(s * (0.085 + k * 0.02), 0.14 - k * 0.01, -0.01 - k * 0.02), -0.15, -s * (0.35 + k * 0.25), 6);
      headG.add(tuft);
    }
  }
  headG.add(cone(0.02, 0.06, beakM, V3(0, -0.03, 0.152), Math.PI - 0.45, 0, 7));
  bake(headG);
  const eyeMat = new THREE.MeshBasicMaterial({ color: A ? '#ffb43a' : '#ffcf52' });
  const pupilMat = new THREE.MeshBasicMaterial({ color: '#050305' });
  const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const mkEye = (s: number) => {
    const g = new THREE.Group();
    g.position.set(s * 0.058, 0.02, 0.135);
    if (A) {
      g.add(ball(0.034, eyeMat, V3(0, 0, 0), V3(1, 1, 0.45), 14));
      g.add(ball(0.019, pupilMat, V3(0, 0, 0.011), V3(1, 1, 0.4), 10));
      g.add(ball(0.006, glintMat, V3(s * -0.008, 0.009, 0.017), V3(1, 1, 1), 6));
    } else {
      const c = new THREE.Mesh(new THREE.CircleGeometry(0.036, 14), eyeMat);
      c.position.z = 0.012;
      g.add(c);
    }
    headG.add(g);
    return g;
  };
  const el1 = mkEye(-1);
  const el2 = mkEye(1);
  // wings: covert shell plus a fan of primary feathers that spread when flapping
  const mkWing = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.17, 0.36, -0.02);
    const w = ball(1, inkM, V3(0, -0.18, 0), V3(0.06, 0.25, 0.17), 14);
    pivot.add(w);
    for (let k = 0; k < 5; k++) {
      const f = ball(1, featherM, V3(side * 0.005, -0.3 - k * 0.012, -0.06 - k * 0.035), V3(0.022, 0.15, 0.045), 8);
      f.rotation.x = 0.25 + k * 0.08;
      pivot.add(f);
    }
    bake(pivot);
    return pivot;
  };
  const wingL = mkWing(-1);
  const wingR = mkWing(1);
  const tail = new THREE.Group();
  tail.position.set(0, 0.04, -0.13);
  for (let k = -2; k <= 2; k++) {
    const f = ball(1, featherM, V3(k * 0.022, -0.06, -0.02), V3(0.025, 0.11, 0.018), 8);
    f.rotation.set(-0.5, 0, k * 0.12);
    tail.add(f);
  }
  bake(tail);
  owl.add(body, headG, wingL, wingR, tail);
  owl.scale.setScalar(1.35);
  if (A) addOutlines(owl, outlineMaterial('#060308', 0.012));
  const perch = P(0.2, 8.27);
  owl.position.copy(perch);
  scene.add(owl);

  let owlState: 'perched' | 'flying' = 'perched';
  let flyT = 0;
  const FLY = 10;
  const circleC = V(TREE.x + 2, perch.y + 3, TREE.z + 2);
  let blink = 3;
  let headYaw = 0;
  const owlPos = new THREE.Vector3();
  const flyPath = (u: number, out: THREE.Vector3) => {
    const a = Math.PI * 0.5 + u * Math.PI * 2;
    out.set(circleC.x + Math.cos(a) * 11, circleC.y + Math.sin(u * Math.PI * 3) * 2, circleC.z + Math.sin(a) * 11);
    return out;
  };

  const hootSpot: Interactable = {
    id: 'owl',
    label: 'Hoot to the owl',
    kind: 'action',
    pos: V(TREE.x + 3, heightAt(TREE.x + 3, TREE.z + 3), TREE.z + 3),
    radius: 8,
    available: () => owlState === 'perched',
    onStart: () => {
      audio.hoot();
      setTimeout(() => {
        owlState = 'flying';
        flyT = 0;
      }, 1300);
    },
  };

  /* ------------------------------------------------------- more old trees */
  const variants = [0, 1, 2].map((i) =>
    gnarledTree(rng(300 + i), { depth: 4, length: 4.2 + i * 0.6, radius: 0.32, twist: 0.75, upBias: 0.18, children: [2, 3], spread: [22, 50], droop: 0.05, roots: A ? 5 : 0 }),
  );
  const items: { x: number; y: number; z: number; ry: number; s: number }[][] = [[], [], []];
  const colliders: { x: number; z: number; r: number }[] = [circle(TREE.x, TREE.z, 1.2)];
  const spawn = { x: 0, z: 0, yaw: 0, pitch: 0.46, fov: 54 };
  for (let i = 0; i < 40 && items.flat().length < (low ? 12 : 18); i++) {
    const a = rand() * Math.PI * 2;
    const d = 22 + rand() * 70;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 4) continue;
    if (z < -5 && Math.abs(x) < 26 && z > -60) continue; // keep the moon view clear
    const vi = Math.floor(rand() * 3);
    const s = 0.8 + rand() * 0.6;
    items[vi].push({ x, y: heightAt(x, z) - 0.2, z, ry: rand() * 6.28, s });
    colliders.push(circle(x, z, 0.4 * s));
  }
  const oldMat = A
    ? silhouette(kit, { color: '#2c1e2a', shade: '#09060c', light: moonDir, rim: '#8a5cb8', rimPower: 2.6, detail: { tex: bark!, repeat: [3, 1.5], amount: 0.5 }, fogMax: 0.85, sway: 0.06, swayHeight: 8 })
    : silhouette(kit, { color: '#0c0810', fogMax: 0.85, sway: 0.06, swayHeight: 8 });
  variants.forEach((g, i) => items[i].length && scene.add(instanced(g, oldMat, items[i])));

  /* ---------------------------------------------------------------- grass */
  const grassGeo = (() => {
    const a = new THREE.PlaneGeometry(1, 1);
    a.translate(0, 0.5, 0);
    const b = a.clone().rotateY(Math.PI / 2);
    return merge([a, b]);
  })();
  const grassMat = silhouette(
    kit,
    A
      ? { color: '#0c0614', tip: '#43285e', map: grassTexture(), alphaTest: 0.5, sway: 0.14, swayHeight: 1, swayFreq: 1.4, fogMax: 0.7, side: THREE.DoubleSide, light: moonDir, trans: '#3a1a4a' }
      : { color: '#0c0810', map: grassTexture(), alphaTest: 0.5, sway: 0.14, swayHeight: 1, swayFreq: 1.4, fogMax: 0.7, side: THREE.DoubleSide },
  );
  const tufts: { x: number; y: number; z: number; ry: number; s: number; sy: number }[] = [];
  for (let i = 0; i < (low ? 900 : 2000); i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * 75;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 1.5) continue;
    if (Math.hypot(x - spawn.x, z - spawn.z) < 2.5) continue;
    const big = Math.hypot(x - TREE.x, z - TREE.z) < 6;
    tufts.push({ x, y: heightAt(x, z) - 0.05, z, ry: rand() * Math.PI, s: (big ? 1.2 : 0.6) + rand() * 0.7, sy: 0.7 + rand() * 0.9 });
  }
  if (!lawn) scene.add(instanced(grassGeo, grassMat, tufts));

  /* ------------------------------------------------------------ fireflies */
  const flies = drift(kit, {
    count: low ? 90 : 170,
    rand,
    box: [56, 7, 56],
    color: A ? '#ffe9a8' : '#ffc4ee',
    size: [0.5, 1.1],
    wander: 1.4,
    additive: true,
    glow: glowTexture(),
    flicker: 0.8,
  });
  scene.add(flies);

  /* ------------------------------------------------- bushes, flowers, fungi */
  const bushMat = A
    ? silhouette(kit, { color: '#3a2a5a', shade: '#0e0818', hi: '#6a4a8a', light: moonDir, rim: '#c890f0', rimPower: 2.4, map: leafCluster(), alphaTest: 0.5, mapShade: [0.55, 1.2], side: THREE.DoubleSide, fogMax: 0.8, sway: 0.05, swayHeight: 1.5 })
    : silhouette(kit, { color: '#0c0810', fogMax: 0.8 });
  const bushGeos = [0, 1].map((i) => (A ? foliageBall(rand, 0.8 + i * 0.3, 24 + i * 6) : bush(rand)));
  const bushSpots: { x: number; y: number; z: number; ry: number; s: number }[][] = [[], []];
  for (let i = 0; i < (low ? 24 : 44); i++) {
    const a = rand() * Math.PI * 2, d = 10 + rand() * 70;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 1) continue;
    if (z < -4 && Math.abs(x) < 16 && z > -40) continue;
    bushSpots[i % 2].push({ x, y: heightAt(x, z) - 0.15, z, ry: rand() * 6.28, s: 0.8 + rand() * 1.0 });
  }
  bushGeos.forEach((g, i) => bushSpots[i].length && scene.add(instanced(g, bushMat, bushSpots[i])));

  const tint = (mesh: THREE.InstancedMesh, colors: string[]) => {
    const c = new THREE.Color();
    for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, c.set(colors[i % colors.length]));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  const stemMat = A ? silhouette(kit, { color: '#2a1838', fogMax: 0.75 }) : silhouette(kit, { color: '#0c0810', fogMax: 0.75 });
  const glowMat = silhouette(kit, { color: '#ffffff', fogMax: A ? 0.4 : 0.6, grain: 0.02 });

  const shroom = mushroom();
  const shroomSpots: { x: number; y: number; z: number; ry: number; s: number }[] = [];
  const clusters = [[TREE.x + 1.6, TREE.z + 1.4], [TREE.x - 1.2, TREE.z + 2.0], [POND.x - POND.r - 1, POND.z - 2], [POND.x + 3, POND.z + POND.r + 1.5]];
  for (let i = 0; i < 10; i++) {
    const a = rand() * Math.PI * 2, d = 8 + rand() * 50;
    clusters.push([Math.cos(a) * d, Math.sin(a) * d]);
  }
  for (const [cx, cz] of clusters) {
    const n = 4 + Math.floor(rand() * 5);
    for (let k = 0; k < n; k++) {
      const x = cx + (rand() - 0.5) * 1.6, z = cz + (rand() - 0.5) * 1.6;
      if (Math.hypot(x - POND.x, z - POND.z) < POND.r - 0.5) continue;
      shroomSpots.push({ x, y: heightAt(x, z) - 0.02, z, ry: rand() * 6.28, s: 0.7 + rand() * 1.3 });
    }
  }
  scene.add(instanced(shroom.stem, stemMat, shroomSpots));
  const caps = instanced(shroom.cap, glowMat, shroomSpots);
  tint(caps, A ? ['#6ff2ff', '#ff86d8', '#9ffcff', '#c79bff'] : ['#f2b6d8', '#f6d2e6', '#e8a6cf']);
  scene.add(caps);

  const fl = flower();
  const flowerSpots: { x: number; y: number; z: number; ry: number; s: number }[] = [];
  for (let i = 0; i < (low ? 140 : 280); i++) {
    const a = rand() * Math.PI * 2, d = 3 + Math.sqrt(rand()) * 60;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r) continue;
    flowerSpots.push({ x, y: heightAt(x, z) - 0.02, z, ry: rand() * 6.28, s: 0.8 + rand() * 0.8 });
  }
  scene.add(instanced(fl.stem, stemMat, flowerSpots));
  const heads = instanced(fl.head, glowMat, flowerSpots);
  tint(heads, A ? ['#e2c6ff', '#ffffff', '#ffb8e6', '#b9a4ff'] : ['#f4eef6', '#dcc4ec', '#f3c8de']);
  scene.add(heads);

  const padMat = A
    ? silhouette(kit, { color: '#2c5a3e', shade: '#12261c', light: moonDir, rim: '#c8a0f0', rimPower: 3, fogMax: 0.8, grain: 0.02 })
    : silhouette(kit, { color: '#160c1e', fogMax: 0.8 });
  const pads: { x: number; y: number; z: number; ry: number; s: number }[] = [];
  for (let i = 0; i < 18; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * (POND.r + 1.5);
    pads.push({ x: POND.x + Math.cos(a) * d, y: pondLevel + 0.02, z: POND.z + Math.sin(a) * d, ry: rand() * 6.28, s: 0.6 + rand() * 0.8 });
  }
  scene.add(instanced(lilyPad(), padMat, pads));

  /* ---------------------------------------------------------------- fauna */
  const bats = flock(kit, rand, low ? 8 : 14, V(TREE.x + 5, perch.y + 5, TREE.z - 6), 13, A ? '#120a16' : '#0a0710', { shape: 'bat', flap: 17, speed: 0.32, spread: 7, size: 0.9 });
  scene.add(bats.mesh);

  const critters: Creature[] = [];
  const fur = A
    ? {
        body: silhouette(kit, { color: '#8a5a40', shade: '#2a1818', hi: '#b47a56', under: '#e6d6c4', light: moonDir, rim: '#d0a0ff', rimPower: 2.4, fogMax: 0.75 }),
        accent: silhouette(kit, { color: '#f0e8ec', shade: '#6a5878', light: moonDir, fogMax: 0.75 }),
        dark: silhouette(kit, { color: '#24161a', shade: '#0a0608', light: moonDir, fogMax: 0.75 }),
        horn: silhouette(kit, { color: '#9a8474', shade: '#3a2c2c', hi: '#d0bca8', light: moonDir, rim: '#d0a0ff', fogMax: 0.75 }),
        inner: silhouette(kit, { color: '#d8a0a0', shade: '#6a4450', light: moonDir, fogMax: 0.75, shadow: false }),
        eye: silhouette(kit, { color: '#050306', fogMax: 0.75, shadow: false }),
        glint: silhouette(kit, { color: '#ffffff', fogMax: 0.75, shadow: false }),
      }
    : { body: silhouette(kit, { color: '#0a0710', fogMax: 0.7 }) };
  const dry = (x: number, z: number) => Math.hypot(x - POND.x, z - POND.z) > POND.r + 0.5;
  for (let i = 0; i < 2; i++) {
    const d = wanderer(deer(fur, i === 0), { home: { x: POND.x - 4 + i * 6, z: POND.z + 6, r: 18 }, speed: 0.9, flee: 9, fleeSpeed: 5.5, surfaceAt: heightAt, ok: dry, idle: [4, 10], rand, cull: 90 });
    if (A) addOutlines(d.root, outlineMaterial('#0a0608', 0.016));
    scene.add(d.root);
    critters.push(d);
  }
  const bunny = A
    ? {
        body: silhouette(kit, { color: '#94848e', shade: '#2e2430', hi: '#bcaab6', under: '#ece4ee', light: moonDir, rim: '#e0b0ff', fogMax: 0.75 }),
        accent: silhouette(kit, { color: '#f4eef6', shade: '#7a6c80', light: moonDir, fogMax: 0.75 }),
        inner: silhouette(kit, { color: '#ecb8c8', shade: '#7a5060', light: moonDir, fogMax: 0.75, shadow: false }),
        eye: silhouette(kit, { color: '#050306', fogMax: 0.75, shadow: false }),
        glint: silhouette(kit, { color: '#ffffff', fogMax: 0.75, shadow: false }),
      }
    : { body: silhouette(kit, { color: '#0a0710', fogMax: 0.7 }) };
  for (let i = 0; i < (low ? 3 : 5); i++) {
    const a = rand() * Math.PI * 2, dd = 12 + rand() * 35;
    const r = wanderer(hare(bunny, 0.85), { home: { x: Math.cos(a) * dd, z: Math.sin(a) * dd, r: 12 }, speed: 1.3, flee: 4, fleeSpeed: 4.8, hop: 0.2, surfaceAt: heightAt, ok: dry, idle: [1, 5], rand, cull: 55 });
    if (A) addOutlines(r.root, outlineMaterial('#0a0608', 0.012));
    scene.add(r.root);
    critters.push(r);
  }

  /* ------------------------------------------------------------- memories */
  const mem = (x: number, z: number) => V(x, heightAt(x, z) + 1.3, z);
  const memories = [mem(-2.5, -7.5), mem(POND.x - 2, POND.z + POND.r + 2.5), mem(32, -22), mem(-26, 12), mem(-14, -42), mem(24, 34)];

  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  return {
    kit,
    surfaceAt: heightAt,
    walkable: (x, z) => Math.hypot(x - POND.x, z - POND.z) > POND.r - 1.5,
    colliders,
    bounds: { x: 0, z: 0, r: 105 },
    spawn,
    memories,
    memoryColor: '#ffb5ea',
    interactables: [hootSpot],
    ambience: 'night',
    post: A
      ? { warp: 0, grain: 0, vignette: 0.32, bloom: 0.9, threshold: 0.66, saturation: 1.1, rays: 0.32, flare: 0.3, lightColor: '#eccaff' }
      : { warp: 1.1, grain: 0.5, vignette: 0.28 },
    lightDir: moonDir,
    shadowDir: A ? new THREE.Vector3(moonDir.x, 0, moonDir.z).normalize().multiplyScalar(Math.cos((28 * Math.PI) / 180)).setY(Math.sin((28 * Math.PI) / 180)) : undefined,
    followCamera: follow,
    update(t, dt, f) {
      (flies.material as THREE.ShaderMaterial).uniforms.uCenter.value.set(f.camera.position.x, f.playerPos.y + 2.5, f.camera.position.z);
      bats.update(t, dt);
      lawn?.update(f.camera.position);
      for (const c of critters) c.update(t, dt, f.playerPos);

      // owl: blink, follow the player with its head, fly when greeted
      blink -= dt;
      const closed = blink < 0.12;
      el1.scale.y = el2.scale.y = closed ? 0.1 : 1;
      if (blink < 0) blink = 2.5 + rand() * 4;

      let flap = 0;
      if (owlState === 'flying') {
        flyT += dt;
        const u = Math.min(1, flyT / FLY);
        flyPath(u, owlPos);
        const lead = smoothstep(0, 0.14, u) * (1 - smoothstep(0.86, 1, u));
        owl.position.lerpVectors(perch, owlPos, lead);
        flyPath(Math.min(1, u + 0.01), tmp);
        tmp2.lerpVectors(perch, tmp, lead).sub(owl.position);
        if (tmp2.lengthSq() > 1e-6) owl.rotation.y = Math.atan2(tmp2.x, tmp2.z);
        flap = lead;
        if (u >= 1) {
          owlState = 'perched';
          owl.position.copy(perch);
        }
      } else {
        owl.rotation.y += (0 - owl.rotation.y) * (1 - Math.exp(-dt * 3));
      }
      const beat = Math.sin(t * 13);
      wingL.rotation.z = -(flap * (1.25 + beat * 0.65));
      wingR.rotation.z = flap * (1.25 + beat * 0.65);
      body.rotation.x = flap * 0.5;

      // head tracks you, owl-style, up to ~150 degrees
      const dx = f.camera.position.x - owl.position.x;
      const dz = f.camera.position.z - owl.position.z;
      let want = Math.atan2(dx, dz) - owl.rotation.y;
      want = Math.atan2(Math.sin(want), Math.cos(want));
      want = THREE.MathUtils.clamp(want, -2.6, 2.6) * (1 - flap);
      headYaw += (want - headYaw) * (1 - Math.exp(-dt * 4));
      headG.rotation.y = headYaw;
      headG.rotation.z = Math.sin(t * 0.7) * 0.06 * (1 - flap);
    },
  };
}
