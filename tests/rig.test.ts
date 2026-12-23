// Soldiers' joints: feet that stay where they are put, knees that bend forward, and hands that reach what they hold.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WeaponKey } from '../shared/defs.ts';
import { at, BONE, D, dir, J, joints, man, P, put, settle, type Doing, type Man } from '../client/gfx/rig.ts';

const DT = 1 / 60, doing = (o: Partial<Doing> = {}): Doing => ({ w: 'rifle', speed: 0, alive: true, up: false, low: false, pin: false, crouch: false, kneel: false, firing: false, cramped: false, front: true, variant: 0.5, ...o });
const pt = (i: number) => ({ x: at[i], y: at[i + 1], z: at[i + 2] }), gap = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** lets him do it for a while, moving at vf forward and vl to his left */
function go(m: Man, d: Doing, vf = 0, vl = 0, s = 1.5, each: (z: number, x: number) => void = () => {}, rise = 0) { const v = Math.hypot(vf, vl); d.speed = v; m.vf = vf; m.vl = vl; let z = 0, x = 0; for (let t = 0; t < s; t += DT) { settle(m, d, DT, v * DT, rise, 0, d.alive ? 0 : t); z += vf * DT; x += vl * DT; joints(m, t); each(z, x); } return m; }
/** how far each hand is from its place on the weapon */
const grips = (m: Man) => ([[m.gripL, J.handL, P.FREEL], [m.gripR, J.handR, P.FREER]] as const).map(([g, h, f]) => (m.p[f] > 0.5 ? 0 : gap(pt(h), { x: at[J.gun] + dir[D.gunX] * g[0] + dir[D.gunY] * g[1] + dir[D.gunZ] * g[2], y: at[J.gun + 1] + dir[D.gunX + 1] * g[0] + dir[D.gunY + 1] * g[1] + dir[D.gunZ + 1] * g[2], z: at[J.gun + 2] + dir[D.gunX + 2] * g[0] + dir[D.gunY + 2] * g[1] + dir[D.gunZ + 2] * g[2] })));

test('a foot on the ground stays where it was put, at any speed and in any direction', () => {
  for (const crouch of [false, true]) for (const [vf, vl] of [[0.8, 0], [1.4, 0], [2.2, 0], [3.2, 0], [4.3, 0], [6, 0], [-1.5, 0], [0, 2], [2, -2]]) { if (crouch && Math.hypot(vf, vl) > 2.5) continue;
    const m = man(); go(m, doing({ crouch }), vf, vl); for (const a of [J.ankleL, J.ankleR]) {
      let start: { x: number; z: number } | null = null, n = 0, worst = 0; go(m, doing({ crouch }), vf, vl, 2, (z, x) => { if (at[a + 1] < BONE.ankle + 0.004) { const w = { x: at[a] + x, z: at[a + 2] + z }; if (start) { worst = Math.max(worst, Math.hypot(w.x - start.x, w.z - start.z)); n++; } else start = w; } else start = null; });
      assert.ok(n > 10, `${vf},${vl}: the foot is on the ground`); assert.ok(worst < 0.06, `${vf},${vl} ${crouch ? 'crouched' : ''}: slid ${worst.toFixed(3)} m`);
    } }
});
test('knees bend forward and legs keep their length', () => {
  for (const v of [0, 1, 3, 5]) go(man(), doing(), v, 0, 2, () => { for (const a of [J.hipL, J.hipR]) { const h = pt(a), k = pt(a + 3), f = pt(a + 6), t = (h.y - k.y) / (h.y - f.y || 1); assert.ok(k.z >= h.z + (f.z - h.z) * t - 0.01, `knee behind the leg at ${v} m/s`); assert.ok(Math.abs(gap(h, k) - BONE.thigh) < 0.02 && Math.abs(gap(k, f) - BONE.shin) < 0.02); } });
});
test('both hands are on the weapon, whatever it is and whatever he does', () => {
  const bad: string[] = []; for (const w of ['rifle', 'srifle', 'ssmg', 'revolver', 'sniper', 'bazooka', 'hmg', 'mortar', 'binoc', 'grenade', 'smoke', 'satchel'] as WeaponKey[]) for (const [name, o, v] of [['rest', {}, 0], ['fire', { firing: true }, 0], ['walk', {}, 1.5], ['run', {}, 4], ['up', { up: true }, 0], ['prone', { low: true }, 0], ['prone, a wall behind him', { low: true, cramped: true }, 0], ['prone, set up', { low: true, up: true }, 0], ['crouch', { crouch: true }, 0], ['crouch walk', { crouch: true }, 1.6], ['kneel', { kneel: true }, 0]] as [string, Partial<Doing>, number][]) {
    let worst = 0; const m = man(); go(m, doing({ w, ...o }), v, 0, 1.5); go(m, doing({ w, ...o }), v, 0, 1, () => { worst = Math.max(worst, ...grips(m)); }); if (worst > 0.03) bad.push(`${w} ${name}: ${worst.toFixed(2)}`); }
  assert.deepEqual(bad, []);
});
test('a crouching man is about 1.15 m tall, a crawling one hugs the ground, and a pinned one has his hands on his helmet', () => {
  const top = () => at[J.neck + 1] + dir[D.headY + 1] * 0.33; go(man(), doing({ crouch: true })); assert.ok(top() > 1.05 && top() < 1.25, `${top()}`); go(man(), doing({ crouch: true }), 1.6, 0, 2, () => {}); assert.ok(top() < 1.25, `walking ${top()}`);
  go(man(), doing({ low: true }), 1.2, 0, 2); assert.ok(at[J.neck + 1] < 0.5); go(man(), doing({ low: true, pin: true })); const c = { x: at[J.neck], y: at[J.neck + 1] + dir[D.headY + 1] * 0.17, z: at[J.neck + 2] + dir[D.headY + 2] * 0.17 }; for (const h of [J.handL, J.handR]) assert.ok(gap(pt(h), c) > 0.12 && gap(pt(h), c) < 0.28, `hand ${gap(pt(h), c)} from the head`); assert.ok(at[J.neck + 1] < 0.6);
});
test('nothing goes through the ground, on slopes too', () => {
  for (const rise of [0, 0.35, -0.35]) for (const o of [{}, { low: true }, { low: true, pin: true }, { kneel: true }, { crouch: true }, { alive: false }, { alive: false, front: false }]) for (const v of 'alive' in o ? [0] : [0, 1.5]) go(man(), doing(o), v, 0, 2, () => { for (const [k, i] of Object.entries(J)) if (i < 42) assert.ok(at[i + 1] > at[i + 2] * rise - 0.08, `${k} ${(at[i + 1] - at[i + 2] * rise).toFixed(2)} under the ground, slope ${rise}, ${JSON.stringify(o)} at ${v}`); }, rise);
});
test('put() is the pose he would settle into', () => { const a = man(), b = man(); go(a, doing({ w: 'hmg', up: true })); put(b, doing({ w: 'hmg', up: true })); a.p.forEach((v, i) => assert.ok(Math.abs(v - b.p[i]) < 1e-3)); });
