// The sky as the sea sees it: a hemisphere map (octahedral), blurred in its mip levels.
// It lights the water, the boat and the clouds' undersides.
import * as THREE from 'three';
import { SKYVIEW_GLSL, type Atmosphere } from './atmosphere.ts';
import { Pass, target, type Uniforms } from './pass.ts';

export const ENV_SIZE = 128;
export const HEMI_GLSL = /* glsl */ `
vec2 hemiUv(vec3 d) {
  vec2 p = d.xz / (abs(d.x) + abs(d.y) + abs(d.z));
  return vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
}
vec3 hemiDir(vec2 uv) {
  vec2 e = uv * 2.0 - 1.0;
  vec2 p = vec2(e.x + e.y, e.x - e.y) * 0.5;
  return normalize(vec3(p.x, 1.0 - abs(p.x) - abs(p.y), p.y));
}`;

export class SkyEnv {
  readonly rt = target(ENV_SIZE, ENV_SIZE, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private readonly pass: Pass;

  constructor(atmo: Atmosphere, sun: THREE.IUniform<THREE.Vector3>, cloudGlsl: string, cloudUniforms: Uniforms) {
    this.pass = new Pass(/* glsl */ `
      ${HEMI_GLSL}
      uniform sampler2D uSkyLight, uSkyThrough;
      ${SKYVIEW_GLSL}
      ${cloudGlsl.replace('uniform vec3 uSun;', '')}
      in vec2 vUv; layout(location = 0) out vec4 o;
      void main() {
        vec3 d = hemiDir(vUv);
        vec3 c = texture(uSkyLight, skyUv(d, 1.0)).rgb;
        vec4 k = cloudsFrom(vec3(0.0, 0.005, 0.0), d, 1e6, 0.5, 14, 3);
        o = vec4(c * k.a + k.rgb, 1.0);
      }`, { ...atmo.uniforms(atmo.sea, sun), ...cloudUniforms, uDip: atmo.sea.dip });
  }

  update(renderer: THREE.WebGLRenderer): void {
    this.pass.render(renderer, this.rt);
  }
}
