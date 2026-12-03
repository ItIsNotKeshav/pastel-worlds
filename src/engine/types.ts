import type * as THREE from 'three';
import type { Kit } from './materials';
import type { Ambience } from './audio';
import type { Style } from './style';

export type Quality = 'low' | 'high';

export interface Interactable {
  id: string;
  /** Prompt shown when the player is close, e.g. "Sit beside them" */
  label: string;
  leaveLabel?: string;
  pos: THREE.Vector3;
  radius: number;
  kind: 'seat' | 'action';
  /** For seats: writes the eye position for time t (seconds since sitting) */
  seat?: (t: number, out: THREE.Vector3) => void;
  seatYaw?: number;
  seatPitch?: number;
  /** Where the player stands after leaving a seat */
  exit?: THREE.Vector3;
  onStart?: () => void;
  onEnd?: () => void;
  available?: () => boolean;
}

export interface Collider {
  x: number;
  z: number;
  r: number;
}

export interface FrameInfo {
  camera: THREE.PerspectiveCamera;
  playerPos: THREE.Vector3;
  seated: string | null;
}

export interface World {
  kit: Kit;
  /** Height of the walkable surface at x,z */
  surfaceAt(x: number, z: number): number;
  /** Optional extra rule for where the player may stand (cliffs, beams) */
  walkable?(x: number, z: number): boolean;
  colliders: Collider[];
  bounds: { x: number; z: number; r: number };
  /** where the drawing was "shot" from; fov is the vertical field of view that frames it */
  spawn: { x: number; z: number; yaw: number; pitch: number; fov?: number };
  /** Optional view adjustment for tall portrait screens */
  spawnPortrait?: { yaw: number; pitch: number };
  memories: THREE.Vector3[];
  memoryColor: THREE.ColorRepresentation;
  interactables: Interactable[];
  ambience: 'shore' | 'wind' | 'night';
  post: {
    warp: number;
    grain: number;
    vignette: number;
    bloom?: number;
    threshold?: number;
    saturation?: number;
    rays?: number;
    flare?: number;
    lightColor?: THREE.ColorRepresentation;
  };
  /** direction of the sun or moon, for light shafts and lens flare */
  lightDir?: THREE.Vector3;
  /** direction toward the light used for cast shadows (anime look only) */
  shadowDir?: THREE.Vector3;
  /** Objects that should stay centred on the camera (sky, stars) */
  followCamera: THREE.Object3D[];
  update(t: number, dt: number, f: FrameInfo): void;
}

export interface BuildCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  quality: Quality;
  isTouch: boolean;
  audio: Ambience;
  style: Style;
}

export type WorldFactory = (ctx: BuildCtx) => World;
