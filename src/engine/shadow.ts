import * as THREE from 'three';
import type { Kit } from './materials';

/**
 * A single directional shadow map that follows the player. Casters are any
 * mesh whose material carries a `depthMat` companion (see silhouette()).
 */
export class Shadows {
  rt: THREE.WebGLRenderTarget;
  cam: THREE.OrthographicCamera;
  private casters: THREE.Mesh[] = [];
  private half: number;
  private res: number;
  private tmp = new THREE.Vector3();
  private m = new THREE.Matrix4();

  constructor(private kit: Kit, res = 2048, half = 42) {
    this.res = res;
    this.half = half;
    const depth = new THREE.DepthTexture(res, res);
    depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(res, res, { depthTexture: depth, depthBuffer: true, stencilBuffer: false });
    this.rt.texture.generateMipmaps = false;
    this.cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, 260);
    this.cam.layers.set(1);
    const u = kit.uniforms;
    u.uShadowMap.value = depth;
    u.uShadowTexel.value.set(1 / res, 1 / res);
    u.uShadowOn.value = 1;
  }

  collect(scene: THREE.Scene) {
    this.casters = [];
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.noShadow) return;
      const mat = m.material as THREE.Material;
      if (mat && !Array.isArray(mat) && mat.userData.depthMat) {
        m.layers.enable(1);
        this.casters.push(m);
      }
    });
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, centre: THREE.Vector3, dir: THREE.Vector3) {
    // aim the box along the light, snapped to whole texels so edges do not crawl
    const cam = this.cam;
    cam.position.copy(centre).addScaledVector(dir, 130);
    cam.lookAt(centre);
    cam.updateMatrixWorld();
    const texel = (this.half * 2) / this.res;
    this.m.copy(cam.matrixWorldInverse);
    this.tmp.copy(centre).applyMatrix4(this.m);
    const sx = Math.round(this.tmp.x / texel) * texel - this.tmp.x;
    const sy = Math.round(this.tmp.y / texel) * texel - this.tmp.y;
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    cam.position.addScaledVector(right, sx).addScaledVector(up, sy);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();

    const u = this.kit.uniforms;
    (u.uShadowMatrix.value as THREE.Matrix4).multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    (u.uShadowDir.value as THREE.Vector3).copy(dir);

    for (const c of this.casters) {
      c.userData.mat0 = c.material;
      c.material = (c.material as THREE.Material).userData.depthMat;
    }
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear(true, true, false);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget);
    for (const c of this.casters) c.material = c.userData.mat0;
  }

  dispose() {
    this.rt.depthTexture?.dispose();
    this.rt.dispose();
  }
}
