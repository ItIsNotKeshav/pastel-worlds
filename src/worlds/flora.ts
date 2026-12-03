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

/** Cone whose bottom rim is cut into drooping spikes, like a fir branch skirt. */
function skirt(rand: Rand, r: number, h: number, spikes: number, droop: number) {
  const g = new THREE.ConeGeometry(r, h, spikes * 2, 3, true);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rr = Math.hypot(x, z);
    if (rr < 1e-4) continue;
    const a = Math.atan2(z, x);
    const k = Math.round(((a + Math.PI) / (Math.PI * 2)) * spikes * 2);
    const tip = k % 2 === 0;
    const lowness = (h / 2 - y) / h; // 0 at apex, 1 at rim
    const scale = tip ? 1 + 0.08 * lowness : 1 - 0.22 * lowness * lowness;
    const dy = tip ? -droop * lowness * lowness : droop * 0.3 * lowness * lowness;
    p.setXYZ(i, x * scale + (rand() - 0.5) * r * 0.04, y + dy, z * scale + (rand() - 0.5) * r * 0.04);
  }
  g.computeVertexNormals();
  return g;
}

/** Snow-laden fir: returns foliage (with trunk) and snow caps as separate geometries. */
export function pine(rand: Rand, height = 6, radius = 1.7, tiers = 4, spikeBase = 7) {
  const foliage: THREE.BufferGeometry[] = [];
  const snow: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.1, 0.17, height * 0.3, 6);
  trunk.translate(0, height * 0.15, 0);
  foliage.push(trunk);
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const r = radius * (1 - f * 0.7);
    const h = height * (0.4 - f * 0.07);
    const y = height * 0.15 + f * height * 0.68;
    const spikes = spikeBase + Math.floor(rand() * 3);
    const c = skirt(rand, r, h, spikes, h * 0.16);
    c.rotateY(rand() * Math.PI);
    c.translate(0, y + h / 2, 0);
    foliage.push(c);
    const s = skirt(rand, r * 0.86, h * 0.52, spikes, h * 0.1);
    s.translate(0, y + h - h * 0.24, 0);
    snow.push(s);
  }
  return { foliage: merge(foliage), snow: merge(snow) };
}

/**
 * Ball of leafy cards with normals pointing out from the centre, so cel
 * shading lights it like one soft volume. Uses the leaf-cluster texture.
 */
export function foliageBall(rand: Rand, radius = 0.8, cards = 22, squash = 0.8) {
  const parts: THREE.BufferGeometry[] = [];
  const centre = new THREE.Vector3(0, radius * squash, 0);
  for (let i = 0; i < cards; i++) {
    const g = new THREE.PlaneGeometry(radius * 1.15, radius * 1.15);
    g.rotateX(rand() * Math.PI);
    g.rotateY(rand() * Math.PI * 2);
    const u = rand() * 2 - 1, th = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * radius * 0.55;
    const s = Math.sqrt(1 - u * u);
    g.translate(Math.cos(th) * s * rr, centre.y + u * rr * squash, Math.sin(th) * s * rr);
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).sub(centre);
      v.y /= squash;
      v.normalize();
      n.setXYZ(k, v.x, v.y, v.z);
    }
    parts.push(g);
  }
  return merge(parts);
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
