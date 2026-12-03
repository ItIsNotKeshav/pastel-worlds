import * as THREE from 'three';
import { merge } from '../engine/geo';
import type { Rand } from '../engine/noise';

/* Plant geometry shared by the worlds. Origins sit at ground level. */

function jitter(g: THREE.BufferGeometry, rand: Rand, amt: number) {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, p.getX(i) + (rand() - 0.5) * amt, p.getY(i) + (rand() - 0.5) * amt * 0.5, p.getZ(i) + (rand() - 0.5) * amt);
  }
  g.computeVertexNormals();
  return g;
}

/** Snow-laden conifer: returns foliage (with trunk) and snow caps as separate geometries. */
export function pine(rand: Rand, height = 6, radius = 1.7, tiers = 4) {
  const foliage: THREE.BufferGeometry[] = [];
  const snow: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.1, 0.16, height * 0.3, 6);
  trunk.translate(0, height * 0.15, 0);
  foliage.push(trunk);
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const r = radius * (1 - f * 0.72);
    const h = height * (0.42 - f * 0.08);
    const y = height * 0.16 + f * height * 0.66;
    const c = jitter(new THREE.ConeGeometry(r, h, 9, 2), rand, r * 0.12);
    c.translate(0, y + h / 2, 0);
    foliage.push(c);
    const s = jitter(new THREE.ConeGeometry(r * 0.8, h * 0.42, 9, 1), rand, r * 0.08);
    s.translate(0, y + h - h * 0.2, 0);
    snow.push(s);
  }
  return { foliage: merge(foliage), snow: merge(snow) };
}

/** Lumpy rock or boulder. */
export function rock(rand: Rand, flat = 0.75) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position as THREE.BufferAttribute;
  const seed = rand() * 100;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    const d = 1 + Math.sin(x * 3.1 + seed) * 0.12 + Math.cos(z * 2.7 + y * 1.9 + seed) * 0.12 + (rand() - 0.5) * 0.08;
    p.setXYZ(k, x * d * 1.15, y * d * flat, z * d);
  }
  g.computeVertexNormals();
  return g;
}

/** Round shrub made of a few overlapping lumps. */
export function bush(rand: Rand) {
  const parts: THREE.BufferGeometry[] = [];
  const n = 3 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const s = 0.35 + rand() * 0.35;
    const g = jitter(new THREE.IcosahedronGeometry(s, 1), rand, s * 0.25);
    g.translate((rand() - 0.5) * 0.7, s * 0.7 + rand() * 0.2, (rand() - 0.5) * 0.7);
    parts.push(g);
  }
  return merge(parts);
}

/** Mushroom: stem and cap separately so the cap can glow. */
export function mushroom() {
  const stem = new THREE.CylinderGeometry(0.025, 0.035, 0.16, 6);
  stem.translate(0, 0.08, 0);
  const cap = new THREE.SphereGeometry(0.075, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.scale(1, 0.65, 1);
  cap.translate(0, 0.155, 0);
  return { stem, cap };
}

/** Small flower: stem and a five-petal head. */
export function flower() {
  const stem = new THREE.CylinderGeometry(0.008, 0.01, 0.3, 4);
  stem.translate(0, 0.15, 0);
  const head = new THREE.CircleGeometry(0.06, 5);
  head.rotateX(-Math.PI / 2 + 0.35);
  head.translate(0, 0.3, 0);
  const centre = new THREE.SphereGeometry(0.018, 6, 4);
  centre.translate(0, 0.305, 0);
  return { stem, head: merge([head, centre]) };
}

/** Notched lily pad lying flat. */
export function lilyPad() {
  const g = new THREE.CircleGeometry(0.42, 16, 0.25, Math.PI * 2 - 0.5);
  g.rotateX(-Math.PI / 2);
  return g;
}
