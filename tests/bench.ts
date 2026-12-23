// How fast one game window draws, in the same scenes every time, and whether units still look the same.
//   npm run bench -- before                    measure, and save pictures of every unit
//   npm run bench -- after --against before    the same, then compare the two
//   add --map bertas for another map than Crossroads, or --map generated --seed 12
//   on a generated map, add --want homes=town,size=large for the host's options; the scenes are then set in the middle of its biggest place, as --town does on the other maps
//   add --screen to keep to the screen's refresh rate, as players see it (no pictures)
// Results go to tests/shots/bench/. Close other programs first: they share the graphics chip.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import type { SquadType, Team } from '../shared/defs.ts';
import { ANY_MAP } from '../shared/gen/options.ts';
import { Room } from '../server/room.ts';
import { startWeb } from '../server/web.ts';

interface Result { scene: string; fps: number; mid: number; p95: number; worst: number; render: number; calls: number; maxCalls: number; ktris: number }
const args = process.argv.slice(2), label = args[0] && !args[0].startsWith('--') ? args[0] : 'latest', against = args.includes('--against') ? args[args.indexOf('--against') + 1] : '';
const screen = args.includes('--screen'), out = join(import.meta.dirname, 'shots/bench'); mkdirSync(out, { recursive: true });
const room = new Room({ countdownMs: 100 }), web = await startWeb({ ip: '127.0.0.1', bits: 8, port: 0, dist: join(import.meta.dirname, '../dist'), onSocket: (ws, ip) => room.connect(ws, ip) }); room.start();
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', ...(screen ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])] }), errors: string[] = [];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(p: Page, f: string, ms = 40000) { for (const end = Date.now() + ms; ; await sleep(30)) { if (await p.evaluate(f).catch(() => false)) return; if (Date.now() > end) throw new Error(`timed out waiting for ${f}`); } }

/** watches the running game draw, without a screen's refresh rate holding it back */
async function measure(p: Page, scene: string, ms: number): Promise<Result> {
  const r = await p.evaluate(`new Promise(ok => { const st = __sc.match.stage, info = st.renderer.info.render, gaps = [], cpu = [], calls = [], tris = [], own = st.render; st.render = f => { const t = performance.now(); own.call(st, f); cpu.push(performance.now() - t); calls.push(info.calls); tris.push(info.triangles); };
    const t0 = performance.now(); let last = t0; const tick = () => { const n = performance.now(); gaps.push(n - last); last = n; if (n - t0 < ${ms}) requestAnimationFrame(tick); else { delete st.render; ok({ gaps, cpu, calls, tris }); } }; requestAnimationFrame(tick); })`) as Record<'gaps' | 'cpu' | 'calls' | 'tris', number[]>;
  const at = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))], mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return { scene, fps: 1000 / mean(r.gaps), mid: at(r.gaps, 0.5), p95: at(r.gaps, 0.95), worst: at(r.gaps, 1), render: mean(r.cpu), calls: mean(r.calls), maxCalls: at(r.calls, 1), ktris: mean(r.tris) / 1000 };
}

/** every kind of unit in every pose, on a frozen scene */
const GALLERY = `(() => {
  const m = __sc.match, st = m.stage, sc = st.scenery, fx = st.fx; m.alive = false; st.units.clear(); fx.clear(); fx.fires = []; fx.update(0, false); fx.waypoints([]); fx.box.visible = false; sc.setFog(null); sc.clock.value = 0;
  const ents = []; let id = 1; const put = (o, col, row) => ents.push({ id: id++, sq: 0, x: -150 + col * 1.6, z: -8 + row * 2.4, yaw: 0.5, tyaw: 0.9, hp: 1, color: 255, w: 'rifle', team: 0, alive: true, moving: false, officer: false, up: false, player: false, ...o });
  for (const team of [0, 1]) { ['grenade', 'rifle', 'ssmg', 'revolver', 'hmg', 'mortar', 'sniper', 'bazooka', 'binoc'].forEach((w, i) => { [{}, { moving: true }, { up: true }, { alive: false }].forEach((s, k) => put({ w, team, ...s }, i * 2 + team * 17, k)); });
    for (let c = 0; c < 8; c++) { put({ team, officer: true, player: true, color: c, w: 'revolver' }, c * 2 + team * 17, 4); put({ team, color: c, sq: c % 2 }, c * 2 + team * 17, 5); }
    ['jeepmg', 'cannon'].forEach((w, i) => [true, false].forEach((alive, k) => put({ w, team, alive }, (i * 2 + k) * 4 + team * 17, 7.5))); }
  const shots = [], snap = field => { for (let i = 0; i < 6; i++) st.units.sync(ents, { field, hideId: 0, driveId: 0, steer: 0, selected: q => q === 1, dt: 0.05 }); sc.update(0, field); sc.clouds.forEach(c => { c.visible = false; }); st.gun.visible = false; st.render(field); shots.push(st.renderer.domElement.toDataURL()); };
  Object.assign(st.cam, { x: -124, z: 0, h: 34, y: m.world.ground(-124, 0) }); for (let i = 0; i < 60; i++) st.poseRts(); snap(false); st.units.clear();
  for (const x of [-138, -111]) { st.fps.position.set(x, m.world.ground(x, -2) + 4.5, 20); st.fps.rotation.set(-0.17, 0, 0); st.fps.fov = 60; st.fps.updateProjectionMatrix(); st.fps.updateMatrixWorld(); snap(true); }
  return shots; })()`;
const DIFF = `async ([a, b]) => { const px = async u => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; }; const A = await px(a), B = await px(b); let n = 0, max = 0; for (let i = 0; i < A.length; i += 4) { const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2])); if (d > 8) n++; max = Math.max(max, d); } return { share: n / (A.length / 4), max }; }`;

try {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 860 } })).newPage(); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(`http://127.0.0.1:${web.port}/#host=${room.hostKey}`); await p.waitForSelector('#join:not([hidden])'); await p.fill('#name', 'Bench'); await p.click('#joinform button'); await p.waitForSelector('#lobby:not([hidden])'); const map = args.includes('--map') ? args[args.indexOf('--map') + 1] : 'crossroads'; await p.selectOption('select:has(option[value=bertas])', map); await until(p, `__sc.room.map === '${map}'`); if (args.includes('--want')) { const want = { ...ANY_MAP, ...Object.fromEntries(args[args.indexOf('--want') + 1].split(',').map(v => v.split('='))) }; await p.evaluate(`__sc.net.send({ t: 'cfg', options: ${JSON.stringify(want)} })`); await until(p, `JSON.stringify(__sc.room.options) === '${JSON.stringify(want)}'`); } if (args.includes('--seed')) { const seed = args[args.indexOf('--seed') + 1]; await p.evaluate(`__sc.net.send({ t: 'cfg', seed: ${Number(seed)} })`); await until(p, `__sc.room.seed === ${Number(seed)}`); } await p.click('#go button:text("Debug sandbox"):not([disabled])');
  await until(p, '__sc.room?.phase === "playing" && __sc.match?.view === "cmd"');
  const g = room.game!, me = [...g.players.values()][0], all: Result[] = []; g.freezeAI = true; const M = g.world.map, close = (q: { x: number; z: number }) => M.houses.filter(h => Math.abs(h[0] - q.x) < 60 && Math.abs(h[1] - q.z) < 60).length, hub = map === 'generated' || args.includes('--town') ? [...M.points].sort((a, b) => close(b) - close(a))[0] : null, ox = hub ? hub.x + 126 : 0, oz = hub?.z ?? 0; if (hub) console.log(`${M.name}: ${M.w} x ${M.h} m, ${M.houses.length} houses, ${g.world.obs.length} obstacles, ${close(hub)} houses around ${hub.name}`); const look = (x: number, z: number, h: number) => p.evaluate(`Object.assign(__sc.match.stage.cam, { x: ${x}, z: ${z}, h: ${h} })`);
  await look(ox - 130, oz, 75); await sleep(1000); all.push(await measure(p, 'commander, quiet', 4000));
  // twelve squads a side, the most there can be, who cannot die, so that every run has the same number of men
  const army: SquadType[] = ['rifle', 'rifle', 'rifle', 'rifle', 'rifle', 'hmg', 'hmg', 'mortar', 'sniper', 'bazooka', 'jeep', 'tank'], tough = () => { for (const s of g.soldiers) if (s.alive) s.hp = s.maxhp = 1e7; };
  for (const t of [0, 1] as Team[]) army.forEach((k, i) => { const q = g.spawnSquad(t, k, ox + (t ? -108 : -146) + (i % 2) * 5, oz - 33 + i * 6); if (i < 3) g.order(q, 'amove', ox + (t ? -112 : -140), oz - 20 + i * 14); }); tough();
  const strike = async () => { g.teams[0].strikeCd = 0; g.teams[0].mp = 1000; g.dropSmoke(0, ox - 108, oz); const why = g.airstrike(0, ox - 108, oz, 0); if (why) throw new Error(why); while (g.strikes.length && g.strikes[0].t > 0.3) { tough(); await sleep(15); } };
  await until(p, '__sc.match.ents.length > 70'); await sleep(2500); all.push(await measure(p, 'commander, 24 squads fighting', 8000)); await strike(); all.push(await measure(p, 'commander, airstrike', 4000)); const men = g.soldiers.filter(s => s.alive && !s.inactive).length;
  await p.keyboard.press('Tab'); await until(p, '__sc.match.view === "field"'); me.ent!.hp = me.ent!.maxhp = 1e9; me.ent!.x = me.c.x = ox - 156; me.ent!.z = me.c.z = oz; await until(p, `Math.abs(__sc.match.field.x - ${ox - 156}) < 0.5`); await sleep(2500); all.push(await measure(p, 'officer, 24 squads fighting', 8000)); await strike(); all.push(await measure(p, 'officer, airstrike', 4000));
  const chip = await p.evaluate('__sc.match.stage.chip()') as string, pics = screen || hub ? [] : await p.evaluate(GALLERY) as string[]; pics.forEach((u, i) => writeFileSync(join(out, `${label}-${i}.png`), Buffer.from(u.split(',')[1], 'base64'))); writeFileSync(join(out, `${label}.json`), JSON.stringify(all, null, 1));
  console.log(`${label}: ${men} men and vehicles, 1440x860, ${chip}`); const table = (rows: Result[]) => console.table(Object.fromEntries(rows.map(r => [r.scene, { fps: Math.round(r.fps), 'frame ms': +r.mid.toFixed(1), '95%': +r.p95.toFixed(1), worst: +r.worst.toFixed(1), 'render ms': +r.render.toFixed(2), draws: Math.round(r.calls), 'most draws': r.maxCalls, 'k triangles': Math.round(r.ktris) }]))); table(all);
  if (against) { console.log(`${against}, for comparison`); table(JSON.parse(readFileSync(join(out, `${against}.json`), 'utf8')) as Result[]); for (const [i, u] of pics.entries()) { const f = join(out, `${against}-${i}.png`); if (!existsSync(f)) continue; const d = await p.evaluate(`(${DIFF})(${JSON.stringify([`data:image/png;base64,${readFileSync(f).toString('base64')}`, u])})`) as { share: number; max: number }; console.log(`picture ${i}: ${(d.share * 100).toFixed(3)} % of pixels differ visibly, largest difference ${d.max} of 255`); } }
  if (errors.length) throw new Error(errors.join('\n'));
} catch (e) { console.error('FAIL ', (e as Error).message); process.exitCode = 1; }
finally { await b.close(); room.stop(); await web.close(); }
process.exit();
