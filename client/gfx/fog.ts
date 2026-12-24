// Fog as an officer sees it. three.js measures fog straight ahead of the camera, so whoever stands at the edge of the picture shows
// up twice as far away as in its middle. Ours goes by the real distance from the eye. This changes the shaders of every material that
// has fog, so nothing can be forgotten; it has to be loaded before the first one is made. The commander's fog stays as three.js has it.
import * as THREE from 'three';

/** how much further than anything else an officer sees signal smoke, because it is meant to be found */
export const SIGNAL_FAR = 1.6;
/** for materials that add light: fog dims them. The usual way would add the fog's own color, a bright spot in the distance */
export const LIGHT = { FOG_LIGHT: '' };
/** for signal smoke */
export const SIGNAL = { FOG_SIGNAL: '' };
/** for clouds: far beyond what the officer's camera draws, so they lie behind everything else, and it is not their distance that hides them but how low they are: near the horizon they melt into the haze */
export const CLOUD = { FOG_CLOUD: '' };

const C = THREE.ShaderChunk as Record<string, string>;
C.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying vec3 vFogAt;\n#endif\n';
C.fog_vertex = '#ifdef USE_FOG\n\tvFogAt = mvPosition.xyz;\n\t#ifdef FOG_CLOUD\n\t\tgl_Position.z = gl_Position.w * mix( 0.9997, 0.99999, min( 1.0, length( mvPosition.xyz ) / 800.0 ) );\n\t#endif\n#endif\n';
C.fog_pars_fragment = '#ifdef USE_FOG\n\tuniform vec3 fogColor; varying vec3 vFogAt; uniform float fogNear; uniform float fogFar;\n#endif\n';
// a far end below 0 is how setField() says that this is an officer's fog
C.fog_fragment = `#ifdef USE_FOG
	bool eyeFog = fogFar < 0.0; float fogDepth = eyeFog ? length( vFogAt ) : - vFogAt.z;
	#ifdef FOG_SIGNAL
		if ( eyeFog ) fogDepth /= ${SIGNAL_FAR.toFixed(2)};
	#endif
	float fogFactor = smoothstep( fogNear, abs( fogFar ), fogDepth );
	#ifdef FOG_CLOUD
		fogFactor = 1.0 - smoothstep( 0.3, 0.65, dot( normalize( vFogAt ), viewMatrix[ 1 ].xyz ) );
	#endif
	#ifdef FOG_LIGHT
		if ( eyeFog ) gl_FragColor.rgb *= 1.0 - fogFactor; else
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`;

/** fog that begins at `near` metres from the eye and hides everything from `far` on */
export function setField(f: THREE.Fog, near: number, far: number) { f.near = Math.min(near, far - 1); f.far = -far; }
/** how much of something at this distance the fog hides, 0 to 1, as the shader has it */
export function hidden(f: THREE.Fog, d: number) { const t = Math.min(1, Math.max(0, (d - f.near) / (-f.far - f.near))); return t * t * (3 - 2 * t); }

/** An overcast sky for the officer: the fog's own color all round, as high as anything on the map reaches out of it, and grey overhead. So nothing stands out against it */
export class Haze {
  private mesh: THREE.Mesh;
  constructor(scene: THREE.Scene, fog: THREE.Color) {
    const g = new THREE.SphereGeometry(10, 24, 24, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position, top = new THREE.Color(0x8d969c), c = new THREE.Color(), rgb = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const up = Math.asin(Math.min(1, p.getY(i) / 10)) * 180 / Math.PI, t = Math.min(1, Math.max(0, (up - 18) / 55)); c.copy(fog).lerp(top, t * t * (3 - 2 * t)).toArray(rgb, i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3)); this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, toneMapped: false, depthTest: false, depthWrite: false }));
    this.mesh.renderOrder = -1; this.mesh.frustumCulled = false; this.mesh.visible = false; scene.add(this.mesh);
  }
  update(on: boolean, eye: THREE.Vector3) { this.mesh.visible = on; this.mesh.position.copy(eye); }
}
