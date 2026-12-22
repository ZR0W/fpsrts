// The commander's view of set-up machine guns: a fan on the ground showing the arc each one can fire in, in its side's color.
// All the fans are one mesh, rebuilt each frame to follow the ground.
import * as THREE from 'three';
import { TEAMS } from '../../shared/defs.ts';
import type { Team } from '../../shared/defs.ts';
import { gunArc } from '../../shared/lead.ts';
import type { Ent } from '../../shared/protocol.ts';
import type { World } from '../../shared/world.ts';

const PLAN = new THREE.Color(0x9cff8a), MOST = 24, RAYS = 11, RINGS = [1.4, 5, 9, 13, 17, 21], EACH = RAYS * RINGS.length;

export class Facing {
  private world: World; private geo = new THREE.BufferGeometry(); private pos = new Float32Array(MOST * EACH * 3); private col = new Float32Array(MOST * EACH * 4); private tint = TEAMS.map(t => new THREE.Color(t.css)); private mesh: THREE.Mesh;
  constructor(scene: THREE.Scene, world: World) {
    this.world = world; const index: number[] = [];
    for (let n = 0; n < MOST; n++) for (let r = 0; r < RINGS.length - 1; r++) for (let a = 0; a < RAYS - 1; a++) { const i = n * EACH + r * RAYS + a; index.push(i, i + RAYS, i + 1, i + 1, i + RAYS, i + RAYS + 1); }
    this.geo.setIndex(index); this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage)); this.geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; scene.add(this.mesh);
  }
  /** shows every set-up machine gun in the list, which holds only men this player may see. `plan`: one the commander is placing */
  update(ents: Ent[], plan: { x: number; z: number; tyaw: number; team: Team } | null = null) {
    const guns = ents.filter(e => e.alive && e.up && e.w === 'hmg').slice(0, plan ? MOST - 1 : MOST), all = plan ? [...guns, plan] : guns; let n = 0;
    for (const e of all) {
      const c = e === plan ? PLAN : this.tint[e.team], arc = gunArc(e !== plan && (e as Ent).player);
      for (let r = 0; r < RINGS.length; r++) for (let a = 0; a < RAYS; a++) {
        const i = n * EACH + r * RAYS + a, side = a / (RAYS - 1) * 2 - 1, yaw = e.tyaw + side * arc, x = e.x + Math.sin(yaw) * RINGS[r], z = e.z + Math.cos(yaw) * RINGS[r], fade = 1 - r / (RINGS.length - 1);
        this.pos.set([x, this.world.ground(x, z) + 0.25, z], i * 3); this.col.set([c.r, c.g, c.b, fade * (Math.abs(side) > 0.99 ? 1 : 0.42)], i * 4); // brightest along the two edges
      }
      n++;
    }
    this.geo.setDrawRange(0, n * (RINGS.length - 1) * (RAYS - 1) * 6); if (!n) return; for (const k of ['position', 'color']) this.geo.attributes[k].needsUpdate = true;
  }
}
