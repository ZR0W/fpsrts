// The sounds that follow from what is on screen: footsteps, engines, and what a bullet hits. They use only men and
// vehicles the server has already sent to this player, so they give nothing extra away.
import { vehicleOf } from '../shared/defs.ts';
import type { Ent } from '../shared/protocol.ts';
import type { Vec3, World } from '../shared/world.ts';
import { engines, snd, type Engine } from './audio.ts';

const STRIDE = 1.7, CLOSE = 14; // metres walked for each step heard, and how near a man must be
interface Track { x: number; z: number; walked: number; speed: number; seen: number }

export class Foley {
  private tracks = new Map<number, Track>(); private world: World; private frame = 0;
  constructor(world: World) { this.world = world; }
  stop() { this.tracks.clear(); engines([]); }
  private floor(x: number, z: number) { return this.world.houseAt(x, z) || this.world.onBridge(x, z) ? 'wood' : this.world.inGrass(x, z) ? 'grass' : 'dirt'; }
  /** `me`: your own body, at x, z, when you are on foot or driving */
  update(ents: Ent[], dt: number, field: boolean, me: number, x: number, z: number) {
    if (dt <= 0) { engines([]); return; } const running: Engine[] = []; this.frame++;
    for (const e of ents) {
      const V = vehicleOf(e.w), own = e.id === me; if (!e.alive || (!V && (!field || (!own && Math.abs(e.x - x) + Math.abs(e.z - z) > CLOSE * 1.5)))) continue;
      const px = own ? x : e.x, pz = own ? z : e.z; let T = this.tracks.get(e.id); if (!T) this.tracks.set(e.id, (T = { x: px, z: pz, walked: 0, speed: 0, seen: 0 }));
      const d = Math.hypot(px - T.x, pz - T.z), jumped = d > 3; T.x = px; T.z = pz; T.seen = this.frame; if (jumped) continue; T.speed += (d / dt - T.speed) * Math.min(1, dt * 6);
      if (V) running.push({ id: e.id, heavy: e.w !== 'jeepmg', x: px, z: pz, speed: T.speed });
      else if ((T.walked += d) > STRIDE) { T.walked %= STRIDE; if (own || Math.hypot(px - x, pz - z) < CLOSE) snd(this.floor(px, pz), px, pz, own); }
    }
    for (const [id, T] of this.tracks) if (T.seen !== this.frame) this.tracks.delete(id); engines(running);
  }
  /** a bullet landing at b */
  impact(b: Vec3, hit: boolean, ents: Ent[]) {
    if (hit) { if (ents.some(e => vehicleOf(e.w) && Math.hypot(e.x - b.x, e.z - b.z) < 3)) snd('metal', b.x, b.z); return; }
    const on = this.world.posts.at(b.x, b.z, 0.15)?.kind; snd(on === 'tree' || on === 'crate' || on === 'pole' || on === 'leg' ? 'plank' : on === 'barrel' || on === 'flag' ? 'metal' : b.y - this.world.ground(b.x, b.z) > 0.3 ? 'stone' : 'soft', b.x, b.z); // above the ground it can only have hit something solid
  }
  crumble(x: number, z: number) { snd('stone', x, z, false, 1.5); snd('plank', x, z); }
}
