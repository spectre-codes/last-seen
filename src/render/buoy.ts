// The thing that really drifted: a small ocean drifter, a ball of about 40 cm that floats low, with a sock of cloth
// far below it that holds on to the current. Drawn from the general shape of such buoys, not from this one.
import * as THREE from 'three';
import { ATMO_GLSL, SUNLIGHT_GLSL } from './atmosphere.ts';
import { HEMI_GLSL } from './env.ts';
import type { Ocean } from './ocean.ts';
import type { Uniforms } from './pass.ts';

const R = 0.205;

export class Buoy {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  on = false;
  x = 0;
  y = 0;
  private h = 0;
  private tilt = new THREE.Vector3(0, 1, 0);

  constructor(shared: Uniforms) {
    // Ball, seam and the short neck on top, turned from one outline.
    const outline = [...Array.from({ length: 25 }, (_, i) => { const a = -Math.PI / 2 + (i / 25) * (Math.PI * 0.965); const seam = Math.abs(a) < 0.045 ? 1.045 : 1; return new THREE.Vector2(Math.cos(a) * R * seam, Math.sin(a) * R); }),
      new THREE.Vector2(0.034, R * 1.0), new THREE.Vector2(0.034, R + 0.045), new THREE.Vector2(0.027, R + 0.055), new THREE.Vector2(0.0001, R + 0.055)];
    const g = new THREE.LatheGeometry(outline, 72);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { uTrans: shared.uTrans, uSun: shared.uSun, uEye: shared.uEye, uEnv: shared.uEnv, uCover: shared.uCover },
      vertexShader: 'out vec3 vW, vN, vL; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vL = position; vW = w.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `precision highp float; ${ATMO_GLSL}${SUNLIGHT_GLSL}${HEMI_GLSL}
        uniform vec3 uSun, uEye; uniform sampler2D uEnv, uCover; in vec3 vW, vN, vL; layout(location = 0) out vec4 o;
        vec3 sky(vec3 n, float lod) { return textureLod(uEnv, hemiUv(normalize(vec3(n.x, max(n.y, 0.02), n.z))), lod).rgb * mix(0.22, 1.0, smoothstep(-0.35, 0.12, n.y)); }
        void main() {
          vec3 N = normalize(vN), V = normalize(uEye - vW);
          vec2 q = vec2(atan(vL.z, vL.x) * 0.25, vL.y * 2.4);
          float a = texture(uCover, q).r, b = texture(uCover, q * 4.3 + 0.3).g;
          vec3 base = vec3(0.66, 0.67, 0.64) * (0.82 + 0.3 * a);
          float neck = step(${(R * 0.985).toFixed(4)}, vL.y);
          base = mix(base, vec3(0.05), neck);
          // Below the usual waterline it is stained and grown over; above it, salt and rust streaks.
          float line = vL.y + (a - 0.5) * 0.07;
          base = mix(vec3(0.075, 0.085, 0.045) * (0.6 + b), base, smoothstep(-0.035, 0.015, line));
          base *= 1.0 - 0.35 * smoothstep(0.56, 0.74, texture(uCover, vec2(q.x * 7.0, q.y * 0.35)).a) * step(0.0, line);
          base *= 1.0 - 0.45 * smoothstep(0.008, 0.0, abs(vL.y));
          float wet = smoothstep(0.075, 0.0, vL.y), rough = mix(0.42, 0.12, wet);
          base *= mix(1.0, 0.6, wet);
          vec3 E = toSun(RG + 0.003, uSun.y); float nv = max(dot(N, V), 1e-3);
          vec3 H = normalize(V + uSun); float a2 = pow(rough, 4.0), nh = max(dot(N, H), 0.0), k = nh * nh * (a2 - 1.0) + 1.0;
          float F = 0.04 + 0.96 * pow(1.0 - nv, 5.0) * (1.0 - rough);
          vec3 c = base * (E * max(dot(N, uSun), 0.0) / PI + sky(N, 5.0)) + F * sky(reflect(-V, N), rough * 6.0) + E * max(dot(N, uSun), 0.0) * 0.04 * min(a2 / (PI * k * k), 60.0);
          o = vec4(c, 1.0);
        }`,
    }));
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  float(ocean: Ocean, time: number, dt: number): void {
    const [X, Z] = [this.x * 1000, -this.y * 1000];
    const at = (dx: number, dz: number): number => ocean.heightAt(X + dx, Z + dz, time);
    const e = 0.8;
    const want = new THREE.Vector3(-(at(e, 0) - at(-e, 0)) / (2 * e), 1, -(at(0, e) - at(0, -e)) / (2 * e)).normalize();
    this.tilt.lerp(want, Math.min(1, dt * 2.5)).normalize();
    this.h += (ocean.heightAt(X, Z, time, 1400) - this.h) * Math.min(1, dt * 14);
  }

  /** Height of the water it floats in, m. */
  get waterline(): number { return this.h; }

  place(at: THREE.Vector3): void {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.tilt);
    this.mesh.matrix.compose(new THREE.Vector3(at.x, at.y + this.h + 0.03, at.z), q, new THREE.Vector3(1, 1, 1));
    this.mesh.matrixWorldNeedsUpdate = true;
  }
}
