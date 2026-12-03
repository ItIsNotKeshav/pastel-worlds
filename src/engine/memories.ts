import * as THREE from 'three';
import { glowTexture, beamTexture } from './textures';

interface Item {
  base: THREE.Vector3;
  orb: THREE.Sprite;
  core: THREE.Sprite;
  beam: THREE.Mesh;
  taken: boolean;
  t: number;
  phase: number;
}

/** Glowing pickups with a faint light pillar so they can be spotted from afar. */
export class Memories {
  group = new THREE.Group();
  items: Item[] = [];
  found = 0;

  constructor(positions: THREE.Vector3[], color: THREE.ColorRepresentation) {
    const glow = glowTexture();
    const beamTex = beamTexture();
    const beamGeo = new THREE.PlaneGeometry(0.8, 30);
    beamGeo.translate(0, 15, 0);
    positions.forEach((p, i) => {
      const orb = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
      );
      orb.scale.setScalar(1.5);
      const core = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glow, color: '#ffffff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
      );
      core.scale.setScalar(0.45);
      const beam = new THREE.Mesh(
        beamGeo,
        new THREE.MeshBasicMaterial({
          map: beamTex,
          color,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
          opacity: 0.4,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );
      orb.position.copy(p);
      core.position.copy(p);
      beam.position.set(p.x, p.y - 1.2, p.z);
      this.group.add(orb, core, beam);
      this.items.push({ base: p.clone(), orb, core, beam, taken: false, t: 0, phase: i * 1.7 });
    });
  }

  /** Mark pickups found in an earlier build of the world as already taken. */
  restore(flags: boolean[]) {
    flags.forEach((f, i) => {
      const it = this.items[i];
      if (!f || !it) return;
      it.taken = true;
      it.t = 1;
      it.orb.visible = it.core.visible = it.beam.visible = false;
      this.found++;
    });
  }

  get total() {
    return this.items.length;
  }

  /** Returns how many were picked up this frame. */
  update(t: number, dt: number, camera: THREE.Camera, feet: THREE.Vector3, canCollect: boolean) {
    let picked = 0;
    for (const it of this.items) {
      if (it.taken) {
        if (it.t < 1) {
          it.t = Math.min(1, it.t + dt * 1.4);
          const e = 1 - Math.pow(1 - it.t, 3);
          it.orb.scale.setScalar(1.5 + e * 5);
          (it.orb.material as THREE.SpriteMaterial).opacity = 1 - e;
          (it.core.material as THREE.SpriteMaterial).opacity = 1 - e;
          it.orb.position.y = it.base.y + e * 2.5;
          it.core.position.y = it.orb.position.y;
          (it.beam.material as THREE.MeshBasicMaterial).opacity = 0.4 * (1 - e);
          if (it.t >= 1) {
            it.orb.visible = it.core.visible = it.beam.visible = false;
          }
        }
        continue;
      }
      const y = it.base.y + Math.sin(t * 1.8 + it.phase) * 0.22;
      it.orb.position.y = it.core.position.y = y;
      const pulse = 1.5 + Math.sin(t * 3 + it.phase) * 0.12;
      it.orb.scale.setScalar(pulse);
      // pillar faces the camera and is more visible from far away
      const dx = camera.position.x - it.beam.position.x;
      const dz = camera.position.z - it.beam.position.z;
      it.beam.rotation.y = Math.atan2(dx, dz);
      const dist = Math.hypot(dx, dz);
      (it.beam.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp((dist - 6) / 60, 0.04, 0.26);
      if (canCollect) {
        const hx = feet.x - it.base.x, hz = feet.z - it.base.z;
        const dy = it.base.y - feet.y;
        if (hx * hx + hz * hz < 1.7 * 1.7 && dy > -1.5 && dy < 3.2) {
          it.taken = true;
          it.t = 0;
          this.found++;
          picked++;
        }
      }
    }
    return picked;
  }
}
