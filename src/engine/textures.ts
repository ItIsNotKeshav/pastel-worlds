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


/* ----------------------------------------------------------- anime assets */

/**
 * 2x2 atlas of painted cumulus clouds. Channels (premultiplied by alpha):
 * r = how lit the surface is (light from the upper right), g = rim facing the
 * light, b = closeness to a puff's outline (for backlit silver linings). Shaders colour them per world.
 * Cells: 0 towering, 1 wide, 2 flat bank, 3 small puff.
 */
export function cloudAtlas(seed = 3) {
  const CW = 512, CH = 384, W = CW * 2, H = CH * 2;
  const R = new Float32Array(W * H), G = new Float32Array(W * H), B = new Float32Array(W * H), A = new Float32Array(W * H);
  const r = rng(seed);
  const L = [0.55, 0.62, 0.56];
  const ll = Math.hypot(L[0], L[1], L[2]);
  L[0] /= ll; L[1] /= ll; L[2] /= ll;
  const L2 = Math.hypot(L[0], L[1]);
  for (let kind = 0; kind < 4; kind++) {
    const ox = (kind % 2) * CW;
    const oy = Math.floor(kind / 2) * CH; // top-left of the cell, y down
    const baseY = CH * 0.88;
    const n = [34, 30, 26, 16][kind];
    const puffs: { x: number; y: number; r: number; s: number }[] = [];
    for (let i = 0; i < n; i++) {
      const u = r();
      let x = 0, y = 0, rad = 0;
      if (kind === 0) {
        x = CW * (0.18 + 0.64 * u);
        rad = CH * (0.07 + 0.11 * r());
        y = baseY - rad * 0.55 - r() * Math.sin(Math.PI * u) * CH * 0.6;
      } else if (kind === 1) {
        x = CW * (0.07 + 0.86 * u);
        rad = CH * (0.06 + 0.09 * r());
        y = baseY - rad * 0.5 - r() * Math.pow(Math.sin(Math.PI * u), 0.7) * CH * 0.36;
      } else if (kind === 2) {
        x = CW * (0.04 + 0.92 * u);
        rad = CH * (0.045 + 0.055 * r());
        y = baseY - rad * 0.4 - r() * CH * 0.1;
      } else {
        x = CW * (0.24 + 0.52 * u);
        rad = CH * (0.06 + 0.08 * r());
        y = baseY - rad * 0.5 - r() * Math.sin(Math.PI * u) * CH * 0.28;
      }
      puffs.push({ x, y, r: rad, s: r() * 10 });
    }
    puffs.sort((a, b) => a.y - b.y); // upper puffs first, lower ones overlap them
    for (const p of puffs) {
      const x0 = Math.max(0, Math.floor(p.x - p.r * 1.1)), x1 = Math.min(CW - 1, Math.ceil(p.x + p.r * 1.1));
      const y0 = Math.max(0, Math.floor(p.y - p.r * 1.1)), y1 = Math.min(CH - 1, Math.ceil(Math.min(p.y + p.r * 1.1, baseY + 2)));
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const dx = (px - p.x) / p.r, dy = (py - p.y) / p.r;
          const d = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          const rr = 1 + 0.05 * Math.sin(ang * 7 + p.s) + 0.03 * Math.sin(ang * 13 + p.s * 2);
          if (d > rr) continue;
          let a = Math.min(1, ((rr - d) * p.r) / 1.4);
          a *= Math.min(1, Math.max(0, (baseY + 1.5 - py) / 2.5));
          if (a <= 0) continue;
          const nx = dx, ny = -dy, nz = Math.sqrt(Math.max(0, 1 - Math.min(1, d * d)));
          const lit = nx * L[0] + ny * L[1] + nz * L[2];
          const t = Math.min(1, Math.max(0, (lit - 0.12) / 0.32));
          const litS = t * t * (3 - 2 * t) * 0.75 + Math.max(0, lit) * 0.25;
          const facing = d > 0.001 ? (nx * L[0] + ny * L[1]) / (d * L2) : 0;
          const rim = Math.pow(Math.min(1, d / rr), 6) * Math.max(0, facing);
          const edge = Math.pow(Math.min(1, d / rr), 5) * (py < baseY - 3 ? 1 : 0.2);
          const i = (H - 1 - (oy + py)) * W + (ox + px);
          R[i] = litS * a + R[i] * (1 - a);
          G[i] = rim * a + G[i] * (1 - a);
          B[i] = edge * a + B[i] * (1 - a);
          A[i] = a + A[i] * (1 - a);
        }
      }
    }
  }
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const a = A[i];
    data[i * 4] = Math.round(Math.min(1, R[i]) * 255);
    data[i * 4 + 1] = Math.round(Math.min(1, G[i]) * 255);
    data[i * 4 + 2] = Math.round(Math.min(1, B[i]) * 255);
    data[i * 4 + 3] = Math.round(a * 255);
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Coconut-palm frond for the anime look: broad tapered leaflets; r = shade, a = coverage. */
export function frondTextureAnime() {
  const W = 512, H = 160;
  const { c, g } = canvas(W, H);
  const r = rng(44);
  const rib = (t: number) => H / 2 + Math.sin(t * Math.PI) * 4;
  for (let i = 0; i < 64; i++) {
    const t = 0.03 + (i / 64) * 0.95;
    const x = t * W;
    const env = Math.sin(Math.min(1, t * 1.08) * Math.PI * 0.94);
    const len = (H / 2 - 6) * (0.3 + 0.7 * env);
    for (const side of [-1, 1]) {
      const back = 18 + r() * 14;
      const w = 5 - t * 2.5;
      const by = rib(t);
      const tipX = x + back, tipY = by + side * len * (0.92 + r() * 0.08);
      const grd = g.createLinearGradient(x, by, tipX, tipY);
      grd.addColorStop(0, 'rgb(70,70,70)');
      grd.addColorStop(0.55, 'rgb(190,190,190)');
      grd.addColorStop(1, 'rgb(255,255,255)');
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(x - w, by);
      g.quadraticCurveTo(x + back * 0.25 - w * side * 0.2, by + side * len * 0.55, tipX, tipY);
      g.quadraticCurveTo(x + back * 0.45 + w, by + side * len * 0.5, x + w, by);
      g.closePath();
      g.fill();
    }
  }
  g.strokeStyle = 'rgb(60,60,60)';
  g.lineWidth = 5;
  g.lineCap = 'round';
  g.beginPath();
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    i === 0 ? g.moveTo(t * W, rib(t)) : g.lineTo(t * (W - 6), rib(t));
  }
  g.stroke();
  return finish(c);
}

/** A cluster of small leaves for foliage cards; r = shade, a = coverage. */
export function leafCluster() {
  const S = 256;
  const { c, g } = canvas(S, S);
  const r = rng(77);
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * S * 0.36;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
    const len = 18 + r() * 16, wid = 7 + r() * 5;
    const rot = a + (r() - 0.5) * 1.2;
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    const grd = g.createLinearGradient(0, -wid, 0, wid);
    const v = Math.round(120 + r() * 135);
    grd.addColorStop(0, `rgb(${v},${v},${v})`);
    grd.addColorStop(1, `rgb(${Math.round(v * 0.55)},${Math.round(v * 0.55)},${Math.round(v * 0.55)})`);
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(-len / 2, 0);
    g.quadraticCurveTo(0, -wid, len / 2, 0);
    g.quadraticCurveTo(0, wid, -len / 2, 0);
    g.fill();
    g.restore();
  }
  return finish(c);
}

/** Tileable bark: vertical fissures and ridges; r = shade. */
export function barkTexture() {
  const S = 256;
  const { c, g } = canvas(S, S);
  const r = rng(91);
  g.fillStyle = 'rgb(170,170,170)';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 46; i++) {
    const x0 = r() * S;
    const w = 1.5 + r() * 5;
    const dark = Math.round(40 + r() * 60);
    for (const ox of [-S, 0, S]) {
      g.strokeStyle = `rgb(${dark},${dark},${dark})`;
      g.lineWidth = w;
      g.beginPath();
      let x = x0 + ox;
      g.moveTo(x, -10);
      for (let y = 0; y <= S + 10; y += 16) {
        x += (r() - 0.5) * 9;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  for (let i = 0; i < 30; i++) {
    const x0 = r() * S;
    const v = Math.round(200 + r() * 55);
    for (const ox of [-S, 0, S]) {
      g.strokeStyle = `rgba(${v},${v},${v},0.6)`;
      g.lineWidth = 1 + r() * 2;
      g.beginPath();
      let x = x0 + ox;
      g.moveTo(x, -10);
      for (let y = 0; y <= S + 10; y += 20) {
        x += (r() - 0.5) * 7;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  const t = finish(c, { repeat: true });
  return t;
}

/**
 * Tileable detail noise for surfaces. r = fine grain, g = medium blotches,
 * b = streaks stretched along x, a = crack lines.
 */
export function detailTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const r = rng(57);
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
  const f1 = lattice(128), f2 = lattice(64), m1 = lattice(16), m2 = lattice(32), st = lattice(64), cr = lattice(12);
  // crack cells
  const cells: [number, number][] = [];
  for (let i = 0; i < 40; i++) cells.push([r(), r()]);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const k = (y * size + x) * 4;
      const fine = f1(u * 128, v * 128) * 0.6 + f2(u * 64, v * 64) * 0.4;
      const med = m1(u * 16, v * 16) * 0.6 + m2(u * 32, v * 32) * 0.4;
      const streak = st(u * 8, v * 64);
      // distance to the two nearest cell points (wrapping) for crack lines
      let d1 = 9, d2 = 9;
      const wu = u + (cr(u * 12, v * 12) - 0.5) * 0.03, wv = v + (cr(u * 12 + 5, v * 12) - 0.5) * 0.03;
      for (const [cx, cy] of cells) {
        let dx = Math.abs(wu - cx), dy = Math.abs(wv - cy);
        dx = Math.min(dx, 1 - dx);
        dy = Math.min(dy, 1 - dy);
        const d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) d2 = d;
      }
      const crack = 1 - Math.min(1, (Math.sqrt(d2) - Math.sqrt(d1)) * 60);
      data[k] = Math.round(fine * 255);
      data[k + 1] = Math.round(med * 255);
      data[k + 2] = Math.round(streak * 255);
      data[k + 3] = Math.round(Math.max(0, crack) * 255);
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
