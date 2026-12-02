import * as THREE from 'three';
import { rng } from './noise';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  return { c, g };
}

function finish(c: HTMLCanvasElement, opts: { mip?: boolean; repeat?: boolean } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = opts.mip ?? true;
  t.minFilter = opts.mip === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** 2x2 atlas of white paint splatters, like flicked white paint on black pastel. */
export function splatAtlas() {
  const S = 64;
  const { c, g } = canvas(S * 2, S * 2);
  const r = rng(7);
  g.fillStyle = '#fff';
  for (let k = 0; k < 4; k++) {
    const ox = (k % 2) * S + S / 2;
    const oy = Math.floor(k / 2) * S + S / 2;
    const R = k === 3 ? 9 : 13;
    // main blob with a lumpy edge
    g.beginPath();
    const n = 18;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = R * (0.82 + r() * 0.3);
      const x = ox + Math.cos(a) * rr;
      const y = oy + Math.sin(a) * rr;
      i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    // satellite droplets
    const drops = k === 0 ? 0 : 2 + Math.floor(r() * 4);
    for (let i = 0; i < drops; i++) {
      const a = r() * Math.PI * 2;
      const d = R + 3 + r() * 10;
      g.beginPath();
      g.arc(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 1 + r() * 2.6, 0, Math.PI * 2);
      g.fill();
    }
    if (k === 3) {
      // a short drip tail
      g.beginPath();
      g.moveTo(ox - 4, oy);
      g.quadraticCurveTo(ox + 6, oy + 14, ox + 2, oy + 26);
      g.quadraticCurveTo(ox + 1, oy + 12, ox + 4, oy);
      g.fill();
    }
  }
  return finish(c);
}

/** Soft round glow for orbs and fireflies. */
export function glowTexture() {
  const { c, g } = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.25)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return finish(c, { mip: false });
}

/** Vertical light pillar that fades upward and at its sides. */
export function beamTexture() {
  const { c, g } = canvas(32, 256);
  const v = g.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, 'rgba(255,255,255,0)');
  v.addColorStop(0.7, 'rgba(255,255,255,0.35)');
  v.addColorStop(1, 'rgba(255,255,255,0.9)');
  g.fillStyle = v;
  g.fillRect(0, 0, 32, 256);
  g.globalCompositeOperation = 'destination-in';
  const h = g.createLinearGradient(0, 0, 32, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)');
  h.addColorStop(0.5, 'rgba(0,0,0,1)');
  h.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = h;
  g.fillRect(0, 0, 32, 256);
  return finish(c, { mip: false });
}

/** A palm frond seen from above: a rib with feathery leaflets, drawn along +x. */
export function frondTexture() {
  const W = 256, H = 96;
  const { c, g } = canvas(W, H);
  const r = rng(21);
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(2, H / 2);
  g.lineTo(W - 4, H / 2);
  g.stroke();
  for (let i = 0; i < 46; i++) {
    const t = i / 46;
    const x = 10 + t * (W - 20);
    const len = (H / 2 - 4) * (0.35 + 0.65 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.92));
    for (const side of [-1, 1]) {
      g.lineWidth = 2.2 - t * 1.2;
      g.beginPath();
      g.moveTo(x, H / 2);
      const back = 10 + r() * 8;
      g.quadraticCurveTo(x + back * 0.4, H / 2 + side * len * 0.6, x + back, H / 2 + side * len * (0.9 + r() * 0.1));
      g.stroke();
    }
  }
  return finish(c);
}

/** Spiky grass tuft silhouette. */
export function grassTexture() {
  const W = 128, H = 128;
  const { c, g } = canvas(W, H);
  const r = rng(5);
  g.fillStyle = '#fff';
  for (let i = 0; i < 26; i++) {
    const bx = 14 + r() * (W - 28);
    const w = 2 + r() * 4;
    const h = H * (0.35 + r() * 0.6);
    const lean = (r() - 0.5) * 40;
    g.beginPath();
    g.moveTo(bx - w, H);
    g.quadraticCurveTo(bx + lean * 0.3, H - h * 0.5, bx + lean, H - h);
    g.quadraticCurveTo(bx + lean * 0.3 + w * 0.3, H - h * 0.5, bx + w, H);
    g.closePath();
    g.fill();
  }
  return finish(c);
}

/**
 * Tileable paper texture used by the final pass.
 * r,g: low-frequency warp for crayon-like wobbly edges; b: paper tooth; a: fibres.
 */
export function paperTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const r = rng(99);
  const lattice = (n: number) => {
    const arr = new Float32Array(n * n);
    for (let i = 0; i < arr.length; i++) arr[i] = r();
    return (x: number, y: number) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      const xf = x - xi, yf = y - yi;
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const at = (a: number, b: number) => arr[(((b % n) + n) % n) * n + (((a % n) + n) % n)];
      const a0 = at(xi, yi), a1 = at(xi + 1, yi), b0 = at(xi, yi + 1), b1 = at(xi + 1, yi + 1);
      return a0 + (a1 - a0) * u + (b0 - a0) * v + (a0 - a1 - b0 + b1) * u * v;
    };
  };
  const warpA = lattice(16), warpB = lattice(16), warpC = lattice(32);
  const toothA = lattice(128), toothB = lattice(64);
  const fib = lattice(32);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const u = x / size, v = y / size;
      const wr = warpA(u * 16, v * 16) * 0.65 + warpC(u * 32, v * 32) * 0.35;
      const wg = warpB(u * 16, v * 16) * 0.65 + warpC(u * 32 + 7.3, v * 32 + 3.1) * 0.35;
      const tooth = toothA(u * 128, v * 128) * 0.6 + toothB(u * 64, v * 64) * 0.4;
      const fibre = fib(u * 32, v * 32 * 6);
      data[i] = Math.round(wr * 255);
      data[i + 1] = Math.round(wg * 255);
      data[i + 2] = Math.round(tooth * 255);
      data[i + 3] = Math.round(fibre * 255);
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

