// What officers say, floating over their heads for a while, in the field and for the commander alike. The server sends a message only
// to those who may read it, so an enemy sees a man talking and never learns a word.
import { clamp, COLORS, vehicleOf, VIEW } from '../shared/defs.ts';
import { hidden } from './gfx/fog.ts';
import type { Match } from './match.ts';
import { $, el } from './ui.ts';

const LAST = 6000; // milliseconds
export class Speech {
  private m: Match; private now = new Map<number, { L: HTMLElement; until: number }>();
  constructor(m: Match) { this.m = m; }
  clear() { this.now.clear(); $('says').replaceChildren(); }
  /** a new message takes the place of the last one. Nobody sees his own: he has no view of his head */
  said(id: number, words: string) {
    if (id === this.m.room.you) return; this.now.get(id)?.L.remove(); const L = el('div', { class: 'say', css: { borderColor: COLORS[this.m.player(id)?.color ?? -1] ?? '#fff' } }, el('span', {}, words)); L.hidden = true; $('says').append(L); this.now.set(id, { L, until: performance.now() + LAST });
  }
  /** every frame, after the cameras are in place */
  update() {
    if (!this.now.size) return; const { m, now } = this, st = m.stage, f = m.isField, eye = st.fps.position, cam = f ? st.fps : st.rts, t = performance.now();
    for (const [id, { L, until }] of now) {
      if (t >= until) { L.remove(); now.delete(id); continue; }
      const mate = m.slow?.mates.find(x => x.id === id), e = mate?.ent ? m.ents.find(x => x.id === mate.ent) : undefined; let show = 0;
      if (e?.alive && (e.officer || e.player)) {
        const on = !!vehicleOf(e.w), floor = m.world.stand(e.x, e.z), up = on ? 2.4 : e.prone ? 0.5 : e.crouch ? 1.2 : 1.9, far = f ? Math.hypot(e.x - eye.x, e.z - eye.z) : 0, s = st.toScreen(e.x, floor + (f ? up + 0.2 : up * 1.5 + 0.6), e.z, cam);
        // his squad always knows where he is, so look for walls here as well
        if (s.ok && far < VIEW.scoped && (!f || m.world.los(eye.x, eye.z, e.x, e.z, eye.y - m.world.stand(eye.x, eye.z), up, false))) { show = f ? clamp((1 - hidden(st.fogF, far)) * 1.6, 0, 1) : 1; L.style.left = `${s.x}px`; L.style.top = `${s.y - (f ? 0 : 22)}px`; }
      }
      show *= Math.min(1, (until - t) / 400); L.hidden = show < 0.05; L.style.opacity = String(show);
    }
  }
}
