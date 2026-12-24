// Soldiers and vehicles. sync() is told once a frame about everybody the server lets us see, and draws them all.
// Nothing here is in the scene by itself: Crowd collects where every copy of a shape goes and draws them at once, so a hundred
// men cost no more draws than one. A man is about a dozen stiff parts (see parts.ts), put where rig.ts says his joints are.
// Every different shape is another draw (two with its shadow), so reuse those in PARTS.
import * as THREE from 'three';
import { COLORS, TEAMS, vehicleOf, wrapA, type Team, type WeaponKey } from '../../shared/defs.ts';
import type { Ent } from '../../shared/protocol.ts';
import type { World } from '../../shared/world.ts';
import { NO_SHADOW, painted, PARTS, type Kind, type PartName } from './parts.ts';
import { at, D, dir, J, joints, man, put, settle, type Doing, type Man } from './rig.ts';

const color = (c: number | string) => new THREE.Color(c), pane = 0.35;
const ringMat = () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
/** each side in its own cloth: blue jackets over khaki with canvas gaiters, or red-brown over grey with high black boots */
const CLOTH = TEAMS.map((t, i) => ({ jacket: color(t.hex), officer: color(i ? 0x5f3a33 : 0x3e5068), trousers: color(i ? 0x4a463e : 0x6f6a4e), shin: color(i ? 0x1e1c1a : 0x8d8460), boot: color(i ? 0x181615 : 0x46301f) }));
/** the same for the commander: brighter jackets over darker legs, both near the side's own color, because from up there a man is a few dots */
const BRIGHT = CLOTH.map(k => { const jacket = k.jacket.clone().multiplyScalar(1.3); return { ...k, jacket, officer: k.officer.clone().multiplyScalar(1.3), trousers: k.trousers.clone().lerp(jacket, 0.75).multiplyScalar(0.6), shin: k.shin.clone().lerp(jacket, 0.75).multiplyScalar(0.6) }; });
const HULL = [color(0x55633a), color(0x6e5c3b)], WRECK = color(0x2b2723).multiplyScalar(-1.9), GLASS = color(0xa8c4d4), WHITE = color(0xffffff), PLAYER = COLORS.map(color), PICKED = color(0x9cff8a), SIDE = TEAMS.map(t => color(t.hex));

/** all copies of one shape: where each one is, and its color */
class Batch {
  im: THREE.InstancedMesh; /** where copies go: 16 numbers each */ at!: Float32Array; private tint!: Float32Array; private n = 0; private size = 0; private scene: THREE.Scene;
  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, m: THREE.Material, shadow: boolean, size = 64) { this.scene = scene; this.im = this.make(geo, m, shadow, size); }
  private make(geo: THREE.BufferGeometry, m: THREE.Material, shadow: boolean, size: number) {
    const im = new THREE.InstancedMesh(geo, m, size); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
    im.frustumCulled = false; im.castShadow = shadow; im.renderOrder = geo === PARTS.ring ? 2 : 0; im.count = 0; im.visible = false; this.at = im.instanceMatrix.array as Float32Array; this.tint = im.instanceColor.array as Float32Array; this.size = size; this.scene.add(im); return im;
  }
  /** room for one more copy: returns where its 16 numbers go in `at` */
  next(c: THREE.Color) {
    if (this.n === this.size) { const old = this.im, a = this.at, t = this.tint; this.im = this.make(old.geometry, old.material as THREE.Material, old.castShadow, this.size * 2); this.at.set(a); this.tint.set(t); this.scene.remove(old); old.dispose(); }
    const k = this.n * 3; this.tint[k] = c.r; this.tint[k + 1] = c.g; this.tint[k + 2] = c.b; return this.n++ * 16;
  }
  add(m: THREE.Matrix4, c: THREE.Color) { const o = this.next(c); m.toArray(this.at, o); }
  /** hand this frame's copies to the graphics chip, and start again from none */
  flush() { const { im, n } = this; im.count = n; im.visible = n > 0; for (const [a, k] of [[im.instanceMatrix, 16], [im.instanceColor!, 3]] as const) { a.clearUpdateRanges(); if (n) { a.addUpdateRange(0, n * k); a.needsUpdate = true; } } this.n = 0; }
}
type Crowd = Record<PartName, Batch>;
function crowd(scene: THREE.Scene): Crowd { // every shape from the start, so that their shaders are ready before the match
  const solid = painted(), glass = new THREE.MeshLambertMaterial({ transparent: true, opacity: pane }), flat = ringMat(); return Object.fromEntries((Object.keys(PARTS) as PartName[]).map(k => [k, new Batch(scene, PARTS[k], k === 'ring' ? flat : k === 'pane' ? glass : solid, !NO_SHADOW.has(k), k === 'limb' ? 1024 : k === 'fore' ? 256 : 64)])) as Crowd;
}

const TORSO: Record<Kind, PartName> = { rifle: 'rifleman', hmg: 'hmgman', mortar: 'mortarman', sniper: 'sniperman', bazooka: 'bazookaman', officer: 'officer' };
const HELD: Partial<Record<WeaponKey, PartName>> = { rifle: 'rifle', srifle: 'rifle', ssmg: 'smg', revolver: 'revolver', hmg: 'hmg', sniper: 'sniper', mortar: 'tube', bazooka: 'launcher', binoc: 'glasses', grenade: 'grenade', smoke: 'smoke', satchel: 'satchel' };
/** weapons that say what kind of squad their owner is in; the others of the squad carry support rifles and SMGs */
const HEAVY: Partial<Record<WeaponKey, Kind>> = { hmg: 'hmg', mortar: 'mortar', sniper: 'sniper', bazooka: 'bazooka' };

interface View { man: Man; /** where he was in the last frame */ x: number; z: number; /** smoothed speed over the ground, in world directions */ vx: number; vz: number; dead: number; seen: number; /** seconds left of keeping his weapon up after a shot */ hot: number; /** height of the feet, and how fast they drop */ y: number; vy: number; /** the slope under him, where it was last measured, and whether there is room to lie there */ rise: number; risel: number; mx: number; mz: number; myaw: number; cramped: boolean; kind: Kind; pin: boolean }
export interface SyncOptions { field: boolean; hideId: number; driveId: number; steer: number; selected: (squad: number) => boolean; dt: number }
const doing: Doing = { w: 'rifle', speed: 0, alive: true, up: false, low: false, pin: false, crouch: false, kneel: false, firing: false, cramped: false, front: true, variant: 0 };
/** the jeep's crew never change how they sit and stand */
const crew = (w: WeaponKey, up: boolean) => { const m = man(); put(m, { ...doing, w, up }); return m; };

export class Units {
  private crowd: Crowd; private world: World; private views = new Map<number, View>(); private squads = new Map<number, { kind: Kind; up: number }>(); private frame = 0; private time = 0;
  private M = new THREE.Matrix4(); private L = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private up = new THREE.Vector3(0, 1, 0);
  private gunner = crew('hmg', true); private driver = crew('binoc', false);
  constructor(scene: THREE.Scene, world: World) {
    this.crowd = crowd(scene); this.world = world; const g = this.gunner, d = this.driver; g.p.set([0.88, -0.1, 0.12, 0.05, 0], 0); g.p.set([0, 1.3, 0.35], 14);
    d.p.set([0.02, -0.02, -0.08, 0.05, 0, 0.12, -0.2, 0.55, -0.4, -0.12, -0.2, 0.55, -0.4], 0); d.p[21] = d.p[22] = 1; d.p.set([-0.14, 0.42, 0.4, 0.14, 0.42, 0.4], 23); // his hands on the wheel
  }
  clear() { this.views.clear(); this.squads.clear(); for (const b of Object.values(this.crowd)) b.flush(); }
  /** this man has just fired or thrown: he keeps his weapon up for a while */
  fired(id: number) { const v = this.views.get(id); if (v) { v.hot = 2.5; v.man.kick = 1; } }
  private view(e: Ent, y: number) {
    let v = this.views.get(e.id); if (v) return v;
    v = { man: man(), x: e.x, z: e.z, vx: 0, vz: 0, dead: 0, seen: 0, hot: 0, y, vy: 0, rise: 0, risel: 0, mx: 1e9, mz: 0, myaw: 0, cramped: false, kind: 'rifle', pin: e.pin }; v.man.phase = (e.id * 0.37) % 1; this.views.set(e.id, v);
    if (!vehicleOf(e.w)) { this.feel(v, e, 1, 0); this.what(v, e); put(v.man, doing); if (!e.alive) v.dead = 1; } return v; // he starts in the right pose rather than getting into it
  }

  // ---------- men ----------
  /** how fast he really goes, and how the ground slopes. Returns the metres covered, in his own size */
  private feel(v: View, e: Ent, size: number, dt: number) {
    const dx = e.x - v.x, dz = e.z - v.z, d = Math.sqrt(dx * dx + dz * dz), sin = Math.sin(e.yaw), cos = Math.cos(e.yaw); v.x = e.x; v.z = e.z; let moved = 0;
    if (dt > 0 && d < 3) { const k = 1 - Math.exp(-10 * dt); v.vx += (dx / dt - v.vx) * k; v.vz += (dz / dt - v.vz) * k; moved = d / size; } const m = v.man; m.vf = (v.vx * sin + v.vz * cos) / size; m.vl = (v.vx * cos - v.vz * sin) / size;
    if (Math.abs(e.x - v.mx) + Math.abs(e.z - v.mz) > 0.25 || Math.abs(wrapA(e.yaw - v.myaw)) > 0.15) { // measuring the ground costs more than drawing the man, so only when he has moved on
      const W = this.world, g = W.ground(e.x, e.z), h = 0.5; v.mx = e.x; v.mz = e.z; v.myaw = e.yaw; if (v.y - g > 0.3) v.rise = v.risel = 0; else { const lim = (a: number) => Math.max(-0.7, Math.min(0.7, a / h)); v.rise = lim(W.ground(e.x + sin * h, e.z + cos * h) - g); v.risel = lim(W.ground(e.x + cos * h, e.z - sin * h) - g); }
      if (e.prone) this.room(v, e); } return moved;
  }
  /** no room behind him for his legs, if he lies down? */
  private room(v: View, e: Ent) { v.cramped = !this.world.clearPath(e.x, e.z, e.x - Math.sin(e.yaw) * 1.6, e.z - Math.cos(e.yaw) * 1.6, 0.1); }
  /** fills in `doing` */
  private what(v: View, e: Ent) {
    const d = doing, q = e.sq ? this.squads.get(e.sq) : undefined, vf = v.man.vf, vl = v.man.vl; v.kind = e.officer ? 'officer' : HEAVY[e.w] ?? q?.kind ?? 'rifle'; if (e.prone && v.man.p[0] > 0.5) this.room(v, e);
    if (e.pin && !v.pin) v.hot = 0; v.pin = e.pin; /* he ducks at once; only one who fires on while pinned lies at his weapon */ d.w = e.w; d.speed = Math.sqrt(vf * vf + vl * vl); d.alive = e.alive; d.up = e.up; d.low = e.prone; d.pin = e.pin; d.crouch = e.crouch; d.kneel = !!q && q.up >= this.frame - 1 && !e.player; d.firing = v.hot > 0; d.cramped = v.cramped; d.front = e.id % 10 < 6; d.variant = (e.id * 0.618) % 1; d.talk = e.talk;
  }

  // ---------- drawing ----------
  /** the man's own space in the world: three directions and a place */
  private rx = 1; private ry = 0; private rz = 0; private ux = 0; private uy = 1; private uz = 0; private fx = 0; private fy = 0; private fz = 1; private ox = 0; private oy = 0; private oz = 0;
  private root(m: THREE.Matrix4) { const a = m.elements; this.rx = a[0]; this.ry = a[1]; this.rz = a[2]; this.ux = a[4]; this.uy = a[5]; this.uz = a[6]; this.fx = a[8]; this.fy = a[9]; this.fz = a[10]; this.ox = a[12]; this.oy = a[13]; this.oz = a[14]; }
  /** one copy of a shape, given its own three directions and its place in the man's space */
  private part(b: Batch, c: THREE.Color, xx: number, xy: number, xz: number, yx: number, yy: number, yz: number, zx: number, zy: number, zz: number, x: number, y: number, z: number) {
    const o = b.next(c), a = b.at, { rx, ry, rz, ux, uy, uz, fx, fy, fz } = this;
    a[o] = rx * xx + ux * xy + fx * xz; a[o + 1] = ry * xx + uy * xy + fy * xz; a[o + 2] = rz * xx + uz * xy + fz * xz; a[o + 3] = 0; a[o + 4] = rx * yx + ux * yy + fx * yz; a[o + 5] = ry * yx + uy * yy + fy * yz; a[o + 6] = rz * yx + uz * yy + fz * yz; a[o + 7] = 0;
    a[o + 8] = rx * zx + ux * zy + fx * zz; a[o + 9] = ry * zx + uy * zy + fy * zz; a[o + 10] = rz * zx + uz * zy + fz * zz; a[o + 11] = 0; a[o + 12] = rx * x + ux * y + fx * z + this.ox; a[o + 13] = ry * x + uy * y + fy * z + this.oy; a[o + 14] = rz * x + uz * y + fz * z + this.oz; a[o + 15] = 1;
  }
  /** a bone from one joint to another, w wide and d deep, its front towards h. long: 0 to keep the shape's own length */
  private bone(b: Batch, c: THREE.Color, i: number, j: number, w: number, d: number, hx: number, hy: number, hz: number, long = 1) {
    const x = at[i], y = at[i + 1], z = at[i + 2]; let vx = x - at[j], vy = y - at[j + 1], vz = z - at[j + 2]; const l = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1e-6; vx /= l; vy /= l; vz /= l;
    let ax = vy * hz - vz * hy, ay = vz * hx - vx * hz, az = vx * hy - vy * hx; const n = Math.sqrt(ax * ax + ay * ay + az * az) || 1; ax /= n; ay /= n; az /= n; const L = long ? l : 1;
    this.part(b, c, ax * w, ay * w, az * w, vx * L, vy * L, vz * L, (ay * vz - az * vy) * d, (az * vx - ax * vz) * d, (ax * vy - ay * vx) * d, x, y, z);
  }
  /** at the joint i, turned as dir says from k on */
  private whole(b: Batch, c: THREE.Color, i: number, k: number) { const d = dir; this.part(b, c, d[k], d[k + 1], d[k + 2], d[k + 3], d[k + 4], d[k + 5], d[k + 6], d[k + 7], d[k + 8], at[i], at[i + 1], at[i + 2]); }
  /** a man in the pose joints() has just worked out */
  private far = false;
  private body(t: Team, kind: Kind, own: THREE.Color | undefined, w: WeaponKey | null, up: boolean) {
    const C = this.crowd, K = (this.far ? BRIGHT : CLOTH)[t], cloth = kind === 'officer' ? K.officer : K.jacket, limb = C.limb;
    for (let i = 0; i < 2; i++) {
      const h = i ? 9 : 0, f = i ? D.toeR : D.toeL, x = at[h + 6], y = at[h + 7], z = at[h + 8], fx = dir[f], fy = dir[f + 1], fz = dir[f + 2]; this.bone(limb, K.trousers, h, h + 3, 0.155, 0.17, fx, 0.3, 1); this.bone(limb, K.shin, h + 3, h + 6, 0.125, 0.135, 0, 0.25, 1);
      const n = Math.sqrt(fz * fz + fy * fy) || 1, ny = fz / n, nz = -fy / n; this.part(limb, K.boot, 0.105, 0, -0.105 * fx, -fx * 0.28, -fy * 0.28, -fz * 0.28, 0, ny * 0.095, nz * 0.095, x - fx * 0.08 - 0, y - fy * 0.08 - ny * 0.035, z - fz * 0.08 - nz * 0.035); // the boot
      const a = i ? J.shoulderR : J.shoulderL; this.bone(limb, cloth, a, a + 3, 0.115, 0.125, 0, 0, 1); this.bone(C.fore, cloth, a + 3, a + 6, 1, 1, 0, 0.2, 1, 0);
    }
    this.whole(C[TORSO[kind]], cloth, J.hips, D.bodyX); if (own && kind !== 'officer') this.whole(C.band, own, J.hips, D.bodyX); if (kind === 'officer') this.whole(C.cap, own ?? K.officer, J.neck, D.headX); else this.whole(C[kind === 'sniper' ? 'hood' : t ? 'flared' : 'round'], cloth, J.neck, D.headX);
    const g = w && HELD[w]; if (!g) return; this.whole(up && w === 'mortar' ? C.mortar : C[g], WHITE, J.gun, D.gunX); if (up && w === 'hmg') { const k = Math.min(1, Math.max(0.2, at[J.gun + 1] / 1.13)); this.part(C.tripod, WHITE, 1, 0, 0, 0, k, 0, 0, 0, 1, at[J.gun], at[J.gun + 1] - 1.13 * k, at[J.gun + 2] + 0.45); } // its legs folded down for a man who lies
  }
  /** a flat panel in the side's color on a vehicle, so that the commander can tell whose it is */
  private panel(t: Team, w: number, d: number, x: number, y: number, z: number) { this.part(this.crowd.limb, SIDE[t], w / 1.11, 0, 0, 0, 0.05, 0, 0, 0, d / 1.11, x, y, z); }

  private vehicle(e: Ent, y: number, o: SyncOptions) {
    const tank = e.w === 'cannon', truck = e.w === 'truck', W = this.world, C = this.crowd, own = e.id === o.driveId, k = own ? 0 : 1, s = Math.sin(e.yaw) * 1.6, c = Math.cos(e.yaw) * 1.6, M = this.M, L = this.L, hull = e.alive ? HULL[e.team] : WRECK;
    // lie along the slope; not the one we sit in, or its bonnet would fill the view
    this.e.set(-Math.atan2(W.ground(e.x + s, e.z + c) - W.ground(e.x - s, e.z - c), 3.2) * k, e.yaw, Math.atan2(W.ground(e.x + c * 0.6, e.z - s * 0.6) - W.ground(e.x - c * 0.6, e.z + s * 0.6), 1.92) * k + (e.alive ? 0 : 0.15));
    M.compose(this.v.set(e.x, y, e.z), this.q.setFromEuler(this.e), this.s.setScalar(o.field ? 1 : 1.25)); C[truck ? 'truck' : tank ? 'tankHull' : 'jeep'].add(M, hull); this.root(M); const turn = wrapA(e.tyaw - e.yaw);
    if (truck) { if (e.alive) { this.panel(e.team, 2.07, 0.5, 0, 2.72, -1.15); L.makeScale(1.7, 0.45, 0.04).setPosition(0, 1.8, 1.42).premultiply(M); C.pane.add(L, GLASS); } return; }
    if (tank) { L.makeRotationY(turn).setPosition(0, 1.3, -0.1).premultiply(M); C.tankTurret.add(L, hull); this.root(L); if (e.alive) this.panel(e.team, 0.46, 0.44, 0.36, 0.67, 0.3); return; }
    if (!e.alive) return; this.panel(e.team, 0.55, 0.6, 0, 1.2, 1.1); L.makeScale(1.45, 0.34, 0.03).setPosition(0, 1.33, 0.46).premultiply(M); C.pane.add(L, GLASS);
    if (o.field) { L.makeRotationX(-1.1); if (own) L.multiply(this.R.makeRotationZ(-o.steer * 1.6)); L.setPosition(0.4, 1.4, 0.24).premultiply(M); C.steering.add(L, WHITE); } if (own) return; // the crew would swing through the driver's view
    L.makeTranslation(0.4, 1.02, -0.22).premultiply(M); this.root(L); joints(this.driver, 0); this.body(e.team, 'rifle', undefined, null, false);
    L.makeRotationY(turn).setPosition(-0.0, 0.62, -0.62).multiply(this.R.makeTranslation(0, 0, -0.62)).premultiply(M); this.root(L); this.gunner.kick = 0; joints(this.gunner, this.time); this.body(e.team, 'rifle', undefined, 'hmg', false);
  }
  private R = new THREE.Matrix4();

  sync(ents: Iterable<Ent>, o: SyncOptions) {
    const F = ++this.frame, dt = o.dt, W = this.world; this.time += dt; this.far = !o.field;
    for (const e of ents) { const k = e.sq && HEAVY[e.w]; if (!k) continue; const q = this.squads.get(e.sq); if (!q) this.squads.set(e.sq, { kind: k, up: e.up && e.alive ? F : -9 }); else { q.kind = k; if (e.up && e.alive) q.up = F; } }
    for (const e of ents) {
      const floor = W.stand(e.x, e.z), v = this.view(e, floor), wheels = !!vehicleOf(e.w), size = o.field ? 1 : 1.5; v.seen = F; if (e.alive || v.y <= floor) { v.y = floor; v.vy = 0; } else { v.vy += 18 * dt; v.y = Math.max(floor, v.y - v.vy * dt); } /* off a tower */ if (e.alive) v.dead = 0; else v.dead += dt; const y = v.y;
      if (wheels) { if (e.id !== o.hideId) this.vehicle(e, y, o); }
      else {
        if (v.hot > 0) v.hot -= dt; const moved = this.feel(v, e, size, dt); this.what(v, e); settle(v.man, doing, dt, moved, v.rise, v.risel, v.dead);
        if (e.id !== o.hideId) { joints(v.man, this.time + e.id); const s = Math.sin(e.yaw) * size, c = Math.cos(e.yaw) * size; this.rx = c; this.ry = 0; this.rz = -s; this.ux = 0; this.uy = size; this.uz = 0; this.fx = s; this.fy = 0; this.fz = c; this.ox = e.x; this.oy = y; this.oz = e.z; this.body(e.team, v.kind, PLAYER[e.color], e.w, e.up); }
      }
      if (o.field || !e.alive) continue; const sel = e.sq > 0 && o.selected(e.sq), own = PLAYER[e.color]; if (!sel && !own) continue;
      const n = W.normal(e.x, e.z); this.q.setFromUnitVectors(this.up, this.v.set(n.x, n.y, n.z)); this.crowd.ring.add(this.M.compose(this.v.set(e.x, y + 0.12, e.z), this.q, this.s.setScalar(e.w === 'jeepmg' ? 3.2 : wheels ? 4.6 : 1.5)), sel ? PICKED : own);
    }
    for (const b of Object.values(this.crowd)) b.flush(); for (const [id, v] of this.views) if (v.seen !== F) this.views.delete(id);
  }
}
