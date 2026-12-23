// Which screen is showing: join form, lobby, loading, match, results. Everything follows the server's room state.
import { CHEAT_MP, COLORS, TEAMS } from '../shared/defs.ts';
import { optionsKey } from '../shared/gen/options.ts';
import { mapOf } from '../shared/maps.ts';
import type { DebugKey, RoomState, ServerMsg } from '../shared/protocol.ts';
import { World } from '../shared/world.ts';
import { audioInit, audioState } from './audio.ts';
import { Stage } from './gfx/stage.ts';
import { Lobby } from './lobby.ts';
import { Match } from './match.ts';
import { Net } from './net.ts';
import { applyTuning } from '../shared/tuning.ts';
import { Tuner } from './tune.ts';
import { $, el, prefs, savePrefs, show, text, toast } from './ui.ts';

const began = performance.now(); let world: World | null = null, mapKey = '', worldMs = 0; const keyOf = (r: RoomState) => (r.map === 'generated' ? `seed ${r.seed} ${optionsKey(r.options)}` : r.map);
const CHEATS: [DebugKey, string][] = [['reveal', 'Fog of war on / off'], ['ally', `+${CHEAT_MP} manpower: my side`], ['foe', `+${CHEAT_MP} manpower: enemy`]];
const TUNE = 'Edit unit stats…';
let stage: Stage | null = null, match: Match | null = null, room: RoomState | null = null, loading = false, online = false, countTimer = 0;
// the host link carries its key after the '#', which browsers never send over the network
const hash = new URLSearchParams(location.hash.slice(1)), hostKey = hash.get('host') ?? '';
if (location.hash) history.replaceState(null, '', location.pathname);
const SCREENS = ['connecting', 'join', 'lobby', 'loading', 'results', 'ended'];
const screen = (id: string | null) => SCREENS.forEach(s => show(s, s === id));

const net = new Net({ message: onMessage, snapshot: b => match?.snapshot(b), status: (s, why) => {
  const was = online; online = s === 'online'; if (online && !was) { match?.reconnected(); show('lost', false); }
  if (s === 'ended') { endMatch(); room = null; show('lost', false); text('endwhy', why ?? ''); screen('ended'); } else if (s === 'connecting') { if (room) show('lost', true); else screen('connecting'); }
} });
const tuner = new Tuner(net), lobby = new Lobby(net, () => tuner.open());

function onMessage(m: ServerMsg) {
  if (m.t === 'room') { room = m; follow(m); }
  else if (m.t === 'denied') { if (!m.form) { text('endwhy', m.why); screen('ended'); return; } endMatch(); room = null; show('lost', false); screen('join'); text('joinerr', m.why); $<HTMLInputElement>('name').value ||= prefs.name; $('name').focus(); }
  else if (m.t === 'tuning') { applyTuning(m.set); tuner.refresh(); match?.command.prices(); }
  else if (m.t === 'note') toast(m.text); else if (m.t === 'chat') { chat(m.from, m.color, m.text, m.team); if (m.team) match?.speech.said(m.id, m.text); }
}
function chat(from: string, color: number, t: string, team: boolean) {
  const line = () => el('div', {}, team && el('span', { class: 'dim' }, '[team] '), el('b', { css: { color: COLORS[color] ?? '#fff' } }, `${from}: `), t); const log = $('chatlog'); log.append(line()); while (log.childElementCount > 80) log.firstChild!.remove(); log.scrollTop = log.scrollHeight;
  const n = line(); $('feed').append(n); setTimeout(() => n.remove(), 9000); while ($('feed').childElementCount > 6) $('feed').firstChild!.remove();
}
function follow(r: RoomState) {
  const me = r.players.find(p => p.id === r.you)!; document.title = r.phase === 'playing' && me.inMatch ? 'Squad Command — in battle' : 'Squad Command';
  tuner.allow(me.host && (r.cheats || r.sandbox) && r.phase !== 'results');
  if (r.phase === 'lobby' || !me.inMatch && r.phase !== 'results') { endMatch(); lobby.render(r); screen('lobby'); show('count', false); return; }
  if (r.phase === 'results') { endMatch(); show('count', false); if (r.results) results(r); screen('results'); return; }
  if (match) { match.room = r; match.cheats(); } else void load();
  clearInterval(countTimer); show('count', false);
  if (r.phase === 'loading') { screen('loading'); text('loadwho', 'Waiting for everyone to load…'); }
  else { if (match) screen(null); if (r.phase === 'countdown') { const end = performance.now() + r.count * 1000, tick = () => text('count', String(Math.max(1, Math.ceil((end - performance.now()) / 1000)))); tick(); show('count', true); countTimer = window.setInterval(tick, 100); } }
  show('paused', r.phase === 'playing' && !!r.paused); text('pausedwhy', r.paused === 'hostgone' ? 'Waiting for the host to reconnect…' : 'Paused by the host'); menuButtons(r);
}
async function load() {
  if (loading) return; loading = true; screen('loading'); text('loadwho', 'Building the battlefield…'); await new Promise(ok => setTimeout(ok, 30)); // let the message appear first
  try {
    if (room && keyOf(room) !== mapKey) { // another map: start again on a fresh canvas
      if (stage) { const old = $('gl'); stage.dispose(); stage = null; old.replaceWith(old.cloneNode()); }
      const t0 = performance.now(); mapKey = keyOf(room); world = new World(mapOf(room.map, room.seed, room.options)); worldMs = performance.now() - t0;
    }
    if (!stage) { const t0 = performance.now(); stage = new Stage($<HTMLCanvasElement>('gl'), world!); stage.setQuality(prefs.low); const t1 = performance.now(); await stage.warmUp(); loadInfo(stage, t1 - t0, performance.now() - t1); } }
  catch (e) { loading = false; stage = null; text('loadwho', `This browser could not start 3D graphics (${(e as Error).message}). Turn on hardware acceleration and reload.`); return; }
  loading = false; const r = room; if (!r || r.phase === 'lobby' || r.phase === 'results') return; if (keyOf(r) !== mapKey) return void load(); show('gl', true); match = new Match(net, stage, world!, r); match.onMenu = setMenu; net.send({ t: 'loaded' }); follow(r);
}
/** for the server's performance log: what had to be fetched and built, and on what */
function loadInfo(s: Stage, scene: number, warm: number) {
  const got = performance.getEntriesByType('resource') as PerformanceResourceTiming[], page = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[], bytes = [...got, ...page].reduce((a, r) => a + r.transferSize, 0);
  net.send({ t: 'loadinfo', ms: { download: Math.min(began, Math.max(0, ...got.filter(r => r.startTime < began).map(r => r.responseEnd))), world: worldMs, scene, warm }, files: got.length + page.length, kb: bytes / 1024, gpu: s.chip(), w: s.renderer.domElement.width, h: s.renderer.domElement.height, low: prefs.low });
}
function endMatch() { clearInterval(countTimer); if (!match) return; match.dispose(); match = null; show('gl', false); show('menu', false); show('paused', false); show('chatbar', false); }
function results(r: RoomState) {
  const x = r.results!, me = r.players.find(p => p.id === r.you)!, won = x.winner === me.team, spec = me.role === 'spectator' || !me.inMatch; text('restitle', x.winner === null ? 'MATCH ENDED' : spec ? `${TEAMS[x.winner].name} win` : won ? 'VICTORY' : 'DEFEAT'); $('restitle').className = x.winner === null || spec ? '' : won ? 'win' : 'lose';
  text('resinfo', `${Math.floor(x.time / 60)}:${String(Math.floor(x.time % 60)).padStart(2, '0')} played · ${TEAMS[0].name} ${x.tickets[0]} tickets · ${TEAMS[1].name} ${x.tickets[1]} tickets`);
  const cell = (t: string, css = {}) => el('td', { css }, t); $('rows').replaceChildren(...x.rows.filter(p => p.role !== 'spectator').map(p => el('tr', {}, cell(p.name, { color: COLORS[p.color] }), cell(TEAMS[p.team].name), cell(p.role === 'commander' ? 'Commander' : 'Officer'), cell(p.role === 'commander' && !r.sandbox ? '–' : String(p.kills)), cell(p.role === 'commander' && !r.sandbox ? '–' : String(p.deaths)))));
  $('resgo').replaceChildren(me.host ? el('button', { class: 'big', on: { click: () => net.send({ t: 'lobby' }) } }, 'Back to the lobby') : el('p', { class: 'dim' }, 'The host will return everyone to the lobby.'));
}

// ---------- menu and settings ----------
/** `grab`: take the mouse again in the field view. Not after Esc: browsers let go of it on that very key, which would open the menu again */
function setMenu(open: boolean, grab = true) { if (!match) return; match.menuOpen = open; match.keys.clear(); show('menu', open); if (open) match.field.unlock(); else { (document.activeElement as HTMLElement | null)?.blur(); if (grab && match.isField) match.field.lock(); } }
function menuButtons(r: RoomState) {
  const host = r.players.find(p => p.id === r.you)!.host; $('menuacts').replaceChildren(el('button', { class: 'big', on: { click: () => setMenu(false) } }, 'Back to the game'), ...(host && (r.sandbox || r.cheats) ? [el('div', { class: 'cheats' }, el('span', { class: 'lbl' }, 'CHEATS'), ...CHEATS.map(([k, n]) => el('button', { on: { click: () => net.send({ t: 'debug', k }) } }, n)), el('button', { on: { click: () => tuner.open() } }, TUNE))] : []), ...(host ? [el('button', { on: { click: () => { net.send({ t: 'pause', on: r.paused !== 'host' }); } } }, r.paused === 'host' ? 'Unpause for everyone' : 'Pause for everyone'), confirm('End the match', () => net.send({ t: 'end' }))] : []), confirm('Leave the room', () => net.leave()));
}
function confirm(label: string, act: () => void) { const b = el('button', { on: { click: () => { if (b.classList.contains('sure')) act(); else { b.classList.add('sure'); b.textContent = `${label}? Click again`; setTimeout(() => { b.classList.remove('sure'); b.textContent = label; }, 3000); } } } }, label); return b; }
$('cheatrow').replaceChildren(...CHEATS.map(([k, n]) => el('button', { data: { d: k } }, n)), el('button', { data: { tune: '' }, on: { click: () => tuner.open() } }, TUNE));
const bind = (id: string, get: () => number, set: (v: number) => void) => { const i = $<HTMLInputElement>(id); i.value = String(get()); i.addEventListener('input', () => { set(Number(i.value)); savePrefs(); }); };
bind('sens', () => prefs.sens, v => { prefs.sens = v; }); bind('vol', () => prefs.volume, v => { prefs.volume = v; }); const low = $<HTMLInputElement>('low'); low.checked = prefs.low; low.addEventListener('change', () => { prefs.low = low.checked; savePrefs(); stage?.setQuality(prefs.low); });
$('debug').addEventListener('click', e => { const b = (e.target as HTMLElement).closest('button'); if (b?.dataset.d) { b.blur(); net.send({ t: 'debug', k: b.dataset.d as DebugKey }); } });
$('joinform').addEventListener('submit', e => { e.preventDefault(); const name = $<HTMLInputElement>('name').value.trim(); if (!name) { text('joinerr', 'Enter a name.'); return; } prefs.name = name; savePrefs(); text('joinerr', ''); net.join(name, hostKey); });
const bar = $('chatbar').querySelector('input')!, shut = () => { bar.value = ''; bar.blur(); show('chatbar', false); match?.typing(false); };
bar.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { const t = bar.value.trim(); if (t) net.send({ t: 'chat', text: t }); shut(); } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); shut(); } }); bar.addEventListener('blur', () => { show('chatbar', false); match?.typing(false); });
$('again').addEventListener('click', () => location.reload()); addEventListener('pointerdown', audioInit); addEventListener('contextmenu', e => { if (match) e.preventDefault(); });
Object.defineProperty(window, '__sc', { value: { get match() { return match; }, get room() { return room; }, get audio() { return audioState(); }, net } }); // for tests and the console; it can only do what the page itself can
