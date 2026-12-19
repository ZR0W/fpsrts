// The connection to the server: stays open, notices when it has died, and gets your place back by itself.
import { CLOSE, PROTOCOL, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';

const KEY = 'squad-command-seat';
const read = (s: () => Storage) => { try { return s().getItem(KEY) ?? ''; } catch { return ''; } };
const write = (s: () => Storage, v: string) => { try { if (v) s().setItem(KEY, v); else s().removeItem(KEY); } catch { /* private window: you just can't rejoin after closing the tab */ } };

export interface NetHandlers { message: (m: ServerMsg) => void; snapshot: (b: ArrayBuffer) => void; status: (s: 'connecting' | 'online' | 'ended', why?: string) => void }

export class Net {
  ping = 0; private ws: WebSocket | null = null; private h: NetHandlers; private token = ''; private heard = 0; private tries = 0; private triedSaved = false; private quiet = false;
  constructor(h: NetHandlers) { this.h = h; setInterval(() => this.watch(), 1000); this.open(); }

  private open() {
    this.h.status('connecting'); const ws = new WebSocket(`ws://${location.host}/ws`); ws.binaryType = 'arraybuffer'; this.ws = ws; this.heard = performance.now();
    ws.onopen = () => { this.tries = 0; this.triedSaved = false; this.resume(this.token || read(() => sessionStorage), true); };
    ws.onmessage = e => { this.heard = performance.now(); if (typeof e.data !== 'string') { this.h.snapshot(e.data as ArrayBuffer); return; } this.receive(JSON.parse(e.data) as ServerMsg); };
    ws.onclose = e => {
      if (this.ws !== ws) return; this.ws = null;
      if (e.code === CLOSE.REPLACED || e.code === CLOSE.KICKED || e.code === CLOSE.BAD) { if (e.code !== CLOSE.REPLACED) this.forget(); this.h.status('ended', e.reason || 'Disconnected'); return; }
      this.h.status('connecting'); setTimeout(() => this.open(), Math.min(4000, 400 * 1.6 ** this.tries++));
    };
  }
  private resume(token: string, takeover: boolean) { this.quiet = true; this.send({ t: 'hello', v: PROTOCOL, name: '', host: '', token, takeover }); }
  private receive(m: ServerMsg) {
    if (m.t === 'pong') { this.ping = performance.now() - m.n; return; }
    if (m.t === 'welcome') { this.token = m.token; this.quiet = false; write(() => sessionStorage, m.token); write(() => localStorage, m.token); this.h.status('online'); }
    if (m.t === 'denied' && this.quiet && m.form) { // this tab has no seat; perhaps a closed tab on this PC left one
      const saved = read(() => localStorage); if (!this.triedSaved && saved) { this.triedSaved = true; this.resume(saved, false); return; }
      this.quiet = false; this.token = ''; m = { ...m, why: '' };
    }
    this.h.message(m);
  }
  join(name: string, host: string) { this.quiet = false; this.send({ t: 'hello', v: PROTOCOL, name, host, token: '', takeover: false }); }
  private forget() { this.token = ''; write(() => sessionStorage, ''); write(() => localStorage, ''); }
  leave() { this.send({ t: 'leave' }); this.forget(); }
  send(m: ClientMsg | { t: 'in'; rt: number; c: number[][] }) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  private watch() { if (!this.ws || this.ws.readyState !== 1) return; if (performance.now() - this.heard > 6000) { const w = this.ws; this.ws = null; w.onclose = null; w.close(); this.open(); return; } this.send({ t: 'ping', n: performance.now() }); }
}
