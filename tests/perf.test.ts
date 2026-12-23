// The performance log: measures without changing the game, survives bad input, and the report blames the right part.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { CROSSROADS } from '../shared/map.ts';
import { Probe, Stat, type Summary } from '../shared/probe.ts';
import { parseClient, PERF_PARTS } from '../shared/protocol.ts';
import { World } from '../shared/world.ts';
import { PerfLog, type Line } from '../server/perf.ts';
import { parseLog, report } from '../server/report.ts';
import { Game } from '../sim/game.ts';

const dir = mkdtempSync(join(tmpdir(), 'sc-perf-')); after(() => rmSync(dir, { recursive: true, force: true }));
const flat = (n: number, ms: number, max = ms): Summary => [n, n * ms, ms, ms, ms, max];

test('percentiles are right to within 15 %', () => { const s = new Stat(); for (let i = 1; i <= 1000; i++) s.add(i / 10); const [n, total, p50, p95, p99, max] = s.sum(); assert.equal(n, 1000); assert.equal(total, 50050); assert.equal(max, 100); for (const [got, want] of [[p50, 50], [p95, 95], [p99, 99]]) assert.ok(got >= want * 0.99 && got <= want * 1.16, `${got} for ${want}`); assert.deepEqual(new Stat().sum(), [0, 0, 0, 0, 0, 0]); });
test('a measured match plays out exactly like an unmeasured one, and every part is timed', () => {
  const play = (probe: Probe | null) => { const g = new Game(new World(CROSSROADS), { seed: 3, difficulty: 'normal', tickets: 300, sandbox: false }, []); g.probe = g.world.probe = probe; for (let i = 0; i < 30 * 150; i++) { g.step(1 / 30); g.events = []; } return JSON.stringify([g.t, g.teams.map(t => [t.mp, t.tickets]), g.soldiers.map(s => [s.id, s.x, s.z, s.hp]), g.world.broken]); };
  const p = new Probe(() => performance.now()); assert.equal(play(p), play(null)); const parts = p.take(); for (const k of ['players', 'vision', 'squads', 'soldiers', 'combat', 'economy', 'ai', 'cleanup']) assert.equal(parts[k]?.[0], 4500, k); assert.ok(parts['path finding'][0] > 0); assert.deepEqual(p.take(), {});
});
test('reports from pages are checked like any other message', () => {
  const ok = { t: 'perf', view: 'cmd', parts: { js: [1, 2, 3, 4, 5, 6] }, gpu: -1, calls: 5, tris: 9, heapMB: 0, ping: 3 }, parse = (o: object) => parseClient(JSON.stringify(o)); assert.deepEqual(parse(ok), ok);
  assert.deepEqual(parse({ ...ok, parts: { js: [1, 2, 3, 4, 5, 6], evil: [1], __proto__x: 1 } }), ok); for (const bad of [{ parts: null }, { parts: { js: [1] } }, { parts: { js: [1, 2, 3, 4, 5, 'x'] } }, { view: 'x' }, { gpu: null }]) assert.equal(parse({ ...ok, ...bad }), null);
  const load = { t: 'loadinfo', ms: { download: 1, world: 2, scene: 3, warm: 4 }, files: 2, kb: 1.5, gpu: 'Chip', w: 100, h: 50, low: false }; assert.deepEqual(parse(load), load); assert.equal(parse({ ...load, gpu: 'x'.repeat(5000) }), null); assert.equal(parse({ ...load, ms: 3 }), null);
  const full = JSON.stringify({ ...ok, parts: Object.fromEntries(PERF_PARTS.map(k => [k, [99999, 99999.99, 99999.99, 99999.99, 99999.99, 99999.99]])) }); assert.ok(full.length < 4096, `${full.length} bytes must fit in one message`); assert.ok(parseClient(full));
});
test('the file: old ones are cleared out, a flood of reports is ignored, size is limited, a cut-off line is skipped', async () => {
  for (let i = 0; i < 6; i++) writeFileSync(join(dir, `perf-2000-0${i + 1}.jsonl`), ''); writeFileSync(join(dir, 'mine.txt'), ''); const p = new PerfLog({ dir, keep: 3, windowMs: 0 }); assert.equal(readdirSync(dir).filter(f => f.startsWith('perf-2000')).length, 2); assert.ok(readdirSync(dir).includes('mine.txt'));
  p.start([{ path: '/a.js', bytes: 10 }], 1); const m = parseClient('{"t":"perf","view":"cmd","parts":{},"gpu":1,"calls":1,"tris":1,"heapMB":1,"ping":1}') as Parameters<PerfLog['client']>[2]; for (let i = 0; i < 50; i++) p.client(1, 'commander', m); p.player(1, 'commander').snaps++; p.tick(50, 0, 0, () => ({ soldiers: 4 })); p.poll('playing', () => ({ soldiers: 4 })); await p.close();
  const lines = parseLog(`${readFileSync(p.file, 'utf8')}{"k":"win`); assert.deepEqual(lines.map(l => l.k), ['start', 'client', 'slow', 'window']); const full: string[] = [], q = new PerfLog({ dir, maxBytes: 400, log: s => full.push(s) }); for (let i = 0; i < 50; i++) q.matchStart(['player 1']); await q.close(); assert.ok(readFileSync(q.file).length <= 400); assert.equal(full.length, 1);
});

/** a minute of play; `work` is milliseconds a tick by part */
const log = (work: Record<string, number>, client: { gap: number; js: number; gpu: number; render?: number } | null = { gap: 16.7, js: 5, gpu: 5 }, o: { lost?: number; late?: number; skipped?: number } = {}): Line[] => Array.from({ length: 12 }, (_, i) => {
  const sum = Object.values(work).reduce((a, v) => a + v, 0), n = client ? Math.round(5000 / client.gap) : 0; return [
    { k: 'window', t: i * 5, secs: 5, phase: 'playing', parts: { ...Object.fromEntries(Object.entries(work).map(([k, v]) => [k, flat(150, v)])), tick: flat(150, sum), late: flat(150, o.late ?? 1) }, cpu: 5, pc: 20, heapMB: 50, rssMB: 100, gc: flat(3, 1), lost: o.lost ?? 0, counts: { soldiers: 60, sights: 5000 }, http: { n: 0, bytes: 0, ms: 0 }, msgs: {}, net: [{ id: 1, role: 'commander', snaps: 100, bytes: 1e5, ents: 5e4, skipped: o.skipped ?? 0, queued: 0, rtt: 5 }] },
    ...(client ? [{ k: 'client', t: i * 5, id: 1, role: 'commander', view: 'cmd', parts: { gap: flat(n, client.gap), js: flat(n, client.js), render: flat(n, client.render ?? client.js / 2), fog: flat(n / 10, client.js) }, gpu: client.gpu, calls: 400, tris: 6e5, heapMB: 90, ping: 4 }] : []),
  ] as Line[]; }).flat();
test('the report names the limit: server part, network, graphics chip, page code, or none', () => {
  const says = (l: Line[], ...want: RegExp[]) => { const r = report(l), end = r.slice(r.indexOf('What this means')); for (const w of want) assert.match(end, w); assert.ok(!/NaN|undefined|Infinity/.test(r), r); };
  says(log({ soldiers: 1, ai: 0.2 }), /SERVER: fine/, /NETWORK: fine/, /every player ran smoothly/, /Nothing here calls for it/); says(log({ soldiers: 4, ai: 30 }), /SERVER: at its limit.*"ai".*worker thread/); says(log({ 'view field': 14, soldiers: 4 }), /with little to spare.*"view field"/);
  says(log({ soldiers: 1 }, undefined, { lost: 2, late: 900 }), /Something else on this PC/); says(log({ soldiers: 1 }, undefined, { skipped: 3 }), /NETWORK: at least one/);
  says(log({ soldiers: 1 }, { gap: 40, js: 6, gpu: 35 }), /graphics chip is the limit.*outside the browser would have the same limit/); says(log({ soldiers: 1 }, { gap: 40, js: 35, gpu: 5, render: 30 }), /own code is the limit.*render/, /Not yet/); says(log({ soldiers: 1 }, { gap: 40, js: 3, gpu: 4 }), /Neither our code/);
  says([], /Play a match/); says(log({ soldiers: 1 }, null), /SERVER: fine/);
});
test('nobody can fill the log by joining and leaving all day', async () => { const p = new PerfLog({ dir }); for (let i = 0; i < 500; i++) p.room('refused', { why: 'locked' }); await p.close(); assert.equal(parseLog(readFileSync(p.file, 'utf8')).length, 40); });
