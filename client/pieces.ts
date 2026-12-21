// The set pieces this side has found, as the commander sees them: signs on the minimap and names over the ground.
import { PIECES, TEAMS, TOWER } from '../shared/defs.ts';
import type { World } from '../shared/world.ts';
import type { Stage } from './gfx/stage.ts';
import { el } from './ui.ts';

/** a tower is a triangle, a mortar a circle, a dump a square; grey and crossed out once destroyed. `known`: SlowInfo.pieces */
export function drawPieces(g: CanvasRenderingContext2D, X: (x: number) => number, Z: (z: number) => number, world: World, known: number[]) {
  for (const p of world.pieces) {
    const s = known[p.i]; if (!s) continue; const x = X(p.x), z = Z(p.z), R = 5; g.fillStyle = s === 1 ? TEAMS[1].css : '#777'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath();
    if (p.kind === 'tower') { g.moveTo(x, z - R); g.lineTo(x + R, z + R - 1); g.lineTo(x - R, z + R - 1); g.closePath(); } else if (p.kind === 'mortar') g.arc(x, z, R - 1, 0, 7); else g.rect(x - R + 1, z - R + 1, 2 * R - 2, 2 * R - 2);
    g.fill(); g.stroke(); if (s === 2) { g.strokeStyle = '#000'; g.beginPath(); g.moveTo(x - R, z - R); g.lineTo(x + R, z + R); g.moveTo(x + R, z - R); g.lineTo(x - R, z + R); g.stroke(); }
  }
}
export class PieceLabels {
  private list: HTMLElement[]; private world: World;
  constructor(world: World, parent: HTMLElement) { this.world = world; this.list = world.pieces.map(p => el('div', { class: 'plbl', css: { color: TEAMS[1].css } }, PIECES[p.kind].toUpperCase())); parent.append(...this.list); }
  update(stage: Stage, known: number[]) { for (const p of this.world.pieces) { const L = this.list[p.i], s = known[p.i] === 1 ? stage.toScreen(p.x, p.y + (p.kind === 'tower' ? TOWER.height + 3 : 3.4), p.z) : null; L.hidden = !s?.ok; if (s) { L.style.left = `${s.x}px`; L.style.top = `${s.y}px`; } } }
}
