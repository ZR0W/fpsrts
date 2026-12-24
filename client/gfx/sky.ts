// What drifts overhead, for looks only: clouds, and now and then a flock of birds that can be shot into feathers. The server knows
// nothing of either. Where they are follows from the match's clock alone, so every page shows the same flock in the same place;
// each page works out for itself which birds the shots the server tells it about went through, and they all find the same.
// Before shooting a bird may count for anything, the server must decide the hits: docs/birds.md has the steps.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CLOUD } from './fog.ts';
import { clamp, lerp, TAU } from '../../shared/defs.ts';
import type { Vec3, World } from '../../shared/world.ts';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** the same number from 0 to 1 on every page */
const dice = (a: number, b: number) => { let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32; };

/** Every `every` seconds one flock crosses the map: metres a second at least, seconds to cross at most, metres above the highest ground on its way */
export const BIRDS = { every: 80, speed: 10, cross: 58, height: 17, fewest: 6, most: 11 };
const CLOUDS = { n: 26, height: 95, far: 480, wind: [2.2, 0.9] }, FEATHERS = 480, BURST = 40, FLAT = 0.05;

/** a bird in the air: yaw is the way it flies, flap the angle of its wings */
export interface Bird extends Vec3 { i: number; yaw: number; flap: number }
interface Route { n: number; start: number; yaw: number; speed: number; reach: number; side: number; y: number }
export class Flight {
  private world: World; private no = -1; private route: Route | null = null; private down = new Set<number>(); private t = 0;
  constructor(world: World) { this.world = world; }
  clear() { this.no = -1; this.route = null; this.down.clear(); this.t = 0; }
  private plan(no: number): Route {
    const { hx, hz } = this.world, d = (k: number) => dice(no, k), reach = Math.hypot(hx, hz) + 60, speed = Math.max(BIRDS.speed, reach * 2 / BIRDS.cross), side = (d(1) - 0.5) * 0.8 * Math.min(hx, hz);
    const yaw = (hx > hz ? Math.PI / 2 : 0) + (d(2) - 0.5) * 1.2 + (d(3) < 0.5 ? Math.PI : 0), r = { n: BIRDS.fewest + Math.floor(d(4) * (BIRDS.most - BIRDS.fewest + 1)), start: 2 + d(5) * (BIRDS.every - BIRDS.cross - 4), yaw, speed, reach, side, y: 0 };
    let top = -Infinity; for (let f = -reach; f <= reach; f += 5) for (const s of [-12, 0, 12]) { const x = Math.sin(yaw) * f + Math.cos(yaw) * (side + s), z = Math.cos(yaw) * f - Math.sin(yaw) * (side + s); if (Math.abs(x) <= hx && Math.abs(z) <= hz) top = Math.max(top, this.world.ground(x, z)); }
    r.y = (top === -Infinity ? 0 : top) + BIRDS.height + d(6) * 6; return r;
  }
  /** goes to a moment of the match, in the server's seconds */
  seek(t: number) { this.t = t; const no = Math.floor(t / BIRDS.every); if (no !== this.no) { this.no = no; this.down.clear(); this.route = this.plan(no); } }
  /** the birds still in the air, now or at another moment of the same flock's turn */
  birds(when = this.t): Bird[] {
    const r = this.route, out: Bird[] = []; if (!r) return out; const t = when - this.no * BIRDS.every - r.start, go = t * r.speed - r.reach; if (t < 0 || go > r.reach) return out;
    const sx = Math.sin(r.yaw), cx = Math.cos(r.yaw);
    for (let i = 0; i < r.n; i++) { // a ragged V behind the first one
      if (this.down.has(i)) continue; const a = dice(this.no, 20 + i), b = dice(this.no, 50 + i), rank = Math.ceil(i / 2), f = go - rank * 2.3 + (a - 0.5) * 1.6 + Math.sin(t * 0.5 + b * TAU) * 0.6, s = r.side + (i % 2 ? 1 : -1) * rank * 1.9 + (b - 0.5) * 1.3 + Math.sin(t * 0.7 + a * TAU) * 0.5;
      const beat = t * (8.5 + a * 2) + b * TAU, glide = clamp(Math.sin(t * 0.6 + a * TAU) * 3 - 1.2, 0, 1); // now and then it holds its wings still
      out.push({ i, x: sx * f + cx * s, y: r.y + (a - 0.5) * 2 + Math.sin(t * 0.9 + b * TAU) * 0.5, z: cx * f - sx * s, yaw: r.yaw, flap: lerp(Math.sin(beat) * 0.75, 0.15, glide) });
    }
    return out;
  }
  /** The birds a shot from a to b goes through, which are gone from now on, where they are now. `when`: the moment the shooter saw. A little generous, more so far away: they are small, and it's only for fun */
  shoot(a: Vec3, b: Vec3, when = this.t): Bird[] {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz || 1;
    const hit = this.birds(when).filter(p => { const u = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2, 0, 1); return Math.hypot(a.x + dx * u - p.x, a.y + dy * u - p.y, a.z + dz * u - p.z) < 0.55 + 0.006 * u * Math.sqrt(l2); });
    if (!hit.length) return hit; const now = this.birds(); for (const p of hit) this.down.add(p.i); return hit.map(p => now.find(q => q.i === p.i) ?? p);
  }
}

const tinted = (g: THREE.BufferGeometry, color: number) => { const c = new THREE.Color(color), n = g.attributes.position.count; g.deleteAttribute('uv'); g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3)); return g; };
/** a flat shape from its corners, in order round its edge */
const flat = (pts: number[], color: number) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setIndex(Array.from({ length: pts.length / 3 - 2 }, (_, i) => [0, i + 1, i + 2]).flat()); g.computeVertexNormals(); return tinted(g, color); };
const BODY = () => mergeGeometries([
  tinted(new THREE.SphereGeometry(0.15, 7, 5).scale(1, 0.95, 2.3), 0xe4e0d4), tinted(new THREE.SphereGeometry(0.105, 7, 5).translate(0, 0.08, 0.4), 0xf4f1e8), tinted(new THREE.ConeGeometry(0.045, 0.2, 5).rotateX(Math.PI / 2).translate(0, 0.06, 0.57), 0xe08a2c), tinted(new THREE.BoxGeometry(0.2, 0.03, 0.26).translate(0, 0.02, -0.42), 0x4a4843),
])!;
const WINGS = [1, -1].map(s => () => mergeGeometries([flat([0.08 * s, 0, 0.2, 0.55 * s, 0, 0.17, 0.55 * s, 0, -0.13, 0.08 * s, 0, -0.18], 0xd2cec2), flat([0.55 * s, 0, 0.17, 1.05 * s, 0, -0.06, 0.55 * s, 0, -0.13], 0x4a4843)])!);
const DOWN = [0xfaf7ee, 0xf1ede0, 0xd2cec2, 0x8b877c].map(c => new THREE.Color(c));
export interface Feather extends Vec3 { vx: number; vy: number; vz: number; turn: number; spin: number; size: number; sway: number; life: number; color: THREE.Color }

export class Sky {
  readonly flight: Flight; private world: World; private clouds: THREE.InstancedMesh; private body: THREE.InstancedMesh; private wings: THREE.InstancedMesh[]; private feather: THREE.InstancedMesh; feathers: Feather[] = []; private o = new THREE.Object3D(); private t = 0;
  constructor(scene: THREE.Scene, world: World) {
    this.world = world; this.flight = new Flight(world); this.o.rotation.order = 'YXZ';
    const many = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const im = new THREE.InstancedMesh(g, m, n); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.count = 0; scene.add(im); return im; };
    // the usual fog would swallow them whole at their distance: see CLOUD in fog.ts
    const lump = (r: number, x: number, y: number, z: number) => { const g = new THREE.IcosahedronGeometry(r, 1).scale(1, 0.8, 1).translate(x, y, z), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, Math.max(-2, p.getY(i))); return g; }; // flat underneath
    const puffy = new THREE.MeshLambertMaterial({ color: 0xe4ded2, emissive: 0x77736b, flatShading: true }); puffy.defines = CLOUD;
    this.clouds = many(mergeGeometries([lump(13, 0, 5, 0), lump(10, 13, 2, 4), lump(9, -13, 2, -3), lump(6, 23, 0, 0), lump(5.5, -21, 0, 3), lump(9, 5, 1, 11), lump(8, -6, 1, -11)])!, puffy, CLOUDS.n);
    const paint = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x2c2b28, side: THREE.DoubleSide }); this.body = many(BODY(), paint, BIRDS.most); this.wings = WINGS.map(g => many(g(), paint, BIRDS.most));
    this.feather = many(flat([0, 0, 0.15, 0.045, 0.012, 0.04, 0.03, 0.012, -0.11, 0, 0, -0.16, -0.03, 0.012, -0.11, -0.045, 0.012, 0.04], 0xffffff), new THREE.MeshLambertMaterial({ emissive: 0x8a867c, side: THREE.DoubleSide }), FEATHERS); this.feather.setColorAt(0, DOWN[0]);
  }
  clear() { this.flight.clear(); this.feathers = []; for (const m of [this.body, ...this.wings, this.feather]) m.count = 0; }
  /** a bird goes off like a pillow */
  burst(p: Vec3) {
    for (let i = 0; i < BURST; i++) { if (this.feathers.length === FEATHERS) this.feathers.shift(); const a = rnd(0, TAU), up = rnd(-0.7, 1), out = Math.sqrt(1 - up * up), v = rnd(3, 11); this.feathers.push({ x: p.x, y: p.y, z: p.z, vx: Math.sin(a) * out * v, vy: up * v + 1.5, vz: Math.cos(a) * out * v, turn: rnd(0, TAU), spin: rnd(-3, 3), size: rnd(1.3, 3), sway: rnd(0, TAU), life: rnd(14, 22), color: DOWN[Math.floor(rnd(0, DOWN.length))] }); }
  }
  /** `t`: the server's seconds, `dt`: ours since the last frame, 0 while paused. `eye`: the officer's; the commander looks down from above the clouds, so they are left out */
  update(t: number, dt: number, eye: Vec3 | null) {
    const o = this.o, set = (im: THREE.InstancedMesh, n: number) => { o.updateMatrix(); im.setMatrixAt(n, o.matrix); }, done = (im: THREE.InstancedMesh, n: number) => { im.count = n; im.visible = n > 0; im.instanceMatrix.needsUpdate = true; };
    this.t += dt; this.flight.seek(t); this.clouds.visible = !!eye;
    if (eye) { // they come round again on the far side, shrunk to nothing where they jump
      const R = CLOUDS.far, wrap = (v: number, at: number) => at + THREE.MathUtils.euclideanModulo(v - at + R, 2 * R) - R;
      for (let i = 0; i < CLOUDS.n; i++) { const d = (k: number) => dice(900 + i, k), x = wrap(d(1) * 2 * R + t * CLOUDS.wind[0], eye.x), z = wrap(d(2) * 2 * R + t * CLOUDS.wind[1], eye.z), size = (0.7 + d(3) * 0.9) * clamp((R - Math.hypot(x - eye.x, z - eye.z)) / 90, 0, 1); o.position.set(x, CLOUDS.height + d(4) * 45, z); o.rotation.set(0, (d(5) - 0.5) * 1.2, 0); o.scale.set(size * (1 + d(6) * 0.25), size, size); set(this.clouds, i); }
      done(this.clouds, CLOUDS.n);
    }
    const birds = this.flight.birds(); birds.forEach((b, n) => { o.position.set(b.x, b.y - b.flap * 0.08, b.z); o.scale.setScalar(1.15); o.rotation.set(0, b.yaw, 0); set(this.body, n); this.wings.forEach((w, k) => { o.rotation.set(0, b.yaw, k ? -b.flap : b.flap); set(w, n); }); }); for (const m of [this.body, ...this.wings]) done(m, birds.length);
    this.feathers = this.feathers.filter(f => (f.life -= dt) > 0); this.feathers.forEach((f, n) => { // thrown out hard, stopped by the air at once, then rocking down to the ground
      const drag = Math.exp(-dt * 2.6), floor = this.world.surface(f.x, f.z) + FLAT, lies = f.y <= floor, rock = Math.sin(this.t * 2.4 + f.sway); f.vx *= drag; f.vz *= drag; f.vy = -1.7 + (f.vy + 1.7) * drag;
      if (!lies) { f.x += (f.vx + Math.sin(f.turn) * rock * 0.8) * dt; f.z += (f.vz + Math.cos(f.turn) * rock * 0.8) * dt; f.y = Math.max(floor, f.y + f.vy * dt); f.turn += f.spin * dt; } else f.life = Math.min(f.life, 5);
      o.position.set(f.x, f.y, f.z); o.rotation.set(lies ? 0 : rock * 0.8, f.turn, lies ? 0 : Math.cos(this.t * 1.9 + f.sway) * 0.6); o.scale.setScalar(f.size * Math.min(1, f.life)); set(this.feather, n); this.feather.setColorAt(n, f.color);
    });
    done(this.feather, this.feathers.length); this.feather.instanceColor!.needsUpdate = true;
  }
}
