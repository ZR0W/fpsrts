// Short-lived effects: tracers, muzzle flashes, dust, shells, explosions, fires, rockets, order markers.
import * as THREE from 'three';
import { lerp, STRIKE, TAU, type Team } from '../../shared/defs.ts';
import type { Vec2, Vec3, World } from '../../shared/world.ts';
import { canvasTexture } from './scenery.ts';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const blob = (size: number, stops: [number, string][], spots = [[0.5, 0.5, 0.5]]) => { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d')!; for (const [x, y, r] of spots) { const gr = g.createRadialGradient(x * size, y * size, 0, x * size, y * size, r * size); for (const [o, s] of stops) gr.addColorStop(o, s); g.fillStyle = gr; g.fillRect(0, 0, size, size); } return canvasTexture(c); };
const TRACERS = 500, WP = 2400, STREAKS = 160, PUFFS = 14, SMOKE = 1200;
interface Timed { m: THREE.Object3D; life: number; max: number; tick: (u: number, dt: number) => void; free?: () => void }
interface Fire { x: number; z: number; life: number; k: number; flame: THREE.Sprite; t: number }

export class Fx {
  private scene: THREE.Scene; private world: World; private streaks: { a: Vec3; d: Vec3; len: number; at: number; team: Team }[] = []; private streakMesh: THREE.InstancedMesh; private box: THREE.Mesh; private timed: Timed[] = []; private fires: Fire[] = []; private shells: { a: Vec2; b: Vec2; t: number; T: number; apex: number; own: boolean; m: THREE.Mesh }[] = [];
  private tracers: { a: Vec3; b: Vec3; life: number; team: Team }[] = []; private craters: THREE.Object3D[] = []; private projs = new Map<number, { m: THREE.Mesh; d: Vec3; v: number; life: number; puff: number }>(); private projGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.6, 6).rotateX(Math.PI / 2);
  private lineGeo = new THREE.BufferGeometry(); private wpGeo = new THREE.BufferGeometry(); private dotGeo = new THREE.BufferGeometry(); private wp: THREE.LineSegments; private dots: THREE.Points;
  private flashes: THREE.Sprite[] = []; private dusts: THREE.Sprite[] = []; private fi = 0; private di = 0; private flashLife: number[] = []; private dustLife: { life: number; max: number; k: number }[] = [];
  private flashTex = blob(64, [[0, 'rgba(255,255,225,1)'], [0.3, 'rgba(255,205,90,.85)'], [1, 'rgba(255,120,0,0)']]); private puffTex = blob(32, [[0, 'rgba(255,255,255,.9)'], [1, 'rgba(255,255,255,0)']]);
  private smokeTex = blob(64, [[0, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']], [[0.4, 0.4, 0.35], [0.6, 0.35, 0.33], [0.5, 0.6, 0.35], [0.35, 0.58, 0.3], [0.65, 0.6, 0.3]]);
  private ball = new THREE.SphereGeometry(1, 10, 8); private shellGeo = new THREE.SphereGeometry(0.18, 6, 4); private shellMat = new THREE.MeshLambertMaterial({ color: 0x2c2c2c });
  private craterGeo = new THREE.CircleGeometry(1.7, 18).rotateX(-Math.PI / 2); private rimGeo = new THREE.RingGeometry(1.6, 2.3, 18).rotateX(-Math.PI / 2); private debrisGeo = new THREE.BoxGeometry(0.14, 0.1, 0.12); private markGeo = new THREE.RingGeometry(0.6, 1, 20).rotateX(-Math.PI / 2);
  private craterMat = new THREE.MeshBasicMaterial({ color: 0x1f1a15, transparent: true, opacity: 0.65, depthWrite: false }); private rimMat = new THREE.MeshBasicMaterial({ color: 0xb3a688, transparent: true, opacity: 0.45, depthWrite: false }); private debrisMat = [0x3a332c, 0x8a7c62].map(color => new THREE.MeshLambertMaterial({ color }));

  /** the smoke of every fire, in one draw: x, y, z and size of each puff, and how solid it is */
  private smokeAt = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE * 4), 4); private smokeFade = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE), 1); private smoke = new THREE.InstancedBufferGeometry(); private fieldView = false;
  private makeSmoke() {
    const q = new THREE.PlaneGeometry(1, 1), g = this.smoke; g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv); g.setAttribute('puff', this.smokeAt); g.setAttribute('fade', this.smokeFade); g.instanceCount = 0;
    const mat = new THREE.MeshBasicMaterial({ map: this.smokeTex, color: 0x2c2825, transparent: true, depthWrite: false });
    mat.onBeforeCompile = sh => { // always turned to the camera
      sh.vertexShader = 'attribute vec4 puff; attribute float fade; varying float vFade;\n' + sh.vertexShader.replace('#include <project_vertex>', 'vFade = fade; vec4 mvPosition = modelViewMatrix * vec4( puff.xyz, 1.0 ); mvPosition.xy += position.xy * puff.w; gl_Position = projectionMatrix * mvPosition;');
      sh.fragmentShader = 'varying float vFade;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vFade;');
    };
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; this.scene.add(m);
  }
  constructor(scene: THREE.Scene, world: World) {
    this.scene = scene; this.world = world; this.makeSmoke();
    this.streakMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.07, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), STREAKS); this.streakMesh.frustumCulled = false; this.streakMesh.count = 0; this.streakMesh.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(this.streakMesh);
    this.box = new THREE.Mesh(new THREE.PlaneGeometry(STRIKE.wid, STRIKE.len, 4, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.35, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false })); this.box.frustumCulled = false; this.box.visible = false; this.box.renderOrder = 2; scene.add(this.box);
    const lines = (g: THREE.BufferGeometry, n: number) => { g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setDrawRange(0, 0); };
    lines(this.lineGeo, TRACERS * 2); lines(this.wpGeo, WP * 2); lines(this.dotGeo, WP);
    const tr = new THREE.LineSegments(this.lineGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, toneMapped: false }));
    this.wp = new THREE.LineSegments(this.wpGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, depthTest: false, toneMapped: false })); this.dots = new THREE.Points(this.dotGeo, new THREE.PointsMaterial({ size: 8, sizeAttenuation: false, vertexColors: true, depthTest: false, toneMapped: false }));
    for (const o of [tr, this.wp, this.dots]) { o.frustumCulled = false; scene.add(o); } this.wp.renderOrder = this.dots.renderOrder = 3;
    const pool = (n: number, map: THREE.Texture, o: THREE.SpriteMaterialParameters = {}) => Array.from({ length: n }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, ...o })); s.visible = false; scene.add(s); return s; });
    this.flashes = pool(48, this.flashTex, { blending: THREE.AdditiveBlending }); this.dusts = pool(70, this.puffTex); this.flashLife = this.flashes.map(() => 0); this.dustLife = this.dusts.map(() => ({ life: 0, max: 1, k: 1 }));
    for (const [x, z] of world.map.fires) this.fire(x, z, Infinity, 1.2);
  }
  clear() { // between matches: keep the map's own fires
    for (const t of this.timed) this.drop(t); this.timed = []; for (const s of this.shells) this.scene.remove(s.m); this.shells = []; this.tracers = []; this.streaks = []; this.box.visible = false; for (const id of [...this.projs.keys()]) this.endProjectile(id); this.craters.forEach(c => this.scene.remove(c)); this.craters = []; for (const f of this.fires) if (f.life !== Infinity) f.life = 0;
  }
  private drop(t: Timed) { this.scene.remove(t.m); t.free?.(); }
  private add(m: THREE.Object3D, life: number, tick: Timed['tick'], free?: () => void) { this.scene.add(m); this.timed.push({ m, life, max: life, tick, free }); }

  private y(x: number, z: number) { return this.world.ground(x, z); }
  private up = new THREE.Vector3(0, 1, 0); private lay(m: THREE.Object3D, x: number, z: number, lift: number) { const n = this.world.normal(x, z); m.position.set(x, this.y(x, z) + lift, z); m.quaternion.setFromUnitVectors(this.up, new THREE.Vector3(n.x, n.y, n.z)); }
  /** machine guns: glowing rounds you can follow through the air */
  streak(a: Vec3, b: Vec3, team: Team) { const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1; if (this.streaks.length < STREAKS) this.streaks.push({ a, d: { x: (b.x - a.x) / l, y: (b.y - a.y) / l, z: (b.z - a.z) / l }, len: l, at: 0, team }); }
  tracer(a: Vec3, b: Vec3, team: Team) { if (this.tracers.length < TRACERS) this.tracers.push({ a, b, life: 0.09, team }); }
  flash(x: number, y: number, z: number, size: number, life = 0.05) { const i = this.fi++ % this.flashes.length, f = this.flashes[i]; f.position.set(x, y, z); f.scale.setScalar(size * rnd(0.8, 1.2)); f.visible = true; this.flashLife[i] = life; }
  dust(p: Vec3, man: boolean) { const i = this.di++ % this.dusts.length, d = this.dusts[i], life = man ? 0.25 : 0.55; d.position.set(p.x, Math.max(this.y(p.x, p.z) + 0.15, p.y), p.z); d.material.color.setHex(man ? 0x5a2a22 : 0xb8a27a); d.visible = true; this.dustLife[i] = { life, max: life, k: man ? 0.4 : 0.7 }; }
  shell(a: Vec2, b: Vec2, T: number, apex: number, own: boolean) { const m = new THREE.Mesh(this.shellGeo, this.shellMat); this.scene.add(m); this.shells.push({ a, b, t: 0, T, apex, own, m }); }
  marker(x: number, z: number, color: number) { const mt = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }), m = new THREE.Mesh(this.markGeo, mt); this.lay(m, x, z, 0.15); this.add(m, 0.8, u => { mt.opacity = 1 - u; }, () => mt.dispose()); }
  /** a rocket or tank shell in flight, until the explosion with the same id */
  projectile(id: number, a: Vec3, d: Vec3, v: number) { const m = new THREE.Mesh(this.projGeo, this.shellMat); m.position.set(a.x, a.y, a.z); m.lookAt(a.x + d.x, a.y + d.y, a.z + d.z); this.scene.add(m); this.projs.set(id, { m, d, v, life: 150 / v, puff: 5 / v /* no smoke in the shooter's face */ }); }
  endProjectile(id: number) { const p = this.projs.get(id); if (p) { this.scene.remove(p.m); this.projs.delete(id); } }
  /** shapes the airstrike marker to the ground under it */
  private strip(m: THREE.Mesh, x: number, z: number, dir: number) {
    const p = m.geometry.attributes.position, sx = Math.sin(dir), cx = Math.cos(dir); let i = 0;
    for (let a = 0; a <= 16; a++) for (let b = 0; b <= 4; b++) { const f = (a / 16 - 0.5) * STRIKE.len, s = (b / 4 - 0.5) * STRIKE.wid, px = x + sx * f + cx * s, pz = z + cx * f - sx * s; p.setXYZ(i++, px, this.y(px, pz) + 0.3, pz); } p.needsUpdate = true;
  }
  /** where an airstrike would land, while the commander aims it */
  aimStrike(at: { x: number; z: number; dir: number } | null) { this.box.visible = !!at; if (at) this.strip(this.box, at.x, at.z, at.dir); }
  /** a called airstrike: red smoke, the marked strip for those who called it, then the aircraft */
  strike(x: number, z: number, dir: number, T: number, own: boolean) {
    const y = this.y(x, z);
    for (let i = 0; i < 14; i++) { const mt = new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xd8352a, transparent: true, opacity: 0, depthWrite: false }), s = new THREE.Sprite(mt); s.renderOrder = 2 /* above the fog: we called it, or were warned */; this.add(s, T + 1.5, u => { const a = (u * (T + 1.5) * 0.45 + i / 14) % 1; s.position.set(x + a * 2.2 + Math.sin(i * 9) * 0.5, y + 0.4 + a * 7, z + Math.cos(i * 7) * 0.5 + a); s.scale.setScalar(1.2 + a * 4.5); mt.opacity = 0.85 * (1 - a) * Math.min(1, a * 6); }, () => mt.dispose()); }
    if (own) { const g = this.box.geometry.clone(), mt = (this.box.material as THREE.MeshBasicMaterial).clone(), m = new THREE.Mesh(g, mt); m.frustumCulled = false; m.renderOrder = 2; this.strip(m, x, z, dir); this.add(m, T + 1, u => { mt.depthTest = this.fieldView; mt.opacity = 0.2 + 0.15 * Math.sin(u * T * 8); }, () => { g.dispose(); mt.dispose(); }); }
    const plane = new THREE.Group(), steel = new THREE.MeshLambertMaterial({ color: 0x59635a }), part = (w: number, h: number, d: number, px: number, py: number, pz: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), steel); b.position.set(px, py, pz); b.castShadow = true; plane.add(b); };
    part(1.3, 1.4, 9, 0, 0, 0); part(13, 0.25, 2.2, 0, 0, 1); part(4.6, 0.2, 1.2, 0, 0.3, -4); part(0.2, 1.7, 1.2, 0, 1, -4); part(0.9, 0.7, 1.8, 0, 0.9, 0.8); plane.rotation.y = dir; plane.visible = false;
    const life = T + 5; this.add(plane, life, u => { const t = u * life - T, s = t * 75; plane.visible = t > -4; plane.position.set(x + Math.sin(dir) * s, y + 30 + Math.max(0, t) * 5, z + Math.cos(dir) * s); }, () => { for (const c of plane.children) (c as THREE.Mesh).geometry.dispose(); steel.dispose(); });
  }
  /** a wall falls */
  crumble(x: number, z: number) {
    const y = this.y(x, z); for (let i = 0; i < 4; i++) { const mt = new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xb5a68c, transparent: true, depthWrite: false }), s = new THREE.Sprite(mt), vx = rnd(-1, 1), vz = rnd(-1, 1); s.position.set(x, y + rnd(0.4, 2.2), z); this.add(s, rnd(1.2, 2.4), (u, dt) => { s.position.x += vx * dt; s.position.z += vz * dt; s.scale.setScalar(1.6 + u * 4); mt.opacity = 0.7 * (1 - u); }, () => mt.dispose()); }
  }
  boom(x: number, z: number, k: number) {
    const y = this.y(x, z), fm = new THREE.MeshBasicMaterial({ color: 0xff9a3a, transparent: true, depthWrite: false }), ball = new THREE.Mesh(this.ball, fm); ball.position.set(x, y + 0.5, z); this.add(ball, 0.45, u => { ball.scale.setScalar((1 + u * 4) * k); fm.opacity = 1 - u; }, () => fm.dispose());
    this.flash(x, y + 1.5 * k, z, 7 * k, 0.18); this.flash(x + rnd(-1, 1), y + 2.5 * k, z + rnd(-1, 1), 5 * k, 0.12);
    for (let i = 0; i < 7; i++) { const mt = new THREE.SpriteMaterial({ map: this.smokeTex, color: [0x2f2b28, 0x45403a, 0x6a6258][i % 3], transparent: true, depthWrite: false }), s = new THREE.Sprite(mt), vy = rnd(1, 2.4), sz = k * rnd(2, 3.4); s.position.set(x + rnd(-1, 1) * k, y + rnd(0.5, 1.5), z + rnd(-1, 1) * k); this.add(s, rnd(2.2, 3.6), (u, dt) => { s.position.y += vy * dt; s.scale.setScalar(sz * (0.8 + u * 2.2)); mt.opacity = 0.8 * (1 - u); }, () => mt.dispose()); }
    for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(this.debrisGeo, this.debrisMat[i % 2]), a = rnd(0, TAU), sp = rnd(3, 9) * k; let vy = rnd(5, 11) * k, vx = Math.cos(a) * sp, vz = Math.sin(a) * sp; const spin = rnd(-12, 12); m.position.set(x, y + 0.4, z); m.scale.setScalar(rnd(0.6, 1.6)); this.add(m, 1.6, (_u, dt) => { vy -= 18 * dt; m.position.x += vx * dt; m.position.z += vz * dt; const floor = this.y(m.position.x, m.position.z) + 0.05; m.position.y = Math.max(floor, m.position.y + vy * dt); if (m.position.y <= floor) { vx *= 0.7; vz *= 0.7; vy = Math.abs(vy) * 0.25; } m.rotation.x += spin * dt; m.rotation.y += spin * 0.7 * dt; }); }
    const c = new THREE.Group(); c.add(new THREE.Mesh(this.craterGeo, this.craterMat), new THREE.Mesh(this.rimGeo, this.rimMat)); this.lay(c, x, z, 0.08 + (this.craters.length % 40) * 0.0004); c.scale.setScalar(k * rnd(0.8, 1.1)); this.scene.add(c); this.craters.push(c); if (this.craters.length > 40) this.scene.remove(this.craters.shift()!);
  }
  fire(x: number, z: number, life: number, k: number) {
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, color: 0xffa040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); this.scene.add(flame); this.fires.push({ x, z, life, k, flame, t: Math.random() * 10 });
  }
  /** order lines in the command view: [x, z] points and a color for each leg */
  waypoints(legs: { pts: number[]; c: [number, number, number] }[]) {
    const p = this.wpGeo.attributes.position.array as Float32Array, c = this.wpGeo.attributes.color.array as Float32Array, dp = this.dotGeo.attributes.position.array as Float32Array, dc = this.dotGeo.attributes.color.array as Float32Array; let n = 0, d = 0;
    for (const l of legs) { for (let i = 0; i + 3 < l.pts.length && n < WP; i += 2) { // in short pieces, so they follow the hills
      const [x0, z0, x1, z1] = l.pts.slice(i, i + 4), k = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 5) || 1; for (let j = 0; j < k && n < WP; j++, n++) { const [a, b, e, f] = [lerp(x0, x1, j / k), lerp(z0, z1, j / k), lerp(x0, x1, (j + 1) / k), lerp(z0, z1, (j + 1) / k)]; p.set([a, this.y(a, b) + 0.3, b, e, this.y(e, f) + 0.3, f], n * 6); c.set([...l.c, ...l.c], n * 6); } } if (l.pts.length > 3 && d < WP) { dp.set([l.pts.at(-2)!, this.y(l.pts.at(-2)!, l.pts.at(-1)!) + 0.3, l.pts.at(-1)!], d * 3); dc.set(l.c, d * 3); d++; } }
    this.wpGeo.setDrawRange(0, n * 2); this.dotGeo.setDrawRange(0, d); for (const g of [this.wpGeo, this.dotGeo]) { g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; }
  }
  update(dt: number, field: boolean) {
    this.fieldView = field; this.wp.visible = this.dots.visible = !field; let n = 0; const p = this.lineGeo.attributes.position.array as Float32Array, c = this.lineGeo.attributes.color.array as Float32Array;
    this.tracers = this.tracers.filter(t => { if ((t.life -= dt) <= 0) return false; p.set([t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z], n * 6); const k = t.team ? [1, 0.45, 0.2] : [1, 0.82, 0.4]; c.set([...k, ...k], n * 6); n++; return true; }); this.lineGeo.setDrawRange(0, n * 2); this.lineGeo.attributes.position.needsUpdate = this.lineGeo.attributes.color.needsUpdate = true;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), F = new THREE.Vector3(0, 0, 1), D = new THREE.Vector3(), size = field ? 1 : 3, hue = [new THREE.Color(1, 0.8, 0.3), new THREE.Color(1, 0.4, 0.15)]; let k = 0; // seen from high up they are drawn thicker
    this.streaks = this.streaks.filter(s => { if ((s.at += 190 * dt) > s.len + 5) return false; const tail = Math.max(0, s.at - 5), head = Math.min(s.len, s.at), mid = (tail + head) / 2; if (head <= tail) return true; M.compose(new THREE.Vector3(s.a.x + s.d.x * mid, s.a.y + s.d.y * mid, s.a.z + s.d.z * mid), Q.setFromUnitVectors(F, D.set(s.d.x, s.d.y, s.d.z)), new THREE.Vector3(size, size, head - tail)); this.streakMesh.setMatrixAt(k, M); this.streakMesh.setColorAt(k++, hue[s.team]); return true; });
    this.streakMesh.count = k; this.streakMesh.instanceMatrix.needsUpdate = true; this.streakMesh.instanceColor!.needsUpdate = true;
    this.timed = this.timed.filter(t => { t.life -= dt; if (t.life <= 0) { this.drop(t); return false; } t.tick(1 - t.life / t.max, dt); return true; });
    this.flashes.forEach((f, i) => { if (f.visible && (this.flashLife[i] -= dt) <= 0) f.visible = false; });
    this.dusts.forEach((d, i) => { if (!d.visible) return; const l = this.dustLife[i]; l.life -= dt; const k = 1 - l.life / l.max; d.scale.setScalar(l.k * (0.5 + k * 2)); d.material.opacity = 0.8 * (1 - k); d.position.y += dt * 0.6; if (l.life <= 0) d.visible = false; });
    for (const [id, p] of this.projs) { p.m.position.x += p.d.x * p.v * dt; p.m.position.y += p.d.y * p.v * dt; p.m.position.z += p.d.z * p.v * dt; const { x, y, z } = p.m.position; if ((p.puff -= dt) <= 0) { p.puff = 0.03; this.flash(x, y, z, 0.5, 0.06); this.dust({ x, y, z }, false); } if ((p.life -= dt) <= 0) this.endProjectile(id); }
    this.shells = this.shells.filter(s => { s.t += dt; const u = s.t / s.T; if (u >= 1) { this.scene.remove(s.m); return false; } s.m.position.set(lerp(s.a.x, s.b.x, u), lerp(this.y(s.a.x, s.a.z), this.y(s.b.x, s.b.z), u) + 1 + 4 * s.apex * u * (1 - u), lerp(s.a.z, s.b.z, u)); s.m.visible = field || s.own || u > 0.7; return true; });
    let sn = 0; this.fires = this.fires.filter(f => {
      f.t += dt; f.life -= dt; if (f.life <= 0) { this.scene.remove(f.flame); f.flame.material.dispose(); return false; }
      const die = Math.min(1, f.life / 8), k = f.k * die, y = this.y(f.x, f.z); f.flame.position.set(f.x, y + 0.9 * f.k, f.z); f.flame.scale.set((2.2 + Math.sin(f.t * 17) * 0.3 + Math.sin(f.t * 7) * 0.3) * k, (2.8 + Math.sin(f.t * 13) * 0.5) * k, 1);
      for (let i = 0; i < PUFFS && sn < SMOKE; i++) { const a = (f.t + i * 7 / PUFFS) % 7, u = a / 7; this.smokeAt.setXYZW(sn, f.x + a * 1.1 + Math.sin(f.t * 0.7 + i) * 0.4, y + 1.2 + a * 2.4 * f.k, f.z + a * 0.4, (1.4 + a * 1.5) * f.k); this.smokeFade.setX(sn++, 0.62 * (1 - u) * Math.min(1, a * 1.5) * die); } return true;
    }); this.smoke.instanceCount = sn; this.smokeAt.needsUpdate = this.smokeFade.needsUpdate = true;
  }
}
