// One player's body: walking, aiming, reloading, setting up, driving. The server runs this for real; the client runs the
// very same code ahead of time so your own movement feels instant, then replays it on top of each server correction.
import { CROUCH, GRENADE, PRONE, SATCHEL, SMOKE, isThrown, SUPPLY, VIEW, PINNED, STUCK, clamp, lerp, PLAYER, turn, vehicleOf, WEAP, WEAPON_KEYS, wrapA, type WeaponKey } from './defs.ts';
import { gunArc, loadRate, setupTime, type Led } from './lead.ts';
import { eyesOf, onFeet, shifting, stepStance, type Stance } from './stance.ts';
import type { Vec3, World } from './world.ts';

export const CMD_DT = 1 / 60;
export const BTN = { FWD: 1, BACK: 2, LEFT: 4, RIGHT: 8, SPRINT: 16, FIRE: 32, TRIG: 64, ADS: 128, SETUP: 256, RELOAD: 512, SWITCH: 1024, USE: 2048, BRAKE: 4096, DRIVE: 8192, SLOT1: 16384, SLOT2: 32768, SLOT3: 65536, SLOT4: 131072, /** pressed once: down, or up again */ CROUCH: 262144, SLOT5: 524288, /** pressed once: flat on the ground, or up again */ PRONE: 1048576 } as const;
export const BTN_ALL = 2097151;
/** s: sequence number, b: buttons, y: yaw (or the look offset while driving), p: pitch */
export interface Cmd { s: number; b: number; y: number; p: number }
export interface Ctl extends Stance {
  x: number; z: number; yaw: number; pitch: number; wpn: WeaponKey; ammo: Record<WeaponKey, number>;
  cd: number; rel: number; ads: number; set: number; setting: boolean; setTo: boolean; setDir: number;
  drive: boolean; vel: number; steer: number; look: number; moving: boolean; kick: number;
  /** tank: where the gun points, relative to the hull; it trails behind where you look */ tur: number;
  /** seconds spent so far on getting the next grenade, and the next smoke canister */ nade: number; smk: number;
  /** satchel charge. plant: seconds spent so far on planting one; laid: one is on the ground; satch: seconds until the next can be planted */ plant: number; laid: boolean; satch: number;
}
export const fullAmmo = () => Object.fromEntries(WEAPON_KEYS.map(k => [k, WEAP[k].mag])) as Record<WeaponKey, number>;
export const newCtl = (x: number, z: number, yaw: number, wpn: WeaponKey = 'revolver'): Ctl => ({
  x, z, yaw, pitch: 0, wpn, ammo: fullAmmo(), cd: 0, rel: 0, ads: 0, set: 0, setting: false, setTo: false, setDir: 0,
  drive: false, vel: 0, steer: 0, look: 0, moving: false, kick: 0, tur: 0, nade: 0, smk: 0, crouch: false, prone: false, lie: 0, plant: 0, laid: false, satch: 0,
});
export type FireResult = 'fire' | 'setup' | /** a satchel charge has been planted here */ 'plant' | /** or set off */ 'detonate' | null;

export function stepControl(c: Ctl, cmd: Cmd, world: World, env: { supp: boolean; pin?: boolean; /** on foot: what his squad's buffs make of it (×) */ pace?: number; /** near a supply truck */ fast?: boolean; /** the kind of squad he leads, if he leads one */ led?: Led; kit: readonly WeaponKey[] }): FireResult {
  const dt = CMD_DT, b = cmd.b, on = (m: number) => (b & m) !== 0;
  c.pitch = clamp(cmd.p, -1.35, 1.35);
  if (c.drive) {
    onFeet(c); c.plant = 0; stepDrive(c, cmd, world); if (c.wpn !== 'cannon') return null;
    c.pitch = clamp(c.pitch, -0.3, 0.35); tickGun(c, env.fast); return on(BTN.DRIVE) && on(BTN.TRIG | BTN.FIRE) ? pull(c) : null;
  }
  if (on(BTN.DRIVE)) return null; // sent before we stepped out of the jeep
  const w = WEAP[c.wpn];
  c.yaw = wrapA(cmd.y);
  if (on(BTN.SETUP) && w.setup && !c.setting && c.rel <= 0) { c.setTo = c.set < 0.5; c.setting = true; if (c.setTo) c.setDir = c.yaw; }
  if (c.setting) { c.set = clamp(c.set + (c.setTo ? 1 : -1) * dt / setupTime(env.led), 0, 1); if (c.set === (c.setTo ? 1 : 0)) c.setting = false; }
  if (c.set >= 1 && c.wpn === 'hmg') c.yaw = wrapA(c.setDir + clamp(wrapA(c.yaw - c.setDir), -gunArc(env.led === 'hmg'), gunArc(env.led === 'hmg')));
  let mx = +on(BTN.RIGHT) - +on(BTN.LEFT), mz = +on(BTN.FWD) - +on(BTN.BACK);
  if (c.set > 0 || c.setting) mx = mz = 0;
  // a set-up weapon has its own height, and the water is too deep to duck in; running stands you up. Space is the brake of a vehicle
  stepStance(c, on(BTN.CROUCH), on(BTN.PRONE), on(BTN.SPRINT) && mz > 0, on(BTN.BRAKE), c.set > 0 || c.setting, world.wading(c.x, c.z), !!env.pin, dt); const low = c.lie > 0 ? PRONE.speed : c.crouch ? CROUCH.speed : 1;
  const spd = PLAYER.speed * (env.pace ?? 1) * (on(BTN.SPRINT) && mz > 0 && !c.lie ? PLAYER.sprint : 1) * (c.ads > 0.5 ? PLAYER.aimSpeed : 1) * (env.pin ? Math.min(STUCK.crawl, low) : (env.supp ? PINNED.walk : 1) * low);
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), vx = fx * mz - fz * mx, vz = fz * mz + fx * mx, l = Math.hypot(vx, vz);
  c.moving = l > 0;
  if (l) { const go = spd * world.climb(c.x, c.z, vx / l, vz / l) * dt; c.x += vx / l * go; c.z += vz / l * go; }
  world.pushOut(c, 0.35);
  // weapon
  tickGun(c, env.fast, loadRate(env.led));
  const i = env.kit.indexOf(c.wpn), want = on(BTN.SLOT1) ? env.kit[0] : on(BTN.SLOT2) ? env.kit[1] : on(BTN.SLOT3) ? env.kit[2] : on(BTN.SLOT4) ? env.kit[3] : on(BTN.SLOT5) ? env.kit[4] : on(BTN.SWITCH) && i >= 0 ? next(env.kit, i) : undefined;
  if (want && want !== c.wpn) { c.wpn = want; c.ads = c.rel = c.kick = c.plant = 0; c.cd = 0.35; return null; }
  if (c.wpn === 'satchel') return satchel(c, on(BTN.FIRE) && !shifting(c), on(BTN.SETUP));
  if (on(BTN.RELOAD)) startReload(c);
  c.ads = clamp(c.ads + ((on(BTN.ADS) || c.wpn === 'binoc') && !w.setup && !isThrown(c.wpn) && c.rel <= 0 ? 1 : -1) * dt * 6, 0, 1);
  if (!((w.auto && on(BTN.FIRE)) || on(BTN.TRIG)) || shifting(c)) return null;
  return pull(c);
}
/** the next weapon for Q, which leaves out the satchel charge: that one is only taken in hand on purpose */
const next = (kit: readonly WeaponKey[], i: number) => { const k = kit[(i + 1) % kit.length]; return k === 'satchel' ? kit[0] : k; };
/** hold still and hold the button to plant a charge at your feet; right-click sets it off, from anywhere */
function satchel(c: Ctl, hold: boolean, fire: boolean): FireResult {
  if (fire && c.laid) { c.laid = false; c.satch = SATCHEL.again; c.plant = 0; return 'detonate'; }
  if (!hold || c.moving || c.laid || c.satch > 0) { c.plant = 0; return null; }
  if ((c.plant += CMD_DT) < SATCHEL.plant) return null; c.plant = 0; c.laid = true; return 'plant';
}
function tickGun(c: Ctl, fast = false, load = 1) {
  const dt = CMD_DT * (fast ? SUPPLY.rate : 1); c.cd = Math.max(0, c.cd - dt); if (c.ammo.grenade >= WEAP.grenade.mag) c.nade = 0; else if ((c.nade += dt) >= GRENADE.again) { c.nade = 0; c.ammo.grenade++; }
  if (c.ammo.smoke >= WEAP.smoke.mag) c.smk = 0; else if ((c.smk += dt) >= SMOKE.again) { c.smk = 0; c.ammo.smoke++; }
  c.satch = Math.max(0, c.satch - dt);
  c.kick = Math.max(0, c.kick - CMD_DT * 0.35); if (c.rel > 0) { c.rel -= dt * load; if (c.rel <= 0) { c.rel = 0; c.ammo[c.wpn] = WEAP[c.wpn].mag; } }
}
function pull(c: Ctl): FireResult {
  const w = WEAP[c.wpn]; if (c.cd > 0 || c.rel > 0 || !w.mag) return null;
  if (c.ammo[c.wpn] <= 0) { startReload(c); return null; }
  if (w.setup && c.set < 1) return 'setup';
  c.cd = 1 / w.rof; c.ammo[c.wpn]--;
  return 'fire'; // the caller fires along aimDir(), then calls afterShot()
}
export function afterShot(c: Ctl) { c.kick += WEAP[c.wpn].kick; if (c.ammo[c.wpn] <= 0) startReload(c); }
function startReload(c: Ctl) { if (c.rel > 0 || !WEAP[c.wpn].reload || c.ammo[c.wpn] >= WEAP[c.wpn].mag) return; c.rel = WEAP[c.wpn].reload; c.ads = 0; }

/** metres a second over the ground, slopes and the going included; negative in reverse */
export function drivePace(c: Ctl, world: World) { const dir = Math.sign(c.vel); return c.vel * world.climb(c.x, c.z, Math.sin(c.yaw) * dir, Math.cos(c.yaw) * dir, c.wpn === 'cannon' ? 'tracks' : true); }
function stepDrive(c: Ctl, cmd: Cmd, world: World) {
  const dt = CMD_DT, on = (m: number) => (cmd.b & m) !== 0 && (cmd.b & BTN.DRIVE) !== 0, V = vehicleOf(c.wpn)!, tank = c.wpn === 'cannon';
  if (cmd.b & BTN.DRIVE) c.look = tank ? wrapA(cmd.y) : clamp(cmd.y, -2.7, 2.7);
  if (tank) c.tur = wrapA(turn(c.tur, c.look, 1.2 * dt));
  const thr = +on(BTN.FWD) - +on(BTN.BACK), steer = +on(BTN.LEFT) - +on(BTN.RIGHT), slow = (a: number) => { c.vel -= Math.sign(c.vel) * Math.min(Math.abs(c.vel), a * dt); };
  if (thr > 0) c.vel += (c.vel < 0 ? 16 : V.acc) * dt; else if (thr < 0) c.vel -= (c.vel > 0 ? 16 : V.acc * 0.75) * dt; else slow(3);
  if (on(BTN.BRAKE)) slow(22);
  c.vel = clamp(c.vel, -V.rev, V.max);
  c.steer = lerp(c.steer, steer, Math.min(1, dt * 6));
  c.yaw = wrapA(c.yaw + c.steer * V.turn * (tank ? 1 : clamp(Math.abs(c.vel) / 4, 0, 1)) * (c.vel < -0.1 ? -1 : 1) * dt);
  const go = drivePace(c, world) * dt; c.x += Math.sin(c.yaw) * go; c.z += Math.cos(c.yaw) * go;
  const bx = c.x, bz = c.z; world.pushOut(c, V.r);
  if (Math.abs(c.x - bx) + Math.abs(c.z - bz) > 1e-4) c.vel *= Math.pow(0.05, dt); // scraping a wall
  c.moving = Math.abs(c.vel) > 0.5;
}

/** a tank's commander looks out of the hatch; a set-up HMG sits high enough to clear the 1.15 m low walls; the others kneel. Without one, a player who crouches has his eyes below those walls, and one who lies down close to the ground */
export const eyeHeight = (c: Ctl) => (c.drive ? 2.95 : c.set > 0.5 ? (c.wpn === 'hmg' ? 1.45 : 1.25) : eyesOf(c));
export function aimDir(c: Ctl, spreadX = 0, spreadY = 0, spreadZ = 0): Vec3 {
  const p = c.pitch + c.kick, yaw = c.yaw + c.tur, d = { x: Math.sin(yaw) * Math.cos(p) + spreadX, y: Math.sin(p) + spreadY, z: Math.cos(yaw) * Math.cos(p) + spreadZ }, l = Math.hypot(d.x, d.y, d.z);
  d.x /= l; d.y /= l; d.z /= l; return d;
}
/** Where a grenade or smoke canister thrown now comes down, and after how long it gets there. It flies in a plain curve, and drops where it meets a wall; `wall`: how high up that was, 0 for the ground */
export function throwAim(c: Ctl, world: World) {
  const p = clamp(c.pitch + GRENADE.lift, -1.3, 1.3), dt = 0.05, o = { x: c.x, y: world.ground(c.x, c.z) + eyeHeight(c), z: c.z }, h = Math.cos(p) * GRENADE.speed, vx = Math.sin(c.yaw) * h, vz = Math.cos(c.yaw) * h; let vy = Math.sin(p) * GRENADE.speed, T = 0;
  while (T < 5) {
    const y = vy - GRENADE.fall * dt / 2, v = Math.hypot(vx, y, vz), go = v * dt, n = world.rayWorld(o, { x: vx / v, y: y / v, z: vz / v }, go), k = n < go ? Math.max(0, n - 0.25) / v : dt;
    o.x += vx * k; o.y += y * k; o.z += vz * k; T += k; vy -= GRENADE.fall * dt; if (n < go) break;
  }
  const x = clamp(o.x, -world.hx, world.hx), z = clamp(o.z, -world.hz, world.hz), up = o.y - Math.max(world.stand(x, z), world.surface(x, z)); return { x, z, T: Math.max(0.2, T), wall: up > 0.3 ? up : 0 };
}
/** is he looking through a scope or binoculars? */
const scoped = (c: Ctl) => !c.drive && !!WEAP[c.wpn].scope && c.ads > 0;
/** Metres at which the fog hides everything from an officer. The server uses it to decide whom he is told of. `now`: while he raises or lowers the scope, the fog moves smoothly, always within that */
export const seesTo = (c: Ctl, now = false) => !scoped(c) ? VIEW.eye : now ? lerp(VIEW.eye, VIEW.scoped, c.ads) : VIEW.scoped;
/** how far a shot strays (radians). A vehicle's gun is thrown about by driving and by turning the hull */
export const spreadOf = (c: Ctl, supp: boolean) => WEAP[c.wpn].spread * (c.ads > 0.5 ? WEAP[c.wpn].adsSpread ?? 0.3 : 1) * (c.drive ? (c.moving || Math.abs(c.steer) > 0.1 ? WEAP[c.wpn].moveMiss ?? 1 : 1) : c.moving ? PLAYER.moveSpread : 1) * (supp ? PLAYER.suppSpread : 1);
export function mortarAim(c: Ctl) {
  const w = WEAP.mortar, r = lerp(w.min!, w.range, clamp((c.pitch + 0.5) / 1.1, 0, 1));
  return { r, x: c.x + Math.sin(c.yaw) * r, z: c.z + Math.cos(c.yaw) * r };
}
