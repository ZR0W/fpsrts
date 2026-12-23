// The aiming arc and the flight itself: one path, from the hand to the spot the server says.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import * as THREE from 'three';
import { AimArc } from '../client/gfx/arc.ts';
import { eyeHeight, mortarAim, newCtl, throwAim, type Ctl } from '../shared/control.ts';
import { GRENADE, WEAP, type WeaponKey } from '../shared/defs.ts';
import { aimedShot, alongPath, pathOf, type Path, type Shot } from '../shared/flight.ts';
import type { MapDef } from '../shared/map.ts';
import { mapOf } from '../shared/maps.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World, type Vec3 } from '../shared/world.ts';
import { Game, type Player } from '../sim/game.ts';
import { SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const EMPTY: MapDef = { ...SMALL, buildings: [], grass: [], hedges: [], roads: [] }, WALL: MapDef = { ...EMPTY, buildings: [[12, 0, 2, 40, 5]] };
const armed = (world: World, w: WeaponKey, x: number, z: number, yaw: number, pitch: number) => { const c = newCtl(x, z, yaw, w); c.pitch = pitch; c.set = WEAP[w].setup ? 1 : 0; return c; };
const at = (p: Path, t: number): Vec3 => alongPath(p, t, { x: 0, y: 0, z: 0 });
/** the shot the server really fires, and where it goes off */
function fire(world: World, c: Ctl) {
  const g = new Game(world, { seed: 5, difficulty: 'normal', tickets: 500, sandbox: false }, [{ id: 1, name: 'P1', team: 0, role: 'officer', color: 1 }, { id: 2, name: 'P2', team: 1, role: 'commander', color: 2 }]); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.events = [];
  const p = g.players.get(1)!; Object.assign(p.ent!, { x: c.x, z: c.z, yaw: c.yaw, hp: 1e9, maxhp: 1e9 }); Object.assign(p.c, c); (g as unknown as { playerFire(p: Player): void }).playerFire(p);
  const e = g.events.find(e => e.e === 'shell')!; assert.ok(e.e === 'shell'); g.events = []; let boom: { x: number; z: number } | null = null, t = 0; while (!boom && t < 12) { g.step(1 / 60); t += 1 / 60; for (const b of g.events) if (b.e === 'boom') boom = b; g.events = []; } return { shot: e as Shot, boom, t };
}
const maps: [string, World][] = [['flat', new World(EMPTY)], ['wall', new World(WALL)], ['hills', new World(mapOf('bertas', 0))]];

test('the arc shows the path the server fires: a mortar shell exactly, a throw as far as its small scatter', () => {
  for (const [name, world] of maps) for (const w of ['mortar', 'grenade'] as const) for (const pitch of [-0.4, -0.1, 0.2, 0.5]) {
    const c = armed(world, w, 0, 0, Math.PI / 2, pitch), drawn = pathOf(aimedShot(c, world)!, world), { shot, boom, t } = fire(world, c), flown = pathOf(shot, world), off = w === 'mortar' ? 1e-9 : 0.4 + 1e-9;
    for (let k = 0; k <= 20; k++) { const a = at(drawn, drawn.T * k / 20), b = at(flown, flown.T * k / 20); assert.ok(Math.hypot(a.x - b.x, a.z - b.z) <= off, `${name} ${w} ${pitch}: ${JSON.stringify([a, b])}`); if (w === 'mortar') assert.ok(Math.abs(a.y - b.y) < 1e-9); }
    assert.ok(boom && Math.hypot(boom.x - drawn.b.x, boom.z - drawn.b.z) <= off, `${name} ${w}: goes off where the arc ends`); assert.ok(Math.abs(t - drawn.T) < 0.05, `${t} s against ${drawn.T}`);
  }
});
test('a throw flies along the curve that was checked for walls, an arm\'s length away at most', () => {
  for (const [name, world] of maps) for (let yaw = 0; yaw < 6; yaw += 0.7) for (const pitch of [-0.5, 0, 0.6]) {
    const c = armed(world, 'grenade', 0, 0, yaw, pitch), p = pathOf(aimedShot(c, world)!, world), aim = throwAim(c, world), up = pitch + GRENADE.lift, y0 = world.ground(0, 0) + eyeHeight(c); if (aim.T <= 0.2) continue;
    for (let k = 0; k <= 10; k++) { const t = aim.T * k / 10, q = at(p, t), h = Math.cos(up) * GRENADE.speed * t, want = [Math.sin(yaw) * h, y0 + Math.sin(up) * GRENADE.speed * t - GRENADE.fall * t * t / 2, Math.cos(yaw) * h]; assert.ok(Math.hypot(q.x - want[0], q.y - want[1], q.z - want[2]) < 0.62, `${name} ${yaw} ${pitch} ${k}: ${JSON.stringify(q)} ${want}`); }
  }
});
test('a throw that meets a wall drops to its foot and goes off there', () => {
  const world = maps[1][1], c = armed(world, 'smoke', 0, 0, Math.PI / 2, 0.1), s = aimedShot(c, world)!, p = pathOf(s, world); assert.ok(p.wall > 1 && p.b.x < 11 && p.b.x > 10); const hit = at(p, p.curve), end = at(p, p.T);
  assert.ok(Math.abs(hit.y - p.wall) < 1e-9 && hit.x === end.x); assert.ok(Math.abs(end.y) < 1e-9); assert.ok(Math.abs(p.T - p.curve - Math.sqrt(2 * p.wall / GRENADE.fall)) < 1e-9);
  for (let t = 0; t <= p.T; t += 0.02) assert.ok(at(p, t).x < 11, 'never inside it');
});
test('the arc follows the config, and the weapon in hand', () => {
  const world = maps[0][1], far = () => aimedShot(armed(world, 'grenade', 0, 0, 0, 0.3), world)!.b.z, was = far(); applyTuning({ 'grenade.speed': 25 }); assert.ok(far() > was * 1.4); applyTuning({});
  for (const w of ['revolver', 'binoc', 'satchel', 'bazooka', 'cannon'] as const) assert.equal(aimedShot(armed(world, w, 0, 0, 0, 0), world), null, w); const c = armed(world, 'grenade', 0, 0, 0, 0); c.ammo.grenade = 0; assert.equal(aimedShot(c, world), null, 'none left');
  const m = armed(world, 'mortar', 0, 0, 1, 0.2), a = mortarAim(m), s = aimedShot(m, world)!; assert.deepEqual([s.b.x, s.b.z], [a.x, a.z]);
});
test('it is one mesh without a ring, drawn again through walls, ending at the spot', () => {
  const world = maps[2][1], scene = new THREE.Scene(), arc = new AimArc(scene, world), cam = new THREE.PerspectiveCamera(85, 16 / 9, 0.05, 800); cam.rotation.order = 'YXZ'; assert.equal(scene.children.length, 1);
  const m = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial[]>, pos = m.geometry.attributes.position.array as Float32Array; assert.equal(m.visible, false); assert.deepEqual(m.material.map(x => x.depthTest), [false, true]); assert.ok(m.material.every(x => !x.map));
  for (const w of ['grenade', 'mortar'] as const) for (const pitch of [-0.5, 0, 0.5]) {
    const c = armed(world, w, 0, 0, 1, pitch); cam.position.set(0, world.ground(0, 0) + eyeHeight(c), 0); cam.rotation.set(pitch, 1 + Math.PI, 0); cam.updateMatrixWorld(); const s = aimedShot(c, world)!, p = pathOf(s, world); arc.show(s, cam); assert.ok(m.visible); assert.equal(m.geometry.attributes.position.array, pos, 'the same buffer');
    assert.ok(pos.every(Number.isFinite)); const o = 48 * 12, mid = [0, 1, 2].map(k => (pos[o + 3 + k] + pos[o + 6 + k]) / 2); assert.ok(Math.hypot(mid[0] - p.b.x, mid[1] - p.b.y, mid[2] - p.b.z) < 0.01);
    const wide = new THREE.Vector3(pos[o], pos[o + 1], pos[o + 2]).project(cam), end = new THREE.Vector3(pos[o + 9], pos[o + 10], pos[o + 11]).project(cam), px = Math.hypot((wide.x - end.x) * 960, (wide.y - end.y) * 540); assert.ok(px > 3.5 && px < 14, `${w} ${pitch}: ${px} pixels wide at 1080p`);
    const spot = new THREE.Vector3(p.b.x, p.b.y, p.b.z).project(cam); assert.ok(Math.abs(spot.x) < 0.02 && Math.abs(spot.y) < 1 && spot.z < 1, `${w} ${pitch}: the end is on the screen, at ${spot.y}`);
  }
  arc.hide(); assert.equal(m.visible, false);
});
