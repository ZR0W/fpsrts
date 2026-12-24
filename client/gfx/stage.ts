// Renderer, cameras, light, and the first-person weapon. One Stage lives as long as the page does.
import * as THREE from 'three';
import { setField, SIGNAL_FAR, Haze } from './fog.ts';
import { clamp, CROUCH, isThrown, lerp, PLAYER, VIEW, WEAP, type WeaponKey } from '../../shared/defs.ts';
import { aimDir, eyeHeight, seesTo, type Ctl } from '../../shared/control.ts';
import { aimedShot } from '../../shared/flight.ts';
import { shifting } from '../../shared/stance.ts';
import type { World } from '../../shared/world.ts';
import { GpuTimer } from '../perf.ts';
import { AimArc } from './arc.ts';
import { Facing } from './facing.ts';
import { Fx } from './fx.ts';
import { RallyFlag } from './rally.ts';
import { canvasTexture, Scenery } from './scenery.ts';
import { Sky } from './sky.ts';
import { Units } from './units.ts';

/** the camera angle for a magnification, measured against the normal view */
export const zoomFov = (zoom: number) => Math.atan(Math.tan(85 * Math.PI / 360) / zoom) * 360 / Math.PI;

export class Stage {
  readonly renderer: THREE.WebGLRenderer; readonly gpu: GpuTimer; readonly scene = new THREE.Scene(); readonly rts = new THREE.PerspectiveCamera(45, 1, 1, 1500); readonly fps = new THREE.PerspectiveCamera(85, 1, 0.05, 300);
  readonly scenery: Scenery; readonly units: Units; readonly fx: Fx; readonly sky: Sky; readonly facing: Facing; readonly rally: RallyFlag; readonly cam = { x: 0, z: 0, h: 95, y: 0 };
  private sun = new THREE.DirectionalLight(0xfff0dc, 2.5); /** the officer's fog */ readonly fogF = new THREE.Fog(0xbdb5a6, 1, -110); private haze: Haze; private dusk: THREE.Texture; private fogR = new THREE.Fog(0xbdb5a6, 260, 900);
  private gun = new THREE.Group(); private guns = {} as Record<WeaponKey, THREE.Object3D>; private arc: AimArc; private ray = new THREE.Raycaster(); private v = new THREE.Vector3(); private bob = 0; private eye = 1.62; private recoil = 0; private world: World;

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.world = world; this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gpu = new GpuTimer(this.renderer.getContext() as WebGL2RenderingContext); this.renderer.shadowMap.enabled = true; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    const bg = document.createElement('canvas'); bg.width = 2; bg.height = 256; const g = bg.getContext('2d')!, gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#7f8c96'); gr.addColorStop(0.5, '#b3ada0'); gr.addColorStop(1, '#c9bfa9'); g.fillStyle = gr; g.fillRect(0, 0, 2, 256); this.scene.background = this.dusk = canvasTexture(bg); this.haze = new Haze(this.scene, this.fogF.color);
    this.scene.add(new THREE.HemisphereLight(0xdfe2e6, 0x77706a, 1.7), this.sun, this.sun.target, this.fps); this.fps.rotation.order = 'YXZ';
    const s = this.sun; s.position.set(-95, 80, 55); s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.bias = -0.0008; Object.assign(s.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 20, far: 300 });
    this.scenery = new Scenery(this.scene, world); this.units = new Units(this.scene, world); this.fx = new Fx(this.scene, world); this.sky = new Sky(this.scene, world); this.facing = new Facing(this.scene, world); this.rally = new RallyFlag(this.scene, world); this.buildGuns();
    this.arc = new AimArc(this.scene, world);
    addEventListener('resize', this.onResize); this.resize();
  }
  private onResize = () => this.resize();
  /** frees the graphics chip's memory before another map is built */
  dispose() { removeEventListener('resize', this.onResize); this.renderer.dispose(); this.renderer.forceContextLoss(); }
  resize() { this.renderer.setSize(innerWidth, innerHeight, false); this.rts.aspect = this.fps.aspect = innerWidth / innerHeight; this.rts.updateProjectionMatrix(); this.fps.updateProjectionMatrix(); }
  setQuality(low: boolean) { this.renderer.setPixelRatio(low ? 1 : Math.min(devicePixelRatio, 2)); this.sun.castShadow = !low; this.resize(); }
  /** compile shaders and upload textures before the match, so the first seconds don't stutter */
  async warmUp() { await this.scenery.load().catch((e: Error) => console.error(`The ground texture did not load: ${e.message}`)); this.scene.fog = this.fogF; this.haze.update(true, this.fps.position); await this.renderer.compileAsync(this.scene, this.fps); this.renderer.render(this.scene, this.fps); this.scene.fog = this.fogR; await this.renderer.compileAsync(this.scene, this.rts); this.renderer.render(this.scene, this.rts); }

  private buildGuns() {
    const held = (color: number) => new THREE.MeshLambertMaterial({ color, depthTest: false, transparent: true }); // counted as transparent so that it is drawn after the water, not under it
    const metal = held(0x2a2a2a), wood = held(0x6b4a2b), green = held(0x55613f);
    const make = (...parts: [number, number, number, number, number, number, THREE.Material?][]) => { const g = new THREE.Group(); parts.forEach(([w, h, d, x, y, z, m], i) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m ?? metal); b.position.set(x, y, z); b.renderOrder = 10 + i; g.add(b); }); g.visible = false; this.gun.add(g); return g; };
    this.guns.grenade = make([0.022, 0.03, 0.022, 0, 0.055, -0.3], [0.012, 0.07, 0.016, 0.034, 0.03, -0.3], [0.04, 0.01, 0.016, 0.016, 0.07, -0.3]); { const egg = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8).scale(1, 1.3, 1), green); egg.position.set(0, 0, -0.3); egg.renderOrder = 10; this.guns.grenade.children.forEach(c => { c.renderOrder = 11; }); this.guns.grenade.add(egg); } this.guns.smoke = make([0.02, 0.03, 0.02, 0, 0.075, -0.3], [0.012, 0.08, 0.016, 0.034, 0.04, -0.3]); { const can = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 10), green), band = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.025, 10), held(0xe9e4d0)); can.position.set(0, 0, -0.3); band.position.set(0, 0.02, -0.3); can.renderOrder = 10; band.renderOrder = 11; this.guns.smoke.add(can, band); } this.guns.rifle = make([0.04, 0.04, 0.9, 0, 0.01, -0.45], [0.07, 0.09, 0.55, 0, -0.03, -0.1, wood]); this.guns.ssmg = make([0.06, 0.08, 0.5, 0, 0, -0.25], [0.04, 0.2, 0.05, 0, -0.13, -0.25], [0.06, 0.1, 0.25, 0, -0.03, 0.08, wood]); this.gun.add(this.guns.srifle = this.guns.rifle.clone());
    { // a revolver, painted from the front to the back: barrel with its rod below, sights, frame, the drum with its flutes, the plate behind it, grip and hammer
      const steel = held(0x3b3e43), dark = held(0x17181a), r = this.guns.revolver = make(), put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, tip = 0) => { const p = new THREE.Mesh(g, m); p.position.set(x, y, z); p.rotation.x = tip; p.renderOrder = 10 + r.children.length; r.add(p); }, box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
      put(box(0.006, 0.026, 0.02), dark, 0, 0.055, -0.54); put(box(0.014, 0.016, 0.15), steel, 0, 0.012, -0.43); put(box(0.024, 0.024, 0.2), metal, 0, 0.032, -0.45); put(box(0.012, 0.008, 0.06), metal, 0, -0.056, -0.27); put(box(0.034, 0.012, 0.1), metal, 0, 0.044, -0.3); put(box(0.03, 0.014, 0.1), metal, 0, -0.026, -0.3);
      put(new THREE.CylinderGeometry(0.029, 0.029, 0.07, 12).rotateX(Math.PI / 2), steel, 0, 0.008, -0.3); for (const x of [-0.021, 0, 0.021]) put(box(0.007, 0.004, 0.045), dark, x, 0.008 + Math.sqrt(0.029 ** 2 - x * x), -0.312);
      put(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 12).rotateX(Math.PI / 2), metal, 0, 0.01, -0.257); put(box(0.028, 0.07, 0.024), metal, 0, 0.006, -0.245); put(box(0.036, 0.085, 0.044), wood, 0, -0.056, -0.218, -0.42); put(box(0.038, 0.014, 0.048), dark, 0, -0.1, -0.198, -0.42); for (const x of [-0.011, 0.011]) put(box(0.009, 0.01, 0.012), dark, x, 0.053, -0.25); put(box(0.012, 0.022, 0.012), steel, 0, 0.036, -0.23, 0.4);
    }
    this.guns.hmg = make([0.035, 0.035, 0.45, 0, 0.01, -0.72], [0.08, 0.09, 0.45, 0, 0, -0.3], [0.09, 0.08, 0.1, -0.1, -0.02, -0.3, green]);
    const m = make([0.4, 0.03, 0.3, 0, -0.3, -0.7]), tube = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.9, 10), metal); tube.rotation.x = -1; tube.position.set(0, 0.05, -0.45); tube.renderOrder = 11; m.add(tube); this.guns.mortar = m; this.fps.add(this.gun);
    this.guns.sniper = make([0.035, 0.035, 1, 0, 0.01, -0.55], [0.07, 0.09, 0.6, 0, -0.03, -0.1, wood], [0.05, 0.05, 0.26, 0, 0.08, -0.15]);
    { // the charge, and once it is laid the plunger that sets it off
      const canvas = held(0x77694a), flap = held(0x8b7b57), strap = held(0x3d2f22), cord = held(0xd8d0b8), part = (...a: Parameters<typeof make>) => { const g = make(...a); g.visible = true; return g; };
      this.guns.satchel = make(); this.guns.satchel.add(part([0.34, 0.24, 0.14, -0.1, -0.05, -0.5, canvas], [0.35, 0.09, 0.15, -0.1, 0.05, -0.5, flap], [0.03, 0.25, 0.155, -0.19, -0.05, -0.5, strap], [0.03, 0.25, 0.155, -0.01, -0.05, -0.5, strap], [0.2, 0.022, 0.03, -0.1, 0.13, -0.5, strap], [0.014, 0.014, 0.14, 0.04, 0.11, -0.42, cord]), part([0.13, 0.12, 0.13, 0, -0.04, -0.42, green], [0.025, 0.1, 0.025, 0, 0.06, -0.42], [0.13, 0.025, 0.03, 0, 0.115, -0.42, wood], [0.012, 0.012, 0.4, 0.04, -0.09, -0.6, cord]));
    }
    this.guns.bazooka = make([0.13, 0.13, 1.1, 0, 0.05, -0.4, green], [0.15, 0.15, 0.06, 0, 0.05, -0.94], [0.04, 0.14, 0.05, 0, -0.08, -0.35, wood], [0.02, 0.08, 0.02, -0.08, 0.14, -0.6]);
  }
  kick() { this.recoil = 1; }

  // ---------- cameras ----------
  moveRts(dx: number, dz: number) { this.cam.x = clamp(this.cam.x + dx, -this.world.hx, this.world.hx); this.cam.z = clamp(this.cam.z + dz, -this.world.hz - 20, this.world.hz); }
  poseRts() { const c = this.cam; c.y = lerp(c.y, this.world.ground(c.x, c.z), 0.15); this.rts.position.set(c.x, c.y + c.h, c.z + c.h * 0.62); this.rts.lookAt(c.x, c.y, c.z); this.rts.updateMatrixWorld(); }
  groundAt(px: number, py: number) { this.ray.setFromCamera(new THREE.Vector2(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2), this.rts); const { origin: o, direction: d } = this.ray.ray, n = this.world.rayGround(o, d, 900); return n < 900 ? { x: o.x + d.x * n, z: o.z + d.z * n } : null; }
  toScreen(x: number, y: number, z: number, cam: THREE.Camera = this.rts) { this.v.set(x, y, z).project(cam); return { x: (this.v.x + 1) / 2 * innerWidth, y: (1 - this.v.y) / 2 * innerHeight, ok: this.v.z < 1 }; }
  /** where a tank's gun will hit, on screen */
  gunDot(c: Ctl) { const o = { x: this.fps.position.x, y: this.fps.position.y, z: this.fps.position.z }, d = aimDir(c), n = this.world.rayWorld(o, d); return this.toScreen(o.x + d.x * n, o.y + d.y * n, o.z + d.z * n, this.fps); }
  /** the view through a player's eyes; x/z are smoothed, yaw/pitch come straight from the mouse */
  poseFps(c: Ctl, x: number, z: number, yaw: number, pitch: number, dead: boolean, dt: number, zoom: number) {
    this.recoil = Math.max(0, this.recoil - dt * 8); const speed = c.moving ? (c.drive ? 0 : PLAYER.speed * (c.lie ? 0.5 : 1.3)) : 0; this.bob += dt * speed * 2.2; const sway = c.moving && !c.drive ? Math.sin(this.bob) : 0;
    for (const k in this.guns) this.guns[k as WeaponKey].visible = !dead && !c.drive && k === c.wpn && (!isThrown(c.wpn) || c.ammo[c.wpn] > 0) && !(WEAP[c.wpn].scope && c.ads > 0.8);
    const scoped = !dead && WEAP[c.wpn].scope ? c.ads : 0; this.clear(dead ? VIEW.eye : seesTo(c, true)); const gy = this.world.ground(x, z);
    if (c.drive && c.wpn === 'cannon') { this.fps.position.set(x, gy + eyeHeight(c), z); this.fps.rotation.set(pitch + c.kick, yaw + c.look + Math.PI, 0); this.setFov(70); }
    else if (c.drive) { const lx = Math.cos(yaw), lz = -Math.sin(yaw), b = 0.2; this.fps.position.set(x + lx * 0.42 - Math.sin(yaw) * b, gy + 1.95 + Math.random() * 0.004 * Math.min(1, Math.abs(c.vel) / 8), z + lz * 0.42 - Math.cos(yaw) * b); this.fps.rotation.set(pitch, yaw + c.look + Math.PI, 0); this.setFov(85); }
    else {
      const want = eyeHeight(c), go = dt * 0.62 / CROUCH.time; this.eye = dead || Math.abs(want - this.eye) > 0.9 ? want : clamp(want, this.eye - go, this.eye + go); // down and up smoothly, and there by the time he can shoot again
      this.fps.position.set(x, gy + (dead ? 0.9 : this.eye + sway * (c.lie ? 0.012 : c.crouch ? 0.02 : 0.04)), z); this.fps.rotation.set(pitch + c.kick, yaw + Math.PI, dead ? 0.25 : 0); this.setFov(scoped ? lerp(85, zoomFov(zoom), c.ads) : c.wpn === 'bazooka' ? lerp(85, 50, c.set) : lerp(85, c.wpn === 'rifle' || c.wpn === 'srifle' ? 45 : 60, c.ads)); const rel = c.rel > 0 ? Math.sin(Math.PI * (1 - c.rel / WEAP[c.wpn].reload)) : shifting(c) ? Math.sin(Math.PI * c.lie) : 0, g = this.gun; // he can't fire while he gets down or up, so the weapon dips
      if (c.wpn === 'bazooka') g.position.set(0.2, -0.2 - rel * 0.2, -0.15 + this.recoil * 0.08); else if (c.wpn === 'hmg' || c.wpn === 'mortar') g.position.set(0.12, -0.32 + c.set * 0.06 - rel * 0.1, -0.15 + this.recoil * 0.05); else if (c.wpn === 'satchel') { // set down in front of him, and pushed into place
        const k = Math.min(1, c.plant / 0.35), push = k * Math.sin(c.plant * 11) * 0.012, [bag, plunger] = this.guns.satchel.children; bag.visible = !c.laid; plunger.visible = c.laid; g.position.set(lerp(0.16, 0.08, k) + push, -0.24 - k * 0.12 + sway * 0.012, -0.15 - k * 0.22 + this.recoil * 0.05);
      } else g.position.set(lerp(0.22, 0, c.ads), lerp(-0.22, -0.11, c.ads) - rel * 0.2 + sway * 0.012, -0.3 + this.recoil * 0.06);
      g.rotation.x = this.recoil * (c.wpn === 'revolver' ? 0.35 : 0.08) - rel * 0.6;
    }
    this.fps.updateMatrixWorld(); const shot = dead ? null : aimedShot({ ...c, x, z, yaw, pitch }, this.world); if (shot) this.arc.show(shot, this.fps); else this.arc.hide();
  }
  /** how far the fog lets you see. Nothing beyond it is drawn, except signal smoke */
  private clear(far: number) { setField(this.fogF, VIEW.fog * far / VIEW.eye, far); const end = Math.max(160, Math.ceil(far * SIGNAL_FAR) + 5); if (this.fps.far !== end) { this.fps.far = end; this.fps.updateProjectionMatrix(); } }
  private setFov(f: number) { if (Math.abs(this.fps.fov - f) > 0.01) { this.fps.fov = f; this.fps.updateProjectionMatrix(); } }
  /** the sun's shadows cover the area around the view, moved in whole steps so their edges don't crawl */
  private follow(field: boolean) { const p = field ? this.fps.position : this.cam, k = 220 / 2048 * 8, x = Math.round(p.x / k) * k, z = Math.round(p.z / k) * k; this.sun.target.position.set(x, 0, z); this.sun.position.set(x - 95, 80, z + 55); }
  render(field: boolean) { this.scene.fog = field ? this.fogF : this.fogR; this.scene.background = field ? this.fogF.color : this.dusk; this.haze.update(field, this.fps.position); if (!field) this.arc.hide(); this.follow(field); this.gpu.begin(); this.renderer.render(this.scene, field ? this.fps : this.rts); this.gpu.end(); }
  /** the graphics chip's name */
  chip() { const gl = this.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 120); }
}
