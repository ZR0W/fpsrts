// The commander's rally point: a swallow-tailed pennant with an arrow on it, and a ring where it stands. It is a sign rather than a
// thing in the world: one merged mesh, drawn over houses and trees, that grows as the camera goes up so it can be read from any height.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from '../../shared/defs.ts';
import type { Vec2, World } from '../../shared/world.ts';

/** no side, ping or order has this color */
export const RALLY = '#3df0ff';
const INK = '#10242a', LEAN = 0.45; // leans back a little, towards a camera that looks down on it
/** a flat shape in one color; `lie`: flat on the ground instead of upright */
function part(g: THREE.BufferGeometry, color: string, lie = false) {
  const c = new THREE.Color(color), n = g.index ? g.toNonIndexed() : g; n.rotateX(lie ? -Math.PI / 2 : -LEAN); n.deleteAttribute('uv'); n.deleteAttribute('normal');
  n.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3)); return n;
}
const poly = (...p: [number, number][]) => new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y))));
const tail = (o: number) => poly([-0.2 - o, 8 + o], [4.9 + o * 2, 8 + o], [3.7 + o, 6.6], [4.9 + o * 2, 5.2 - o], [-0.2 - o, 5.2 - o]);

export class RallyFlag {
  private mesh: THREE.Mesh; private world: World;
  constructor(scene: THREE.Scene, world: World) {
    this.world = world; const parts = [ // from back to front, because nothing in it is tested for depth
      part(new THREE.RingGeometry(1.35, 2.35, 28), INK, true), part(new THREE.RingGeometry(1.6, 2.1, 28), RALLY, true), part(poly([-0.45, 0], [0.45, 0], [0.45, 8.2], [-0.45, 8.2]), INK), part(tail(0.28), INK),
      part(poly([-0.2, 0], [0.2, 0], [0.2, 8], [-0.2, 8]), '#ffffff'), part(tail(0), RALLY), part(poly([1, 7.5], [1.7, 7.5], [2.7, 6.6], [1.7, 5.7], [1, 5.7], [1.95, 6.6]), INK)];
    this.mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false })); parts.forEach(p => p.dispose());
    this.mesh.renderOrder = 5; this.mesh.visible = false; scene.add(this.mesh);
  }
  /** `at`: null hides it, as in the field view. `h`: the camera's height */
  update(at: Vec2 | null, h: number) { const m = this.mesh; m.visible = !!at; if (at) { m.position.set(at.x, this.world.surface(at.x, at.z) + 0.1, at.z); m.scale.setScalar(clamp(h / 65, 0.6, 3)); } }
}
