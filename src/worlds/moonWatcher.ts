import * as THREE from 'three';
import { makeKit, skyDome, silhouette, groundMaterial, stars, drift, cloudLayer, outlineMaterial, addOutlines, type CloudItem } from '../engine/materials';
import { terrain, merge, placed, gnarledTree, taperedTube } from '../engine/geo';
import { splatAtlas, glowTexture, cloudAtlas, barkTexture, detailTexture } from '../engine/textures';
import { rng, simplex2, fbm2, smoothstep, range } from '../engine/noise';
import { shootingStars, circle } from './common';
import { MOON } from '../engine/glsl';
import { pine } from './flora';
import { fox, hare, wanderer, type Creature } from './fauna';
import { instanced } from '../engine/geo';
import type { BuildCtx, Interactable, World } from '../engine/types';

/*
 * The Moon Watcher: a snowy mountaintop above a sea of clouds. A long beam
 * juts out over the drop and a hooded figure sits at its end, watching the
 * moon. Spawn reproduces the drawing; walk the beam and sit beside them.
 */

const SKY = /* glsl */ `
uniform vec3 uMoonDir; uniform float uMoonR; uniform vec3 uGlowDir;
vec3 haze(){ return vec3(0.60, 0.77, 0.91); }
vec3 skyColor(vec3 dir){
  float cm = clamp(dot(dir, uMoonDir), -1.0, 1.0);
  float md = acos(cm);
  float n = fbm3(dir * 6.0);
  float n2 = vnoise3(dir * 48.0);
  // the blue glow: round the moon and spilling down-left to the horizon
  float g1 = exp(-pow(md / 0.46, 2.0));
  float g2 = exp(-pow(acos(clamp(dot(dir, uGlowDir), -1.0, 1.0)) / 0.36, 2.0)) * 0.85;
  float g = smoothstep(0.2, 0.62, max(g1, g2) + (n - 0.5) * 0.22);
  vec3 black = vec3(0.022, 0.024, 0.034) + (n2 - 0.5) * 0.012;
  vec3 deep = vec3(0.08, 0.29, 0.71);
  vec3 bright = vec3(0.16, 0.44, 0.86);
  vec3 c = mix(black, mix(deep, bright, smoothstep(0.2, 0.9, g1)), g);
  c *= 0.95 + 0.1 * n2;
  // pale rings round the moon, stroked in circles
  float r = md / uMoonR;
  float ring = smoothstep(1.75, 1.0, r) * (0.55 + 0.45 * sin(r * 20.0 + n * 4.0));
  c = mix(c, vec3(0.6, 0.77, 0.93), ring * 0.5);
  // moon disc with a pale blue crescent of shading inside the rim
  vec3 off = dir - uMoonDir * cm;
  float side = dot(normalize(off + 1e-5), normalize(vec3(-uMoonDir.z, -0.6, uMoonDir.x)));
  float shade = smoothstep(0.5, 0.97, r) * (0.55 + 0.45 * side) * (0.6 + 0.6 * n);
  vec3 moon = mix(vec3(0.97, 0.96, 0.93), vec3(0.68, 0.8, 0.88), clamp(shade, 0.0, 1.0));
  c = mix(c, moon, smoothstep(1.0, 0.975, r));
  // the cloud sea lights the bottom of the sky
  float low = 1.0 - smoothstep(0.0, 0.2, dir.y);
  c = mix(c, vec3(0.22, 0.5, 0.86), low * 0.4 * g);
  // below the horizon: far-off clouds
  c = mix(c, haze(), smoothstep(0.0, -0.008, dir.y));
  return c;
}
vec3 fogColor(vec3 dir){ return haze(); }
`;

const SNOW = /* glsl */ `
vec3 groundColor(vec3 wp, vec3 n, vec3 v){
  float steep = 1.0 - smoothstep(0.5, 0.78, n.y);
  float s = fbm(wp.xz * vec2(0.3, 1.7));
  float s2 = vnoise(wp.xz * vec2(0.7, 2.6));
  float lit = clamp(dot(n, normalize(uMoonDir + vec3(0.0, 0.8, 0.0))), 0.0, 1.0);
  float s3 = vnoise(wp.xz * vec2(1.3, 7.0));
  vec3 lo = vec3(0.34, 0.58, 0.81);
  vec3 hi = vec3(0.84, 0.92, 0.98);
  vec3 snow = mix(lo, hi, clamp(s * 0.75 + s2 * 0.25 + (s3 - 0.5) * 0.15 + lit * 0.32 - 0.24, 0.0, 1.0));
  float rs = fbm(vec2(wp.x + wp.z, wp.y * 2.5) * 0.6);
  vec3 rock = vec3(0.06, 0.11, 0.23) + (rs - 0.5) * 0.08;
  vec3 c = mix(snow, rock, steep);
  return c;
}
`;

const CLOUDS = /* glsl */ `
vec3 groundColor(vec3 wp, vec3 n, vec3 v){
  float t = uTime;
  float az = atan(dot(v, uCamRight), dot(v, uCamFwd));
  float strokes = vnoise(vec2(az * 38.0, v.y * 240.0));
  float b = fbm(wp.xz * 0.011 + vec2(t * 0.004, t * 0.001));
  float b2 = fbm(wp.xz * 0.045 - vec2(t * 0.01, 0.0));
  float k = smoothstep(0.32, 0.78, b * 0.6 + b2 * 0.4);
  vec3 lo = vec3(0.27, 0.53, 0.80);
  vec3 hi = vec3(0.82, 0.91, 0.98);
  vec3 c = mix(lo, hi, clamp(k * 0.85 + (strokes - 0.5) * 0.35 + 0.1, 0.0, 1.0));
  vec3 mflat = normalize(vec3(uMoonDir.x, 0.0, uMoonDir.z));
  float glade = pow(max(dot(normalize(vec3(v.x, 0.0, v.z)), mflat), 0.0), 16.0);
  c += vec3(0.2, 0.24, 0.28) * glade * (0.35 + 0.65 * k);
  return c;
}
`;

/* ------------------------------------------------------------- anime look */

const SKY_ANIME = MOON + /* glsl */ `
uniform vec3 uMoonDir; uniform float uMoonR; uniform vec3 uGlowDir;
vec3 haze(){ return vec3(0.30, 0.44, 0.64); }
vec3 baseSky(vec3 dir){
  float e = asin(clamp(dir.y, -1.0, 1.0));
  vec3 c = mix(vec3(0.12, 0.24, 0.44), vec3(0.012, 0.026, 0.08), smoothstep(-0.02, 0.95, e));
  float md = acos(clamp(dot(dir, uMoonDir), -1.0, 1.0));
  c += vec3(0.14, 0.28, 0.56) * exp(-md * md / 0.22) * 0.6;
  c += vec3(0.45, 0.58, 0.85) * exp(-md * md / 0.03) * 0.3;
  return c;
}
vec3 skyColor(vec3 dir){
  vec3 c = baseSky(dir);
  float e = asin(clamp(dir.y, -1.0, 1.0));
  // the milky way
  vec3 ax = normalize(vec3(0.55, 0.45, 0.7));
  float b = dot(dir, ax);
  float band = exp(-b * b / 0.02);
  if (band > 0.01) {
    float neb = fbm3(dir * 5.0);
    float dust = smoothstep(0.45, 0.75, fbm3(dir * 11.0 + 3.0));
    float core = exp(-b * b / 0.004);
    vec3 tint = mix(vec3(0.18, 0.24, 0.45), vec3(0.42, 0.3, 0.55), smoothstep(0.35, 0.7, fbm3(dir * 3.0 + 7.0)));
    c += tint * band * (0.35 + 0.65 * neb) * (1.0 - dust * 0.7) * 0.6 * smoothstep(0.02, 0.35, e);
    c += vec3(0.5, 0.48, 0.6) * core * neb * (1.0 - dust) * 0.18 * smoothstep(0.02, 0.35, e);
  }
  c = mix(c, haze(), (1.0 - smoothstep(0.0, 0.09, dir.y)) * 0.5);
  vec2 uv = moonUV(dir, uMoonDir, uMoonR);
  float r = length(uv);
  if (r < 1.02 && dot(dir, uMoonDir) > 0.0) {
    c = mix(c, moonSurface(uv, vec3(0.93, 0.96, 1.0)), smoothstep(1.0, 0.985, r));
  }
  c = mix(c, haze(), smoothstep(0.0, -0.008, dir.y));
  return c;
}
vec3 fogColor(vec3 dir){ return mix(haze(), baseSky(normalize(vec3(dir.x, 0.03, dir.z))), 0.4); }
`;

const SNOW_ANIME = /* glsl */ `
vec3 groundColor(vec3 wp, vec3 n, vec3 v){
  float steep = 1.0 - smoothstep(0.5, 0.78, n.y);
  vec3 L = normalize(uMoonDir + vec3(0.0, 0.35, 0.0));
  float tone = smoothstep(-0.15, 0.55, dot(n, L));
  float s = fbm(wp.xz * 0.12);
  vec4 dt = texture2D(uGDetail, wp.xz * vec2(0.05, 0.18));
  vec4 dt2 = texture2D(uGDetail, wp.xz * 0.5);
  float rip = dt.b * 0.7 + dt2.r * 0.3;
  vec3 snow = mix(vec3(0.16, 0.25, 0.45), vec3(0.52, 0.63, 0.82), tone) * (0.88 + 0.12 * s + (rip - 0.5) * 0.12);
  vec4 rk = texture2D(uGDetail, vec2(wp.x + wp.z, wp.y) * 0.25);
  vec3 rock = mix(vec3(0.04, 0.06, 0.12), vec3(0.12, 0.17, 0.28), tone) * (0.75 + 0.4 * rk.g) * (1.0 - rk.a * 0.4);
  vec3 c = mix(snow, rock, steep);
  float dist = length(wp - cameraPosition);
  if (dist < 16.0) {
    vec2 g = wp.xz * 2.5;
    vec2 ci = floor(g);
    vec2 f = fract(g) - 0.5;
    vec2 o = vec2(hash12(ci), hash12(ci + 7.3)) - 0.5;
    float sp = step(0.9, hash12(ci + 3.1)) * smoothstep(0.07, 0.0, length(f - o * 0.6));
    sp *= (1.0 - smoothstep(3.0, 16.0, dist)) * (0.4 + 0.6 * sin(uTime * 2.0 + hash12(ci) * 40.0)) * (1.0 - steep);
    c += vec3(0.8, 0.9, 1.0) * max(sp, 0.0) * 1.1;
  }
  return c;
}
`;

const CLOUDS_ANIME = /* glsl */ `
vec3 groundColor(vec3 wp, vec3 n, vec3 v){
  float t = uTime;
  vec2 q = wp.xz * 0.009 + vec2(t * 0.003, t * 0.001);
  float b = fbm(q);
  float b2 = fbm(wp.xz * 0.04 - vec2(t * 0.008, 0.0));
  float dens = b * 0.65 + b2 * 0.35;
  vec2 mflat = normalize(uMoonDir.xz);
  float bl = fbm(q + mflat * 0.06);
  float lit = clamp(0.55 + (b - bl) * 3.0, 0.0, 1.0);
  float k = smoothstep(0.32, 0.72, dens);
  vec3 c = mix(vec3(0.04, 0.08, 0.18), mix(vec3(0.2, 0.29, 0.48), vec3(0.5, 0.6, 0.8), lit), k);
  float glade = pow(max(dot(normalize(vec3(v.x, 0.0, v.z)), normalize(vec3(uMoonDir.x, 0.0, uMoonDir.z))), 0.0), 14.0);
  c += vec3(0.28, 0.34, 0.45) * glade * (0.3 + 0.7 * k);
  return c;
}
`;

export default function build(ctx: BuildCtx): World {
  const { scene, quality } = ctx;
  const low = quality === 'low';
  const A = ctx.style === 'anime';
  const rand = rng(2008);
  const n1 = simplex2(31);
  const n2 = simplex2(32);

  const az = (22 * Math.PI) / 180;
  const el = (19 * Math.PI) / 180;
  const moonDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  const gaz = (-24 * Math.PI) / 180;
  const gel = (7 * Math.PI) / 180;
  const glowDir = new THREE.Vector3(Math.sin(gaz) * Math.cos(gel), Math.sin(gel), -Math.cos(gaz) * Math.cos(gel));
  const moonR = 0.15;
  const kit = makeKit(A ? SKY_ANIME : SKY, { uMoonDir: { value: moonDir }, uMoonR: { value: moonR }, uGlowDir: { value: glowDir } }, A ? [60, 900] : [70, 1100], low);
  (kit.uniforms.uShadowTint.value as THREE.Color).setRGB(0.58, 0.64, 0.86);
  if (A) kit.uniforms.uGDetail.value = detailTexture();
  const SNOW_G = A ? SNOW_ANIME : SNOW;

  /* ------------------------------------------------------- the mountaintop */
  const BEAM_Z = -12.5;
  const BEAM_X0 = -13.4;
  const BEAM_X1 = -1.5;
  const ROOT = { x: -13, z: BEAM_Z };

  const edgeSdf = (x: number, z: number) => {
    const island = Math.hypot(x + 20, z - 35) - (76 + n2(x * 0.02, z * 0.02) * 9);
    const main = -5.2 + n1(x * 0.07, 3.1) * 1.0 - z;
    const spur = Math.max(x - (-11.4 + n1(z * 0.09, 8.2) * 0.8), -24 + n1(x * 0.06, 1.7) * 2 - z);
    return Math.max(island, Math.min(main, spur));
  };
  const top = (x: number, z: number) => {
    // keep the ground low near the drop so the beam reads against the clouds
  let h = 0.45 + fbm2(n1, x * 0.03, z * 0.03, 3) * 1.1 * smoothstep(-7, 7, z);
    h += smoothstep(6, 80, z) * (7 + n2(x * 0.03, z * 0.03) * 4);
    h += smoothstep(-30, -95, x) * 4;
    h = Math.max(h, 0.1);
    const f = smoothstep(9, 3.5, Math.hypot(x - ROOT.x, z - ROOT.z));
    return h + (0.45 - h) * f;
  };
  const heightAt = (x: number, z: number) => {
    const d = edgeSdf(x, z);
    const drop = smoothstep(-0.6, 7, d);
    return top(x, z) * (1 - drop) - drop * 46 + drop * (1 - drop) * n1(x * 0.4, z * 0.4) * 3;
  };

  const ground = new THREE.Mesh(terrain(heightAt, 190, low ? 130 : 170, -20, 35), groundMaterial(kit, SNOW_G, 0.9));
  scene.add(ground);

  const clouds = new THREE.Mesh(new THREE.PlaneGeometry(3400, 3400).rotateX(-Math.PI / 2), groundMaterial(kit, A ? CLOUDS_ANIME : CLOUDS, 1));
  clouds.position.y = -38;
  scene.add(clouds);

  const sky = skyDome(kit);
  scene.add(sky);

  const atlas = splatAtlas();
  const starPts = stars(
    kit,
    A
      ? { count: low ? 500 : 900, rand, size: [2.2, 6.5], atlas, look: 'dot', bigShare: 0.08, minY: 0.06, color: '#eef4ff', accept: (d) => Math.acos(Math.min(1, d.dot(moonDir))) > moonR * 2.2 }
      : { count: low ? 1100 : 2100, rand, size: [3.4, 19], atlas, bigShare: 0.1, accept: (d) => Math.acos(Math.min(1, d.dot(moonDir))) > moonR * 1.08 },
  );
  scene.add(starPts);

  const meteors = shootingStars(kit, rand, 10, (d) => Math.acos(Math.min(1, d.dot(moonDir))) > moonR * 1.4);
  const follow: THREE.Object3D[] = [sky, starPts];
  if (A) {
    const atlasC = cloudAtlas(8);
    const pal = { lit: '#c6d4ee', shade: '#30406c', rim: '#f2f6ff', bottom: '#1c2850', backBody: '#2a3864', backRim: '#e8f0ff' };
    const moonTheta = Math.atan2(moonDir.x, -moonDir.z);
    const rel = (th: number) => Math.atan2(Math.sin(moonTheta - th), Math.cos(moonTheta - th));
    // towering moonlit cumulus far out over the cloud sea
    const R = 430;
    const sky2: CloudItem[] = [];
    const add = (deg: number, elev: number, wDeg: number, hDeg: number, cell: number) => {
      const th = (deg * Math.PI) / 180;
      const w = 2 * R * Math.tan(((wDeg * Math.PI) / 180) / 2), h = 2 * R * Math.tan(((hDeg * Math.PI) / 180) / 2);
      sky2.push({ pos: new THREE.Vector3(Math.sin(th) * R, R * Math.tan((elev * Math.PI) / 180) - h * 0.12, -Math.cos(th) * R), w, h, cell, flip: rel(th) < 0, back: smoothstep(0.9, 0.2, Math.abs(rel(th))) });
    };
    add(-40, -4.5, 28, 16, 0);
    add(60, -4, 30, 12, 1);
    add(110, -4.6, 24, 15, 0);
    add(170, -4.2, 34, 10, 1);
    add(230, -4.4, 26, 14, 0);
    add(290, -4.2, 32, 9, 1);
    const skyClouds = cloudLayer(kit, atlasC, sky2, pal);
    scene.add(skyClouds);
    follow.push(skyClouds);
    // puffy tops floating on the cloud sea around the mountain
    const sea: CloudItem[] = [];
    for (let i = 0; i < (low ? 22 : 40); i++) {
      const th = rand() * Math.PI * 2;
      const dist = 90 + Math.pow(rand(), 0.7) * 650;
      const x = -20 + Math.sin(th) * dist, z = 35 - Math.cos(th) * dist;
      const size = 30 + rand() * 90 + dist * 0.08;
      const cell = rand() < 0.5 ? 1 : rand() < 0.5 ? 2 : 3;
      const thv = Math.atan2(x, -z);
      sea.push({ pos: new THREE.Vector3(x, -44 + rand() * 4, z), w: size, h: size * (cell === 2 ? 0.45 : 0.62), cell, flip: rel(thv) < 0, back: smoothstep(0.9, 0.2, Math.abs(rel(thv))) * 0.8, opacity: 0.95 });
    }
    scene.add(cloudLayer(kit, atlasC, sea, pal, 0.85));
  }
  scene.add(meteors.group);

  /* ------------------------------------------------------------- the beam */
  const ink = A
    ? silhouette(kit, { color: '#0c1220', shade: '#05080f', light: moonDir, rim: '#4f78b8', rimPower: 2.4, fogMax: 0.6, grain: 0.02 })
    : silhouette(kit, { color: '#07070c', fogMax: 0.6, grain: 0.05 });
  const beamTop = 0.45 + 0.18;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(BEAM_X1 - BEAM_X0, 0.18, 0.26), ink);
  beam.position.set((BEAM_X0 + BEAM_X1) / 2, 0.45 + 0.09, BEAM_Z);
  scene.add(beam);
  // a single strut braced against the cliff face
  const strutCurve = new THREE.LineCurve3(new THREE.Vector3(-11.4, -3.2, BEAM_Z), new THREE.Vector3(-6.4, 0.42, BEAM_Z));
  scene.add(new THREE.Mesh(taperedTube(strutCurve, 2, 5, 0.08, 0.07), ink));

  /* ----------------------------------------------------------- the figure */
  const figure = new THREE.Group();
  const cap = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const len = a.distanceTo(b);
    const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 3, 8);
    const m = new THREE.Mesh(g, ink);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return m;
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // seated on the beam, facing local +x; legs dangle over the edge
  figure.add(cap(V(0, 0.16, 0), V(0.06, 0.6, 0), 0.17));
  figure.add(cap(V(0.02, 0.1, 0.09), V(0.38, 0.11, 0.09), 0.075));
  figure.add(cap(V(0.02, 0.1, -0.09), V(0.38, 0.11, -0.09), 0.075));
  figure.add(cap(V(0.4, 0.08, 0.09), V(0.43, -0.36, 0.1), 0.06));
  figure.add(cap(V(0.4, 0.08, -0.09), V(0.45, -0.34, -0.08), 0.06));
  figure.add(cap(V(0.43, -0.42, 0.1), V(0.56, -0.43, 0.1), 0.045));
  figure.add(cap(V(0.45, -0.4, -0.08), V(0.58, -0.41, -0.08), 0.045));
  figure.add(cap(V(0.0, 0.6, 0.17), V(-0.26, 0.05, 0.13), 0.05)); // arm propped behind
  figure.add(cap(V(0.04, 0.58, -0.17), V(0.3, 0.2, -0.1), 0.05)); // arm on lap
  const head = new THREE.Group();
  head.position.set(0.08, 0.82, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), ink);
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 8), ink);
  hood.position.set(-0.1, 0.12, 0);
  hood.rotation.z = 0.85;
  head.add(skull, hood);
  figure.add(head);
  const figX = -2.45;
  figure.position.set(figX, beamTop, BEAM_Z);
  figure.scale.setScalar(1.12);
  const faceYaw = 0.55; // three-quarter profile, as in the drawing
  figure.rotation.y = faceYaw;
  if (A) addOutlines(figure, outlineMaterial('#04060c', 0.012));
  scene.add(figure);
  const headToMoon = Math.atan2(-moonDir.z, moonDir.x) - faceYaw; // turn the head toward the moon
  head.rotation.y = headToMoon;
  head.rotation.z = 0.32; // chin up

  /* ------------------------------------------------- posts leading to beam */
  const postCurve = new THREE.CatmullRomCurve3([V(-3, 0, 7), V(-9, 0, 2), V(-15, 0, -4), V(-16, 0, -8.5), V(-14.4, 0, -11.7)]);
  const postGeos: THREE.BufferGeometry[] = [];
  const ropePts: THREE.Vector3[] = [];
  const posts = 9;
  for (let i = 0; i < posts; i++) {
    const p = postCurve.getPointAt(i / (posts - 1));
    const y = heightAt(p.x, p.z);
    const h = 1.1 + rand() * 0.25;
    const g = new THREE.CylinderGeometry(0.05, 0.065, h, 5);
    g.translate(0, h / 2 - 0.1, 0);
    g.rotateZ((rand() - 0.5) * 0.12);
    postGeos.push(placed(g, p.x, y, p.z, rand() * 3));
    ropePts.push(V(p.x, y + h - 0.2, p.z));
  }
  const ropeGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < ropePts.length - 1; i++) {
    const a = ropePts[i], b = ropePts[i + 1];
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y -= 0.25;
    ropeGeos.push(taperedTube(new THREE.QuadraticBezierCurve3(a, mid, b), 6, 3, 0.012, 0.012));
  }
  scene.add(new THREE.Mesh(merge([...postGeos.map((g) => { g.deleteAttribute('aOrigin'); return g; }), ...ropeGeos]), ink));

  /* ---------------------------------------------------- rocks and dead trees */
  const inside = (x: number, z: number, m = 2) => edgeSdf(x, z) < -m;
  const rockGeos: THREE.BufferGeometry[] = [];
  const colliders: { x: number; z: number; r: number }[] = [];
  const spawn = { x: 0.6, z: 2.5, yaw: 0, pitch: 0.12 };
  for (let i = 0; i < 22; i++) {
    const x = range(rand, -85, 50), z = range(rand, -24, 105);
    if (!inside(x, z, 4)) continue;
    if (Math.hypot(x - spawn.x, z - spawn.z) < 8) continue;
    if (z < 0 && x > -12) continue;
    const s = 0.8 + rand() * 2.2;
    const g = new THREE.IcosahedronGeometry(1, 1);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      const vx = pos.getX(k), vy = pos.getY(k), vz = pos.getZ(k);
      const d = 1 + n2(vx * 1.7 + i, vz * 1.7 + vy) * 0.28;
      pos.setXYZ(k, vx * d * 1.2, vy * d * 0.75, vz * d);
    }
    g.computeVertexNormals();
    const pl = placed(g, x, heightAt(x, z) - 0.3 * s, z, rand() * 6, s);
    pl.deleteAttribute('aOrigin');
    rockGeos.push(pl);
    colliders.push(circle(x, z, s * 1.05));
  }
  if (rockGeos.length) scene.add(new THREE.Mesh(merge(rockGeos), groundMaterial(kit, SNOW_G, 0.9)));

  const treeGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const x = range(rand, -80, 40), z = range(rand, 8, 100);
    if (!inside(x, z, 6)) continue;
    const g = gnarledTree(rand, { depth: A ? 4 : 3, length: 3.2 + rand() * 1.5, radius: 0.16, twist: 0.7, upBias: 0.25, children: [2, 3], spread: [25, 55], roots: A ? 4 : 0 });
    const pl = placed(g, x, heightAt(x, z) - 0.1, z, rand() * 6, 0.9 + rand() * 0.5);
    treeGeos.push(pl);
    colliders.push(circle(x, z, 0.35));
  }
  if (treeGeos.length) scene.add(new THREE.Mesh(merge(treeGeos, ['aOrigin']), silhouette(kit, A ? { color: '#1e1c26', shade: '#08080e', light: moonDir, rim: '#6a8ac8', fogMax: 0.6, merged: true, sway: 0.04, swayHeight: 5, bark: true, detail: { tex: barkTexture(), repeat: [3, 1.5], amount: 0.5 } } : { color: '#07070c', fogMax: 0.6, merged: true, sway: 0.04, swayHeight: 5 })));

  /* -------------------------------------------------- spires in the clouds */
  const spireGeos: THREE.BufferGeometry[] = [];
  const spires: [number, number, number, number][] = [
    // [azimuth deg (0 = ahead, + right), distance, height above clouds, radius]
    [-52, 420, 55, 30], [-18, 760, 40, 26], [64, 330, 70, 34], [95, 520, 46, 28],
    [140, 600, 60, 36], [185, 450, 38, 24], [-120, 380, 66, 32], [-160, 700, 52, 34], [38, 980, 30, 30],
  ];
  for (const [a, d, h, r] of spires) {
    const ar = (a * Math.PI) / 180;
    const x = Math.sin(ar) * d, z = -Math.cos(ar) * d;
    const g = new THREE.CylinderGeometry(r * 0.08, r, h + 60, 7, 8);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      const px = pos.getX(k), py = pos.getY(k), pz = pos.getZ(k);
      const w = 1 + n1(px * 0.05 + a, py * 0.05) * 0.35;
      pos.setXYZ(k, px * w, py, pz * w);
    }
    g.translate(x, -38 - 60 + (h + 60) / 2, z);
    spireGeos.push(g);
  }
  scene.add(new THREE.Mesh(merge(spireGeos), silhouette(kit, A ? { color: '#0a1428', light: moonDir, rim: '#3a5c94', rimPower: 2, fogMax: 0.85, grain: 0.0 } : { color: '#0b1730', fogMax: 0.88, grain: 0.03 })));

  /* ---------------------------------------------------------------- pines */
  const pineVariants = [0, 1, 2].map((i) => (A ? pine(rand, 6 + i * 1.8, 1.6 + i * 0.35, 6 + (i % 2), 10) : pine(rand, 5.5 + i * 1.6, 1.5 + i * 0.35, 4 + (i % 2))));
  const pineFol = A
    ? silhouette(kit, { color: '#163638', shade: '#06131a', light: moonDir, rim: '#5a86c0', rimPower: 2.2, fogMax: 0.75, sway: 0.05, swayHeight: 8 })
    : silhouette(kit, { color: '#0a1226', fogMax: 0.7, sway: 0.05, swayHeight: 8 });
  const pineSnow = A
    ? silhouette(kit, { color: '#b4c6e2', shade: '#4a6290', light: moonDir, fogMax: 0.75, sway: 0.05, swayHeight: 8, grain: 0.02 })
    : silhouette(kit, { color: '#c9def0', fogMax: 0.7, sway: 0.05, swayHeight: 8, grain: 0.06 });
  const pineSpots: { x: number; y: number; z: number; ry: number; s: number }[][] = [[], [], []];
  let placedPines = 0;
  for (let i = 0; i < 400 && placedPines < (low ? 26 : 46); i++) {
    const x = range(rand, -92, 52), z = range(rand, -24, 108);
    if (!inside(x, z, 5)) continue;
    if (Math.hypot(x - spawn.x, z - spawn.z) < 9) continue;
    if (z < 6 && x > -30) continue; // keep the view to the beam open
    if (Math.hypot(x + 8, z - 2) < 7) continue; // the fence path
    if (colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 2.5)) continue;
    const vi = Math.floor(rand() * 3);
    const sc = 0.75 + rand() * 0.6;
    pineSpots[vi].push({ x, y: heightAt(x, z) - 0.3, z, ry: rand() * 6.28, s: sc });
    colliders.push(circle(x, z, 0.5 * sc));
    placedPines++;
  }
  pineVariants.forEach((v, i) => {
    if (!pineSpots[i].length) return;
    const fol = instanced(v.foliage, pineFol, pineSpots[i]);
    if (A) {
      const c = new THREE.Color();
      for (let k = 0; k < fol.count; k++) fol.setColorAt(k, c.setRGB(0.85 + rand() * 0.3, 0.88 + rand() * 0.24, 0.85 + rand() * 0.25));
      fol.instanceColor!.needsUpdate = true;
    }
    scene.add(fol);
    scene.add(instanced(v.snow, pineSnow, pineSpots[i]));
  });

  /* ---------------------------------------------------------------- fauna */
  const critters: Creature[] = [];
  const foxMats = A
    ? {
        body: silhouette(kit, { color: '#d06a2a', shade: '#5a2614', hi: '#f0944a', under: '#ece6e0', light: moonDir, rim: '#9ac0ff', rimPower: 2.5, fogMax: 0.7 }),
        accent: silhouette(kit, { color: '#eef2f8', shade: '#7a8cb0', light: moonDir, fogMax: 0.7 }),
        dark: silhouette(kit, { color: '#2a1a16', shade: '#0c0808', light: moonDir, fogMax: 0.7 }),
        inner: silhouette(kit, { color: '#e8b0a0', shade: '#7a5050', light: moonDir, fogMax: 0.7, shadow: false }),
        eye: silhouette(kit, { color: '#05060a', fogMax: 0.7, shadow: false }),
        glint: silhouette(kit, { color: '#ffffff', fogMax: 0.7, shadow: false }),
      }
    : { body: silhouette(kit, { color: '#07070c', fogMax: 0.6 }) };
  const walkOk = (x: number, z: number) => inside(x, z, 2.5);
  const foxC = wanderer(fox(foxMats), { home: { x: -4, z: 22, r: 26 }, speed: 1.1, flee: 5.5, fleeSpeed: 4.2, surfaceAt: heightAt, ok: walkOk, idle: [2, 7], rand, cull: 75 });
  const line = outlineMaterial('#05070e', 0.012);
  if (A) addOutlines(foxC.root, line);
  scene.add(foxC.root);
  critters.push(foxC);
  const hareMats = A
    ? {
        body: silhouette(kit, { color: '#9aa6be', shade: '#46526e', hi: '#c4d0e4', under: '#e8eef6', light: moonDir, rim: '#9ac0ff', fogMax: 0.7 }),
        accent: silhouette(kit, { color: '#f4f7fc', shade: '#8494b4', light: moonDir, fogMax: 0.7 }),
        inner: silhouette(kit, { color: '#e0b4c0', shade: '#7a5a68', light: moonDir, fogMax: 0.7, shadow: false }),
        eye: silhouette(kit, { color: '#05060a', fogMax: 0.7, shadow: false }),
        glint: silhouette(kit, { color: '#ffffff', fogMax: 0.7, shadow: false }),
      }
    : { body: silhouette(kit, { color: '#07070c', fogMax: 0.6 }) };
  for (let i = 0; i < (low ? 2 : 4); i++) {
    const h = wanderer(hare(hareMats, 1.1), { home: { x: -38 + i * 9, z: 30 + (i % 2) * 18, r: 20 }, speed: 1.4, flee: 4.5, fleeSpeed: 4.5, hop: 0.22, surfaceAt: heightAt, ok: walkOk, idle: [1, 5], rand, cull: 60 });
    if (A) addOutlines(h.root, line);
    scene.add(h.root);
    critters.push(h);
  }

  /* ---------------------------------------------------------------- snow */
  const snow = drift(kit, {
    count: low ? 380 : 800,
    rand,
    box: [44, 22, 44],
    color: '#eef6ff',
    size: [0.22, 0.55],
    fall: 0.7,
    wander: 0.6,
    glow: glowTexture(),
  });
  scene.add(snow);

  /* ------------------------------------------------------------ sit beside */
  let seated = false;
  let headLook = 0; // 0 = moon, 1 = toward you
  let headTimer = 0;
  const seatEye = V(figX - 0.75, beamTop + 0.78, BEAM_Z + 0.05);
  const sitBeside: Interactable = {
    id: 'beam',
    label: 'Sit beside them',
    leaveLabel: 'Stand up',
    kind: 'seat',
    pos: V(figX - 1.6, beamTop, BEAM_Z),
    radius: 1.9,
    seatYaw: -Math.atan2(moonDir.x, -moonDir.z),
    seatPitch: 0.3,
    exit: V(figX - 1.9, 0, BEAM_Z),
    seat: (t, out) => {
      out.copy(seatEye);
      out.y += Math.sin(t * 1.3) * 0.006;
    },
    onStart: () => {
      seated = true;
      headTimer = 0;
    },
    onEnd: () => {
      seated = false;
    },
  };

  /* ------------------------------------------------------------- memories */
  const mem = (x: number, z: number) => V(x, heightAt(x, z) + 1.3, z);
  const memories = [mem(-6, 11), mem(18, 5), mem(-38, -17), mem(-30, 42), mem(10, 46), mem(-62, 18)];

  const onBeam = (x: number, z: number) => Math.abs(z - BEAM_Z) < 0.42 && x > BEAM_X0 && x < BEAM_X1 - 0.9;
  let nextMeteor = 2;

  return {
    kit,
    surfaceAt: (x, z) => (onBeam(x, z) ? Math.max(beamTop, heightAt(x, z)) : heightAt(x, z)),
    walkable: (x, z) => onBeam(x, z) || edgeSdf(x, z) < -0.8,
    colliders: [...colliders, circle(figX, BEAM_Z, 0.5)],
    bounds: { x: -20, z: 35, r: 95 },
    spawn,
    spawnPortrait: { yaw: -0.16, pitch: 0.16 },
    memories,
    memoryColor: '#cfe6ff',
    interactables: [sitBeside],
    ambience: 'wind',
    post: A
      ? { warp: 0, grain: 0, vignette: 0.32, bloom: 0.9, threshold: 0.72, saturation: 1.08, rays: 0.3, flare: 0.35, lightColor: '#bcd4ff' }
      : { warp: 1.0, grain: 0.5, vignette: 0.28 },
    lightDir: moonDir,
    shadowDir: A ? new THREE.Vector3(moonDir.x, 0, moonDir.z).normalize().multiplyScalar(Math.cos((30 * Math.PI) / 180)).setY(Math.sin((30 * Math.PI) / 180)) : undefined,
    followCamera: follow,
    update(t, dt, f) {
      (snow.material as THREE.ShaderMaterial).uniforms.uCenter.value.copy(f.camera.position);
      meteors.update(dt, f.camera);
      for (const c of critters) c.update(t, dt, f.playerPos);
      nextMeteor -= dt;
      if (nextMeteor <= 0) {
        meteors.spawn();
        if (seated) ctx.audio.whoosh(0.03);
        nextMeteor = seated ? 0.25 + rand() * 0.7 : 2.2 + rand() * 4;
      }
      // the figure breathes and, when you sit, glances over at you
      headTimer += dt;
      const want = seated && headTimer > 1.2 && headTimer < 4.2 ? 1 : 0;
      headLook += (want - headLook) * (1 - Math.exp(-dt * 2.5));
      head.rotation.y = headToMoon + headLook * 1.25 + Math.sin(t * 0.4) * 0.03;
      head.rotation.z = 0.32 * (1 - headLook) + Math.sin(t * 0.27) * 0.02;
      figure.scale.y = 1.12 * (1 + Math.sin(t * 1.4) * 0.006);
    },
  };
}
