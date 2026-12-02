import * as THREE from 'three';
import { makeKit, skyDome, silhouette, groundMaterial, waterMaterial } from '../engine/materials';
import { palm, terrain, merge, placed, instanced, scatter } from '../engine/geo';
import { frondTexture, grassTexture } from '../engine/textures';
import { rng, simplex2, fbm2, smoothstep, range } from '../engine/noise';
import { flock, circle } from './common';
import type { BuildCtx, Interactable, World } from '../engine/types';

/*
 * Palm Dusk: black palms against a pastel sky that runs from royal blue down
 * through teal, yellow and orange to crimson at the horizon. Spawn reproduces
 * the drawing's view; the sea and a rope swing lie to the east.
 */

const SKY = /* glsl */ `
uniform vec3 uSunDir;
vec3 band(float e){
  // stops sampled from the drawing, saturated a touch to read like fresh pastel
  vec3 c0 = vec3(0.80, 0.20, 0.30);  // crimson at the horizon
  vec3 c1 = vec3(0.89, 0.33, 0.22);  // red-orange
  vec3 c2 = vec3(0.95, 0.53, 0.17);  // orange
  vec3 c3 = vec3(0.97, 0.77, 0.24);  // yellow
  vec3 c4 = vec3(0.33, 0.62, 0.56);  // teal
  vec3 c5 = vec3(0.16, 0.45, 0.74);  // sky blue
  vec3 c6 = vec3(0.12, 0.27, 0.60);  // royal blue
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
  // horizontal pastel strokes: blotchy boundaries and uneven pressure
  float n = fbm3(dir * vec3(5.0, 46.0, 5.0));
  float n2 = vnoise3(dir * vec3(30.0, 160.0, 30.0));
  float eb = max(e, 0.0) + (n - 0.5) * 0.07;
  vec3 c = band(eb);
  c *= 0.9 + 0.18 * n + (n2 - 0.5) * 0.08;
  // the warmest light sits where the sun went down
  float s = max(dot(dir, uSunDir), 0.0);
  c += vec3(1.0, 0.55, 0.25) * pow(s, 10.0) * 0.22 * (1.0 - smoothstep(0.0, 0.35, e));
  float disc = smoothstep(0.9988, 0.9993, s);
  c = mix(c, vec3(1.0, 0.86, 0.5), disc);
  c += vec3(1.0, 0.7, 0.35) * pow(s, 300.0) * 0.5;
  // below the horizon: dark land
  c = mix(c, c0Dark(), smoothstep(0.0, -0.012, dir.y));
  return c;
}
vec3 fogColor(vec3 dir){
  float e = max(asin(clamp(dir.y, -1.0, 1.0)), 0.0);
  return band(e * 0.6 + 0.01);
}
`;
const SKY_FULL = /* glsl */ `vec3 c0Dark(){ return vec3(0.05, 0.035, 0.05); }\n` + SKY;

const GROUND = /* glsl */ `
vec3 groundColor(vec3 wp, vec3 n, vec3 v){
  float s = fbm(wp.xz * vec2(0.5, 2.6));
  float s2 = vnoise(wp.xz * vec2(4.0, 0.7));
  vec3 base = vec3(0.045, 0.034, 0.05) + (s - 0.5) * 0.035 + (s2 - 0.5) * 0.015;
  // dunes facing the sunset catch a warm rim
  vec3 sunFlat = normalize(vec3(uSunDir.x, 0.35, uSunDir.z));
  float rim = pow(max(dot(n, sunFlat), 0.0), 3.0);
  base += vec3(0.22, 0.08, 0.06) * rim * 0.22;
  // wet sand near the waterline mirrors the sky
  float wet = 1.0 - smoothstep(-0.05, 0.24, wp.y);
  vec3 r = reflect(v, vec3(0.0, 1.0, 0.0));
  float fres = pow(1.0 - max(-v.y, 0.0), 4.0);
  base = mix(base, skyColor(vec3(r.x, abs(r.y), r.z)) * 0.55, wet * (0.25 + 0.6 * fres));
  return base;
}
`;

export default function build(ctx: BuildCtx): World {
  const { scene, quality } = ctx;
  const low = quality === 'low';
  const rand = rng(1984);
  const n1 = simplex2(11);
  const n2 = simplex2(12);

  const sunDir = new THREE.Vector3(0.95, -0.006, -0.3).normalize();
  const kit = makeKit(SKY_FULL, { uSunDir: { value: sunDir } }, [38, 230], low);

  /* ------------------------------------------------------------ terrain */
  const coastX = (z: number) => 36 + n2(z * 0.015, 3.7) * 7;
  const heightAt = (x: number, z: number) => {
    let h = 0.75 + fbm2(n1, x * 0.022, z * 0.022, 3) * 1.4 + n1(x * 0.09 + 40, z * 0.09) * 0.18;
    // long low dunes far to the west and north
    h += smoothstep(60, 160, Math.hypot(x + 20, z + 30)) * (2.5 + n2(x * 0.01, z * 0.01) * 2);
    h = Math.max(h, 0.3 + n1(x * 0.05, z * 0.05) * 0.1);
    const cx = coastX(z);
    const beach = smoothstep(cx - 22, cx - 4, x);
    h = h * (1 - beach * 0.75) + beach * 0.15;
    const sea = smoothstep(cx - 4, cx + 10, x);
    return h * (1 - sea) - sea * 2.4;
  };

  const groundGeo = terrain(heightAt, 640, low ? 128 : 176, 40, -20);
  const ground = new THREE.Mesh(groundGeo, groundMaterial(kit, GROUND, 0.42));
  scene.add(ground);

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(3200, 3200).rotateX(-Math.PI / 2), waterMaterial(kit, { tint: '#ffffff', dark: 0.35, waveAmp: 0.32 }));
  sea.position.set(1612, 0, 0); // west edge sits just inland of the beach
  scene.add(sea);

  const sky = skyDome(kit);
  scene.add(sky);

  /* ---------------------------------------------------------------- palms */
  const frondTex = frondTexture();
  const trunkMat = silhouette(kit, { color: '#120d14', sway: 0.35, swayHeight: 12, swayFreq: 0.9, fogMax: 0.8 });
  const frondMat = silhouette(kit, {
    color: '#110c13', map: frondTex, alphaTest: 0.45, sway: 0.35, swayHeight: 12, swayFreq: 0.9, fogMax: 0.8, side: THREE.DoubleSide,
  });
  const trunkMatM = silhouette(kit, { color: '#120d14', sway: 0.35, swayHeight: 12, swayFreq: 0.9, fogMax: 0.8, merged: true });
  const frondMatM = silhouette(kit, {
    color: '#110c13', map: frondTex, alphaTest: 0.45, sway: 0.35, swayHeight: 12, swayFreq: 0.9, fogMax: 0.8, side: THREE.DoubleSide, merged: true,
  });

  const colliders: { x: number; z: number; r: number }[] = [];
  const spawn = { x: 0, z: 10, yaw: 0, pitch: 0.16 };

  // Hand-placed palms that recreate the drawing from the spawn point.
  // [x, z, height, lean, bow, rotY]
  const hero: [number, number, number, number, number, number][] = [
    [-8.2, -3, 8.6, 2.3, -0.6, 0], // left giant leaning right
    [-5.0, -5, 11.5, 2.6, -2.2, 0], // arch, left half
    [1.3, -5, 9.6, -2.3, 1.8, 0], // arch, right half
    [2.6, -3, 9.4, 4.0, -2.4, 0], // right giant sweeping right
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
  for (const [x, z, h, lean, bow, ry] of hero) {
    const small = h < 3;
    const p = palm(rand, {
      height: h, lean, bow,
      rBase: small ? 0.09 : 0.22 + h * 0.012, rTop: small ? 0.05 : 0.13,
      fronds: small ? 7 : 9, frondLen: small ? 1.4 : 2.2 + h * 0.1, droop: small ? 0.5 : 0.7,
    });
    const y = heightAt(x, z) - 0.2;
    // lean is authored along +x; rotY 0 keeps it in the picture plane
    heroTrunks.push(placed(p.trunk, x, y, z, ry));
    heroFronds.push(placed(p.fronds, x, y, z, ry));
    p.trunk.dispose();
    p.fronds.dispose();
    if (!small) colliders.push(circle(x, z, 0.45));
  }
  scene.add(new THREE.Mesh(merge(heroTrunks, ['aOrigin']), trunkMatM));
  scene.add(new THREE.Mesh(merge(heroFronds, ['aOrigin']), frondMatM));

  // The swing palm: leans out over the beach toward the sea.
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
  const swingYaw = 0.3; // reach out over the sea toward the sunken sun
  scene.add(new THREE.Mesh(merge([placed(swingPalm.trunk, swingBase.x, swingBase.y, swingBase.z, swingYaw)], ['aOrigin']), trunkMatM));
  scene.add(new THREE.Mesh(merge([placed(swingPalm.fronds, swingBase.x, swingBase.y, swingBase.z, swingYaw)], ['aOrigin']), frondMatM));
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
    return palm(rand, {
      ...v,
      rBase: small ? 0.1 : 0.24, rTop: small ? 0.06 : 0.13,
      fronds: small ? 7 : 9, frondLen: small ? 1.5 : 3.2, droop: 0.75,
    });
  });

  const heroXZ: [number, number][] = hero.map(([x, z]) => [x, z]);
  heroXZ.push([swingBase.x, swingBase.z]);
  const groveSpots = scatter(
    rand,
    low ? 70 : 120,
    () => [range(rand, -110, 40), range(rand, -130, 80)],
    (x, z) => {
      if (x > coastX(z) - 8) return false;
      if (Math.hypot(x - 0, z + 10) > 125) return false;
      if (Math.hypot(x - spawn.x, z - spawn.z) < 6) return false;
      // keep the drawing's view uncluttered
      if (z < spawn.z && z > -34 && Math.abs(x) < 24) return false;
      // keep a path to the swing open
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

  /* ---------------------------------------------------------------- grass */
  const grassGeo = (() => {
    const a = new THREE.PlaneGeometry(1, 1);
    a.translate(0, 0.5, 0);
    const b = a.clone().rotateY(Math.PI / 2);
    return merge([a, b]);
  })();
  const grassMat = silhouette(kit, { color: '#120d14', map: grassTexture(), alphaTest: 0.5, sway: 0.12, swayHeight: 1, swayFreq: 1.6, fogMax: 0.6, side: THREE.DoubleSide });
  const tufts: { x: number; y: number; z: number; ry: number; s: number; sy: number }[] = [];
  for (let i = 0; i < (low ? 500 : 1100); i++) {
    const x = range(rand, -90, 40);
    const z = range(rand, -110, 60);
    if (x > coastX(z) - 10) continue;
    tufts.push({ x, y: heightAt(x, z) - 0.05, z, ry: rand() * Math.PI, s: 0.5 + rand() * 0.8, sy: 0.6 + rand() * 0.8 });
  }
  scene.add(instanced(grassGeo, grassMat, tufts));

  /* ------------------------------------------------------------- the swing */
  const swing = new THREE.Group();
  swing.position.copy(pivot);
  const ropeLen = pivot.y - heightAt(pivot.x, pivot.z) - 0.62;
  const ropeMat = silhouette(kit, { color: '#0f0b10', fogMax: 0.8 });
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
    // face out to sea, along the swing's local +x
    seatYaw: Math.atan2(-Math.cos(swingYaw), Math.sin(swingYaw)),
    seatPitch: 0.08,
    exit: new THREE.Vector3(-1.9, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), swingYaw).add(pivot),
    seat: (_t, out) => {
      // eye sits just above the seat and follows the pendulum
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
  let currentAngle = 0;

  /* ---------------------------------------------------------------- birds */
  const birds = flock(kit, rand, low ? 9 : 16, new THREE.Vector3(10, 30, -60), 45, '#140e16');
  scene.add(birds.mesh);

  /* ------------------------------------------------------------- memories */
  const mem = (x: number, z: number, lift = 1.3) => new THREE.Vector3(x, heightAt(x, z) + lift, z);
  const memories = [
    mem(-1.6, -9.5),
    mem(coastX(8) - 2, 8, 1.1),
    mem(-46, -38),
    mem(pivot.x + 2.5, pivot.z - 3),
    mem(-30, 42),
    mem(coastX(-70) - 3, -70, 1.1),
  ];

  return {
    kit,
    surfaceAt: heightAt,
    walkable: (x, z) => heightAt(x, z) > -0.35,
    colliders,
    bounds: { x: 0, z: -10, r: 128 },
    spawn,
    spawnPortrait: { yaw: 0, pitch: 0.24 },
    memories,
    memoryColor: '#ffd36b',
    interactables: [swingSeat],
    ambience: 'shore',
    post: { warp: 2.2, grain: 0.9, vignette: 0.22 },
    followCamera: [sky],
    update(t, dt, f) {
      birds.update(t, dt);
      swingAmp += (swingTarget - swingAmp) * (1 - Math.exp(-dt * 0.6));
      swingPhase += omega * dt;
      currentAngle = Math.sin(swingPhase) * swingAmp;
      // swing plane is perpendicular to the seat's long axis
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
