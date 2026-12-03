import * as THREE from 'three';
import { NOISE, SHARED_DECL, FOG_APPLY } from '../engine/glsl';
import type { Kit } from '../engine/materials';
import type { Rand } from '../engine/noise';

const header = (kit: Kit) =>
  kit.pre + NOISE + SHARED_DECL + 'uniform vec3 uCamFwd; uniform vec3 uCamRight; uniform float uPixelRatio;\n' + kit.sky + FOG_APPLY;

/* --------------------------------------------------------------- birds */

/** A loose flock of flapping V silhouettes circling a point. */
export function flock(
  kit: Kit,
  rand: Rand,
  n: number,
  center: THREE.Vector3,
  radius: number,
  color: THREE.ColorRepresentation,
  opts: { shape?: 'bird' | 'bat'; flap?: number; speed?: number; spread?: number; size?: number } = {},
) {
  const g = new THREE.BufferGeometry();
  let pos: number[];
  let wing: number[];
  if (opts.shape === 'bat') {
    // body plus scalloped wings fanned from the centre
    const edge = [[-0.06, 0.08], [-0.5, 0.05], [-0.38, -0.1], [-0.27, -0.03], [-0.17, -0.12], [-0.06, -0.06]];
    pos = [];
    wing = [];
    for (const s of [-1, 1]) {
      for (let i = 0; i < edge.length - 1; i++) {
        const a = edge[i], b = edge[i + 1];
        pos.push(0, 0, 0, s * a[0], 0, a[1], s * b[0], 0, b[1]);
        wing.push(0, Math.abs(a[0]) / 0.5, Math.abs(b[0]) / 0.5);
      }
    }
    pos.push(0, 0, 0.12, -0.04, 0, -0.1, 0.04, 0, -0.1);
    wing.push(0, 0, 0);
  } else {
    // body at origin, wings out along ±x, slight sweep back (+z)
    const span = 0.9;
    pos = [0, 0, -0.12, -span, 0, 0.18, 0, 0, 0.1, 0, 0, -0.12, 0, 0, 0.1, span, 0, 0.18];
    wing = [0, 1, 0, 0, 0, 1];
  }
  const flapRate = opts.flap ?? 7.5;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...kit.uniforms, uColor: { value: new THREE.Color(color) }, uFlap: { value: flapRate } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uFlap; attribute float aWing; varying vec3 vWP;
      void main(){
        vec3 p = position;
        vec3 o = (modelMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
        float ph = o.x * 0.7 + o.z * 0.3;
        p.y += aWing * sin(uTime * uFlap + ph) * 0.45;
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vWP = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: header(kit) + /* glsl */ `
      uniform vec3 uColor; varying vec3 vWP;
      void main(){ gl_FragColor = vec4(applyFog(uColor, vWP, 0.7), 1.0); }`,
  });
  const mesh = new THREE.InstancedMesh(g, mat, n);
  mesh.frustumCulled = false;
  const birds = Array.from({ length: n }, () => ({
    r: radius * (0.6 + rand() * 0.5),
    h: center.y + (rand() - 0.5) * (opts.spread ?? 8),
    a: rand() * Math.PI * 2,
    s: (opts.speed ?? 0.1) * (0.8 + rand() * 0.5) * (rand() < 0.5 && opts.shape === 'bat' ? -1 : 1),
    bob: rand() * 10,
    size: (opts.size ?? 1.4) * (1 + rand() * 0.8),
  }));
  const o = new THREE.Object3D();
  const update = (t: number, dt: number) => {
    birds.forEach((b, i) => {
      b.a += b.s * dt;
      const wob = Math.sin(t * 0.3 + b.bob) * 6;
      o.position.set(center.x + Math.cos(b.a) * (b.r + wob), b.h + Math.sin(t * 0.7 + b.bob) * 1.5, center.z + Math.sin(b.a) * (b.r + wob));
      // face along the circle
      o.rotation.set(0, -b.a + (b.s < 0 ? Math.PI : 0), Math.sin(t * (opts.shape === 'bat' ? 2.3 : 0.5) + b.bob) * (opts.shape === 'bat' ? 0.4 : 0.15));
      o.scale.setScalar(b.size);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0, 0);
  return { mesh, update };
}

/* ------------------------------------------------------- shooting stars */

/** White streaks that cross the sky, like the flicked strokes in the drawing. */
export function shootingStars(kit: Kit, rand: Rand, max: number, accept: (d: THREE.Vector3) => boolean) {
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(-0.5, 0, 0); // head at origin, tail along -x
  const pool = Array.from({ length: max }, () => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uLife: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uLife; varying vec2 vUv;
        void main(){
          float along = vUv.x;               // 0 tail .. 1 head
          float across = abs(vUv.y - 0.5) * 2.0;
          float w = mix(0.15, 1.0, along);
          float a = smoothstep(w, w * 0.2, across) * pow(along, 1.6);
          float life = smoothstep(0.0, 0.15, uLife) * (1.0 - smoothstep(0.65, 1.0, uLife));
          gl_FragColor = vec4(vec3(1.0, 0.98, 0.95), a * life);
        }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.visible = false;
    m.frustumCulled = false;
    group.add(m);
    return { m, mat, life: 1, dur: 1, start: new THREE.Vector3(), vel: new THREE.Vector3(), len: 30 };
  });
  const R = 380;
  const d = new THREE.Vector3();
  const up = new THREE.Vector3();
  const spawn = () => {
    const s = pool.find((p) => p.life >= 1);
    if (!s) return false;
    for (let k = 0; k < 20; k++) {
      const th = rand() * Math.PI * 2;
      const y = 0.25 + rand() * 0.65;
      const r = Math.sqrt(1 - y * y);
      d.set(r * Math.cos(th), y, r * Math.sin(th));
      if (accept(d)) break;
    }
    s.start.copy(d).multiplyScalar(R);
    // fall mostly downward and sideways
    const side = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
    if (rand() < 0.5) side.negate();
    up.set(0, -1, 0).addScaledVector(side, 1.4 + rand()).normalize();
    s.vel.copy(up).multiplyScalar(90 + rand() * 80);
    s.len = 25 + rand() * 30;
    s.dur = 0.9 + rand() * 0.8;
    s.life = 0;
    s.m.visible = true;
    return true;
  };
  const tmp = new THREE.Vector3();
  const update = (dt: number, camera: THREE.Camera) => {
    group.position.copy(camera.position);
    for (const s of pool) {
      if (s.life >= 1) continue;
      s.life = Math.min(1, s.life + dt / s.dur);
      tmp.copy(s.start).addScaledVector(s.vel, s.life * s.dur);
      s.m.position.copy(tmp);
      // orient the quad along the velocity and face the camera
      const dir = s.vel.clone().normalize();
      const toCam = tmp.clone().negate().normalize();
      const n = new THREE.Vector3().crossVectors(dir, toCam).normalize();
      const b = new THREE.Vector3().crossVectors(n, dir);
      const m = new THREE.Matrix4().makeBasis(dir, n, b);
      s.m.quaternion.setFromRotationMatrix(m);
      s.m.scale.set(s.len, 1.6, 1);
      s.mat.uniforms.uLife.value = s.life;
      if (s.life >= 1) s.m.visible = false;
    }
  };
  return { group, spawn, update };
}

/** Distance helper for colliders. */
export const circle = (x: number, z: number, r: number) => ({ x, z, r });
