// The start room: sides, roles, names, colors, ready, match settings. Redrawn from the server's state whenever it changes.
import { AI_STYLES, COLORS, DIFFICULTY, STYLE_CHOICES, type StyleChoice, TEAMS, TICKET_OPTIONS, type Difficulty, type Team } from '../shared/defs.ts';
import { ANY_MAP, MAP_OPTIONS, OPTION_KEYS, optionsKey, type MapOptions } from '../shared/gen/options.ts';
import { SEED_MAX } from '../shared/mapgen.ts';
import { MAP_ABOUT, MAP_KEYS, MAP_NAME, type MapKey } from '../shared/maps.ts';
import type { LobbyPlayer, Role, RoomState } from '../shared/protocol.ts';
import type { Net } from './net.ts';
import { $, el, prefs, savePrefs, show, text } from './ui.ts';

const ROLES: [Role, string, string][] = [['commander', 'Commander', 'Top-down view: builds squads and gives orders. One per side.'], ['officer', 'Officer', 'First person: fights on foot, joins and leads squads, drives.'], ['spectator', 'Spectator', 'Watches everything, plays for neither side.']];
const ABOUT = { balanced: 'pairs of squads, guards ★ points', aggressive: 'constant attacks, guards nothing', deathball: 'one big army', turtle: 'digs in with HMGs and mortars' };
const roleName = (r: Role) => ROLES.find(x => x[0] === r)![1];

export class Lobby {
  private net: Net; private key = ''; private tune: () => void;
  /** one box for good, so that what somebody is typing survives a redraw */ private seed = el('input', { type: 'text', maxLength: 6, title: `A whole number from 1 to ${SEED_MAX}. The same seed always gives the same map`, on: { change: () => this.sow(Number(this.seed.value.trim())), keydown: e => { if ((e as KeyboardEvent).key === 'Enter') this.seed.blur(); } } }); private seedNow = 0;
  constructor(net: Net, tune: () => void) {
    this.net = net; this.tune = tune; const name = $<HTMLInputElement>('myname'), save = () => { const v = name.value.trim(); if (v && v !== prefs.name) { prefs.name = v; savePrefs(); } if (v) net.send({ t: 'set', name: v }); }; name.addEventListener('change', save); name.addEventListener('keydown', e => { if (e.key === 'Enter') name.blur(); });
    $('chatform').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('chatin'), t = i.value.trim(); if (t) net.send({ t: 'chat', text: t }); i.value = ''; });
  }
  render(r: RoomState) {
    const key = JSON.stringify(r); if (key === this.key) return; this.key = key; const me = r.players.find(p => p.id === r.you)!, host = me.host, busy = r.phase !== 'lobby';
    const name = $<HTMLInputElement>('myname'); if (document.activeElement !== name) name.value = me.name; name.disabled = busy; show('waiting', busy); text('joinurl', `http://${location.host}/`);
    $('sides').replaceChildren(...([0, 1] as Team[]).map(t => this.side(r, me, t, busy))); const specs = r.players.filter(p => p.role === 'spectator'); $('specs').replaceChildren(...(specs.length ? [el('h3', {}, 'Spectators'), ...specs.map(p => this.row(p, host))] : []));
    $('roles').replaceChildren(...ROLES.map(([k, n, why]) => { const taken = k === 'commander' && r.players.some(p => p !== me && p.team === me.team && p.role === 'commander'); return el('button', { class: `role${me.role === k ? ' on' : ''}`, disabled: busy || taken, on: { click: () => this.net.send({ t: 'set', role: k }) } }, el('b', {}, n), el('small', {}, taken ? 'Taken on your side' : why)); }));
    $('colors').replaceChildren(...COLORS.map((c, i) => { const by = r.players.find(p => p.color === i); return el('button', { class: `swatch${me.color === i ? ' on' : ''}`, title: by && by !== me ? `Used by ${by.name}` : 'Choose this color', disabled: busy || (!!by && by !== me), css: { background: c }, on: { click: () => this.net.send({ t: 'set', color: i }) } }); }));
    const typed = document.activeElement === this.seed; $('settings').replaceChildren(
      this.select('Map', MAP_KEYS.map(k => [k, `${MAP_NAME[k]}: ${MAP_ABOUT[k]}`]), r.map, host && !busy, v => this.net.send({ t: 'cfg', map: v as MapKey })), ...(r.map === 'generated' ? [this.seedRow(r, host && !busy), this.wishes(r, host && !busy)] : []),
      this.select('Computer difficulty', (Object.keys(DIFFICULTY) as Difficulty[]).map(d => [d, DIFFICULTY[d].name]), r.difficulty, host && !busy, v => this.net.send({ t: 'cfg', difficulty: v as Difficulty })),
      this.select('Computer personality', STYLE_CHOICES.map(s => [s, s === 'random' ? 'Random (a surprise)' : `${AI_STYLES[s]}: ${ABOUT[s]}`]), r.style, host && !busy, v => this.net.send({ t: 'cfg', style: v as StyleChoice })),
      this.select('Match length', TICKET_OPTIONS.map((n, i) => [String(n), `${['Short', 'Normal', 'Long'][i]} (${n} tickets)`]), String(r.tickets), host && !busy, v => this.net.send({ t: 'cfg', tickets: Number(v) })),
      this.select('Room', [['', 'Open to everyone on this network'], ['1', 'Locked: nobody new can join']], r.locked ? '1' : '', host, v => this.net.send({ t: 'cfg', locked: !!v })),
      this.check('Allow cheats', 'The host can switch off the fog of war, give either side manpower and change unit stats. Everyone is told.', r.cheats, host && !busy, v => this.net.send({ t: 'cfg', cheats: v })),
      ...(r.cheats && host ? [el('button', { on: { click: this.tune } }, 'Edit unit stats…')] : []), ...(r.tuned ? [el('p', { class: 'dim' }, `${r.tuned} unit stat${r.tuned > 1 ? 's have' : ' has'} been changed by the host`)] : []));
    if (typed) this.seed.focus();
    const others = r.players.filter(p => p !== me && p.connected), waiting = others.filter(p => !p.ready), go = $('go'); go.replaceChildren();
    if (host) go.append(el('button', { class: 'big', disabled: busy || waiting.length > 0, on: { click: () => this.net.send({ t: 'start', sandbox: false }) } }, waiting.length ? `Waiting for ${waiting.length} player${waiting.length > 1 ? 's' : ''}` : 'Start match'), el('button', { title: 'For testing: Tab switches between the command and field views, plus cheats', disabled: busy || waiting.length > 0, on: { click: () => this.net.send({ t: 'start', sandbox: true }) } }, 'Debug sandbox'));
    else go.append(el('button', { class: `big${me.ready ? ' on' : ''}`, disabled: busy, on: { click: () => this.net.send({ t: 'set', ready: !me.ready }) } }, me.ready ? 'Ready ✓ (click to undo)' : "I'm ready"));
    go.append(el('button', { on: { click: () => this.net.leave() } }, 'Leave room'));
  }
  private sow(v: number) { if (Number.isInteger(v) && v >= 1 && v <= SEED_MAX) { if (v !== this.seedNow) this.net.send({ t: 'cfg', seed: v }); } else this.seed.value = String(this.seedNow); }
  private seedRow(r: RoomState, on: boolean) {
    if (document.activeElement !== this.seed || r.seed !== this.seedNow) this.seed.value = String(r.seed); this.seedNow = r.seed; this.seed.disabled = !on;
    return el('label', { class: 'seed' }, el('span', {}, 'Map seed'), this.seed, on && el('button', { title: 'Another map', on: { click: e => { e.preventDefault(); this.sow(1 + Math.floor(Math.random() * SEED_MAX)); } } }, 'Re-roll'));
  }
  /** what the host wants of a generated map. The same seed with other wishes is another map */
  private wishes(r: RoomState, on: boolean) {
    return el('div', { class: 'wishes' }, ...OPTION_KEYS.map(k => this.select(MAP_OPTIONS[k].name, Object.entries(MAP_OPTIONS[k].values), r.options[k], on, v => this.net.send({ t: 'cfg', options: { ...r.options, [k]: v } as MapOptions }))),
      on && optionsKey(r.options) !== optionsKey(ANY_MAP) && el('button', { on: { click: () => this.net.send({ t: 'cfg', options: ANY_MAP }) } }, 'Any map'));
  }
  private side(r: RoomState, me: LobbyPlayer, t: Team, busy: boolean) {
    const here = r.players.filter(p => p.team === t && p.role !== 'spectator'), cmd = here.some(p => p.role === 'commander');
    return el('div', { class: 'side panel', css: { borderTopColor: TEAMS[t].css } }, el('h2', { css: { color: TEAMS[t].css } }, TEAMS[t].name), ...here.sort((a, b) => +(b.role === 'commander') - +(a.role === 'commander')).map(p => this.row(p, me.host && p !== me)),
      !here.length ? el('div', { class: 'cpu' }, `Computer · ${DIFFICULTY[r.difficulty].name} · ${r.style === 'random' ? 'random personality' : AI_STYLES[r.style]}`) : !cmd && el('div', { class: 'cpu' }, 'No commander: the computer gives the orders'), me.team !== t && el('button', { disabled: busy, on: { click: () => this.net.send({ t: 'set', team: t }) } }, 'Join this side'));
  }
  private row(p: LobbyPlayer, admin: boolean) {
    return el('div', { class: `prow${p.connected ? '' : ' off'}` }, el('span', { class: 'dot', css: { background: COLORS[p.color] } }), el('span', { class: 'pn' }, p.name), el('span', { class: 'pr' }, roleName(p.role)), el('span', { class: `ps${p.ready || p.host ? ' ok' : ''}` }, !p.connected ? 'Reconnecting…' : p.host ? 'Host' : p.ready ? 'Ready' : 'Not ready'), admin && !p.host && p.connected && el('button', { class: 'give', title: `Make ${p.name} the host instead of you`, on: { click: () => this.net.send({ t: 'host', id: p.id }) } }, 'Make host'), admin && !p.host && el('button', { class: 'kick', title: `Remove ${p.name}`, on: { click: () => this.net.send({ t: 'kick', id: p.id }) } }, '✕'));
  }
  private check(label: string, why: string, value: boolean, on: boolean, set: (v: boolean) => void) { const i = el('input', { type: 'checkbox', disabled: !on, on: { change: () => set(i.checked) } }); i.checked = value; return el('label', { class: 'check', title: why }, i, el('span', {}, label, el('small', {}, why))); }
  private select(label: string, opts: string[][], value: string, on: boolean, set: (v: string) => void) { const s = el('select', { disabled: !on, on: { change: () => set(s.value) } }, ...opts.map(([v, n]) => el('option', { value: v }, n))); s.value = value; return el('label', {}, el('span', {}, label), s); }
}
