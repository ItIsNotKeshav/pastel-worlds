import * as THREE from 'three';
import { merge, profileTube } from '../engine/geo';
import type { Rand } from '../engine/noise';

/*
 * Small animals built from primitives. Each faces +z. A wander controller
 * moves them around a home area, keeps them on the ground and makes the shy
 * ones run from the player.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Smooth tapered limb or body through points, radius interpolated per point, capped. */
export function tube(pts: THREE.Vector3[], radii: number[], mat: THREE.Material, radial = 10) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const n = radii.length;
  const rFn = (t: number) => {
    const f = t * (n - 1);
    const i = Math.min(n - 2, Math.floor(f));
    const u = f - i;
    const k = u * u * (3 - 2 * u);
    return radii[i] + (radii[i + 1] - radii[i]) * k;
  };
  const body = profileTube(curve, Math.max(10, pts.length * 7), radial, rFn);
  const c0 = new THREE.SphereGeometry(radii[0], radial, 8);
  c0.translate(pts[0].x, pts[0].y, pts[0].z);
  const c1 = new THREE.SphereGeometry(radii[n - 1], radial, 8);
  c1.translate(pts[pts.length - 1].x, pts[pts.length - 1].y, pts[pts.length - 1].z);
  return new THREE.Mesh(merge([body, c0, c1]), mat);
}

export function ball(r: number, mat: THREE.Material, p: THREE.Vector3, s = V(1, 1, 1), seg = 16) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.75)), mat);
  m.position.copy(p);
  m.scale.copy(s);
  return m;
}

export function cone(r: number, h: number, mat: THREE.Material, p: THREE.Vector3, rx = 0, rz = 0, seg = 8) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat);
  m.position.copy(p);
  m.rotation.set(rx, 0, rz);
  return m;
}

/** Glossy eye: dark ball with a small white catch-light. */
function eye(parent: THREE.Object3D, p: THREE.Vector3, r: number, m: Mats, look = V(0, 0.35, 1)) {
  parent.add(ball(r, m.eye ?? m.body, p, V(1, 1, 1), 10));
  if (m.glint) parent.add(ball(r * 0.32, m.glint, p.clone().addScaledVector(look.clone().normalize(), r * 0.8), V(1, 1, 1), 6));
}

/** Leg with a hip and a knee so it can step properly. */
function jointLeg(hip: THREE.Vector3, upper: number, lower: number, rU: [number, number], rL: [number, number], mU: THREE.Material, mL: THREE.Material, foot?: THREE.Material, kneeBack = 0.02) {
  const h = new THREE.Group();
  h.position.copy(hip);
  h.add(tube([V(0, 0, 0), V(0, -upper * 0.5, kneeBack * 0.5), V(0, -upper, kneeBack)], [rU[0], (rU[0] + rU[1]) * 0.5, rU[1]], mU, 8));
  const k = new THREE.Group();
  k.position.set(0, -upper, kneeBack);
  k.add(tube([V(0, 0, 0), V(0, -lower, 0)], [rL[0], rL[1]], mL, 8));
  if (foot) k.add(ball(rL[1] * 1.3, foot, V(0, -lower - rL[1] * 0.2, rL[1] * 0.6), V(1, 0.6, 1.5), 8));
  h.add(k);
  bake(h);
  bake(k);
  return { hip: h, knee: k };
}

function gait(legs: { hip: THREE.Group; knee: THREE.Group; ph: number }[], t: number, rate: number, moving: number, swing = 0.55, bend = 0.8) {
  for (const l of legs) {
    const a = t * rate + l.ph;
    l.hip.rotation.x = Math.sin(a) * swing * moving;
    l.knee.rotation.x = Math.max(0, -Math.sin(a + 0.7)) * bend * moving;
  }
}

/** Merge a group's direct static meshes per material to keep draw calls low. */
export function bake(g: THREE.Object3D) {
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const c of [...g.children]) {
    const m = c as THREE.Mesh;
    if (!m.isMesh) continue;
    m.updateMatrix();
    const geo = m.geometry.clone().applyMatrix4(m.matrix);
    const mat = m.material as THREE.Material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(geo);
    g.remove(m);
    m.geometry.dispose();
  }
  for (const [mat, geos] of byMat) g.add(new THREE.Mesh(merge(geos), mat));
}

export interface Mats {
  body: THREE.Material;
  accent?: THREE.Material;
  dark?: THREE.Material;
  eye?: THREE.Material;
  glint?: THREE.Material;
  inner?: THREE.Material;
  horn?: THREE.Material;
}

export interface Model {
  root: THREE.Group;
  animate(moving: number, t: number, dt: number, idle: number): void;
}

/* ------------------------------------------------------------------ crab */

export function crab(m: Mats): Model {
  const root = new THREE.Group();
  root.name = 'crab';
  const body = new THREE.Group();
  root.add(body);
  const shellGeo = new THREE.SphereGeometry(0.15, 22, 12);
  const sp = shellGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i);
    const a = Math.atan2(z, x);
    const rim = 1 + 0.06 * Math.sin(a * 9) * Math.max(0, 1 - Math.abs(y) / 0.06);
    const front = z > 0 ? 1 - 0.18 * (z / 0.15) * (z / 0.15) : 1;
    sp.setXYZ(i, x * rim * 1.08, y * (y > 0 ? 0.45 : 0.25), z * rim * 0.72 * front);
  }
  shellGeo.computeVertexNormals();
  const shell = new THREE.Mesh(shellGeo, m.body);
  shell.position.y = 0.1;
  body.add(shell);
  for (const s of [-1, 1]) {
    // arm and pincer claw
    body.add(tube([V(s * 0.1, 0.1, 0.05), V(s * 0.15, 0.125, 0.09), V(s * 0.155, 0.125, 0.13)], [0.018, 0.02, 0.024], m.body, 7));
    body.add(ball(0.042, m.accent ?? m.body, V(s * 0.155, 0.125, 0.165), V(0.8, 0.62, 1.25), 12));
    const fx = cone(0.017, 0.085, m.accent ?? m.body, V(s * 0.148, 0.112, 0.235), Math.PI / 2 + 0.12, 0, 7);
    fx.rotation.y = s * 0.12;
    body.add(fx);
    const mv = cone(0.014, 0.08, m.accent ?? m.body, V(s * 0.165, 0.142, 0.228), Math.PI / 2 - 0.35, 0, 7);
    mv.rotation.y = -s * 0.1;
    body.add(mv);
    body.add(ball(0.009, m.dark ?? m.body, V(s * 0.146, 0.104, 0.275), V(1, 1, 1), 6));
    body.add(ball(0.008, m.dark ?? m.body, V(s * 0.167, 0.158, 0.262), V(1, 1, 1), 6));
    // eye stalks
    body.add(tube([V(s * 0.03, 0.13, 0.09), V(s * 0.04, 0.19, 0.11)], [0.008, 0.007], m.body, 5));
    eye(body, V(s * 0.04, 0.2, 0.11), 0.016, m, V(s * 0.3, 0.6, 1));
  }
  // legs are posed once and merged per side; each side rocks as a unit (cheap scuttle)
  const sides = [-1, 1].map((s) => {
    const side = new THREE.Group();
    side.position.set(s * 0.1, 0.1, 0);
    for (let i = 0; i < 4; i++) {
      const L = jointLeg(V(s * 0.02, 0, -0.08 + i * 0.05), 0.09, 0.11, [0.014, 0.011], [0.01, 0.005], m.body, m.body, undefined, 0);
      L.hip.rotation.set((i - 1.5) * 0.18, 0, s * 1.25);
      L.knee.rotation.z = -s * 0.9;
      L.hip.updateMatrixWorld(true);
      const geos: THREE.BufferGeometry[] = [];
      L.hip.traverse((o) => {
        const mm = o as THREE.Mesh;
        if (mm.isMesh) geos.push(mm.geometry.clone().applyMatrix4(mm.matrixWorld));
      });
      side.add(new THREE.Mesh(merge(geos), m.body));
    }
    bake(side);
    body.add(side);
    return side;
  });
  bake(body);
  return {
    root,
    animate(moving, t) {
      const a = Math.sin(t * 22);
      sides[0].rotation.x = a * 0.25 * moving;
      sides[1].rotation.x = -a * 0.25 * moving;
      sides[0].rotation.z = Math.max(0, a) * 0.15 * moving;
      sides[1].rotation.z = -Math.max(0, -a) * 0.15 * moving;
      body.position.y = Math.abs(a) * 0.01 * moving;
    },
  };
}

/* ------------------------------------------------------------------- fox */

export function fox(m: Mats): Model {
  const root = new THREE.Group();
  root.name = 'fox';
  root.add(tube([V(0, 0.34, -0.24), V(0, 0.37, -0.05), V(0, 0.37, 0.14), V(0, 0.43, 0.27)], [0.09, 0.11, 0.105, 0.072], m.body, 12));
  root.add(ball(0.08, m.accent ?? m.body, V(0, 0.34, 0.22), V(0.85, 1.15, 0.9)));
  const head = new THREE.Group();
  head.position.set(0, 0.48, 0.32);
  head.add(ball(0.082, m.body, V(0, 0, 0), V(1, 0.88, 1.05)));
  for (const s of [-1, 1]) head.add(ball(0.055, m.accent ?? m.body, V(s * 0.045, -0.035, 0.035), V(0.9, 0.7, 1)));
  head.add(tube([V(0, -0.012, 0.05), V(0, -0.03, 0.17)], [0.044, 0.016], m.body, 10));
  head.add(ball(0.03, m.accent ?? m.body, V(0, -0.05, 0.1), V(0.9, 0.55, 1.6)));
  head.add(ball(0.014, m.dark ?? m.body, V(0, -0.028, 0.185)));
  for (const s of [-1, 1]) {
    head.add(cone(0.038, 0.12, m.body, V(s * 0.05, 0.1, -0.005), -0.12, -s * 0.25, 4));
    head.add(cone(0.017, 0.05, m.dark ?? m.body, V(s * 0.062, 0.148, -0.01), -0.12, -s * 0.25, 4));
    if (m.inner) head.add(cone(0.022, 0.07, m.inner, V(s * 0.049, 0.095, 0.006), -0.12, -s * 0.25, 4));
    eye(head, V(s * 0.036, 0.016, 0.074), 0.012, m, V(s * 0.2, 0.5, 1));
  }
  root.add(head);
  const legs = [
    { p: V(-0.055, 0.33, 0.17), ph: 0 }, { p: V(0.055, 0.33, 0.17), ph: Math.PI },
    { p: V(-0.06, 0.34, -0.2), ph: Math.PI }, { p: V(0.06, 0.34, -0.2), ph: 0 },
  ].map(({ p, ph }) => {
    const back = p.z < 0;
    const L = jointLeg(p, 0.16, 0.16, back ? [0.05, 0.026] : [0.036, 0.024], [0.021, 0.017], m.body, m.dark ?? m.body, m.dark ?? m.body, back ? -0.03 : 0.02);
    root.add(L.hip);
    return { ...L, ph };
  });
  const tail = new THREE.Group();
  tail.position.set(0, 0.37, -0.29);
  tail.add(tube([V(0, 0, 0), V(0, -0.04, -0.15), V(0, -0.08, -0.31), V(0, -0.1, -0.43)], [0.032, 0.075, 0.07, 0.035], m.body, 12));
  tail.add(ball(0.04, m.accent ?? m.body, V(0, -0.105, -0.46)));
  root.add(tail);
  bake(root);
  bake(head);
  bake(tail);
  return {
    root,
    animate(moving, t, _dt, idle) {
      gait(legs, t, 11, moving);
      tail.rotation.y = Math.sin(t * 2.2) * 0.3;
      tail.rotation.x = -0.15 + moving * 0.2;
      head.rotation.y = (1 - moving) * Math.sin(idle * 0.8) * 0.6;
      head.position.y = 0.48 + Math.sin(t * 22) * 0.008 * moving;
    },
  };
}

/* ------------------------------------------------------------ hare/rabbit */

export function hare(m: Mats, size = 1): Model {
  const root = new THREE.Group();
  root.name = 'hare';
  const g = new THREE.Group();
  g.scale.setScalar(size);
  root.add(g);
  g.add(ball(0.12, m.body, V(0, 0.13, -0.03), V(0.9, 0.85, 1.12)));
  g.add(ball(0.085, m.body, V(0, 0.15, 0.08), V(0.9, 1, 1)));
  for (const s of [-1, 1]) {
    g.add(ball(0.06, m.body, V(s * 0.07, 0.08, -0.05), V(0.55, 0.9, 1.3)));
    g.add(ball(0.03, m.accent ?? m.body, V(s * 0.06, 0.02, 0.02), V(0.7, 0.45, 1.9)));
    g.add(tube([V(s * 0.035, 0.1, 0.11), V(s * 0.035, 0.03, 0.13)], [0.016, 0.013], m.body, 6));
  }
  const head = new THREE.Group();
  head.position.set(0, 0.235, 0.13);
  head.add(ball(0.068, m.body, V(0, 0, 0), V(0.95, 0.9, 1.15)));
  for (const s of [-1, 1]) head.add(ball(0.035, m.accent ?? m.body, V(s * 0.025, -0.03, 0.045), V(1, 0.8, 1)));
  head.add(ball(0.011, m.inner ?? m.dark ?? m.body, V(0, -0.012, 0.078)));
  for (const s of [-1, 1]) eye(head, V(s * 0.04, 0.014, 0.04), 0.012, m, V(s * 0.6, 0.4, 0.8));
  const ears = [-1, 1].map((s) => {
    const e = new THREE.Group();
    e.position.set(s * 0.024, 0.05, -0.01);
    const outer = tube([V(0, 0, 0), V(s * 0.012, 0.08, -0.025), V(s * 0.02, 0.15, -0.045)], [0.018, 0.026, 0.01], m.body, 8);
    outer.scale.set(0.6, 1, 1);
    e.add(outer);
    if (m.inner) {
      const inner = tube([V(0, 0.01, 0.006), V(s * 0.012, 0.08, -0.016), V(s * 0.02, 0.135, -0.034)], [0.01, 0.017, 0.006], m.inner, 6);
      inner.scale.set(0.5, 1, 1);
      e.add(inner);
    }
    head.add(e);
    return e;
  });
  g.add(head);
  g.add(ball(0.034, m.accent ?? m.body, V(0, 0.16, -0.155)));
  bake(g);
  bake(head);
  ears.forEach(bake);
  return {
    root,
    animate(moving, _t, _dt, idle) {
      ears.forEach((e, i) => (e.rotation.x = -0.3 * moving + Math.sin(idle * 3 + i) * 0.07));
      g.rotation.x = -0.22 * moving;
      head.rotation.x = Math.sin(idle * 2.3) * 0.05;
    },
  };
}

/* ------------------------------------------------------------------ deer */

export function deer(m: Mats, antlers = false): Model {
  const root = new THREE.Group();
  root.name = 'deer';
  root.add(tube([V(0, 0.98, -0.44), V(0, 1.0, -0.16), V(0, 1.0, 0.14), V(0, 1.05, 0.4)], [0.17, 0.2, 0.205, 0.16], m.body, 14));
  const neck = new THREE.Group();
  neck.position.set(0, 1.1, 0.4);
  neck.add(tube([V(0, -0.04, -0.04), V(0, 0.24, 0.08), V(0, 0.5, 0.16)], [0.11, 0.075, 0.062], m.body, 10));
  const head = new THREE.Group();
  head.position.set(0, 0.53, 0.2);
  head.add(ball(0.088, m.body, V(0, 0, 0), V(0.85, 0.85, 1.15)));
  head.add(tube([V(0, -0.01, 0.05), V(0, -0.05, 0.2)], [0.06, 0.035], m.body, 10));
  head.add(ball(0.026, m.dark ?? m.body, V(0, -0.045, 0.225), V(1.1, 0.8, 0.8)));
  head.add(ball(0.04, m.accent ?? m.body, V(0, -0.07, 0.12), V(0.9, 0.5, 1.4)));
  for (const s of [-1, 1]) {
    const ear = ball(0.055, m.body, V(s * 0.095, 0.08, -0.04), V(0.35, 1, 0.55));
    ear.rotation.z = -s * 0.9;
    head.add(ear);
    if (m.inner) {
      const ie = ball(0.04, m.inner, V(s * 0.097, 0.08, -0.025), V(0.2, 0.85, 0.45));
      ie.rotation.z = -s * 0.9;
      head.add(ie);
    }
    eye(head, V(s * 0.06, 0.02, 0.055), 0.017, m, V(s * 0.6, 0.4, 0.7));
    if (antlers) {
      const a = m.horn ?? m.dark ?? m.body;
      head.add(tube([V(s * 0.035, 0.07, -0.02), V(s * 0.1, 0.22, -0.06), V(s * 0.16, 0.36, -0.04), V(s * 0.2, 0.48, 0.02)], [0.016, 0.013, 0.01, 0.006], a, 6));
      head.add(tube([V(s * 0.09, 0.2, -0.055), V(s * 0.07, 0.3, 0.03), V(s * 0.06, 0.37, 0.06)], [0.01, 0.008, 0.005], a, 5));
      head.add(tube([V(s * 0.15, 0.33, -0.045), V(s * 0.24, 0.39, -0.08), V(s * 0.3, 0.44, -0.07)], [0.009, 0.007, 0.004], a, 5));
      head.add(tube([V(s * 0.06, 0.12, -0.03), V(s * 0.05, 0.17, 0.05)], [0.009, 0.005], a, 5));
    }
  }
  neck.add(head);
  root.add(neck);
  const legs = [
    { p: V(-0.1, 0.92, 0.33), ph: 0 }, { p: V(0.1, 0.92, 0.33), ph: Math.PI },
    { p: V(-0.11, 0.94, -0.36), ph: Math.PI }, { p: V(0.11, 0.94, -0.36), ph: 0 },
  ].map(({ p, ph }) => {
    const back = p.z < 0;
    const L = jointLeg(p, 0.45, 0.47, back ? [0.085, 0.04] : [0.06, 0.035], [0.028, 0.022], m.body, m.body, m.dark ?? m.body, back ? -0.07 : 0.03);
    root.add(L.hip);
    return { ...L, ph };
  });
  root.add(ball(0.055, m.accent ?? m.body, V(0, 1.04, -0.58), V(0.8, 1.1, 0.6)));
  bake(root);
  bake(neck);
  bake(head);
  let graze = 0;
  return {
    root,
    animate(moving, t, dt, idle) {
      gait(legs, t, 7, moving, 0.45, 0.9);
      const want = moving < 0.1 && Math.sin(idle * 0.5) > -0.3 ? 1 : 0;
      graze += (want - graze) * (1 - Math.exp(-dt * 1.5));
      neck.rotation.x = graze * 1.85;
      head.rotation.x = -graze * 0.55 + Math.sin(idle * 1.7) * 0.04;
    },
  };
}

/* ------------------------------------------------------------- dolphins */

function finShape(pts: [number, number][], depth: number, mat: THREE.Material) {
  const sh = new THREE.Shape();
  sh.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 2) sh.quadraticCurveTo(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: depth * 0.4, bevelSize: depth * 0.4, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  g.deleteAttribute('uv');
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return new THREE.Mesh(g, mat);
}

function dolphinModel(m: Mats) {
  const root = new THREE.Group();
  root.name = 'dolphin';
  // body as a lathe along z: [radius, position along body]
  const prof: [number, number][] = [[0.0, -1.25], [0.07, -1.15], [0.12, -0.9], [0.2, -0.45], [0.27, 0.0], [0.3, 0.4], [0.27, 0.75], [0.2, 1.0], [0.11, 1.12], [0.0, 1.2]];
  const lathe = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 18);
  lathe.rotateX(Math.PI / 2);
  lathe.scale(0.92, 1, 1);
  root.add(new THREE.Mesh(lathe, m.body));
  root.add(tube([V(0, -0.06, 1.12), V(0, -0.08, 1.38)], [0.07, 0.035], m.body, 10));
  const dorsal = finShape([[0, 0], [0.12, 0.3], [-0.12, 0.42], [-0.18, 0.2], [-0.42, 0]], 0.04, m.body);
  dorsal.rotation.y = Math.PI / 2;
  dorsal.position.set(0, 0.26, 0.05);
  root.add(dorsal);
  for (const s of [-1, 1]) {
    const flip = finShape([[0, 0], [0.12, -0.04], [0.32, -0.12], [0.1, -0.08], [0, -0.14]], 0.025, m.body);
    flip.rotation.set(Math.PI / 2, 0, s > 0 ? 0.35 : Math.PI - 0.35);
    flip.position.set(s * 0.2, -0.14, 0.45);
    root.add(flip);
  }
  const fluke = finShape([[0, 0.05], [0.25, 0.12], [0.42, -0.06], [0.2, 0.0], [0, -0.06], [-0.2, 0.0], [-0.42, -0.06], [-0.25, 0.12], [0, 0.05]], 0.025, m.body);
  fluke.rotation.x = -Math.PI / 2;
  fluke.position.set(0, 0, -1.22);
  root.add(fluke);
  for (const s of [-1, 1]) eye(root, V(s * 0.17, 0.02, 0.92), 0.022, m, V(s, 0.4, 0.3));
  bake(root);
  return root;
}

/** Dolphins that leap out of the sea in arcs now and then. */
export function dolphins(m: Mats, rand: Rand, n: number, area: { x0: number; x1: number; z0: number; z1: number }, onLeap?: () => void) {
  const group = new THREE.Group();
  const pod = Array.from({ length: n }, (_, i) => {
    const root = dolphinModel(m);
    root.visible = false;
    group.add(root);
    return { root, wait: 1.5 + i * 0.6 + rand() * 4, u: 1, start: V(0, 0, 0), dir: V(0, 0, 1) };
  });
  const tmp = new THREE.Vector3();
  return {
    group,
    update(dt: number) {
      for (const d of pod) {
        if (d.u >= 1) {
          d.wait -= dt;
          if (d.wait <= 0) {
            d.u = 0;
            d.start.set(area.x0 + rand() * (area.x1 - area.x0), 0, area.z0 + rand() * (area.z1 - area.z0));
            const a = rand() * Math.PI * 2;
            d.dir.set(Math.sin(a), 0, Math.cos(a));
            d.root.visible = true;
            onLeap?.();
          }
          continue;
        }
        d.u = Math.min(1, d.u + dt / 1.7);
        const y = -1.6 + Math.sin(d.u * Math.PI) * 3.4;
        tmp.copy(d.start).addScaledVector(d.dir, d.u * 7);
        d.root.position.set(tmp.x, y, tmp.z);
        const vy = Math.cos(d.u * Math.PI) * 3.4 * Math.PI;
        d.root.rotation.set(-Math.atan2(vy, 7), Math.atan2(d.dir.x, d.dir.z), 0, 'YXZ');
        if (d.u >= 1) {
          d.root.visible = false;
          d.wait = 3 + rand() * 7;
        }
      }
    },
  };
}

/* ------------------------------------------------------- wander control */

export interface WanderCfg {
  home: { x: number; z: number; r: number };
  speed: number;
  flee?: number;
  fleeSpeed?: number;
  surfaceAt(x: number, z: number): number;
  ok?(x: number, z: number): boolean;
  idle?: [number, number];
  hop?: number;
  sideways?: boolean;
  rand: Rand;
  scale?: number;
  stepLen?: number;
  /** stop drawing and animating beyond this distance from the player */
  cull?: number;
}

export interface Creature {
  root: THREE.Group;
  update(t: number, dt: number, player: THREE.Vector3): void;
}

export function wanderer(model: Model, c: WanderCfg): Creature {
  const r = c.rand;
  const ok = (x: number, z: number) => Math.hypot(x - c.home.x, z - c.home.z) < c.home.r && (!c.ok || c.ok(x, z));
  let x = c.home.x, z = c.home.z;
  for (let i = 0; i < 30; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * c.home.r;
    const nx = c.home.x + Math.cos(a) * d, nz = c.home.z + Math.sin(a) * d;
    if (ok(nx, nz)) {
      x = nx;
      z = nz;
      break;
    }
  }
  let tx = x, tz = z;
  let pause = r() * 3;
  let heading = r() * Math.PI * 2;
  let moving = 0;
  let hopT = 0;
  let idle = r() * 10;
  const root = model.root;
  root.scale.setScalar(c.scale ?? 1);
  const pick = () => {
    for (let i = 0; i < 12; i++) {
      const a = r() * Math.PI * 2, d = 1.5 + r() * (c.stepLen ?? c.home.r * 0.6);
      const nx = x + Math.cos(a) * d, nz = z + Math.sin(a) * d;
      if (ok(nx, nz)) {
        tx = nx;
        tz = nz;
        return;
      }
    }
    tx = c.home.x;
    tz = c.home.z;
  };
  return {
    root,
    update(t, dt, p) {
      const dp = Math.hypot(p.x - x, p.z - z);
      const far = dp > (c.cull ?? 90);
      root.visible = !far;
      if (far) return;
      const fleeing = !!c.flee && dp < c.flee;
      if (fleeing) {
        tx = x + ((x - p.x) / Math.max(dp, 0.01)) * 5;
        tz = z + ((z - p.z) / Math.max(dp, 0.01)) * 5;
        pause = 0;
      }
      const dx = tx - x, dz = tz - z;
      const dist = Math.hypot(dx, dz);
      let want = 0;
      if (dist > 0.25 && pause <= 0) {
        want = 1;
        const sp = fleeing ? c.fleeSpeed ?? c.speed * 2.2 : c.speed;
        const step = Math.min(dist, sp * dt);
        const nx = x + (dx / dist) * step, nz = z + (dz / dist) * step;
        if (ok(nx, nz)) {
          x = nx;
          z = nz;
        } else {
          pick();
        }
        const h = Math.atan2(dx, dz);
        let dh = h - heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        heading += dh * (1 - Math.exp(-dt * 7));
      } else if (pause > 0) {
        pause -= dt;
        if (pause <= 0) pick();
      } else {
        const [a, b] = c.idle ?? [1.5, 5];
        pause = a + r() * (b - a);
      }
      moving += (want - moving) * (1 - Math.exp(-dt * 8));
      idle += dt * (1 - moving);
      let y = c.surfaceAt(x, z);
      if (c.hop && moving > 0.05) {
        hopT += dt * (fleeing ? 9 : 6);
        y += Math.abs(Math.sin(hopT)) * c.hop * moving;
      }
      root.position.set(x, y, z);
      root.rotation.y = heading + (c.sideways ? Math.PI / 2 : 0);
      model.animate(moving, t, dt, idle);
    },
  };
}
