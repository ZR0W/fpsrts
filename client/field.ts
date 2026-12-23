// The officer's first-person view. Your own movement runs here immediately, using the same code as the server; each
// snapshot then replaces it with the server's version plus whatever you've done since, so the two can't drift apart.
import { CAP_R, clamp, COLORS, compass, CROUCH, GRENADE, isThrown, kitOf, PIECES, PINGS, PRONE, lerp, OFFICER, SATCHEL, SMOKE, SPOT_RANGE, TAU, TYPES, unitName, vehicleOf, WEAP, wrapA, type PingKind, type WeaponKey } from '../shared/defs.ts';
import { afterShot, aimDir, BTN, CMD_DT, drivePace, eyeHeight, mortarAim, spreadOf, stepControl, type Cmd, type Ctl } from '../shared/control.ts';
import { buffNote } from '../shared/lead.ts';
import { lowOf, shifting } from '../shared/stance.ts';
import type { SelfInfo } from '../shared/protocol.ts';
import { rayPost } from '../shared/world.ts';
import { snd } from './audio.ts';
import { drawMap, hpColor } from './command.ts';
import { zoomFov } from './gfx/stage.ts';
import type { Match } from './match.ts';
import { $, el, prefs, show, text, toast, typing } from './ui.ts';

const SLOT_NAME: Partial<Record<WeaponKey, string>> = { revolver: 'Revolver', grenade: 'Grenades', smoke: 'Smoke', binoc: 'Binoculars', rifle: 'Rifle', satchel: 'Satchel' };
const COVER: Record<string, [string, string]> = { house: ['house', 'Building'], '': ['open', 'No cover'], water: ['water', 'In water: exposed'], grass: ['grass', 'Tall grass'], wood: ['grass', 'Woods'], wall: ['wall', 'Low wall'], vehicle: ['vehicle', 'Vehicle'] };

/** the heading tape: pixels for each degree, and how far from its middle a ping's marker may go */
const TAPE = 4, TAPE_END = 200;

export class Field {
  /** the body we control, or the one we just died in */ body = 0;
  c: Ctl | null = null; x = 0; z = 0; private m: Match; private me: SelfInfo | null = null; private ac = new AbortController(); private ep = -1; private seq = 0; private pending: Cmd[] = []; private unsent: number[][] = []; private acc = 0; private edges = 0; private prev = { x: 0, z: 0 }; private err = { x: 0, z: 0 };
  private yaw = 0; private pitch = 0; private look = 0; private fire = false; private aim = false; private noLock = false; private zoom: Partial<Record<WeaponKey, number>> = {}; private slots = ''; private leaving = false; private map = false; private paper: HTMLCanvasElement | null = null; private red = 0; private marker = 0; private kill = false; private rumble = 0; private hurtAt: { x: number; z: number; t: number } | null = null;

  constructor(m: Match) {
    $('strip').replaceChildren(...Array.from({ length: 37 }, (_, i) => { const d = i * 15 - 90, a = (d + 360) % 360; return el('span', { class: a % 45 ? '' : 'main', css: { left: `${(d + 90) * TAPE}px` } }, a % 45 ? String(a).padStart(3, '0') : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][a / 45]); }));
    this.m = m; const o = { signal: this.ac.signal }, gl = m.stage.renderer.domElement;
    gl.addEventListener('mousedown', e => { if (!m.isField || m.menuOpen) return; if (!this.looking) { this.lock(); return; } if (this.scoped && this.c?.wpn === 'binoc' && (e.button === 0 || e.button === 2)) { this.spot(e.button ? 'green' : 'red'); return; } if (e.button === 0) { this.fire = true; this.edges |= BTN.TRIG; } if (e.button === 2) { this.aim = true; this.edges |= BTN.SETUP; } }, o);
    addEventListener('mouseup', e => { if (e.button === 0) this.fire = false; if (e.button === 2) this.aim = false; }, o);
    addEventListener('mousemove', e => {
      // browsers sometimes report one huge jump when the mouse is captured: ignore it
      if (!m.isField || !this.looking || m.frozen || !this.c || Math.abs(e.movementX) + Math.abs(e.movementY) > (document.pointerLockElement ? 400 : 120)) return;
      const k = 0.0022 * prefs.sens * (this.scoped ? zoomFov(this.magnify) / 85 : this.c.ads > 0.5 || (this.c.wpn === 'bazooka' && this.c.set > 0.5) ? 0.55 : 1); if (this.c.drive) { this.look = this.c.wpn === 'cannon' ? wrapA(this.look - e.movementX * k) : clamp(this.look - e.movementX * k, -2.7, 2.7); this.pitch = clamp(this.pitch - e.movementY * k, -0.9, 0.9); } else { this.yaw -= e.movementX * k; this.pitch = clamp(this.pitch - e.movementY * k, -1.35, 1.35); }
    }, o);
    gl.addEventListener('wheel', e => { const z = this.c && WEAP[this.c.wpn].scope; if (m.isField && z && this.scoped) this.zoom[this.c!.wpn] = clamp(this.magnify * (e.deltaY > 0 ? 1 / 1.2 : 1.2), z[0], z[1]); }, { passive: true, ...o });
    document.addEventListener('pointerlockchange', () => { this.release(); if (!document.pointerLockElement && m.isField && !this.leaving && !m.menuOpen) m.onMenu(true); this.leaving = false; }, o);
  }
  dispose() { this.exit(); this.ac.abort(); }
  private get scoped() { return !!this.c && !this.c.drive && !!WEAP[this.c.wpn].scope && this.c.ads > 0.5; }
  private get magnify() { const w = this.c?.wpn ?? 'revolver'; return this.zoom[w] ?? (WEAP[w].scope?.[0] ?? 1) * 1.5; }
  get facing() { const c = this.c; return c?.drive ? c.yaw + c.look : this.yaw; }
  private get looking() { return !!document.pointerLockElement || this.noLock; }
  lock() { try { void Promise.resolve(this.m.stage.renderer.domElement.requestPointerLock()).catch((e: Error) => { if (e.name === 'NotSupportedError') this.noLock = true; }); } catch { this.noLock = true; } }
  unlock() { if (document.pointerLockElement) { this.leaving = true; document.exitPointerLock(); } }
  enter() { this.map = false; this.red = this.marker = 0; if (navigator.userActivation?.isActive) this.lock(); }
  exit() { this.unlock(); this.release(); show('mapov', false); }
  release() { this.fire = this.aim = false; }
  reset() { this.seq = 0; this.pending = []; this.unsent = []; this.ep = -1; }
  key(code: string) { const e: Record<string, number> = { KeyE: BTN.USE, KeyR: BTN.RELOAD, KeyQ: BTN.SWITCH, Digit1: BTN.SLOT1, Digit2: BTN.SLOT2, Digit3: BTN.SLOT3, Digit4: BTN.SLOT4, Digit5: BTN.SLOT5, KeyC: BTN.CROUCH, KeyZ: BTN.PRONE }; if (e[code]) this.edges |= e[code]; }

  // ---------- server corrections ----------
  correct(me: SelfInfo) {
    const was = this.c, changed = me.ep !== this.ep, fresh = !was || this.ep < 0 || (this.me?.dead && !me.dead) || was.drive !== me.c.drive; this.me = me; this.ep = me.ep; if (me.ent) this.body = me.ent; this.pending = this.pending.filter(p => p.s > me.seq);
    const c: Ctl = { ...me.c, ammo: { ...me.c.ammo } }; if (changed && fresh) { this.yaw = me.c.yaw; this.pitch = me.c.drive ? -0.08 : 0; this.look = me.c.look; }
    if (!me.dead) for (const p of this.pending) this.run(c, p); const ox = was ? was.x : c.x, oz = was ? was.z : c.z; this.c = c;
    const ex = ox - c.x, ez = oz - c.z; if (changed || Math.hypot(this.err.x + ex, this.err.z + ez) > 3) { this.err = { x: 0, z: 0 }; this.prev = { x: c.x, z: c.z }; } else { this.err.x += ex; this.err.z += ez; this.prev.x -= ex; this.prev.z -= ez; } // glide to small corrections instead of jumping
  }
  private run(c: Ctl, p: Cmd) { if (p.b & BTN.USE) return false; const fired = stepControl(c, p, this.m.world, { supp: !!this.me?.supp, pin: !!this.me?.pin, pace: this.me?.sq?.pace, fast: !!this.me?.fast, led: this.me?.sq?.lead ? this.me.sq.type : null, kit: kitOf(this.me?.sq?.type, c.wpn) }) === 'fire'; return fired; }

  // ---------- every frame ----------
  update(dt: number) {
    const c = this.c, me = this.me; if (!c || !me) return; this.red = Math.max(0, this.red - dt * 0.8); this.marker = Math.max(0, this.marker - dt); this.rumble = Math.max(0, this.rumble - dt * 2); if (this.hurtAt && (this.hurtAt.t -= dt) <= 0) this.hurtAt = null;
    if (this.m.frozen && this.m.room.paused) this.acc = 0; else for (this.acc = Math.min(this.acc + dt, 0.25); this.acc >= CMD_DT; this.acc -= CMD_DT) this.command(c, me);
    if (this.unsent.length >= 2) { this.m.net.send({ t: 'in', rt: Math.max(0, this.m.renderT), c: this.unsent.splice(0, 30) }); }
    const fade = Math.exp(-dt * 12), u = this.acc / CMD_DT; this.err.x *= fade; this.err.z *= fade; this.x = lerp(this.prev.x, c.x, u) + this.err.x; this.z = lerp(this.prev.z, c.z, u) + this.err.z;
    const shake = this.rumble * 0.02; this.m.stage.poseFps(c, this.x, this.z, c.drive ? c.yaw : this.yaw, this.pitch + (Math.random() - 0.5) * shake, me.dead, dt, this.magnify);
    const dot = c.drive && c.wpn === 'cannon' && !me.dead ? this.m.stage.gunDot(c) : null; show('gundot', !!dot?.ok); if (dot) { $('gundot').style.left = `${dot.x}px`; $('gundot').style.top = `${dot.y}px`; $('gundot').style.width = $('gundot').style.height = `${Math.round(Math.max(12, 2 * spreadOf(c, me.supp) * innerHeight / 2 / Math.tan(this.m.stage.fps.fov * Math.PI / 360)))}px`; } this.tape(me.dead);
  }
  private command(c: Ctl, me: SelfInfo) {
    const k = this.m.keys, idle = this.m.menuOpen || typing() || this.m.frozen, on = (code: string, b: number) => (!idle && k.has(code) ? b : 0); let b = on('KeyW', BTN.FWD) | on('KeyS', BTN.BACK) | on('KeyA', BTN.LEFT) | on('KeyD', BTN.RIGHT) | on('ShiftLeft', BTN.SPRINT) | on('ShiftRight', BTN.SPRINT) | on('Space', BTN.BRAKE) | on('KeyF', BTN.SETUP);
    if (!idle) b |= this.edges | (this.fire ? BTN.FIRE : 0) | (this.aim ? BTN.ADS : 0); if (c.drive) { b |= BTN.DRIVE; if (c.wpn !== 'cannon') b &= ~(BTN.FIRE | BTN.TRIG); } this.edges = 0; if (on('KeyF', 1)) k.delete('KeyF');
    const cmd: Cmd = { s: ++this.seq, b, y: c.drive ? this.look : wrapA(this.yaw), p: this.pitch }; this.unsent.push([cmd.s, b, Math.round(cmd.y * 1e5) / 1e5, Math.round(cmd.p * 1e5) / 1e5]); cmd.y = this.unsent.at(-1)![2]; cmd.p = this.unsent.at(-1)![3]; this.pending.push(cmd); if (this.pending.length > 240) this.pending.shift(); if (me.dead) return;
    this.prev = { x: c.x, z: c.z }; const fired = this.run(c, cmd); if (c.set >= 1 && c.wpn === 'hmg') this.yaw = c.yaw; if (fired) this.shot(c);
  }
  private shot(c: Ctl) { // show it at once; the server decides what it hit
    const fx = this.m.stage.fx; const gy = this.m.world.ground(c.x, c.z); if (WEAP[c.wpn].speed) { const d = aimDir(c), r = c.drive ? 4 : 2.5; fx.flash(c.x + d.x * r, gy + (c.drive ? 2 : eyeHeight(c) - 0.25), c.z + d.z * r, c.drive ? 2.2 : 0.5); } else if (c.wpn !== 'mortar' && !isThrown(c.wpn)) { const s = spreadOf(c, !!this.me?.supp), r = () => (Math.random() * 2 - 1) * s, o = { x: c.x, y: gy + eyeHeight(c), z: c.z }, d = aimDir(c, r(), r(), r()), n = this.m.world.rayWorld(o, d), rx = -Math.cos(c.yaw) * 0.2, rz = Math.sin(c.yaw) * 0.2, a = { x: o.x + rx + d.x * 0.8, y: o.y - 0.15 + d.y * 0.8, z: o.z + rz + d.z * 0.8 }; fx[c.wpn === 'hmg' ? 'streak' : 'tracer'](a, { x: o.x + d.x * n, y: o.y + d.y * n, z: o.z + d.z * n }, this.m.team); fx.flash(a.x, a.y, a.z, 0.22); if (n < 149) fx.dust({ x: o.x + d.x * n, y: o.y + d.y * n, z: o.z + d.z * n }, false); }
    snd(c.wpn, c.x, c.z, true); afterShot(c); this.m.stage.kick();
  }
  hurt(d: number, x: number, z: number) { this.red = Math.min(1, this.red + d); this.hurtAt = { x, z, t: 1.5 }; }
  hit(kill: boolean) { this.marker = kill ? 0.4 : 0.15; this.kill = kill; }
  shake(x: number, z: number) { this.rumble = Math.min(1.5, this.rumble + 8 / (4 + Math.hypot(x - this.x, z - this.z))); }

  // ---------- HUD: no minimap, no radar, by design ----------
  hud() {
    const c = this.c, me = this.me; if (!c || !me) return; const w = WEAP[c.wpn], sq = me.sq; show('dead', me.dead); if (me.dead) text('dead', `You were killed\nA new officer arrives at HQ in ${Math.ceil(me.wait)}…`);
    text('role', c.drive ? (c.wpn === 'cannon' ? 'Tank · you drive and fire the gun' : 'Jeep · you drive, the gunner shoots') : sq ? `${TYPES[sq.type].name} · you and ${sq.n} ${sq.n === 1 ? 'man' : 'men'}${sq.lead ? ' · you lead' : ''}` : 'Officer (no squad)'); text('hpname', c.drive ? 'Health of the vehicle' : `Your own health: ${Math.ceil(me.hp * OFFICER.hp)} of ${OFFICER.hp}`); $('hp').style.width = `${me.hp * 100}%`; $('hp').style.background = hpColor(me.hp);
    text('tags', [me.rep && 'Repairing', me.pin ? 'PINNED' : me.supp && 'SUPPRESSED', !me.dead && (shifting(c) ? (c.prone ? 'Getting down…' : 'Getting up…') : ['', 'Crouching', 'Prone'][lowOf(c)]), me.fast && 'SUPPLIED: faster fire', me.heal && 'HEALING', sq && !c.drive && buffNote() && `Led: ${buffNote()}`, me.hq && 'In HQ zone'].filter(Boolean).join(' · '));
    const jeep = c.wpn === 'jeepmg'; text('wname', jeep ? 'Jeep — driving' : w.name); text('ammo', c.wpn === 'binoc' ? `${this.magnify.toFixed(1)}×` : jeep ? `${Math.round(Math.abs(drivePace(c, this.m.world)) * 3.6)} km/h` : c.wpn === 'satchel' ? (c.laid ? 'Planted' : c.satch > 0 ? 'None left' : '1 / 1') : c.rel > 0 ? 'Reloading…' : `${c.ammo[c.wpn]} / ${w.mag}`);
    text('wsub', c.wpn === 'cannon' ? `${Math.round(Math.abs(drivePace(c, this.m.world)) * 3.6)} km/h · W/S drive · A/D turn · shells land in the circle, which widens on the move` : c.wpn === 'binoc' ? 'Click: red ping · right-click: green ping · wheel zooms' : c.wpn === 'grenade' ? (c.ammo.grenade < w.mag ? `Next one in ${Math.ceil(GRENADE.again - c.nade)} s` : 'Click to throw · look up to throw further') : c.wpn === 'smoke' ? (c.ammo.smoke > 0 ? 'Click to throw · marks a target for an airstrike' : `Next one in ${Math.ceil(SMOKE.again - c.smk)} s`) : c.wpn === 'satchel' ? (c.laid ? 'Right-click to detonate, from anywhere' : c.satch > 0 ? `Next one in ${Math.ceil(c.satch)} s` : c.plant > 0 ? `Planting… ${Math.floor(c.plant / SATCHEL.plant * 100)}% · keep still` : 'Hold click to plant it at your feet') : c.wpn === 'sniper' ? 'Right-click: scope · wheel zooms' : c.wpn === 'bazooka' && !c.setting ? (c.set < 1 ? 'Right-click to kneel and aim' : 'Kneeling — click to fire, right-click to stand') : c.drive ? 'W/S throttle · A/D steer · Space brake · mouse looks around' : w.setup ? (c.setting ? (c.setTo ? 'Setting up…' : 'Packing up…') : c.set < 1 ? 'Right-click to set up' : c.wpn === 'mortar' ? `Range ${Math.round(mortarAim(c).r)} m — look up/down to adjust` : 'Set up — right-click to pack up') : '');
    this.status(c, me);
    const free = !this.looking && !this.m.menuOpen, pr = free ? 'Click to take control' : me.dead ? '' : [me.near ? (TYPES[me.near].vehicle ? `E — drive the ${TYPES[me.near].name}` : `E — join ${TYPES[me.near].name}`) : sq ? (c.drive ? 'E — get out' : 'E — leave squad') : '', this.m.room.sandbox && me.hq ? 'Tab — take command' : ''].filter(Boolean).join('   ·   '); show('prompt', !!pr); text('prompt', pr);
    $('vign').style.opacity = String(this.red * 0.8); $('supv').style.opacity = me.pin ? '0.9' : me.supp ? '0.6' : '0'; $('hitm').style.opacity = this.marker > 0 ? '1' : '0'; $('hitm').classList.toggle('kill', this.kill); $('cross').style.opacity = (c.drive && c.wpn !== 'cannon') || me.dead || this.scoped ? '0' : c.wpn === 'mortar' || c.wpn === 'satchel' || isThrown(c.wpn) || (c.ads > 0.6 && (c.wpn === 'rifle' || c.wpn === 'srifle')) ? '0.25' : '1';
    show('hurtdir', !!this.hurtAt); if (this.hurtAt) { const a = wrapA(Math.atan2(this.hurtAt.x - this.x, this.hurtAt.z - this.z) - this.facing); $('hurtdir').style.transform = `rotate(${-a}rad)`; $('hurtdir').style.opacity = String(Math.min(1, this.hurtAt.t)); }
    this.who(); const open = this.m.keys.has('KeyM'); if (open || open !== this.map) { this.map = open; show('mapov', open); if (open) this.paperMap(c); }
  }
  /** cover icon, weapon slots, the squad's condition, and the scope */
  private status(c: Ctl, me: SelfInfo) {
    const alive = !me.dead, cov = COVER[me.cov] ?? COVER['']; show('cover', alive && !c.drive); $('cover').dataset.k = cov[0]; text('covname', cov[1]);
    const kit = alive && !c.drive ? kitOf(me.sq?.type, c.wpn) : [], key = kit.join() + c.wpn; if (key !== this.slots) { this.slots = key; $('slots').replaceChildren(...(kit.length > 1 ? kit.map((k, i) => el('span', { class: k === c.wpn ? 'on' : '' }, `${i + 1} ${SLOT_NAME[k]}`)) : [])); }
    const sq = me.sq && !c.drive ? me.sq : null; show('squad', !!sq);
    if (sq) { text('sqstate', sq.lead ? { hold: 'Holding — they follow when you move away', follow: 'Moving up to you', fight: 'Fighting from where they are' }[sq.state] : 'Led by another officer'); $('sqhp').replaceChildren(...sq.hp.map(h => el('span', {}, el('i', { class: h > 0 ? '' : 'down', css: { height: `${h > 0 ? Math.max(12, h * 100) : 100}%`, background: h > 0 ? hpColor(h) : '' } })))); }
    const scope = alive && this.scoped && c.ads > 0.8; show('scope', scope); $('scope').dataset.k = c.wpn; if (scope) text('range', c.wpn === 'binoc' ? this.lookingAt(c)?.text ?? 'Nothing in range' : `${this.magnify.toFixed(1)}×`);
  }
  /** the strip along the top that shows which way you look, with a marker for each of the commander's pings. Drawn every frame, so it turns as smoothly as the view */
  private tape(dead: boolean) {
    show('tape', !dead); if (dead) return; const at = compass(this.facing); text('deg', `${String(Math.round(at) % 360).padStart(3, '0')}°`); $('strip').style.transform = `translateX(${-(at + 90) * TAPE}px)`; let last = NaN;
    for (const c of ['red', 'green'] as PingKind[]) {
      const pg = this.m.slow?.pings.find(p => p.c === c), dx = pg ? pg.x - this.x : 0, dz = pg ? pg.z - this.z : 0, d = Math.hypot(dx, dz); show(`compass-${c}`, d > 8); if (d <= 8) continue;
      const off = -wrapA(Math.atan2(dx, dz) - this.facing) * 360 / TAU * TAPE, x = clamp(off, -TAPE_END, TAPE_END), e = $(`compass-${c}`); e.style.transform = `translateX(${x}px)`; e.style.color = PINGS[c];
      e.dataset.to = off < x ? 'left' : off > x ? 'right' : 'here'; e.classList.toggle('low', Math.abs(x - last) < 50); last = x; text(`pingd-${c}`, `${Math.round(d)} m`);
    }
  }
  /** a click through the binoculars shows the commander what you are looking at */
  private spot(c: PingKind) {
    if (!this.c || this.me?.dead || this.m.frozen) return; const at = this.lookingAt(this.c); if (!at) { toast('Nothing there to ping'); return; }
    this.m.net.send({ t: 'mark', x: at.x, z: at.z, c });
  }
  /** what the binoculars are pointed at, and how far away it is */
  private lookingAt(c: Ctl): { text: string; x: number; z: number } | null {
    const W = this.m.world, o = { x: this.x, y: W.ground(this.x, this.z) + eyeHeight(c), z: this.z }, d = aimDir({ ...c, yaw: this.yaw, pitch: this.pitch, tur: 0 }), h = W.rayHit(o, d, SPOT_RANGE), b = h.ob; let t = h.t, name = t < SPOT_RANGE ? 'Ground' : '';
    if (b) { const x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2, hq = [0, 1].find(i => W.inHQ(x, z, i)); name = b.body === 'bridge' ? 'Bridge' : b.piece >= 0 ? PIECES[W.pieces[b.piece].kind] : b.hedge ? 'Tank trap' : b.house >= 0 ? (b.low ? 'Window' : 'House') : b.low ? 'Low wall' : hq === undefined ? 'House' : hq === this.m.team ? 'Your HQ' : 'Enemy HQ'; }
    if (h.post) name = { tree: 'Tree', rock: 'Rock', pole: 'Pole', leg: 'Wooden tower', flag: 'Flag', crate: 'Crate', barrel: 'Barrel', wreck: 'Wreck' }[h.post.kind];
    for (const p of W.map.points) { const k = rayPost(o, d, p.x, p.z, 0.5, p.vp ? 8 : 6, W.ground(p.x, p.z)); if (k >= 0 && k < t) { t = k; name = 'Flag'; } }
    for (const e of this.m.ents) { // a little generous, so a distant man isn't hard to pick out
      if (!e.alive || e.id === this.me?.ent) continue; const V = vehicleOf(e.w), more = Math.hypot(e.x - o.x, e.z - o.z) * 0.004, k = rayPost(o, d, e.x, e.z, (V?.hitR ?? 0.4) + more, (V?.h ?? (e.prone ? PRONE.height : e.crouch ? CROUCH.height : 1.9)) + more, W.stand(e.x, e.z)); if (k >= 0 && k < t + 0.5) { t = k; name = `${e.team === this.m.team ? 'Friendly' : 'ENEMY'} ${unitName(e.w)}`; }
    }
    if (!name) return null; const x = o.x + d.x * t, z = o.z + d.z * t, near = W.map.points.find(p => Math.hypot(p.x - x, p.z - z) < 20); return { text: `${name}${near ? ` · ${near.name}` : ''} · ${Math.round(t)} m`, x, z };
  }
  private who() { // a teammate's name, only when you look straight at them
    const me = this.me!, at = this.facing; let name = '', color = '', bd = 45; for (const m of this.m.slow?.mates ?? []) { if (!m.ent || m.ent === me.ent) continue; const e = this.m.ents.find(x => x.id === m.ent), p = this.m.player(m.id); if (!e?.alive || !p) continue; const d = Math.hypot(e.x - this.x, e.z - this.z); if (d < bd && Math.abs(wrapA(Math.atan2(e.x - this.x, e.z - this.z) - at)) < Math.max(0.03, 0.8 / d)) { bd = d; name = p.name; color = COLORS[p.color]; } } text('who', name); $('who').style.color = color;
  }
  private paperMap(c: Ctl) {
    const big = $<HTMLCanvasElement>('mapov'), size = this.m.world.map, tall = Math.round(760 * size.h / size.w); if (big.height !== tall) big.height = tall; const g = big.getContext('2d')!, W = this.m.world, { X, Z, s } = drawMap(g, W, (this.paper ??= this.m.stage.scenery.paper()), null), t = this.m.team; g.fillStyle = 'rgba(240,225,180,.18)'; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.font = '700 13px "Chakra Petch",sans-serif'; g.textAlign = 'center';
    for (const p of W.map.points) { g.strokeStyle = '#222'; g.lineWidth = 2; g.beginPath(); g.arc(X(p.x), Z(p.z), CAP_R * s, 0, TAU); g.stroke(); g.fillStyle = '#1a1a1a'; g.fillText((p.vp ? '★ ' : '') + p.name, X(p.x), Z(p.z) - CAP_R * s - 4); } W.map.hq.forEach((h, i) => g.fillText(i === t ? 'HQ' : 'ENEMY HQ', X(h.x), Z(h.z) + 4));
    g.save(); g.translate(X(this.x), Z(this.z)); g.rotate(-c.yaw); g.fillStyle = '#ffd24a'; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 9); g.lineTo(6, -6); g.lineTo(0, -2); g.lineTo(-6, -6); g.closePath(); g.fill(); g.stroke(); g.restore(); g.fillStyle = '#1a1a1a'; g.textAlign = 'left'; g.fillText('Field map — terrain only. Unit positions are not shown.', 10, g.canvas.height - 10);
  }
}
