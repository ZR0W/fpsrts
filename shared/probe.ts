// Measures how long things take. The rules in sim/ must not read a clock themselves, so whoever runs them hands one in;
// without a probe nothing is measured. Measuring never changes what the game does.

const LOW = 0.01, STEP = Math.log(1.15), SLOTS = 120;
/** count, total, middle, 95th and 99th percentile (to within 15%), worst */
export type Summary = [n: number, total: number, p50: number, p95: number, p99: number, max: number];
const r2 = (v: number) => Math.round(v * 100) / 100;

export class Stat {
  n = 0; total = 0; max = 0; private slots = new Uint32Array(SLOTS);
  add(v: number) { this.n++; this.total += v; if (v > this.max) this.max = v; this.slots[v <= LOW ? 0 : Math.min(SLOTS - 1, Math.ceil(Math.log(v / LOW) / STEP))]++; }
  p(q: number) { let left = Math.ceil(this.n * q); for (let i = 0; i < SLOTS; i++) if ((left -= this.slots[i]) <= 0) return Math.min(this.max, LOW * Math.exp(STEP * i)); return this.max; }
  sum(): Summary { return [this.n, r2(this.total), r2(this.p(0.5)), r2(this.p(0.95)), r2(this.p(0.99)), r2(this.max)]; }
}

export class Probe {
  readonly now: () => number; private last = 0; private stats = new Map<string, Stat>();
  /** milliseconds by part since begin(): what one slow tick was made of */ cur: Record<string, number> = {};
  constructor(now: () => number) { this.now = now; }
  begin() { this.cur = {}; this.mark(); }
  /** the next lap() counts from here */
  mark() { this.last = this.now(); }
  /** the time since the last mark() or lap() went into `part` */
  lap(part: string) { const t = this.now(); this.add(part, t - this.last); this.last = t; }
  add(part: string, ms: number) { let s = this.stats.get(part); if (!s) this.stats.set(part, (s = new Stat())); s.add(ms); this.cur[part] = (this.cur[part] ?? 0) + ms; }
  /** everything since the last take(), then starts afresh */
  take() { const out: Record<string, Summary> = {}; for (const [k, s] of this.stats) out[k] = s.sum(); this.stats.clear(); return out; }
}
