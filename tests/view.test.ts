// What an officer sees: the fog, and who is behind it. And talking: the gesture everybody sees, and who gets the words.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import * as THREE from 'three';
import { WebSocket } from 'ws';
import { newCtl, seesTo } from '../shared/control.ts';
import { VIEW, WEAPON_KEYS, type Team, type WeaponKey } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { decodeSnapshot, encodeSnapshot, ENT, parseClient, PROTOCOL, type ServerMsg, type Snapshot } from '../shared/protocol.ts';
import { applyTuning, FIELDS } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Room } from '../server/room.ts';
import { startWeb } from '../server/web.ts';
import { Game, TALK_TIME, type Player } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';
import { hidden, setField } from '../client/gfx/fog.ts';
import { at, dir, D, J, joints, man, P, put as pose, settle, type Doing } from '../client/gfx/rig.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, EMPTY: MapDef = { ...SMALL, w: 420, points: ASIDE, buildings: [], grass: [], hedges: [], roads: [], hills: [], fires: [], wire: [] };
const field = (sandbox = false) => {
  const g = new Game(new World(EMPTY), { seed: 3, difficulty: 'normal', tickets: 500, sandbox }, ([[1, 0, 'officer'], [2, 1, 'officer'], [3, 0, sandbox ? 'commander' : 'officer'], [4, 0, 'spectator']] as const).map(([id, team, role]) => ({ id, name: `P${id}`, team, role, color: id })));
  g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.events = []; const [me, foe, mate, spec] = [1, 2, 3, 4].map(i => g.players.get(i)!); return { g, me, foe, mate, spec };
};
const put = (p: Player, x: number, z: number) => { Object.assign(p.ent!, { x, z }); Object.assign(p.c, { x, z }); p.eye = { x, z }; };
const sees = (g: Game, p: Player, o: Player) => viewFor(g, p, true).ents.find(e => e.id === o.ent!.id);
const run = (g: Game, s: number) => { for (let t = 0; t < s; t += DT) g.step(DT); };

test('the fog ends where the server stops telling an officer who is there, by eye and through a scope', () => {
  const { g, me, foe, mate } = field(); const look = (d: number) => { put(me, -90, 0); put(foe, -90 + d, 0); put(mate, -90 + d, 3); me.seen.clear(); return !!sees(g, me, foe); };
  assert.ok(VIEW.eye < 210 && VIEW.scoped < 260 && VIEW.scoped > VIEW.eye, 'less than there used to be');
  assert.ok(look(VIEW.eye - 1)); assert.ok(sees(g, me, mate)); assert.ok(!look(VIEW.eye + 1)); assert.ok(!sees(g, me, mate)); assert.ok(viewFor(g, me, true).head.slow!.mates.some(m => m.id === 3 && m.up), 'but he is still on the list');
  me.c.wpn = 'binoc'; assert.ok(!look(VIEW.eye + 1), 'not before he has them up'); me.c.ads = 0.2; assert.ok(look(VIEW.scoped - 1)); assert.ok(!look(VIEW.scoped + 1));
  me.c.wpn = 'rifle'; me.c.ads = 1; assert.ok(!look(VIEW.eye + 1), 'a rifle has no scope'); me.c.wpn = 'binoc'; me.dead = true; assert.ok(!look(VIEW.eye + 1)); me.dead = false;
  assert.ok(look(VIEW.scoped - 1)); me.c.wpn = 'revolver'; put(foe, -90 + VIEW.eye + 5, 0); assert.ok(!sees(g, me, foe), 'gone at once, not half a second later');
  applyTuning({ 'view.eye': 40, 'view.scoped': 60 }); assert.ok(look(39)); assert.ok(!look(41)); me.c.wpn = 'binoc'; assert.ok(look(59)); assert.ok(!look(61));
});
test('his own squad is never lost in the fog, and binoculars ping no further than they see', () => {
  const { g, me } = field(), q = g.spawnSquad(0, 'rifle', -90, 0); put(me, -90, 1); g.joinSquad(me); assert.equal(me.ent!.sq, q); const far = q.men.find(m => !m.ctl)!; far.x = -90 + VIEW.scoped + 20; assert.ok(viewFor(g, me, true).ents.some(e => e.id === far.id));
  g.leaveSquad(me); put(me, -90, 0); me.c.wpn = 'binoc'; const pings = () => g.teams[0].spots.size; g.spot(me, -90 + VIEW.scoped + 10, 0); assert.equal(pings(), 0); g.spot(me, -90 + VIEW.scoped - 1, 0); assert.equal(pings(), 1);
});
test('the page fogs by the same numbers, measured from the eye', () => {
  const c = newCtl(0, 0, 0), f = new THREE.Fog(0), clear = () => { const far = seesTo(c, true); setField(f, VIEW.fog * far / VIEW.eye, far); return far; };
  assert.equal(clear(), VIEW.eye); assert.equal(hidden(f, VIEW.fog), 0); assert.equal(hidden(f, VIEW.eye), 1); assert.ok(hidden(f, 70) > 0.4); c.wpn = 'sniper'; let last = VIEW.eye;
  for (c.ads = 0.1; c.ads < 1; c.ads += 0.1) { const far = clear(); assert.ok(far > last && far <= seesTo(c), 'never further than the server looks'); last = far; } c.ads = 1; assert.equal(clear(), VIEW.scoped); c.drive = true; assert.equal(clear(), VIEW.eye);
  for (const lib of ['basic', 'lambert', 'points', 'sprite'] as const) { const s = THREE.ShaderLib[lib]; assert.match(s.vertexShader, /#include <fog_vertex>/); assert.match(s.fragmentShader, /#include <fog_fragment>/); } assert.match(THREE.ShaderChunk.fog_fragment, /length\( vFogAt \)/);
  for (const k of ['fog', 'eye', 'scoped']) assert.ok(FIELDS.has(`view.${k}`));
});

test('everyone who sees an officer sees him talk, for as long as he writes and a moment after', () => {
  const { g, me, foe, mate, spec } = field(); put(me, 0, 0); put(foe, 20, 0); put(mate, 0, 20); const talks = (p: Player) => sees(g, p, me)!.talk; assert.ok(!talks(foe));
  g.talk(me, true); for (const p of [foe, mate, spec]) assert.ok(talks(p)); assert.ok(!sees(g, foe, mate)!.talk); run(g, 5); assert.ok(talks(foe)); g.talk(me, false); assert.ok(!talks(foe), 'closed without a word');
  g.talk(me, false, true); assert.ok(talks(foe)); run(g, TALK_TIME - 0.2); assert.ok(talks(foe)); run(g, 0.3); assert.ok(!talks(foe));
  const q = g.spawnSquad(0, 'rifle', 0, 1); g.joinSquad(me); assert.equal(me.ent!.sq, q); g.talk(me, true); assert.ok(talks(foe), 'in a squad too');
  g.setConnected(me, false); g.setConnected(me, true); assert.ok(!me.typing); g.talk(me, true); g.kill(me.ent!); assert.ok(!me.typing); g.talk(me, true, true); assert.ok(!me.typing, 'the dead are silent'); g.talk(spec, true); assert.ok(!spec.typing);
});
test('nobody talks from the command view', () => {
  const { g, mate } = field(true); assert.ok(mate.commanding); g.talk(mate, true, true); assert.ok(!mate.typing && !mate.talkT); g.toggleView(mate); assert.ok(!mate.commanding); g.talk(mate, true); assert.ok(mate.typing); g.toggleView(mate); assert.ok(mate.commanding && !mate.typing);
});
test('talking fits in the byte of the weapon', () => {
  const { g, me } = field(); put(me, 0, 0); assert.ok(WEAPON_KEYS.length <= 32); const s = viewFor(g, me, false), e = s.ents.find(x => x.id === me.ent!.id)!;
  for (const w of WEAPON_KEYS) for (let k = 0; k < 8; k++) { const was = { ...e, w, crouch: !!(k & 1), prone: !!(k & 2), talk: !!(k & 4) }, buf = encodeSnapshot({ head: s.head, ents: [was] }), d = decodeSnapshot(buf.buffer).ents[0]; assert.deepEqual([d.w, d.crouch, d.prone, d.talk], [w, was.crouch, was.prone, was.talk]); assert.equal(buf.length - encodeSnapshot({ head: s.head, ents: [] }).length, ENT); } assert.equal(ENT, 16);
  assert.deepEqual(parseClient('{"t":"typing","on":true,"x":1}'), { t: 'typing', on: true }); for (const bad of ['{"t":"typing"}', '{"t":"typing","on":1}']) assert.equal(parseClient(bad), null);
});
test('the gesture: one hand moves in front of him, the other keeps hold of whatever he carries', () => {
  const doing = (o: Partial<Doing>): Doing => ({ w: 'revolver', speed: 0, alive: true, up: false, low: false, pin: false, crouch: false, kneel: false, firing: false, cramped: false, front: true, variant: 0.5, talk: true, ...o });
  for (const w of WEAPON_KEYS.filter((k): k is WeaponKey => !['jeepmg', 'cannon', 'truck'].includes(k))) for (const crouch of [false, true]) {
    const m = man(); pose(m, doing({ w, crouch, talk: false })); let lo = 9, hi = -9, x = NaN, y = 0, z = 0;
    for (let t = 0; t < 4; t += 1 / 60) { const on = t < 3; settle(m, doing({ w, crouch, talk: on }), 1 / 60, 0, 0, 0, 0); joints(m, t); const h = J.handL, step = Number.isNaN(x) ? 0 : Math.hypot(at[h] - x, at[h + 1] - y, at[h + 2] - z); assert.ok(step < 0.16, `${w}: the hand jumps ${step} m`); x = at[h]; y = at[h + 1]; z = at[h + 2];
      if (t > 1 && on) { lo = Math.min(lo, y); hi = Math.max(hi, y); assert.ok(z > 0.15 && y > at[J.hips + 1], `${w}: in front of him`); const g = m.gripR, off = [0, 1, 2].map(i => at[J.gun + i] + dir[D.gunX + i] * g[0] + dir[D.gunY + i] * g[1] + dir[D.gunZ + i] * g[2] - at[J.handR + i]); assert.ok(m.p[P.FREER] < 0.01 && Math.hypot(...off) < 0.08, `${w} ${crouch}: holds it, ${Math.hypot(...off)}`); } }
    assert.ok(hi - lo > 0.12, `${w}: it moves`); assert.ok(m.talk < 0.05);
  }
  for (const o of [{ firing: true }, { low: true }, { w: 'hmg', up: true }, { pin: true }, { alive: false }] as Partial<Doing>[]) { const a = man(), b = man(); pose(a, doing(o)); pose(b, doing({ ...o, talk: false })); assert.deepEqual(a.p, b.p, JSON.stringify(o)); }
});

test('the words go to his own side only, with his number, and the server ends the gesture', async () => {
  const dist = mkdtempSync(join(tmpdir(), 'sc-')); writeFileSync(join(dist, 'index.html'), 'page'); const room = new Room({ countdownMs: 50 }), web = await startWeb({ ip: '127.0.0.1', bits: 8, port: 0, dist, onSocket: (ws, ip) => room.connect(ws, ip) }); room.start();
  const bot = (name: string, host = '') => { const ws = new WebSocket(`ws://127.0.0.1:${web.port}/ws`, { origin: `http://127.0.0.1:${web.port}` }), b = { ws, log: [] as ServerMsg[], snap: null as Snapshot | null, id: 0, send: (m: object) => ws.send(JSON.stringify(m)) }; ws.binaryType = 'arraybuffer'; ws.on('open', () => b.send({ t: 'hello', v: PROTOCOL, name, host, token: '', takeover: true })); ws.on('message', (d, bin) => { if (bin) b.snap = decodeSnapshot(d as ArrayBuffer); else { const m = JSON.parse(d.toString()) as ServerMsg; b.log.push(m); if (m.t === 'welcome') b.id = m.you; if (m.t === 'room' && m.phase === 'loading') b.send({ t: 'loaded' }); } }); return b; };
  const until = async (f: () => unknown, what: string) => { for (const end = Date.now() + 8000; !f(); await new Promise(r => setTimeout(r, 10))) if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); };
  try {
    const a = bot('Ann', room.hostKey); await until(() => a.id, 'Ann'); const b = bot('Ben'); await until(() => b.id, 'Ben'); const c = bot('Cat'); await until(() => c.id, 'Cat');
    b.send({ t: 'set', role: 'officer', team: 0 }); c.send({ t: 'set', role: 'officer', team: 1 }); b.send({ t: 'set', ready: true }); c.send({ t: 'set', ready: true }); const st = () => a.log.findLast(m => m.t === 'room')!; await until(() => { const r = st(); return r.t === 'room' && r.players.filter(p => p.ready).length === 2; }, 'ready');
    a.send({ t: 'start', sandbox: false }); await until(() => a.snap && b.snap && c.snap && room.phase === 'playing', 'the match'); const g = room.game!, p = g.players.get(b.id)!, foe = g.players.get(c.id)!; assert.equal(foe.team, 1 as Team); g.freezeAI = true;
    const h = p.ent!; put(foe, h.x + 12, h.z); const seen = (x: typeof a) => x.snap!.ents.find(e => e.id === h.id)?.talk; b.send({ t: 'typing', on: true }); await until(() => seen(a) && seen(c), 'the gesture'); b.send({ t: 'chat', text: 'secret <i>plan</i>' }); b.send({ t: 'typing', on: false }); await until(() => !p.typing && a.log.some(m => m.t === 'chat'), 'the words'); assert.ok(p.talkT > g.t);
    const got = a.log.find(m => m.t === 'chat')!; assert.deepEqual(got, { t: 'chat', id: b.id, from: 'Ben', color: got.t === 'chat' && got.color, text: 'secret <i>plan</i>', team: true }); await until(() => seen(c) === false, 'silence'); assert.ok(!JSON.stringify(c.log).includes('secret'));
    a.send({ t: 'pause', on: true }); await until(() => { const r = st(); return r.t === 'room' && r.paused; }, 'the pause'); p.typing = true; b.send({ t: 'typing', on: false }); await until(() => !p.typing, 'an end while paused');
    for (let i = 0; i < 30; i++) b.send({ t: 'typing', on: true }); b.send({ t: 'typing', on: false }); await until(() => !p.typing, 'an end after too many'); assert.equal(b.ws.readyState, 1);
  } finally { room.stop(); await web.close(); rmSync(dist, { recursive: true, force: true }); }
});
