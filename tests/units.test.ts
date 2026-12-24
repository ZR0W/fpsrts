// What drawing the soldiers costs, and that nobody is dressed by anything the server did not send.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { PARTS, type PartName } from '../client/gfx/parts.ts';
import { Units } from '../client/gfx/units.ts';
import type { WeaponKey } from '../shared/defs.ts';
import { CROSSROADS } from '../shared/map.ts';
import type { Ent } from '../shared/protocol.ts';
import { World } from '../shared/world.ts';

const world = new World(CROSSROADS); let id = 1;
const ent = (o: Partial<Ent> = {}): Ent => ({ id: id++, sq: 0, x: -150 + (id % 15) * 3, z: -20 + Math.floor(id / 15) * 4, yaw: 1.5, tyaw: 0, hp: 1, color: 255, w: 'rifle', team: 0, alive: true, moving: false, officer: false, up: false, player: false, supp: false, pin: false, crouch: false, prone: false, talk: false, ...o });
const make = () => { const scene = new THREE.Scene(), units = new Units(scene, world); return { sync: (ents: Ent[], o = {}) => units.sync(ents, { field: true, hideId: 0, driveId: 0, steer: 0, selected: () => false, dt: 1 / 60, ...o }), drawn: () => scene.children.filter(m => m.visible) as THREE.InstancedMesh[], count: (k: PartName) => (scene.children as THREE.InstancedMesh[]).filter(m => m.geometry === PARTS[k] && m.visible).reduce((n, m) => n + m.count, 0) }; };

test('a hundred men and more cost no more draws than a few, and few triangles', () => {
  const squad: [WeaponKey, number][] = [['rifle', 5], ['hmg', 3], ['mortar', 3], ['sniper', 2], ['bazooka', 3]], all: Ent[] = []; for (let k = 0; k < 8; k++) squad.forEach(([w, n], i) => { for (let j = 0; j < n; j++) all.push(ent({ w: !j ? w : w === 'rifle' ? w : j % 2 ? 'srifle' : 'ssmg', sq: 1 + k * 5 + i, team: k % 2 ? 1 : 0 })); });
  const u = make(); u.sync(all); const draws = u.drawn(), n = draws.reduce((a, m) => a + (m.castShadow ? 2 : 1), 0), tris = draws.reduce((a, m) => a + m.geometry.index!.count / 3 * m.count, 0) / all.length; assert.equal(all.length, 128); assert.ok(n <= 28, `${n} draws`); assert.ok(tris < 600, `${tris} triangles a man`);
});
test('an escort is dressed like his squad only once its heavy weapon has been seen', () => {
  const u = make(), a = ent({ sq: 7, w: 'srifle' }), b = ent({ sq: 7, w: 'ssmg' }), gunner = ent({ sq: 7, w: 'hmg' }); u.sync([a, b]); assert.equal(u.count('rifleman'), 2); u.sync([a, b, gunner]); assert.equal(u.count('hmgman'), 3); assert.equal(u.count('rifleman'), 0); u.sync([a, b]); assert.equal(u.count('hmgman'), 2, 'and is remembered');
});
test('your own body is not drawn, the two sides wear different helmets, and players leave with their entity', () => {
  const u = make(), me = ent({ player: true }), foe = ent({ team: 1 }); u.sync([me, foe], { hideId: me.id }); assert.equal(u.count('round'), 0); assert.equal(u.count('flared'), 1); u.sync([me]); assert.equal(u.count('round'), 1); assert.equal(u.count('flared'), 0); u.sync([]); assert.equal(u.drawn().length, 0);
});
