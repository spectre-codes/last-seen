// The thing that really drifted: a small ocean drifter, a ball of about 35 cm, half under water. A sock of cloth far
// below it holds on to the current. Drawn from the general shape of such buoys, not from this one.
import * as THREE from 'three';
import { ATMO_GLSL, SUNLIGHT_GLSL } from './atmosphere.ts';
import { HEMI_GLSL } from './env.ts';
import { N, type Ocean } from './ocean.ts';
import { Pass, target, uni, type Uniforms } from './pass.ts';

/** Radius, m. */
export const BUOY_R = 0.175;

/** The height of the drawn sea at a place, as a shader function: the water there has also been pushed sideways. */
export const WATER_GLSL = /* glsl */ `
uniform sampler2D uDisp0, uDisp1, uDisp2, uDisp3; uniform vec4 uPatch; uniform vec2 uTile0, uTile1, uTile2, uTile3;
vec3 push(vec2 g, vec4 lod) { return textureLod(uDisp0, g / uPatch.x + uTile0, lod.x).xyz + textureLod(uDisp1, g / uPatch.y + uTile1, lod.y).xyz + textureLod(uDisp2, g / uPatch.z + uTile2, lod.z).xyz + textureLod(uDisp3, g / uPatch.w + uTile3, lod.w).xyz; }
// p: metres from the point under the eye, x east, z south. The Earth's curve is left out: this is for things close by.
float waterAt(vec2 p, vec4 lod) { vec2 g = p; vec3 d = push(g, lod); for (int i = 0; i < 2; i++) { g = p - d.xz; d = push(g, lod); } return d.y; }`;

export class Buoy {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  on = false;
  x = 0;
  y = 0;
  /** One pixel: where the middle of the ball is in the scene, m. Read by the ball and by the water round it. */
  private readonly spot = target(1, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private readonly find: Pass;
  private tilt = new THREE.Vector3(0, 1, 0);

  constructor(private readonly shared: Uniforms) {
    // It rides the waves longer than itself; the ripples only wash up and down its side.
    const lod = [1583, 283, 47.3, 7.1].map((L) => Math.max(0, Math.log2((BUOY_R * 2.6 * N) / L)).toFixed(2)).join(', ');
    this.find = new Pass(`${WATER_GLSL} uniform vec2 uAt; layout(location = 0) out vec4 o; void main() { o = vec4(uAt.x, waterAt(uAt, vec4(${lod})) + 0.012, uAt.y, 1.0); }`, {
      ...Object.fromEntries(['uDisp0', 'uDisp1', 'uDisp2', 'uDisp3', 'uPatch', 'uTile0', 'uTile1', 'uTile2', 'uTile3'].map((k) => [k, shared[k]])), uAt: uni(new THREE.Vector2()),
    });
    shared.uBuoyAt.value = this.spot.texture;
    const g = new THREE.SphereGeometry(BUOY_R, 96, 64);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { ...this.find.u, uTrans: shared.uTrans, uSun: shared.uSun, uEye: shared.uEye, uEnv: shared.uEnv, uCover: shared.uCover, uBuoyAt: shared.uBuoyAt, uTurn: uni(new THREE.Matrix3()) },
      vertexShader: `precision highp float; uniform sampler2D uBuoyAt; uniform mat3 uTurn; out vec3 vW, vN, vL;
        void main() { vL = position; vN = uTurn * normal; vW = texelFetch(uBuoyAt, ivec2(0), 0).xyz + uTurn * position; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
      fragmentShader: /* glsl */ `precision highp float; ${ATMO_GLSL}${SUNLIGHT_GLSL}${HEMI_GLSL}${WATER_GLSL}
        uniform vec3 uSun, uEye; uniform sampler2D uEnv, uCover; in vec3 vW, vN, vL; layout(location = 0) out vec4 o;
        vec3 sky(vec3 n, float lod) { return textureLod(uEnv, hemiUv(normalize(vec3(n.x, max(n.y, 0.02), n.z))), lod).rgb * mix(0.20, 1.0, smoothstep(-0.35, 0.12, n.y)); }
        // Dirt in three directions, so that it has no seam and no stretched poles.
        float dirt(vec3 p, float s, int c) { vec3 w = pow(abs(normalize(vL)), vec3(4.0)); w /= w.x + w.y + w.z; p *= s; return texture(uCover, p.zy)[c] * w.x + texture(uCover, p.xz + 0.37)[c] * w.y + texture(uCover, p.xy + 0.71)[c] * w.z; }
        void main() {
          vec3 V = normalize(uEye - vW), N = normalize(vN);
          float blot = dirt(vL, 2.3, 0), fine = dirt(vL, 7.0, 1), pore = dirt(vL, 19.0, 3), up = vL.y / ${BUOY_R.toFixed(3)};
          // Old white plastic: yellowed, blotched, chalky on top.
          vec3 base = mix(vec3(0.74, 0.70, 0.60), vec3(0.86, 0.85, 0.81), smoothstep(0.35, 0.65, blot)) * (0.88 + 0.20 * fine);
          base = mix(base, vec3(0.40, 0.34, 0.24), 0.60 * smoothstep(0.52, 0.66, blot * 0.65 + pore * 0.35));
          // Runs of dirt down its side, then the brown edge where the water usually stands, then growth.
          float az = atan(vL.z, vL.x), run_ = texture(uCover, vec2(az * 0.95, up * 0.07)).a;
          base *= 1.0 - 0.16 * smoothstep(0.52, 0.72, run_) * smoothstep(0.75, 0.1, up);
          float edge = up + (blot - 0.5) * 0.75 + (fine - 0.5) * 0.35 + (pore - 0.5) * 0.15;
          base = mix(base, vec3(0.150, 0.115, 0.060), 0.55 * smoothstep(0.20, 0.0, edge));
          base = mix(base, vec3(0.045, 0.052, 0.026) * (0.6 + pore), smoothstep(0.02, -0.12, edge));
          float w_ = vW.y - waterAt(vW.xz, vec4(0.0));
          float wet = smoothstep(0.055 + 0.03 * fine, 0.004, w_), rough = mix(0.46 + 0.2 * fine, 0.10, wet);
          base *= mix(1.0, 0.50, wet);
          N = normalize(N + (vec3(fine, pore, blot) - 0.5) * 0.10 * (1.0 - wet));
          vec3 E = toSun(RG + 0.003, uSun.y); float nv = max(dot(N, V), 1e-3), nl = max(dot(N, uSun), 0.0);
          // Light passes a little way into plastic, so the edge of the shadow is soft.
          float wrap = max(0.0, (dot(N, uSun) + 0.35) / 1.35);
          vec3 H = normalize(V + uSun); float a2 = pow(rough, 4.0), nh = max(dot(N, H), 0.0), k = nh * nh * (a2 - 1.0) + 1.0;
          float F = mix(0.012 + 0.10 * pow(1.0 - nv, 4.0), 0.04 + 0.80 * pow(1.0 - nv, 5.0), wet), low = 0.80 + 0.20 * smoothstep(-0.02, 0.08, w_);
          // Light from the bright sky behind goes through the shell, and the water throws some up from below.
          vec3 round_ = 0.55 * sky(N, 5.0) + 0.30 * sky(vec3(0.0, 1.0, 0.0), 6.0) + 0.22 * sky(normalize(vec3(uSun.x, 0.25, uSun.z)), 5.0);
          vec3 c = base * (E * wrap / PI + round_ * low) + F * sky(reflect(-V, N), rough * 6.0) * low + E * nl * 0.04 * min(a2 / (PI * k * k), 40.0);
          // The film of water that climbs its side.
          c += sky(vec3(0.0, 1.0, 0.0), 5.0) * 0.10 * smoothstep(0.010, 0.0, abs(w_ - 0.004));
          o = vec4(c, 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  float(ocean: Ocean, time: number, dt: number): void {
    const [X, Z] = [this.x * 1000, -this.y * 1000];
    const at = (dx: number, dz: number): number => ocean.heightAt(X + dx, Z + dz, time);
    const e = 0.8;
    const want = new THREE.Vector3(-(at(e, 0) - at(-e, 0)) / (2 * e), 1, -(at(0, e) - at(0, -e)) / (2 * e)).normalize();
    this.tilt.lerp(want, Math.min(1, dt * 2.5)).normalize();
  }

  /** `at`: its ground point in the scene. Called once the waves of this frame are ready. */
  place(renderer: THREE.WebGLRenderer, at: THREE.Vector3): void {
    (this.find.u.uAt.value as THREE.Vector2).set(at.x, at.z);
    this.find.render(renderer, this.spot);
    this.shared.uBuoyAt.value = this.spot.texture;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.tilt);
    (this.mesh.material.uniforms.uTurn.value as THREE.Matrix3).setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
  }
}
