// Reads a performance log and says what it means: is the server, the network, or a player's PC the limit, and what would help.
import type { Line, RoomLine } from './perf.ts';

type Of<K> = Extract<Line, { k: K }>;
/** the rules' parts, in the order they run */
const RULES = ['players', 'vision', 'squads', 'soldiers', 'combat', 'economy', 'ai', 'cleanup'], SEND = ['view cmd', 'view field', 'view spec', 'encode', 'send'];
const FIX: Record<string, string> = {
  players: 'player movement and shots: make sure clients are not sending more input than they should', vision: 'who sees whom: check fewer pairs (a grid of who is near whom), or look less often than 4 times a second', squads: 'squad orders and path finding: spread path searches over several ticks', soldiers: 'single soldiers (targets, firing, walking): have each look for targets less often',
  combat: 'shells, rockets and bombs: limit how many explode in one tick', economy: 'points and income: should be tiny, look for a bug', ai: 'the computer commander: run it in a worker thread', cleanup: 'position history for lag compensation: keep fewer or smaller records',
  'view cmd': 'what commanders are sent: work it out once per side', 'view field': 'what each officer can see: test each enemy every second snapshot', 'view spec': 'what spectators are sent: share one copy', encode: 'packing snapshots: send changes only, and events as binary', send: 'handing data to the network: send less',
};
const CLIENT_FIX: Record<string, string> = {
  render: 'handing the scene to the graphics chip: fewer separate objects (merge or instance them)', fog: 'working out the fog outline: do it less often, use fewer rays, or move it to a Web Worker', units: 'posing soldiers: animate far ones less often', scenery: 'flags and roofs', effects: 'explosions, smoke and tracers: cap how many live at once',
  labels: 'name and point labels: move fewer page elements', hud: 'panels and minimap: redraw less often', control: 'player input and prediction', interpolate: 'smoothing movement between snapshots', decode: 'unpacking snapshots: send less, or unpack in a Web Worker',
};
const f = (v: number, d = 1) => v.toFixed(d), kb = (b: number) => (b < 1e6 ? `${f(b / 1024, 0)} KB` : `${f(b / 2 ** 20)} MB`), max = (a: number[]) => a.reduce((m, v) => Math.max(m, v), 0);
/** joins the windows: totals add up; percentiles are averaged, weighted by how much each window holds */
function join(list: (number[] | undefined)[]) { let n = 0, total = 0, p50 = 0, p95 = 0, p99 = 0, top = 0; for (const s of list) if (s) { n += s[0]; total += s[1]; p50 += s[2] * s[0]; p95 += s[3] * s[0]; p99 += s[4] * s[0]; top = Math.max(top, s[5]); } const d = n || 1; return { n, total, avg: total / d, p50: p50 / d, p95: p95 / d, p99: p99 / d, max: top }; }
function table(head: string[], rows: string[][]) { const w = head.map((h, i) => Math.max(h.length, ...rows.map(r => r[i].length))); return [head, ...rows].map(r => `  ${r.map((c, i) => (i ? c.padStart(w[i]) : c.padEnd(w[i]))).join('  ')}`.trimEnd()); }

/** one thing that happened in the room, in words */
function told(l: RoomLine): string {
  const who = `player ${l.id}`, host = l.host ? ', host' : '', pc = l.samePC ? ', on the server\'s PC' : '', secs = (ms: unknown) => `${f(Number(ms) / 1000)} s`;
  switch (l.what) {
    case 'opened': return `the room opened, map ${l.map}`;
    case 'page': return `a page opened the join form${pc}`;
    case 'joined': return `${who} joined${host}${pc}`;
    case 'refused': return `a page was refused: ${l.why}${pc}`;
    case 'dropped': return `${who} lost connection${host} (code ${l.code}, ${l.phase})`;
    case 'returned': return `${who} came back${host}${pc}, ${l.tookOver ? 'from another tab or a connection that had not closed yet' : `after ${l.away} s`}`;
    case 'left': return `${who} left${host}: ${l.why}`;
    case 'host': return `${who} is the host now, after player ${l.from}`;
    case 'phase': return l.phase === 'loading' ? `loading: map ${l.map}${l.seed ? ` seed ${l.seed}` : ''}, ${l.players} players; the server needed ${secs(l.ms)}` : `${l.phase}`;
    case 'loaded': return `${who} had loaded after ${secs(l.ms)}`;
  }
}

export function parseLog(text: string): Line[] { return text.split('\n').flatMap(s => { try { return s ? [JSON.parse(s) as Line] : []; } catch { return []; /* the last line may be cut off */ } }); }

export function report(lines: Line[]): string {
  const of = <K extends Line['k']>(k: K) => lines.filter(l => l.k === k) as Of<K>[], out: string[] = [], say = (...s: string[]) => out.push(...s), title = (s: string) => say('', s, '-'.repeat(s.length));
  const start = of('start')[0], play = of('window').filter(w => w.phase === 'playing' && w.parts.tick), secs = play.reduce((a, w) => a + w.secs, 0), slow = of('slow'), clients = of('client'), loads = of('load');
  say('PERFORMANCE REPORT'); if (start) say(`  ${start.at}, ${start.cpu}, ${start.cores} threads, ${start.memGB} GB, Node ${start.node}`);
  const findings: string[] = [];

  if (!play.length) { say('', 'No match was played in this log, so there is nothing to judge yet.'); findings.push('Play a match, then run this again.'); }
  else {
    // ---------- server ----------
    const tick = join(play.map(w => w.parts.tick)), late = join(play.map(w => w.parts.late)), gc = join(play.map(w => w.gc)), lost = play.reduce((a, w) => a + w.lost, 0), busy = (w: Of<'window'>) => w.parts.tick[1] / w.secs / 10, worst = play.reduce((a, w) => (busy(w) > busy(a) ? w : a));
    title(`Server, ${f(secs / 60)} minutes of play`);
    say(`  Busy ${f(tick.total / secs / 10)} % of the time (worst ${f(worst.secs, 0)} s: ${f(busy(worst))} %). Over 100 % it could not keep up.`, `  One tick: typically ${f(tick.p50, 2)} ms, 99 in 100 under ${f(tick.p99)} ms, worst ${f(tick.max)} ms. The limit is 33 ms.`,
      `  Program: ${f(max(play.map(w => w.cpu)), 0)} % of one core at most, ${f(max(play.map(w => w.rssMB)), 0)} MB memory. Whole PC: ${f(play.reduce((a, w) => a + w.pc, 0) / play.length, 0)} % busy on average.`, `  Memory clean-ups: ${gc.n}, longest ${f(gc.max)} ms. Timer called late: longest ${f(late.max, 0)} ms. Game time dropped: ${f(lost)} s.`, '');
    const parts = [...new Set(play.flatMap(w => Object.keys(w.parts)))].filter(k => k !== 'tick' && k !== 'late').map(k => ({ k, s: join(play.map(w => w.parts[k])) })), known = [...RULES, ...SEND], main = parts.filter(p => known.includes(p.k)).sort((a, b) => b.s.total - a.s.total), other = parts.filter(p => !known.includes(p.k)).sort((a, b) => b.s.total - a.s.total);
    const row = (p: (typeof parts)[number], mark = '') => [mark + p.k, `${f(p.s.total / secs, 2)} ms`, `${f(p.s.total / tick.total * 100, 0)} %`, String(Math.round(p.s.n / secs)), `${f(p.s.p95, 2)} ms`, `${f(p.s.max)} ms`];
    say(...table(['What took the time', 'per second', 'of work', 'times/s', '95 in 100', 'worst'], [...main.map(p => row(p)), ...other.map(p => row(p, '+ '))]), '  Lines with + are counted inside other lines, or happen between ticks.');
    const c = (k: string) => max(play.map(w => w.counts[k] ?? 0)); say(`  Most at once: ${c('soldiers')} soldiers, ${c('squads')} squads, ${c('projectiles')} shells and rockets, ${c('broken')} broken walls. Sight checks: up to ${f(max(play.map(w => (w.counts.sights ?? 0) / w.secs)), 0)} a second.`);
    if (slow.length) { say('', `  Slow ticks written down: ${slow.length}. The worst:`); for (const s of [...slow].sort((a, b) => b.ms + b.late - a.ms - a.late).slice(0, 5)) say(`    at ${f(s.t, 0)} s: worked ${s.ms} ms, called ${s.late} ms late; ${Object.entries(s.parts).slice(0, 4).map(([k, v]) => `${k} ${v}`).join(', ') || 'no part stood out'}`); }
    const top = main[0], hot = top ? `Most of it is "${top.k}" (${f(top.s.total / tick.total * 100, 0)} %). To improve it, ${FIX[top.k]}.` : '';
    if (lost > 0.5 || busy(worst) > 70 || tick.p99 > 30) findings.push(late.max > 100 && busy(worst) < 30 ? 'SERVER: it dropped game time while doing little work itself. Something else on this PC (or sleep mode) held it up: close other programs or host on another PC.' : `SERVER: at its limit, change the structure. ${hot}`);
    else if (busy(worst) > 35 || tick.p99 > 16) findings.push(`SERVER: coping, but with little to spare. ${hot}`);
    else findings.push(`SERVER: fine, no structural change needed. At its busiest it used ${f(busy(worst))} % of its time, and 99 in 100 ticks took under ${f(tick.p99, 0)} of 33 ms. ${hot}`);
    if (gc.max > 20) findings.push(`SERVER: a memory clean-up stopped the game for ${f(gc.max, 0)} ms. Create fewer short-lived objects, starting with snapshots and position history.`);

    // ---------- network ----------
    title('Network'); const ids = [...new Set(play.flatMap(w => w.net.map(n => n.id)))], rows: string[][] = []; let sum = 0, bad = false;
    for (const id of ids) {
      const w = play.flatMap(w => w.net.filter(n => n.id === id).map(n => ({ ...n, secs: w.secs }))), T = w.reduce((a, n) => a + n.secs, 0), B = w.reduce((a, n) => a + n.bytes, 0), S = w.reduce((a, n) => a + n.snaps, 0), E = w.reduce((a, n) => a + n.ents, 0), skip = w.reduce((a, n) => a + n.skipped, 0), rtt = max(w.map(n => n.rtt)); sum += B / T;
      if (skip || rtt > 150) bad = true; rows.push([`player ${id} (${w[0].role})`, `${f(B / T / 1024)} KB/s`, f(S / T), `${f(B / (S || 1) / 1024)} KB`, `${f(E / (B || 1) * 100, 0)} %`, `${f(rtt, 0)} ms`, String(skip), kb(max(w.map(n => n.queued)))]);
    }
    say(...table(['Sent to', 'data', 'snapshots/s', 'each', 'units', 'worst round trip', 'skipped', 'most waiting'], rows), `  Together ${f(sum * 8 / 1e6, 2)} Mbit/s. "units" is the share spent on soldiers and vehicles; the rest is events and panels.`);
    findings.push(bad ? 'NETWORK: at least one connection had delays over 150 ms or had to skip snapshots. Move that player closer to the router or onto a cable; sending less helps only a little.' : sum * 8 / 1e6 > 15 ? 'NETWORK: heavy for Wi-Fi. Send only what changed since the last snapshot.' : 'NETWORK: fine, no change needed.');
  }

  // ---------- the room ----------
  const events = of('room'), shown = events.slice(-60); if (events.length) { title('Lobby'); if (shown.length < events.length) say(`  The last ${shown.length} of ${events.length} events; the file has the rest.`); say(...shown.map(l => `  ${f(l.t, 0).padStart(6)} s  ${told(l)}`)); }

  // ---------- what was loaded ----------
  title('Loading'); if (start) say(`  Server start: ${start.files.n} files, ${kb(start.files.bytes)}, read in ${f(start.files.ms, 0)} ms. Largest: ${start.files.largest.slice(0, 4).map(([p, b]) => `${p.split('/').pop()} ${kb(b)}`).join(', ')}.`);
  const web = of('window').reduce((a, w) => ({ n: a.n + w.http.n, bytes: a.bytes + w.http.bytes, ms: Math.max(a.ms, w.http.ms) }), { n: 0, bytes: 0, ms: 0 }); say(`  Sent to browsers: ${web.n} files, ${kb(web.bytes)}, slowest ${f(web.ms, 0)} ms.`);
  if (loads.length) say(...table(['Player', 'download', 'files', 'size', 'world', 'scene', 'graphics', 'total'], loads.map(l => [`player ${l.id}`, `${f(l.ms.download, 0)} ms`, String(l.files), l.kb ? `${f(l.kb, 0)} KB` : 'cached', `${f(l.ms.world, 0)} ms`, `${f(l.ms.scene, 0)} ms`, `${f(l.ms.warm, 0)} ms`, `${f(Object.values(l.ms).reduce((a, v) => a + v, 0) / 1000)} s`])));
  const longest = max(loads.map(l => Object.values(l.ms).reduce((a, v) => a + v, 0))); if (longest > 8000) findings.push(`LOADING: one player needed ${f(longest / 1000)} s. See the table for the slowest step.`);

  // ---------- browsers ----------
  title('Players\' browsers'); if (!clients.length) say('  No browser reported.');
  else {
    const rows: string[][] = [], verdicts: string[] = []; let judged = 0, jsBound = false, gpuBound = false;
    for (const id of [...new Set(clients.map(c => c.id))]) {
      for (const view of [...new Set(clients.filter(c => c.id === id).map(c => c.view))]) {
        const mine = clients.filter(c => c.id === id && c.view === view), J = (k: keyof (typeof mine)[number]['parts']) => join(mine.map(c => c.parts[k])), gap = J('gap'), js = J('js'); if (gap.n < 30) continue; judged++;
        const gpus = mine.map(c => c.gpu).filter(v => v >= 0), gpu = gpus.length ? gpus.reduce((a, v) => a + v, 0) / gpus.length : -1, fps = 1000 / gap.avg, info = loads.filter(l => l.id === id).at(-1), who = `player ${id} ${view === 'cmd' ? 'command' : view}`;
        const big = (Object.keys(CLIENT_FIX) as (keyof (typeof mine)[number]['parts'])[]).map(k => ({ k, ms: J(k).total / js.n })).sort((a, b) => b.ms - a.ms);
        rows.push([who, f(fps, 0), `${f(gap.p95)} ms`, `${f(gap.max, 0)} ms`, `${f(js.avg)} ms`, `${f(js.p95)} ms`, gpu < 0 ? '?' : `${f(gpu)} ms`, String(max(mine.map(c => c.calls))), `${f(max(mine.map(c => c.tris)) / 1000, 0)}k`, `${max(mine.map(c => c.heapMB)) || '?'} MB`, `${f(max(mine.map(c => c.ping)), 0)} ms`]);
        verdicts.push(`  ${who}: ${info ? `${info.gpu}, ${info.w}x${info.h}${info.low ? ', low quality' : ''}. ` : ''}Script time per frame: ${big.slice(0, 4).map(b => `${b.k} ${f(b.ms)}`).join(', ')} ms.`);
        if (fps >= 50 && gap.p95 < 40) continue; const head = `BROWSER, ${who}: ${f(fps, 0)} frames a second.`;
        if (gpu > 11 && gpu >= js.avg) { gpuBound = true; findings.push(`${head} The graphics chip is the limit (${f(gpu)} ms a frame). Use low quality, fewer shadows, or a smaller window. A program outside the browser would have the same limit.`); }
        else if (js.p95 > 11) { jsBound = true; findings.push(`${head} The page's own code is the limit (${f(js.avg)} ms a frame, 16 available). Largest part: ${big[0].k}, ${CLIENT_FIX[big[0].k]}.`); }
        else findings.push(`${head} Neither our code nor measured graphics time explains it. Likely another program, two game windows on one PC, power saving (a laptop on battery), or a screen with a low refresh rate.`);
      }
    }
    if (rows.length) say(...table(['Who', 'fps', 'frame 95%', 'worst', 'script', 'script 95%', 'graphics', 'draws', 'triangles', 'memory', 'ping'], rows), '', ...verdicts);
    if (judged && !jsBound && !gpuBound && !findings.some(s => s.startsWith('BROWSER'))) findings.push('BROWSER: every player ran smoothly.');
    if (judged) findings.push(jsBound ? 'LEAVE THE BROWSER? Not yet. First make the named part cheaper or move it to a Web Worker. Only if "render" stays the largest part after that would a native program help.' : 'LEAVE THE BROWSER? Nothing here calls for it.');
  }
  title('What this means'); if (secs && secs < 120) say(`  Only ${f(secs, 0)} s of play were measured, so treat this as a first impression.`); say(...findings.map(s => `  * ${s}`)); return out.join('\n');
}
