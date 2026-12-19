// A tiny synthesizer: every sound is a burst of filtered noise, quieter with distance.
import { prefs } from './ui.ts';
let ac: AudioContext | null = null, noise: AudioBuffer | null = null, busy = 0;
export const ears = { x: 0, z: 0 };
export function audioInit() { // browsers only allow sound after a click or key press
  if (ac) { if (ac.state === 'suspended') void ac.resume(); return; }
  try { ac = new AudioContext(); } catch { return; }
  noise = ac.createBuffer(1, ac.sampleRate * 1.2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export function snd(kind: 'shot' | 'me' | 'boom' | 'thump' | 'plane', x: number, z: number) {
  if (!ac || !noise || busy > 14 || prefs.volume <= 0) return;
  const dist = Math.hypot(x - ears.x, z - ears.z), near = kind === 'me'; let vol = (near ? 0.35 : 0.5 / (1 + dist / 12)) * prefs.volume; if (vol < 0.01) return; if (kind === 'boom' || kind === 'plane') vol *= 2.2;
  busy++; setTimeout(() => busy--, 90);
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime, len = kind === 'plane' ? 5 : kind === 'boom' ? 1 : kind === 'thump' ? 0.25 : 0.12; s.buffer = noise; s.loop = kind === 'plane';
  f.type = 'lowpass'; f.frequency.value = kind === 'plane' ? 520 : kind === 'boom' ? 400 : kind === 'thump' ? 250 : near ? 2600 : 1800 - Math.min(1400, dist * 12); if (kind === 'plane') { g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(vol, t + 3.4); } else g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f).connect(g).connect(ac.destination); s.start(t, Math.random() * 0.5, len + 0.05);
}
