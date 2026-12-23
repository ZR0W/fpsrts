// The battlefield itself, built once from the map: ground, grass, walls, houses, props, flags. Everything that never
// moves is merged into a few large meshes, so the whole scene costs a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDINGS } from '../../shared/buildings.ts';
import { CAP_R, clamp, dd2, lerp, mulberry, TAU, TEAMS, type Team } from '../../shared/defs.ts';
import { fileUrl } from '../files.ts';
import { SetPieces } from './setpieces.ts';
import { LEGS, ROCK, type Post, type PostKind } from '../../shared/posts.ts';
import { TRUNK } from '../../shared/trees.ts';
import { BELT, DOOR, GRASS_H, LINTEL, WALL, WATER, type Bridge, type House, type Obstacle, type World } from '../../shared/world.ts';

type V3 = [number, number, number];
/** many copies of one shape, some of which vanish (walls, sandbags) or appear (rubble) when an obstacle breaks */
interface Parts { im: THREE.InstancedMesh; was: Float32Array; of: (Obstacle | House | null)[]; debris: boolean }
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; };
export const canvasTexture = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const lambert = (color: number, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

/** colors of doors and window sills */
const TRIM = [0x6a5236, 0x3f5148, 0x5b3b34, 0x4a5561];
/** a pitched roof, ridge along x */
function gable(w: number, d: number, h: number) {
  const [x, z, t] = [w / 2, d / 2, 0.18], g = new THREE.BufferGeometry(), v = [[-x, 0, -z], [x, 0, -z], [x, h, 0], [-x, h, 0], [-x, 0, z], [x, 0, z], [-x, -t, -z], [x, -t, -z], [-x, -t, z], [x, -t, z]], f = [0, 3, 2, 0, 2, 1, 4, 5, 2, 4, 2, 3, 0, 4, 3, 1, 2, 5, 0, 1, 7, 0, 7, 6, 4, 8, 9, 4, 9, 5];
  g.setAttribute('position', new THREE.Float32BufferAttribute(f.flatMap(i => v[i]), 3)); g.computeVertexNormals(); return g;
}
/** a tuft of tall grass: thin blades leaning apart, dark at the root */
function tuft(rnd: () => number) {
  const p: number[] = [], c: number[] = [], n: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU + rnd(), d = 0.08 + rnd() * 0.2, x = Math.cos(a) * d, z = Math.sin(a) * d, f = rnd() * TAU, wx = Math.cos(f) * 0.045, wz = Math.sin(f) * 0.045, h = 0.75 + rnd() * 0.35, lean = 0.6 + rnd() * 1.2;
    p.push(x - wx, -0.55, z - wz, x + wx, -0.55, z + wz, x * (1 + lean), h - 0.55, z * (1 + lean)); c.push(0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 1.15, 1.15, 1.15); n.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); return g;
}
class Batch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion();
  add(geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3, rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1], parent?: THREE.Matrix4) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    this.m.compose(new THREE.Vector3(...pos), this.q.setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)); if (parent) this.m.premultiply(parent);
    g.applyMatrix4(this.m); const list = this.parts.get(mat); if (list) list.push(g); else this.parts.set(mat, [g]);
  }
  build(scene: THREE.Object3D) { for (const [mat, geos] of this.parts) { const m = new THREE.Mesh(mergeGeometries(geos), mat); m.castShadow = !mat.transparent; m.receiveShadow = true; scene.add(m); geos.forEach(g => g.dispose()); } }
}

export class Scenery {
  readonly ground: HTMLCanvasElement; readonly territory: HTMLCanvasElement;
  /** darkness over everything the commander's side cannot see; also drawn on the minimap */ readonly fog: HTMLCanvasElement; private fogTex: THREE.CanvasTexture; private fogMesh: THREE.Mesh; fogOn = false;
  private terrTex: THREE.CanvasTexture; private terr: THREE.Mesh; private sectorOf: Int8Array; private owners = '';
  private clock = { value: 0 }; private cloth: { g: THREE.BufferGeometry; base: Float32Array; w: number }[] = [];
  private flags: THREE.MeshLambertMaterial[] = []; private clouds: THREE.Sprite[] = []; private scene: THREE.Scene; private world: World; private parts: Parts[] = []; private roofs: THREE.InstancedMesh | null = null; private roofAt = new Float32Array(0); private roofUp: boolean[] = []; private roofless = ''; private contour: HTMLCanvasElement;
  /** each bridge twice: whole, and what is left of it */ private spans: { ob: Obstacle; up: THREE.Group; down: THREE.Group }[] = []; private strong: SetPieces; private field = false;
  private rnd = mulberry(1337); private detail = { value: new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1) };

  constructor(scene: THREE.Scene, world: World) {
    this.scene = scene; this.world = world; const { w, h } = world.map;
    this.ground = this.paintGround();
    const gt = canvasTexture(this.ground); gt.anisotropy = 8;
    const land = new THREE.PlaneGeometry(w, h, w / 2, h / 2).rotateX(-Math.PI / 2), at = land.attributes.position; for (let i = 0; i < at.count; i++) at.setY(i, world.land(at.getX(i), at.getZ(i))); land.computeVertexNormals();
    this.detail.value.needsUpdate = true; const g = new THREE.Mesh(land, this.soil(gt)); g.receiveShadow = true; scene.add(g); this.contour = this.contours();
    const around = new THREE.Shape([[-1200, -1200], [1200, -1200], [1200, 1200], [-1200, 1200]].map(([a, b]) => new THREE.Vector2(a, b))), rim = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]; if (world.map.rivers) around.holes.push(new THREE.Path(rim.map(([a, b]) => new THREE.Vector2(a, b)))); // open where a river bed lies lower
    const outer = new THREE.Mesh(new THREE.ShapeGeometry(around).rotateX(-Math.PI / 2), lambert(world.map.green ? 0x6f7a4c : 0x8c8269)); outer.position.y = -0.05; scene.add(outer);
    this.territory = canvas(w * 2, h * 2)[0]; this.terrTex = canvasTexture(this.territory);
    this.terr = new THREE.Mesh(land, new THREE.MeshBasicMaterial({ map: this.terrTex, transparent: true, depthWrite: false, toneMapped: false })); this.terr.position.y = 0.06; scene.add(this.terr);
    this.fog = canvas(w * 2, h * 2)[0]; this.fogTex = canvasTexture(this.fog);
    this.fogMesh = new THREE.Mesh(land, new THREE.MeshBasicMaterial({ map: this.fogTex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false })); this.fogMesh.position.y = 0.06; this.fogMesh.renderOrder = 1; scene.add(this.fogMesh);
    this.sectorOf = this.sectors(); this.setOwners(world.map.points.map(() => -1));
    this.strong = new SetPieces(scene, world); this.grass(); this.sandbags(); this.houses(); this.props(); this.rocks(); this.trees(); this.woods(); this.water(); this.sky();
  }
  /** the painted map, with the grain of real grass, dirt and mud worked into it */
  private soil(map: THREE.Texture) {
    const { w, h } = this.world.map, kinds = new THREE.CanvasTexture(this.paintKinds()), mat = new THREE.MeshLambertMaterial({ map });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uDetail = this.detail; sh.uniforms.uKinds = { value: kinds };
      sh.fragmentShader = 'uniform sampler2D uDetail, uKinds;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        vec3 kd = texture2D( uKinds, vMapUv ).rgb; vec4 kw = vec4( max( 0.0, 1.0 - kd.r - kd.g - kd.b ), kd ); vec2 gp = vMapUv * vec2( ${w.toFixed(1)}, ${h.toFixed(1)} );
        vec2 bent = mat2( 0.82, 0.57, -0.57, 0.82 ) * gp + 1.4 * sin( gp.yx * vec2( 0.23, 0.19 ) );
        float fine = dot( texture2D( uDetail, bent / 3.1 ) - 0.5, kw ), broad = dot( texture2D( uDetail, gp.yx / 17.0 + 0.37 ) - 0.5, kw ); // turned, bent and in two sizes, so the repeats don't show
        diffuseColor.rgb *= max( 0.2, 1.0 + fine * 1.5 + broad * 0.7 );`);
    }; return mat;
  }
  /** fetches the close-up grain of the ground: four grey pictures in one file, kept as the four channels of one texture */
  async load() {
    const im = new Image(); im.src = fileUrl('textures/ground-detail.jpg'); await im.decode(); const N = im.width, [, g] = canvas(N, N * 4), px = new Uint8Array(N * N * 4); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, N, N * 4).data;
    for (let k = 0; k < 4; k++) for (let i = 0, from = k * N * N * 4; i < N * N; i++) px[i * 4 + k] = d[from + i * 4];
    const t = new THREE.DataTexture(px, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; this.detail.value.dispose(); this.detail.value = t;
  }
  private y(x: number, z: number) { return this.world.ground(x, z); }
  private r(a: number, b: number) { return a + this.rnd() * (b - a); }
  private flat(x: number, z: number, r: number) { // free of obstacles and HQ flags
    const { world: W } = this; return Math.abs(x) < W.hx - 2 && Math.abs(z) < W.hz - 2 && W.surface(x, z) > WATER && !W.onBridge(x, z) && !W.obs.some(o => o.body !== 'bridge' && x > o.x0 - r && x < o.x1 + r && z > o.z0 - r && z < o.z1 + r) && !W.posts.at(x, z, r) && !W.map.hq.some(h => dd2(x, z, h.x, h.z) < 36);
  }

  /** what the ground is made of: red is lush grass, green is dirt, blue is mud, and black is the dry ground everywhere else */
  private paintKinds() {
    const M = this.world.map, P = 2, [c, g] = canvas(M.w * P, M.h * P), X = (x: number) => (x + M.w / 2) * P, Z = (z: number) => (z + M.h / 2) * P; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    const blob = (x: number, z: number, rad: number, rgb: string) => { const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rad * P); gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.6, `rgba(${rgb},.8)`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.beginPath(); g.arc(X(x), Z(z), rad * P, 0, TAU); g.fill(); };
    for (const p of [...M.points, ...M.hq.map(h => ({ x: h.x, z: h.z + 10 }))]) blob(p.x, p.z, 11, '0,255,0');
    g.strokeStyle = '#0f0'; g.lineWidth = 4 * P; g.lineCap = g.lineJoin = 'round'; for (const road of M.roads) { g.beginPath(); road.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)))); g.stroke(); }
    g.fillStyle = '#0f0'; for (const f of M.fields ?? []) { g.beginPath(); f.forEach(([x, z]) => g.lineTo(X(x), Z(z))); g.fill(); } for (const [x, z, r] of M.woods ?? []) blob(x, z, r + 3, '255,0,0');
    for (const { line, half } of M.rivers ?? []) { g.strokeStyle = '#00f'; g.lineWidth = (half * 2 + 3) * P; g.beginPath(); for (const [x, z] of line) g.lineTo(X(x), Z(z)); g.stroke(); }
    g.fillStyle = '#f00'; for (const [x, z, rx, rz] of M.grass) { g.beginPath(); g.ellipse(X(x), Z(z), rx * P, rz * P, 0, 0, TAU); g.fill(); }
    g.fillStyle = '#0f0'; for (const H of this.world.houses) g.fillRect(X(H.x0), Z(H.z0), (H.x1 - H.x0) * P, (H.z1 - H.z0) * P);
    for (const [x, z] of M.fires) blob(x, z, 6, '0,0,255'); for (const [x, z, q] of M.craters) blob(x, z, q * 1.5, '0,0,255'); return c;
  }
  private paintGround() {
    const M = this.world.map, P = 5, [c, g] = canvas(M.w * P, M.h * P), R = this.rnd, r = (a: number, b: number) => this.r(a, b), X = (x: number) => (x + M.w / 2) * P, Z = (z: number) => (z + M.h / 2) * P;
    const blob = (px: number, pz: number, rad: number, rgb: string, a: number) => { const gr = g.createRadialGradient(px, pz, 0, px, pz, rad); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(px - rad, pz - rad, 2 * rad, 2 * rad); };
    g.fillStyle = M.green ? '#84915c' : '#a2977d'; g.fillRect(0, 0, c.width, c.height); const tones = M.green ? ['104,122,70', '158,166,104', '92,112,66'] : ['112,102,80', '196,186,160', '125,124,86'];
    for (let i = 0; i < 800; i++) blob(R() * c.width, R() * c.height, r(40, 160), R() < 0.45 ? tones[0] : R() < 0.5 ? tones[1] : tones[2], 0.35);
    { // greener hollows, bare stony heights, and light from the north-west, so hills read from above
      const [sc, sg] = canvas(M.w, M.h), im = sg.createImageData(M.w, M.h), d = im.data;
      for (let j = 0; j < M.h; j++) for (let i = 0; i < M.w; i++) {
        const x = i + 0.5 - M.w / 2, z = j + 0.5 - M.h / 2, y = this.y(x, z), n = this.world.normal(x, z), lit = -n.x * 0.75 - n.z * 0.55, steep = 1 - n.y, o = (i + j * M.w) * 4;
        if (Math.abs(lit) > 0.12) { const v = lit > 0 ? 255 : 0; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = Math.min(95, (Math.abs(lit) - 0.12) * (lit > 0 ? 170 : 300)); }
        else if (steep > 0.04) d.set([120, 108, 92, 90], o); else if (y < 2) d.set([96, 108, 66, 60 - y * 25], o); else if (y > 7) d.set([206, 198, 176, Math.min(90, (y - 7) * 26)], o);
      }
      sg.putImageData(im, 0, 0); g.drawImage(sc, 0, 0, c.width, c.height);
    }
    (M.fields ?? []).forEach((f, n) => { // ploughed land: furrows along its longest side, light and dark by turns
      const pts = f.map(([x, z]) => [X(x), Z(z)]), long = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return [q[0] - p[0], q[1] - p[1]]; }).reduce((a, b) => (Math.hypot(...b) > Math.hypot(...a) ? b : a)), l = Math.hypot(...long), [ux, uz] = [long[0] / l, long[1] / l], c0 = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
      g.save(); g.beginPath(); pts.forEach(p => g.lineTo(p[0], p[1])); g.closePath(); g.fillStyle = ['#8a7556', '#7d6a50', '#94805c', '#86744f'][n % 4]; g.fill(); g.strokeStyle = 'rgba(88,98,56,.9)'; g.lineWidth = 6; g.stroke(); g.clip(); g.lineWidth = 2.5;
      for (let k = -60; k <= 60; k++) { g.strokeStyle = k % 2 ? 'rgba(62,48,34,.4)' : 'rgba(176,156,116,.28)'; const ox = c0[0] - uz * k * 5.5, oz = c0[1] + ux * k * 5.5; g.beginPath(); g.moveTo(ox - ux * 900, oz - uz * 900); g.lineTo(ox + ux * 900, oz + uz * 900); g.stroke(); } g.restore();
    });
    for (const [x, z, r] of M.woods ?? []) blob(X(x), Z(z), (r + 3) * P, '52,58,34', 0.95);
    for (const [more, color] of [[9, 'rgba(150,140,98,.35)'], [5, 'rgba(146,130,94,.6)'], [1, '#6d6248']] as [number, string][]) for (const { line, half } of M.rivers ?? []) { /* all the banks before any bed: a river that narrows is several, end to end */ g.strokeStyle = color; g.lineWidth = (half * 2 + more) * P; g.lineCap = g.lineJoin = 'round'; g.beginPath(); for (const [x, z] of line) g.lineTo(X(x), Z(z)); g.stroke(); }
    for (const [x, z, rx, rz] of M.sand ?? []) for (const [k, a] of [[1.12, 0.35], [1, 0.95]]) { g.fillStyle = `rgba(206,192,154,${a})`; g.beginPath(); g.ellipse(X(x), Z(z), rx * k * P, rz * k * P, 0, 0, TAU); g.fill(); }
    for (const p of [...M.points, ...M.hq.map(h => ({ x: h.x, z: h.z + 10 }))]) blob(X(p.x), Z(p.z), 11 * P, '128,112,88', 0.75);
    for (let i = 0; i < 30000; i++) { g.fillStyle = R() < 0.5 ? 'rgba(95,85,68,.22)' : 'rgba(210,200,175,.19)'; g.beginPath(); g.ellipse(R() * c.width, R() * c.height, r(1, 3.5), r(1, 3.5), 0, 0, TAU); g.fill(); }
    const line = (road: number[][], off = 0) => { g.beginPath(); road.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z + off)) : g.moveTo(X(x), Z(z + off)))); g.stroke(); };
    g.strokeStyle = '#8f826a'; g.lineWidth = 4 * P; g.lineCap = g.lineJoin = 'round'; for (const road of M.roads) line(road);
    g.strokeStyle = 'rgba(70,58,44,.45)'; g.lineWidth = 3; g.setLineDash([14, 6]); for (const road of M.roads) { line(road, -0.8); line(road, 0.8); } g.setLineDash([]);
    for (const [x, z, rx, rz] of M.grass) {
      g.fillStyle = '#6b6a43'; g.beginPath(); g.ellipse(X(x), Z(z), rx * P, rz * P, 0, 0, TAU); g.fill();
      for (let i = 0; i < rx * rz * 6; i++) { const a = R() * TAU, q = Math.sqrt(R()); g.fillStyle = R() < 0.5 ? '#525233' : '#86825a'; g.fillRect(X(x + Math.cos(a) * q * rx), Z(z + Math.sin(a) * q * rz), 3, 6); }
    }
    g.fillStyle = 'rgba(60,55,45,.5)'; for (const o of this.world.obs) if (!o.hedge && o.house < 0 && o.piece < 0 && !o.body) g.fillRect(X(o.x0) - 4, Z(o.z0) - 4, (o.x1 - o.x0) * P + 8, (o.z1 - o.z0) * P + 8);
    for (const H of this.world.houses) { g.fillStyle = '#6f5f49'; g.fillRect(X(H.x0), Z(H.z0), (H.x1 - H.x0) * P, (H.z1 - H.z0) * P); g.strokeStyle = 'rgba(40,32,24,.5)'; g.lineWidth = 1; for (let x = H.x0; x < H.x1; x += 0.5) { g.beginPath(); g.moveTo(X(x), Z(H.z0)); g.lineTo(X(x), Z(H.z1)); g.stroke(); } }
    for (const [x, z] of M.fires) blob(X(x), Z(z), 7 * P, '35,30,26', 0.75);
    for (const [x, z, r] of M.rocks ?? []) blob(X(x), Z(z), (r + 1.1) * P, '74,68,54', 0.8);
    g.lineCap = 'butt'; for (const [a, b, e, f] of M.wire) { g.strokeStyle = 'rgba(62,52,40,.38)'; g.lineWidth = BELT * 2 * P; g.beginPath(); g.moveTo(X(a), Z(b)); g.lineTo(X(e), Z(f)); g.stroke(); }
    for (let i = 0; i < 130; i++) blob(R() * c.width, R() * c.height, r(3, 8) * P, '50,44,38', 0.35);
    for (const [x, z, q] of M.craters) { g.strokeStyle = 'rgba(200,188,160,.55)'; g.lineWidth = q * P * 0.5; g.beginPath(); g.arc(X(x), Z(z), q * P * 1.1, 0, TAU); g.stroke(); blob(X(x), Z(z), q * P, '38,32,26', 0.85); }
    return c;
  }

  /** height lines every 2 m, for the commander's view and both maps */
  private contours() {
    const { w, h } = this.world.map, [c, g] = canvas(w * 2, h * 2), step = (i: number, j: number) => Math.floor((this.y(i / 2 - w / 2, j / 2 - h / 2) - 1) / 2); g.fillStyle = 'rgba(58,42,26,.5)';
    for (let j = 0; j < h * 2 - 1; j++) for (let i = 0; i < w * 2 - 1; i++) { const a = step(i, j); if (a !== step(i + 1, j) || a !== step(i, j + 1)) g.fillRect(i, j, 1, 1); } return c;
  }
  /** the ground with height lines, as a flat picture */
  paper() {
    const [c, g] = canvas(this.contour.width, this.contour.height); g.drawImage(this.ground, 0, 0, c.width, c.height); g.drawImage(this.contour, 0, 0); const M = this.world.map, X = (x: number) => (x + M.w / 2) * 2, Z = (z: number) => (z + M.h / 2) * 2; g.lineCap = g.lineJoin = 'round';
    for (const [x, z, r] of M.woods ?? []) { g.fillStyle = 'rgba(40,62,34,.75)'; g.beginPath(); g.arc(X(x), Z(z), r * 2, 0, TAU); g.fill(); }
    for (const { line, half } of M.rivers ?? []) { g.strokeStyle = '#4d7f92'; g.lineWidth = half * 4; g.beginPath(); for (const [x, z] of line) g.lineTo(X(x), Z(z)); g.stroke(); }
    const cross = (list: number[][] | undefined, color: string) => { g.lineCap = 'butt'; for (const [a, b, e, f, half] of list ?? []) { g.strokeStyle = color; g.lineWidth = half * 4; g.beginPath(); g.moveTo(X(a), Z(b)); g.lineTo(X(e), Z(f)); g.stroke(); } }; cross(M.fords, 'rgba(214,198,150,.65)'); return c; // drawMap() adds the bridges, as they can go
  }

  // ---------- who owns which part of the map (command view) ----------
  private sectors() {
    const M = this.world.map, seeds = [...M.points, ...M.hq], out = new Int8Array(M.w * M.h);
    for (let j = 0; j < M.h; j++) for (let i = 0; i < M.w; i++) { let b = 0, bd = 1e9; seeds.forEach((s, k) => { const d = dd2(i - M.w / 2 + 0.5, j - M.h / 2 + 0.5, s.x, s.z) * (k >= M.points.length ? 1.6 : 1); if (d < bd) { bd = d; b = k; } }); out[i + j * M.w] = b; }
    return out;
  }
  setOwners(own: number[]) {
    const key = own.join(); if (key === this.owners) return; this.owners = key;
    const { w, h, points } = this.world.map, g = this.territory.getContext('2d')!, im = g.createImageData(w, h), d = im.data, s = this.sectorOf;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const c = i + j * w, k = s[c], p = c * 4, o = k >= points.length ? k - points.length : own[k];
      if ((i + 1 < w && s[c + 1] !== k) || (j + 1 < h && s[c + w] !== k)) { d[p] = d[p + 1] = d[p + 2] = 245; d[p + 3] = 150; }
      else if (o === 0) d.set([70, 140, 255, 55], p); else if (o === 1) d.set([255, 90, 70, 55], p);
    }
    const [c, small] = canvas(w, h); small.putImageData(im, 0, 0); g.clearRect(0, 0, w * 2, h * 2); g.imageSmoothingEnabled = false; g.drawImage(c, 0, 0, w * 2, h * 2); g.drawImage(this.contour, 0, 0); this.terrTex.needsUpdate = true;
    own.forEach((o, i) => this.flags[i]?.color.setHex(o < 0 ? 0xeeeeee : TEAMS[o].hex));
  }

  /** what the team sees: round areas [x, z, radius], and outlines around each lookout. null: no fog */
  setFog(seen: { x: number; z: number; r: number[] }[] | null) {
    this.fogOn = !!seen; if (!seen) return; const g = this.fog.getContext('2d')!, { w, h } = this.world.map, S = 2;
    const each = (grow: number) => { for (const { x, z, r } of seen) { g.beginPath(); r.forEach((d, i) => { const a = i / r.length * TAU, k = Math.max(0, d + grow); g.lineTo((x + Math.sin(a) * k + w / 2) * S, (z + Math.cos(a) * k + h / 2) * S); }); g.fill(); } };
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w * S, h * S); g.fillStyle = 'rgba(9,12,17,.72)'; g.fillRect(0, 0, w * S, h * S);
    g.fillStyle = 'rgba(190,215,235,.9)'; each(0); g.globalCompositeOperation = 'destination-out'; each(-1); // leaves one bright line around the whole visible area
    this.fogTex.needsUpdate = true;
  }

  // ---------- pieces ----------
  private flag(x: number, y: number, z: number, w: number, h: number, color: number, pole: number) {
    const pm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, pole), lambert(0xdddddd)); const at = this.y(x, z); pm.position.set(x, at + pole / 2, z); pm.castShadow = true;
    const g = new THREE.PlaneGeometry(w, h, 12, 4).translate(w / 2, 0, 0), m = lambert(color, { side: THREE.DoubleSide }), f = new THREE.Mesh(g, m); f.position.set(x + 0.08, at + y, z); f.castShadow = true; f.frustumCulled = false;
    this.cloth.push({ g, base: (g.attributes.position.array as Float32Array).slice(), w }); this.scene.add(pm, f); return m;
  }
  private instances(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, place: (i: number, m: THREE.Matrix4, c: THREE.Color) => void, cast = true) {
    const im = new THREE.InstancedMesh(geo, mat, n), m = new THREE.Matrix4(), c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < n; i++) { place(i, m, c); im.setMatrixAt(i, m); im.setColorAt(i, c); }
    im.castShadow = cast; im.receiveShadow = true; this.scene.add(im); return im;
  }
  private breakable(im: THREE.InstancedMesh, of: Parts['of'], debris = false) { const p = { im, was: (im.instanceMatrix.array as Float32Array).slice(), of, debris }; this.parts.push(p); }
  /** shows every wall the way the world says it is: standing, or a heap of rubble */
  walls() {
    const up = new Map(this.world.houses.map(h => [h, this.world.roofUp(h)])), W = this.world, hid = (o: Obstacle | House) => !this.field && 'piece' in o && o.piece >= 0 && W.unseen.has(o.piece); // the commander has not found it yet
    for (const { im, was, of, debris } of this.parts) { const a = im.instanceMatrix.array as Float32Array; a.set(was); of.forEach((o, i) => { const gone = !!o && ('broken' in o ? o.broken : !up.get(o)); if (gone !== debris || (o && hid(o))) a.fill(0, i * 16, i * 16 + 15); }); im.instanceMatrix.needsUpdate = true; }
    this.roofUp = this.world.houses.map(h => up.get(h)!); this.roofless = '?'; this.bridges();
  }
  private houses() {
    const box: { p: V3; s: V3; c: number; of: Obstacle | House }[] = [], lumps: { o: Obstacle; x: number; z: number; k: number }[] = [], r = (a: number, b: number) => this.r(a, b), q = new THREE.Quaternion(), e = new THREE.Euler();
    this.world.houses.forEach((H, n) => {
      const type = H.kind && BUILDINGS[H.kind], tone = type ? type.walls[n % type.walls.length] : [0xb9ac93, 0xa89e8a, 0xc2b08c, 0x9d8f7e][n % 4], trim = type ? TRIM[n % TRIM.length] : 0x6a5236, mid = (o: Obstacle): [number, number, number, number] => [(o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2, o.x1 - o.x0, o.z1 - o.z0];
      for (const o of H.walls) {
        const [x, z, w, d] = mid(o); box.push({ p: [x, o.y + o.h / 2 - 0.4, z], s: [w, o.h + 0.8, d], c: tone, of: o });
        if (o.low) { const along = w > d; box.push({ p: [x, o.y + (LINTEL + H.h) / 2, z], s: [w, H.h - LINTEL, d], c: tone, of: o }, { p: [x, o.y + o.h + 0.03, z], s: [along ? w : w + 0.16, 0.07, along ? d + 0.16 : d], c: trim, of: o }); if (type && H.h > 4.3 && H.kind !== 'barn') box.push({ p: [x, o.y + H.h - 1.1, z], s: [along ? Math.min(1.1, w * 0.6) : w + 0.08, 1.2, along ? d + 0.08 : Math.min(1.1, d * 0.6)], c: 0x343a40, of: o }); } // tall ones have a row of windows higher up
      }
      const c = [(H.x0 + H.x1) / 2, (H.z0 + H.z1) / 2], w = H.x1 - H.x0, d = H.z1 - H.z0;
      for (const s of [-1, 1]) box.push(H.along === 'x' ? { p: [c[0], H.y + (2.2 + H.h) / 2, c[1] + s * d / 2], s: [DOOR, H.h - 2.2, WALL], c: trim, of: H } : { p: [c[0] + s * w / 2, H.y + (2.2 + H.h) / 2, c[1]], s: [WALL, H.h - 2.2, DOOR], c: trim, of: H });
      if (type) for (let k = 0; k < type.chimneys; k++) { // up the outside of an end wall, and it falls with that wall
        const s = k ? -1 : n % 2 ? 1 : -1, x = H.along === 'x', end = H.walls.filter(o => Math.abs((x ? (o.x0 + o.x1) / 2 - c[0] - s * w / 2 : (o.z0 + o.z1) / 2 - c[1] - s * d / 2)) < 0.01 && !o.low), o = end[end.length >> 1], top = H.h + 1.2 + type.pitch; if (o) box.push({ p: [x ? c[0] + s * (w / 2 + 0.2) : (o.x0 + o.x1) / 2, H.y + top / 2 - 0.4, x ? (o.z0 + o.z1) / 2 : c[1] + s * (d / 2 + 0.2)], s: [0.7, top + 0.8, 0.7], c: 0x7c6a5c, of: o });
      }
      if (H.kind === 'shop') for (const s of [-1, 1]) box.push({ p: H.along === 'x' ? [c[0], H.y + 2.5, c[1] + s * (d / 2 + 0.6)] : [c[0] + s * (w / 2 + 0.6), H.y + 2.5, c[1]], s: H.along === 'x' ? [w * 0.7, 0.1, 1.1] : [1.1, 0.1, d * 0.7], c: [0x8c3b32, 0x3f5d4a, 0x44566b][n % 3], of: H }); // an awning
    });
    const all = this.world.houses; this.roofs = this.instances(gable(1, 1, 2), new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.DoubleSide }), all.length, (i, m, c) => { const H = all[i], type = H.kind && BUILDINGS[H.kind], w = H.x1 - H.x0 + 0.9, d = H.z1 - H.z0 + 0.9, x = H.along === 'x'; m.compose(new THREE.Vector3((H.x0 + H.x1) / 2, H.y + H.h, (H.z0 + H.z1) / 2), q.setFromEuler(e.set(0, x ? 0 : Math.PI / 2, 0)), new THREE.Vector3(x ? w : d, type ? type.pitch : H.h > 4 ? 1.6 : 1, x ? d : w)); c.setHex(type ? type.roofs[(i * 7 >> 1) % type.roofs.length] : [0x7a4636, 0x6b5a48, 0x5d5f5a][i % 3]); }); this.roofs.frustumCulled = false; this.roofAt = (this.roofs.instanceMatrix.array as Float32Array).slice();
    for (const o of this.world.obs) if (o.max < Infinity && !o.body) for (let i = 0, n = o.house < 0 ? 2 : 4; i < n; i++) lumps.push({ o, x: r(o.x0 - 0.5, o.x1 + 0.5), z: r(o.z0 - 0.7, o.z1 + 0.7), k: r(0.22, 0.55) });
    this.breakable(this.instances(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), box.length, (i, m, c) => { m.compose(new THREE.Vector3(...box[i].p), q.identity(), new THREE.Vector3(...box[i].s)); c.setHex(box[i].c); }), box.map(b => b.of));
    const heap = this.instances(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }), lumps.length, (i, m, c) => { const l = lumps[i]; m.compose(new THREE.Vector3(l.x, this.y(l.x, l.z) + l.k * 0.2, l.z), q.setFromEuler(e.set(r(0, 3), r(0, 3), r(0, 3))), new THREE.Vector3(l.k * 1.3, l.k * 0.7, l.k)); c.setHex([0x8f8676, 0xa89e8a, 0x6e5a48][i % 3]); }); heap.frustumCulled = false;
    this.breakable(heap, lumps.map(l => l.o), true); this.walls();
  }
  private grass() {
    const all: [number, number][] = [], r = (a: number, b: number) => this.r(a, b), e = new THREE.Euler(), q = new THREE.Quaternion();
    for (const [x, z, rx, rz] of this.world.map.grass) for (let i = 0; i < rx * rz * 5; i++) { const a = this.rnd() * TAU, k = Math.sqrt(this.rnd()), px = x + Math.cos(a) * k * rx, pz = z + Math.sin(a) * k * rz; if (this.world.inGrass(px, pz)) all.push([px, pz]); }
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => { // wind: bend each tuft by its height
      sh.uniforms.uTime = this.clock;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float hh = position.y + 0.55; vec4 ip = instanceMatrix[3];
        transformed.x += sin(uTime * 1.7 + ip.x * 0.35 + ip.z * 0.2) * 0.14 * hh * hh;
        transformed.z += cos(uTime * 1.3 + ip.z * 0.3) * 0.09 * hh * hh;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;'); // both sides of a blade are lit alike
    };
    const blade = tuft(this.rnd); for (const pts of this.blocks(all)) this.instances(blade, mat, pts.length, (i, m, c) => { const k = r(0.8, 1.4), y = GRASS_H / 1.1 * r(0.8, 1.2); m.compose(new THREE.Vector3(pts[i][0], this.y(pts[i][0], pts[i][1]) + 0.5 * y, pts[i][1]), q.setFromEuler(e.set(r(-0.3, 0.3), r(0, 3), r(-0.3, 0.3))), new THREE.Vector3(k, y, k)); c.setHSL(r(0.14, 0.21), r(0.26, 0.4), r(0.28, 0.42)); }, false);
  }
  private sandbags() {
    const bags: number[][] = [], of: (Obstacle | null)[] = [], r = (a: number, b: number) => this.r(a, b), e = new THREE.Euler(), q = new THREE.Quaternion();
    for (const o of this.world.obs) if (o.low && !o.hedge && o.house < 0 && !o.body) {
      const w = o.x1 - o.x0, d = o.z1 - o.z0, alongX = w >= d, len = alongX ? w : d, thick = alongX ? d : w, cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2;
      for (let row = 0; row < 3; row++) for (const s of thick > 0.9 ? [-thick / 4, thick / 4] : [0]) for (let u = -len / 2 + 0.45 + (row % 2) * 0.42; u < len / 2 - 0.3; u += 0.84) { bags.push([alongX ? cx + u : cx + s, 0.19 + row * 0.36, alongX ? cz + s : cz + u, alongX ? 0 : Math.PI / 2]); of.push(o); }
    }
    for (const p of this.world.map.points) for (let a = 0; a < 3; a++) { // what is left of sandbag arcs on each capture point: low enough to step over
      const a0 = a * TAU / 3 + r(0, 1); if (!this.flat(p.x + Math.cos(a0) * 5.5, p.z + Math.sin(a0) * 5.5, 1.2)) continue;
      for (let k = -2; k <= 2; k++) { const aa = a0 + k * 0.16; bags.push([p.x + Math.cos(aa) * 5.5, 0.08, p.z + Math.sin(aa) * 5.5, -aa + Math.PI / 2]); }
    }
    for (const h of this.world.map.hq) for (let k = 0; k < 14; k++) { const a = k / 14 * TAU; bags.push([h.x + Math.cos(a) * 2.2, 0.08, h.z + 10 + Math.sin(a) * 2.2, -a + Math.PI / 2]); }
    while (of.length < bags.length) of.push(null);
    this.breakable(this.instances(new THREE.BoxGeometry(0.86, 0.38, 0.52), new THREE.MeshLambertMaterial(), bags.length, (i, m, c) => { const b = bags[i]; m.compose(new THREE.Vector3(b[0], this.y(b[0], b[2]) + b[1], b[2]), q.setFromEuler(e.set(r(-0.05, 0.05), b[3] + r(-0.08, 0.08), r(-0.05, 0.05))), new THREE.Vector3(r(0.95, 1.05), r(0.85, 1), 1)); c.setHSL(r(0.09, 0.12), r(0.2, 0.32), r(0.42, 0.55)); }), of);
  }
  private trees() {
    const { hx, hz } = this.world, r = (a: number, b: number) => this.r(a, b), t: number[][] = []; while (t.length < 900) { const x = r(-hx - 50, hx + 50), z = r(-hz - 50, hz + 50); if ((Math.abs(x) > hx + 4 || Math.abs(z) > hz + 4) && !this.byRiver(x, z)) t.push([x, z, r(0.8, 1.7)]); }
    const q = new THREE.Quaternion();
    this.instances(new THREE.CylinderGeometry(0.15, 0.25, 2.2, 6), lambert(0x5a4632), t.length, (i, m) => { const [x, z, k] = t[i]; m.compose(new THREE.Vector3(x, 1.1 * k, z), q, new THREE.Vector3(k, k, k)); }, false);
    this.instances(new THREE.ConeGeometry(1.7, 5, 7), new THREE.MeshLambertMaterial(), t.length, (i, m, c) => { const [x, z, k] = t[i]; m.compose(new THREE.Vector3(x, 4.3 * k, z), q, new THREE.Vector3(k, k * r(0.9, 1.3), k)); c.setHSL(r(0.2, 0.28), r(0.15, 0.3), r(0.16, 0.24)); }, false);
  }
  /** outside the map, where the ground knows nothing of rivers */
  private byRiver(x: number, z: number) { return (this.world.map.rivers ?? []).some(({ line, half }) => line.some(([a, b]) => dd2(x, z, a, b) < (half + 8) ** 2)); }
  /** boulders that fill the shape shared/posts.ts makes solid: wide to the shoulder, narrower above. Two kinds, turned and stretched */
  private rocks() {
    const all = this.world.posts.all.filter(p => p.kind === 'rock'), q = new THREE.Quaternion(), e = new THREE.Euler(), mat = new THREE.MeshLambertMaterial({ flatShading: true });
    const lump = (seed: number) => { // rings of corners pushed in and out a little, and a skirt that goes into the ground on a slope
      const R = mulberry(seed), N = 9, rings = [[-1.6, 1.02], [0.05, 1.04], [ROCK.shoulder * 0.75, 1], [ROCK.shoulder * 1.08, 0.9], [0.9, ROCK.top], [1, 0.36]].map(([y, w]) => Array.from({ length: N }, (_, i) => { const a = (i + (R() - 0.5) * 0.5) / N * TAU, d = w * (0.93 + R() * 0.12); return [Math.cos(a) * d, y < 0 ? y : y + (R() - 0.5) * 0.09, Math.sin(a) * d]; })), p: number[] = [], face = (...v: number[][]) => p.push(...v.flat());
      for (let k = 1; k < rings.length; k++) for (let i = 0; i < N; i++) { const a = rings[k - 1][i], b = rings[k - 1][(i + 1) % N], c = rings[k][(i + 1) % N], d = rings[k][i]; if ((i + k) % 2) { face(a, d, c); face(a, c, b); } else { face(a, d, b); face(b, d, c); } }
      const top = rings.at(-1)!; for (let i = 0; i < N; i++) face(top[i], [0, 1.02, 0], top[(i + 1) % N]); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
    };
    [0, 1].forEach(n => { const some = all.filter((_, i) => i % 2 === n); if (some.length) this.instances(lump(n + 5), mat, some.length, (i, m, c) => { const p = some[i]; m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromEuler(e.set(0, this.r(0, TAU), 0)), new THREE.Vector3(p.r, p.h, p.r)); c.setHSL(this.r(0.08, 0.13), this.r(0.05, 0.1), this.r(0.25, 0.35)); }); });
  }
  /** broad-leaved trees on the map itself. From above, the ones over somebody's head are left out, like the roof of a house */
  private woods() {
    const r = (a: number, b: number) => this.r(a, b), t = this.world.posts.all.filter(p => p.kind === 'tree').map(p => [p.x, p.z, p.k]); if (!t.length) return; // the very trees that stop men and bullets
    const shade = (g: THREE.BufferGeometry, c: number[]) => { const n = g.index ? g.toNonIndexed() : g; n.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n.attributes.position.count }, () => c).flat(), 3)); return n; };
    const ball = (k: number, x: number, y: number, z: number) => shade(new THREE.IcosahedronGeometry(k, 0).translate(x, y, z), [1, 1, 1]), tree = mergeGeometries([ball(1.9, 0, 4.6, 0), ball(1.35, 0.9, 3.5, 0.5), ball(1.25, -0.8, 3.6, -0.6), shade(new THREE.CylinderGeometry(TRUNK.r * 0.8, TRUNK.r * 1.08, TRUNK.h, 6, 1, true).translate(0, TRUNK.h / 2 - 0.1, 0), [1.4, 0.75, 1])]);
    const q = new THREE.Quaternion(), e = new THREE.Euler(), mat = new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true });
    for (const trees of this.blocks(t)) { const im = this.instances(tree, mat, trees.length, (i, m, c) => { const [x, z, k] = trees[i]; m.compose(new THREE.Vector3(x, this.y(x, z) - 0.1, z), q.setFromEuler(e.set(0, r(0, TAU), 0)), new THREE.Vector3(k, k * 1.1, k)); c.setHSL(r(0.23, 0.31), r(0.26, 0.4), r(0.2, 0.3)); }); im.computeBoundingSphere(); this.forest.push({ im, trees, was: (im.instanceMatrix.array as Float32Array).slice(), bare: '' }); }
  }
  /** sorts things into blocks of 60 m, so that the ones off screen need not be drawn */
  private blocks<T extends number[]>(list: T[]) { const m = new Map<number, T[]>(); for (const p of list) { const k = Math.floor((p[0] + this.world.hx) / 60) + Math.floor((p[1] + this.world.hz) / 60) * 100, b = m.get(k); if (b) b.push(p); else m.set(k, [p]); } return [...m.values()]; }
  private forest: { im: THREE.InstancedMesh; trees: number[][]; was: Float32Array; bare: string }[] = []; private bareT = 0;
  private clearing(men: Iterable<{ x: number; z: number; alive: boolean }>) {
    const at = new Set<number>(), cell = (x: number, z: number) => Math.floor(x / 4) + Math.floor(z / 4) * 1000; for (const m of men) if (m.alive) for (const a of [-4, 0, 4]) for (const b of [-4, 0, 4]) at.add(cell(m.x + a, m.z + b));
    for (const w of this.forest) { const off: number[] = []; if (at.size) w.trees.forEach(([x, z], i) => { if (at.has(cell(x, z))) off.push(i); }); const key = off.join(); if (key === w.bare) continue; w.bare = key; const a = w.im.instanceMatrix.array as Float32Array; a.set(w.was); for (const i of off) a.fill(0, i * 16, i * 16 + 15); w.im.instanceMatrix.needsUpdate = true; }
  }
  /** the river: one sheet over every low square, clear at the edge and deeper blue in the middle, and a plain strip beyond the map */
  private water() {
    const { world: W } = this, M = W.map; if (!M.rivers) return; const pos: number[] = [], deep: number[] = [];
    for (let z = -W.hz; z < W.hz; z += 2) for (let x = -W.hx; x < W.hx; x += 2) { const c = [[x, z], [x, z + 2], [x + 2, z + 2], [x + 2, z]].map(([a, b]) => [a, b, WATER - W.land(a, b)]); if (c.every(v => v[2] < -0.02)) continue; for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(c[i][0], WATER, c[i][1]); deep.push(c[i][2]); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3)); g.setAttribute('depth', new THREE.Float32BufferAttribute(deep, 1));
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = this.clock; sh.vertexShader = 'attribute float depth; varying float vDeep; varying vec2 vAt;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeep = depth; vAt = position.xz;');
      sh.fragmentShader = 'uniform float uTime; varying float vDeep; varying vec2 vAt;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float rip = sin( vAt.x * 0.8 + uTime * 0.5 + 1.9 * sin( vAt.y * 0.5 + uTime * 0.3 ) ) * sin( vAt.y * 4.2 - uTime * 0.8 + 1.6 * sin( vAt.x * 0.55 + uTime * 0.2 ) ), k = smoothstep( 0.1, 1.15, vDeep );
        float foam = smoothstep( 0.2, 0.03, vDeep + rip * 0.05 ) * 0.5, glint = smoothstep( 0.7, 1.0, rip ) * 0.1;
        diffuseColor = vec4( mix( vec3( 0.30, 0.43, 0.40 ), vec3( 0.07, 0.19, 0.25 ), k ) + foam * vec3( 0.5 ) + glint, mix( 0.42, 0.93, k ) + foam * 0.4 );`);
    };
    const m = new THREE.Mesh(g, mat); m.renderOrder = -1; m.receiveShadow = true; this.scene.add(m);
    const far: number[] = [], bank: number[] = [], out = (p: number[]) => Math.abs(p[0]) > W.hx || Math.abs(p[1]) > W.hz;
    for (const { line, half } of M.rivers) for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [(b[1] - a[1]) / l * half, -(b[0] - a[0]) / l * half], N = Math.ceil(l / 2); for (let k = 0; k < N; k++) { const p = [k / N, (k + 1) / N].map(u => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)]); if (!out(p[0]) && !out(p[1])) continue; const v = [[p[0], 1], [p[0], -1], [p[1], -1], [p[1], 1]].map(([q, s]) => [(q as number[])[0] + n[0] * (s as number), -0.02, (q as number[])[1] + n[1] * (s as number)]); for (const i of [0, 2, 1, 0, 3, 2]) far.push(...v[i]); } }
    const rim = (x0: number, z0: number, x1: number, z1: number) => { const a = W.land(x0, z0), b = W.land(x1, z1); if (Math.min(a, b) < -0.06) bank.push(x0, 0, z0, x1, 0, z1, x1, b, z1, x0, 0, z0, x1, b, z1, x0, a, z0); };
    for (const s of [-1, 1]) { for (let x = -W.hx; x < W.hx; x += 2) rim(x, s * W.hz, x + 2, s * W.hz); for (let z = -W.hz; z < W.hz; z += 2) rim(s * W.hx, z, s * W.hx, z + 2); }
    for (const [v, color] of [[far, 0x3d6b7a], [bank, 0x5d5640]] as [number[], number][]) { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); b.computeVertexNormals(); this.scene.add(new THREE.Mesh(b, lambert(color, { side: THREE.DoubleSide }))); }
  }
  private lines(pts: number[], color: number) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); this.scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }))); }

  private props() {
    const B = new Batch(), M = this.world.map, r = (a: number, b: number) => this.r(a, b), R = this.rnd, box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const wall = lambert(0xa89e8a), roof = lambert(0x6e3f30), dark = lambert(0x343a40), door = lambert(0x5a3c22), cap = lambert(0x7c776e), steel = lambert(0x3d342e), wood = lambert(0x6a5236), crate = lambert(0x8a6a40), barrel = lambert(0x4f5a3a);
    const beam = lambert(0x3a2d22), scorch = lambert(0x3a3430, { transparent: true, opacity: 0.55 }), rubble = lambert(0x8f8676, { flatShading: true }), brick = lambert(0x6e3f30, { flatShading: true }), rock = lambert(0x8d8a82, { flatShading: true }), char = lambert(0x2a2522, { flatShading: true }), post = lambert(0x4a3c2c);
    for (const o of this.world.obs) {
      const w = o.x1 - o.x0, d = o.z1 - o.z0, cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2;
      if (o.hedge) { // tank trap: three crossed beams
        const p = new THREE.Matrix4().compose(new THREE.Vector3(cx, o.y + 0.62, cz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.62, r(0, TAU), 0.62)), new THREE.Vector3(1, 1, 1));
        for (const e of [[0, 0, 0], [Math.PI / 2, 0, 0], [0, Math.PI / 2, 0]] as V3[]) B.add(box(0.13, 0.13, 1.9), steel, [0, 0, 0], e, [1, 1, 1], p); continue;
      }
      if (o.low || o.house >= 0) continue;
      if (o.h > 9) { // a church tower: plain stone, a belfry opening on each side and a steep roof
        B.add(box(w, o.h + 1, d), wall, [cx, o.y + o.h / 2 - 0.5, cz]); B.add(new THREE.ConeGeometry(w * 0.78, 6, 4), roof, [cx, o.y + o.h + 3, cz], [0, Math.PI / 4, 0]); B.add(box(w + 0.3, 0.3, d + 0.3), cap, [cx, o.y + o.h, cz]);
        for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) B.add(nx ? box(0.08, 1.8, 1.4) : box(1.4, 1.8, 0.08), dark, [cx + nx * w / 2, o.y + o.h - 2, cz + nz * d / 2]); continue;
      }
      B.add(box(w, o.h, d), wall, [cx, o.h / 2, cz]);
      if (cx > 0) { // the HQ buildings: one has been hit
        B.add(box(w * 0.55 + 0.6, 0.5, d + 0.6), roof, [cx - w * 0.225, o.h + 0.25, cz]); B.add(box(0.15, 0.15, d + 0.4), beam, [cx + w * 0.2, o.h + 0.1, cz], [0.25, 0, 0]); B.add(box(w * 0.3, o.h * 0.5, d + 0.04), scorch, [cx + w * 0.25, o.h * 0.72, cz]);
        for (let k = 0; k < 7; k++) B.add(new THREE.DodecahedronGeometry(r(0.2, 0.4), 0), R() < 0.5 ? rubble : brick, [cx + w / 2 + r(0.3, 1.6), 0.05, cz + r(-d / 2, d / 2)], [0, 0, 0], [1, 0.6, 1]);
      } else B.add(box(w + 0.6, 0.5, d + 0.6), roof, [cx, o.h + 0.25, cz]);
      B.add(box(0.6, 1.4, 0.6), cap, [cx + w * 0.3, o.h + 0.9, cz - d * 0.2]);
      for (const [len, nx, nz] of [[w, 0, 1], [w, 0, -1], [d, 1, 0], [d, -1, 0]]) for (let k = 0, c = Math.max(1, Math.floor(len / 2.6)); k < c; k++) { const t = (k + 0.5) / c * len - len / 2; B.add(nx ? box(0.06, 0.9, 0.8) : box(0.8, 0.9, 0.06), dark, [nx ? cx + nx * (w / 2 + 0.03) : cx + t, o.h * 0.62, nx ? cz + t : cz + nz * (d / 2 + 0.03)]); }
      const tx = Math.abs(cx) > Math.abs(cz) ? -Math.sign(cx) : 0, tz = tx ? 0 : -Math.sign(cz) || 1; B.add(tx ? box(0.06, 2, 1.1) : box(1.1, 2, 0.06), door, [cx + tx * (w / 2 + 0.04), 1, cz + tz * (d / 2 + 0.04)]);
    }
    const all = this.world.posts.all, kind = (k: PostKind) => all.filter(p => p.kind === k); // where these stand, and how big they are, is the same for everybody: see shared/posts.ts
    for (const p of kind('crate')) { B.add(box(0.8, 0.8, 0.8), crate, [p.x, p.y + 0.4, p.z], [0, r(0, 1), 0]); if (p.h > 1) B.add(box(0.8, 0.8, 0.8), crate, [p.x, p.y + 1.2, p.z], [0, r(0, 1), 0]); }
    for (const p of kind('barrel')) B.add(new THREE.CylinderGeometry(p.r, p.r, p.h, 10), barrel, [p.x, p.y + p.h / 2, p.z]);
    for (let i = 0; i < 340; i++) { const x = r(-this.world.hx, this.world.hx), z = r(-this.world.hz, this.world.hz); if (this.flat(x, z, 1)) B.add(new THREE.DodecahedronGeometry(r(0.12, 0.3), 0), rock, [x, this.y(x, z) + 0.02, z], [r(0, 3), r(0, 3), r(0, 3)], [1, 0.6, 1]); } // pebbles, nothing to trip over. For real rocks see rocks()
    const wire: number[] = []; let prev: Post | null = null; // telephone poles along the main road
    for (const p of kind('pole').sort((a, b) => a.x - b.x)) {
      B.add(new THREE.CylinderGeometry(p.r * 0.8, p.r, p.h, 6), wood, [p.x, p.y + p.h / 2, p.z]); B.add(box(0.1, 0.1, 1.4), wood, [p.x, p.y + p.h - 0.4, p.z]);
      if (prev && p.x - prev.x < 27) for (const dz of [-0.6, 0.6]) for (let k = 0; k < 8; k++) for (const u of [k / 8, (k + 1) / 8]) wire.push(lerp(prev.x, p.x, u), lerp(prev.y, p.y, u) + 6.7 - Math.sin(Math.PI * u) * 0.6, lerp(prev.z, p.z, u) + dz);
      prev = p;
    }
    this.lines(wire, 0x2a2a2a); const barbs: number[] = [], j = () => r(-0.12, 0.12);
    for (const [x0, z0, x1, z1] of M.wire) { // a belt as wide as it slows people: three rows of pickets, strands along and across, and loose coils between
      const L = Math.hypot(x1 - x0, z1 - z0), c = Math.ceil(L / 2.5), ux = (x1 - x0) / L, uz = (z1 - z0) / L, W = BELT - 0.15, at = (u: number, s: number, y: number): V3 => { const x = lerp(x0, x1, u) - uz * s, z = lerp(z0, z1, u) + ux * s; return [x, this.y(x, z) + y, z]; }, run = (a: V3, b: V3) => barbs.push(...a, ...b);
      const tall = (s: number) => (s ? 0.7 : 1.1); for (const s of [-W, 0, W]) for (let k = 0; k <= c; k++) B.add(new THREE.CylinderGeometry(0.045, 0.045, tall(s) + 0.2, 5), post, at(k / c, s, tall(s) / 2 - 0.1), [0, 0, r(-0.15, 0.15)]);
      for (const s of [-W, 0, W]) for (const y of s ? [0.3, 0.6] : [0.3, 0.65, 1]) for (let k = 0; k < c * 5; k++) { const a = at(k / (c * 5), s + j(), y + j()), b = at((k + 1) / (c * 5), s + j(), y + j()); run(a, b); }
      for (let k = 0; k < c; k++) for (const s of [-W, W]) { run(at(k / c, s, 0.6), at((k + 1) / c, 0, 1)); run(at((k + 1) / c, s, 0.6), at(k / c, 0, 1)); run(at(k / c, s, 0.6), at(k / c, 0, 1)); }
      for (const s of [-W / 2, W / 2]) for (let k = 0, n = Math.round(L * 5); k < n; k++) { const p = (i: number) => { const a = i / 7 * TAU; return at(clamp(i / n, 0, 1), s + Math.cos(a) * 0.42, 0.42 + Math.sin(a) * 0.4); }; run(p(k), p(k + 1)); }
    }
    this.lines(barbs, 0x2d2a26);
    for (const [x, z] of M.towers) {
      const y = this.y(x, z);
      for (const dx of [-LEGS.out, LEGS.out]) for (const dz of [-LEGS.out, LEGS.out]) B.add(box(0.3, 7, 0.3), wood, [x + dx, y + 3.2, z + dz]);
      B.add(box(3.4, 0.2, 3.4), wood, [x, y + 6.4, z]); for (const s of [-1.6, 1.6]) { B.add(box(3.4, 0.9, 0.1), wood, [x, y + 7, z + s]); B.add(box(0.1, 0.9, 3.4), wood, [x + s, y + 7, z]); }
      B.add(new THREE.ConeGeometry(2.8, 1.4, 4), roof, [x, y + 9.4, z], [0, Math.PI / 4, 0]); for (const s of [-1.3, 1.3]) B.add(box(0.15, 2, 0.15), wood, [x + s, y + 7.9, z + s]);
    }
    for (const p of kind('wreck')) for (let k = 0; k < 11; k++) { const a = k * 2.4, d = k < 6 ? 0.75 : 0.3; B.add(k % 2 ? box(r(0.6, 1), r(0.25, 0.45), r(0.4, 0.8)) : new THREE.DodecahedronGeometry(r(0.32, 0.45), 0), char, [p.x + Math.cos(a) * d, p.y + (k < 6 ? 0.18 : 0.5), p.z + Math.sin(a) * d], [r(-0.3, 0.3), r(0, 3), r(-0.3, 0.3)]); } // a heap that fills WRECK
    for (const b of this.world.bridges) this.bridge(b, { wood, crate, beam, post, char });
    B.build(this.scene);
    const ring = (x: number, z: number, rad: number, w: number, color: number, o: number) => { const g = new THREE.RingGeometry(rad - w, rad, 96).rotateX(-Math.PI / 2).translate(x, 0, z), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, this.y(p.getX(i), p.getZ(i)) + 0.15); this.scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o, depthWrite: false }))); };
    for (const p of M.points) { this.flags.push(this.flag(p.x, p.vp ? 7.3 : 5.3, p.z, 2, 1.3, 0xeeeeee, p.vp ? 8 : 6)); ring(p.x, p.z, CAP_R, 0.25, p.vp ? 0xffd24a : 0xffffff, 0.55); }
    M.hq.forEach((h, t) => { this.flag(h.x, 9, h.z + 10, 2.6, 1.6, TEAMS[t as Team].hex, 10); ring(h.x, h.z, h.r, 0.4, TEAMS[t].hex, 0.7); });
  }
  private bridges() { for (const { ob, up, down } of this.spans) { up.visible = !ob.broken; down.visible = ob.broken; } }
  /** planks on heavy beams, with a rail to each side; and once it is blown up, two charred stumps, snapped piles and pieces of the deck lying in the river */
  private bridge({ at: [x0, z0, x1, z1, half], len: l, ux, uz, rails, ob }: Bridge, { wood, crate, beam, post, char }: Record<'wood' | 'crate' | 'beam' | 'post' | 'char', THREE.Material>) {
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d), up = new THREE.Group(), down = new THREE.Group(), r = (a: number, b: number) => this.r(a, b), B = new Batch(), D = new Batch();
    const spin = Math.atan2(ux, uz), turn = (rx: number, ry = 0, rz = 0): V3 => { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, spin, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)))); return [e.x, e.y, e.z]; };
    /** t metres along it and s to the side */ const p = (t: number, s: number, y: number): V3 => [x0 + ux * t + uz * s, y, z0 + uz * t - ux * s], top = (t: number) => this.y(x0 + ux * t, z0 + uz * t), land = (t: number) => this.world.land(x0 + ux * t, z0 + uz * t);
    for (let t = 0.3; t < l; t += 0.6) B.add(box(half * 2 + r(0, 0.3), 0.16, 0.54), r(0, 1) < 0.5 ? wood : crate, p(t, 0, top(t) - 0.04), turn(0));
    for (const s of [-half, half]) for (let t = 0; t < l - 0.1; t += 2) {
      const e = Math.min(l, t + 2), y = (top(t + 0.01) + top(e - 0.01)) / 2, tilt = turn(-Math.atan2(top(e - 0.01) - top(t + 0.01), e - t)), m = (t + e) / 2, long = e - t + 0.1;
      B.add(box(0.12, 0.12, long), wood, p(m, s, y + 1), tilt); B.add(box(0.1, 0.1, long), wood, p(m, s, y + 0.55), tilt); B.add(box(0.16, 1.15, 0.16), post, p(t, s, top(t + 0.01) + 0.5), turn(0)); B.add(box(0.35, 0.4, long), beam, p(m, s * 0.9, y - 0.3), tilt);
    }
    const piles: number[][] = []; for (let t = 5; t < l - 4; t += 4.5) for (const s of [-half * 0.8, 0, half * 0.8]) { piles.push([t, s]); B.add(new THREE.CylinderGeometry(0.22, 0.26, 3, 7), beam, p(t, s, -1.2)); }
    // the wreck. wet: how far along the water begins, from either end
    const along = (x: number, z: number) => (x - x0) * ux + (z - z0) * uz, wet = rails.length ? [Math.min(...rails.map(q => along(q[0], q[1]))), l - Math.max(...rails.map(q => along(q[2], q[3])))] : [l * 0.25, l * 0.25];
    wet.forEach((w, end) => { const T = (t: number) => (end ? l - t : t), over = 2.6, y = (t: number) => (t < w ? land(T(t)) + 0.04 : lerp(land(T(w)), WATER - 0.35, (t - w) / over)); // the stumps lie on the bank and sag into the water
      for (let t = 0.3; t < w + over; t += 0.6) { const gone = Math.max(0, (t - w + 1) / (over + 1)); if (r(0, 1) < gone * 0.35) continue; const wide = half * 2 * (1 - gone * r(0.1, 0.65)); D.add(box(wide, 0.14, 0.5), r(0, 1) < 0.25 + gone ? char : wood, p(T(t), (half - wide / 2) * (r(0, 1) < 0.5 ? -1 : 1), y(t)), turn(r(-0.05, 0.05), r(-0.12, 0.12) * (0.3 + gone), r(-0.05, 0.05))); }
      for (const s of [-half, half]) { for (let t = 0; t < w + 1; t += 2) D.add(box(0.16, r(0.5, 1.15), 0.16), t > w - 2 ? char : post, p(T(t), s, y(t) + 0.35), turn(r(-0.25, 0.25), 0, r(-0.3, 0.3))); D.add(box(0.12, 0.12, 2.6), wood, p(T(Math.max(1.3, w - 0.6)), s, y(Math.max(1.3, w - 0.6)) + 0.5), turn((end ? -1 : 1) * r(0.2, 0.4), r(-0.2, 0.2))); D.add(box(0.35, 0.4, w + over), beam, p(T((w + over) / 2), s * 0.9, (y(0) + y(w + over)) / 2 - 0.35), turn((end ? -1 : 1) * Math.atan2(y(0) - y(w + over), w + over))); }
    });
    for (const [t, s] of piles) { if (t < wet[0] || t > l - wet[1]) continue; const h = r(0.1, 1.1), lean = turn(r(-0.09, 0.09), 0, r(-0.09, 0.09)); D.add(new THREE.CylinderGeometry(0.2, 0.26, 2.4 + h, 7), beam, p(t, s, WATER + h - (2.4 + h) / 2), lean); D.add(new THREE.ConeGeometry(0.21, 0.5, 5), char, p(t, s, WATER + h + 0.1), lean); }
    const mid = l - wet[0] - wet[1], n = Math.max(2, Math.round(mid / 6)); for (let k = 0; k < n; k++) { // pieces of the deck, one side up and the other under water
      const long = r(2.4, 3.8), wide = half * r(0.8, 1.3), at = p(wet[0] + (k + 0.5) / n * mid + r(-0.8, 0.8), (k % 2 ? 1 : -1) * r(0.1, 0.35) * half, WATER - 0.05), slab = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn(r(-0.3, 0.3), r(-0.6, 0.6), (k % 2 ? 1 : -1) * r(0.12, 0.35)))), new THREE.Vector3(1, 1, 1));
      for (let q = -long / 2; q < long / 2; q += 0.6) if (r(0, 1) > 0.12) D.add(box(wide * r(0.75, 1.05), 0.14, 0.52), r(0, 1) < 0.35 ? char : r(0, 1) < 0.5 ? wood : crate, [r(-0.15, 0.15), 0, q], [0, r(-0.06, 0.06), 0], [1, 1, 1], slab);
      for (const q of [-0.35, 0.35]) D.add(box(0.3, 0.3, long + r(0, 1)), beam, [q * wide, -0.22, 0], [0, 0, 0], [1, 1, 1], slab);
    }
    for (let k = 0; k < mid; k++) D.add(box(r(0.18, 0.4), 0.09, r(0.8, 2.2)), r(0, 1) < 0.4 ? char : wood, p(wet[0] + r(0, mid), r(-1.5, 1.5) * half, WATER + 0.02), [r(-0.06, 0.06), r(0, TAU), r(-0.06, 0.06)]); // planks afloat
    B.build(up); D.build(down); this.scene.add(up, down); this.spans.push({ ob, up, down }); this.bridges();
  }
  private sky() {
    const r = (a: number, b: number) => this.r(a, b), hill = lambert(0x7a7260, { flatShading: true }), B = new Batch();
    for (let i = 0; i < 22; i++) { const a = i / 22 * TAU + r(0, 0.2), d = r(95, 140); B.add(new THREE.SphereGeometry(1, 10, 6), hill, [Math.cos(a) * (this.world.hx + d), -4, Math.sin(a) * (this.world.hz + d)], [0, 0, 0], [r(40, 70), r(14, 30), r(30, 50)]); } B.build(this.scene);
    const [c, g] = canvas(256, 128); for (let i = 0; i < 14; i++) { const x = r(50, 206), y = r(45, 85), q = r(22, 48), gr = g.createRadialGradient(x, y, 0, x, y, q); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 128); }
    const map = canvasTexture(c);
    for (let i = 0; i < 16; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: 0xd2c8b6, transparent: true, opacity: r(0.35, 0.6), depthWrite: false, fog: false })); s.position.set(r(-320, 320), r(80, 130), r(-280, 280)); s.scale.set(r(60, 110), r(25, 40), 1); this.scene.add(s); this.clouds.push(s); }
  }

  /** `men`: from above, the roof comes off a house with somebody inside */
  update(dt: number, field: boolean, men: Iterable<{ x: number; z: number; alive: boolean }> = []) {
    this.field = field; if (this.strong.update(field)) this.walls();
    const inside = new Set<House | null>(); if (!field) for (const m of men) if (m.alive) inside.add(this.world.houseAt(m.x, m.z)); const open = this.world.houses.map((h, i) => +(!this.roofUp[i] || inside.has(h))).join(''); if (this.roofs && open !== this.roofless) { this.roofless = open; const a = this.roofs.instanceMatrix.array as Float32Array; a.set(this.roofAt); for (let i = 0; i < open.length; i++) if (open[i] === '1') a.fill(0, i * 16, i * 16 + 15); this.roofs.instanceMatrix.needsUpdate = true; }
    if (this.forest.length && (this.bareT -= dt) <= 0) { this.bareT = 0.25; this.clearing(field ? [] : men); }
    this.terr.visible = !field; this.fogMesh.visible = !field && this.fogOn; this.clock.value += dt; const t = this.clock.value;
    for (const c of this.clouds) { c.visible = field; c.position.x += dt * 2.5; if (c.position.x > 340) c.position.x = -340; }
    this.cloth.forEach(({ g, base, w }, k) => {
      const a = g.attributes.position.array as Float32Array;
      for (let i = 0; i < a.length; i += 3) { const u = base[i] / w; a[i + 2] = Math.sin(base[i] * 2.6 - t * 5.5 + k) * 0.2 * u + Math.sin(base[i] * 5 - t * 9 + base[i + 1] * 2) * 0.05 * u; a[i + 1] = base[i + 1] - u * u * 0.12; }
      g.attributes.position.needsUpdate = true; g.computeVertexNormals();
    });
  }
}
