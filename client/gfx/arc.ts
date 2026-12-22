// The aiming arc: the way a grenade, smoke canister or mortar shell would fly if it were fired now, with an arrowhead where it comes down.
import * as THREE from 'three';
import { alongPath, pathOf, type Shot } from '../../shared/flight.ts';
import type { Vec3, World } from '../../shared/world.ts';

/** points along the curve, and from hand to landing: half width in metres near the eye, and at least this share of the distance, so that it stays some pixels wide far off. HEAD: length of the arrowhead's two strokes, the same way */
const N = 48, NEAR = 0.009, FAR = 0.0022, HEAD = { near: 0.12, far: 0.027 };
/** across the ribbon: a dark rim on both sides of a bright band, which shows up on snow, on grass and in the dark */
const ACROSS = [-1.9, -1, 1, 1.9], BRIGHT = [1, 0.83, 0.38], DARK = [0.05, 0.035, 0.015];
/** the curve and the two strokes; each point is one row of four corners */
const ROWS = N + 1 + 4;

/** One mesh whose corners are filled in again each frame it shows. It is drawn twice: solid where you can see it, and faintly through hills, walls and men */
export class AimArc {
  private world: World; private mesh: THREE.Mesh; private at = new Float32Array(ROWS * 12); private buf = new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage); private p: Vec3 = { x: 0, y: 0, z: 0 }; private q: Vec3 = { x: 0, y: 0, z: 0 };
  constructor(scene: THREE.Scene, world: World) {
    this.world = world; const tint = new Float32Array(ROWS * 16), index: number[] = [], g = new THREE.BufferGeometry();
    for (let r = 0; r < ROWS; r++) for (let k = 0; k < 4; k++) { // it fades in from the hand, so that it doesn't start with a stump in your face
      const rim = k === 0 || k === 3, a = r > N ? 1 : Math.min(1, r / 6); tint.set([...(rim ? DARK : BRIGHT), rim ? 0.55 * a : a], (r * 4 + k) * 4);
      if (k < 3 && r !== N && r !== N + 2 && r !== ROWS - 1) { const i = r * 4 + k; index.push(i, i + 1, i + 4, i + 1, i + 5, i + 4); }
    }
    g.setAttribute('position', this.buf); g.setAttribute('color', new THREE.BufferAttribute(tint, 4)); g.setIndex(index); g.addGroup(0, index.length, 0); g.addGroup(0, index.length, 1);
    const mat = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false, ...o });
    this.mesh = new THREE.Mesh(g, [mat({ depthTest: false, opacity: 0.55 }), mat({ opacity: 0.95 })]); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5; scene.add(this.mesh);
  }
  get shown() { return this.mesh.visible; }
  hide() { this.mesh.visible = false; }
  /** `eye`: the camera, already in place */
  show(shot: Shot, eye: THREE.PerspectiveCamera) {
    const { p, q } = this, path = pathOf(shot, this.world), e = eye.matrixWorld.elements, zoom = eye.fov / 85; let r = 0; this.mesh.visible = true;
    for (let i = 0; i <= N; i++) { const t = path.T * (i / N) ** 1.6; alongPath(path, t, p); alongPath(path, t + path.T * 0.004, q); if (i === N) { alongPath(path, t - path.T * 0.004, q); q.x = 2 * p.x - q.x; q.y = 2 * p.y - q.y; q.z = 2 * p.z - q.z; } this.row(r++, p, q.x - p.x, q.y - p.y, q.z - p.z, e, zoom); }
    // the arrowhead faces the player: two strokes up from the spot, one to either side
    const d = Math.hypot(p.x - e[12], p.y - e[13], p.z - e[14]) * zoom, l = Math.max(HEAD.near, HEAD.far * d);
    for (const side of [-1, 1]) { const x = e[0] * side + e[4] * 1.3, y = e[1] * side + e[5] * 1.3, z = e[2] * side + e[6] * 1.3; this.row(r++, path.b, x, y, z, e, zoom); q.x = path.b.x + x * l; q.y = path.b.y + y * l; q.z = path.b.z + z * l; this.row(r++, q, x, y, z, e, zoom); }
    this.buf.needsUpdate = true;
  }
  /** four corners across the line at p, which runs along d, turned to the camera */
  private row(r: number, p: Vec3, dx: number, dy: number, dz: number, e: number[], zoom: number) {
    const vx = p.x - e[12], vy = p.y - e[13], vz = p.z - e[14], far = Math.hypot(vx, vy, vz) * zoom, w = Math.max(NEAR, far * FAR); let x = dy * vz - dz * vy, y = dz * vx - dx * vz, z = dx * vy - dy * vx; const l = Math.hypot(x, y, z);
    if (l > 1e-6) { x /= l; y /= l; z /= l; } else { x = e[0]; y = e[1]; z = e[2]; } // it runs straight away from the eye
    for (let k = 0; k < 4; k++) { const i = (r * 4 + k) * 3, s = ACROSS[k] * w; this.at[i] = p.x + x * s; this.at[i + 1] = p.y + y * s; this.at[i + 2] = p.z + z * s; }
  }
}
