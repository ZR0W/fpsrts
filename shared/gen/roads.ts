// Roads that find their own way over the land: each takes the cheapest route on a 4 m lattice, where slopes, water and wild ground cost extra
// and an existing road is cheap. Later roads therefore join earlier ones, which is what makes junctions.
import { curve, len, r1, simpler, type P } from './kit.ts';
import type { Crossing } from './water.ts';

const STEP = 4, DI = [-1, 1, 0, 0, -1, 1, -1, 1], DJ = [0, 0, -1, 1, -1, -1, 1, 1];
export class Roads {
  readonly nx: number; readonly nz: number; private W: number; private H: number;
  /** what a metre costs in each cell; Infinity: closed */ readonly cost: Float32Array; readonly tall: Float32Array;
  /** which cells each used cell leads to */ private net = new Map<number, Set<number>>(); private place = new Map<number, P>(); private over = new Map<number, { to: number; c: Crossing }[]>(); private streets = new Set<number>(); private pins = new Set<number>();
  private g: Float32Array; private from: Int32Array; private seen: Uint32Array; private run = 0;

  constructor(W: number, H: number, cost: (x: number, z: number) => number, height: (x: number, z: number) => number, cross: Crossing[]) {
    this.W = W; this.H = H; this.nx = W / STEP; this.nz = H / STEP; const n = this.nx * this.nz; this.cost = new Float32Array(n); this.tall = new Float32Array(n); this.g = new Float32Array(n); this.from = new Int32Array(n); this.seen = new Uint32Array(n);
    for (let c = 0; c < n; c++) { const [x, z] = this.at(c); this.cost[c] = cost(x, z); this.tall[c] = height(x, z); }
    for (const c of cross) { const a = this.cell(...c.a), b = this.cell(...c.b); if (a === b || this.over.has(a) || this.over.has(b) || this.cost[a] === Infinity || this.cost[b] === Infinity) continue; this.over.set(a, [{ to: b, c }]); this.over.set(b, [{ to: a, c }]); }
  }
  cell(x: number, z: number) { const i = Math.floor((x + this.W / 2) / STEP), j = Math.floor((z + this.H / 2) / STEP); return Math.min(this.nx - 1, Math.max(0, i)) + Math.min(this.nz - 1, Math.max(0, j)) * this.nx; }
  /** the middle of a cell */
  at(c: number): P { const i = c % this.nx; return [i * STEP + STEP / 2 - this.W / 2, (c - i) / this.nx * STEP + STEP / 2 - this.H / 2]; }
  on(x: number, z: number) { return this.net.has(this.cell(x, z)); }
  /** how many roads meet in each cell where they do, or where one ends */
  joints() { return [...this.net].filter(([, to]) => to.size !== 2).map(([c, to]) => ({ at: this.at(c), ways: to.size })); }
  private tie(a: number, b: number) { for (const [p, q] of [[a, b], [b, a]]) { const s = this.net.get(p); if (s) s.add(q); else this.net.set(p, new Set([q])); } }
  /** a straight street along the lattice */
  street(a: P, b: P) { let c = this.cell(...a); const end = this.cell(...b), step = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]) ? (b[0] > a[0] ? 1 : -1) : (b[1] > a[1] ? this.nx : -this.nx); this.streets.add(c); while (c !== end) { this.tie(c, c + step); c += step; this.streets.add(c); this.cost[c] = 1; } }

  /** Finds a way and builds it. `reuse`: what a metre of existing road costs next to a new one; above 1 it looks for another way. False: there is none */
  link(a: P, b: P, reuse = 0.4, use: (c: Crossing) => void = () => {}) {
    const { nx, nz, g, from, seen, cost, tall } = this, s = this.cell(...a), t = this.cell(...b), run = ++this.run * 2, low = Math.min(1, reuse), [tx, tz] = this.at(t); this.pins.add(s).add(t); if (s === t) return true;
    const hf: number[] = [], hc: number[] = [], guess = (c: number) => { const [x, z] = this.at(c); return len(x - tx, z - tz) * low * 0.98; };
    const push = (f: number, c: number) => { let i = hf.length; hf.push(f); hc.push(c); while (i) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hf[i] = hf[p]; hc[i] = hc[p]; i = p; } hf[i] = f; hc[i] = c; };
    const pop = () => { const top = hc[0], f = hf.pop()!, c = hc.pop()!, n = hf.length; if (n) { let i = 0; for (;;) { let m = 2 * i + 1; if (m >= n) break; if (m + 1 < n && hf[m + 1] < hf[m]) m++; if (hf[m] >= f) break; hf[i] = hf[m]; hc[i] = hc[m]; i = m; } hf[i] = f; hc[i] = c; } return top; };
    const visit = (c: number, to: number, d: number) => { const v = Math.fround(g[c] + d); if (seen[to] < run || (seen[to] === run && v < g[to])) { seen[to] = run; g[to] = v; from[to] = c; push(v + guess(to), to); } };
    g[s] = 0; from[s] = -1; seen[s] = run; push(0, s); let found = false;
    while (hf.length) {
      const c = pop(); if (seen[c] === run + 1) continue; seen[c] = run + 1; if (c === t) { found = true; break; } const i = c % nx, j = (c - i) / nx, mine = this.net.get(c);
      for (let q = 0; q < 8; q++) { const x = i + DI[q], z = j + DJ[q]; if (x < 0 || z < 0 || x >= nx || z >= nz) continue; const to = x + z * nx; if (cost[to] === Infinity && to !== t) continue; if (q > 3 && (cost[c + DI[q]] === Infinity || cost[c + DJ[q] * nx] === Infinity)) continue; const d = q > 3 ? 5.66 : 4; visit(c, to, mine?.has(to) ? d * reuse : d * (Math.min(cost[c], 9) + Math.min(cost[to], 9)) / 2 + Math.abs(tall[to] - tall[c]) * 7); }
      for (const o of this.over.get(c) ?? []) visit(c, o.to, o.c.built ? 14 * reuse : 34);
    }
    if (!found) return false;
    for (let c = t; from[c] >= 0; c = from[c]) { const p = from[c], o = this.over.get(p)?.find(v => v.to === c); if (o && !this.net.get(p)?.has(c)) { use(o.c); this.pins.add(p).add(c); const [ax, az] = this.at(p), near = len(o.c.a[0] - ax, o.c.a[1] - az) < len(o.c.b[0] - ax, o.c.b[1] - az); this.place.set(p, near ? o.c.a : o.c.b); this.place.set(c, near ? o.c.b : o.c.a); } this.tie(p, c); }
    return true;
  }
  /** the roads as lines: straight in the streets, smooth in the country, and broken off at each bank of a river */
  lines(): P[][] {
    const out: P[][] = [], done = new Set<string>(), key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`), pin = (c: number) => this.pins.has(c) || this.net.get(c)!.size !== 2;
    const trace = (a: number, b: number) => {
      const cells = [a]; let p = a, c = b; for (;;) { done.add(key(p, c)); cells.push(c); if (pin(c) || c === a) break; const next = [...this.net.get(c)!].find(n => n !== p)!; if (done.has(key(c, next))) break; p = c; c = next; }
      if (cells.length === 2 && this.over.get(a)?.some(o => o.to === b)) return; const pts = cells.map(v => this.place.get(v) ?? this.at(v)), town = cells.every(v => this.streets.has(v)), few = simpler(pts, town ? 0.1 : 3.2); out.push((town || few.length < 3 ? few : curve(few, 3)).map(([x, z]): P => [r1(x), r1(z)]));
    };
    for (const [c, to] of this.net) if (pin(c)) for (const n of to) if (!done.has(key(c, n))) trace(c, n); for (const [c, to] of this.net) for (const n of to) if (!done.has(key(c, n))) trace(c, n);
    return out;
  }
}
