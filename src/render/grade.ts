// From scene light to the screen: a small lens glow around true highlights, film tone curve (AgX), grain.
import * as THREE from 'three';
import { Pass, target, uni } from './pass.ts';

const LEVELS = 5;

export class Grade {
  private readonly mips: THREE.WebGLRenderTarget[] = Array.from({ length: LEVELS }, () => target(4, 4));
  private readonly ups: THREE.WebGLRenderTarget[] = Array.from({ length: LEVELS - 1 }, () => target(4, 4));
  private readonly down = new Pass(/* glsl */ `
    uniform sampler2D uSrc; uniform float uExposure; uniform bool uFirst;
    in vec2 vUv; layout(location = 0) out vec4 o;
    vec3 s(vec2 p) { vec3 c = texture(uSrc, p).rgb; return uFirst ? min(c * uExposure, vec3(60.0)) : c; }
    void main() {
      vec2 t = 1.0 / vec2(textureSize(uSrc, 0));
      vec3 a = s(vUv) * 0.125;
      a += (s(vUv + t * vec2(-1, -1)) + s(vUv + t * vec2(1, -1)) + s(vUv + t * vec2(-1, 1)) + s(vUv + t * vec2(1, 1))) * 0.125;
      a += (s(vUv + t * vec2(-2, 0)) + s(vUv + t * vec2(2, 0)) + s(vUv + t * vec2(0, -2)) + s(vUv + t * vec2(0, 2))) * 0.0625;
      a += (s(vUv + t * vec2(-2, -2)) + s(vUv + t * vec2(2, -2)) + s(vUv + t * vec2(-2, 2)) + s(vUv + t * vec2(2, 2))) * 0.03125;
      o = vec4(a, 1.0);
    }`, { uSrc: uni(null), uExposure: uni(1), uFirst: uni(false) });
  private readonly up = new Pass(/* glsl */ `
    uniform sampler2D uSrc, uAdd; uniform float uMix;
    in vec2 vUv; layout(location = 0) out vec4 o;
    void main() {
      vec2 t = 1.0 / vec2(textureSize(uSrc, 0));
      vec3 a = texture(uSrc, vUv).rgb * 0.25;
      a += (texture(uSrc, vUv + t * vec2(1, 0)).rgb + texture(uSrc, vUv - t * vec2(1, 0)).rgb + texture(uSrc, vUv + t * vec2(0, 1)).rgb + texture(uSrc, vUv - t * vec2(0, 1)).rgb) * 0.125;
      a += (texture(uSrc, vUv + t).rgb + texture(uSrc, vUv - t).rgb + texture(uSrc, vUv + t * vec2(1, -1)).rgb + texture(uSrc, vUv + t * vec2(-1, 1)).rgb) * 0.0625;
      o = vec4(mix(texture(uAdd, vUv).rgb, a, uMix), 1.0);
    }`, { uSrc: uni(null), uAdd: uni(null), uMix: uni(0.62) });
  readonly final: Pass;

  constructor() {
    this.final = new Pass(/* glsl */ `
      uniform sampler2D uScene, uGlow; uniform float uExposure, uGlowMix, uTime, uFade, uSat, uVignette; uniform vec2 uOut; uniform vec3 uBalance; uniform vec4 uFlare;
      in vec2 vUv; layout(location = 0) out vec4 o;
      vec3 curve(vec3 x) {
        vec3 x2 = x * x, x4 = x2 * x2;
        return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
      }
      vec3 agx(vec3 c) {
        const mat3 A = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
        const mat3 B = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
        c = A * max(c, vec3(0.0));
        c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
        c = curve(c);
        c = pow(max(c, 0.0), vec3(1.22));
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = l + uSat * (c - l);
        c = B * c;
        return pow(max(c, 0.0), vec3(2.2));
      }
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main() {
        vec3 c = texture(uScene, vUv).rgb * uExposure;
        vec3 g = texture(uGlow, vUv).rgb;
        c = mix(c, g, uGlowMix);
        c *= uBalance;
        // The film curve turns deep blue into purple. Take that red out first.
        float deep = max(0.0, c.b - max(c.r, c.g));
        c.r = max(0.0, c.r - 0.26 * deep);
        c.g += 0.10 * deep; c.b -= 0.10 * deep;
        // Red dusk light on blue water would otherwise print as magenta: pull that corner back to slate.
        float mag = max(0.0, min(c.r, c.b) - c.g);
        c.r -= 0.62 * mag; c.b -= 0.30 * mag; c.g += 0.10 * mag;
        vec2 q = vUv - 0.5;
        c *= 1.0 - uVignette * smoothstep(0.18, 0.75, dot(q, q) * 1.6);
        // The missing boat's lamp when it fills the picture: a soft disc of its light. Place, radius (share of the height), strength.
        float flare = 0.0;
        if (uFlare.w > 0.0) {
          vec2 f = (vUv - uFlare.xy) * vec2(uOut.x / uOut.y, 1.0);
          float r = length(f) / uFlare.z;
          flare = uFlare.w * (0.75 * exp(-r * r * 2.0) + 0.38 * exp(-r * 1.9));
        }
        c = agx(c);
        c = mix(12.92 * c, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        // Laid on after the film curve, so that both sides of the cut show the very same light.
        c = mix(c, mix(vec3(1.0, 0.60, 0.20), vec3(1.0, 0.83, 0.50), smoothstep(0.5, 3.0, flare)), 1.0 - exp(-1.15 * flare));
        vec2 px = floor(vUv * uOut);
        float n = hash(px + fract(uTime) * 517.0) + hash(px + 71.7 + fract(uTime * 1.3) * 311.0) - 1.0;
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c += n * (0.012 + 0.022 * l * (1.0 - l));
        o = vec4(c * uFade, 1.0);
      }`, { uScene: uni(null), uGlow: uni(null), uExposure: uni(1), uGlowMix: uni(0.05), uTime: uni(0), uFade: uni(1), uSat: uni(1.22), uVignette: uni(0.42), uBalance: uni(new THREE.Vector3(1, 1, 1)), uFlare: uni(new THREE.Vector4(0.5, 0.5, 1, 0)), uOut: uni(new THREE.Vector2(1, 1)) });
  }

  resize(w: number, h: number, outW: number, outH: number): void {
    this.mips.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    this.ups.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    this.final.u.uOut.value.set(outW, outH);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Texture, exposure: number, time: number, fade: number): void {
    let src = scene;
    this.mips.forEach((t, i) => {
      this.down.u.uSrc.value = src;
      this.down.u.uExposure.value = exposure;
      this.down.u.uFirst.value = i === 0;
      this.down.render(renderer, t);
      src = t.texture;
    });
    for (let i = LEVELS - 2; i >= 0; i--) {
      this.up.u.uSrc.value = src;
      this.up.u.uAdd.value = this.mips[i].texture;
      this.up.render(renderer, this.ups[i]);
      src = this.ups[i].texture;
    }
    const u = this.final.u;
    u.uScene.value = scene;
    u.uGlow.value = src;
    u.uExposure.value = exposure;
    u.uTime.value = time;
    u.uFade.value = fade;
    this.final.render(renderer, null);
  }
}
