// Every sound in the game. Guns, explosions, engines and aircraft are worked out here once, when sound is first allowed;
// footsteps and impacts are small recordings (see docs/assets.md). Each sound is placed left or right of you, and gets
// quieter, duller and slightly later with distance.
import { clamp, type WeaponKey } from '../shared/defs.ts';
import { fileUrl } from './files.ts';
import { prefs } from './ui.ts';

export type Sound = WeaponKey | 'boom' | 'plane' | 'squawk' | 'grass' | 'dirt' | 'wood' | 'soft' | 'metal' | 'stone' | 'plank';
/** `near`: the distance in metres at which it has dropped to half */
interface Kind { vol: number; near: number; files?: [string, number]; rate?: number; tone?: number }
const KINDS: Partial<Record<Sound, Kind>> = {
  rifle: { vol: 0.6, near: 20 }, srifle: { vol: 0.6, near: 20 }, ssmg: { vol: 0.36, near: 14 }, revolver: { vol: 0.62, near: 16 }, hmg: { vol: 0.5, near: 20 }, jeepmg: { vol: 0.42, near: 18 }, sniper: { vol: 0.75, near: 26 }, mortar: { vol: 0.6, near: 16 }, bazooka: { vol: 0.7, near: 20 }, cannon: { vol: 1, near: 32 }, grenade: { vol: 0.3, near: 5 }, smoke: { vol: 0.3, near: 5 },
  boom: { vol: 1, near: 30 }, plane: { vol: 0.8, near: 60 }, squawk: { vol: 0.7, near: 30 },
  grass: { vol: 0.3, near: 3, files: ['footstep_grass', 4] }, dirt: { vol: 0.2, near: 3, files: ['footstep_concrete', 4], rate: 0.8, tone: 2200 }, wood: { vol: 0.3, near: 3, files: ['footstep_wood', 4] },
  soft: { vol: 0.3, near: 5, files: ['impactSoft_heavy', 3] }, metal: { vol: 0.35, near: 8, files: ['impactMetal_medium', 3] }, stone: { vol: 0.35, near: 7, files: ['impactMining', 3] }, plank: { vol: 0.6, near: 12, files: ['impactPlank_medium', 2], rate: 0.8 },
};

// ---------- made from nothing ----------
/** crack: the sharp start. body: filtered noise [level, pitch, seconds]. thump: a falling low note [level, pitch, seconds]. tail: the echo [level, seconds] */
interface Shot { len: number; crack: [number, number]; body: [number, number, number]; thump: [number, number, number]; tail: [number, number] }
const RIFLE: Shot = { len: 0.9, crack: [1, 0.012], body: [1, 1000, 0.06], thump: [0.9, 120, 0.08], tail: [0.22, 0.28] };
const SHOTS: Partial<Record<Sound, Shot>> = {
  rifle: RIFLE, srifle: RIFLE,
  revolver: { len: 0.6, crack: [1.2, 0.007], body: [1, 1450, 0.04], thump: [1.3, 92, 0.085], tail: [0.16, 0.16] },
  ssmg: { len: 0.3, crack: [0.5, 0.005], body: [1, 1900, 0.028], thump: [0.5, 170, 0.035], tail: [0.08, 0.08] },
  hmg: { len: 0.45, crack: [0.7, 0.01], body: [1, 800, 0.05], thump: [1.1, 100, 0.06], tail: [0.14, 0.13] },
  jeepmg: { len: 0.4, crack: [0.7, 0.008], body: [1, 1200, 0.04], thump: [0.8, 135, 0.05], tail: [0.12, 0.1] },
  sniper: { len: 1.5, crack: [1.3, 0.018], body: [1, 900, 0.09], thump: [1, 95, 0.11], tail: [0.32, 0.5] },
  mortar: { len: 0.6, crack: [0, 0.01], body: [0.4, 420, 0.07], thump: [1.2, 130, 0.12], tail: [0.06, 0.15] },
  bazooka: { len: 1.2, crack: [0.4, 0.02], body: [1, 700, 0.3], thump: [0.6, 90, 0.1], tail: [0.4, 0.35] },
  cannon: { len: 2, crack: [1, 0.02], body: [1, 420, 0.2], thump: [1.6, 62, 0.25], tail: [0.35, 0.65] },
  grenade: { len: 0.3, crack: [0, 0.01], body: [0.5, 700, 0.06], thump: [0.1, 220, 0.03], tail: [0.2, 0.07] }, // an arm swinging
  smoke: { len: 0.3, crack: [0, 0.01], body: [0.5, 700, 0.06], thump: [0.1, 220, 0.03], tail: [0.2, 0.07] },
  boom: { len: 2.6, crack: [0.5, 0.02], body: [1, 260, 0.4], thump: [1.6, 48, 0.4], tail: [0.5, 0.8] },
};
const level = (d: Float32Array<ArrayBuffer>, to: number) => { let m = 1e-6; for (const v of d) m = Math.max(m, Math.abs(v)); for (let i = 0; i < d.length; i++) d[i] *= to / m; return d; };
export function makeShot(p: Shot, rate: number) {
  const d = new Float32Array(Math.floor(p.len * rate)), low = (hz: number) => 1 - Math.exp(-2 * Math.PI * hz / rate), kb = low(p.body[1]), kt = low(p.body[1] * 0.45), kh = low(2500); let a = 0, b = 0, c = 0, h = 0, turn = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate, n = Math.random() * 2 - 1; h += kh * (n - h); a += kb * (n - a); b += kb * (a - b); c += kt * (n - c); turn += 2 * Math.PI * p.thump[1] * (0.5 + 1.5 * Math.exp(-t / p.thump[2] * 1.5)) / rate;
    const v = (n - h) * p.crack[0] * Math.exp(-t / p.crack[1]) + b * 0.75 / Math.sqrt(kb) * p.body[0] * Math.exp(-t / p.body[2]) + Math.sin(turn) * p.thump[0] * Math.exp(-t / p.thump[2]) + c * 0.75 / Math.sqrt(kt) * p.tail[0] * Math.min(1, t / 0.03) * Math.exp(-t / p.tail[1]);
    d[i] = Math.tanh(v * 1.4) * Math.min(1, i / 24, (d.length - i) / (rate * 0.05));
  }
  return level(d, 0.9);
}
/** two propeller engines slightly out of tune, coming over and away: loudest and falling in pitch at 3.5 s */
function makePlane(rate: number) {
  const d = new Float32Array(rate * 6); let a = 0, n = 0;
  for (let i = 0; i < d.length; i++) { const t = i / rate, hz = 105 - 22 / (1 + Math.exp(-(t - 3.5) * 5)); a += 2 * Math.PI * hz / rate; n += 0.06 * (Math.random() * 2 - 1 - n); let v = n * 1.5; for (let k = 1; k < 9; k++) v += (Math.sin(a * k) + Math.sin(a * k * 1.013 + k)) / (k + 1); d[i] = v * Math.exp(-((t - 3.5) ** 2) / (t < 3.5 ? 2.6 : 1.1)) * Math.min(1, t * 4, (6 - t) * 2); }
  return level(d, 0.9);
}
/** a bird's last word: a startled honk that cracks upwards and is cut off by a soft pop */
export function makeSquawk(rate: number) {
  const d = new Float32Array(Math.floor(rate * 0.55)); let a = 0, n = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate, hz = 520 + 900 * Math.min(1, t / 0.13) ** 2 - 500 * Math.max(0, t - 0.13) / 0.1 + 45 * Math.sin(t * 2 * Math.PI * 38); a += 2 * Math.PI * hz / rate; n += 0.12 * (Math.random() * 2 - 1 - n); let v = 0; for (let k = 1; k < 7; k++) v += Math.sin(a * k) * (k % 2 ? 1 : 0.6) / k;
    d[i] = Math.tanh(v * 1.6) * 0.6 * Math.min(1, t / 0.008) * clamp((0.24 - t) / 0.04, 0, 1) + n * 4 * Math.min(1, Math.max(0, t - 0.2) / 0.01) * Math.exp(-Math.max(0, t - 0.2) / 0.06) * Math.min(1, (0.55 - t) / 0.05);
  }
  return level(d, 0.9);
}
/** one second of running engine that joins up with itself, because every note in it fits a whole number of times */
function makeEngine(rate: number, hz: number) {
  const d = new Float32Array(rate), notes = Array.from({ length: 22 }, (_, k) => [Math.round(hz * (k + 1) / 2), (k % 2 ? 1 : 0.6) / (k + 2), Math.random() * 7]);
  for (let i = 0; i < d.length; i++) for (const [f, v, o] of notes) d[i] += Math.sin(2 * Math.PI * f * i / rate + o) * v; return level(d, 0.8);
}

// ---------- playing ----------
let ac: AudioContext | null = null, out: GainNode | null = null, busy = 0; const bank = new Map<string, AudioBuffer[]>();
/** where you are listening from, the way you face, and how far above the ground you are */
export const ears = { x: 0, z: 0, yaw: 0, up: 0 };
export const audioState = () => ({ on: !!ac, busy, sounds: Object.fromEntries([...bank].map(([k, v]) => [k, v.length])) });
export function audioInit() { // browsers only allow sound after a click or key press
  if (ac) { if (ac.state === 'suspended') void ac.resume(); return; }
  try { ac = new AudioContext(); } catch { return; }
  const c = ac, squash = c.createDynamicsCompressor(); squash.threshold.value = -14; squash.ratio.value = 8; squash.attack.value = 0.002; squash.release.value = 0.15; out = c.createGain(); out.connect(squash).connect(c.destination);
  const keep = (k: string, d: Float32Array<ArrayBuffer>) => { const b = c.createBuffer(1, d.length, c.sampleRate); b.copyToChannel(d, 0); bank.set(k, [...(bank.get(k) ?? []), b]); };
  for (const k in SHOTS) for (let i = 0; i < 2; i++) keep(k, makeShot(SHOTS[k as Sound]!, c.sampleRate)); keep('plane', makePlane(c.sampleRate)); keep('squawk', makeSquawk(c.sampleRate)); keep('engine0', makeEngine(c.sampleRate, 54)); keep('engine1', makeEngine(c.sampleRate, 32));
  for (const k in KINDS) { const f = KINDS[k as Sound]!.files; if (f) void Promise.all(Array.from({ length: f[1] }, async (_, i) => c.decodeAudioData(await (await fetch(fileUrl(`sounds/${f[0]}_00${i}.ogg`))).arrayBuffer()))).then(b => bank.set(k, b)).catch((e: Error) => console.error(`The sound ${f[0]} did not load: ${e.message}`)); }
}
/** how a sound at a place reaches you. Yaw 0 looks along +z, where +x is on your left */
export function heard(x: number, z: number, near: number) {
  const dx = x - ears.x, dz = z - ears.z, dist = Math.hypot(dx, dz, ears.up); return { dist, gain: 1 / (1 + (dist / near) ** 1.5), pan: clamp((dz * Math.sin(ears.yaw) - dx * Math.cos(ears.yaw)) / Math.max(6, dist), -0.85, 0.85), tone: clamp(16000 / (1 + (dist / 45) ** 1.5), 500, 16000) };
}
/** `own`: you made it, so it has no direction or distance. `size`: how big an explosion is */
export function snd(kind: Sound, x: number, z: number, own = false, size = 1) {
  const K = KINDS[kind], list = bank.get(kind); if (!ac || !out || !K || !list?.length || prefs.volume <= 0 || ac.state !== 'running') return;
  const h = own ? { dist: 0, gain: 1, pan: 0, tone: 16000 } : heard(x, z, K.near), v = K.vol * h.gain * Math.min(1.5, size) * (0.9 + Math.random() * 0.2);
  if (v < 0.012 || (!own && (busy >= 40 || (busy >= 24 && v < 0.08)))) return; // in a big fight, leave out what nobody would notice
  out.gain.value = prefs.volume; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), p = ac.createStereoPanner();
  s.buffer = list[Math.floor(Math.random() * list.length)]; s.playbackRate.value = (K.rate ?? 1) * (kind === 'plane' ? 1 : (0.94 + Math.random() * 0.12) / Math.sqrt(Math.max(0.7, size))); f.type = 'lowpass'; f.frequency.value = Math.min(h.tone, K.tone ?? 16000); g.gain.value = v; p.pan.value = h.pan;
  s.connect(f).connect(g).connect(p).connect(out); busy++; s.onended = () => { busy--; p.disconnect(); }; s.start(ac.currentTime + (kind === 'plane' ? 0 : Math.min(0.5, h.dist / 340)));
}

/** speed in metres a second */
export interface Engine { id: number; heavy: boolean; x: number; z: number; speed: number }
interface Loop { s: AudioBufferSourceNode; f: BiquadFilterNode; g: GainNode; p: StereoPannerNode }
const loops = new Map<number, Loop>();
/** the engines running now, called every frame; only the nearest four are heard */
export function engines(list: Engine[]) {
  if (!ac || !out || ac.state !== 'running') return; const t = ac.currentTime, d = (e: Engine) => (e.x - ears.x) ** 2 + (e.z - ears.z) ** 2, on = new Set<number>(); out.gain.value = prefs.volume;
  for (const e of list.length > 4 ? [...list].sort((a, b) => d(a) - d(b)).slice(0, 4) : list) {
    const h = heard(e.x, e.z, e.heavy ? 14 : 10); if (h.gain < 0.03) continue; on.add(e.id); let L = loops.get(e.id);
    if (!L) { L = { s: ac.createBufferSource(), f: ac.createBiquadFilter(), g: ac.createGain(), p: ac.createStereoPanner() }; L.s.buffer = bank.get(`engine${e.heavy ? 1 : 0}`)![0]; L.s.loop = true; L.f.type = 'lowpass'; L.g.gain.value = 0; L.s.connect(L.f).connect(L.g).connect(L.p).connect(out); L.s.start(t, Math.random()); loops.set(e.id, L); }
    const go = Math.min(1, e.speed / (e.heavy ? 6 : 12)); L.s.playbackRate.setTargetAtTime(0.8 + go * 0.8, t, 0.2); L.f.frequency.setTargetAtTime(Math.min(h.tone, 500 + go * 900), t, 0.1); L.g.gain.setTargetAtTime((0.1 + go * 0.2) * h.gain, t, 0.1); L.p.pan.setTargetAtTime(h.pan, t, 0.05);
  }
  for (const [id, L] of loops) if (!on.has(id)) { loops.delete(id); L.g.gain.setTargetAtTime(0, t, 0.08); L.s.stop(t + 0.5); L.s.onended = () => L.p.disconnect(); }
}
