// The tested buoys as small lights on the water, seen from above. A found one burns like the lamp; one that was not found
// is a dim cold speck, still there.
import * as THREE from 'three';
import { EARTH_KM } from './atmosphere.ts';
import { uni, type Uniforms } from './pass.ts';

export class Lights {
  readonly mesh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly u: Uniforms;
  /** Per light: how warm it burns, and how much of the cold speck shows. Set these, then call `push`. */
  readonly lit: Float32Array;
  readonly seen: Float32Array;

  constructor(origin: THREE.IUniform<THREE.Vector2>, res: THREE.IUniform<THREE.Vector2>, at: readonly (readonly [number, number])[], lit = new Float32Array(at.length), seen = new Float32Array(at.length)) {
    this.lit = lit;
    this.seen = seen;
    this.u = { uOrigin: origin, uRes: res, uSize: uni(1) };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(at.length * 3), 3));
    g.setAttribute('at', new THREE.BufferAttribute(Float32Array.from(at.flat()), 2));
    g.setAttribute('lit', new THREE.BufferAttribute(this.lit, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('seen', new THREE.BufferAttribute(this.seen, 1).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `precision highp float;
        in vec2 at; in float lit, seen; uniform vec2 uOrigin, uRes; uniform float uSize; out float vLit, vSeen;
        void main() {
          vec2 k = at - uOrigin; float d2 = dot(k, k);
          vec4 p = projectionMatrix * viewMatrix * vec4(k.x * 1000.0, -d2 / (2.0 * ${EARTH_KM.toFixed(1)}) * 1000.0, -k.y * 1000.0, 1.0);
          gl_Position = vec4(p.xy, 0.0, p.w);
          vLit = lit; vSeen = seen;
          gl_PointSize = max(3.0, min(uRes.y, uRes.x * 0.9) * uSize * (lit > 0.004 ? 0.075 : 0.0075));
        }`,
      fragmentShader: /* glsl */ `precision highp float; in float vLit, vSeen; uniform vec2 uRes; uniform float uSize; layout(location = 0) out vec4 o;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length(q); if (r > 1.0) discard;
          // Everything is measured in the size of the speck, so that a lit one keeps its place exactly.
          float k = r * (vLit > 0.004 ? 10.0 : 1.0);
          vec3 c = vec3(0.060, 0.080, 0.096) * vSeen * (1.0 - smoothstep(0.45, 1.0, k));
          c += vLit * (vec3(1.9, 1.35, 0.72) * exp(-k * k * 1.6) + vec3(0.42, 0.19, 0.055) * (0.55 * exp(-k * 0.9) + 0.10 / (1.0 + k * k * 0.35)) * (1.0 - smoothstep(0.55, 1.0, r)));
          o = vec4(c, 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  push(): void {
    const g = this.mesh.geometry;
    (g.getAttribute('lit') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('seen') as THREE.BufferAttribute).needsUpdate = true;
  }
}
