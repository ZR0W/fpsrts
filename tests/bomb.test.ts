// The bombs of an airstrike: the pages are told where each one lands only when it leaves the plane, so they can show it fall.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STRIKE } from '../shared/defs.ts';
import { CROSSROADS } from '../shared/map.ts';
import type { GameEvent } from '../shared/protocol.ts';
import { World } from '../shared/world.ts';
import { BOMB_FALL, Game, type NewPlayer } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';

const world = new World(CROSSROADS), DT = 1 / 30, DUR = STRIKE.delay + STRIKE.bombs * STRIKE.gap + 0.5;
const CMD: NewPlayer = { id: 1, name: 'Cmd', team: 0, role: 'commander', color: 0 }, FOE: NewPlayer = { id: 3, name: 'Foe', team: 1, role: 'commander', color: 2 };
const empty = () => { const g = new Game(world, { seed: 7, difficulty: 'normal', tickets: 300, sandbox: false }, [CMD, FOE]); g.freezeAI = true; for (const q of g.squads) for (const m of q.men) g.kill(m); g.step(DT); g.events = []; return g; };
const call = (g: Game, x: number, z: number, dir = 0) => { g.teams[0].strikeCd = 0; g.teams[0].mp = 1000; g.dropSmoke(0, x, z); assert.equal(g.airstrike(0, x, z, dir), null); };
type Bomb = Extract<GameEvent, { e: 'bomb' }>; type Boom = Extract<GameEvent, { e: 'boom' }>;
/** plays on, and notes when each bomb was announced and when each went off */
function watch(g: Game, s: number, each: () => void = () => {}) {
  const bombs: (Bomb & { at: number })[] = [], booms: (Boom & { at: number })[] = [];
  for (let i = 0; i < Math.round(s / DT); i++) { g.step(DT); for (const e of g.events) if (e.e === 'bomb') bombs.push({ ...e, at: g.t }); else if (e.e === 'boom') booms.push({ ...e, at: g.t }); each(); g.events = []; } return { bombs, booms };
}
const same = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z) < 0.01;

test('every bomb is announced as it leaves the plane, and goes off T seconds later on the same spot', () => {
  const g = empty(), t0 = g.t; call(g, -95, -55, 0.7); const { bombs, booms } = watch(g, DUR);
  assert.equal(bombs.length, STRIKE.bombs); assert.equal(booms.length, STRIKE.bombs);
  bombs.forEach((b, i) => {
    const o = booms[i]; assert.ok(same(b, o), `bomb ${i}`); assert.equal(b.dir, 0.7); assert.equal(b.team, 0); assert.ok(b.T <= BOMB_FALL + 1e-9 && b.T > BOMB_FALL - DT, `T ${b.T}`); assert.ok(Math.abs(o.at - b.at - b.T) < DT + 1e-6, `${o.at - b.at} for ${b.T}`);
    const due = t0 + STRIKE.delay + i * STRIKE.gap; assert.ok(o.at >= due - 1e-6 && o.at < due + DT + 1e-6, 'and the bombs land when they always did');
  });
});
test('nobody learns where bombs will fall before they are dropped', () => {
  const g = empty(), t0 = g.t; call(g, -95, -55); g.spawnSquad(1, 'rifle', -95, -20); let early = 0;
  watch(g, DUR, () => { if (g.t < t0 + STRIKE.delay - BOMB_FALL - DT) { early++; for (const p of g.players.values()) assert.ok(!viewFor(g, p, true).head.ev.some(e => e.e === 'bomb')); } }); assert.ok(early > 100);
});
test('each bomb takes one random number, as before', () => {
  const g = empty(); let n = 0; const G = g as unknown as { rng: () => number; flyStrike: (s: object, dt: number) => boolean }, own = G.rng; G.rng = () => { n++; return own(); };
  const s = { x: 0, z: 0, dir: 0, t: 2, n: 0, team: 0, falling: [] }; while (G.flyStrike(s, DT)); assert.equal(n, STRIKE.bombs);
});
test('a delay shorter than the fall still announces every bomb, with the time that is left', () => {
  const was = STRIKE.delay; STRIKE.delay = 0.5; try {
    const g = empty(); call(g, -95, -55); const { bombs, booms } = watch(g, DUR); assert.equal(bombs.length, STRIKE.bombs); assert.equal(booms.length, STRIKE.bombs);
    assert.ok(bombs[0].T >= 0 && bombs[0].T <= 0.5); bombs.forEach((b, i) => { assert.ok(same(b, booms[i])); assert.ok(b.T >= 0 && Math.abs(booms[i].at - b.at - b.T) < DT + 1e-6); });
  } finally { STRIKE.delay = was; }
});
test('two strikes at once keep their bombs apart', () => {
  const g = empty(); call(g, -95, -55); watch(g, 0.4); call(g, 0, 60, 1.5); const { bombs, booms } = watch(g, DUR); assert.equal(bombs.length, 2 * STRIKE.bombs); assert.equal(booms.length, 2 * STRIKE.bombs);
  for (const b of bombs) assert.equal(booms.filter(o => same(b, o) && Math.abs(o.at - b.at - b.T) < DT + 1e-6).length, 1);
});
test('fewer bombs, set by the host while some are falling: those still land', () => {
  const was = STRIKE.bombs; try { const g = empty(); call(g, -95, -55); const a = watch(g, STRIKE.delay - BOMB_FALL + 0.3); assert.ok(a.bombs.length > 1); STRIKE.bombs = 1; const b = watch(g, 3); assert.equal(b.booms.length, a.bombs.length + b.bombs.length); assert.equal(g.strikes.length, 0); } finally { STRIKE.bombs = was; }
});
test('an enemy officer is told of falling bombs only where he would hear of the strike', () => {
  const g = new Game(world, { seed: 7, difficulty: 'normal', tickets: 300, sandbox: false }, [CMD, { id: 5, name: 'Off', team: 1, role: 'officer', color: 1 }]); g.freezeAI = true; const p = g.players.get(5)!;
  g.step(DT); g.events = []; call(g, -95, -55);
  const told = (d: number) => { p.eye.x = -95 + d; p.eye.z = -55; return viewFor(g, p, true).head.ev.filter(e => e.e === 'bomb').length; }; let near = 0, far = 0;
  for (let i = 0; i < DUR / DT; i++) { g.step(DT); near += told(40); far += told(170); g.events = []; } assert.equal(near, STRIKE.bombs); assert.equal(far, 0);
});
