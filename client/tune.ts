// The stat editor, a cheat for the host: every balance value, changed for everyone the moment it is typed in.
// What can be changed and its limits come from shared/tuning.ts; the server has the last word.
import { TYPES, WEAP, type SquadType, type WeaponKey } from '../shared/defs.ts';
import { FIELDS, ownerOf, ruleTitle, showStat, sourceOf, statNow, type Field, type StatValue } from '../shared/tuning.ts';
import type { Net } from './net.ts';
import { $, el, show } from './ui.ts';

const ORDER: SquadType[] = ['rifle', 'hmg', 'mortar', 'sniper', 'bazooka', 'jeep', 'tank', 'truck'], RULE_PAGES: [string, string[]][] = [['Combat rules', ['combat', 'cover', 'pinned', 'stuck', 'hmg', 'mortar', 'slope', 'ground', 'wade', 'sight']], ['HQ and economy', ['economy', 'squad', 'repair', 'hqGun']], ['Airstrike', ['strike', 'fire']], ['Set pieces', ['mortarPit', 'tower', 'dump']]];
const armsOf = (t: SquadType): WeaponKey[] => (t === 'truck' ? [] : t === 'rifle' ? ['rifle', 'smg'] : TYPES[t].heavy ? [TYPES[t].heavy!, TYPES[t].weapon] : [TYPES[t].weapon]);
const usersOf = (w: WeaponKey) => [...ORDER.filter(t => armsOf(t).includes(w)).map(t => TYPES[t].name), ...(w === 'smg' ? ['Officer'] : [])];
/** page: the sections on it, each a heading, a note and the paths it shows */
const PAGES: [string, () => [string, string, string][]][] = [
  ...ORDER.map(t => [TYPES[t].name, () => [['Unit', '', `units.${t}.`], ...armsOf(t).map(w => { const all = usersOf(w); return [`Weapon: ${WEAP[w].name}`, all.length > 1 ? `Shared by: ${all.join(', ')}` : '', `weapons.${w}.`] as [string, string, string]; }), ...(t === 'truck' ? [['What it does', '', 'supply.'] as [string, string, string]] : [])]] as [string, () => [string, string, string][]]),
  ['Officer', () => [['On his own', '', 'officer.'], [ruleTitle('player'), '', 'player.'], ['Weapon: Grenades', '', 'weapons.grenade.'], [ruleTitle('grenade'), '', 'grenade.'], ['Weapon: Smoke canisters', '', 'weapons.smoke.'], [ruleTitle('smoke'), '', 'smoke.'], ['Weapon: Satchel charge', '', 'weapons.satchel.'], [ruleTitle('satchel'), '', 'satchel.'], [ruleTitle('crouch'), '', 'crouch.'], ['Weapon: Submachine gun', `Shared by: ${usersOf('smg').join(', ')}`, 'weapons.smg.'], ['Binoculars', '', 'weapons.binoc.']]],
  ...RULE_PAGES.map(([n, ks]) => [n, () => ks.map(k => [ruleTitle(k), '', `${k}.`])] as [string, () => [string, string, string][]]),
];
const changed = () => [...FIELDS.values()].filter(f => statNow(f.path) !== f.def);

export class Tuner {
  private net: Net; private page = 0; private rows: (() => void)[] = []; private allowed = false;
  constructor(net: Net) {
    this.net = net; $('tuneclose').addEventListener('click', () => this.close()); $('tunereset').addEventListener('click', () => this.send('', null));
    // ahead of the game's own keys, so that Esc only closes this
    addEventListener('keydown', e => { if (e.code !== 'Escape' || $('tune').hidden) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this.close(); }, true);
  }
  /** only a host who may cheat gets to see it */
  allow(on: boolean) { this.allowed = on; if (!on) this.close(); }
  open() { if (!this.allowed) return; show('tune', true); this.draw(); }
  private close() { if ($('tune').hidden) return; (document.activeElement as HTMLElement | null)?.blur(); show('tune', false); }
  /** the server has changed something */
  refresh() { if ($('tune').hidden) return; if (this.page === PAGES.length) this.draw(); else { for (const f of this.rows) f(); this.nav(); } }
  private send(path: string, v: StatValue | null) { this.net.send({ t: 'tune', path, v }); }
  private nav() {
    const all = changed(), on = (i: number) => i < PAGES.length && PAGES[i][1]().some(([, , at]) => all.some(f => f.path.startsWith(at)));
    $('tunenav').replaceChildren(...[...PAGES.map(p => p[0]), `Changes (${all.length})`].map((n, i) => el('button', { class: `${i === this.page ? 'on' : ''}${on(i) ? ' edited' : ''}`, on: { click: () => { this.page = i; this.draw(); $('tunebody').scrollTop = 0; } } }, n))); $<HTMLButtonElement>('tunereset').disabled = !all.length;
  }
  private draw() {
    this.nav(); this.rows = []; const body = $('tunebody');
    if (this.page === PAGES.length) { body.replaceChildren(...this.summary()); return; }
    body.replaceChildren(...PAGES[this.page][1]().map(([title, note, at]) => el('section', {}, el('h3', {}, title), note && el('p', { class: 'dim' }, note), ...[...FIELDS.values()].filter(f => f.path.startsWith(at)).map(f => this.row(f)))));
  }
  private row(f: Field) {
    const set = (v: StatValue) => this.send(f.path, v), back = el('button', { title: 'Back to the value in the config file', on: { click: () => this.send(f.path, null) } }, '↺'), was = el('span', { class: 'was' });
    let input: HTMLInputElement | HTMLSelectElement, read: () => void;
    if (f.pick) { const s = input = el('select', { on: { change: () => { set(s.value); s.blur(); } } }, ...Object.entries(f.pick).map(([k, n]) => el('option', { value: k }, n))); read = () => { s.value = String(statNow(f.path)); }; }
    else if (typeof f.def === 'boolean') { const c = input = el('input', { type: 'checkbox', on: { change: () => { set(c.checked); c.blur(); } } }); read = () => { c.checked = statNow(f.path) === true; }; }
    else {
      const n = input = el('input', { type: 'number', title: `${f.lo} to ${f.hi}`, on: { change: () => { const v = n.valueAsNumber; if (Number.isFinite(v)) set(v); else read(); }, keydown: e => { if ((e as KeyboardEvent).key === 'Enter') { e.stopPropagation(); n.blur(); } /* or the game would open the chat */ } } }); n.min = String(f.lo); n.max = String(f.hi); n.step = f.whole ? '1' : 'any';
      read = () => { n.value = String(statNow(f.path)); };
    }
    const line = el('label', { class: 'stat', data: { path: f.path } }, el('span', {}, f.label), input, was, back);
    const sync = () => { const now = statNow(f.path), diff = now !== f.def; read(); line.classList.toggle('edited', diff); was.textContent = diff ? `was ${showStat(f, f.def)}` : ''; back.style.visibility = diff ? '' : 'hidden'; }; sync(); this.rows.push(sync); return line;
  }
  private summary() {
    const all = changed(); if (!all.length) return [el('p', { class: 'dim' }, 'Nothing has been changed. Every value is as the config files have it.')];
    const box = el('textarea', { value: all.map(f => `${sourceOf(f.path)}  ${f.def} -> ${statNow(f.path)}   (${ownerOf(f.path)}: ${f.label})`).join('\n') }); box.readOnly = true; box.rows = 14;
    const copy = el('button', { on: { click: () => { box.select(); copy.textContent = document.execCommand('copy') ? 'Copied' : 'Press Ctrl+C to copy'; } } }, 'Copy the list');
    return [el('p', {}, 'Changes last until the server is closed. To keep them, put the new values in the files named here.'), box, copy];
  }
}
