// The Axis set pieces as things to look at: a wooden lookout tower, a dump of fuel and shells, and what lies around in a
// mortar pit. Each kind is one merged shape with its colors in the corners, so all of them together cost a few draw calls.
// The sandbags around them are ordinary low walls: see scenery.ts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry, TAU, TOWER, type PieceKind } from '../../shared/defs.ts';
import { DECK, type Piece, type World } from '../../shared/world.ts';

type V3 = [number, number, number];
const WOOD = 0x6a5236, PALE = 0x8a6a40, BEAM = 0x3a2d22, DRUM = 0x4f5a3a, FUEL = 0x8c3b2a, CHAR = 0x2a2522, STEEL = 0x343a40, BAG = [0x8a7c5c, 0x7d7153, 0x93866a], CANVAS = 0x6f7050;
/** collects boxes and barrels into one shape */
class Shape {
  private geos: THREE.BufferGeometry[] = []; private c = new THREE.Color();
  put(g: THREE.BufferGeometry, color: number, at: V3, rot: V3 = [0, 0, 0]) {
    const n = g.index ? g.toNonIndexed() : g; n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1))); this.c.setHex(color);
    n.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n.attributes.position.count }, () => [this.c.r, this.c.g, this.c.b]).flat(), 3)); this.geos.push(n); return this;
  }
  box(w: number, h: number, d: number, color: number, at: V3, rot?: V3) { return this.put(new THREE.BoxGeometry(w, h, d), color, at, rot); }
  drum(color: number, at: V3, rot?: V3, h = 0.9) { return this.put(new THREE.CylinderGeometry(0.3, 0.3, h, 9), color, at, rot); }
  /** a beam between two places */
  beam(t: number, color: number, a: V3, b: V3) { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length(), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); return this.box(t, l, t, color, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [e.x, e.y, e.z]); }
  build() { const g = mergeGeometries(this.geos); this.geos.forEach(x => x.dispose()); return g; }
}
function tower(H: number) {
  const s = new Shape(), R = mulberry(5), r = (a: number, b: number) => a + R() * (b - a), D = DECK, L = D - 0.175;
  for (const x of [-L, L]) for (const z of [-L, L]) { s.box(0.35, H + 0.4, 0.35, BEAM, [x, H / 2 - 0.2, z]); s.box(0.14, 1.15, 0.14, WOOD, [x, H + 0.55, z]); }
  for (const u of [-L, L]) for (const [lo, hi] of [[1.1, H * 0.55], [H * 0.55, H - 0.4]]) { s.beam(0.13, WOOD, [-L, lo, u], [L, hi, u]); s.beam(0.13, WOOD, [L, lo, u], [-L, hi, u]); if (u < 0) { s.beam(0.13, WOOD, [u, lo, -L], [u, hi, L]); s.beam(0.13, WOOD, [u, lo, L], [u, hi, -L]); } } // crossed on three sides; the ladder is on the fourth
  for (const z of [-L, L]) s.box(D * 2, 0.22, 0.22, BEAM, [0, H - 0.3, z]); for (let x = -D + 0.2; x < D; x += 0.4) s.box(0.37, 0.12, D * 2, R() < 0.5 ? WOOD : PALE, [x, H - 0.06, 0]);
  for (const y of [0.55, 1.08]) { for (const u of [-L, L]) s.box(D * 2, 0.09, 0.09, WOOD, [0, H + y, u]); s.box(0.09, 0.09, D * 2, WOOD, [-L, H + y, 0]); for (const u of [-1, 1]) s.box(0.09, 0.09, D - 0.5, WOOD, [L, H + y, u * (D / 2 + 0.3)]); }
  const bag = (x: number, y: number, z: number, turn: number) => s.box(0.84, 0.36, 0.5, BAG[Math.floor(R() * 3)], [x, y, z], [r(-0.05, 0.05), turn + r(-0.08, 0.08), r(-0.05, 0.05)]);
  for (let row = 0; row < 3; row++) for (let u = -D + 0.45 + (row % 2) * 0.3; u < D - 0.2; u += 0.84) { for (const e of [-D + 0.28, D - 0.28]) { bag(u, 0.18 + row * 0.35, e, 0); bag(e, 0.18 + row * 0.35, u, Math.PI / 2); } if (row < 2) bag(-L + 0.1, H + 0.18 + row * 0.35, u, Math.PI / 2); } // the way in is closed off, and there is cover up on the west side
  for (const z of [-0.28, 0.28]) s.beam(0.09, WOOD, [D + 0.75, 0, z], [D + 0.05, H + 0.7, z]); for (let y = 0.4; y < H; y += 0.42) s.box(0.07, 0.07, 0.56, PALE, [D + 0.75 - 0.7 * y / (H + 0.7), y, 0]);
  s.box(0.7, 0.42, 0.45, PALE, [1.3, H + 0.21, 1.5], [0, 0.3, 0]); return s.build();
}
function fallenTower() {
  const s = new Shape(), R = mulberry(8), r = (a: number, b: number) => a + R() * (b - a), L = DECK - 0.2;
  for (const [x, z, h] of [[-L, -L, 1.7], [L, -L, 0.8], [-L, L, 0.6], [L, L, 1.2]]) s.box(0.35, h + 0.4, 0.35, BEAM, [x, h / 2 - 0.2, z], [r(-0.2, 0.2), 0, r(-0.2, 0.2)]);
  for (let i = 0; i < 9; i++) s.box(0.22, 0.22, r(2.2, 4.6), i % 2 ? BEAM : WOOD, [r(-2, 2), r(0.15, 0.8), r(-2, 2)], [r(-0.25, 0.25), r(0, TAU), 0]); for (let i = 0; i < 16; i++) s.box(0.37, 0.1, r(1, 3), i % 3 ? WOOD : CHAR, [r(-2.6, 2.6), r(0.1, 0.7), r(-2.6, 2.6)], [r(-0.4, 0.4), r(0, TAU), r(-0.3, 0.3)]);
  for (let i = 0; i < 12; i++) s.box(0.84, 0.34, 0.5, BAG[i % 3], [r(-2.8, 2.8), 0.15, r(-2.8, 2.8)], [r(-0.3, 0.3), r(0, TAU), 0]); return s.build();
}
/** fills the 3.6 by 2.8 by 1.7 m that shots and walkers meet */
function dump() {
  const s = new Shape(), R = mulberry(11), r = (a: number, b: number) => a + R() * (b - a);
  s.box(3.6, 0.12, 2.8, BEAM, [0, 0.06, 0]); // boards keep it out of the mud
  for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 2; i++) for (let j = 0; j < 3 - layer; j++) { const x = -1.25 + i * 0.95 + r(-0.04, 0.04), z = -0.92 + layer * 0.45 + j * 0.92, y = 0.37 + layer * 0.5; s.box(0.88, 0.48, 0.85, (i + j + layer) % 2 ? PALE : 0x7a7044, [x, y, z], [0, r(-0.06, 0.06), 0]); s.box(0.9, 0.07, 0.12, BEAM, [x, y + 0.1, z + 0.38]); }
  for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) { const x = 0.75 + i * 0.68, z = -1.02 + j * 0.68; s.drum(j % 3 ? DRUM : FUEL, [x, 0.57, z]); s.drum(STEEL, [x, 0.72, z], undefined, 0.05); }
  for (let j = 0; j < 3; j++) s.drum(j === 1 ? FUEL : DRUM, [1.08, 1.32, -0.7 + j * 0.72], [0, 0, Math.PI / 2]); s.box(1.5, 0.05, 1.9, CANVAS, [-0.8, 1.66, 0], [0.05, 0.05, 0.03]);
  for (let i = 0; i < 4; i++) s.put(new THREE.CylinderGeometry(0.07, 0.1, 0.7, 6), 0x55604a, [2.15, 0.13 + (i === 3 ? 0.17 : 0), -0.6 + (i % 3) * 0.24 + (i === 3 ? 0.12 : 0)], [0, 0, Math.PI / 2]); return s.build();
}
function burntDump() {
  const s = new Shape(), R = mulberry(12), r = (a: number, b: number) => a + R() * (b - a);
  s.put(new THREE.CylinderGeometry(3.4, 3.8, 0.06, 14), 0x1f1b18, [0, 0.03, 0]); for (let i = 0; i < 10; i++) s.box(r(0.3, 0.9), r(0.15, 0.45), r(0.3, 0.8), CHAR, [r(-2, 2), 0.2, r(-1.7, 1.7)], [r(-0.5, 0.5), r(0, TAU), r(-0.4, 0.4)]);
  for (let i = 0; i < 6; i++) s.drum(i % 2 ? CHAR : 0x4a3a30, [r(-3, 3), 0.3, r(-2.6, 2.6)], [Math.PI / 2, r(0, TAU), 0], r(0.6, 0.9)); for (let i = 0; i < 8; i++) s.box(0.12, 0.1, r(0.8, 1.8), BEAM, [r(-2.5, 2.5), 0.15, r(-2.2, 2.2)], [r(-0.4, 0.4), r(0, TAU), 0]); return s.build();
}
/** boxes of mortar bombs, a boarded floor, a table with a map */
function pit() {
  const s = new Shape(), R = mulberry(14), r = (a: number, b: number) => a + R() * (b - a);
  for (let i = 0; i < 7; i++) s.box(0.5, 0.06, 3.4, i % 2 ? WOOD : PALE, [-1.6 + i * 0.52, 0.02, r(-0.1, 0.1)]);
  for (const [x, z, k] of [[-1.7, 1.75, 2], [-0.8, 1.85, 1], [0.6, -1.9, 1]]) for (let i = 0; i < k; i++) s.box(0.8, 0.34, 0.42, 0x5d6340, [x, 0.22 + i * 0.35, z], [0, r(-0.15, 0.15), 0]);
  for (let i = 0; i < 6; i++) { const x = 0.25 + (i % 3) * 0.2, z = 1.75 + Math.floor(i / 3) * 0.22; s.put(new THREE.CylinderGeometry(0.055, 0.075, 0.42, 6), 0x3f4a34, [x, 0.26, z]); s.put(new THREE.ConeGeometry(0.055, 0.12, 6), STEEL, [x, 0.53, z]); }
  s.box(0.9, 0.06, 0.6, PALE, [-1.75, 0.7, -1.7]); s.box(0.7, 0.01, 0.45, 0xd8cda8, [-1.75, 0.74, -1.7], [0, 0.1, 0]); for (const x of [-2.1, -1.4]) s.box(0.06, 0.68, 0.5, BEAM, [x, 0.34, -1.7]); return s.build();
}
const MAKE: Record<PieceKind, { up: () => THREE.BufferGeometry; down?: () => THREE.BufferGeometry }> = { tower: { up: () => tower(TOWER.height), down: fallenTower }, dump: { up: dump, down: burntDump }, mortar: { up: pit } };

export class SetPieces {
  private meshes: { im: THREE.InstancedMesh; of: Piece[]; down: boolean; tall: number }[] = []; private world: World; private key = '';
  constructor(scene: THREE.Scene, world: World) {
    this.world = world; const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const kind of ['tower', 'dump', 'mortar'] as PieceKind[]) {
      const of = world.pieces.filter(p => p.kind === kind); if (!of.length) continue;
      for (const down of [false, true]) { const make = MAKE[kind][down ? 'down' : 'up']; if (!make) continue; const im = new THREE.InstancedMesh(make(), mat, of.length); im.castShadow = im.receiveShadow = true; this.meshes.push({ im, of, down, tall: kind === 'tower' && !down ? TOWER.height : 0 }); scene.add(im); this.place(im, of, () => true, 1); im.computeBoundingSphere(); }
    }
  }
  private place(im: THREE.InstancedMesh, of: Piece[], on: (p: Piece) => boolean, tall: number) { const m = new THREE.Matrix4(); im.visible = false; of.forEach((p, i) => { if (on(p)) { im.visible = true; m.makeScale(1, tall, 1).setPosition(p.x, p.y, p.z); } else m.makeScale(0, 0, 0); im.setMatrixAt(i, m); }); im.instanceMatrix.needsUpdate = true; }
  /** Standing or fallen, and from above only those this side has found. True: something changed */
  update(field: boolean) {
    const W = this.world, hid = (p: Piece) => !field && W.unseen.has(p.i), key = W.pieces.map(p => (hid(p) ? 0 : p.ob?.broken ? 2 : 1)).join('') + TOWER.height; if (key === this.key) return false; this.key = key;
    for (const { im, of, down, tall } of this.meshes) this.place(im, of, p => !hid(p) && !!p.ob?.broken === down, tall ? TOWER.height / tall : 1); return true;
  }
}
