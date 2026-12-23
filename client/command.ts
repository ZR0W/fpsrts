// The commander's top-down view: selecting squads, giving orders, building, the minimap. Also used by spectators, without the orders.
import { clamp, confirms, DIFFICULTY, FIRE, PING_TIME, PINGS, ECONOMY, SMOKE, SQUAD, SQUAD_KEYS, STRIKE, TAU, TEAMS, TYPES, WEAP, whyNoFire, type SquadType, type Team } from '../shared/defs.ts';
import type { Ent, SquadInfo } from '../shared/protocol.ts';
import type { World } from '../shared/world.ts';
import { RALLY } from './gfx/rally.ts';
import type { Match } from './match.ts';
import { drawPieces } from './pieces.ts';
import { $, el, show, text, toast } from './ui.ts';

const WP: Record<string, [number, number, number]> = { move: [0.6, 1, 0.55], amove: [1, 0.62, 0.3], attack: [1, 0.35, 0.3], retreat: [1, 0.9, 0.35] };
export const hpColor = (f: number) => (f > 0.6 ? '#7fd16b' : f > 0.3 ? '#e8c14a' : '#e8604a');
const COVER: Record<string, string> = { house: 'In a building', grass: 'Tall grass cover', wood: 'Cover of the woods', wall: 'Wall cover', vehicle: 'Vehicle cover', water: 'In water: exposed' };

export function drawMap(g: CanvasRenderingContext2D, world: World, ground: HTMLCanvasElement, over: HTMLCanvasElement | null, fog: HTMLCanvasElement | null = null) {
  const W = g.canvas.width, H = g.canvas.height, sx = W / world.map.w, sz = H / world.map.h; g.drawImage(ground, 0, 0, W, H); if (over) g.drawImage(over, 0, 0, W, H);
  g.fillStyle = '#5b5348'; for (const o of world.obs) if (!o.broken && o.body !== 'bridge' && !world.unseen.has(o.piece)) g.fillRect((o.x0 + world.hx) * sx, (o.z0 + world.hz) * sz, Math.max(1.5, (o.x1 - o.x0) * sx), Math.max(1.5, (o.z1 - o.z0) * sz));
  g.lineCap = 'butt'; g.strokeStyle = '#6a4f33'; for (const { at: [a, b, c, d, half], ob } of world.bridges) { // one that is down: two stumps
    g.lineWidth = half * 2 * sx; const X = (k: number) => (a + (c - a) * k + world.hx) * sx, Z = (k: number) => (b + (d - b) * k + world.hz) * sz; for (const [p, q] of ob.broken ? [[0, 0.2], [0.8, 1]] : [[0, 1]]) { g.beginPath(); g.moveTo(X(p), Z(p)); g.lineTo(X(q), Z(q)); g.stroke(); }
  }
  g.fillStyle = '#6f6c64'; for (const [x, z, r] of world.map.rocks ?? []) { g.beginPath(); g.arc((x + world.hx) * sx, (z + world.hz) * sz, Math.max(0.8, r * sx), 0, TAU); g.fill(); }
  if (fog) g.drawImage(fog, 0, 0, W, H);
  world.map.hq.forEach((h, t) => { g.strokeStyle = TEAMS[t].css; g.lineWidth = 2; g.beginPath(); g.arc((h.x + world.hx) * sx, (h.z + world.hz) * sz, h.r * sx, 0, TAU); g.stroke(); });
  return { X: (x: number) => (x + world.hx) * sx, Z: (z: number) => (z + world.hz) * sz, s: sx };
}

export class Command {
  sel = new Set<number>(); private m: Match; private pending: 'move' | 'amove' | 'green' | 'red' | 'strike' | 'rally' | null = null; /** The airstrike being aimed: click the spot, point the mouse, click again; or press, drag and let go. `held`: the button is still down; `turned`: a direction was dragged */ private drop: { x: number; z: number; dir: number; held: boolean; turned: boolean } | null = null; /** an HMG being placed: press at the spot, drag for the direction, let go to send it */ private place: { x: number; z: number; face: number | null; q: boolean } | null = null; private paper: HTMLCanvasElement | null = null; private chained = false; private drag: { x0: number; y0: number; x: number; y: number; add: boolean; pan: boolean } | null = null; private mouse = { x: 0, y: 0, in: false };
  private ac = new AbortController(); private cards = new Map<number, HTMLElement>(); private queueKey = '';

  constructor(m: Match) {
    this.m = m; const o = { signal: this.ac.signal }, gl = m.stage.renderer.domElement, on = () => !!m.view && !m.isField && !m.menuOpen;
    gl.addEventListener('mousedown', e => { if (on()) this.down(e); }, o); addEventListener('mousemove', e => { if (on()) this.move(e); else this.mouse.in = false; }, o); addEventListener('mouseup', e => { if (on()) this.up(e); else this.drag = this.place = null; }, o);
    document.addEventListener('mouseleave', () => { this.mouse.in = false; }, o); gl.addEventListener('contextmenu', e => e.preventDefault(), o); gl.addEventListener('wheel', e => { if (on()) m.stage.cam.h = clamp(m.stage.cam.h * (e.deltaY > 0 ? 1.1 : 0.9), 30, 240); }, { passive: true, ...o });
    const mini = $<HTMLCanvasElement>('mini'), { w, h } = m.world.map, k = Math.min(240 / w, 250 / h); mini.width = Math.round(w * k); mini.height = Math.round(h * k); mini.style.width = `${mini.width}px`; mini.style.height = `${mini.height}px`; const at = (e: MouseEvent) => { const r = mini.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * m.world.map.w - m.world.hx, z: (e.clientY - r.top) / r.height * m.world.map.h - m.world.hz }; };
    mini.addEventListener('mousedown', e => { const p = at(e); if (this.pending === 'rally' && (e.button === 0 || e.button === 2)) { if (e.button === 0) this.rally(p); this.setPending(null); } else if (e.button === 0) { m.stage.cam.x = p.x; m.stage.cam.z = p.z; } else if (e.button === 2) this.send('move', p.x, p.z, 0, e.shiftKey); }, o); mini.addEventListener('contextmenu', e => e.preventDefault(), o);
    $('cmds').addEventListener('click', e => { const c = (e.target as HTMLElement).closest('button')?.dataset.c; if (c) this.cmd(c); }, o); $('build').addEventListener('click', e => { const b = (e.target as HTMLElement).closest('button')?.dataset.b; if (b) this.m.net.send({ t: 'build', type: b as SquadType }); }, o);
    $('queue').addEventListener('mousedown', e => { const i = (e.target as HTMLElement).closest<HTMLElement>('.q')?.dataset.i; if (i) m.net.send({ t: 'cancel', i: Number(i) }); }, o);
    $('cards').replaceChildren(); $('cards').addEventListener('mousedown', e => { const id = Number((e.target as HTMLElement).closest<HTMLElement>('.card')?.dataset.id), q = this.squads().find(s => s.id === id); if (!q || q.lead >= 0) return; if (e.shiftKey) this.sel.add(id); else if (this.sel.size === 1 && this.sel.has(id)) this.centre(q); else this.sel = new Set([id]); }, o);
    this.prices();
  }
  /** costs and times can change during a match: see tune.ts */
  prices() {
    $('cmds').querySelector<HTMLElement>('[data-c=reinf]')!.title = `Squads at HQ, or retreating there, get lost men back one at a time: ${SQUAD.reinforceCost} manpower and ${SQUAD.reinforceTime} seconds each`;
    $('buildrow').replaceChildren(...SQUAD_KEYS.map((t, i) => el('button', { data: { b: t } }, `${i + 1} · ${TYPES[t].name.replace(' Team', '')} `, el('small', {}, `${TYPES[t].cost} MP · ${TYPES[t].build}s`))));
  }
  dispose() { this.ac.abort(); this.clear(); }
  clear() { this.sel.clear(); this.setPending(null); this.drag = this.place = null; $('selbox').hidden = true; this.m.stage.fx.waypoints([]); this.m.stage.fx.aimStrike(null); this.m.stage.fx.zones([], false); }
  private squads(): SquadInfo[] { return this.m.slow?.cmd?.squads ?? []; }
  private get canOrder() { return this.m.view === 'cmd' && !this.m.frozen; }
  private centre(q: SquadInfo) { this.m.stage.cam.x = q.x; this.m.stage.cam.z = q.z; }

  // ---------- orders ----------
  private send(k: 'move' | 'amove' | 'stop' | 'retreat', x = 0, z = 0, target = 0, q = false, face: number | null = null, man = 0) {
    if (!this.canOrder || !this.sel.size) return; this.m.net.send({ t: 'order', ids: [...this.sel], k, x, z, target, man, q, face }); if (k === 'move' || k === 'amove') this.m.stage.fx.marker(x, z, target || man ? 0xff5a4a : k === 'amove' ? 0xff9a4a : 0x9cff8a);
  }
  private aimAt(k: 'move' | 'amove', px: number, py: number, queued: boolean, attack: boolean) { const foe = attack ? this.manAt(px, py, e => e.team !== this.m.team) : null, g = this.m.stage.groundAt(px, py); if (foe) this.send(k, foe.x, foe.z, foe.sq, queued, null, foe.sq ? 0 : foe.id); /* an officer on his own has no squad */ else if (g) this.send(k, g.x, g.z, 0, queued); }
  cmd(c: string) {
    if (!this.canOrder) return; if (c === 'strike') { if (!this.ready) return; if (this.fire.length) this.setPending(c); else this.refuse(); return; } if (c === 'red' || c === 'green') { this.setPending(c); return; } if (c === 'rally') { if (this.pending !== c) this.setPending(c); else { if (this.flag) this.rally(null); this.setPending(null); } return; } if (!this.sel.size) return;
    if (c === 'move' || c === 'amove') this.setPending(c); else if (c === 'stop' || c === 'retreat') this.send(c); else if (c === 'reinf') this.m.net.send({ t: 'reinf', ids: [...this.sel] });
  }
  private get flag() { return this.m.slow?.cmd?.rally ?? null; }
  /** the server decides whether men can get there; the flag moves once it has */
  private rally(at: { x: number; z: number } | null) { if (this.canOrder) this.m.net.send({ t: 'rally', at: at && { x: at.x, z: at.z } }); }
  private get ready() { const c = this.m.slow?.cmd; return !!c && c.strike <= 0 && c.mp >= STRIKE.cost; }
  /** where officers, or the squads of a side without any, have confirmed a target. The server checks the same rule again */
  private get fire() { return this.m.slow?.cmd?.fire ?? []; }
  /** the ones to draw: what squads watch changes all the time, so only while aiming */
  get zones() { return this.fire.filter(f => f.by !== 'squad' || this.pending === 'strike'); }
  private get whyNot() { return whyNoFire(!!this.m.slow?.cmd?.officers); }
  private refuse() { toast(this.whyNot); }
  private setPending(p: Command['pending']) { this.pending = p; this.chained = false; this.drop = null; if (p !== 'strike') this.m.stage.fx.aimStrike(null); show('hint', !!p); $('hint').classList.remove('no'); if (p === 'rally') text('hint', `Rally point for new squads: click the ground or the minimap${this.flag ? ' · V again removes it' : ''} · Esc cancels`); else if (p && p !== 'strike') text('hint', p === 'red' || p === 'green' ? `${p === 'red' ? 'Red' : 'Green'} ping: click a spot. Your officers get a ${p} marker on their compass. It does not confirm a target for an airstrike · Esc cancels` : `${p === 'amove' ? 'Attack-move: click a spot or an enemy' : 'Move: click a spot'} · hold Shift to queue waypoints · Esc cancels`); }
  /** the fan of the HMG being placed, once there is a direction */
  get plan() { const p = this.place; return p && p.face !== null && this.canOrder ? { x: p.x, z: p.z, tyaw: p.face, team: this.m.team } : null; }
  cancel() { if (this.place) { this.place = null; return true; } if (this.pending || this.sel.size) { this.setPending(null); this.sel.clear(); return true; } return false; }
  shiftUp() { if (this.chained) this.setPending(null); }
  key(code: string) {
    const map: Record<string, string> = { KeyM: 'move', KeyA: 'amove', KeyS: 'stop', KeyR: 'retreat', KeyF: 'reinf', KeyG: 'green', KeyT: 'red', KeyH: 'strike', KeyV: 'rally' }; if (map[code]) this.cmd(map[code]);
    const n = code.startsWith('Digit') ? Number(code[5]) - 1 : -1; if (n >= 0 && n < SQUAD_KEYS.length && this.canOrder) this.m.net.send({ t: 'build', type: SQUAD_KEYS[n] }); if (code === 'Space') { const q = this.squads().find(s => this.sel.has(s.id)); if (q) this.centre(q); }
  }

  // ---------- mouse ----------
  private manAt(px: number, py: number, ok: (e: Ent) => boolean) { let best: Ent | null = null, bd = 22 * 22; for (const e of this.m.ents) { if (!e.alive || !ok(e)) continue; const p = this.m.stage.toScreen(e.x, this.m.world.stand(e.x, e.z) + 1, e.z), d = (p.x - px) ** 2 + (p.y - py) ** 2; if (d < bd) { bd = d; best = e; } } return best; }
  private down(e: MouseEvent) {
    const { clientX: x, clientY: y } = e; (document.activeElement as HTMLElement | null)?.blur(); if (e.button === 1) { e.preventDefault(); this.drag = { x0: x, y0: y, x, y, add: false, pan: true }; return; } if (this.m.view !== 'cmd') return;
    if (e.button === 2 && (this.pending === 'strike' || this.pending === 'rally')) { this.setPending(null); return; }
    if (e.button === 2) { this.setPending(null); this.place = null; const g = this.m.stage.groundAt(x, y);
      if (g && this.canOrder && this.squads().some(q => q.type === 'hmg' && this.sel.has(q.id)) && !this.manAt(x, y, s => s.team !== this.m.team)) this.place = { x: g.x, z: g.z, face: null, q: e.shiftKey }; else this.aimAt('move', x, y, e.shiftKey, true); return; } if (e.button !== 0) return;
    if (this.pending === 'strike') { if (this.drop) { this.bomb(); return; } const g = this.m.stage.groundAt(x, y); if (g && !confirms(this.fire, g.x, g.z)) this.refuse(); else if (g) this.drop = { x: g.x, z: g.z, dir: this.bearing(g), held: true, turned: false }; return; }
    if (this.pending === 'rally') { const g = this.m.stage.groundAt(x, y); if (g) this.rally(g); this.setPending(null); return; }
    if (this.pending === 'red' || this.pending === 'green') { const g = this.m.stage.groundAt(x, y); if (g && this.canOrder) this.m.net.send({ t: 'mark', ...g, c: this.pending }); this.setPending(null); return; }
    if (this.pending) { this.aimAt(this.pending, x, y, e.shiftKey, this.pending === 'amove'); if (e.shiftKey) this.chained = true; else this.setPending(null); return; } this.drag = { x0: x, y0: y, x, y, add: e.shiftKey, pan: false };
  }
  private bomb() { const d = this.drop!; if (!confirms(this.fire, d.x, d.z)) { this.drop = null; this.refuse(); return; } /* it ran out while we aimed */ if (this.canOrder) this.m.net.send({ t: 'strike', x: d.x, z: d.z, dir: d.dir }); this.setPending(null); }
  /** away from our own HQ, unless the commander drags another way */
  private bearing(g: { x: number; z: number }) { const h = this.m.world.map.hq[this.m.team]; return Math.atan2(g.x - h.x, g.z - h.z); }
  private move(e: MouseEvent) {
    const { clientX: x, clientY: y } = e, d = this.drag; this.mouse = { x, y, in: true };
    if (this.place) { const p = this.place, g = this.m.stage.groundAt(x, y); if (g) p.face = Math.hypot(g.x - p.x, g.z - p.z) > 3 ? Math.atan2(g.x - p.x, g.z - p.z) : null; return; }
    if (this.drop) { const g = this.m.stage.groundAt(x, y); if (g && Math.hypot(g.x - this.drop.x, g.z - this.drop.z) > 4) { this.drop.dir = Math.atan2(g.x - this.drop.x, g.z - this.drop.z); this.drop.turned ||= this.drop.held; } return; } if (!d) return; if (d.pan) { const k = this.m.stage.cam.h / innerHeight * 1.2; this.m.stage.moveRts(-(x - d.x) * k, -(y - d.y) * k); d.x = x; d.y = y; return; }
    d.x = x; d.y = y; const b = $('selbox'); b.hidden = Math.abs(x - d.x0) + Math.abs(y - d.y0) <= 8; Object.assign(b.style, { left: `${Math.min(d.x0, x)}px`, top: `${Math.min(d.y0, y)}px`, width: `${Math.abs(x - d.x0)}px`, height: `${Math.abs(y - d.y0)}px` });
  }
  private up(e: MouseEvent) {
    if (this.place && e.button === 2) { const p = this.place; this.place = null; this.send('move', p.x, p.z, 0, p.q, p.face); return; }
    if (this.drop && e.button === 0) { if (this.drop.held && this.drop.turned) this.bomb(); else this.drop.held = false; return; }
    const d = this.drag; this.drag = null; $('selbox').hidden = true; if (!d || d.pan || e.button !== 0) return; const free = new Set(this.squads().filter(q => q.lead < 0).map(q => q.id)), before = new Set(this.sel); if (!d.add) this.sel.clear();
    if (Math.abs(d.x - d.x0) + Math.abs(d.y - d.y0) > 8) { const [x0, x1, y0, y1] = [Math.min(d.x0, d.x), Math.max(d.x0, d.x), Math.min(d.y0, d.y), Math.max(d.y0, d.y)]; for (const m of this.m.ents) if (m.alive && free.has(m.sq)) { const p = this.m.stage.toScreen(m.x, this.m.world.ground(m.x, m.z) + 1, m.z); if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) this.sel.add(m.sq); } return; }
    const man = this.manAt(d.x0, d.y0, s => free.has(s.sq)); if (man) { if (d.add && before.has(man.sq)) this.sel.delete(man.sq); else this.sel.add(man.sq); }
  }

  // ---------- every frame ----------
  update(dt: number) {
    const k = this.m.keys, has = (c: string) => k.has(c), st = this.m.stage; let dx = +has('ArrowRight') - +has('ArrowLeft'), dz = +has('ArrowDown') - +has('ArrowUp'); // letters are for orders
    const { x, y } = this.mouse; if (this.mouse.in && !this.drag && !this.place && !this.m.menuOpen && document.hasFocus()) { if (x < 6) dx--; if (x > innerWidth - 7) dx++; if (y < 6) dz--; if (y > innerHeight - 7) dz++; }
    st.fx.zones(this.zones, this.pending === 'strike');
    if (this.pending === 'strike') {
      const g = this.drop ?? st.groundAt(x, y), ok = !!g && confirms(this.fire, g.x, g.z); st.fx.aimStrike(this.drop ?? (g && { ...g, dir: this.bearing(g) }), ok); $('hint').classList.toggle('no', !ok);
      text('hint', !ok ? `${this.whyNot} · Esc cancels` : this.drop && !this.drop.held ? 'Airstrike: now click where the planes should fly · Esc cancels' : `Airstrike: click the target, then where the planes should fly · ${STRIKE.cost} MP · Esc cancels`);
    }
    const sp = st.cam.h * 0.9 * dt; st.moveRts(clamp(dx, -1, 1) * sp, clamp(dz, -1, 1) * sp);
    const legs: { pts: number[]; c: [number, number, number] }[] = []; for (const q of this.squads()) if (this.sel.has(q.id)) { if (q.path.length) legs.push({ pts: [q.x, q.z, ...q.path], c: WP[q.o] ?? WP.move }); if (q.q.length) legs.push({ pts: [...(q.path.length ? q.path.slice(-2) : [q.x, q.z]), ...q.q], c: WP.move }); } st.fx.waypoints(legs);
  }
  hud() {
    const c = this.m.slow?.cmd; if (!c) return; const sq = c.squads, t = this.m.team, spec = this.m.view === 'spec'; for (const id of this.sel) { const q = sq.find(s => s.id === id); if (!q || q.lead >= 0) this.sel.delete(id); }
    show('ecoMp', !spec); show('ecoPop', !spec); text('mp', String(c.mp)); text('inc', `+${c.inc}/min`); text('pop', `${sq.length + c.queue.length} / ${ECONOMY.cap}`); text('sec', `${this.m.slow!.points.filter(p => p.own === t).length} / ${this.m.world.map.points.length}`);
    for (const i of [0, 1] as Team[]) { const side = (i ? 1 - t : t) as Team, n = c.tickets[side]; text(`tk${i}`, String(Math.ceil(n))); text(`tn${i}`, spec ? TEAMS[side].name : i ? 'ENEMY' : 'YOU'); $(`tb${i}`).style.width = `${n / this.m.room.tickets * 100}%`; $(`tb${i}`).style.background = TEAMS[side].css; }
    $('build').querySelectorAll('button').forEach(b => { b.disabled = c.mp < TYPES[b.dataset.b as SquadType].cost; }); const any = this.sel.size > 0; $('cmds').querySelectorAll('button').forEach(b => { b.disabled = b.dataset.c === 'strike' ? !this.ready : !['red', 'green', 'rally'].includes(b.dataset.c!) && (!any || (b.dataset.c === 'reinf' && !sq.some(q => this.sel.has(q.id) && (q.hq || q.o === 'retreat') && q.fill < 0 && q.n < TYPES[q.type].men))); });
    const key = c.queue.join(); if (key !== this.queueKey) { this.queueKey = key; $('queue').replaceChildren(...(c.queue.length ? c.queue.map((q, i) => el('div', { class: 'q', title: 'Click to cancel (refund)', data: { i: String(i) } }, TYPES[q].short, el('i'))) : [el('span', { class: 'dim' }, 'Queue empty — 1 to 7 builds')])); } const bar = $('queue').querySelector('i'); if (bar) bar.style.width = `${c.prod * 100}%`;
    text('strikecd', c.strike > 0 ? `${c.strike} s` : c.fire.length ? `${STRIKE.cost} MP · H` : 'no target'); if (!spec) $('cmds').querySelector<HTMLElement>('[data-c=strike]')!.title = c.fire.length ? 'Bombs along a strip, a few seconds after you call them. Aim inside a green circle' : this.whyNot; this.hudCards(sq, spec); this.minimap();
  }
  private hudCards(sq: SquadInfo[], spec: boolean) {
    for (const [id, e] of this.cards) if (!sq.some(q => q.id === id)) { e.remove(); this.cards.delete(id); }
    for (const q of sq) {
      let e = this.cards.get(q.id); if (!e) { e = el('div', { class: 'card', data: { id: String(q.id) } }, el('div', { class: 'n' }), el('div', { class: 'hb' }, el('i')), el('div', { class: 'st' })); this.cards.set(q.id, e); $('cards').append(e); }
      const T = TYPES[q.type], lead = this.m.player(q.lead), [n, hb, st] = [...e.children] as HTMLElement[], b = hb.firstChild as HTMLElement; e.classList.toggle('sel', this.sel.has(q.id)); e.classList.toggle('led', q.lead >= 0); n.textContent = `${T.name} ${q.n}/${T.men}${q.off ? ` + ${q.off > 1 ? `${q.off} officers` : 'officer'}` : ''}`; b.style.width = `${q.hp * 100}%`; b.style.background = hpColor(q.hp); st.classList.toggle('sup', q.supp);
      st.textContent = [q.lead >= 0 ? `Led by ${lead?.name ?? 'an officer'}` : q.o === 'retreat' ? 'Retreating' : q.moving ? 'Moving' : q.o === 'attack' ? 'Attacking' : '', q.pin ? 'Pinned' : q.supp && 'Suppressed', q.fill >= 0 && (q.hq ? `Reinforcing ${Math.round(q.fill * 100)}%` : 'Will reinforce at HQ'), q.rep && 'Repairing', q.fast && 'Supplied', q.heal && 'Healing', COVER[q.cov], T.heavy && WEAP[T.heavy].setup && !q.moving && (q.setup ? 'Set up' : 'Setting up…'), q.nq && `+${q.nq} queued`].filter(Boolean).join(' · ');
    }
    show('nosquads', !sq.length); text('nosquads', spec ? `Spectating · computer difficulty: ${DIFFICULTY[this.m.room.difficulty].name}` : 'No squads in the field. Build one at HQ →');
  }
  private minimap() {
    const g = $<HTMLCanvasElement>('mini').getContext('2d')!, m = this.m, { X, Z, s } = drawMap(g, m.world, (this.paper ??= m.stage.scenery.paper()), m.stage.scenery.territory, m.stage.scenery.fogOn ? m.stage.scenery.fog : null); m.world.map.points.forEach((p, i) => { const own = m.slow!.points[i].own; g.fillStyle = own < 0 ? '#eee' : TEAMS[own].css; g.beginPath(); g.arc(X(p.x), Z(p.z), p.vp ? 5 : 4, 0, TAU); g.fill(); g.strokeStyle = p.vp ? '#ffd24a' : '#222'; g.lineWidth = 1.5; g.stroke(); });
    drawPieces(g, X, Z, m.world, m.slow!.pieces); for (const e of m.ents) if (e.alive) { g.fillStyle = e.officer || e.player ? '#ffd24a' : this.sel.has(e.sq) ? '#9cff8a' : TEAMS[e.team].css; g.fillRect(X(e.x) - 1.5, Z(e.z) - 1.5, 3, 3); }
    for (const e of m.ents) if (e.alive && e.w === 'truck') { g.strokeStyle = '#000'; g.fillStyle = '#ffd24a'; g.lineWidth = 1.5; g.fillRect(X(e.x) - 4, Z(e.z) - 3, 8, 6); g.strokeRect(X(e.x) - 4, Z(e.z) - 3, 8, 6); }
    for (const f of this.zones) { // a faint circle, and over it an arc that shrinks as the time runs out
      const part = f.left < 0 ? 1 : clamp(f.left / (f.by === 'smoke' ? SMOKE.last : PING_TIME), 0, 1); g.lineWidth = 2; for (const [c, u] of [['rgba(125,255,176,.3)', 1], ['#7dffb0', part]] as const) { g.strokeStyle = c; g.beginPath(); g.arc(X(f.x), Z(f.z), FIRE.radius * s, -TAU / 4, TAU * (u - 0.25)); g.stroke(); }
    }
    for (const c of m.slow!.smokes) { g.fillStyle = `#${TEAMS[c.team].smoke.toString(16).padStart(6, '0')}`; g.beginPath(); g.arc(X(c.x), Z(c.z), 3, 0, TAU); g.fill(); }
    for (const pg of m.slow!.pings) { g.strokeStyle = PINGS[pg.c]; g.lineWidth = 2; for (const r of [3, 7]) { g.beginPath(); g.arc(X(pg.x), Z(pg.z), r, 0, TAU); g.stroke(); } }
    for (const p of m.slow!.cmd?.spots ?? []) { const x = X(p.x), z = Z(p.z); g.fillStyle = PINGS[p.c]; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, z); g.lineTo(x - 5, z - 9); g.lineTo(x + 5, z - 9); g.closePath(); g.stroke(); g.fill(); }
    if (this.flag) { const x = X(this.flag.x), z = Z(this.flag.z); g.strokeStyle = g.fillStyle = '#000'; g.lineWidth = 4; g.beginPath(); g.moveTo(x, z); g.lineTo(x, z - 14); g.stroke(); g.lineWidth = 3; g.beginPath(); for (const [u, v] of [[0, -14], [11, -14], [8, -10.5], [11, -7], [0, -7]]) g.lineTo(x + u, z + v); g.closePath(); g.stroke(); g.fillStyle = RALLY; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, z); g.lineTo(x, z - 14); g.stroke(); }
    const c = [[0, 0], [innerWidth, 0], [innerWidth, innerHeight], [0, innerHeight]].map(([x, y]) => m.stage.groundAt(x, y)); if (c.every(Boolean)) { g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1; g.beginPath(); for (const p of c) g.lineTo(X(p!.x), Z(p!.z)); g.closePath(); g.stroke(); }
  }
}
