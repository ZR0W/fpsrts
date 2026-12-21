// Soldiers and vehicles. One UnitView per entity the server tells us about; sync() poses it from the latest state.
// The views are never in the scene themselves: each frame Crowd collects their parts and draws all copies of a shape at
// once, so a hundred men cost no more draws than one. Reuse shapes from GEO: every different geometry is another draw.
// To use real models later, load them here and return them from man() / jeep() / tank(): nothing else needs to know.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COLORS, TAU, TEAMS, wrapA, type Team, type WeaponKey } from '../../shared/defs.ts';
import type { Ent } from '../../shared/protocol.ts';
import type { World } from '../../shared/world.ts';

const mat = (color: number | string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const ringMat = (color: number | string) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1), barrel: new THREE.CylinderGeometry(0.09, 0.11, 2.6, 10).rotateX(Math.PI / 2), mount: new THREE.CylinderGeometry(0.05, 0.05, 0.9), steering: new THREE.TorusGeometry(0.17, 0.025, 6, 16),
  body: new THREE.BoxGeometry(0.52, 0.72, 0.32), head: new THREE.SphereGeometry(0.15, 8, 6), helm: new THREE.SphereGeometry(0.2, 10, 6, 0, TAU, 0, Math.PI / 2), cap: new THREE.CylinderGeometry(0.2, 0.18, 0.14, 10),
  gun: new THREE.BoxGeometry(0.07, 0.07, 0.9), hmg: new THREE.BoxGeometry(0.13, 0.15, 1.2), leg3: new THREE.CylinderGeometry(0.025, 0.025, 1.25), tube: new THREE.CylinderGeometry(0.07, 0.08, 1.05, 8),
  leg: new THREE.BoxGeometry(0.19, 0.86, 0.24).translate(0, -0.43, 0), arm: new THREE.BoxGeometry(0.12, 0.55, 0.12).translate(0, -0.26, 0), band: new THREE.BoxGeometry(0.56, 0.12, 0.36), pack: new THREE.BoxGeometry(0.4, 0.45, 0.18),
  scope: new THREE.CylinderGeometry(0.035, 0.035, 0.28, 8).rotateX(Math.PI / 2), launcher: new THREE.CylinderGeometry(0.075, 0.075, 1.4, 10).rotateX(Math.PI / 2), glasses: new THREE.BoxGeometry(0.22, 0.09, 0.14),
  wheel: new THREE.CylinderGeometry(0.38, 0.38, 0.3, 14).rotateZ(Math.PI / 2), ring: new THREE.RingGeometry(0.5, 0.65, 18).rotateX(-Math.PI / 2),
};
const MAT = {
  skin: mat(0xd9a77c), gun: mat(0x2c2c2c), pack: mat(0x5c5438), tire: mat(0x1d1d1d), glass: mat(0xa8c4d4, { transparent: true, opacity: 0.35 }), ammo: mat(0x55613f), wreck: mat(0x2b2723), canvas: mat(0xb8a878), crate: mat(0x9a7444), hull: [mat(0x55633a), mat(0x6e5c3b)],
  team: TEAMS.map(t => mat(t.hex)), dark: TEAMS.map(t => mat(t.dark)), color: COLORS.map(c => mat(c)), colorRing: COLORS.map(ringMat), sel: ringMat(0x9cff8a), man: new THREE.MeshLambertMaterial({ vertexColors: true }),
};

/** everything on a man that never moves by itself, as one shape: many men would otherwise cost many draws */
const bodies = new Map<string, THREE.BufferGeometry>();
function bodyOf(t: Team, officer: boolean, color: number) {
  const key = `${t}${officer ? color : ''}`, old = bodies.get(key); if (old) return old; const parts: THREE.BufferGeometry[] = [], cloth = officer ? MAT.dark[t] : MAT.team[t];
  const add = (geo: THREE.BufferGeometry, m: THREE.MeshLambertMaterial, x: number, y: number, z: number, rx = 0) => { const g = geo.clone().rotateX(rx).translate(x, y, z), n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) m.color.toArray(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g); };
  if (!officer) add(GEO.pack, MAT.pack, 0, 1.25, -0.25); for (const [x, r] of [[-0.32, -1], [0.32, -1.3]]) add(GEO.arm, cloth, x, 1.5, 0.02, r);
  add(GEO.body, cloth, 0, 1.2, 0); add(GEO.head, MAT.skin, 0, 1.7, 0); add(officer ? GEO.cap : GEO.helm, officer ? MAT.color[color] ?? MAT.dark[t] : MAT.dark[t], 0, officer ? 1.86 : 1.74, 0);
  const g = mergeGeometries(parts); bodies.set(key, g); return g;
}

/** all copies of one shape: where each one is, and its color */
class Batch {
  im: THREE.InstancedMesh; private n = 0; private scene: THREE.Scene;
  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, m: THREE.Material, ring: boolean, size = 64) { this.scene = scene; this.im = this.make(geo, m, ring, size); }
  private make(geo: THREE.BufferGeometry, m: THREE.Material, ring: boolean, size: number) {
    const im = new THREE.InstancedMesh(geo, m, size); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
    im.frustumCulled = false; im.castShadow = !ring; im.renderOrder = ring ? 2 : 0; im.count = 0; im.visible = false; this.scene.add(im); return im;
  }
  add(at: THREE.Matrix4, color: THREE.Color) {
    const old = this.im, size = old.instanceMatrix.count;
    if (this.n === size) { this.im = this.make(old.geometry, old.material as THREE.Material, !old.castShadow, size * 2); (this.im.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array); (this.im.instanceColor!.array as Float32Array).set(old.instanceColor!.array); this.scene.remove(old); old.dispose(); }
    at.toArray(this.im.instanceMatrix.array, this.n * 16); color.toArray(this.im.instanceColor!.array, this.n * 3); this.n++;
  }
  /** hand this frame's copies to the graphics chip, and start again from none */
  flush() { const { im, n } = this; im.count = n; im.visible = n > 0; for (const [a, k] of [[im.instanceMatrix, 16], [im.instanceColor!, 3]] as const) { a.clearUpdateRanges(); if (n) { a.addUpdateRange(0, n * k); a.needsUpdate = true; } } this.n = 0; }
}
class Crowd {
  private scene: THREE.Scene; private kinds = [mat(0xffffff), MAT.man, new THREE.MeshLambertMaterial({ transparent: true, opacity: MAT.glass.opacity }), ringMat(0xffffff)].map(m => ({ m, of: new Map<THREE.BufferGeometry, Batch>() }));
  constructor(scene: THREE.Scene) { this.scene = scene; for (const g of Object.values(GEO)) this.batch(g, g === GEO.ring ? 3 : 0); this.batch(GEO.box, 2); this.batch(bodyOf(0, false, 0), 1); } // so that their shaders are ready before the match
  private batch(geo: THREE.BufferGeometry, kind: number) { const { m, of } = this.kinds[kind]; let b = of.get(geo); if (!b) { b = new Batch(this.scene, geo, m, kind === 3); of.set(geo, b); } return b; }
  add(o: THREE.Object3D, parent: THREE.Matrix4 | null = null) {
    if (!o.visible) return; o.updateMatrix(); if (parent) o.matrixWorld.multiplyMatrices(parent, o.matrix); else o.matrixWorld.copy(o.matrix);
    if (o instanceof THREE.Mesh) { const m = o.material as THREE.MeshLambertMaterial; this.batch(o.geometry, o.geometry === GEO.ring ? 3 : m === MAT.man ? 1 : m === MAT.glass ? 2 : 0).add(o.matrixWorld, m.color); }
    for (const c of o.children) this.add(c, o.matrixWorld);
  }
  flush() { for (const k of this.kinds) for (const b of k.of.values()) b.flush(); }
}

/** How a man holds himself, as one step from standing. tilt: leaning forward (radians); lift, back: how far the whole of him moves up and back (metres);
 *  leg, split: both legs swung back, and one more than the other; gunF, gunU: his weapon moved forward and up, staying level whatever the tilt */
const POSE = {
  stand: { tilt: 0, lift: 0, back: 0, leg: 0, split: 0, gunF: 0, gunU: 0 },
  /** the crew of a gun that is set up, and men with no room to lie down */ kneel: { tilt: 0.3, lift: -0.42, back: 0.15, leg: -0.25, split: 1.35, gunF: 0.15, gunU: -0.42 },
  /** suppressed: flat on his belly, weapon in front */ prone: { tilt: 1.5, lift: 0.1, back: 0.9, leg: 0, split: 0, gunF: 0.6, gunU: -0.98 },
  /** pinned: curled up on his knees, face to the ground, weapon on the ground before him */ cower: { tilt: 1.2, lift: -0.08, back: 1, leg: -2.55, split: 0.1, gunF: 0.35, gunU: -1.21 },
};
type Pose = typeof POSE.stand;
const POSE_KEYS = Object.keys(POSE.stand) as (keyof Pose)[];

interface UnitView { /** changes smoothly towards the one he should have */ pose: Pose; g: THREE.Group; ring: THREE.Mesh; w: WeaponKey | ''; gun: THREE.Group; legs: THREE.Mesh[]; band: THREE.Mesh | null; packed: THREE.Object3D | null; setup: THREE.Object3D | null; tube: THREE.Mesh | null; driver: THREE.Group | null; turret: THREE.Group | null; wheelL: THREE.Mesh | null; hull: THREE.Mesh[]; anim: number; dead: number; fall: number; seen: number; /** height of the feet, and how fast they drop */ y: number; vy: number }
export interface SyncOptions { field: boolean; hideId: number; driveId: number; steer: number; selected: (squad: number) => boolean; dt: number }

export class Units {
  private crowd: Crowd; private world: World; private up = new THREE.Vector3(0, 1, 0); private n = new THREE.Vector3(); private views = new Map<number, UnitView>(); private frame = 0;
  constructor(scene: THREE.Scene, world: World) { this.crowd = new Crowd(scene); this.world = world; }
  clear() { this.views.clear(); this.crowd.flush(); }
  private view(e: Ent) {
    let v = this.views.get(e.id); if (v) return v;
    const g = new THREE.Group(); g.rotation.order = 'YXZ'; const ring = new THREE.Mesh(GEO.ring, MAT.sel), gun = new THREE.Group(); ring.visible = false;
    v = { pose: { ...POSE.stand }, g, ring, w: '', gun, legs: [], band: null, packed: null, setup: null, tube: null, driver: null, turret: null, wheelL: null, hull: [], anim: 0, dead: 0, fall: e.id % 10 < 7 ? -1 : 1, seen: 0, y: 0, vy: 0 };
    if (e.w === 'truck') this.truck(v, e.team); else if (e.w === 'jeepmg') this.jeep(v, e.team); else if (e.w === 'cannon') this.tank(v, e.team); else this.man(v, e);
    this.views.set(e.id, v); return v;
  }
  private man(v: UnitView, e: Ent) {
    const t = e.team, add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const b = new THREE.Mesh(geo, m); b.position.set(x, y, z); v.g.add(b); return b; };
    v.legs = [-0.11, 0.11].map(x => add(GEO.leg, MAT.dark[t], x, 0.86, 0)); add(bodyOf(t, e.officer, e.color), MAT.man, 0, 0, 0);
    v.band = add(GEO.band, MAT.color[0], 0, 1.4, 0); v.g.add(v.gun);
  }
  private weapon(v: UnitView, w: WeaponKey) {
    v.w = w; v.gun.clear(); v.packed = v.setup = v.tube = null; const put = (geo: THREE.BufferGeometry, x: number, y: number, z: number, parent: THREE.Object3D = v.gun) => { const b = new THREE.Mesh(geo, MAT.gun); b.position.set(x, y, z); parent.add(b); return b; };
    if (w === 'hmg') { v.packed = put(GEO.hmg, 0.12, 1.2, 0.4); const s = (v.setup = new THREE.Group()); for (let k = 0; k < 3; k++) { const a = k * TAU / 3; put(GEO.leg3, Math.sin(a) * 0.3, 0.56, 1.1 + Math.cos(a) * 0.3, s).rotation.set(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35); } put(GEO.hmg, 0, 1.15, 1.1, s); v.gun.add(s); }
    else if (w === 'mortar') v.tube = put(GEO.tube, 0, 1.25, -0.4);
    else if (w === 'bazooka') put(GEO.launcher, 0.24, 1.55, 0.15);
    else if (w === 'binoc') put(GEO.glasses, 0, 1.72, 0.2);
    else if (w === 'grenade' || w === 'smoke') { const b = put(GEO.hmg, 0.3, 1.3, 0.3); b.scale.set(0.75, 0.9, 0.1); }
    else if (w === 'sniper') { put(GEO.gun, 0.1, 1.27, 0.5).scale.z = 1.35; put(GEO.scope, 0.1, 1.35, 0.25); }
    else { const b = put(GEO.gun, 0.1, 1.27, 0.42); b.scale.z = w === 'smg' ? 0.65 : 1; }
  }
  private tank(v: UnitView, t: Team) {
    const hull = MAT.hull[t], box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, p: THREE.Object3D = v.g) => { const b = new THREE.Mesh(GEO.box, m); b.scale.set(w, h, d); b.position.set(x, y, z); p.add(b); return b; };
    v.hull = [box(2.2, 0.65, 4.2, 0, 0.95, 0, hull), box(2, 0.3, 3, 0, 1.4, -0.2, hull)]; const nose = box(2.2, 0.7, 0.9, 0, 0.98, 2.05, hull); nose.rotation.x = 0.6; v.hull.push(nose);
    for (const x of [-1.25, 1.25]) { box(0.5, 0.8, 4.5, x, 0.5, 0, MAT.tire); box(0.56, 0.08, 4.5, x, 0.98, 0, hull); for (let z = -1.7; z <= 1.7; z += 0.85) { const w = new THREE.Mesh(GEO.wheel, MAT.pack); w.position.set(x * 1.06, 0.45, z); w.scale.setScalar(0.85); v.g.add(w); } }
    const T = (v.turret = new THREE.Group()); T.position.set(0, 1.55, -0.1); v.g.add(T); v.hull.push(box(1.6, 0.65, 1.9, 0, 0.35, 0, hull, T), box(0.8, 0.4, 0.4, 0, 0.38, 1.05, hull, T)); box(0.5, 0.05, 0.5, 0.35, 0.7, -0.2, MAT.team[t], T);
    const gun = new THREE.Mesh(GEO.barrel, MAT.gun); gun.position.set(0, 0.4, 2.4); T.add(gun); v.w = 'cannon';
  }
  /** an open-nosed lorry with a canvas back, a bright stripe and crates on the tailboard, so it stands out from the fighting vehicles */
  private truck(v: UnitView, t: Team) {
    const hull = MAT.hull[t], box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => { const b = new THREE.Mesh(GEO.box, m); b.scale.set(w, h, d); b.position.set(x, y, z); v.g.add(b); return b; };
    v.hull = [box(1.9, 0.25, 5.2, 0, 0.8, 0, hull), box(1.35, 0.6, 1.2, 0, 1.2, 2, hull), box(1.9, 1.15, 1.1, 0, 1.5, 0.85, hull), box(2, 0.5, 3, 0, 1.15, -1.15, hull)];
    box(1.7, 0.45, 0.04, 0, 1.8, 1.42, MAT.glass); box(1.95, 0.08, 1.15, 0, 2.1, 0.85, hull); box(2, 1.05, 2.8, 0, 1.9, -1.15, MAT.canvas); box(1.6, 0.25, 2.8, 0, 2.5, -1.15, MAT.canvas); box(2.06, 0.22, 0.5, 0, 2.05, -1.15, MAT.team[t]); box(2.06, 1.1, 0.14, 0, 1.88, -0.2, MAT.ammo);
    box(0.7, 0.5, 0.45, -0.45, 1.2, -2.6, MAT.crate); box(0.7, 0.5, 0.45, 0.45, 1.2, -2.6, MAT.crate); box(0.6, 0.45, 0.4, 0, 1.68, -2.6, MAT.crate);
    for (const x of [-0.95, 0.95]) for (const z of [1.85, -0.9, -1.85]) { const w = new THREE.Mesh(GEO.wheel, MAT.tire); w.position.set(x, 0.45, z); w.scale.setScalar(1.15); v.g.add(w); } v.w = 'truck';
  }
  private jeep(v: UnitView, t: Team) {
    const hull = MAT.hull[t], put = (geo: THREE.BufferGeometry, x: number, y: number, z: number, m: THREE.Material, p: THREE.Object3D = v.g) => { const b = new THREE.Mesh(geo, m); b.position.set(x, y, z); p.add(b); return b; }, box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, p?: THREE.Object3D) => { const b = put(GEO.box, x, y, z, m, p); b.scale.set(w, h, d); return b; };
    v.hull = [box(1.6, 0.5, 3.3, 0, 0.78, 0, hull), box(1.5, 0.32, 1.15, 0, 1.08, 1.05, hull)]; box(0.5, 0.06, 0.5, 0, 1.25, 1.1, MAT.team[t]);
    box(1.55, 0.05, 0.05, 0, 1.5, 0.45, MAT.gun); for (const x of [-0.75, 0.75]) box(0.05, 0.36, 0.05, x, 1.32, 0.45, MAT.gun); box(1.45, 0.3, 0.03, 0, 1.33, 0.46, MAT.glass); for (const x of [-0.42, 0.42]) box(0.5, 0.35, 0.5, x, 1.12, -0.2, MAT.pack);
    for (const x of [-0.86, 0.86]) for (const z of [-1.1, 1.1]) put(GEO.wheel, x, 0.38, z, MAT.tire); put(GEO.wheel, 0, 0.95, -1.75, MAT.tire).rotation.y = Math.PI / 2;
    const col = new THREE.Group(); col.position.set(0.42, 1.42, 0.22); col.rotation.x = -1.1; v.g.add(col); v.wheelL = put(GEO.steering, 0, 0, 0, MAT.gun, col);
    v.driver = new THREE.Group(); v.g.add(v.driver); box(0.46, 0.55, 0.3, 0.42, 1.5, -0.2, MAT.team[t], v.driver); put(GEO.head, 0.42, 1.92, -0.2, MAT.skin, v.driver); put(GEO.helm, 0.42, 1.96, -0.2, MAT.dark[t], v.driver);
    const T = (v.turret = new THREE.Group()); T.position.set(0, 1, -0.9); v.g.add(T); put(GEO.mount, 0, 0.45, 0, MAT.gun, T); box(0.12, 0.15, 1.1, 0, 0.98, 0.35, MAT.gun, T); box(0.14, 0.18, 0.14, -0.12, 0.92, 0.25, MAT.ammo, T);
    box(0.48, 0.7, 0.3, 0, 0.75, -0.42, MAT.team[t], T); put(GEO.head, 0, 1.28, -0.42, MAT.skin, T); put(GEO.helm, 0, 1.32, -0.42, MAT.dark[t], T); v.w = 'jeepmg';
  }

  private poseOf(e: Ent): Pose {
    if (!e.supp) return POSE.stand; const p = e.pin && !e.moving ? POSE.cower : POSE.prone; if (p === POSE.cower && !e.up) return p; const dx = Math.sin(e.yaw) * 0.9, dz = Math.cos(e.yaw) * 0.9, W = this.world;
    return e.up || W.towerAt(e.x, e.z) || W.wading(e.x, e.z) || !W.clearPath(e.x - dx, e.z - dz, e.x + dx, e.z + dz, 0.1) ? POSE.kneel : p;
  }
  /** suppressed men crawl and pinned ones cower */
  private stance(v: UnitView, e: Ent, y: number, dt: number) {
    const P = v.pose, m = v.g; if (e.alive) { const to = this.poseOf(e), k = 1 - Math.exp(-9 * dt); for (const i of POSE_KEYS) P[i] += (to[i] - P[i]) * k; } if (e.moving && e.alive) v.anim += dt * (P.tilt > 0.8 ? 5.5 : 9);
    const flat = Math.min(1, Math.max(0, (P.tilt - 0.5) / 0.9)) * Math.max(0, 1 + P.leg), step = e.moving && e.alive ? Math.sin(v.anim) : 0, shake = e.alive && P.leg < -1.5 ? Math.sin(performance.now() * 0.045 + e.id) * 0.012 : 0;
    const fall = Math.min(1, v.dead / 0.35) ** 2, fx = Math.sin(e.yaw), fz = Math.cos(e.yaw), low = P.tilt > 0.6, slope = flat > 0 ? Math.atan2(this.world.ground(e.x + fx * 0.9, e.z + fz * 0.9) - this.world.ground(e.x - fx * 0.9, e.z - fz * 0.9), 1.8) * flat : 0;
    const tilt = (P.tilt - slope + shake) * (1 - fall) + (low ? 1 : v.fall) * Math.PI / 2 * fall, back = P.back - flat * step * 0.07, lift = P.lift * (1 - fall) + 0.2 * fall - (slope ? Math.sin(slope) * back : 0); m.rotation.x = tilt; m.rotation.z = flat * step * 0.09;
    const size = m.scale.x; m.position.set(e.x - fx * back * size, y + lift * size, e.z - fz * back * size);
    const kneel = e.w === 'bazooka' && e.up && e.alive && !e.supp, walk = step * 0.55 * (1 - flat); if (kneel) m.position.y = y - 0.42;
    v.legs.forEach((leg, i) => { const s = i ? 1 : -1, alive = 1 - fall; leg.rotation.x = kneel ? (i ? 1.3 : -1.45) : ((P.leg + s * P.split) * alive - s * walk); leg.rotation.z = flat * (s * 0.16 + step * 0.26); });
    // the weapon stays level: take the tilt back out, and put it where the pose wants it. One that is set up doesn't move at all
    if (kneel || P.tilt < 0.01) { v.gun.rotation.x = 0; v.gun.position.set(0, 0, 0); return; }
    const up = e.up && !!(v.setup ?? v.tube), F = (up ? 0 : P.gunF) + back, U = (up ? 0 : P.gunU) - lift, c = Math.cos(tilt), s = Math.sin(tilt), on = 1 - fall; v.gun.rotation.x = -tilt * on; v.gun.position.set(0, (F * s + U * c) * on, (F * c - U * s) * on);
  }

  sync(ents: Iterable<Ent>, o: SyncOptions) {
    this.frame++;
    for (const e of ents) {
      const v = this.view(e), m = v.g, tank = e.w === 'cannon', truck = e.w === 'truck', jeep = e.w === 'jeepmg' || tank || truck; const floor = this.world.stand(e.x, e.z); if (e.alive || v.y <= floor) { v.y = floor; v.vy = 0; } else { v.vy += 18 * o.dt; v.y = Math.max(floor, v.y - v.vy * o.dt); } /* off a tower */ const y = v.y; v.seen = this.frame;
      if (!jeep && v.w !== e.w) this.weapon(v, e.w);
      m.position.set(e.x, y, e.z); m.rotation.y = e.yaw; m.scale.setScalar(o.field ? 1 : jeep ? 1.25 : 1.5); m.visible = e.id !== o.hideId;
      if (e.alive) v.dead = 0; else v.dead += o.dt;
      if (jeep) {
        for (const h of v.hull) h.material = e.alive ? MAT.hull[e.team] : MAT.wreck; { // lie along the slope; not the one we sit in, or its bonnet would fill the view
          const s = Math.sin(e.yaw) * 1.6, c = Math.cos(e.yaw) * 1.6, own = e.id === o.driveId ? 0 : 1; m.rotation.x = -Math.atan2(this.world.ground(e.x + s, e.z + c) - this.world.ground(e.x - s, e.z - c), 3.2) * own; m.rotation.z = Math.atan2(this.world.ground(e.x + c * 0.6, e.z - s * 0.6) - this.world.ground(e.x - c * 0.6, e.z + s * 0.6), 1.92) * own + (e.alive ? 0 : 0.15);
        }
        if (v.turret) v.turret.visible = tank || (e.alive && e.id !== o.driveId); /* the gun would swing through the driver's view */ if (v.turret) v.turret.rotation.y = wrapA(e.tyaw - e.yaw); if (v.driver) v.driver.visible = e.alive && e.id !== o.driveId; if (v.wheelL && e.id === o.driveId) v.wheelL.rotation.z = -o.steer * 1.6;
      } else {
        this.stance(v, e, y, o.dt);
        v.band!.visible = !!MAT.color[e.color]; if (v.band!.visible) v.band!.material = MAT.color[e.color];
        if (v.setup) { v.setup.visible = e.up; v.packed!.visible = !e.up; }
        if (v.tube) { v.tube.position.set(0, e.up ? 0.45 : 1.25, e.up ? 0.8 : -0.4); v.tube.rotation.x = e.up ? 0.5 : 0.2; }
      }
      const sel = e.sq > 0 && o.selected(e.sq), own = MAT.colorRing[e.color]; v.ring.visible = !o.field && e.alive && (sel || !!own);
      if (v.ring.visible) { v.ring.material = sel ? MAT.sel : own; v.ring.position.set(e.x, y + 0.12, e.z); const nn = this.world.normal(e.x, e.z); v.ring.quaternion.setFromUnitVectors(this.up, this.n.set(nn.x, nn.y, nn.z)); v.ring.scale.setScalar(tank ? 4.6 : truck ? 4.6 : jeep ? 3.2 : 1.5); }
      this.crowd.add(m); this.crowd.add(v.ring);
    }
    this.crowd.flush(); for (const [id, v] of this.views) if (v.seen !== this.frame) this.views.delete(id);
  }
}
