import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rand } from './noise';

/** Tube that tapers from r0 to r1 along the curve, with optional bark lumps. */
export function taperedTube(
  curve: THREE.Curve<THREE.Vector3>,
  segs: number,
  radial: number,
  r0: number,
  r1: number,
  lumpy = 0,
  rand?: Rand,
) {
  return profileTube(curve, segs, radial, (t) => r0 + (r1 - r0) * Math.pow(t, 0.8), lumpy, rand);
}

/** Tube whose radius follows rFn(t), t = 0..1 along the curve. */
export function profileTube(
  curve: THREE.Curve<THREE.Vector3>,
  segs: number,
  radial: number,
  rFn: (t: number) => number,
  lumpy = 0,
  rand?: Rand,
) {
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const P = new THREE.Vector3();
  const v = new THREE.Vector3();
  const ring = radial + 1;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P);
    const r = rFn(t);
    for (let j = 0; j < ring; j++) {
      const k = i * ring + j;
      v.fromBufferAttribute(pos, k).sub(P);
      const bump = lumpy && rand ? 1 + (rand() - 0.5) * lumpy : 1;
      v.multiplyScalar(r * bump).add(P);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  // close the seam between first and last radial vertex after random bumps
  for (let i = 0; i <= segs; i++) {
    const a = i * ring, b = i * ring + radial;
    pos.setXYZ(b, pos.getX(a), pos.getY(a), pos.getZ(a));
  }
  g.computeVertexNormals();
  return g;
}

export function merge(geos: THREE.BufferGeometry[], keep: string[] = []) {
  const allowed = ['position', 'normal', 'uv', ...keep];
  // mixing indexed and non-indexed geometry is not allowed: flatten if needed
  const mixed = geos.some((g) => g.index) && geos.some((g) => !g.index);
  if (mixed) geos = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const clean = geos.map((g) => {
    for (const k of Object.keys(g.attributes)) {
      if (!allowed.includes(k)) g.deleteAttribute(k);
    }
    return g;
  });
  const m = mergeGeometries(clean, false)!;
  geos.forEach((g) => g.dispose());
  return m;
}

/* ------------------------------------------------------- twisted trees */

export interface TreeOpts {
  depth: number;
  length: number;
  radius: number;
  twist: number;
  upBias: number;
  children: [number, number];
  spread: [number, number];
  radial?: number;
  droop?: number;
  /** number of surface roots flaring out at the base */
  roots?: number;
}

/** Recursive gnarled tree. Returns geometry with origin at the trunk base. */
export function gnarledTree(rand: Rand, o: TreeOpts, start = new THREE.Vector3(), dir = new THREE.Vector3(0, 1, 0)) {
  const geos: THREE.BufferGeometry[] = [];
  const tmp = new THREE.Vector3();
  const grow = (p0: THREE.Vector3, d0: THREE.Vector3, len: number, rad: number, depth: number) => {
    const pts = [p0.clone()];
    const p = p0.clone();
    const d = d0.clone();
    const steps = depth >= 2 ? 4 : 3;
    for (let k = 0; k < steps; k++) {
      tmp.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(o.twist);
      d.add(tmp);
      d.y += o.upBias - (o.droop ?? 0) * (1 - depth / o.depth);
      d.normalize();
      p.addScaledVector(d, len / steps);
      pts.push(p.clone());
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
    const radial = depth === 0 ? 3 : depth === 1 ? 4 : o.radial ?? 6;
    geos.push(taperedTube(curve, steps * 3, radial, rad, rad * 0.55, depth > 1 ? 0.25 : 0, rand));
    if (depth > 0) {
      const n = o.children[0] + Math.floor(rand() * (o.children[1] - o.children[0] + 1));
      for (let c = 0; c < n; c++) {
        const t = 0.45 + rand() * 0.55;
        const at = curve.getPointAt(t);
        const tan = curve.getTangentAt(t);
        const axis = new THREE.Vector3(rand() - 0.5, 0, rand() - 0.5).cross(tan).normalize();
        if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
        const ang = (o.spread[0] + rand() * (o.spread[1] - o.spread[0])) * (Math.PI / 180);
        const cd = tan.clone().applyAxisAngle(axis, ang).normalize();
        const r = rad * (1 - 0.45 * t) * 0.62;
        grow(at, cd, len * (0.55 + rand() * 0.25), r, depth - 1);
      }
    }
  };
  grow(start, dir.clone().normalize(), o.length, o.radius, o.depth);
  for (let k = 0; k < (o.roots ?? 0); k++) {
    const a = (k / (o.roots ?? 1)) * Math.PI * 2 + rand() * 0.8;
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const L = o.length * (0.28 + rand() * 0.18);
    const pts = [
      start.clone().add(new THREE.Vector3(0, o.radius * 1.6, 0)),
      start.clone().addScaledVector(out, L * 0.35).add(new THREE.Vector3(0, o.radius * 0.5, 0)),
      start.clone().addScaledVector(out, L * 0.75).add(new THREE.Vector3(0, -o.radius * 0.1, 0)),
      start.clone().addScaledVector(out, L).add(new THREE.Vector3(0, -o.radius * 1.2, 0)),
    ];
    geos.push(taperedTube(new THREE.CatmullRomCurve3(pts), 10, 5, o.radius * 0.75, o.radius * 0.12, 0.2, rand));
  }
  return merge(geos);
}

/* --------------------------------------------------------------- palms */

export interface PalmOpts {
  height: number;
  lean: number; // tip offset along +x
  bow: number; // sideways bulge of the trunk
  rBase: number;
  rTop: number;
  fronds: number;
  frondLen: number;
  droop: number;
  points?: THREE.Vector3[];
}

/** Returns {trunk, fronds, top} with the trunk base at the origin. */
export function palm(rand: Rand, o: PalmOpts) {
  const curve = o.points
    ? new THREE.CatmullRomCurve3(o.points)
    : new THREE.CubicBezierCurve3(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(o.bow * 0.8, o.height * 0.35, 0),
        new THREE.Vector3(o.lean * 0.6 + o.bow * 0.8, o.height * 0.72, 0),
        new THREE.Vector3(o.lean, o.height, 0),
      );
  const trunk = profileTube(curve, 22, 8, (t) => o.rTop + (o.rBase - o.rTop) * Math.pow(1 - t, 1.1) + o.rBase * 0.55 * Math.exp(-t * 16), 0.1, rand);
  const top = curve.getPointAt(1);
  const tan = curve.getTangentAt(1);
  const fronds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < o.fronds; i++) {
    const L = o.frondLen * (0.75 + rand() * 0.4);
    const W = L * 0.42;
    const g = new THREE.PlaneGeometry(L, W, 10, 2);
    g.translate(L / 2, 0, 0);
    g.rotateX(-Math.PI / 2); // lay flat, leaflets spread in xz
    const pos = g.attributes.position as THREE.BufferAttribute;
    const droop = o.droop * (0.7 + rand() * 0.6);
    const rise = 0.35 + rand() * 0.35;
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k);
      const z = pos.getZ(k);
      const u = x / L;
      // arc up then droop, and fold leaflets into a shallow V
      const y = rise * L * u * (1 - u) * 1.6 - droop * L * u * u - Math.abs(z) * 0.35;
      pos.setY(k, y);
    }
    const yaw = (i / o.fronds) * Math.PI * 2 + rand() * 0.5;
    const tilt = (rand() - 0.3) * 0.5;
    g.rotateZ(tilt);
    g.rotateY(yaw);
    g.translate(top.x, top.y, top.z);
    g.computeVertexNormals();
    const shadeV = 0.85 + rand() * 0.3;
    tint(g, shadeV * 0.96, shadeV, shadeV * 0.9);
    fronds.push(g);
  }
  // old fronds hanging down against the trunk, browned
  const dead = o.height > 3 ? 2 + Math.floor(rand() * 2) : 0;
  for (let i = 0; i < dead; i++) {
    const L = o.frondLen * (0.7 + rand() * 0.2);
    const g = new THREE.PlaneGeometry(L, L * 0.32, 8, 1);
    g.translate(L / 2, 0, 0);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      const u = pos.getX(k) / L;
      pos.setY(k, -u * u * L * 0.25 - Math.abs(pos.getZ(k)) * 0.5);
    }
    g.rotateZ(-1.15 - rand() * 0.25);
    g.rotateY((i / Math.max(1, dead)) * Math.PI * 2 + rand());
    g.translate(top.x, top.y - 0.15, top.z);
    g.computeVertexNormals();
    tint(g, 1.9, 1.05, 0.55);
    fronds.push(g);
  }
  // a few short spiky fronds pointing up give the crown its tufted silhouette
  for (let i = 0; i < 3; i++) {
    const L = o.frondLen * 0.45;
    const g = new THREE.PlaneGeometry(L, L * 0.4, 4, 1);
    g.translate(L / 2, 0, 0);
    g.rotateX(-Math.PI / 2);
    g.rotateZ(0.9 + rand() * 0.5);
    g.rotateY(rand() * Math.PI * 2);
    g.translate(top.x, top.y, top.z);
    tint(g, 1.05, 1.12, 0.95);
    fronds.push(g);
  }
  // a cluster of coconuts tucked under the crown
  const nuts: THREE.BufferGeometry[] = [];
  const nutCount = o.height > 3 ? 3 + Math.floor(rand() * 3) : 0;
  for (let i = 0; i < nutCount; i++) {
    const a = (i / nutCount) * Math.PI * 2 + rand();
    const g = new THREE.SphereGeometry(0.13 + rand() * 0.04, 8, 6);
    g.scale(1, 1.15, 1);
    g.translate(top.x - tan.x * 0.25 + Math.cos(a) * 0.2, top.y - 0.28 - rand() * 0.12, top.z + Math.sin(a) * 0.2);
    nuts.push(g);
  }
  return { trunk, fronds: merge(fronds, ['color']), top, curve, nuts: nuts.length ? merge(nuts) : null };
}

function tint(g: THREE.BufferGeometry, r: number, gg: number, b: number) {
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    c[i * 3] = r;
    c[i * 3 + 1] = gg;
    c[i * 3 + 2] = b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
}

/* ------------------------------------------------------------- terrain */

export function terrain(heightAt: (x: number, z: number) => number, size: number, segs: number, cx = 0, cz = 0) {
  const g = new THREE.PlaneGeometry(size, size, segs, segs);
  g.rotateX(-Math.PI / 2);
  g.translate(cx, 0, cz);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
}

/** Scatter positions with rejection sampling and a minimum spacing. */
export function scatter(
  rand: Rand,
  n: number,
  sample: () => [number, number],
  ok: (x: number, z: number) => boolean,
  minDist: number,
  existing: [number, number][] = [],
) {
  const out: [number, number][] = [];
  const all = [...existing];
  let tries = 0;
  while (out.length < n && tries++ < n * 60) {
    const [x, z] = sample();
    if (!ok(x, z)) continue;
    let fine = true;
    for (const [ax, az] of all) {
      if ((ax - x) ** 2 + (az - z) ** 2 < minDist * minDist) {
        fine = false;
        break;
      }
    }
    if (!fine) continue;
    out.push([x, z]);
    all.push([x, z]);
  }
  void rand;
  return out;
}

/** Fill an InstancedMesh from a list of transforms. */
export function instanced(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: { x: number; y: number; z: number; ry: number; s: number; rx?: number; rz?: number; sy?: number }[],
) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(items.length, 1));
  const o = new THREE.Object3D();
  items.forEach((it, i) => {
    o.position.set(it.x, it.y, it.z);
    o.rotation.set(it.rx ?? 0, it.ry, it.rz ?? 0);
    o.scale.set(it.s, it.s * (it.sy ?? 1), it.s);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  });
  m.count = items.length;
  m.instanceMatrix.needsUpdate = true;
  m.computeBoundingSphere();
  return m;
}

/** Bake a transform into a geometry and tag every vertex with the object's origin. */
export function placed(g: THREE.BufferGeometry, x: number, y: number, z: number, ry: number, s = 1) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
    new THREE.Vector3(s, s, s),
  );
  const c = g.clone();
  c.applyMatrix4(m);
  const n = c.attributes.position.count;
  const o = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    o[i * 3] = x;
    o[i * 3 + 1] = y;
    o[i * 3 + 2] = z;
  }
  c.setAttribute('aOrigin', new THREE.BufferAttribute(o, 3));
  return c;
}
