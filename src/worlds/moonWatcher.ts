import * as THREE from 'three';
import { makeKit, skyDome, silhouette, groundMaterial, stars, drift } from '../engine/materials';
import { terrain, merge, placed, gnarledTree, taperedTube } from '../engine/geo';
import { splatAtlas, glowTexture } from '../engine/textures';
import { rng, simplex2, fbm2, smoothstep, range } from '../engine/noise';
import { shootingStars, circle } from './common';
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
  float g = smoothstep(0.2, 0.62, max(g1, g2) + (n - 0.5) * 0.34);
  vec3 black = vec3(0.022, 0.024, 0.034) + (n2 - 0.5) * 0.025;
  vec3 deep = vec3(0.08, 0.29, 0.71);
  vec3 bright = vec3(0.16, 0.44, 0.86);
  vec3 c = mix(black, mix(deep, bright, smoothstep(0.2, 0.9, g1)), g);
  c *= 0.9 + 0.2 * n2;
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
  vec3 snow = mix(lo, hi, clamp(s * 0.85 + s2 * 0.35 + (s3 - 0.5) * 0.3 + lit * 0.3 - 0.32, 0.0, 1.0));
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

export default function build(ctx: BuildCtx): World {
  const { scene, quality } = ctx;
  const low = quality === 'low';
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
  const kit = makeKit(SKY, { uMoonDir: { value: moonDir }, uMoonR: { value: moonR }, uGlowDir: { value: glowDir } }, [70, 1100], low);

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

  const ground = new THREE.Mesh(terrain(heightAt, 190, low ? 130 : 170, -20, 35), groundMaterial(kit, SNOW, 0.9));
  scene.add(ground);

  const clouds = new THREE.Mesh(new THREE.PlaneGeometry(3400, 3400).rotateX(-Math.PI / 2), groundMaterial(kit, CLOUDS, 1));
  clouds.position.y = -38;
  scene.add(clouds);

  const sky = skyDome(kit);
  scene.add(sky);

  const atlas = splatAtlas();
  const starPts = stars(kit, {
    count: low ? 1800 : 3400,
    rand,
    size: [3.4, 19],
    atlas,
    bigShare: 0.1,
    accept: (d) => Math.acos(Math.min(1, d.dot(moonDir))) > moonR * 1.08,
  });
  scene.add(starPts);

  const meteors = shootingStars(kit, rand, 10, (d) => Math.acos(Math.min(1, d.dot(moonDir))) > moonR * 1.4);
  scene.add(meteors.group);

  /* ------------------------------------------------------------- the beam */
  const ink = silhouette(kit, { color: '#07070c', fogMax: 0.6, grain: 0.05 });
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
  if (rockGeos.length) scene.add(new THREE.Mesh(merge(rockGeos), groundMaterial(kit, SNOW, 0.9)));

  const treeGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const x = range(rand, -80, 40), z = range(rand, 8, 100);
    if (!inside(x, z, 6)) continue;
    const g = gnarledTree(rand, { depth: 3, length: 3.2 + rand() * 1.5, radius: 0.16, twist: 0.7, upBias: 0.25, children: [2, 3], spread: [25, 55] });
    const pl = placed(g, x, heightAt(x, z) - 0.1, z, rand() * 6, 0.9 + rand() * 0.5);
    treeGeos.push(pl);
    colliders.push(circle(x, z, 0.35));
  }
  if (treeGeos.length) scene.add(new THREE.Mesh(merge(treeGeos, ['aOrigin']), silhouette(kit, { color: '#07070c', fogMax: 0.6, merged: true, sway: 0.04, swayHeight: 5 })));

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
  scene.add(new THREE.Mesh(merge(spireGeos), silhouette(kit, { color: '#0b1730', fogMax: 0.88, grain: 0.03 })));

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
    post: { warp: 2.0, grain: 0.85, vignette: 0.3 },
    followCamera: [sky, starPts],
    update(t, dt, f) {
      (snow.material as THREE.ShaderMaterial).uniforms.uCenter.value.copy(f.camera.position);
      meteors.update(dt, f.camera);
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
