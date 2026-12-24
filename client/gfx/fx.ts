// Short-lived effects: tracers, muzzle flashes, dust, shells, explosions, fires, rockets, order markers.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FIRE, lerp, STRIKE, SUPPLY, TAU, TEAMS, wrapA, type Team } from '../../shared/defs.ts';
import { alongPath, pathOf, type Path, type Shot } from '../../shared/flight.ts';
import type { Vec3, World } from '../../shared/world.ts';
import { LIGHT, SIGNAL as FAR } from './fog.ts';
import { FLYING, painted } from './parts.ts';
import { canvasTexture } from './scenery.ts';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const blob = (size: number, stops: [number, string][], spots = [[0.5, 0.5, 0.5]]) => { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d')!; for (const [x, y, r] of spots) { const gr = g.createRadialGradient(x * size, y * size, 0, x * size, y * size, r * size); for (const [o, s] of stops) gr.addColorStop(o, s); g.fillStyle = gr; g.fillRect(0, 0, size, size); } return canvasTexture(c); };
const TRACERS = 500, WP = 2400, STREAKS = 160, PUFFS = 14, SMOKE = 1600, DEBRIS = 400, CRATERS = 40, FLASHES = 48, DUSTS = 70, PLUME = 10, ZONES = 32, ROUND = 40;
interface Timed { /** nothing, if tick() draws it as puffs or debris */ m: THREE.Object3D | null; life: number; max: number; tick: (u: number, dt: number) => void; free?: () => void }
/** what an aircraft does while it is overhead: metres a second, metres above its target, how far behind the target it is when the first bomb lands, and for how many seconds before and after that it is drawn */
const PLANE = { speed: 55, height: 30, behind: 12, shown: 4 };
type Thrown = 'mortar' | 'grenade' | 'smoke';
interface Fire { x: number; z: number; life: number; k: number; t: number }

/** Many soft pictures turned to the camera, in one draw. Filled again every frame: start(), add() each one, done(). */
class Puffs {
  private at: THREE.InstancedBufferAttribute; private size: THREE.InstancedBufferAttribute; private tint: THREE.InstancedBufferAttribute; private geo = new THREE.InstancedBufferGeometry(); private max: number; private n = 0; private eye = new THREE.Vector3(); private far: Float32Array; private order: number[] = []; private raw: Float32Array;
  constructor(scene: THREE.Scene, max: number, map: THREE.Texture, o: THREE.MeshBasicMaterialParameters = {}, renderOrder = 0, defines: Record<string, string> = {}) {
    this.max = max; this.raw = new Float32Array(max * 9); this.far = new Float32Array(max); const attr = (k: number) => new THREE.InstancedBufferAttribute(new Float32Array(max * k), k).setUsage(THREE.DynamicDrawUsage), q = new THREE.PlaneGeometry(1, 1), g = this.geo;
    this.at = attr(3); this.size = attr(2); this.tint = attr(4); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv); g.setAttribute('puffAt', this.at); g.setAttribute('puffSize', this.size); g.setAttribute('puffTint', this.tint); g.instanceCount = 0;
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, ...o }); mat.defines = defines;
    mat.onBeforeCompile = sh => { // always turned to the camera
      sh.vertexShader = 'attribute vec3 puffAt; attribute vec2 puffSize; attribute vec4 puffTint; varying vec4 vTint;\n' + sh.vertexShader.replace('#include <project_vertex>', 'vTint = puffTint; vec4 mvPosition = modelViewMatrix * vec4( puffAt, 1.0 ); mvPosition.xy += position.xy * puffSize; gl_Position = projectionMatrix * mvPosition;');
      sh.fragmentShader = 'varying vec4 vTint;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor *= vTint;');
    };
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = renderOrder; m.onBeforeRender = (_r, _s, cam) => { this.eye.setFromMatrixPosition(cam.matrixWorld); }; scene.add(m);
  }
  start() { this.n = 0; }
  add(x: number, y: number, z: number, w: number, h: number, c: THREE.Color, a: number) { if (this.n === this.max) return; const r = this.raw, i = this.n++ * 9; r[i] = x; r[i + 1] = y; r[i + 2] = z; r[i + 3] = w; r[i + 4] = h; r[i + 5] = c.r; r[i + 6] = c.g; r[i + 7] = c.b; r[i + 8] = a; }
  /** `sort`: farthest first, as seen from the last frame's camera; needed when different colors overlap */
  done(sort = false) {
    const { n, raw, far, order, eye } = this, A = this.at.array, S = this.size.array, T = this.tint.array; order.length = n; for (let i = 0; i < n; i++) order[i] = i;
    if (sort) { for (let i = 0; i < n; i++) far[i] = (raw[i * 9] - eye.x) ** 2 + (raw[i * 9 + 1] - eye.y) ** 2 + (raw[i * 9 + 2] - eye.z) ** 2; order.sort((a, b) => far[b] - far[a]); }
    for (let i = 0; i < n; i++) { const k = order[i] * 9; for (let j = 0; j < 3; j++) A[i * 3 + j] = raw[k + j]; S[i * 2] = raw[k + 3]; S[i * 2 + 1] = raw[k + 4]; for (let j = 0; j < 4; j++) T[i * 4 + j] = raw[k + 5 + j]; }
    this.geo.instanceCount = n; for (const a of [this.at, this.size, this.tint]) { a.clearUpdateRanges(); if (n) { a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } }
  }
}
/** Many copies of one flying thing in one draw. Filled again every frame, like Puffs */
class Flock {
  private im: THREE.InstancedMesh; private o = new THREE.Object3D(); private n = 0;
  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, m: THREE.Material, max: number, shadow = false) { this.o.rotation.order = 'YXZ'; const im = (this.im = new THREE.InstancedMesh(geo, m, max)); im.setColorAt(0, WHITE); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.castShadow = shadow; im.count = 0; im.visible = false; scene.add(im); }
  start() { this.n = 0; }
  /** nose along dx, dy, dz; spin: tumbling head over heels (radians) */
  add(x: number, y: number, z: number, dx: number, dy: number, dz: number, size: number, spin = 0, color = WHITE) {
    if (this.n === this.im.instanceMatrix.count) return; const o = this.o; o.position.set(x, y, z); o.rotation.set(spin - Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0); o.scale.setScalar(size); o.updateMatrix(); this.im.setMatrixAt(this.n, o.matrix); this.im.setColorAt(this.n++, color);
  }
  done() { const { im, n } = this; im.count = n; im.visible = n > 0; if (n) im.instanceMatrix.needsUpdate = im.instanceColor!.needsUpdate = true; }
}
const HERE: Vec3 = { x: 0, y: 0, z: 0 }, AHEAD: Vec3 = { x: 0, y: 0, z: 0 }; // scratch, for shells in flight
const WHITE = new THREE.Color(0xffffff), WING = [0x6b7562, 0x6e6a5c].map(c => new THREE.Color(c)), FLAME = new THREE.Color(0xffa040), SOOT = new THREE.Color(0x2c2825), SIGNAL = new THREE.Color(0xd8352a), MARKED = TEAMS.map(t => new THREE.Color(t.smoke)), VALID = new THREE.Color(0x7dffb0), DANGER = new THREE.Color(0xff4a3a), PLASTER = new THREE.Color(0xb5a68c), BLOOD = new THREE.Color(0x5a2a22), EARTH = new THREE.Color(0xb8a27a), BLAST = [0x2f2b28, 0x45403a, 0x6a6258].map(c => new THREE.Color(c)), BITS = [0x3a332c, 0x8a7c62].map(c => new THREE.Color(c));

export class Fx {
  /** told how far each rocket and tank shell flew in a frame */ onFly: (a: Vec3, b: Vec3) => void = () => {};
  private scene: THREE.Scene; private world: World; private streaks: { a: Vec3; d: Vec3; len: number; at: number; team: Team }[] = []; private streakMesh: THREE.InstancedMesh; private box: THREE.Mesh; private timed: Timed[] = []; private fires: Fire[] = []; private shells: { path: Path; t: number; own: boolean; w: Thrown }[] = [];
  private planes: { x: number; y: number; z: number; dir: number; /** seconds since its first bomb landed */ t: number; team: Team; /** where it is drawn */ px: number; py: number; pz: number }[] = []; private bombs: { x: number; y: number; z: number; tx: number; ty: number; tz: number; t: number; T: number }[] = []; private laid: { id: number; x: number; z: number; team: Team }[] = [];
  private tracers: { a: Vec3; b: Vec3; life: number; team: Team }[] = []; private projs = new Map<number, { m: THREE.Mesh; d: Vec3; v: number; life: number; puff: number }>(); private projGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.6, 6).rotateX(Math.PI / 2);
  private lineGeo = new THREE.BufferGeometry(); private wpGeo = new THREE.BufferGeometry(); private dotGeo = new THREE.BufferGeometry(); private wp: THREE.LineSegments; private dots: THREE.Points;
  private flashes = Array.from({ length: FLASHES }, () => ({ x: 0, y: 0, z: 0, size: 0, life: 0 })); private dusts = Array.from({ length: DUSTS }, () => ({ x: 0, y: 0, z: 0, life: 0, max: 1, k: 1, color: EARTH })); private fi = 0; private di = 0;
  private flashTex = blob(64, [[0, 'rgba(255,255,225,1)'], [0.3, 'rgba(255,205,90,.85)'], [1, 'rgba(255,120,0,0)']]); private puffTex = blob(32, [[0, 'rgba(255,255,255,.9)'], [1, 'rgba(255,255,255,0)']]);
  private smokeTex = blob(64, [[0, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']], [[0.4, 0.4, 0.35], [0.6, 0.35, 0.33], [0.5, 0.6, 0.35], [0.35, 0.58, 0.3], [0.65, 0.6, 0.3]]);
  private ball = new THREE.SphereGeometry(1, 10, 8); private flocks: Record<Thrown | 'bomb' | 'satchel' | 'plane', Flock>; private shellMat = new THREE.MeshLambertMaterial({ color: 0x2c2c2c });
  private markGeo = new THREE.RingGeometry(0.6, 1, 20).rotateX(-Math.PI / 2);
  /** everything soft is drawn by one of these: light, dust, smoke, and the signal smoke that shows through the commander's fog */
  private glow: Puffs; private haze: Puffs; private smoke: Puffs; private signal: Puffs; private mixed = false; private fieldView = false;
  private bits: THREE.InstancedMesh; private bit = new THREE.Object3D(); private craters: THREE.InstancedMesh; private ci = 0;
  constructor(scene: THREE.Scene, world: World) {
    this.scene = scene; this.world = world; this.smoke = new Puffs(scene, SMOKE, this.smokeTex); this.haze = new Puffs(scene, DUSTS, this.puffTex); this.glow = new Puffs(scene, FLASHES + 100, this.flashTex, { blending: THREE.AdditiveBlending }, 0, LIGHT); this.signal = new Puffs(scene, 320, this.smokeTex, {}, 2, FAR);
    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.1, 0.12), new THREE.MeshLambertMaterial(), DEBRIS); this.bits.setColorAt(0, WHITE); this.bits.count = 0;
    { // a crater: a dark hole and a pale rim, as one shape
      const part = (g: THREE.BufferGeometry, color: number, a: number) => { const c = new THREE.Color(color), n = g.attributes.position.count; g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b, a]).flat(), 4)); return g.rotateX(-Math.PI / 2); };
      this.craters = new THREE.InstancedMesh(mergeGeometries([part(new THREE.CircleGeometry(1.7, 18), 0x1f1a15, 0.65), part(new THREE.RingGeometry(1.6, 2.3, 18), 0xb3a688, 0.45)]), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }), CRATERS); this.craters.count = 0;
    }
    const paint = painted(), F = FLYING; this.flocks = { mortar: new Flock(scene, F.shell, paint, 60), grenade: new Flock(scene, F.grenade, paint, 30), smoke: new Flock(scene, F.smoke, paint, 30), bomb: new Flock(scene, F.bomb, paint, 60), satchel: new Flock(scene, F.satchel, paint, 40), plane: new Flock(scene, F.plane, paint, 6, true) };
    for (const m of [this.bits, this.craters]) { m.frustumCulled = false; scene.add(m); }
    this.streakMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.07, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), STREAKS); this.streakMesh.frustumCulled = false; this.streakMesh.count = 0; this.streakMesh.setColorAt(0, new THREE.Color(1, 1, 1)); (this.streakMesh.material as THREE.Material).defines = LIGHT; scene.add(this.streakMesh);
    this.box = new THREE.Mesh(new THREE.PlaneGeometry(STRIKE.wid, STRIKE.len, 4, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.35, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false })); this.box.frustumCulled = false; this.box.visible = false; this.box.renderOrder = 2; scene.add(this.box);
    this.arrow = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false })); this.arrow.frustumCulled = false; this.arrow.visible = false; this.arrow.renderOrder = 3; scene.add(this.arrow);
    const lines = (g: THREE.BufferGeometry, n: number) => { g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setDrawRange(0, 0); };
    lines(this.lineGeo, TRACERS * 2); lines(this.wpGeo, WP * 2); lines(this.dotGeo, WP);
    const tr = new THREE.LineSegments(this.lineGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, toneMapped: false }));
    this.wp = new THREE.LineSegments(this.wpGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, depthTest: false, toneMapped: false })); this.dots = new THREE.Points(this.dotGeo, new THREE.PointsMaterial({ size: 8, sizeAttenuation: false, vertexColors: true, depthTest: false, toneMapped: false }));
    for (const o of [tr, this.wp, this.dots]) { o.frustumCulled = false; scene.add(o); } this.wp.renderOrder = this.dots.renderOrder = 3;
    for (const [x, z] of world.map.fires) this.fire(x, z, Infinity, 1.2);
  }
  clear() { // between matches: keep the map's own fires
    for (const t of this.timed) this.drop(t); this.timed = []; this.shells = []; this.planes = []; this.bombs = []; this.laid = []; for (const f of Object.values(this.flocks)) { f.start(); f.done(); } this.tracers = []; this.streaks = []; this.plumes.clear(); this.zones([], false); this.box.visible = this.arrow.visible = false; for (const id of [...this.projs.keys()]) this.endProjectile(id); this.craters.count = this.ci = 0; for (const p of [...this.flashes, ...this.dusts]) p.life = 0; for (const f of this.fires) if (f.life !== Infinity) f.life = 0;
  }
  private drop(t: Timed) { if (t.m) this.scene.remove(t.m); t.free?.(); }
  private add(m: THREE.Object3D | null, life: number, tick: Timed['tick'], free?: () => void) { if (m) this.scene.add(m); this.timed.push({ m, life, max: life, tick, free }); }

  private y(x: number, z: number) { return this.world.surface(x, z); }
  private up = new THREE.Vector3(0, 1, 0); private lay(m: THREE.Object3D, x: number, z: number, lift: number) { const n = this.world.normal(x, z); m.position.set(x, this.y(x, z) + lift, z); m.quaternion.setFromUnitVectors(this.up, new THREE.Vector3(n.x, n.y, n.z)); }
  /** machine guns: glowing rounds you can follow through the air */
  streak(a: Vec3, b: Vec3, team: Team) { const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1; if (this.streaks.length < STREAKS) this.streaks.push({ a, d: { x: (b.x - a.x) / l, y: (b.y - a.y) / l, z: (b.z - a.z) / l }, len: l, at: 0, team }); }
  tracer(a: Vec3, b: Vec3, team: Team) { if (this.tracers.length < TRACERS) this.tracers.push({ a, b, life: 0.09, team }); }
  flash(x: number, y: number, z: number, size: number, life = 0.05) { Object.assign(this.flashes[this.fi++ % FLASHES], { x, y, z, size: size * rnd(0.8, 1.2), life }); }
  dust(p: Vec3, man: boolean) { const life = man ? 0.25 : 0.55; Object.assign(this.dusts[this.di++ % DUSTS], { x: p.x, y: Math.max(this.y(p.x, p.z) + 0.15, p.y), z: p.z, life, max: life, k: man ? 0.4 : 0.7, color: man ? BLOOD : EARTH }); }
  /** a ball of smoke that grows, drifts and fades */
  private cloud(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, color: THREE.Color, solid: number, life: number) { this.add(null, life, (u, dt) => { x += vx * dt; y += vy * dt; z += vz * dt; const w = size + grow * u; this.mixed = true; this.smoke.add(x, y, z, w, w, color, solid * (1 - u)); }); }
  /** a mortar shell, or something thrown */
  shell(s: Shot, own: boolean, w: Thrown) { this.shells.push({ path: pathOf(s, this.world), t: 0, own, w }); }
  /** A bomb leaves the plane now, and hits x, z in T seconds. It falls from where that plane is drawn; if we never heard of the plane, from where it must be */
  bomb(x: number, z: number, dir: number, T: number) {
    let px = NaN, py = 0, pz = 0, near = STRIKE.len; for (const q of this.planes) { const d = Math.hypot(q.x - x, q.z - z); if (d < near && Math.abs(wrapA(q.dir - dir)) < 0.01) { near = d; px = q.px; py = q.py; pz = q.pz; } }
    const ty = this.y(x, z), back = PLANE.speed * 0.8 * T; if (Number.isNaN(px)) { px = x - Math.sin(dir) * back; py = ty + PLANE.height; pz = z - Math.cos(dir) * back; }
    this.bombs.push({ x: px, y: py - 1, z: pz, tx: x, ty, tz: z, t: 0, T: Math.max(0.01, T) });
  }
  /** satchel charges on the ground: the ones the server says we can see */
  satchels(list: { id: number; x: number; z: number; team: Team }[]) { this.laid = list; }
  marker(x: number, z: number, color: number) { const mt = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }), m = new THREE.Mesh(this.markGeo, mt); this.lay(m, x, z, 0.15); this.add(m, 0.8, u => { mt.opacity = 1 - u; }, () => mt.dispose()); }
  /** a rocket or tank shell in flight, until the explosion with the same id */
  projectile(id: number, a: Vec3, d: Vec3, v: number) { const m = new THREE.Mesh(this.projGeo, this.shellMat); m.position.set(a.x, a.y, a.z); m.lookAt(a.x + d.x, a.y + d.y, a.z + d.z); this.scene.add(m); this.projs.set(id, { m, d, v, life: 150 / v, puff: 5 / v /* no smoke in the shooter's face */ }); }
  endProjectile(id: number) { const p = this.projs.get(id); if (p) { this.scene.remove(p.m); this.projs.delete(id); } }
  /** shapes the airstrike marker to the ground under it */
  private strip(m: THREE.Mesh, x: number, z: number, dir: number) {
    const p = m.geometry.attributes.position, sx = Math.sin(dir), cx = Math.cos(dir); let i = 0;
    for (let a = 0; a <= 16; a++) for (let b = 0; b <= 4; b++) { const f = (a / 16 - 0.5) * STRIKE.len, s = (b / 4 - 0.5) * STRIKE.wid, px = x + sx * f + cx * s, pz = z + cx * f - sx * s; p.setXYZ(i++, px, this.y(px, pz) + 0.3, pz); } p.needsUpdate = true;
  }
  private ring: THREE.LineLoop | null = null;
  /** the circle a supply truck helps in, lying on the ground */
  aura(at: { x: number; z: number; team: Team } | undefined) {
    const N = 72; if (!this.ring) { this.ring = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)), new THREE.LineBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.8, toneMapped: false })); this.ring.frustumCulled = false; this.scene.add(this.ring); }
    this.ring.visible = !!at; if (!at) return; const p = this.ring.geometry.attributes.position; for (let i = 0; i < N; i++) { const a = i / N * TAU, x = at.x + Math.sin(a) * SUPPLY.near, z = at.z + Math.cos(a) * SUPPLY.near; p.setXYZ(i, x, this.y(x, z) + 0.4, z); } p.needsUpdate = true;
  }
  private plumes = new Map<number, { x: number; z: number; y: number; t: number; left: number; color: THREE.Color }>();
  /** smoke canisters: the ones the server says are burning now */
  canisters(list: { id: number; x: number; z: number; team: Team; left: number }[]) {
    for (const s of list) { const p = this.plumes.get(s.id); if (p) p.left = s.left; else this.plumes.set(s.id, { x: s.x, z: s.z, y: this.y(s.x, s.z), t: 0, left: s.left, color: MARKED[s.team] }); }
    for (const id of this.plumes.keys()) if (!list.some(s => s.id === id)) this.plumes.delete(id);
  }
  private zone: THREE.Mesh | null = null; private zoneKey = '';
  /** The circles an airstrike may be aimed in, lying on the ground, all in one draw. `fill`: also shade them, while aiming. Worked out again only when something changed */
  zones(list: { x: number; z: number }[], fill: boolean) {
    const key = list.map(p => `${p.x},${p.z}`).join() + fill + FIRE.radius; if (key === this.zoneKey) return; this.zoneKey = key; const n = Math.min(ZONES, list.length), RINGS = 5; if (!n && !this.zone) return;
    if (!this.zone) {
      const g = new THREE.BufferGeometry(), at: number[] = []; for (const [k, s] of [['position', 3], ['color', 4]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(ZONES * RINGS * ROUND * s), s));
      for (let z = 0; z < ZONES; z++) for (let r = 0; r < RINGS - 1; r++) if (r !== 2) for (let i = 0; i < ROUND; i++) { const a = (z * RINGS + r) * ROUND, b = a + ROUND, j = (i + 1) % ROUND; at.push(a + i, b + i, b + j, a + i, b + j, a + j); } g.setIndex(at);
      this.zone = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false })); this.zone.frustumCulled = false; this.zone.renderOrder = 2; this.scene.add(this.zone);
    }
    const { position: p, color: c } = this.zone.geometry.attributes, R = FIRE.radius, r = [0, R / 2, R - 0.7, R - 0.7, R]; let i = 0; // the last two rings make the line, the others the shading
    for (const o of list.slice(0, n)) for (let k = 0; k < RINGS; k++) for (let a = 0; a < ROUND; a++) { const x = o.x + Math.sin(a / ROUND * TAU) * r[k], z = o.z + Math.cos(a / ROUND * TAU) * r[k]; p.setXYZ(i, x, this.y(x, z) + 0.3, z); c.setXYZW(i++, VALID.r, VALID.g, VALID.b, k > 2 ? 0.85 : fill ? 0.2 : 0); }
    p.needsUpdate = c.needsUpdate = true; this.zone.geometry.setDrawRange(0, n * (RINGS - 2) * ROUND * 6);
  }
  private arrow: THREE.Mesh;
  /** where an airstrike would land, while the commander aims it: green on a confirmed target, red and without an arrow elsewhere; with an arrow the way the planes will fly */
  aimStrike(at: { x: number; z: number; dir: number } | null, ok = true) {
    this.box.visible = !!at; this.arrow.visible = !!at && ok; for (const m of [this.box, this.arrow]) (m.material as THREE.MeshBasicMaterial).color.copy(ok ? VALID : DANGER); if (!at) return; this.strip(this.box, at.x, at.z, at.dir); const p = this.arrow.geometry.attributes.position, sx = Math.sin(at.dir), cx = Math.cos(at.dir);
    [[STRIKE.len / 2 + 11, 0], [STRIKE.len / 2 + 1, 7], [STRIKE.len / 2 + 1, -7]].forEach(([f, s], i) => { const x = at.x + sx * f + cx * s, z = at.z + cx * f - sx * s; p.setXYZ(i, x, this.y(x, z) + 0.4, z); }); p.needsUpdate = true;
  }
  /** a called airstrike: red smoke, the marked strip for those who called it, then the aircraft */
  strike(x: number, z: number, dir: number, T: number, own: boolean, team: Team = 0) {
    const y = this.y(x, z);
    for (let i = 0; i < 14; i++) this.add(null, T + 1.5, u => { const a = (u * (T + 1.5) * 0.45 + i / 14) % 1, w = 1.2 + a * 4.5; this.signal.add(x + a * 2.2 + Math.sin(i * 9) * 0.5, y + 0.4 + a * 7, z + Math.cos(i * 7) * 0.5 + a, w, w, SIGNAL, 0.85 * (1 - a) * Math.min(1, a * 6)); });
    if (own) { const g = this.box.geometry.clone(), mt = (this.box.material as THREE.MeshBasicMaterial).clone(), m = new THREE.Mesh(g, mt); mt.color.copy(DANGER); m.frustumCulled = false; m.renderOrder = 2; this.strip(m, x, z, dir); this.add(m, T + 1, u => { mt.depthTest = this.fieldView; mt.opacity = 0.2 + 0.15 * Math.sin(u * T * 8); }, () => { g.dispose(); mt.dispose(); }); }
    this.planes.push({ x, y: y + PLANE.height, z, dir, t: -T, team, px: x, py: y, pz: z });
  }
  /** what a bird leaves in the air */
  poof(x: number, y: number, z: number) { this.flash(x, y, z, 1.6, 0.06); for (let i = 0; i < 5; i++) this.cloud(x + rnd(-0.3, 0.3), y + rnd(-0.3, 0.3), z + rnd(-0.3, 0.3), rnd(-1, 1), rnd(-0.3, 0.8), rnd(-1, 1), 1, 2.4, WHITE, 0.95, rnd(0.6, 1.1)); }
  /** a wall falls */
  crumble(x: number, z: number) {
    const y = this.y(x, z); for (let i = 0; i < 4; i++) this.cloud(x, y + rnd(0.4, 2.2), z, rnd(-1, 1), 0, rnd(-1, 1), 1.6, 4, PLASTER, 0.7, rnd(1.2, 2.4));
  }
  boom(x: number, z: number, k: number, y = this.y(x, z)) {
    const fm = new THREE.MeshBasicMaterial({ color: 0xff9a3a, transparent: true, depthWrite: false }), ball = new THREE.Mesh(this.ball, fm); ball.position.set(x, y + 0.5, z); this.add(ball, 0.45, u => { ball.scale.setScalar((1 + u * 4) * k); fm.opacity = 1 - u; }, () => fm.dispose());
    this.flash(x, y + 1.5 * k, z, 7 * k, 0.18); this.flash(x + rnd(-1, 1), y + 2.5 * k, z + rnd(-1, 1), 5 * k, 0.12);
    for (let i = 0; i < 7; i++) { const sz = k * rnd(2, 3.4); this.cloud(x + rnd(-1, 1) * k, y + rnd(0.5, 1.5), z + rnd(-1, 1) * k, 0, rnd(1, 2.4), 0, sz * 0.8, sz * 2.2, BLAST[i % 3], 0.8, rnd(2.2, 3.6)); }
    for (let i = 0; i < 10; i++) {
      const a = rnd(0, TAU), sp = rnd(3, 9) * k, spin = rnd(-12, 12), size = rnd(0.6, 1.6); let vy = rnd(5, 11) * k, vx = Math.cos(a) * sp, vz = Math.sin(a) * sp, px = x, py = y + 0.4, pz = z, turn = 0;
      this.add(null, 1.6, (_u, dt) => {
        vy -= 18 * dt; px += vx * dt; pz += vz * dt; const floor = this.y(px, pz) + 0.05; py = Math.max(floor, py + vy * dt); if (py <= floor) { vx *= 0.7; vz *= 0.7; vy = Math.abs(vy) * 0.25; } turn += spin * dt;
        if (this.bits.count === DEBRIS) return; const b = this.bit, n = this.bits.count++; b.position.set(px, py, pz); b.rotation.set(turn, turn * 0.7, 0); b.scale.setScalar(size); b.updateMatrix(); this.bits.setMatrixAt(n, b.matrix); this.bits.setColorAt(n, BITS[i % 2]);
      });
    }
    this.bombs = this.bombs.filter(b => Math.hypot(b.tx - x, b.tz - z) > 0.3 || b.t < b.T * 0.7);
    const c = this.bit, n = this.ci++ % CRATERS; this.lay(c, x, z, 0.08 + n * 0.0004); c.scale.setScalar(k * rnd(0.8, 1.1)); c.updateMatrix(); this.craters.setMatrixAt(n, c.matrix); this.craters.instanceMatrix.needsUpdate = true; this.craters.count = Math.min(CRATERS, this.ci);
  }
  fire(x: number, z: number, life: number, k: number) {
    this.fires.push({ x, z, life, k, t: Math.random() * 10 });
  }
  /** order lines in the command view: [x, z] points and a color for each leg */
  waypoints(legs: { pts: number[]; c: [number, number, number] }[]) {
    const p = this.wpGeo.attributes.position.array as Float32Array, c = this.wpGeo.attributes.color.array as Float32Array, dp = this.dotGeo.attributes.position.array as Float32Array, dc = this.dotGeo.attributes.color.array as Float32Array; let n = 0, d = 0;
    for (const l of legs) { for (let i = 0; i + 3 < l.pts.length && n < WP; i += 2) { // in short pieces, so they follow the hills
      const [x0, z0, x1, z1] = l.pts.slice(i, i + 4), k = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 5) || 1; for (let j = 0; j < k && n < WP; j++, n++) { const [a, b, e, f] = [lerp(x0, x1, j / k), lerp(z0, z1, j / k), lerp(x0, x1, (j + 1) / k), lerp(z0, z1, (j + 1) / k)]; p.set([a, this.y(a, b) + 0.3, b, e, this.y(e, f) + 0.3, f], n * 6); c.set([...l.c, ...l.c], n * 6); } } if (l.pts.length > 3 && d < WP) { dp.set([l.pts.at(-2)!, this.y(l.pts.at(-2)!, l.pts.at(-1)!) + 0.3, l.pts.at(-1)!], d * 3); dc.set(l.c, d * 3); d++; } }
    this.wpGeo.setDrawRange(0, n * 2); this.dotGeo.setDrawRange(0, d); for (const g of [this.wpGeo, this.dotGeo]) { g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; }
  }
  update(dt: number, field: boolean) {
    this.fieldView = field; for (const p of [this.glow, this.haze, this.smoke, this.signal]) p.start(); this.mixed = false; this.bits.count = 0; this.wp.visible = this.dots.visible = !field; if (this.zone) this.zone.visible = !field; let n = 0; const p = this.lineGeo.attributes.position.array as Float32Array, c = this.lineGeo.attributes.color.array as Float32Array;
    this.tracers = this.tracers.filter(t => { if ((t.life -= dt) <= 0) return false; p.set([t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z], n * 6); const k = t.team ? [1, 0.45, 0.2] : [1, 0.82, 0.4]; c.set([...k, ...k], n * 6); n++; return true; }); this.lineGeo.setDrawRange(0, n * 2); this.lineGeo.attributes.position.needsUpdate = this.lineGeo.attributes.color.needsUpdate = true;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), F = new THREE.Vector3(0, 0, 1), D = new THREE.Vector3(), size = field ? 1 : 3, hue = [new THREE.Color(1, 0.8, 0.3), new THREE.Color(1, 0.4, 0.15)]; let k = 0; // seen from high up they are drawn thicker
    this.streaks = this.streaks.filter(s => { if ((s.at += 190 * dt) > s.len + 5) return false; const tail = Math.max(0, s.at - 5), head = Math.min(s.len, s.at), mid = (tail + head) / 2; if (head <= tail) return true; M.compose(new THREE.Vector3(s.a.x + s.d.x * mid, s.a.y + s.d.y * mid, s.a.z + s.d.z * mid), Q.setFromUnitVectors(F, D.set(s.d.x, s.d.y, s.d.z)), new THREE.Vector3(size, size, head - tail)); this.streakMesh.setMatrixAt(k, M); this.streakMesh.setColorAt(k++, hue[s.team]); return true; });
    this.streakMesh.count = k; this.streakMesh.instanceMatrix.needsUpdate = true; this.streakMesh.instanceColor!.needsUpdate = true;
    this.timed = this.timed.filter(t => { t.life -= dt; if (t.life <= 0) { this.drop(t); return false; } t.tick(1 - t.life / t.max, dt); return true; });
    for (const f of this.flashes) if (f.life > 0 && (f.life -= dt) > 0) this.glow.add(f.x, f.y, f.z, f.size, f.size, WHITE, 1);
    for (const d of this.dusts) if (d.life > 0 && (d.life -= dt) > 0) { const k = 1 - d.life / d.max, w = d.k * (0.5 + k * 2); d.y += dt * 0.6; this.haze.add(d.x, d.y, d.z, w, w, d.color, 0.8 * (1 - k)); }
    for (const [id, p] of this.projs) { const from = { x: p.m.position.x, y: p.m.position.y, z: p.m.position.z }; p.m.position.x += p.d.x * p.v * dt; p.m.position.y += p.d.y * p.v * dt; p.m.position.z += p.d.z * p.v * dt; const { x, y, z } = p.m.position; this.onFly(from, { x, y, z }); if ((p.puff -= dt) <= 0) { p.puff = 0.03; this.flash(x, y, z, 0.5, 0.06); this.dust({ x, y, z }, false); } if ((p.life -= dt) <= 0) this.endProjectile(id); }
    const FL = this.flocks; for (const k in FL) FL[k as keyof typeof FL].start(); const big = field ? 1 : 2.2; // seen from high up, small things are drawn larger
    this.shells = this.shells.filter(s => {
      s.t += dt; const u = s.t / s.path.T; if (u >= 1) return false; if (!field && !s.own && u <= 0.7) return true; const p = alongPath(s.path, s.t, HERE), q = alongPath(s.path, s.t + 0.02, AHEAD), thrown = s.w !== 'mortar';
      FL[s.w].add(p.x, p.y + 0.1, p.z, q.x - p.x, q.y - p.y, q.z - p.z, big * (thrown ? 1.3 : 1.5), thrown ? s.t * 11 : 0); return true;
    });
    this.planes = this.planes.filter(p => {
      p.t += dt; if (p.t > PLANE.shown) return false; const s = p.t * PLANE.speed - PLANE.behind, sx = Math.sin(p.dir), cx = Math.cos(p.dir), climb = Math.max(0, p.t - 1.2); p.px = p.x + sx * s; p.py = p.y + climb * climb * 3; p.pz = p.z + cx * s;
      if (p.t > -PLANE.shown) FL.plane.add(p.px, p.py, p.pz, sx * PLANE.speed, climb * 6, cx * PLANE.speed, 1, 0, WING[p.team]); return true;
    });
    this.bombs = this.bombs.filter(b => { b.t += dt; if (b.t > b.T + 0.4) return false; const u = Math.min(1, b.t / b.T); FL.bomb.add(lerp(b.x, b.tx, u), lerp(b.y, b.ty, u * u), lerp(b.z, b.tz, u), b.tx - b.x, 2 * u * (b.ty - b.y), b.tz - b.z, field ? 1 : 1.6); return true; }); // it waits for its explosion, a moment at most
    for (const s of this.laid) FL.satchel.add(s.x, this.y(s.x, s.z) + 0.31 * (field ? 1 : 1.5), s.z, Math.sin(s.id * 2.4), 0, Math.cos(s.id * 2.4), field ? 1 : 1.5); for (const k in FL) FL[k as keyof typeof FL].done();
    this.fires = this.fires.filter(f => {
      f.t += dt; f.life -= dt; if (f.life <= 0) return false;
      const die = Math.min(1, f.life / 8), k = f.k * die, y = this.y(f.x, f.z); this.glow.add(f.x, y + 0.9 * f.k, f.z, (2.2 + Math.sin(f.t * 17) * 0.3 + Math.sin(f.t * 7) * 0.3) * k, (2.8 + Math.sin(f.t * 13) * 0.5) * k, FLAME, 1);
      for (let i = 0; i < PUFFS; i++) { const a = (f.t + i * 7 / PUFFS) % 7, u = a / 7, w = (1.4 + a * 1.5) * f.k; this.smoke.add(f.x + a * 1.1 + Math.sin(f.t * 0.7 + i) * 0.4, y + 1.2 + a * 2.4 * f.k, f.z + a * 0.4, w, w, SOOT, 0.62 * (1 - u) * Math.min(1, a * 1.5) * die); } return true;
    });
    for (const p of this.plumes.values()) {
      p.t += dt; p.left -= dt; const k = Math.min(1, p.t / 1.5) * Math.min(1, Math.max(0, p.left / 4)); if (k <= 0) continue;
      for (let i = 0; i < PLUME; i++) { const a = (p.t * 0.16 + i / PLUME) % 1, w = 1.3 + a * 5; this.signal.add(p.x + a * 3 + Math.sin(i * 9) * 0.5, p.y + 0.4 + a * 11, p.z + a + Math.cos(i * 7) * 0.5, w, w, p.color, 0.9 * (1 - a) * Math.min(1, a * 6) * k); }
    }
    this.glow.done(); this.haze.done(); this.smoke.done(this.mixed); this.signal.done(); this.bits.visible = this.bits.count > 0; this.bits.instanceMatrix.needsUpdate = this.bits.instanceColor!.needsUpdate = this.bits.visible;
  }
}
