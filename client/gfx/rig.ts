// How a man stands, walks, crawls and holds things: only sums, nothing to do with drawing, so that it can be tested by itself.
// A pose is a list of numbers (P says which is which) in the man's own space: metres, +z where he faces, +y up, +x to his left, 0 on
// the ground between his feet. aim() works out the pose he should have, settle() moves him towards it, joints() finds every
// joint. It runs for every man in every frame, so nothing here makes an object.
import type { WeaponKey } from '../../shared/defs.ts';

/** hip height, how far the hips are in front, body leaning forward, head tipped down, shoulders turned left */ const HIP = 0, HIPZ = 1, LEAN = 2, NOD = 3, TWIST = 4;
/** each ankle: x, y, z and toes pointing down (radians) */ const FL = 5, FR = 9;
/** 0: knees bend forward, 1: outward, as when crawling */ const SPLAY = 13;
/** the weapon: x, y, z from the middle of the shoulders, muzzle up, muzzle left, rolled over */ const GUN = 14;
/** 1: the weapon is where GUN says on the ground, not on the man */ const LAID = 20;
/** how much each hand has let go of the weapon, and where it is then, measured from the ground */ const FREER = 21, FREEL = 22, HANDR = 23, HANDL = 26;
/** 1 while his legs can walk, 1 while he can crawl */ const WALKS = 29, CRAWLS = 30;
/** how the ground rises: for each metre forward, and to his left */ const RISE = 31, RISEL = 32;
/** 1: the hands of a free arm swing as he walks */ const SWING = 33;
export const P = { HIP, HIPZ, LEAN, NOD, TWIST, FL, FR, SPLAY, GUN, LAID, FREER, FREEL, HANDR, HANDL, WALKS, CRAWLS, RISE, RISEL, SWING } as const;
const N = 34;

/** lengths, in metres */
export const BONE = { thigh: 0.43, shin: 0.42, arm: 0.29, fore: 0.3, ankle: 0.09, hipX: 0.1, neck: 0.57, shoulderX: 0.225, shoulderY: 0.49 };
const B = BONE;

// ---------- the ways a body can be ----------
type Body = Partial<Record<'hip' | 'hipz' | 'lean' | 'nod' | 'twist' | 'splay' | 'walks' | 'crawls', number>> & { l?: number[]; r?: number[] };
/** l and r: left and right ankle */
const body = (o: Body) => { const a = new Float64Array(N); a[HIP] = o.hip ?? 0.95; a[HIPZ] = o.hipz ?? 0; a[LEAN] = o.lean ?? 0.06; a[NOD] = o.nod ?? 0.05; a[TWIST] = o.twist ?? 0; a[SPLAY] = o.splay ?? 0; a[WALKS] = o.walks ?? 0; a[CRAWLS] = o.crawls ?? 0; a.set(o.l ?? [0.13, B.ankle, 0.08, 0], FL); a.set(o.r ?? [-0.14, B.ankle, -0.08, 0], FR); return a; };
const BODY = {
  stand: body({ walks: 1 }),
  /** a player ducking: about 1.15 m to the top of his helmet */ crouch: body({ hip: 0.42, hipz: -0.14, lean: 0.72, nod: 0.12, walks: 1, l: [0.16, B.ankle, 0.2, 0], r: [-0.17, 0.13, -0.2, 0.5] }),
  kneel: body({ hip: 0.5, lean: 0.12, l: [0.13, B.ankle, 0.4, 0], r: [-0.14, 0.12, -0.42, 1.1] }),
  /** beside a mortar */ server: body({ hip: 0.5, lean: 0.42, nod: 0.3, l: [0.2, B.ankle, 0.36, 0], r: [-0.16, 0.12, -0.42, 1.1] }),
  /** behind a machine gun on its tripod */ gunner: body({ hip: 0.74, hipz: -0.12, lean: 0.42, nod: 0.08, l: [0.18, B.ankle, 0.2, 0], r: [-0.2, B.ankle, -0.42, 0.25] }),
  /** flat on the ground: his head is where he is, as his eyes are if he is you, and his legs behind it */ prone: body({ hip: 0.16, hipz: -0.75, lean: 1.45, nod: 0.35, splay: 1, crawls: 1, l: [0.24, 0.08, -1.53, 1.35], r: [-0.26, 0.08, -1.5, 1.35] }),
  /** pinned: flat, with his face in the dirt */ cower: body({ hip: 0.14, hipz: -0.75, lean: 1.5, nod: 1.35, splay: 0.5, l: [0.17, 0.08, -1.56, 1.4], r: [-0.2, 0.08, -1.54, 1.4] }),
  /** pinned in the water, where he can't lie down */ duck: body({ hip: 0.4, hipz: -0.1, lean: 0.95, nod: 1.15, l: [0.14, B.ankle, 0.22, 0], r: [-0.15, 0.12, -0.44, 1.1] }),
  seat: body({ hip: 0, lean: -0.05, l: [0.13, -0.25, 0.62, -0.3], r: [-0.13, -0.25, 0.62, -0.3] }),
  onFace: body({ hip: 0.13, hipz: 0.35, lean: 1.52, nod: 1.35, splay: 0.6, l: [0.2, 0.07, -0.42, 1.4], r: [-0.13, 0.07, -0.48, 1.4] }),
  onBack: body({ hip: 0.13, hipz: -0.35, lean: -1.52, nod: -1.4, l: [0.15, 0.09, 0.36, -1], r: [-0.24, 0.09, 0.42, -1.1] }),
};
type BodyName = keyof typeof BODY;

// ---------- the ways to hold each weapon ----------
/** at: where the right hand's place on the weapon is, from the middle of his shoulders, and its angles. r, l: where the hands go on it; null: that arm hangs, and swings as he walks */
interface Hold { at: number[]; twist: number; r: number[] | null; l: number[] | null; laid?: boolean }
const hold = (at: number[], twist: number, r: Hold['r'], l: Hold['l'], laid = false): Hold => ({ at, twist, r, l, laid });
type Ways = { /** standing about */ rest: Hold; /** on the move */ carry: Hold; /** firing, or ready to */ aim: Hold; /** set up */ up?: Hold; /** flat on his belly */ low?: Hold; /** flat on his belly at a weapon that is set up */ flat?: Hold };
const PISTOL = [0.045, -0.06, 0.015], G = [0, -0.03, -0.01], RF = [0, -0.035, 0.31], long = (reach: number): Ways => ({
  rest: hold([-0.13, -0.27, 0.13, -0.3, 0.55, 0], -0.12, G, RF), carry: hold([-0.13, -0.33, 0.16, 0.55, 0.95, 0.2], -0.05, G, RF), aim: hold([-0.13, 0.0, 0.27, 0, 0.06, 0], -0.5, G, [0, -0.035, reach]), low: hold([-0.12, 0.02, 0.22, 0.0, 0.04, 0], -0.25, G, [0, -0.035, 0.27]),
});
const free = null, hand: Ways = { rest: hold([-0.24, -0.38, 0.22, 0, 0, 0], 0, [0, 0, 0], free), carry: hold([-0.27, -0.2, 0.24, 0, 0, 0], 0, [0, 0, 0], free), aim: hold([-0.33, 0.14, -0.1, 0, 0, 0], -0.3, [0, 0, 0], free) }, both = (h: Hold): Ways => ({ rest: h, carry: h, aim: h });
const tubeUp = hold([-0.235, 0.155, 0.07, 0.1, 0.04, 0], -0.08, [0, -0.1, 0.12], [0, -0.09, 0.32]);
const WAYS: Partial<Record<WeaponKey, Ways>> & { rifle: Ways } = {
  rifle: long(0.33), sniper: long(0.33), srifle: long(0.33), ssmg: { ...long(0.28), carry: hold([-0.13, -0.33, 0.16, 0.45, 0.85, 0.2], -0.05, G, [0, -0.03, 0.27]), rest: hold([-0.13, -0.27, 0.15, -0.3, 0.5, 0], -0.12, G, [0, -0.03, 0.28]) },
  // in both hands, the left one round the right: low in front of him, and at arm's length to fire
  revolver: { rest: hold([-0.05, -0.3, 0.27, -0.6, 0.1, 0], 0, [0, -0.05, 0], PISTOL), carry: hold([-0.08, -0.22, 0.3, -0.25, 0.25, 0], 0, [0, -0.05, 0], PISTOL), aim: hold([-0.03, 0.1, 0.48, 0, 0.02, 0], 0, [0, -0.05, 0], PISTOL), low: hold([-0.02, 0.12, 0.42, 0, 0, 0], 0, [0, -0.05, 0], PISTOL) },
  bazooka: { rest: tubeUp, carry: hold([-0.235, 0.155, 0.02, 0.2, 0.04, 0], 0, [0, -0.1, 0.12], free), aim: tubeUp, up: hold([-0.235, 0.155, 0.1, 0, 0, 0], -0.15, [0, -0.1, 0.12], [0, -0.09, 0.32]), low: hold([-0.2, 0.05, 0.13, 0.05, 0.1, 0], -0.1, [0, -0.1, 0.12], [0, -0.09, 0.32]) },
  hmg: { ...both(hold([-0.25, 0.17, -0.42, 0.12, 0.05, 0], 0, [0, -0.06, 0.62], free)), up: hold([0, 1.13, 0.5, 0, 0, 0], 0, [-0.075, 0, -0.02], [0.075, 0, -0.02], true), flat: hold([0, 0.42, 0.5, 0, 0, 0], 0, [-0.075, 0, -0.02], [0.075, 0, -0.02], true), low: hold([-0.12, -0.06, 0.2, 0.02, 0.1, 0], 0, [0, 0, 0], [0, -0.08, 0.3]) },
  mortar: { ...both(hold([-0.25, 0.125, -0.02, 0.16, 0.06, 0], 0, [0, -0.06, 0.22], free)), up: hold([0, 0, 0.4, 0, 0, 0], -0.1, [-0.065, 0.74, 0.34], [0.065, 0.56, 0.25], true), flat: hold([0, 0, 0.4, 0, 0, 0], 0, free, free, true), low: hold([-0.2, 0.0, 0.32, 0, 0.35, 0], 0, [0, -0.06, -0.1], [0, -0.06, 0.1]) },
  binoc: { ...both(hold([0, 0.245, 0.22, 0, 0, 0], 0, [-0.055, -0.02, 0.02], [0.055, -0.02, 0.02])), low: hold([0, 0.2, 0.3, 0, 0, 0], 0, [-0.055, -0.02, 0.02], [0.055, -0.02, 0.02]) },
  grenade: hand, smoke: hand, satchel: { rest: hold([-0.02, -0.33, 0.27, 0, 0, 0], 0, [-0.06, 0, 0], [0.06, 0, 0]), carry: hold([-0.27, -0.5, 0.06, 0, 0, 0], 0, [0, 0, 0], free), aim: hold([-0.02, -0.33, 0.27, 0, 0, 0], 0, [-0.06, 0, 0], [0.06, 0, 0]) },
};
const RIFLE = WAYS.rifle;

/** what a man is doing, as far as his looks go */
export interface Doing { w: WeaponKey; /** metres a second, in his own size */ speed: number; alive: boolean; up: boolean; low: boolean; pin: boolean; crouch: boolean; /** kneels when he stands still: the crew round a gun that is set up */ kneel: boolean; /** has fired a moment ago */ firing: boolean; /** lying down, with something behind him that his legs would go through */ cramped: boolean; /** which way he falls */ front: boolean; variant: number; /** speaking to his men, with a hand to help */ talk?: boolean }
export interface Man { /** the pose, moving smoothly towards the one it should have */ p: Float64Array; /** where in his stride he is, 0 to 1 */ phase: number; /** 1 while he moves on foot */ go: number; /** his speed, forward and to the left, smoothed */ vf: number; vl: number; /** 1 just after a shot */ kick: number; /** 1 while he talks, and in between as he starts and stops */ talk: number; hold: Hold; /** the last hold with that hand on the weapon */ gripR: number[]; gripL: number[] }
export const man = (): Man => ({ p: BODY.stand.slice(), phase: 0, go: 0, vf: 0, vl: 0, kick: 0, talk: 0, hold: RIFLE.rest, gripR: G, gripL: RF });

const to = new Float64Array(N); let talks = false;
/** only a man on his feet or crouching talks with his hand, and not while he shoots or works a gun that is set up */
const speaking = (d: Doing, b: BodyName) => !!d.talk && d.alive && !d.firing && (b === 'stand' || b === 'crouch');
/** the pose for what he is doing goes to `to`, and whether he talks in it to `talks` */
function aim(m: Man, d: Doing) {
  const still = d.speed < 0.35, stuck = d.pin && still && !d.firing, set = d.up && !!(WAYS[d.w] ?? RIFLE).up; let b: BodyName, h: Hold; const W = WAYS[d.w] ?? RIFLE;
  if (!d.alive) b = d.front ? 'onFace' : 'onBack'; else if (d.low) b = stuck && !d.firing ? 'cower' : 'prone'; else if (set) b = stuck ? 'duck' : d.w === 'hmg' ? 'gunner' : d.w === 'mortar' ? 'server' : 'kneel'; else if (stuck) b = 'duck'; else if (d.crouch) b = 'crouch'; else b = d.kneel && still ? 'kneel' : 'stand';
  const flat = b === 'prone' || b === 'cower'; h = set && !flat ? W.up! : set && W.flat ? W.flat : flat ? W.low ?? W.rest : d.firing && d.speed < 4 ? W.aim : still ? (b === 'kneel' || b === 'crouch' ? W.aim : W.rest) : W.carry;
  talks = speaking(d, b); if (talks) h = W.rest; // his weapon hangs from one hand meanwhile
  to.set(BODY[b]); if (flat && set && d.w === 'hmg') { to[HIPZ] += 0.4; to[FL + 2] += 0.4; to[FR + 2] += 0.4; } // up to the grips of his gun
  if (flat && d.cramped) { to[SPLAY] = 1; to[HIPZ] += 0.2; to[FL] = 0.4; to[FR] = -0.4; to[FL + 2] = to[HIPZ] - 0.1; to[FR + 2] = to[HIPZ] - 0.16; } // legs drawn up beside him
  to[TWIST] += h.twist * (b === 'stand' || b === 'kneel' || b === 'crouch' ? 1 : 0.5); for (let i = 0; i < 6; i++) to[GUN + i] = h.at[i]; to[LAID] = h.laid ? 1 : 0; to[FREER] = h.r ? 0 : 1; to[FREEL] = h.l ? 0 : 1; to[SWING] = 1; if (h.r) m.gripR = h.r; if (h.l) m.gripL = h.l; m.hold = h;
  const hands = (rx: number, ry: number, rz: number, lx: number, ly: number, lz: number) => { to[FREER] = to[FREEL] = 1; to[SWING] = 0; to[HANDR] = rx; to[HANDR + 1] = ry; to[HANDR + 2] = rz; to[HANDL] = lx; to[HANDL + 1] = ly; to[HANDL + 2] = lz; }, lay = (x: number, y: number, z: number, yaw: number) => { to[LAID] = 1; to[GUN] = x; to[GUN + 1] = y; to[GUN + 2] = z; to[GUN + 3] = 0; to[GUN + 4] = yaw; to[GUN + 5] = Math.PI / 2; };
  to[HANDR] = -0.33; to[HANDR + 1] = to[HIP] + 0.02; to[HANDR + 2] = 0.08; to[HANDL] = 0.33; to[HANDL + 1] = to[HIP] + 0.02; to[HANDL + 2] = 0.08;
  if (b === 'prone' && !h.r) hands(-0.2, 0.06, 0.1, 0.2, 0.06, 0.12); else if (b === 'prone' && !h.l) { to[HANDL] = 0.2; to[HANDL + 1] = 0.06; to[HANDL + 2] = 0.07; to[SWING] = 0; }
  if (talks) { // the left hand in front of his shoulder, wherever that is in this pose; joints() moves it about
    const a = to[LEAN]; to[FREEL] = 1; to[SWING] = 0; to[HANDL] = 0.3; to[HANDL + 1] = to[HIP] + B.shoulderY * Math.cos(a) - 0.02; to[HANDL + 2] = to[HIPZ] + B.shoulderY * Math.sin(a) + 0.36; to[TWIST] = to[TWIST] * 0.5 - 0.06; to[NOD] -= 0.04; if (d.w === 'binoc') { to[GUN + 1] -= 0.36; to[GUN + 2] += 0.04; } // the glasses down from his eyes
  }
  if (!d.alive) { const v = d.variant; if (d.front) hands(-0.42 - v * 0.1, 0.05, 0.75 + v * 0.35, 0.5, 0.05, 1.15 - v * 0.5); else hands(-0.62, 0.05, -0.75 - v * 0.35, 0.45 - v * 0.15, 0.05 + v * 0.2, -0.45 + v * 0.05); to[FL] += v * 0.12; to[TWIST] = (v - 0.5) * 0.3; lay(d.front ? -0.62 : 0.72, 0.06, d.front ? 0.1 : -0.5, 0.5 + v); }
  else if (b === 'cower') { const z = to[HIPZ] + 0.74, y = 0.32; hands(-0.12, y, z, 0.12, y, z); if (!set) lay(-0.42, 0.05, to[HIPZ] + 0.45, 0.12); }
  else if (b === 'duck') { hands(-0.12, 0.94, 0.58, 0.12, 0.94, 0.58); if (!set) lay(-0.5, 0.05, -0.1, 0.15); }
}

const near = (a: number, b: number, k: number) => a + (b - a) * k;
/** one step of time. rise, risel: how the ground slopes, forward and to his left. moved: metres covered since the last frame, in his own size */
export function settle(m: Man, d: Doing, dt: number, moved: number, rise: number, risel: number, dead: number) {
  aim(m, d); to[RISE] = rise; to[RISEL] = risel; const p = m.p, k = d.alive ? 1 - Math.exp(-9 * dt) : 1 - Math.exp(-(3 + dead * 26) * dt); for (let i = 0; i < N; i++) p[i] += (to[i] - p[i]) * k; // the dead fall faster and faster
  m.talk = near(m.talk, talks ? 1 : 0, 1 - Math.exp(-6 * dt)); m.kick = Math.max(0, m.kick - dt * 6); m.go = near(m.go, d.alive ? Math.min(1, Math.max(0, (d.speed - 0.2) / 0.5)) : 0, 1 - Math.exp(-14 * dt)); if (moved > 0) m.phase = (m.phase + moved / stride(d.speed, p[CRAWLS], bent(p))) % 1;
}
/** at once, without waiting for it to settle */
export function put(m: Man, d: Doing) { aim(m, d); m.p.set(to); }

/** metres covered by a left and a right step together: longer the faster he goes */
export const stride = (v: number, crawl: number, bent = 0) => near((v < 0.4 ? 0.95 : 0.75 + 0.5 * v) * (1 - 0.85 * bent), 0.8, crawl);
/** how deep he crouches: 0 upright. A crouching man takes shorter steps */
const bent = (p: Float64Array) => p[WALKS] * Math.max(0, 1 - p[HIP] / 0.7);
/** the share of a stride each foot spends on the ground: walking more than half, running less */
export const planted = (v: number) => { const k = Math.min(1, Math.max(0, (v - 1.5) / 2)); return 0.62 - 0.27 * k * k * (3 - 2 * k); };

// ---------- joints ----------
/** Every joint, in the man's own space, three numbers each. Hips and shoulders: left first */
export const J = { hipL: 0, kneeL: 3, ankleL: 6, hipR: 9, kneeR: 12, ankleR: 15, shoulderL: 18, elbowL: 21, handL: 24, shoulderR: 27, elbowR: 30, handR: 33, hips: 36, neck: 39, gun: 42 } as const;
export const at = new Float64Array(45);
/** Directions, three numbers each: the body's left, up and forward; the head's; the weapon's; and where each foot points */
export const D = { bodyX: 0, bodyY: 3, bodyZ: 6, headX: 9, headY: 12, headZ: 15, gunX: 18, gunY: 21, gunZ: 24, toeL: 27, toeR: 30 } as const;
export const dir = new Float64Array(33);

/** Two bones from a joint (at a) that must reach t: the middle joint goes to a + 3 and the end to a + 6, bending towards h. Out of reach, it points there */
export function reach(a: number, tx: number, ty: number, tz: number, l1: number, l2: number, hx: number, hy: number, hz: number) {
  const ax = at[a], ay = at[a + 1], az = at[a + 2]; let ux = tx - ax, uy = ty - ay, uz = tz - az; const far = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1e-6, n = Math.min(l1 + l2 - 0.002, Math.max(Math.abs(l1 - l2) + 0.02, far)); ux /= far; uy /= far; uz /= far;
  const s = (l1 * l1 - l2 * l2 + n * n) / (2 * n), r = Math.sqrt(Math.max(0, l1 * l1 - s * s)), k = hx * ux + hy * uy + hz * uz; hx -= k * ux; hy -= k * uy; hz -= k * uz; const h = r / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1);
  at[a + 3] = ax + ux * s + hx * h; at[a + 4] = ay + uy * s + hy * h; at[a + 5] = az + uz * s + hz * h; at[a + 6] = ax + ux * n; at[a + 7] = ay + uy * n; at[a + 8] = az + uz * n;
}

let footA = 0, footY = 0, footT = 0;
/** Where a foot is at a moment of its stride: how far ahead of the hips, how high, and how far its toes point down.
 *  While it is on the ground it goes back exactly as fast as the man goes forward, so it stays where it was put. half: half the way it goes on the ground */
function step(u: number, on: number, half: number, run: number) {
  if (u < on) { const t = u / on, off = Math.max(0, (t - 0.55) / 0.45); footA = half * (1 - 2 * t); footY = off * off * (0.1 + 0.07 * run); footT = off * off * (0.6 + 0.4 * run) - 0.3 * Math.max(0, 1 - t * 6) * (1 - run); }
  else { const t = (u - on) / (1 - on), e = t * t * (3 - 2 * t), a = Math.sin(Math.PI * t); footA = half * (2 * e - 1); footY = (1 - t) * (1 - t) * (0.1 + 0.07 * run) + Math.max(0, a) * (0.06 + 0.24 * run * (1 - t * 0.6)); footT = near(0.6 + 0.4 * run, -0.3 * (1 - run), Math.min(1, t * 1.3)); }
}

/** works out `at` and `dir` for a man */
export function joints(m: Man, time: number) {
  const p = m.p, go = m.go, walks = p[WALKS] * go, crawls = p[CRAWLS] * go, v = Math.sqrt(m.vf * m.vf + m.vl * m.vl), run = Math.min(1, Math.max(0, (v - 1.6) / 1.8)), ph = m.phase * 2 * Math.PI, rise = p[RISE], risel = p[RISEL], tall = Math.min(1, p[HIP] / 0.9), duck = go * bent(p);
  // hips: up and down twice a stride, and from side to side once
  const bob = walks * (near(0.018, 0.045, run) * Math.sin(2 * ph + near(-0.6, 1.1, run)) - 0.04 - 0.045 * run - 0.015 * Math.max(0, v - 4)), sway = walks * Math.sin(ph) * near(0.025, 0.012, run) + crawls * Math.sin(ph) * 0.03, flat = Math.min(1, Math.abs(p[LEAN]) / 1.2) * (p[HIP] < 0.45 ? 1 : 0), slope = Math.atan(rise) * flat;
  const breath = (1 - go) * Math.sin(time * 1.7) * 0.008, lean = p[LEAN] - slope + walks * tall * (0.05 + 0.045 * v) * (v ? m.vf / v : 0) + duck * 0.65 + breath, twist = p[TWIST] - walks * Math.sin(ph + 0.6) * near(0.07, 0.16, run) + crawls * Math.sin(ph) * 0.16, hx = sway, hz = p[HIPZ], hy = p[HIP] + duck * 0.52 + bob * tall + (hz * rise) * Math.max(flat, p[LAID] * 0);
  const c = Math.cos(lean), s = Math.sin(lean), ct = Math.cos(twist), st = Math.sin(twist), roll = crawls * Math.sin(ph) * 0.1, cr = Math.cos(roll), sr = Math.sin(roll);
  // the body: rolled, turned about the spine, then leant forward
  const X0 = ct * cr, X1 = sr, X2 = -st * cr, Y0 = -sr * ct, Y1 = cr, Y2 = st * sr, bx = X0, by = X1 * c - X2 * s, bz = X1 * s + X2 * c, ux = Y0, uy = Y1 * c - Y2 * s, uz = Y1 * s + Y2 * c; dir[0] = bx; dir[1] = by; dir[2] = bz; dir[3] = ux; dir[4] = uy; dir[5] = uz; dir[6] = by * uz - bz * uy; dir[7] = bz * ux - bx * uz; dir[8] = bx * uy - by * ux;
  at[36] = hx; at[37] = hy; at[38] = hz; at[39] = hx + ux * B.neck; at[40] = hy + uy * B.neck; at[41] = hz + uz * B.neck; const cx = hx + ux * B.shoulderY, cy = hy + uy * B.shoulderY, cz = hz + uz * B.shoulderY;
  at[18] = cx + bx * B.shoulderX; at[19] = cy + by * B.shoulderX; at[20] = cz + bz * B.shoulderX; at[27] = cx - bx * B.shoulderX; at[28] = cy - by * B.shoulderX; at[29] = cz - bz * B.shoulderX;
  { const nod = p[NOD] - slope + m.talk * (0.07 * Math.sin(time * 5.2) + 0.05 * Math.sin(time * 2.3 + 1)), a = Math.cos(nod), b = Math.sin(nod); dir[9] = 1; dir[10] = dir[11] = 0; dir[12] = 0; dir[13] = a; dir[14] = b; dir[15] = 0; dir[16] = -b; dir[17] = a; }
  // legs: each foot along the way he goes, whichever way he faces
  const on = near(planted(v), 0.6, crawls), half = stride(v, p[CRAWLS], bent(p)) * on / 2, ex = v > 0.01 ? m.vl / v : 0, ez = v > 0.01 ? m.vf / v : 1;
  for (let i = 0; i < 2; i++) {
    const F = i ? FR : FL, a = i ? 9 : 0, side = i ? -1 : 1, u = (m.phase + i * 0.5) % 1; at[a] = hx + side * B.hipX * (p[SPLAY] > 0.5 ? cr : 1); at[a + 1] = hy - 0.02; at[a + 2] = hz; let x = p[F], y = p[F + 1], z = p[F + 2], t = p[F + 3], splay = p[SPLAY];
    if (walks > 0.001) { step(u, on, half, run); const w = walks; x = near(x, side * near(0.11, 0.07, run) + ex * footA, w); y = near(y, B.ankle + footY, w); z = near(z, ez * footA - 0.05 * run + hz * 0.6, w); t = near(t, footT, w); }
    if (crawls > 0.001) { // the knee comes up beside him, then pushes
      const q = u < on ? 1 - 2 * u / on : 2 * (u - on) / (1 - on) - 1; x += side * crawls * (0.1 + 0.1 * q); z += crawls * (0.2 + 0.2 * q); y += crawls * (u < on ? 0 : 0.03); splay = 1; }
    y += x * risel + z * rise; reach(a, x, y, z, B.thigh, B.shin, side * (0.12 + splay * 0.9), -0.05 - splay * 0.35, 1 - splay * 0.75); if (at[a + 4] < 0.07 + at[a + 5] * rise + at[a + 3] * risel) at[a + 4] = 0.07 + at[a + 5] * rise + at[a + 3] * risel;
    const o = i ? 30 : 27; t -= Math.atan(rise) * (1 - walks * (u < on ? 0 : 1)); dir[o] = side * 0.12; dir[o + 1] = -Math.sin(t); dir[o + 2] = Math.cos(t);
  }
  // the weapon: on the man, or on the ground
  const laid = p[LAID], held = 1 - laid, swing = walks * held, gx = p[GUN] + cx * held + swing * Math.sin(ph) * 0.025, gz = p[GUN + 2] + cz * held - m.kick * 0.05 * held + crawls * held * Math.sin(ph) * 0.09, gy = p[GUN + 1] + cy * held + (gx * risel + gz * rise) * laid - swing * Math.abs(Math.sin(ph)) * 0.02, pitch = p[GUN + 3] + m.kick * 0.05 * held + slope * held, yaw = p[GUN + 4] + swing * Math.sin(ph + 0.6) * 0.09 + crawls * held * (0.35 + Math.sin(ph) * 0.18), tilt = p[GUN + 5];
  { const cp = Math.cos(pitch), sp = Math.sin(pitch), cy2 = Math.cos(yaw), sy = Math.sin(yaw), ro = Math.cos(tilt), rs = Math.sin(tilt); // z along the barrel; x to its left before it is rolled over
    const zx = sy * cp, zy = sp, zz = cy2 * cp, lx = cy2, lz = -sy, vx = -sp * sy, vy = cp, vz = -sp * cy2; dir[24] = zx; dir[25] = zy; dir[26] = zz; dir[18] = lx * ro + vx * rs; dir[19] = vy * rs; dir[20] = lz * ro + vz * rs; dir[21] = vx * ro - lx * rs; dir[22] = vy * ro; dir[23] = vz * ro - lz * rs; }
  at[42] = gx; at[43] = gy; at[44] = gz;
  // arms: hands to the weapon, or wherever they are free to go
  for (let i = 0; i < 2; i++) {
    const a = i ? 27 : 18, g = i ? m.gripR : m.gripL, side = i ? -1 : 1, loose = p[i ? FREER : FREEL], H = i ? HANDR : HANDL; let x = gx + dir[18] * g[0] + dir[21] * g[1] + dir[24] * g[2], y = gy + dir[19] * g[0] + dir[22] * g[1] + dir[25] * g[2], z = gz + dir[20] * g[0] + dir[23] * g[1] + dir[26] * g[2];
    if (loose > 0.001) { const sw = Math.sin(ph) * -side * walks * p[SWING]; let fx = p[H], fy = p[H + 1], fz = p[H + 2]; fx -= side * walks * 0.05 * run; fy += (bob + Math.abs(sw) * 0.05 + walks * run * 0.18) * p[SWING]; fz += sw * near(0.24, 0.3, run) + s * 0.4 * p[SWING]; if (!i && m.talk > 0.001) { const t = m.talk; fx += t * (0.1 * Math.sin(time * 2.9) + 0.03 * Math.sin(time * 6.1)); fy += t * (0.09 * Math.sin(time * 4.3 + 0.8) + 0.04 * Math.sin(time * 1.7)); fz += t * 0.06 * Math.sin(time * 3.7 + 2); } fy += (fx * risel + fz * rise) * (1 - p[SWING]); x = near(x, fx, loose); y = near(y, fy, loose); z = near(z, fz, loose); }
    if (crawls > 0.001 && !i) { const q = Math.sin(ph); x = near(x, 0.27, crawls); z = near(z, cz + 0.33 + 0.17 * q, crawls); y = near(y, 0.06 + Math.max(0, Math.cos(ph)) * 0.05 + z * rise + x * risel, crawls); } // the left arm pulls while the right leg pushes
    reach(a, x, y, z, B.arm, B.fore, side * (0.45 + flat * 0.5), -1, -0.25 + flat * 0.3); const low = 0.05 + at[a + 5] * rise + at[a + 3] * risel; if (at[a + 4] < low) at[a + 4] = low;
  }
}
