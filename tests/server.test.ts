// The real server on a loopback port with real WebSocket clients: security rules, lobby rules, reconnecting, full matches.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { BTN } from '../shared/control.ts';
import { CLOSE, decodeSnapshot, PROTOCOL, type RoomState, type ServerMsg, type Snapshot } from '../shared/protocol.ts';
import { inSubnet, isPrivate, lanAddresses } from '../server/lan.ts';
import { PerfLog } from '../server/perf.ts';
import { parseLog, report } from '../server/report.ts';
import { Room, type RoomOptions } from '../server/room.ts';
import { startWeb } from '../server/web.ts';
import { ANY_MAP } from '../shared/gen/options.ts';
import { flaw, generate, goodSeed } from '../shared/mapgen.ts';
import { statNow } from '../shared/tuning.ts';

let dist = ''; before(() => { dist = mkdtempSync(join(tmpdir(), 'sc-')); writeFileSync(join(dist, 'index.html'), 'page'); writeFileSync(join(dist, 'secret.env'), 'x'); }); after(() => rmSync(dist, { recursive: true, force: true }));
const open: { stop: () => void; close: () => Promise<void> }[] = [];
afterEach(async () => { for (const o of open.splice(0)) { o.stop(); await o.close(); } }); // even when a test fails
const FAST: RoomOptions = { countdownMs: 50 };

async function host(o: RoomOptions = {}, limits = {}) {
  const errors: string[] = [], room = new Room({ ...FAST, ...o, log: s => { if (/error/.test(s)) errors.push(s); } }), web = await startWeb({ ip: '127.0.0.1', bits: 8, port: 0, dist, onSocket: (ws, ip) => room.connect(ws, ip), ...limits }); room.start(); open.push({ stop: () => room.stop(), close: web.close });
  return { room, port: web.port, errors, close: async () => { assert.deepEqual(errors, []); } };
}
type H = Awaited<ReturnType<typeof host>>;

class Bot {
  ws: WebSocket; room: RoomState | null = null; token = ''; snap: Snapshot | null = null; snaps = 0; log: ServerMsg[] = []; closed = 0; seq = 1; bytes = 0; private wake: (() => void)[] = [];
  constructor(h: H, hello: object | null, origin = `http://127.0.0.1:${h.port}`) {
    this.ws = new WebSocket(`ws://127.0.0.1:${h.port}/ws`, { origin }); this.ws.binaryType = 'arraybuffer';
    this.ws.on('open', () => { if (hello) this.send({ t: 'hello', v: PROTOCOL, name: 'Bot', token: '', takeover: true, ...hello }); this.ping(); });
    this.ws.on('message', (d, bin) => {
      if (bin) { this.snap = decodeSnapshot(d as ArrayBuffer); this.snaps++; this.bytes += (d as ArrayBuffer).byteLength; }
      else { const m = JSON.parse(d.toString()) as ServerMsg; this.log.push(m); if (m.t === 'room') { if (m.phase === 'loading' && this.room?.phase !== 'loading') this.send({ t: 'loaded' }); this.room = m; } if (m.t === 'welcome') this.token = m.token; }
      this.ping();
    });
    this.ws.on('close', code => { this.closed = code; this.ping(); }); this.ws.on('error', () => {});
  }
  private ping() { const w = this.wake; this.wake = []; for (const f of w) f(); }
  send(m: object) { this.ws.send(JSON.stringify(m)); }
  async until<T>(f: () => T, what: string, ms = 8000): Promise<NonNullable<T>> {
    const end = performance.now() + ms;
    for (;;) { const v = f(); if (v) return v; const left = end - performance.now(); if (left <= 0) throw new Error(`timed out waiting for ${what}`); await new Promise<void>(ok => { const t = setTimeout(ok, left); this.wake.push(() => { clearTimeout(t); ok(); }); }); }
  }
  get me() { return this.room!.players.find(p => p.id === this.room!.you)!; }
  denied() { return this.until(() => this.log.find(m => m.t === 'denied'), 'denial') as Promise<Extract<ServerMsg, { t: 'denied' }>>; }
}
const join2 = async (h: H) => { const a = new Bot(h, { name: 'Ann' }); await a.until(() => a.room, 'room'); const b = new Bot(h, { name: 'Ben' }); await b.until(() => b.room, 'room'); return [a, b] as const; };
const startMatch = async (a: Bot, ...rest: Bot[]) => { for (const b of rest) b.send({ t: 'set', ready: true }); await a.until(() => a.room!.players.every(p => p.host || p.ready), 'ready'); a.send({ t: 'start', sandbox: false }); for (const b of [a, ...rest]) await b.until(() => b.snap, 'snapshot'); };
const http = (port: number, path: string, headers = {}) => new Promise<{ status: number; body: string; csp: string }>((ok, no) => get({ host: '127.0.0.1', port, path, headers }, r => { let body = ''; r.on('data', d => (body += d)); r.on('end', () => ok({ status: r.statusCode!, body, csp: String(r.headers['content-security-policy']) })); }).on('error', no));

test('only home-network addresses count as LAN', () => {
  for (const ip of ['10.0.0.1', '172.16.0.1', '172.31.9.9', '192.168.1.5']) assert.ok(isPrivate(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '172.15.0.1', '192.169.0.1', '100.64.0.1', '169.254.1.1', '2001:db8::1', '::1', '999.1.1.1']) assert.ok(!isPrivate(ip), ip);
  const lan = { ip: '192.168.1.10', bits: 24 }; assert.ok(inSubnet('192.168.1.250', lan)); assert.ok(!inSubnet('192.168.2.1', lan)); assert.ok(!inSubnet('203.0.113.9', lan)); assert.ok(!inSubnet('::1', lan));
  const nic = (address: string, n = 24) => ({ address, family: 'IPv4' as const, internal: false, netmask: '', mac: '', cidr: `${address}/${n}` });
  assert.deepEqual(lanAddresses({ 'vEthernet (WSL)': [nic('172.20.0.1', 20)], Public: [nic('203.0.113.4')], 'Wi-Fi': [nic('192.168.1.10')] }).map(a => a.ip), ['192.168.1.10', '172.20.0.1']);
});
test('web server: strict headers, known files only, right address only', async () => {
  const h = await host(); const ok = await http(h.port, '/'); assert.equal(ok.status, 200); assert.equal(ok.body, 'page'); assert.match(ok.csp, /default-src 'none'/);
  for (const p of ['/secret.env', '/../package.json', '/%2e%2e/package.json', '/..\\package.json']) assert.equal((await http(h.port, p)).status, 404, p);
  assert.equal((await http(h.port, '/', { host: `evil.example:${h.port}` })).status, 421); await h.close();
});
test('devices outside the subnet are cut off', async () => {
  const room = new Room(FAST), web = await startWeb({ ip: '127.0.0.1', bits: 32, port: 0, dist, onSocket: (ws, ip) => room.connect(ws, ip) }); open.push({ stop: () => {}, close: web.close });
  assert.equal((await http(web.port, '/')).status, 200);
  await assert.rejects(new Promise((ok, no) => get({ host: '127.0.0.1', port: web.port, path: '/', localAddress: '127.0.0.2' }, ok).on('error', no)));
});
test('other websites cannot open a game connection', async () => { const h = await host(); const b = new Bot(h, {}, 'http://evil.example'); await b.until(() => b.closed, 'refusal'); assert.equal(b.room, null); await h.close(); });
test('joining needs only a name; a locked room refuses', async () => {
  const h = await host(), a = new Bot(h, { name: 'Ann' }); await a.until(() => a.room, 'room'); const n = new Bot(h, { name: '' }); await n.denied(); const b = new Bot(h, { name: 'Ben' }); await b.until(() => b.room, 'joined');
  a.send({ t: 'cfg', locked: true }); await a.until(() => a.room!.locked, 'lock'); const c = new Bot(h, { name: 'Cat' }); assert.match((await c.denied()).why, /locked/); await h.close();
});
test('whoever joins first is the host, and stays it through a refresh', async () => {
  const h = await host(), [a, b] = await join2(h); assert.ok(a.me.host); assert.ok(!b.me.host); a.ws.terminate(); await b.until(() => !b.room!.players[0].connected, 'drop'); assert.ok(b.room!.players[0].host, 'the place is held, and the role with it');
  const back = new Bot(h, { token: a.token }); await back.until(() => back.room, 'back'); assert.ok(back.me.host); assert.ok(!b.me.host); await h.close();
});
test('the host can hand the role to somebody else, and only the host can', async () => {
  const h = await host(), [a, b] = await join2(h), c = new Bot(h, { name: 'Cat' }); await c.until(() => c.room, 'room'); const hosts = (x: Bot) => x.room!.players.filter(p => p.host).map(p => p.name), told = (x: Bot, r: RegExp) => x.log.some(m => m.t === 'note' && r.test(m.text));
  b.send({ t: 'host', id: b.me.id }); await b.until(() => told(b, /Only the host/), 'refusal'); assert.deepEqual(hosts(b), ['Ann']);
  a.send({ t: 'host', id: 999 }); a.send({ t: 'host', id: b.me.id }); await a.until(() => hosts(a)[0] === 'Ben', 'hand-over'); await c.until(() => told(c, /Ben is now the host/), 'the announcement'); assert.deepEqual(hosts(c), ['Ben']);
  a.send({ t: 'cfg', tickets: 150 }); await a.until(() => told(a, /Only the host/), 'the old host has no say'); b.send({ t: 'cfg', tickets: 500 }); await c.until(() => c.room!.tickets === 500, 'the new host has');
  c.ws.terminate(); await b.until(() => !b.room!.players[2].connected, 'drop'); b.send({ t: 'host', id: b.room!.players[2].id }); await b.until(() => told(b, /not connected/), 'nobody absent'); assert.deepEqual(hosts(b), ['Ben']); await h.close();
});
test('when the host leaves, whoever has been here longest and is connected takes over', async () => {
  const h = await host(), [a, b] = await join2(h), c = new Bot(h, { name: 'Cat' }); await c.until(() => c.room, 'room'); b.ws.terminate(); await c.until(() => !c.room!.players[1].connected, 'drop');
  a.send({ t: 'leave' }); await c.until(() => c.me.host, 'the next host'); assert.equal(c.room!.players.filter(p => p.host).length, 1); const back = new Bot(h, { token: b.token }); await back.until(() => back.room, 'back'); assert.ok(!back.me.host); await h.close();
});
test('if the host leaves at the results, the next one can take everyone back to the lobby', async () => {
  const h = await host(), [a, b] = await join2(h); await startMatch(a, b); a.send({ t: 'end' }); await b.until(() => b.room!.phase === 'results', 'results'); a.send({ t: 'leave' }); await b.until(() => b.me.host, 'the next host');
  b.send({ t: 'lobby' }); await b.until(() => b.room!.phase === 'lobby', 'lobby'); await h.close();
});
test('an empty room opens again, and the next to join is the host', async () => {
  const h = await host(), a = new Bot(h, { name: 'Ann' }); await a.until(() => a.room, 'room'); a.send({ t: 'cfg', locked: true }); await a.until(() => a.room!.locked, 'lock'); a.send({ t: 'leave' }); await a.until(() => a.closed, 'left');
  const b = new Bot(h, { name: 'Ben' }); await b.until(() => b.room, 'joined'); assert.ok(b.me.host); assert.ok(!b.room!.locked); await h.close();
});
test('lobby: one commander a side, unique names and colors, host-only controls', async () => {
  const h = await host(), [a, b] = await join2(h); assert.equal(a.me.role, 'commander'); assert.ok(a.me.host); assert.equal(b.me.role, 'officer'); assert.notEqual(a.me.color, b.me.color);
  b.send({ t: 'set', role: 'commander' }); await b.until(() => b.log.some(m => m.t === 'note' && /commander/.test(m.text)), 'refusal'); assert.equal(b.me.role, 'officer');
  b.send({ t: 'set', color: a.me.color, name: 'ann' }); await b.until(() => b.me.name === 'ann (2)', 'renamed'); assert.notEqual(a.me.color, b.me.color);
  b.send({ t: 'set', team: 1, role: 'commander' }); await b.until(() => b.me.role === 'commander' && b.me.team === 1, 'other side');
  b.send({ t: 'kick', id: a.me.id }); b.send({ t: 'start', sandbox: false }); await b.until(() => b.log.filter(m => m.t === 'note' && /host/.test(m.text)).length === 2, 'refusals');
  a.send({ t: 'start', sandbox: false }); await a.until(() => a.log.some(m => m.t === 'note' && /Waiting for ann/.test(m.text)), 'not ready'); assert.equal(h.room.phase, 'lobby');
  a.send({ t: 'cfg', locked: true }); await a.until(() => a.room!.locked, 'locked'); const c = new Bot(h, {}); assert.match((await c.denied()).why, /locked/);
  a.send({ t: 'kick', id: b.me.id }); await b.until(() => b.closed, 'kick'); assert.equal(b.closed, CLOSE.KICKED); await h.close();
});
test('the host picks a generated map by its seed and options; everyone is told which one it became', async () => {
  const h = await host(), [a, b] = await join2(h), options = { ...ANY_MAP, homes: 'town', water: 'streams', size: 'small' } as const, bad = Array.from({ length: 60 }, (_, i) => i + 1).find(s => flaw(generate(s, options)))!, good = goodSeed(bad, options); assert.equal(a.room!.seed, 0); a.send({ t: 'cfg', map: 'generated' }); await b.until(() => b.room!.map === 'generated' && b.room!.seed > 0, 'a seed of its own');
  assert.deepEqual(b.room!.options, ANY_MAP); b.send({ t: 'cfg', options }); a.send({ t: 'cfg', options: { size: 'huge' } } as never); a.send({ t: 'cfg', options }); await b.until(() => b.room!.options.homes === 'town', 'the options'); assert.deepEqual(b.room!.options, options);
  a.send({ t: 'cfg', seed: bad }); await b.until(() => b.room!.seed === good, 'the next good seed'); await a.until(() => a.log.some(m => m.t === 'note' && m.text.includes(`Seed ${bad} makes no good map`)), 'the reason'); b.send({ t: 'cfg', seed: 5 }); a.send({ t: 'cfg', seed: 0 }); a.send({ t: 'cfg', seed: 1.5 }); a.send({ t: 'cfg', tickets: 150 }); await b.until(() => b.room!.tickets === 150, 'the next setting'); assert.equal(b.room!.seed, good, 'a guest and nonsense change nothing');
  await startMatch(a, b); const M = h.room.game!.world.map; assert.equal(M.name, `Generated ${good}`); assert.equal(JSON.stringify(M), JSON.stringify(generate(good, options))); await h.close();
});
test('the room holds eight', async () => { const h = await host(); const bots = Array.from({ length: 8 }, () => new Bot(h, {})); for (const b of bots) await b.until(() => b.room, 'room'); assert.equal(new Set(bots.map(b => b.me.color)).size, 8); const n = new Bot(h, {}); assert.match((await n.denied()).why, /full/); await h.close(); });
test('a match: the officer walks, the commander gives orders, and neither can do the other\'s job', async () => {
  const h = await host(), [a, b] = await join2(h); await startMatch(a, b); assert.equal(a.snap!.head.view, 'cmd'); assert.equal(b.snap!.head.view, 'field');
  const x = b.snap!.head.me!.c.x, walk = setInterval(() => b.send({ t: 'in', rt: b.snap!.head.T, c: [0, 1].map(() => [b.seq++, BTN.FWD, Math.PI / 2, 0]) }), 33); await b.until(() => b.snap!.head.me!.c.x > x + 2, 'walking'); clearInterval(walk);
  const sq = (await a.until(() => a.snap!.head.slow?.cmd?.squads[0], 'squads')).id; b.send({ t: 'order', ids: [sq], k: 'move', x: 0, z: 0, target: 0, q: false }); b.send({ t: 'build', type: 'hmg' }); b.send({ t: 'view' }); b.send({ t: 'debug', k: 'mp' });
  a.send({ t: 'order', ids: [sq], k: 'move', x: -40, z: 10, target: 0, q: false }); a.send({ t: 'build', type: 'jeep' });
  const cmd = await a.until(() => { const c = a.snap!.head.slow?.cmd; return c?.queue.length && c.squads[0].o === 'move' ? c : null; }, 'order'); assert.deepEqual(cmd.queue, ['jeep']); assert.ok(cmd.squads[0].path.at(-2)! < -35); assert.equal(b.snap!.head.view, 'field'); await h.close();
});
test('an officer pings what the binoculars see, for the commander only', async () => {
  const h = await host(), [a, b] = await join2(h); await startMatch(a, b); const me = [...h.room.game!.players.values()].find(p => p.id === b.me.id)!, g = h.room.game!, x = me.ent!.x + 100, marks = (q: typeof a) => q.snap!.head.slow?.cmd?.spots ?? [];
  b.send({ t: 'mark', x, z: 5, c: 'red' }); const n = b.snaps; await b.until(() => b.snaps > n + 8, 'time to arrive'); assert.equal(g.teams[0].spots.size, 0, 'not without binoculars');
  me.c.wpn = 'binoc'; b.send({ t: 'mark', x: me.ent!.x + 300, z: 5, c: 'red' }); b.send({ t: 'mark', x, z: 5, c: 'red' }); const s = await a.until(() => marks(a)[0], 'ping'); assert.equal(s.id, b.me.id); assert.ok(Math.abs(s.x - x) < 0.1); assert.deepEqual(g.teams[0].pings, {}, 'the commander\'s own ping is left alone');
  assert.equal(b.snap!.head.slow?.cmd ?? null, null); g.teams[0].spots.get(b.me.id + 'red')!.until = g.t; await a.until(() => a.snap!.head.slow && !marks(a).length, 'ping fades'); await h.close();
});
test('refreshing mid-match gets your place back; the squad carries on; a second tab takes over cleanly', async () => {
  const h = await host(), [a, b] = await join2(h); await startMatch(a, b); const id = b.me.id, token = b.token;
  b.ws.terminate(); await a.until(() => !a.room!.players.find(p => p.id === id)!.connected, 'drop'); const n = a.snaps; await a.until(() => a.snaps > n + 5, 'match still running');
  const c = new Bot(h, { token }); await c.until(() => c.snap?.head.me, 'back'); assert.equal(c.me.id, id); assert.equal(c.room!.phase, 'playing');
  const d = new Bot(h, { token, takeover: false }); await d.denied(); const e = new Bot(h, { token }); await c.until(() => c.closed, 'replaced'); assert.equal(c.closed, CLOSE.REPLACED); await e.until(() => e.snap, 'takeover'); await h.close();
});
test('the match waits for a dropped host, then carries on without them', async () => {
  const h = await host({ holdMs: 600 }), [a, b] = await join2(h); await startMatch(a, b); a.ws.terminate(); await b.until(() => b.room!.paused === 'hostgone', 'pause'); const t = h.room.game!.t; await b.until(() => b.room!.players.length === 1 && !b.room!.paused, 'resume'); assert.ok(b.me.host, 'somebody can still pause or end it');
  assert.ok(t > 0 && h.room.game); assert.ok(h.room.game!.teams[0].ai, 'the computer commands now'); const T = h.room.game!.t; await b.until(() => h.room.game!.t > T, 'running'); await h.close();
});
test('a dropped commander is covered by the computer until they return', async () => {
  const h = await host({ standInMs: 150 }), [a, b] = await join2(h); a.send({ t: 'set', role: 'officer' }); await b.until(() => b.room!.players.every(p => p.role !== 'commander'), 'free role'); b.send({ t: 'set', role: 'commander' }); await b.until(() => b.me.role === 'commander', 'role'); await startMatch(a, b);
  const g = h.room.game!, token = b.token; assert.ok(!g.teams[0].ai); b.ws.terminate(); await a.until(() => g.teams[0].ai, 'stand-in'); assert.equal(a.room!.paused, ''); const c = new Bot(h, { token }); await c.until(() => c.snap, 'return'); assert.equal(c.snap!.head.view, 'cmd'); assert.ok(!g.teams[0].ai, 'back in command'); await h.close();
});
test('pause, end and return to the same lobby', async () => {
  const h = await host(), [a, b] = await join2(h); await startMatch(a, b); a.send({ t: 'pause', on: true }); await b.until(() => b.room!.paused === 'host', 'pause'); const t = h.room.game!.t; const n = b.snaps; await b.until(() => b.snaps > n + 3, 'snapshots while paused'); assert.equal(h.room.game!.t, t);
  a.send({ t: 'pause', on: false }); await b.until(() => !b.room!.paused, 'resume'); h.room.game!.teams[1].tickets = 0.0001; h.room.game!.points[2].own = 0; await b.until(() => b.room!.phase === 'results', 'results'); assert.equal(b.room!.results!.winner, 0); assert.equal(b.room!.results!.rows.length, 2);
  a.send({ t: 'lobby' }); await b.until(() => b.room!.phase === 'lobby', 'lobby'); assert.equal(b.room!.players.length, 2); assert.ok(!b.me.ready); await startMatch(a, b); await h.close();
});
test('rubbish and floods are survived', async () => {
  const h = await host(), [a, b] = await join2(h); await startMatch(a, b); const bad = new Bot(h, null); await bad.until(() => bad.ws.readyState === 1, 'open');
  for (let i = 0; i < 40 && bad.ws.readyState === 1; i++) bad.ws.send('{"t":"in","c":[[null]]}'); await bad.until(() => bad.closed, 'cut off'); assert.equal(bad.closed, CLOSE.BAD);
  const big = new Bot(h, {}); await big.until(() => big.room, 'joined'); big.ws.send('x'.repeat(10_000)); await big.until(() => big.closed, 'oversize'); const flood = new Bot(h, {}); await flood.until(() => flood.room, 'joined');
  for (let i = 0; i < 1000; i++) flood.send({ t: 'ping', n: i }); await flood.until(() => flood.closed, 'flood'); assert.equal(flood.closed, CLOSE.BAD); const n = a.snaps; await a.until(() => a.snaps > n + 5, 'others unaffected'); await h.close();
});
test('eight players at once stay on schedule', async t => {
  const h = await host(); const a = new Bot(h, { name: 'Host' }); await a.until(() => a.room, 'room'); const rest = Array.from({ length: 7 }, () => new Bot(h, {})); for (const b of rest) await b.until(() => b.room, 'room'); await startMatch(a, ...rest);
  const g = h.room.game!; for (const T of [0, 1] as const) for (let i = 0; i < 7; i++) g.spawnSquad(T, 'rifle', T ? 18 : -18, i * 8 - 24);
  const go = setInterval(() => { for (const b of rest) b.send({ t: 'in', rt: b.snap!.head.T, c: [0, 1].map(() => [b.seq++, BTN.FWD, b.seq / 50, 0]) }); }, 33), t0 = performance.now(), g0 = g.t, s0 = rest[0].snaps, b0 = rest[0].bytes; await rest[0].until(() => rest[0].snaps >= s0 + 80, '80 snapshots'); clearInterval(go);
  const real = (performance.now() - t0) / 1000, rate = 80 / real; t.diagnostic(`${rate.toFixed(1)} snapshots/s, ${((rest[0].bytes - b0) / real / 1024).toFixed(0)} KB/s per player, game clock ran at ${((g.t - g0) / real * 100).toFixed(0)} %`); assert.ok(rate > 17 && rate < 22, `rate ${rate}`); assert.ok(Math.abs((g.t - g0) / real - 1) < 0.05); await h.close();
});
test('the performance log covers a real match without naming anybody', async () => {
  const perf = new PerfLog({ dir: join(dist, 'logs'), windowMs: 400 }), h = await host({ perf }), [a, b] = await join2(h); await startMatch(a, b); for (let i = 0; i < 5; i++) b.send({ t: 'perf', view: 'field', parts: { js: [9, 9, 1, 1, 1, 1] }, gpu: 1, calls: 1, tris: 1, heapMB: 1, ping: 1 });
  const n = b.snaps; await b.until(() => b.snaps > n + 25, 'snapshots'); await h.close(); await perf.close(); const raw = readFileSync(perf.file, 'utf8'), lines = parseLog(raw), w = lines.filter(l => l.k === 'window').filter(l => l.phase === 'playing').at(-1)!;
  assert.ok(!/Ann|Ben|127\.0/.test(raw)); assert.equal(lines.filter(l => l.k === 'client').length, 1); assert.deepEqual(w.net.map(p => p.role).sort(), ['commander', 'officer']); for (const p of w.net) assert.ok(p.snaps > 3 && p.bytes > p.ents && p.ents > 0); for (const k of ['tick', 'soldiers', 'view cmd', 'view field', 'encode', 'send']) assert.ok(w.parts[k]?.[0] > 0, k); assert.ok(w.parts.tick[0] > 8 && w.parts.tick[0] < 18, `${w.parts.tick[0]} ticks in 0.4 s`);
});
test('unit stats: only the host, only with cheats, told to everyone, and back to normal without them', async () => {
  const h = await host(), [a, b] = await join2(h), dmg = () => statNow('weapons.rifle.dmg.bullet'), was = dmg(), set = (x: Bot) => { const m = x.log.findLast(y => y.t === 'tuning'); return m?.t === 'tuning' ? m.set : null; }, notes = (x: Bot) => x.log.flatMap(m => (m.t === 'note' ? [m.text] : []));
  const tune = (x: Bot, path: string, v: unknown) => x.send({ t: 'tune', path, v }); assert.deepEqual(set(a), {});
  tune(a, 'weapons.rifle.dmg.bullet', 55); await a.until(() => notes(a).some(t => /Turn on cheats/.test(t)), 'refusal without cheats'); assert.equal(dmg(), was);
  a.send({ t: 'cfg', cheats: true }); tune(b, 'weapons.rifle.dmg.bullet', 55); await b.until(() => notes(b).some(t => /Only the host/.test(t)), 'refusal for a guest'); assert.equal(dmg(), was);
  tune(a, 'weapons.rifle.dmg.bullet', 55); for (const x of [a, b]) { await x.until(() => set(x)?.['weapons.rifle.dmg.bullet'] === 55, 'the change'); await x.until(() => x.room!.tuned === 1 && notes(x).some(t => t.includes('Rifle, Bullet damage: 40 → 55')), 'the announcement'); } assert.equal(dmg(), 55);
  await startMatch(a, b); tune(a, 'units.rifle.hp', 1e9); await b.until(() => set(b)?.['units.rifle.hp'] === 10000, 'a change during the match, within limits'); const m = h.room.game!.squadsOf(1)[0].men[0]; assert.equal(m.maxhp, 10000); assert.equal(m.hp, 10000);
  const c = new Bot(h, { token: b.token }); await c.until(() => set(c)?.['weapons.rifle.dmg.bullet'] === 55, 'the values on reconnecting');
  tune(a, 'weapons.rifle.dmg.bullet', null); await c.until(() => set(c) && !('weapons.rifle.dmg.bullet' in set(c)!), 'one value put back'); assert.equal(dmg(), was); tune(a, '', null); await c.until(() => c.room!.tuned === 0, 'all put back'); assert.equal(m.maxhp, 100);
  tune(a, 'weapons.rifle.dmg.bullet', 60); await c.until(() => c.room!.tuned === 1, 'a change'); a.send({ t: 'end' }); await a.until(() => a.room!.phase === 'results', 'results'); a.send({ t: 'lobby' }); await a.until(() => a.room!.phase === 'lobby', 'lobby'); assert.equal(dmg(), 60);
  a.send({ t: 'cfg', cheats: false }); await c.until(() => c.room!.tuned === 0 && !Object.keys(set(c)!).length, 'no cheats, no changes'); assert.equal(dmg(), was); await h.close();
});

// ---------- before there is a seat, and what the log says about the lobby ----------
test('a page waiting on the join form keeps its connection; one that never says hello is cut off', async () => {
  const h = await host({ idleMs: 100 }), form = new Bot(h, { name: '' }), silent = new Bot(h, null); await form.denied(); form.send({ t: 'ping', n: 7 });
  await form.until(() => form.log.some(m => m.t === 'pong' && m.n === 7), 'an answer without a seat', 2000); await silent.until(() => silent.closed, 'the silent one cut off'); await new Promise(ok => setTimeout(ok, 2700));
  assert.equal(form.closed, 0); form.send({ t: 'hello', v: PROTOCOL, name: 'Ann', token: '', takeover: false }); await form.until(() => form.room, 'joining on the same connection'); assert.ok(form.me.host); await h.close();
});
test('the log tells the story of the lobby, without names or addresses', async () => {
  const perf = new PerfLog({ dir: join(dist, 'lobbylogs') }), h = await host({ perf, self: '127.0.0.1', holdMs: 400 }), [a, b] = await join2(h);
  const lost = new Bot(h, { token: 'f'.repeat(32), name: '' }); await lost.denied(); const token = a.token; a.ws.terminate(); await b.until(() => !b.room!.players[0].connected, 'drop');
  const back = new Bot(h, { token, name: '' }); await back.until(() => back.room, 'return'); assert.ok(back.me.host); back.send({ t: 'host', id: b.me.id }); await b.until(() => b.me.host, 'hand-over');
  await startMatch(b, back); b.ws.terminate(); await back.until(() => back.me.host, 'timing out'); await h.close(); await perf.close();
  const raw = readFileSync(perf.file, 'utf8'), log = parseLog(raw).filter(l => l.k === 'room'), of = (what: string) => log.filter(l => l.what === what);
  assert.deepEqual(log.slice(0, 3).map(l => [l.what, l.id]), [['opened', undefined], ['joined', 1], ['joined', 2]]); assert.equal(log[0].map, 'crossroads');
  assert.deepEqual(of('joined').map(l => [l.host, l.samePC]), [[true, true], [false, true]]); assert.equal(of('refused')[0].why, 'place gone');
  assert.deepEqual(of('dropped').map(l => [l.id, l.code]), [[1, 1006], [2, 1006]]); assert.equal(of('returned')[0].id, 1); assert.equal(typeof of('returned')[0].away, 'number');
  assert.deepEqual(of('host').map(l => [l.id, l.from]), [[2, 1], [1, 2]]); assert.deepEqual(of('left').map(l => [l.id, l.why]), [[2, 'Timed out']]);
  assert.deepEqual(of('phase').map(l => l.phase).slice(0, 3), ['loading', 'countdown', 'playing']); assert.deepEqual(of('loaded').map(l => l.id).sort(), [1, 2]); assert.ok(of('loaded').every(l => typeof l.ms === 'number'));
  assert.ok(!/Ann|Ben|127\.0\.0\.1/.test(raw)); assert.ok(!raw.includes(token)); assert.match(report(parseLog(raw)), /player 1 joined, host, on the server's PC[\s\S]*player 2 is the host now, after player 1/);
});
