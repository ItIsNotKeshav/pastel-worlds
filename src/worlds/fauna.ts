import * as THREE from 'three';
import { merge } from '../engine/geo';
import type { Rand } from '../engine/noise';

/*
 * Small animals built from primitives. Each faces +z. A wander controller
 * moves them around a home area, keeps them on the ground and makes the shy
 * ones run from the player.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

function limb(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len), 3, 7), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  return m;
}

function ball(r: number, mat: THREE.Material, p: THREE.Vector3, s = V(1, 1, 1)) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), mat);
  m.position.copy(p);
  m.scale.copy(s);
  return m;
}

function cone(r: number, h: number, mat: THREE.Material, p: THREE.Vector3, rx = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mat);
  m.position.copy(p);
  m.rotation.set(rx, 0, rz);
  return m;
}

/** A leg that hangs from a hip pivot so it can swing. */
function leg(hip: THREE.Vector3, len: number, r: number, mat: THREE.Material) {
  const g = new THREE.Group();
  g.position.copy(hip);
  g.add(limb(V(0, 0, 0), V(0, -len, 0), r, mat));
  return g;
}

/** Merge a group's direct static meshes per material to keep draw calls low. */
function bake(g: THREE.Object3D) {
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
  eye?: THREE.Material;
}

export interface Model {
  root: THREE.Group;
  animate(moving: number, t: number, dt: number, idle: number): void;
}

/* ------------------------------------------------------------------ crab */

export function crab(m: Mats): Model {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.add(ball(0.15, m.body, V(0, 0.1, 0), V(1, 0.42, 0.72)));
  for (const s of [-1, 1]) {
    body.add(limb(V(s * 0.09, 0.1, 0.07), V(s * 0.15, 0.11, 0.15), 0.018, m.body));
    body.add(ball(0.055, m.accent ?? m.body, V(s * 0.16, 0.11, 0.19), V(1.1, 0.8, 1.5)));
    body.add(limb(V(s * 0.035, 0.13, 0.08), V(s * 0.045, 0.19, 0.1), 0.009, m.body));
    body.add(ball(0.017, m.eye ?? m.body, V(s * 0.045, 0.2, 0.1)));
  }
  const legs: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const l = leg(V(s * 0.11, 0.09, -0.07 + i * 0.065), 0.15, 0.011, m.body);
      l.rotation.z = s * 0.95;
      body.add(l);
      legs.push(l);
    }
  }
  bake(body);
  return {
    root,
    animate(moving, t) {
      legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 24 + i * 2.1) * 0.5 * moving));
      body.position.y = Math.abs(Math.sin(t * 24)) * 0.012 * moving;
    },
  };
}

/* ------------------------------------------------------------------- fox */

export function fox(m: Mats): Model {
  const root = new THREE.Group();
  root.add(limb(V(0, 0.34, -0.2), V(0, 0.36, 0.2), 0.115, m.body));
  root.add(ball(0.095, m.accent ?? m.body, V(0, 0.31, 0.25)));
  const head = new THREE.Group();
  head.position.set(0, 0.44, 0.3);
  head.add(ball(0.095, m.body, V(0, 0, 0), V(1, 0.9, 1.1)));
  head.add(cone(0.045, 0.17, m.body, V(0, -0.025, 0.13), Math.PI / 2));
  head.add(cone(0.035, 0.11, m.body, V(-0.05, 0.1, -0.01), 0, 0.25));
  head.add(cone(0.035, 0.11, m.body, V(0.05, 0.1, -0.01), 0, -0.25));
  if (m.eye) {
    head.add(ball(0.013, m.eye, V(-0.04, 0.02, 0.085)));
    head.add(ball(0.013, m.eye, V(0.04, 0.02, 0.085)));
  }
  root.add(head);
  const legs = [V(-0.07, 0.3, 0.17), V(0.07, 0.3, 0.17), V(-0.07, 0.3, -0.18), V(0.07, 0.3, -0.18)].map((h) => {
    const l = leg(h, 0.29, 0.024, m.body);
    root.add(l);
    return l;
  });
  const tail = new THREE.Group();
  tail.position.set(0, 0.37, -0.3);
  tail.add(limb(V(0, 0, 0), V(0, -0.06, -0.3), 0.06, m.body));
  tail.add(ball(0.055, m.accent ?? m.body, V(0, -0.07, -0.35)));
  root.add(tail);
  bake(root);
  bake(head);
  bake(tail);
  return {
    root,
    animate(moving, t, _dt, idle) {
      legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 11 + (i % 2 === 0 ? 0 : Math.PI) + (i > 1 ? Math.PI : 0)) * 0.6 * moving));
      tail.rotation.y = Math.sin(t * 2.2) * 0.35;
      tail.rotation.x = -0.2 + moving * 0.25;
      head.rotation.y = (1 - moving) * Math.sin(idle * 0.8) * 0.6;
      head.position.y = 0.44 + Math.sin(t * 22) * 0.01 * moving;
    },
  };
}

/* ------------------------------------------------------------ hare/rabbit */

export function hare(m: Mats, size = 1): Model {
  const root = new THREE.Group();
  const g = new THREE.Group();
  g.scale.setScalar(size);
  root.add(g);
  g.add(ball(0.12, m.body, V(0, 0.13, 0), V(0.85, 0.8, 1.15)));
  g.add(ball(0.075, m.body, V(0, 0.23, 0.11)));
  const ears = [-1, 1].map((s) => {
    const e = new THREE.Group();
    e.position.set(s * 0.025, 0.28, 0.1);
    e.add(limb(V(0, 0, 0), V(s * 0.015, 0.13, -0.04), 0.017, m.body));
    g.add(e);
    return e;
  });
  g.add(ball(0.035, m.accent ?? m.body, V(0, 0.15, -0.13)));
  if (m.eye) {
    g.add(ball(0.011, m.eye, V(-0.04, 0.245, 0.16)));
    g.add(ball(0.011, m.eye, V(0.04, 0.245, 0.16)));
  }
  bake(g);
  return {
    root,
    animate(moving, t, _dt, idle) {
      ears.forEach((e, i) => (e.rotation.x = -0.25 * moving + Math.sin(idle * 3 + i) * 0.08));
      g.rotation.x = -0.25 * moving;
    },
  };
}

/* ------------------------------------------------------------------ deer */

export function deer(m: Mats, antlers = false): Model {
  const root = new THREE.Group();
  root.add(limb(V(0, 0.98, -0.38), V(0, 1.02, 0.36), 0.2, m.body));
  const legs = [V(-0.11, 0.92, 0.34), V(0.11, 0.92, 0.34), V(-0.11, 0.9, -0.36), V(0.11, 0.9, -0.36)].map((h) => {
    const l = leg(h, 0.88, 0.033, m.body);
    root.add(l);
    return l;
  });
  const neck = new THREE.Group();
  neck.position.set(0, 1.08, 0.42);
  neck.add(limb(V(0, 0, 0), V(0, 0.5, 0.22), 0.075, m.body));
  const head = new THREE.Group();
  head.position.set(0, 0.55, 0.28);
  head.add(ball(0.095, m.body, V(0, 0, 0), V(0.85, 0.85, 1.25)));
  head.add(cone(0.05, 0.16, m.body, V(0, -0.03, 0.15), Math.PI / 2));
  head.add(cone(0.035, 0.13, m.body, V(-0.08, 0.09, -0.03), 0, 0.9));
  head.add(cone(0.035, 0.13, m.body, V(0.08, 0.09, -0.03), 0, -0.9));
  if (antlers) {
    for (const s of [-1, 1]) {
      head.add(limb(V(s * 0.04, 0.07, -0.02), V(s * 0.16, 0.36, -0.08), 0.013, m.body));
      head.add(limb(V(s * 0.1, 0.2, -0.05), V(s * 0.05, 0.34, 0.04), 0.01, m.body));
      head.add(limb(V(s * 0.14, 0.3, -0.07), V(s * 0.25, 0.42, -0.02), 0.009, m.body));
    }
  }
  if (m.eye) {
    head.add(ball(0.013, m.eye, V(-0.06, 0.02, 0.07)));
    head.add(ball(0.013, m.eye, V(0.06, 0.02, 0.07)));
  }
  neck.add(head);
  root.add(neck);
  root.add(ball(0.05, m.accent ?? m.body, V(0, 1.04, -0.56)));
  bake(root);
  bake(neck);
  bake(head);
  let graze = 0;
  return {
    root,
    animate(moving, t, dt, idle) {
      legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 7 + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.45 * moving));
      const want = moving < 0.1 && Math.sin(idle * 0.5) > -0.3 ? 1 : 0;
      graze += (want - graze) * (1 - Math.exp(-dt * 1.5));
      neck.rotation.x = graze * 1.9;
      head.rotation.x = -graze * 0.6;
    },
  };
}

/* ------------------------------------------------------------- dolphins */

function dolphinModel(m: Mats) {
  const root = new THREE.Group();
  root.add(ball(1, m.body, V(0, 0, 0), V(0.3, 0.3, 1.1)));
  root.add(cone(0.12, 0.45, m.body, V(0, -0.02, 1.2), Math.PI / 2));
  const fin = cone(0.16, 0.42, m.body, V(0, 0.36, -0.1), -0.5);
  fin.scale.set(0.3, 1, 1);
  root.add(fin);
  const fluke = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.04, 0.22), m.body);
  fluke.position.set(0, 0, -1.15);
  root.add(fluke);
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.14), m.body);
    p.position.set(s * 0.3, -0.12, 0.35);
    p.rotation.z = s * -0.5;
    root.add(p);
  }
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
