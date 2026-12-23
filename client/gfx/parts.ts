// The shapes soldiers, vehicles and flying things are built from. Each is one merged geometry with its colors in its corners, so a
// thing with thirty details still costs one draw. A corner is either painted a color of its own (skin, leather, steel), or
// takes the color given with each copy (cloth, hull), so both sides share one shape. Sizes are metres; +z is forward, +y up, +x to the left.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU } from '../../shared/defs.ts';

/** cloth or hull: the color of the copy, times a shade (as the eye sees it: 0.5 looks half as bright) */
const T = (shade = 1) => -shade;
type At = [number, number, number];
class Shape {
  private parts: THREE.BufferGeometry[] = []; private c = new THREE.Color();
  put(g: THREE.BufferGeometry, color: number, at: At = [0, 0, 0], rot: At = [0, 0, 0]) {
    if (rot[0] || rot[1] || rot[2]) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot))); g.translate(...at); g.deleteAttribute('uv');
    const n = g.attributes.position.count, a = new Float32Array(n * 4); if (color < 0) this.c.setRGB(1, 1, 1).multiplyScalar((-color) ** 2.2); else this.c.set(color);
    for (let i = 0; i < n; i++) { this.c.toArray(a, i * 4); a[i * 4 + 3] = color < 0 ? 1 : 0; } g.setAttribute('color', new THREE.BufferAttribute(a, 4));
    if (!g.index) g.setIndex([...Array(n).keys()]); this.parts.push(g); return this;
  }
  /** `top`: how much narrower its upper end is, across and from front to back */
  box(w: number, h: number, d: number, color: number, at: At, rot?: At, top: [number, number] = [1, 1]) {
    const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position; if (top[0] !== 1 || top[1] !== 1) { for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * top[0]); p.setZ(i, p.getZ(i) * top[1]); } g.computeVertexNormals(); }
    return this.put(g, color, at, rot);
  }
  /** a round bar along z, r0 at its back end */
  bar(r0: number, r1: number, len: number, color: number, at: At, rot?: At, sides = 6, open = false) { return this.put(new THREE.CylinderGeometry(r1, r0, len, sides, 1, open).rotateX(Math.PI / 2), color, at, rot); }
  /** a round post along y */
  post(r0: number, r1: number, h: number, color: number, at: At, rot?: At, sides = 6, open = false) { return this.put(new THREE.CylinderGeometry(r1, r0, h, sides, 1, open), color, at, rot); }
  build() { const g = mergeGeometries(this.parts)!; for (const p of this.parts) p.dispose(); return g; }
}

const SKIN = 0xd9a77c, LEATHER = 0x3d2f22, CANVAS = 0x6d6347, STEEL = 0x2f3032, WOOD = 0x6b4527, OLIVE = 0x4f5a37, BRASS = 0xc79c43, BLACK = 0x1b1b1b, TIP = 0xd9b53a;

/** any thigh, shin, foot or upper arm: 1 by 1 by 1, hanging down from its joint, and stretched to fit */
const limb = () => new Shape().box(1, 1, 1, T(), [0, -0.5, 0], [0, 0, 0], [1.22, 1.22]).build();
/** a forearm with its hand; the palm is 0.3 from the elbow */
const fore = () => new Shape().box(0.085, 0.26, 0.09, T(), [0, -0.12, 0], undefined, [1.2, 1.2]).box(0.075, 0.12, 0.085, SKIN, [0, -0.3, 0]).build();

export type Kind = 'rifle' | 'hmg' | 'mortar' | 'sniper' | 'bazooka' | 'officer';
/** a body from the hips (0) to the neck (0.6), with what a man of each kind of squad carries on his back */
function torso(kind: Kind) {
  const s = new Shape(); s.box(0.36, 0.2, 0.25, T(0.62), [0, 0.03, 0]).box(0.46, 0.46, 0.27, T(), [0, 0.33, 0], [0, 0, 0], [0.98, 0.86]).box(0.13, 0.12, 0.13, SKIN, [0, 0.59, 0.01]).box(0.24, 0.06, 0.2, T(0.8), [0, 0.565, 0]);
  if (kind === 'sniper') { // a shaggy cape in the colors of leaves
    s.box(0.7, 0.56, 0.5, T(0.72), [0, 0.3, -0.05], undefined, [0.62, 0.5]);
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU, r = 0.27 + (i % 3) * 0.02; s.box(0.12, 0.2, 0.05, [0x59683a, 0x7b7a45, 0x46532f][i % 3], [Math.sin(a) * r * 1.05, 0.08 + (i % 4) * 0.13, Math.cos(a) * r * 0.75 - 0.05], [0.25, a, (i % 5 - 2) * 0.15], [0.5, 1]); } return s.build();
  }
  s.box(0.48, 0.07, 0.3, LEATHER, [0, 0.13, 0]); for (const x of [-0.13, 0.13]) s.box(0.045, 0.42, 0.29, kind === 'officer' ? T(0.8) : LEATHER, [x, 0.35, 0.003], undefined, [1, 0.9]);
  if (kind === 'officer') return s.box(0.05, 0.6, 0.3, LEATHER, [0, 0.34, 0.004], [0, 0, 0.72], [1, 0.9]).box(0.2, 0.17, 0.07, 0x7a5a35, [0.24, 0.02, -0.06], [0, 1.2, 0]).box(0.07, 0.19, 0.12, LEATHER, [-0.23, 0.0, 0.03]).build();
  for (const x of [-0.14, 0.14]) s.box(0.12, 0.12, 0.07, CANVAS, [x, 0.14, 0.17]);
  if (kind === 'rifle') s.box(0.34, 0.36, 0.17, CANVAS, [0, 0.33, -0.21], undefined, [0.95, 0.8]).bar(0.075, 0.075, 0.42, 0x8a8266, [0, 0.54, -0.2], [0, Math.PI / 2, 0], 5).box(0.11, 0.18, 0.08, OLIVE, [-0.2, 0.04, -0.14]).box(0.05, 0.34, 0.04, WOOD, [0.1, 0.24, -0.31]);
  if (kind === 'hmg') { // two boxes of ammunition side by side, a belt of it over the shoulder, and tripod legs
    for (const x of [-0.13, 0.13]) s.box(0.2, 0.32, 0.26, OLIVE, [x, 0.33, -0.26]).box(0.21, 0.05, 0.27, 0x3b4429, [x, 0.5, -0.26]).box(0.205, 0.07, 0.265, BRASS, [x, 0.36, -0.26]);
    s.box(0.065, 0.6, 0.305, BRASS, [0, 0.34, 0.004], [0, 0, -0.72], [1, 0.9]); for (const x of [-0.05, 0.05]) s.box(0.035, 0.66, 0.035, STEEL, [x, 0.4, -0.405], [0, 0, x]);
  }
  if (kind === 'mortar') { // the base plate, with bombs in their sleeves at both sides
    s.box(0.3, 0.34, 0.12, CANVAS, [0, 0.33, -0.18]).post(0.25, 0.25, 0.05, STEEL, [0, 0.36, -0.27], [Math.PI / 2, 0, 0], 8).post(0.1, 0.1, 0.05, 0x55585a, [0, 0.36, -0.31], [Math.PI / 2, 0, 0], 6);
    for (const x of [-0.26, 0.26]) s.post(0.065, 0.065, 0.3, CANVAS, [x, 0.36, -0.2], undefined, 5).post(0.06, 0.012, 0.17, TIP, [x, 0.59, -0.2], undefined, 5, true);
  }
  if (kind === 'bazooka') { // a tall bag with three rockets standing in it
    s.box(0.4, 0.4, 0.22, 0x7c7150, [0, 0.3, -0.24], undefined, [1.05, 1.1]).box(0.41, 0.06, 0.24, LEATHER, [0, 0.38, -0.24]);
    for (const x of [-0.13, 0, 0.13]) s.post(0.055, 0.055, 0.2, OLIVE, [x, 0.56, -0.25], [0, 0, -x * 0.5], 5, true).post(0.055, 0.008, 0.14, TIP, [x * 1.12, 0.72, -0.25], [0, 0, -x * 0.5], 5, true);
  }
  return s.build();
}
/** a head, turning on the neck at 0 */
function head(kind: 'round' | 'flared' | 'cap' | 'hood') {
  const s = new Shape(), ball = (r: number, sides: number, rows: number, part = Math.PI) => new THREE.SphereGeometry(r, sides, rows, 0, TAU, 0, part);
  s.put(ball(0.12, 6, 4).scale(0.95, 1.18, 1.05), SKIN, [0, 0.14, 0.02]).box(0.035, 0.05, 0.05, 0xc7946a, [0, 0.13, 0.145], [-0.3, 0, 0]);
  if (kind === 'round') s.put(ball(0.172, 8, 3, 1.75).scale(1, 1.08, 1.12), T(0.6), [0, 0.165, 0.0]).post(0.188, 0.172, 0.03, T(0.48), [0, 0.142, 0.012], undefined, 8, true).box(0.236, 0.1, 0.012, LEATHER, [0, 0.09, 0.03]); // the Allies' round one
  if (kind === 'flared') s.put(ball(0.172, 8, 3, 1.4).scale(1, 1, 1.1), T(0.5), [0, 0.17, 0]).post(0.225, 0.168, 0.12, T(0.42), [0, 0.135, -0.025], [-0.12, 0, 0], 8, true).box(0.24, 0.03, 0.1, T(0.42), [0, 0.185, 0.18], [0.25, 0, 0]); // the Axis one comes down over ears and neck
  if (kind === 'cap') s.post(0.135, 0.135, 0.06, 0x23211f, [0, 0.215, 0.005], undefined, 9).post(0.14, 0.2, 0.075, T(), [0, 0.28, 0], [0.12, 0, 0], 9).box(0.2, 0.02, 0.12, BLACK, [0, 0.19, 0.15], [0.35, 0, 0]);
  if (kind === 'hood') { s.put(ball(0.17, 7, 4, 2.1).scale(1, 1.08, 1.08), T(0.72), [0, 0.16, -0.035]).box(0.36, 0.14, 0.3, T(0.66), [0, 0.03, -0.05], undefined, [0.75, 0.8]); for (let i = 0; i < 5; i++) { const a = i * 2.4; s.box(0.08, 0.13, 0.03, [0x59683a, 0x7b7a45, 0x46532f][i % 3], [Math.sin(a) * 0.12, 0.27 - (i % 3) * 0.05, Math.cos(a) * 0.1 - 0.05], [0.4 * Math.cos(a), a, -0.5 * Math.sin(a)], [0.4, 1]); } }
  return s.build();
}
/** a man led by a player wears that player's color: over both shoulders, where the commander sees it, and round the chest */
const band = () => { const s = new Shape().box(0.475, 0.08, 0.29, T(), [0, 0.27, 0]); for (const x of [-0.18, 0.18]) s.box(0.12, 0.05, 0.27, T(), [x, 0.555, 0]); return s.build(); };

// ---------- weapons: 0 is where the right hand holds them ----------
const rifle = (sniper: boolean) => {
  const s = new Shape(), more = sniper ? 0.12 : 0; s.box(0.05, 0.12, 0.32, WOOD, [0, -0.045, -0.18], [0.12, 0, 0], [0.8, 1]).box(0.05, 0.065, 0.58, WOOD, [0, -0.005, 0.24]).box(0.035, 0.04, 0.24, STEEL, [0, 0.035, 0.08]).box(0.028, 0.028, 0.5 + more, STEEL, [0, 0.025, 0.55 + more / 2]).box(0.06, 0.018, 0.018, STEEL, [-0.04, 0.035, 0.05]);
  if (sniper) s.bar(0.026, 0.032, 0.3, BLACK, [0, 0.095, 0.1], undefined, 6).box(0.02, 0.05, 0.03, STEEL, [0, 0.06, 0.1]).box(0.06, 0.075, 0.12, 0x6f7147, [0, 0, 0.42]).box(0.034, 0.036, 0.1, 0x6f7147, [0, 0.025, 0.72]); else s.box(0.012, 0.035, 0.02, STEEL, [0, 0.05, 0.77]).box(0.055, 0.07, 0.03, STEEL, [0, -0.003, 0.4]);
  return s.build();
};
const smg = () => new Shape().box(0.05, 0.075, 0.34, STEEL, [0, 0.045, 0.1]).bar(0.02, 0.02, 0.24, STEEL, [0, 0.05, 0.38], undefined, 5).box(0.045, 0.1, 0.24, WOOD, [0, -0.01, -0.19], [0.18, 0, 0], [0.8, 1]).box(0.04, 0.1, 0.05, WOOD, [0, -0.03, 0]).box(0.035, 0.19, 0.055, BLACK, [0, -0.08, 0.15], [-0.08, 0, 0]).box(0.045, 0.05, 0.14, WOOD, [0, 0.005, 0.28]).build();
/** a little larger than life, or it would be lost in his hands */
const revolver = () => new Shape().box(0.034, 0.13, 0.05, WOOD, [0, -0.05, -0.012], [0.32, 0, 0], [0.85, 0.8]).box(0.032, 0.066, 0.12, STEEL, [0, 0.036, 0.055]).bar(0.034, 0.034, 0.07, 0x44474b, [0, 0.036, 0.065], undefined, 7).bar(0.016, 0.014, 0.2, STEEL, [0, 0.05, 0.205], undefined, 6).box(0.012, 0.014, 0.16, STEEL, [0, 0.03, 0.18]).box(0.008, 0.022, 0.018, STEEL, [0, 0.073, 0.29]).box(0.012, 0.03, 0.014, STEEL, [0, 0.078, -0.008], [-0.5, 0, 0]).box(0.01, 0.008, 0.055, STEEL, [0, -0.028, 0.045]).build();
/** 0 is between the two handles at the back */
const hmg = () => new Shape().box(0.12, 0.16, 0.46, 0x33363a, [0, 0, 0.29]).box(0.13, 0.04, 0.3, STEEL, [0, 0.1, 0.32]).bar(0.055, 0.055, 0.5, 0x3f443c, [0, 0.01, 0.76], undefined, 7).bar(0.022, 0.022, 0.18, STEEL, [0, 0.01, 1.08], undefined, 5).bar(0.045, 0.045, 0.05, BLACK, [0, 0.01, 1.16], undefined, 6).box(0.17, 0.025, 0.03, STEEL, [0, 0.03, 0.01]).box(0.03, 0.1, 0.03, WOOD, [-0.075, 0, 0]).box(0.03, 0.1, 0.03, WOOD, [0.075, 0, 0]).build();
/** stands on the ground at 0; the gun's cradle is 1.05 up. The belt and its box hang on the left */
const tripod = () => {
  const s = new Shape(); s.post(0.05, 0.05, 0.12, STEEL, [0, 1.02, 0]); const leg = (x: number, z: number) => { const l = Math.hypot(x, 1.02, z), g = new THREE.BoxGeometry(0.045, l, 0.045); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-x / l, 1.02 / l, -z / l))); s.put(g, STEEL, [x / 2, 0.51, z / 2]).box(0.1, 0.03, 0.1, STEEL, [x, 0.02, z]); };
  leg(0, 0.55); leg(-0.42, -0.34); leg(0.42, -0.34); s.box(0.16, 0.2, 0.28, OLIVE, [0.19, 0.96, -0.12]).box(0.165, 0.05, 0.285, BRASS, [0.19, 0.99, -0.12]).box(0.12, 0.02, 0.1, BRASS, [0.1, 1.13, -0.12], [0, 0, -0.3]); return s.build();
};
const launcher = () => new Shape().bar(0.068, 0.068, 1.5, OLIVE, [0, 0, 0.05], undefined, 8, true).bar(0.088, 0.068, 0.07, 0x3b4429, [0, 0, -0.7], undefined, 8).bar(0.07, 0.085, 0.06, 0x3b4429, [0, 0, 0.79], undefined, 8).bar(0.05, 0.05, 0.012, BLACK, [0, 0, 0.815], undefined, 6).box(0.035, 0.13, 0.045, WOOD, [0, -0.12, 0.12]).box(0.035, 0.11, 0.045, WOOD, [0, -0.11, 0.32]).box(0.05, 0.07, 0.2, WOOD, [0, -0.08, -0.1]).box(0.015, 0.09, 0.04, STEEL, [0.075, 0.06, 0.5]).box(0.02, 0.03, 0.12, STEEL, [0.075, 0.07, 0.24]).build();
/** the mortar's tube on a man's shoulder */
const tube = () => new Shape().bar(0.062, 0.058, 0.98, 0x3a3f41, [0, 0, 0], undefined, 8).bar(0.075, 0.075, 0.07, STEEL, [0, 0, 0.42], undefined, 8).bar(0.035, 0.065, 0.1, STEEL, [0, 0, -0.52], undefined, 6).bar(0.05, 0.05, 0.01, BLACK, [0, 0, 0.488], undefined, 8).build();
/** ready to fire: 0 is on the ground under the breech, the muzzle 0.95 up and 0.45 in front */
export const MUZZLE = { y: 0.95, z: 0.45, lean: 0.44 };
const mortar = () => {
  const s = new Shape(), a = MUZZLE.lean - Math.PI / 2; s.post(0.3, 0.27, 0.05, STEEL, [0, 0.03, 0], undefined, 8); s.bar(0.066, 0.06, 1, 0x3a3f41, [0, 0.52, 0.225], [a, 0, 0], 8).bar(0.076, 0.076, 0.06, STEEL, [0, 0.88, 0.41], [a, 0, 0], 8).bar(0.052, 0.052, 0.012, BLACK, [0, 0.972, 0.45], [a, 0, 0], 8);
  for (const x of [-1, 1]) s.box(0.035, 0.86, 0.035, STEEL, [x * 0.14, 0.37, 0.55], [-0.36, 0, x * 0.3]); s.box(0.3, 0.03, 0.03, STEEL, [0, 0.36, 0.55]).box(0.05, 0.09, 0.05, BRASS, [0.09, 0.74, 0.36]); return s.build();
};
const glasses = () => new Shape().bar(0.03, 0.04, 0.14, BLACK, [-0.045, 0, 0.02]).bar(0.03, 0.04, 0.14, BLACK, [0.045, 0, 0.02]).box(0.05, 0.03, 0.05, BLACK, [0, 0, 0]).build();
const grenade = () => new Shape().put(new THREE.SphereGeometry(0.05, 7, 5).scale(1, 1.3, 1), 0x46512f, [0, 0, 0]).box(0.03, 0.04, 0.03, STEEL, [0, 0.075, 0]).box(0.016, 0.09, 0.022, STEEL, [0.045, 0.03, 0]).build();
const smoke = () => new Shape().post(0.042, 0.042, 0.16, 0x55613f, [0, 0, 0], undefined, 8).post(0.044, 0.044, 0.035, 0xe9e4d0, [0, 0.03, 0], undefined, 8, true).box(0.03, 0.04, 0.03, STEEL, [0, 0.1, 0]).build();
/** a canvas bag of explosives, its flap strapped down and a cord to pull; 0 is the middle of its handle */
const satchel = () => { const s = new Shape(); s.box(0.36, 0.26, 0.15, 0x77694a, [0, -0.19, 0], undefined, [0.94, 0.9]).box(0.37, 0.1, 0.165, 0x8b7b57, [0, -0.09, 0]); for (const x of [-0.1, 0.1]) s.box(0.03, 0.27, 0.172, LEATHER, [x, -0.185, 0]).box(0.025, 0.07, 0.025, LEATHER, [x, -0.03, 0]); return s.box(0.22, 0.025, 0.03, LEATHER, [0, 0, 0]).post(0.022, 0.022, 0.09, STEEL, [0.14, -0.02, 0.03], undefined, 6).box(0.012, 0.012, 0.16, 0xd8d0b8, [0.14, 0.03, 0.09]).build(); };

// ---------- things that fly, nose along +z ----------
const drop = (r: number, nose: number, tail: number, color: number, ring: number, fins: number, s = new Shape()) => { // a teardrop with a ring round it and four fins
  s.put(new THREE.LatheGeometry([[0, -tail], [r * 0.32, -tail * 0.96], [r * 0.4, -tail * 0.55], [r, -nose * 0.1], [r, nose * 0.35], [r * 0.6, nose * 0.8], [0, nose]].map(([x, y]) => new THREE.Vector2(x, y)), 8).rotateX(Math.PI / 2), color).bar(r * 1.03, r * 1.03, nose * 0.14, ring, [0, 0, nose * 0.2], undefined, 8, true);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; s.box(fins, 0.012 + r * 0.06, tail * 0.42, STEEL, [Math.cos(a) * fins * 0.55, Math.sin(a) * fins * 0.55, -tail * 0.8], [0, 0, a]); } return s.build();
};
/** a single-engined ground attack plane, 13 m across */
function plane() {
  const s = new Shape(), H = T(), D = T(0.8); s.box(1.25, 1.35, 4.4, H, [0, 0, 1.4]).box(1.25, 4.4, 1.35, H, [0, 0, -3], [-Math.PI / 2, 0, 0], [0.35, 0.45]).bar(0.62, 0.5, 0.9, D, [0, 0, 3.95], undefined, 9).bar(0.3, 0.05, 0.5, 0xb03a2a, [0, 0, 4.6], undefined, 7).box(0.16, 3.2, 0.05, 0x2a2a2a, [0, 0, 4.55], [0, 0, 0.6]);
  for (const x of [-1, 1]) s.box(6, 0.24, 2.1, H, [x * 3.4, -0.05, 1.1], [0, 0, x * 0.07], [1, 0.8]).box(1.5, 0.05, 0.9, 0xe4dfcf, [x * 4.6, 0.17, 1.1], [0, 0, x * 0.07]).box(0.09, 0.09, 1, STEEL, [x * 2.6, -0.1, 2.5]).box(2.2, 0.16, 1.1, D, [x * 1.3, 0.35, -4.7]);
  return s.box(0.16, 1.7, 1.3, D, [0, 1.15, -4.7], undefined, [1, 0.6]).box(0.8, 0.6, 1.9, 0x9fb6c2, [0, 0.9, 0.9], undefined, [0.7, 0.65]).box(0.3, 0.3, 2.6, D, [0, -0.72, 0.8]).build();
}
export const FLYING = { plane: plane(), shell: drop(0.085, 0.24, 0.3, 0x59612f, TIP, 0.12), bomb: drop(0.24, 0.75, 0.85, 0x4a5040, TIP, 0.42), grenade: grenade(), smoke: smoke(), satchel: satchel() };

// ---------- vehicles: the cloth color is the hull's ----------
const road = (r: number, w: number) => new THREE.CylinderGeometry(r, r, w, 9).rotateZ(Math.PI / 2);
function tankHull() {
  const s = new Shape(), H = T(), D = T(0.78), track = new THREE.Shape([[-2.05, 0], [1.85, 0], [2.3, 0.42], [2.2, 0.78], [-2.2, 0.82], [-2.38, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)));
  s.box(1.95, 0.55, 4.2, D, [0, 0.72, 0]).box(2.5, 0.34, 3.6, H, [0, 1.12, -0.25], undefined, [0.92, 0.94]).box(2.1, 0.09, 1.25, H, [0, 1.02, 1.87], [0.72, 0, 0]).box(2.1, 0.07, 0.62, D, [0, 0.52, 2.1], [-0.75, 0, 0]);
  for (const x of [-1, 1]) {
    s.put(new THREE.ExtrudeGeometry(track, { depth: 0.5, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.25, 0, 0), 0x1f1d1b, [x * 1.27, 0.02, 0]); for (let i = 0; i < 5; i++) s.put(road(0.31, 0.54), T(0.6), [x * 1.28, 0.36, -1.5 + i * 0.75]).put(road(0.1, 0.57), STEEL, [x * 1.28, 0.36, -1.5 + i * 0.75]); for (const z of [-2, 1.98]) s.put(road(0.22, 0.55), T(0.5), [x * 1.28, 0.56, z]);
    for (let i = 0; i < 11; i++) s.box(0.53, 0.035, 0.09, 0x35302b, [x * 1.27, 0.83, -2 + i * 0.4]);
    s.box(0.6, 0.05, 3.9, H, [x * 1.28, 0.93, -0.25]).box(0.6, 0.05, 0.62, H, [x * 1.28, 0.81, 1.95], [0.4, 0, 0]).box(0.04, 0.16, 3.7, H, [x * 1.57, 0.86, -0.3]).box(0.6, 0.05, 0.34, H, [x * 1.28, 0.85, -2.32], [-0.5, 0, 0]);
    s.post(0.07, 0.07, 0.09, 0xd9d2b0, [x * 0.8, 1.16, 1.86], [1.2, 0, 0], 7).box(0.45, 0.05, 0.4, T(0.88), [x * 0.5, 1.31, 1.12]).bar(0.07, 0.07, 0.5, 0x5a3b2a, [x * 0.7, 0.98, -2.2], undefined, 6);
  }
  s.box(0.42, 0.24, 0.9, T(0.85), [1.24, 1.08, 0.2]).box(0.4, 0.22, 0.6, CANVAS, [-1.25, 1.07, -1.25]).bar(0.13, 0.13, 1.7, 0x8a8062, [0, 1.38, -1.98], [0, Math.PI / 2, 0], 7).box(0.24, 0.3, 0.14, OLIVE, [1.2, 1.12, -1.3]).box(0.24, 0.3, 0.14, OLIVE, [1.2, 1.12, -1.48]).box(0.05, 0.05, 1.3, WOOD, [-1.2, 1, 0.3]).box(0.2, 0.04, 0.24, STEEL, [-1.2, 1, 0.98]);
  for (let i = 0; i < 4; i++) s.box(0.24, 0.07, 0.32, 0x2a2623, [-0.42 + i * 0.28, 1.13, 1.82], [0.72, 0, 0]); for (let i = 0; i < 5; i++) s.box(1.3, 0.035, 0.09, 0x26241f, [0, 1.305, -1.05 - i * 0.16]); // spare track links in front, the engine's grille behind
  return s.put(new THREE.SphereGeometry(0.13, 7, 4), T(0.8), [-0.62, 1.17, 1.5]).bar(0.025, 0.025, 0.4, STEEL, [-0.62, 1.2, 1.72], undefined, 5).build();
}
/** turns on a ring 1.3 above the ground; the gun is 0.42 above that */
function tankTurret() {
  const s = new Shape(), H = T(1.04), D = T(0.8); s.post(0.78, 0.78, 0.08, D, [0, 0.02, 0], undefined, 12).box(1.62, 0.56, 1.75, H, [0, 0.33, -0.05], undefined, [0.82, 0.86]).box(1.1, 0.36, 0.55, H, [0, 0.4, -1.05], undefined, [0.95, 0.9]).box(1.05, 0.42, 0.26, D, [0, 0.36, 0.86]).bar(0.2, 0.16, 0.36, D, [0, 0.42, 1.08], undefined, 9);
  s.bar(0.095, 0.075, 2.3, T(0.72), [0, 0.42, 2.3], undefined, 9).bar(0.12, 0.12, 0.3, T(0.6), [0, 0.42, 3.5], undefined, 9).bar(0.065, 0.065, 0.02, BLACK, [0, 0.42, 3.66], undefined, 9).bar(0.022, 0.022, 0.4, STEEL, [-0.34, 0.4, 1.12], undefined, 5);
  s.post(0.3, 0.27, 0.16, D, [-0.35, 0.68, -0.3], undefined, 9).post(0.23, 0.23, 0.02, 0x23221f, [-0.35, 0.77, -0.3], undefined, 9).post(0.24, 0.24, 0.035, H, [-0.35, 0.92, -0.6], [1.15, 0, 0], 9).box(0.42, 0.04, 0.38, D, [0.36, 0.63, -0.18]);
  s.post(0.025, 0.025, 0.34, STEEL, [-0.35, 0.9, -0.02], undefined, 5).box(0.07, 0.09, 0.42, STEEL, [-0.35, 1.08, 0.05]).bar(0.018, 0.018, 0.55, STEEL, [-0.35, 1.09, 0.52], undefined, 5).box(0.08, 0.12, 0.16, OLIVE, [-0.26, 1.05, 0.02]); // the machine gun on the roof
  s.box(0.9, 0.24, 0.24, CANVAS, [0, 0.38, -1.42]).bar(0.1, 0.1, 0.85, 0x8a8062, [0, 0.56, -1.4], [0, Math.PI / 2, 0], 6).box(0.012, 1.1, 0.012, STEEL, [0.55, 1.1, -0.75], [-0.08, 0, 0]); for (const x of [-1, 1]) s.box(0.05, 0.2, 0.6, D, [x * 0.79, 0.34, -0.2]); return s.build();
}
function truck() {
  const s = new Shape(), PALE = 0xb8a878, CRATE = 0x9a7444; s.box(1.9, 0.25, 5.2, T(0.8), [0, 0.8, 0]).box(1.3, 0.6, 1.25, T(), [0, 1.2, 2], undefined, [0.92, 1]).box(1.9, 0.62, 1.1, T(), [0, 1.23, 0.85]).box(2, 0.5, 3, T(), [0, 1.15, -1.15]).box(1.95, 0.08, 1.15, T(), [0, 2.1, 0.85]).box(1.9, 0.5, 0.08, T(), [0, 1.8, 0.33]); for (const x of [-0.92, 0.92]) for (const z of [0.35, 1.38]) s.box(0.06, 0.6, 0.06, T(), [x, 1.8, z]);
  for (let i = 0; i < 6; i++) s.box(0.05, 0.4, 0.04, T(0.6), [-0.4 + i * 0.16, 1.18, 2.64]); for (const x of [-0.5, 0.5]) s.post(0.1, 0.1, 0.1, 0xd9d2b0, [x, 1.44, 2.6], [Math.PI / 2, 0, 0], 8); s.box(1.9, 0.14, 0.12, T(0.6), [0, 0.75, 2.75]); for (const x of [-0.85, 0.85]) s.box(0.42, 0.06, 1, T(), [x, 1.02, 1.95]);
  s.box(2, 1.05, 2.8, PALE, [0, 1.9, -1.15]).box(2, 0.28, 2.8, PALE, [0, 2.56, -1.15], undefined, [0.65, 1]); for (const z of [-2.4, -1.6, -0.7, 0.1]) s.box(2.05, 1.02, 0.05, 0xa09064, [0, 1.9, z]); s.box(2.06, 1.1, 0.14, 0x55613f, [0, 1.88, -0.2]);
  s.box(0.7, 0.5, 0.45, CRATE, [-0.45, 1.2, -2.6]).box(0.7, 0.5, 0.45, CRATE, [0.45, 1.2, -2.6]).box(0.6, 0.45, 0.4, CRATE, [0, 1.68, -2.6]); for (const x of [-0.95, 0.95]) for (const z of [1.85, -0.9, -1.85]) s.put(road(0.44, 0.32), 0x1d1d1d, [x, 0.45, z]).put(road(0.2, 0.34), T(0.7), [x, 0.45, z]); return s.build();
}
function jeep() {
  const s = new Shape(), H = T(), D = T(0.75); s.box(1.5, 0.34, 3.3, H, [0, 0.72, 0]).box(1.36, 0.3, 1.1, H, [0, 1.02, 1.05], undefined, [0.92, 1]).box(1.5, 0.06, 1.7, D, [0, 0.9, -0.55]); for (const x of [-0.74, 0.74]) s.box(0.06, 0.32, 1.1, H, [x, 1.02, -1.05]).box(0.34, 0.05, 0.95, H, [x * 1.08, 0.88, 1.1]).box(0.34, 0.05, 0.8, H, [x * 1.08, 0.88, -1.1]);
  s.box(1.5, 0.34, 0.06, H, [0, 1.02, -1.62]); for (let i = 0; i < 7; i++) s.box(0.05, 0.3, 0.03, 0x24221e, [-0.33 + i * 0.11, 0.95, 1.66]); for (const x of [-0.5, 0.5]) s.post(0.09, 0.09, 0.05, 0xd9d2b0, [x, 1, 1.66], [Math.PI / 2, 0, 0], 8); s.box(1.5, 0.12, 0.1, D, [0, 0.62, 1.74]);
  s.box(1.5, 0.05, 0.05, STEEL, [0, 1.52, 0.45]); for (const x of [-0.75, 0.75]) s.box(0.05, 0.42, 0.05, STEEL, [x, 1.32, 0.45]); for (const x of [-0.4, 0.4]) s.box(0.5, 0.16, 0.5, CANVAS, [x, 1, -0.2]).box(0.5, 0.4, 0.1, CANVAS, [x, 1.2, -0.44], [-0.12, 0, 0]); s.box(0.04, 0.04, 0.5, STEEL, [0.4, 1.22, 0.4], [0.5, 0, 0]);
  for (const x of [-0.8, 0.8]) for (const z of [-1.1, 1.1]) s.put(road(0.38, 0.24), 0x1d1d1d, [x, 0.38, z]).put(road(0.17, 0.26), T(0.8), [x, 0.38, z]); s.put(road(0.36, 0.2).rotateY(Math.PI / 2), 0x1d1d1d, [0, 0.98, -1.76]).put(road(0.16, 0.22).rotateY(Math.PI / 2), T(0.8), [0, 0.98, -1.76]);
  return s.post(0.045, 0.045, 0.95, STEEL, [0, 1.38, -0.62]).box(0.2, 0.26, 0.16, OLIVE, [-0.62, 1.02, -1.75]).box(0.4, 0.2, 0.3, OLIVE, [0.45, 1.02, -1.3]).box(0.5, 0.18, 0.28, 0x8a8062, [-0.4, 1.02, -1.38]).build();
}

const g = { limb: limb(), fore: fore(), band: band(), rifleman: torso('rifle'), hmgman: torso('hmg'), mortarman: torso('mortar'), sniperman: torso('sniper'), bazookaman: torso('bazooka'), officer: torso('officer'), round: head('round'), flared: head('flared'), cap: head('cap'), hood: head('hood'),
  rifle: rifle(false), sniper: rifle(true), smg: smg(), revolver: revolver(), hmg: hmg(), tripod: tripod(), launcher: launcher(), tube: tube(), mortar: mortar(), glasses: glasses(), grenade: FLYING.grenade, smoke: FLYING.smoke, satchel: FLYING.satchel, tankHull: tankHull(), tankTurret: tankTurret(), truck: truck(), jeep: jeep(),
  steering: new Shape().put(new THREE.TorusGeometry(0.17, 0.022, 5, 12), BLACK).box(0.32, 0.03, 0.02, BLACK, [0, 0, 0]).box(0.03, 0.16, 0.02, BLACK, [0, -0.08, 0]).build(), pane: new THREE.BoxGeometry(1, 1, 1), ring: new THREE.RingGeometry(0.5, 0.65, 18).rotateX(-Math.PI / 2) };
export type PartName = keyof typeof g;
export const PARTS: Record<PartName, THREE.BufferGeometry> = g;
/** too thin or small for their shadow to be seen: the shadow map has a texel every 0.1 m */
export const NO_SHADOW: ReadonlySet<PartName> = new Set<PartName>(['fore', 'band', 'rifle', 'sniper', 'smg', 'revolver', 'tripod', 'glasses', 'grenade', 'smoke', 'satchel', 'steering', 'pane', 'ring']);

/** for the shapes above. A copy whose color is negative is burnt out: everything on it takes that color */
export function painted() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', `vec3 dye = vec3( 1.0 );
#ifdef USE_INSTANCING_COLOR
dye = instanceColor.rgb;
#endif
vColor = vec4( color.rgb * mix( vec3( 1.0 ), abs( dye ), dye.r < 0.0 ? 1.0 : color.a ), 1.0 );`);
  }; return m;
}
