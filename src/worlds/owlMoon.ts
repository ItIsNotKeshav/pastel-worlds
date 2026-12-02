import * as THREE from 'three';
import { makeKit, skyDome, silhouette, groundMaterial, waterMaterial, stars, drift } from '../engine/materials';
import { terrain, merge, placed, gnarledTree, taperedTube, instanced } from '../engine/geo';
import { splatAtlas, glowTexture, grassTexture } from '../engine/textures';
import { rng, simplex2, fbm2, smoothstep, range } from '../engine/noise';
import { circle } from './common';
import type { BuildCtx, Interactable, World } from '../engine/types';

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
  float ang = atan(dot(off, right), -dot(off, up)); // seam points at the ground
  // strokes laid in circles round the moon, as in the drawing
  float circ = vnoise(vec2(ang * 3.2, r * 8.0)) * 0.6 + vnoise(vec2(ang * 10.0, r * 28.0)) * 0.4;
  float rr = r + (circ - 0.5) * 0.4;
  vec3 c = rings(rr);
  c *= 0.88 + 0.22 * circ;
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
  vec3 base = vec3(0.065, 0.035, 0.1) + (s - 0.5) * 0.045 + (s2 - 0.5) * 0.02;
  vec3 mflat = normalize(vec3(uMoonDir.x, 0.45, uMoonDir.z));
  float rim = pow(max(dot(n, mflat), 0.0), 5.0);
  base += vec3(0.34, 0.15, 0.4) * rim * 0.32;
  return base;
}
`;

export default function build(ctx: BuildCtx): World {
  const { scene, quality, audio } = ctx;
  const low = quality === 'low';
  const rand = rng(1999);
  const n1 = simplex2(51);
  const n2 = simplex2(52);

  const el = (24 * Math.PI) / 180;
  const moonDir = new THREE.Vector3(0, Math.sin(el), -Math.cos(el));
  const moonR = 0.245;
  const kit = makeKit(SKY, { uMoonDir: { value: moonDir }, uMoonR: { value: moonR } }, [30, 210], low);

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

  scene.add(new THREE.Mesh(terrain(heightAt, 520, low ? 130 : 170), groundMaterial(kit, GROUND, 0.75)));
  const pond = new THREE.Mesh(new THREE.CircleGeometry(POND.r + 3.5, 40).rotateX(-Math.PI / 2), waterMaterial(kit, { tint: '#f2e6f6', dark: 0.25, waveAmp: 0.12, scale: 2.2 }));
  pond.position.set(POND.x, pondLevel, POND.z);
  scene.add(pond);

  const sky = skyDome(kit);
  scene.add(sky);
  const starPts = stars(kit, {
    count: low ? 1300 : 2400,
    rand,
    size: [3.6, 17],
    atlas: splatAtlas(),
    bigShare: 0.08,
    accept: (d) => Math.acos(Math.min(1, d.dot(moonDir))) > moonR * 1.06,
  });
  scene.add(starPts);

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
    { pts: [V(TREE.x + 0.2, g0 + 6.3, TREE.z - 0.3), P(-4.2, 6.6, 0.3), P(-2.8, 6.95), P(-1.6, 7.5), P(-1.0, 8.3), P(-0.73, 9.1), P(-0.18, 9.9), P(0.73, 10.3), P(1.63, 10.0), P(2.4, 9.4), P(2.9, 8.3, 0.3)], r0: 0.44, r1: 0.12, twigs: 0 },
    // twigs reaching straight up from the top of the S
    { pts: [P(-0.3, 9.8), P(-0.7, 11.4), P(-0.55, 13.0), P(-0.95, 14.4)], r0: 0.13, r1: 0.035, twigs: 2 },
    { pts: [P(0.9, 10.3), P(0.75, 11.8), P(0.95, 13.2), P(0.7, 14.2)], r0: 0.12, r1: 0.035, twigs: 2 },
    // hanging twig where the owl perches
    { pts: [P(-0.95, 8.5), P(-0.2, 8.3), P(0.55, 8.2), P(1.0, 7.7), P(1.1, 7.2)], r0: 0.08, r1: 0.03, twigs: 1 },
    // lower limb forking down below the centre of the moon
    { pts: [P(-1.6, 7.5), P(-1.3, 6.4), P(-1.0, 5.5), P(-0.75, 4.85)], r0: 0.16, r1: 0.04, twigs: 3 },
    // upper-left twig
    { pts: [P(-2.6, 7.0), P(-2.9, 8.3), P(-3.1, 9.6), P(-3.35, 10.9)], r0: 0.12, r1: 0.03, twigs: 2 },
    // drooping twigs on the right side of the arc
    { pts: [P(1.6, 10.0), P(2.4, 9.5), P(3.0, 8.6), P(3.3, 7.8)], r0: 0.08, r1: 0.02, twigs: 3 },
    { pts: [P(2.4, 9.4), P(3.0, 8.4), P(3.2, 7.4), P(3.1, 6.6)], r0: 0.08, r1: 0.02, twigs: 2 },
    { pts: [P(2.9, 8.3), P(3.4, 7.6), P(3.6, 6.8), P(3.5, 6.2)], r0: 0.07, r1: 0.02, twigs: 2 },
    // a big limb reaching back and left, so the tree reads from behind
    { pts: [V(TREE.x, baseY + 7.5, TREE.z), V(TREE.x - 2, baseY + 9, TREE.z - 2.5), V(TREE.x - 3.5, baseY + 9.5, TREE.z - 5.5), V(TREE.x - 4, baseY + 11, TREE.z - 8)], r0: 0.35, r1: 0.1, twigs: 4 },
    { pts: [V(TREE.x, baseY + 10, TREE.z), V(TREE.x - 1.2, baseY + 12, TREE.z + 1.5), V(TREE.x - 2.2, baseY + 14, TREE.z + 2.5)], r0: 0.25, r1: 0.07, twigs: 3 },
  ];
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
  const barkMat = silhouette(kit, { color: '#0c0810', fogMax: 0.7, grain: 0.05, sway: 0.05, swayHeight: 14 });
  const tree = new THREE.Mesh(merge(treeGeos), barkMat);
  scene.add(tree);

  /* ------------------------------------------------------------- the owl */
  const owl = new THREE.Group();
  const inkM = silhouette(kit, { color: '#0a0710', fogMax: 0.6 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), inkM);
  body.scale.set(1, 1.35, 0.9);
  body.position.y = 0.22;
  const headG = new THREE.Group();
  headG.position.y = 0.5;
  const headM = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), inkM);
  headM.scale.set(1.1, 0.95, 1);
  const tuftGeo = new THREE.ConeGeometry(0.045, 0.14, 5);
  const tl = new THREE.Mesh(tuftGeo, inkM);
  tl.position.set(-0.08, 0.15, 0);
  tl.rotation.z = 0.35;
  const tr = new THREE.Mesh(tuftGeo, inkM);
  tr.position.set(0.08, 0.15, 0);
  tr.rotation.z = -0.35;
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#ffcf52' });
  const eyeGeo = new THREE.CircleGeometry(0.036, 12);
  const el1 = new THREE.Mesh(eyeGeo, eyeMat);
  el1.position.set(-0.058, 0.02, 0.142);
  const el2 = new THREE.Mesh(eyeGeo, eyeMat);
  el2.position.set(0.058, 0.02, 0.142);
  headG.add(headM, tl, tr, el1, el2);
  const wingGeo = new THREE.SphereGeometry(1, 10, 8);
  const mkWing = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.17, 0.36, -0.02);
    const w = new THREE.Mesh(wingGeo, inkM);
    w.scale.set(0.055, 0.26, 0.17);
    w.position.y = -0.2;
    pivot.add(w);
    return pivot;
  };
  const wingL = mkWing(-1);
  const wingR = mkWing(1);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 5), inkM);
  tail.position.set(0, 0.02, -0.12);
  tail.rotation.x = 2.6;
  owl.add(body, headG, wingL, wingR, tail);
  owl.scale.setScalar(1.35);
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
    gnarledTree(rng(300 + i), { depth: 4, length: 4.2 + i * 0.6, radius: 0.32, twist: 0.75, upBias: 0.18, children: [2, 3], spread: [22, 50], droop: 0.05 }),
  );
  const items: { x: number; y: number; z: number; ry: number; s: number }[][] = [[], [], []];
  const colliders: { x: number; z: number; r: number }[] = [circle(TREE.x, TREE.z, 1.2)];
  const spawn = { x: 0, z: 0, yaw: 0, pitch: 0.36 };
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
  const oldMat = silhouette(kit, { color: '#0c0810', fogMax: 0.85, sway: 0.06, swayHeight: 8 });
  variants.forEach((g, i) => items[i].length && scene.add(instanced(g, oldMat, items[i])));

  /* ---------------------------------------------------------------- grass */
  const grassGeo = (() => {
    const a = new THREE.PlaneGeometry(1, 1);
    a.translate(0, 0.5, 0);
    const b = a.clone().rotateY(Math.PI / 2);
    return merge([a, b]);
  })();
  const grassMat = silhouette(kit, { color: '#0c0810', map: grassTexture(), alphaTest: 0.5, sway: 0.14, swayHeight: 1, swayFreq: 1.4, fogMax: 0.7, side: THREE.DoubleSide });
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
  scene.add(instanced(grassGeo, grassMat, tufts));

  /* ------------------------------------------------------------ fireflies */
  const flies = drift(kit, {
    count: low ? 90 : 170,
    rand,
    box: [56, 7, 56],
    color: '#ffc4ee',
    size: [0.5, 1.1],
    wander: 1.4,
    additive: true,
    glow: glowTexture(),
    flicker: 0.8,
  });
  scene.add(flies);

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
    post: { warp: 2.2, grain: 0.9, vignette: 0.3 },
    followCamera: [sky, starPts],
    update(t, dt, f) {
      (flies.material as THREE.ShaderMaterial).uniforms.uCenter.value.set(f.camera.position.x, f.playerPos.y + 2.5, f.camera.position.z);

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
