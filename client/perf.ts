// How this page is doing, sent to the server's performance log every few seconds. The player never sees any of it.
import { Probe } from '../shared/probe.ts';
import type { PerfPart } from '../shared/protocol.ts';
import type { Net } from './net.ts';

const EVERY = 5000;
interface TimerExt { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

/** Asks the graphics chip how long it worked on a frame. Asking makes the page wait for the chip, so only about one frame a second is measured. */
export class GpuTimer {
  private gl: WebGL2RenderingContext; private ext: TimerExt | null; private q: WebGLQuery | null = null; private open = false; private n = 0; private total = 0; private next = 0; every = 1000;
  constructor(gl: WebGL2RenderingContext) { this.gl = gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null; }
  begin() {
    const { gl, ext } = this, now = performance.now(); if (!ext || now < this.next) return; this.next = now + this.every;
    if (this.q) { if (!gl.getQueryParameter(this.q, gl.QUERY_RESULT_AVAILABLE)) return; if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { this.n++; this.total += gl.getQueryParameter(this.q, gl.QUERY_RESULT) / 1e6; } gl.deleteQuery(this.q); this.q = null; }
    this.q = gl.createQuery(); if (this.q) { gl.beginQuery(ext.TIME_ELAPSED_EXT, this.q); this.open = true; }
  }
  end() { if (this.open) { this.gl.endQuery(this.ext!.TIME_ELAPSED_EXT); this.open = false; } }
  /** average since the last call, or -1 if unknown */
  take() { const v = this.n ? this.total / this.n : -1; this.n = this.total = 0; return v; }
}

export class ClientPerf {
  readonly probe = new Probe(() => performance.now()); private since = performance.now(); private lastFrame = 0; private lastSnap = 0; private t0 = 0; private net: Net;
  constructor(net: Net) { this.net = net; document.addEventListener('visibilitychange', this.reset); }
  dispose() { document.removeEventListener('visibilitychange', this.reset); }
  /** a hidden tab draws nothing and a change of view is a fresh start: neither should look like a slow page */
  reset = () => { this.probe.take(); this.since = performance.now(); this.lastFrame = this.lastSnap = 0; };
  lap(p: PerfPart) { this.probe.lap(p); }
  snapshot(started: number) { const now = this.probe.now(); this.probe.add('decode' satisfies PerfPart, now - started); if (this.lastSnap) this.probe.add('snapgap' satisfies PerfPart, started - this.lastSnap); this.lastSnap = started; }
  begin() { this.t0 = this.probe.now(); if (this.lastFrame) this.probe.add('gap' satisfies PerfPart, this.t0 - this.lastFrame); this.lastFrame = this.t0; this.probe.mark(); }
  end(view: 'cmd' | 'field' | 'spec', gpu: GpuTimer, draws: { calls: number; triangles: number }) {
    const now = this.probe.now(); this.probe.add('js' satisfies PerfPart, now - this.t0); if (now - this.since < EVERY) return; this.since = now;
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    this.net.send({ t: 'perf', view, parts: this.probe.take(), gpu: Math.round(gpu.take() * 100) / 100, calls: draws.calls, tris: draws.triangles, heapMB: mem ? Math.round(mem.usedJSHeapSize / 2 ** 20) : 0, ping: Math.round(this.net.ping) });
  }
}
