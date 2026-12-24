// A running match on this PC: receives snapshots, shows the world smoothly a tenth of a second in the past, and hands
// control to the command view or the field view. It decides nothing about the game; the server does.
import { clamp, COLORS, CROUCH, lerp, PINGS, sightOf, TAU, TEAMS, WEAP, wrapA, type PingKind, type Team } from '../shared/defs.ts';
import { decodeSnapshot, type Ent, type GameEvent, type RoomState, type SlowInfo, type SnapHead } from '../shared/protocol.ts';
import { World, type Vec3 } from '../shared/world.ts';
import { audioInit, ears, snd } from './audio.ts';
import { Command } from './command.ts';
import { Field } from './field.ts';
import { Foley } from './foley.ts';
import { Stage } from './gfx/stage.ts';
import type { Net } from './net.ts';
import { PieceLabels } from './pieces.ts';
import { ClientPerf } from './perf.ts';
import { Speech } from './speech.ts';
import { $, el, show, text, toast, typing } from './ui.ts';

const DELAY = 0.1; // seconds behind the server; hides uneven Wi-Fi delivery. The server rewinds by this much when you fire.
interface Frame { T: number; ents: Map<number, Ent> }

export class Match {
  readonly world: World; readonly stage: Stage; readonly net: Net; room: RoomState;
  ents: Ent[] = []; slow: SlowInfo | null = null; head: SnapHead | null = null; team: Team = 0; keys = new Set<string>(); menuOpen = false; renderT = 0;
  private pieceLabels: PieceLabels; private frames: Frame[] = []; private events: { T: number; e: GameEvent }[] = []; private offset = NaN; private last = 0; private hud = 0; private alive = true; private fogT = 0; private pingLabels = (Object.keys(PINGS) as PingKind[]).map(c => { const L = el('div', { class: 'ping', css: { color: PINGS[c] } }, '◎'); L.dataset.c = c; return L; }); private truckLabel = el('div', { class: 'plbl', css: { color: '#ffd24a' } }, 'SUPPLY TRUCK'); private pointLabels: HTMLElement[]; private mateLabels = new Map<number, HTMLElement>(); private spotLabels = new Map<string, HTMLElement>(); private zoneLabels: HTMLElement[] = []; private pinLabels = new Map<number, HTMLElement>();
  private perf: ClientPerf; readonly command: Command; readonly field: Field; readonly foley: Foley; readonly speech = new Speech(this); private told = false; onMenu: (open: boolean, grab?: boolean) => void = () => {};

  constructor(net: Net, stage: Stage, world: World, room: RoomState) {
    this.net = net; this.perf = new ClientPerf(net); this.stage = stage; this.world = world; this.room = room; this.command = new Command(this); this.field = new Field(this); this.foley = new Foley(world); stage.fx.onFly = (a, b) => this.birds(a, b);
    const L = $('labels'); L.replaceChildren(); this.pointLabels = world.map.points.map(p => { const e = el('div', { class: 'plbl' }, el('span', {}, (p.vp ? '★ ' : '') + p.name), el('div', { class: 'pb' }, el('i'))); L.append(e); return e; }); L.append(...this.pingLabels, this.truckLabel); this.pieceLabels = new PieceLabels(world, L);
    addEventListener('keydown', this.onKey); addEventListener('keyup', this.onKeyUp); addEventListener('blur', this.onBlur); this.last = performance.now(); requestAnimationFrame(this.frame);
  }
  dispose() { this.alive = false; this.perf.dispose(); removeEventListener('keydown', this.onKey); removeEventListener('keyup', this.onKeyUp); removeEventListener('blur', this.onBlur); this.syncWalls('', true); this.speech.clear(); this.command.dispose(); this.field.dispose(); this.foley.stop(); this.stage.units.clear(); this.stage.facing.update([]); this.stage.rally.update(null, 0); this.stage.fx.clear(); this.stage.sky.clear(); this.stage.fx.waypoints([]); this.stage.scenery.setOwners(this.world.map.points.map(() => -1)); $('labels').replaceChildren(); for (const id of ['rts', 'fps', 'labels', 'debug']) show(id, false); }
  get view() { return this.head?.view ?? null; }
  get isField() { return this.view === 'field'; }
  get frozen() { return this.room.phase !== 'playing' || this.room.paused !== '' || this.menuOpen; }
  /** an officer in the field has opened or closed the chat: everyone who sees him sees him talk */
  typing(on: boolean) { on &&= this.isField; if (on === this.told) return; this.told = on; this.net.send({ t: 'typing', on }); }
  player(id: number) { return this.room.players.find(p => p.id === id); }

  // ---------- receiving ----------
  snapshot(buf: ArrayBuffer) {
    const t0 = performance.now();
    const { head, ents } = decodeSnapshot(buf), before = this.view, now = performance.now() / 1000; this.head = head; this.team = head.team; if (head.slow) { this.world.unseen = new Set(head.slow.pieces.flatMap((s, i) => (s ? [] : [i]))); this.syncWalls(head.slow.broken, !this.slow); this.slow = head.slow; this.stage.fx.canisters(head.slow.smokes); this.stage.fx.satchels(head.slow.satchels); }
    const sample = head.T - now; // how far ahead of our clock the server's is; trust the quickest deliveries most
    if (Number.isNaN(this.offset) || Math.abs(sample - this.offset) > 0.5) { this.offset = sample; this.frames = []; } else this.offset += (sample - this.offset) * (sample > this.offset ? 0.3 : 0.02);
    if (head.T > (this.frames.at(-1)?.T ?? -1)) this.frames.push({ T: head.T, ents: new Map(ents.map(e => [e.id, e])) }); else if (this.frames.length) this.frames[this.frames.length - 1] = { T: head.T, ents: new Map(ents.map(e => [e.id, e])) };
    if (this.frames.length > 40) this.frames.shift();
    for (const e of head.ev) if (e.e === 'msg' || e.e === 'hurt' || e.e === 'hit') this.play(e); else if (e.e === 'shot' && e.at !== undefined && this.isField && e.src === head.me?.ent && !head.me.c.drive) this.birds(e.a, e.b, e.at); /* the rest of your own shot was shown when you fired */ else this.events.push({ T: head.T, e }); if (this.events.length > 400) this.events.splice(0, 200);
    if (head.me) this.field.correct(head.me);
    if (before !== head.view) { this.switchView(); this.perf.reset(); } else this.perf.snapshot(t0);
  }
  /** the server says which walls are gone; `quiet`: no dust, because it happened while we weren't looking */
  private syncWalls(key: string, quiet: boolean) {
    const changed = this.world.setBroken(key || '0'.repeat(this.world.broken.length)); if (!changed.length) return; this.stage.scenery.walls(); if (quiet) return;
    for (const [i, o] of changed.slice(0, 12).entries()) { const x = (o.x0 + o.x1) / 2, z = (o.z0 + o.z1) / 2; this.stage.fx.crumble(x, z); if (i < 3) this.foley.crumble(x, z); }
    for (const { at: [a, b, c, d], len, ob } of this.world.bridges) if (ob.broken && changed.includes(ob)) for (let t = 2; t < len; t += 4) this.stage.fx.crumble(lerp(a, c, t / len), lerp(b, d, t / len)); // all along it
  }
  reconnected() { this.offset = NaN; this.frames = []; this.field.reset(); }
  private switchView() {
    const f = this.isField; show('fps', f); show('rts', !f); show('labels', !f); show('build', this.view === 'cmd'); show('cmds', this.view === 'cmd'); this.cheats();
    this.keys.clear(); this.command.clear(); if (f) this.field.enter(); else { this.field.exit(); if (this.view === 'cmd') { const h = this.world.map.hq[this.team]; this.stage.cam.x = h.x + (this.team ? -30 : 30); this.stage.cam.z = h.z; } else this.stage.cam.x = this.stage.cam.z = 0; }
  }

  /** cheat buttons sit in the corner of the command view; officers find them in the Esc menu, where the mouse is free */
  cheats() { const r = this.room; show('debug', !this.isField && (r.sandbox || r.cheats) && !!this.player(r.you)?.host); show('debugx', r.sandbox); }

  // ---------- showing ----------
  private interpolate() {
    const F = this.frames; if (!F.length) { this.ents = []; return; } const want = performance.now() / 1000 + this.offset - DELAY, t = (this.renderT = clamp(want, F[0].T, F[F.length - 1].T)); let i = F.length - 1; while (i > 0 && F[i].T > t) i--;
    const a = F[i], b = F[Math.min(i + 1, F.length - 1)], u = b.T > a.T ? (t - a.T) / (b.T - a.T) : 0, out: Ent[] = [];
    for (const e of a.ents.values()) { const n = b.ents.get(e.id); if (!n || Math.abs(n.x - e.x) + Math.abs(n.z - e.z) > 8) { out.push({ ...e }); continue; } out.push({ ...e, x: lerp(e.x, n.x, u), z: lerp(e.z, n.z, u), yaw: e.yaw + wrapA(n.yaw - e.yaw) * u, tyaw: e.tyaw + wrapA(n.tyaw - e.tyaw) * u }); }
    this.ents = out; while (F.length > 2 && F[1].T < t - 0.5) F.shift();
  }
  /** what a shooter we can see is holding, so each gun sounds like itself */
  private gunOf(id: number) { const w = this.ents.find(e => e.id === id)?.w; return w && WEAP[w].fallMin !== undefined ? w : undefined; }
  /** any birds in the way of a shot; `at`: the moment the shooter saw, so that every page finds the same ones */
  private birds(a: Vec3, b: Vec3, at?: number) { for (const p of this.stage.sky.flight.shoot(a, b, at)) { this.stage.sky.burst(p); this.stage.fx.poof(p.x, p.y, p.z); snd('squawk', p.x, p.z); } }
  private play(e: GameEvent) {
    const fx = this.stage.fx, mine = this.head?.me?.ent, f = this.isField;
    switch (e.e) {
      case 'msg': toast(e.text); break;
      case 'hurt': this.field.hurt(e.d, e.x, e.z); break;
      case 'hit': this.field.hit(e.kill); break;
      case 'shot': this.stage.units.fired(e.src); if (f && e.src === mine && !this.head?.me?.c.drive) break; this.birds(e.a, e.b, e.at); if (e.big) fx.streak(e.a, e.b, e.team); else fx.tracer(e.a, e.b, e.team); fx.flash(e.a.x, e.a.y, e.a.z, e.big ? 0.9 : 0.6); if (e.dust) fx.dust(e.b, e.hit); snd(this.gunOf(e.src) ?? (e.big ? 'hmg' : 'rifle'), e.a.x, e.a.z); this.foley.impact(e.b, e.hit, this.ents); break;
      case 'shell': this.stage.units.fired(e.src); fx.shell(e, e.team === this.team, e.w); if (!(f && e.src === mine)) snd(e.w, e.a.x, e.a.z); break;
      case 'proj': this.stage.units.fired(e.src); fx.projectile(e.id, e.a, e.d, e.v); if (!(f && e.src === mine)) { fx.flash(e.a.x + e.d.x * 2, e.a.y, e.a.z + e.d.z * 2, 1.4); snd(e.w, e.a.x, e.a.z); } break;
      case 'boom': if (e.id) fx.endProjectile(e.id); fx.boom(e.x, e.z, e.k, e.y); if (e.fire) fx.fire(e.x, e.z, 40, 0.8); snd('boom', e.x, e.z, false, e.k); if (f) this.field.shake(e.x, e.z); break;
      case 'strike': fx.strike(e.x, e.z, e.dir, e.T, e.team === this.team || this.view === 'spec', e.team); setTimeout(() => { if (this.alive) snd('plane', e.x, e.z); }, Math.max(0, e.T - 3.5) * 1000); toast(e.team === this.team ? `Airstrike in ${Math.round(e.T)} seconds — watch for the red smoke` : 'ENEMY AIRSTRIKE — get away from the red smoke!'); break;
      case 'bomb': fx.bomb(e.x, e.z, e.dir, e.T); break;
      case 'mark': if (e.spot) toast(`${e.name} spotted ${e.what ? `${/^(enemy|house)/.test(e.what) && e.what !== 'enemy HQ' ? (/^e/.test(e.what) ? 'an ' : 'a ') : ''}${e.what}` : 'something'}`); if (!f) fx.marker(e.x, e.z, parseInt(PINGS[e.c].slice(1), 16)); else toast(`${e.name}: ${e.c} ping — follow the ${e.c} marker at the top`); break;
    }
  }
  private labels() {
    this.pieceLabels.update(this.stage, this.slow?.pieces ?? []);
    for (const L of this.pingLabels) { const pg = this.slow?.pings.find(p => p.c === L.dataset.c), s = pg && this.stage.toScreen(pg.x, this.world.ground(pg.x, pg.z), pg.z); L.hidden = !s?.ok; if (s) { L.style.left = `${s.x}px`; L.style.top = `${s.y}px`; } }
    { const e = this.ents.find(x => x.w === 'truck' && x.alive), s = e && this.stage.toScreen(e.x, this.world.ground(e.x, e.z) + 5, e.z); this.truckLabel.hidden = !s?.ok; if (s) { this.truckLabel.style.left = `${s.x}px`; this.truckLabel.style.top = `${s.y}px`; } }
    this.world.map.points.forEach((p, i) => { const s = this.stage.toScreen(p.x, this.world.ground(p.x, p.z) + (p.vp ? 8.5 : 6.5), p.z), L = this.pointLabels[i], q = this.slow?.points[i]; L.hidden = !s.ok || !q; if (!s.ok || !q) return; L.style.left = `${s.x}px`; L.style.top = `${s.y}px`; const n = L.firstChild as HTMLElement, b = L.querySelector('i')!, name = `${p.vp ? '★ ' : ''}${p.name}${q.con ? ' ⚔' : ''}`; if (n.textContent !== name) n.textContent = name; n.style.color = q.own < 0 ? '#eee' : TEAMS[q.own].css; b.style.width = `${Math.abs(q.prog)}%`; b.style.background = TEAMS[q.prog > 0 ? 0 : 1].css; });
    const here = new Set<number>(); for (const m of this.slow?.mates ?? []) { const e = m.ent ? this.ents.find(x => x.id === m.ent) : undefined, p = this.player(m.id); if (!e || !p || (!e.officer && !e.player)) continue; here.add(m.id); let L = this.mateLabels.get(m.id); if (!L) { L = el('div', { class: 'mate' }, p.name); this.mateLabels.set(m.id, L); $('labels').append(L); } const s = this.stage.toScreen(e.x, this.world.stand(e.x, e.z) + 3.6, e.z); L.hidden = !s.ok; L.style.left = `${s.x}px`; L.style.top = `${s.y}px`; L.style.color = COLORS[p.color] ?? '#fff'; }
    const spots = this.slow?.cmd?.spots ?? []; for (const p of spots) { const key = p.id + p.c; let L = this.spotLabels.get(key); if (!L) { L = el('div', { class: 'spot' }); this.spotLabels.set(key, L); $('labels').append(L); } const s = this.stage.toScreen(p.x, this.world.ground(p.x, p.z), p.z), t = `${this.player(p.id)?.name ?? 'Officer'}${p.what ? `: ${p.what}` : ''} ▾`; if (L.textContent !== t) L.textContent = t; L.hidden = !s.ok; L.style.left = `${s.x}px`; L.style.top = `${s.y}px`; L.style.color = PINGS[p.c]; }
    for (const [id, L] of this.spotLabels) if (!spots.some(p => p.id + p.c === id)) { L.remove(); this.spotLabels.delete(id); }
    const fire = this.command.zones; while (this.zoneLabels.length < fire.length) { const L = el('div', { class: 'zone' }); this.zoneLabels.push(L); $('labels').append(L); }
    this.zoneLabels.forEach((L, i) => { const f = fire[i], s = f && this.stage.toScreen(f.x, this.world.ground(f.x, f.z), f.z); L.hidden = !s?.ok; if (!s) return; const t = `${{ smoke: 'SMOKE', ping: 'PING', squad: 'IN SIGHT' }[f.by]}${f.left < 0 ? '' : ` · ${Math.ceil(f.left)} s`}`; if (L.textContent !== t) L.textContent = t; L.style.left = `${s.x}px`; L.style.top = `${s.y}px`; });
    // commanders: under every suppressed squad in view, ours or theirs. Officers see the men crawl instead
    const pins = new Map<number, { x: number; z: number; n: number; team: Team; pin: boolean }>(); for (const e of this.isField ? [] : this.ents) if (e.supp && e.alive) { const p = pins.get(e.sq); if (p) { p.x += e.x; p.z += e.z; p.n++; } else pins.set(e.sq, { x: e.x, z: e.z, n: 1, team: e.team, pin: e.pin }); }
    for (const [id, p] of pins) { let L = this.pinLabels.get(id); if (!L) { L = el('div', { class: 'pin' }); this.pinLabels.set(id, L); $('labels').append(L); } const x = p.x / p.n, z = p.z / p.n, s = this.stage.toScreen(x, this.world.stand(x, z), z); L.hidden = !s.ok; L.style.left = `${s.x}px`; L.style.top = `${s.y}px`; L.style.borderColor = TEAMS[p.team].css; const t = p.pin ? 'PINNED' : 'SUPPRESSED'; if (L.textContent !== t) { L.textContent = t; L.classList.toggle('stuck', p.pin); } }
    for (const [id, L] of this.pinLabels) if (!pins.has(id)) { L.remove(); this.pinLabels.delete(id); }
    for (const [id, L] of this.mateLabels) if (!here.has(id)) { L.remove(); this.mateLabels.delete(id); }
  }
  /** What our side can see, worked out as the server does it: hills, houses and tall grass block the view. Men standing together share one lookout. */
  private fog(dt: number) {
    if ((this.fogT -= dt) > 0) return; this.fogT = 0.15; if (this.view !== 'cmd' || this.slow?.reveal) { this.stage.scenery.setFog(null); return; }
    const h = this.world.map.hq[this.team], N = 72, at: { x: number; z: number; far: number; up: number }[] = []; for (const e of this.ents) if (e.alive && e.team === this.team) { const far = sightOf(e.w), up = e.crouch || (e.prone && e.player) ? CROUCH.eye : 1.6; if (!at.some(a => a.far >= far && a.up >= up && Math.abs(a.x - e.x) + Math.abs(a.z - e.z) < 3)) at.push({ x: e.x, z: e.z, far, up }); }
    this.stage.scenery.setFog([{ x: h.x, z: h.z, r: Array(N).fill(h.r) }, ...at.map(({ x, z, far, up }) => ({ x, z, r: Array.from({ length: N }, (_, i) => this.world.reach(x, z, Math.sin(i / N * TAU), Math.cos(i / N * TAU), far, up)) }))]);
  }
  private frame = (now: number) => {
    if (!this.alive) return; requestAnimationFrame(this.frame); const dt = Math.min(0.1, (now - this.last) / 1000), fxDt = this.room.paused ? 0 : dt; this.last = now; if (!this.head) { this.stage.render(false); return; }
    const P = this.perf; P.begin(); this.interpolate(); this.events = this.events.filter(x => { if (x.T > this.renderT) return true; this.play(x.e); return false; }); P.lap('interpolate');
    const f = this.isField, st = this.stage, me = this.head.me; let drive = 0, steer = 0, hide = 0;
    if (f) { this.field.update(dt); P.lap('control'); const c = this.field.c; if (me?.dead) hide = this.field.body; else if (c && me) { const e = this.ents.find(x => x.id === me.ent); if (c.drive) { drive = me.ent; steer = c.steer; if (e) { e.x = this.field.x; e.z = this.field.z; e.yaw = c.yaw; if (e.w === 'cannon') e.tyaw = c.yaw + c.tur; } } else hide = me.ent; } Object.assign(ears, { x: this.field.x, z: this.field.z, yaw: this.field.facing, up: 0 }); }
    else { this.command.update(dt); P.lap('control'); this.fog(dt); P.lap('fog'); Object.assign(ears, { x: st.cam.x, z: st.cam.z, yaw: Math.PI, up: st.cam.h * 0.25 }); st.poseRts(); }
    this.foley.update(this.ents, fxDt, f, f && me && !me.dead ? me.ent : 0, this.field.x, this.field.z);
    if (this.slow) st.scenery.setOwners(this.slow.points.map(p => p.own));
    st.units.sync(this.ents, { field: f, hideId: hide, driveId: drive, steer, selected: id => this.command.sel.has(id), dt: fxDt }); P.lap('units'); st.facing.update(f ? [] : this.ents, f ? null : this.command.plan); st.rally.update(f ? null : this.slow?.cmd?.rally ?? null, st.cam.h); st.fx.aura(f ? undefined : this.ents.find(e => e.w === 'truck' && e.alive)); st.sky.update(this.renderT, fxDt, f ? st.fps.position : null); st.fx.update(fxDt, f); P.lap('effects'); st.scenery.update(dt, f, this.ents); P.lap('scenery'); if (!f) this.labels(); this.speech.update(); P.lap('labels'); st.render(f); P.lap('render');
    if ((this.hud -= dt) <= 0) { this.hud = f ? 0.05 : 0.15; if (f) this.field.hud(); else this.command.hud(); text('net', `${Math.round(this.net.ping)} ms`); P.lap('hud'); }
    P.end(this.head.view, st.gpu, st.renderer.info.render);
  };

  // ---------- keys both views share ----------
  private onKey = (e: KeyboardEvent) => {
    audioInit(); if (e.code === 'Escape' && this.menuOpen) { e.preventDefault(); if (!e.repeat) this.onMenu(false, false); return; } // also with a slider in focus
    if (typing()) return;
    if (e.code === 'Tab') { e.preventDefault(); if (this.room.sandbox && !e.repeat) this.net.send({ t: 'view' }); return; }
    if (e.code === 'Enter' && !e.repeat) { e.preventDefault(); show('chatbar', true); $('chatbar').querySelector('input')!.focus(); this.keys.clear(); this.typing(true); return; }
    if (e.code === 'Escape' && !e.repeat && (this.isField || !this.command.cancel())) { this.onMenu(true); return; }
    if (this.menuOpen || e.ctrlKey || e.metaKey || e.altKey) return; if (e.code === 'Space') e.preventDefault();
    this.keys.add(e.code); if (e.repeat) return; if (this.isField) this.field.key(e.code); else this.command.key(e.code);
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.code); if (e.code.startsWith('Shift')) this.command.shiftUp(); };
  private onBlur = () => { this.keys.clear(); this.field.release(); };
}
