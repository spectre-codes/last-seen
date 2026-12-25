// Everything that draws. The story sets a View each frame; the world renders it.
// The scene is always centred on the point of the sea below the camera (a floating origin), in metres,
// so nothing shakes between 2 m and 200 km up.
import * as THREE from 'three';
import type { Heavens } from '../story/ephemeris.ts';
import { Atmosphere, EARTH_KM, SKYVIEW_GLSL, dipAngle } from './atmosphere.ts';
import type { Boat } from './boat.ts';
import { CLOUD_GLSL, Clouds } from './clouds.ts';
import { SkyEnv } from './env.ts';
import { GpuTimer } from './gputime.ts';
import { Grade } from './grade.ts';
import { Ocean, type SeaState } from './ocean.ts';
import { Pass, target, uni, type Uniforms } from './pass.ts';
import { makeSea } from './sea.ts';

/** Where the camera is. x, y: km east and north of the last seen point. */
export interface View {
  x: number;
  y: number;
  /** Metres above mean sea level. */
  alt: number;
  /** Compass heading and tilt, radians. */
  heading: number;
  pitch: number;
  roll: number;
  /** Vertical field of view, degrees. */
  fov: number;
}

export interface Quality { scale: number; cloudDiv: number; cloudSteps: [number, number]; rings: number; sectors: number; msaa: number }

export const QUALITY: Record<'high' | 'mid' | 'low', Quality> = {
  high: { scale: 1, cloudDiv: 2.5, cloudSteps: [84, 5], rings: 380, sectors: 340, msaa: 2 },
  mid: { scale: 0.85, cloudDiv: 4, cloudSteps: [60, 4], rings: 320, sectors: 280, msaa: 2 },
  low: { scale: 0.8, cloudDiv: 4, cloudSteps: [42, 3], rings: 220, sectors: 180, msaa: 0 },
};

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /** Everything from the model: drawn after antialiasing is resolved, which makes 100,000 trails affordable. */
  readonly marks = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1e7);
  readonly ocean: Ocean;
  readonly atmo: Atmosphere;
  readonly env: SkyEnv;
  readonly clouds: Clouds;
  readonly grade = new Grade();
  readonly seaU: Uniforms;
  readonly sun = uni(new THREE.Vector3(0, 1, 0));
  readonly moon = uni(new THREE.Vector3(0, 1, 0));
  readonly eye = uni(new THREE.Vector3());
  /** Things that sit on the water ask for this: ground position of the camera, km. */
  readonly origin = uni(new THREE.Vector2());
  boat: Boat | null = null;
  readonly timer: GpuTimer;
  /** A gap in the clouds, chart km. Outer 0 means none. */
  readonly gap = { x: 0, y: 0, inner: 0, outer: 0 };
  exposure = 1;
  /** A second small picture laid into this one. Place and size as shares of the frame, from the bottom left. */
  inset: { scene: THREE.Scene; camera: THREE.Camera; x: number; y: number; w: number; h: number } | null = null;
  fade = 1;
  sunAlt = 0;
  private hdr: THREE.WebGLRenderTarget;
  /** Used on its own when nothing in view needs antialiasing: from high up, only soft air and water are left. */
  private flat = target(4, 4, { depthBuffer: true });
  private readonly copy = new Pass('uniform sampler2D uSrc; in vec2 vUv; layout(location = 0) out vec4 o; void main() { o = texture(uSrc, vUv); }', { uSrc: uni(null) });
  private readonly sky: THREE.Mesh;
  private readonly overcast: THREE.Mesh;
  private readonly skyU: Uniforms;
  private readonly stars: THREE.Points;
  /** Pixel size of the picture being drawn. */
  readonly res = uni(new THREE.Vector2(1, 1));
  private sea: THREE.Mesh;
  private readonly seaShared: Uniforms;
  private frame = 0;
  private readonly windTo: THREE.Vector2;
  private lastOrigin = new THREE.Vector2(NaN, NaN);
  private quality: Quality = QUALITY.high;
  private scale = 1;
  private size: [number, number] = [1, 1];

  constructor(canvas: HTMLCanvasElement, sea: SeaState) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    const r = this.renderer;
    r.getContext().getExtension('EXT_color_buffer_float');
    this.timer = new GpuTimer(r.getContext() as WebGL2RenderingContext);
    this.atmo = new Atmosphere(r);
    this.ocean = new Ocean(r, sea);
    this.clouds = new Clouds(r, this.atmo, this.sun);
    this.env = new SkyEnv(this.atmo, this.sun, CLOUD_GLSL, this.clouds.uniforms);
    this.hdr = target(4, 4, { depthBuffer: true });
    const from = (sea.wind_direction * Math.PI) / 180;
    this.windTo = new THREE.Vector2(Math.sin(from), -Math.cos(from));
    const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    blank.needsUpdate = true;
    this.seaShared = {
      ...this.atmo.uniforms(this.atmo.camera, this.sun),
      uDisp0: uni(null), uDisp1: uni(null), uDisp2: uni(null), uDisp3: uni(null),
      uSlope0: uni(null), uSlope1: uni(null), uSlope2: uni(null), uSlope3: uni(null),
      uTile0: uni(new THREE.Vector2()), uTile1: uni(new THREE.Vector2()), uTile2: uni(new THREE.Vector2()), uTile3: uni(new THREE.Vector2()),
      uPatch: uni(this.ocean.patch), uEnv: uni(this.env.rt.texture), uCover: this.clouds.uniforms.uCover,
      uCloudAmount: this.clouds.uniforms.uCloudAmount, uCloudAt: this.clouds.uniforms.uCloudAt, uClear: this.clouds.uniforms.uClear, uEye: this.eye, uMoon: this.moon,
      uMoonLight: uni(new THREE.Vector3()), uCapillary: uni(0.0012 + 0.0009 * sea.wind_speed_ms), uRough: uni(0.0012 + 0.0009 * sea.wind_speed_ms + this.ocean.spectrum.slopeVar / 2), uCrest: uni(sea.wave_height * 0.55),
      uHull: uni(blank), uWake: uni(0), uSlap: uni(0), uLamp: uni(0), uLampAt: uni(new THREE.Vector3()), uToBoat: uni(new THREE.Matrix4().makeTranslation(0, 1e6, 0)),
      uChart: uni(blank), uChartAt: uni(new THREE.Vector4()), uStripA: uni(new THREE.Vector3()), uStripB: uni(new THREE.Vector3()),
    };
    const s = makeSea(this.seaShared, this.quality.rings, this.quality.sectors);
    this.sea = s.mesh;
    this.seaU = s.u;
    this.scene.add(this.sea);

    this.skyU = {
      uSkyLight: uni(this.atmo.camera.rt.textures[0]), uSkyThrough: uni(this.atmo.camera.rt.textures[1]), uDip: this.atmo.camera.dip, uSun: this.sun,
      uCloud: uni(null), uRay: uni(new THREE.Matrix4()), uMoon: this.moon, uMoonLit: uni(1), uPix: uni(0.001),
    };
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.skyU, depthWrite: false, depthFunc: THREE.LessEqualDepth,
      vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uSkyLight, uSkyThrough, uCloud; uniform mat4 uRay; uniform vec3 uMoon; uniform float uPix, uMoonLit;
        ${SKYVIEW_GLSL}
        in vec2 vUv; layout(location = 0) out vec4 o;
        void main() {
          vec4 f = uRay * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 d = normalize(f.xyz);   // not divided by f.w: that is 1/far, which rounds to 0 at some heights and blanks the frame
          // The sea mesh ends a pixel or so short of the true horizon: carry the sky down to meet it.
          float low = asin(d.y) + uDip;
          if (low < 0.0 && low > -8.0 * uPix) { float e = 1e-5 - uDip; d = vec3(normalize(d.xz) * cos(e), sin(e)).xzy; }
          vec2 uv = skyUv(d, 1.0);
          vec3 c = texture(uSkyLight, uv).rgb;
          vec3 thr = texture(uSkyThrough, uv).rgb;
          float a = acos(clamp(dot(d, uSun), -1.0, 1.0));
          float disc = smoothstep(0.00465 + uPix, 0.00465 - uPix, a);
          // Real sun radiance would be 15,000 times the sky. Capped, so the glow stays a lens and not a flare.
          c += thr * disc * 90.0 * (1.0 - 0.5 * a / 0.00465 * step(a, 0.00465));
          float m = acos(clamp(dot(d, uMoon), -1.0, 1.0));
          if (m < 0.0052) {
            vec3 e = (d - uMoon * dot(d, uMoon)) / 0.00452;
            float rr = dot(e, e);
            if (rr < 1.0) {
              vec3 n = normalize(e - uMoon * sqrt(1.0 - rr));
              float lit = smoothstep(-0.02, 0.12, dot(n, uSun));
              c += thr * (lit * 14.0 + 0.10) * uMoonLit * smoothstep(1.0, 0.86, rr);
            }
          }
          vec4 k = texture(uCloud, vUv);
          o = vec4(c * k.a + k.rgb, 1.0);
        }`,
    }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 5;
    this.scene.add(this.sky);

    // From above, clouds lie between the eye and the sea, with the air in front of both.
    this.overcast = new THREE.Mesh(this.sky.geometry, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.skyU, depthWrite: false, depthTest: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
      vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uSkyLight, uSkyThrough, uCloud; uniform mat4 uRay; uniform float uPix;
        ${SKYVIEW_GLSL}
        in vec2 vUv; layout(location = 0) out vec4 o;
        void main() {
          vec4 f = uRay * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 d = normalize(f.xyz);   // not divided by f.w: that is 1/far, which rounds to 0 at some heights and blanks the frame
          float edge = smoothstep(5.0 * uPix, 16.0 * uPix, -uDip - asin(d.y));
          if (edge <= 0.0) discard;
          vec4 k = texture(uCloud, vUv);
          vec2 uv = skyUv(d, -1.0);
          o = vec4((k.rgb * texture(uSkyThrough, uv).rgb + texture(uSkyLight, uv).rgb * (1.0 - k.a)) * edge, mix(1.0, k.a, edge));
        }`,
    }));
    this.overcast.frustumCulled = false;
    this.overcast.renderOrder = 7;
    this.scene.add(this.overcast);

    this.stars = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uSpin: uni(new THREE.Matrix3()), uCloud: this.skyU.uCloud, uSkyThrough: this.skyU.uSkyThrough, uDip: this.skyU.uDip, uSun: this.sun, uGain: uni(1), uDot: uni(2), uRes: this.res },
      vertexShader: /* glsl */ `
        precision highp float;
        in vec4 star; uniform mat3 uSpin; uniform float uGain, uDot; uniform sampler2D uSkyThrough; ${SKYVIEW_GLSL}
        out vec3 vCol;
        void main() {
          vec3 d = uSpin * star.xyz;
          vec4 p = projectionMatrix * viewMatrix * vec4(cameraPosition + d * 1000.0, 1.0);
          gl_Position = vec4(p.xy, p.w * 0.9999999, p.w);
          float bv = star.w - 10.0 * floor(star.w / 10.0 + 0.5);
          float mag = floor(star.w / 10.0 + 0.5) * 0.1 - 2.0;
          vec3 tint = mix(vec3(0.72, 0.84, 1.15), vec3(1.2, 0.86, 0.62), clamp((bv + 0.2) / 1.7, 0.0, 1.0));
          float e = asin(d.y) + uDip;
          vCol = e < 0.0 ? vec3(0.0) : tint * pow(10.0, -0.4 * mag) * uGain * textureLod(uSkyThrough, skyUv(d, 1.0), 0.0).rgb;
          gl_PointSize = uDot * (mag < 1.0 ? 1.5 - 0.15 * mag : 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; in vec3 vCol; uniform sampler2D uCloud; uniform vec2 uRes; layout(location = 0) out vec4 o;
        void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; o = vec4(vCol * exp(-3.5 * dot(q, q)) * texture(uCloud, gl_FragCoord.xy / uRes).a, 1.0); }`,
    }));
    this.stars.frustumCulled = false;
    this.stars.renderOrder = 6;
    this.scene.add(this.stars);
  }

  /** ra, dec, magnitude x 1000, B-V x 1000 as int16 (scripts/build_stars.py), plus Venus as the last star. */
  setStars(buf: ArrayBuffer): void {
    const s = new Int16Array(buf);
    const n = s.length / 4;
    const a = new Float32Array((n + 1) * 4);
    for (let i = 0; i < n; i++) {
      const ra = (s[4 * i] / 32767) * Math.PI + Math.PI;
      const dec = ((s[4 * i + 1] / 32767) * Math.PI) / 2;
      a.set([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec), Math.round((s[4 * i + 2] / 1000 + 2) * 10) * 10 + s[4 * i + 3] / 1000], 4 * i);
    }
    const g = this.stars.geometry;
    g.setAttribute('star', new THREE.BufferAttribute(a, 4));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * 3), 3));
  }

  /** What boats and markers need to be lit like everything else. */
  get lighting(): Uniforms { return this.seaShared; }

  addBoat(b: Boat): void {
    this.boat = b;
    this.scene.add(b.group);
    for (const u of [this.seaShared, this.seaU]) {
      u.uHull.value = b.hullTexture;
      u.uSlap = b.slap;
      u.uLamp = b.u.uLamp;
      u.uLampAt = b.u.uLampAt;
    }
  }

  setQuality(q: Quality): void {
    if (q.rings !== this.quality.rings) {
      this.scene.remove(this.sea);
      this.sea.geometry.dispose();
      const s = makeSea(this.seaShared, q.rings, q.sectors);
      this.sea = s.mesh;
      Object.assign(this.seaU, s.u);
      this.scene.add(this.sea);
    }
    this.quality = q;
    this.resize(...this.size);
  }

  /** Extra resolution factor, driven by the frame-time governor. */
  setScale(s: number): void {
    if (Math.abs(s - this.scale) < 0.01) return;
    this.scale = s;
    this.resize(...this.size);
  }

  resize(w: number, h: number): void {
    this.size = [w, h];
    this.renderer.setSize(w, h, false);
    const k = this.quality.scale * this.scale;
    const iw = Math.max(16, Math.round(w * k));
    const ih = Math.max(16, Math.round(h * k));
    if (this.hdr.samples !== this.quality.msaa) {
      this.hdr.dispose();
      this.hdr = target(iw, ih, { depthBuffer: true, samples: this.quality.msaa });
    } else this.hdr.setSize(iw, ih);
    this.flat.setSize(iw, ih);
    this.clouds.resize(Math.ceil(iw / this.quality.cloudDiv), Math.ceil(ih / this.quality.cloudDiv));
    this.grade.resize(iw, ih, w, h);
    this.res.value.set(iw, ih);
    (this.stars.material as THREE.ShaderMaterial).uniforms.uDot.value = Math.max(1.6, ih / 520);
  }

  starGain(gain: number, moon: number): void {
    (this.stars.material as THREE.ShaderMaterial).uniforms.uGain.value = gain;
    this.skyU.uMoonLit.value = moon;
  }

  /** Cloud in front of each pixel; alpha is how much shows through. For marks that clouds should hide. */
  get cloudMap(): THREE.IUniform { return this.skyU.uCloud; }

  get renderHeight(): number { return this.hdr.height; }

  setHeavens(h: Heavens): void {
    this.sun.value.copy(h.sun);
    this.moon.value.copy(h.moon);
    this.sunAlt = (Math.asin(h.sun.y) * 180) / Math.PI;
    const s = (this.stars.material as THREE.ShaderMaterial).uniforms;
    s.uSpin.value.copy(h.stars);
    const star = this.stars.geometry.getAttribute('star') as THREE.BufferAttribute | undefined;
    if (star) {
      const v = h.venus.clone().applyMatrix3(h.stars.clone().transpose());
      // The star table packs magnitude from -2 up, so Venus (about -4.5) is drawn at -2: bright, but less than it was.
      star.setXYZW(star.count - 1, v.x, v.y, v.z, 0.3);
      star.needsUpdate = true;
    }
  }

  /** Scene position (m, relative to the camera's ground point) of a point given in chart km. */
  place(xKm: number, yKm: number, h = 0, out = new THREE.Vector3()): THREE.Vector3 {
    const gx = (xKm - this.origin.value.x) * 1000;
    const gz = -(yKm - this.origin.value.y) * 1000;
    const a = Math.hypot(gx, gz) / (EARTH_KM * 1000);
    const k = a < 1e-4 ? 1 : Math.sin(a) / a;
    return out.set(gx * k * (1 + h / (EARTH_KM * 1000)), h * Math.cos(a) - 2 * EARTH_KM * 1000 * Math.sin(a / 2) ** 2, gz * k);
  }

  /** The chart position (km) under a point of the screen, or null for the sky. Screen runs -1..1. */
  pick(nx: number, ny: number): [number, number] | null {
    const c = this.camera;
    const d = new THREE.Vector3(nx, ny, 0.5).unproject(c).sub(c.position).normalize();
    const R = EARTH_KM * 1000;
    const r = R + c.position.y;
    const disc = r * r * (d.y * d.y - 1) + R * R;
    if (d.y >= 0 || disc < 0) return null;
    const t = -r * d.y - Math.sqrt(disc);
    const flat = t * Math.hypot(d.x, d.z);
    const arc = R * Math.asin(Math.min(1, flat / R));
    const az = Math.atan2(d.x, -d.z);
    return [this.origin.value.x + (arc * Math.sin(az)) / 1000, this.origin.value.y + (arc * Math.cos(az)) / 1000];
  }

  /** Where a chart position lands on the page, in CSS pixels, or null if it is out of sight. */
  toScreen(xKm: number, yKm: number): { x: number; y: number } | null {
    const p = this.place(xKm, yKm).project(this.camera);
    if (p.z > 1 || Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05) return null;
    const el = this.renderer.domElement;
    return { x: (p.x * 0.5 + 0.5) * el.clientWidth, y: (0.5 - p.y * 0.5) * el.clientHeight };
  }

  /** Points the camera. Call before anything that needs `place`. */
  look(v: View): void {
    const c = this.camera;
    this.origin.value.set(v.x, v.y);
    c.position.set(0, v.alt, 0);
    c.rotation.set(v.pitch, -v.heading, v.roll, 'YXZ');
    c.aspect = this.size[0] / this.size[1];
    // Keep the framing on tall screens: never let the horizontal view get narrower than the design allows.
    const wide = 2 * Math.atan(Math.tan((v.fov * Math.PI) / 360) * Math.min(1.9, Math.max(1, 1.15 / c.aspect)));
    c.fov = (wide * 180) / Math.PI;
    c.near = Math.max(0.12, v.alt * 0.02);
    c.far = 3e6 + v.alt * 20;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    this.eye.value.copy(c.position);
  }

  /** Draws everything once from near and far, so no shader is compiled in the middle of the story. */
  warm(v: View): void {
    const hidden: THREE.Object3D[] = [];
    this.marks.traverse((o) => { if (!o.visible) { o.visible = true; hidden.push(o); } });
    const { fade } = this;
    this.fade = 0;
    if (this.boat) this.inset = { ...this.boat.can, x: 0, y: 0, w: 0.1, h: 0.1 };
    for (const alt of [2, 600, 60_000]) {
      const w = { ...v, alt, pitch: alt > 1000 ? -0.6 : v.pitch };
      this.look(w);
      this.render(w, 0);
      this.frame = 0;
    }
    this.fade = fade;
    this.inset = null;
    for (const o of hidden) o.visible = false;
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); // wait for the graphics card
  }

  render(v: View, time: number): void {
    const r = this.renderer;
    const altKm = v.alt / 1000;
    this.frame++;
    const time_ = this.timer;
    time_.run('air', () => {
      this.atmo.camera.update(r, altKm, this.sun.value.y);
      this.atmo.sea.update(r, 0.002, this.sun.value.y);
    });
    const cu = this.clouds.uniforms;
    const [cx, cy] = [23.0 + time * 0.004, 7.0];
    cu.uCloudAt.value.set(v.x + cx, -v.y + cy);
    cu.uClear.value.set(this.gap.x + cx, -this.gap.y + cy, this.gap.inner, this.gap.outer);
    if (this.frame % 6 === 1) time_.run('env', () => this.env.update(r));
    if (v.alt < 30_000) time_.run('waves', () => this.ocean.update(r, time));

    const c = this.camera;
    const viewRot = new THREE.Matrix4().extractRotation(c.matrixWorld);
    const ray = new THREE.Matrix4().multiplyMatrices(viewRot, c.projectionMatrixInverse);
    const vp = new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    const move = new THREE.Vector2();
    if (!Number.isNaN(this.lastOrigin.x)) move.set((v.x - this.lastOrigin.x) * 1000, -(v.y - this.lastOrigin.y) * 1000);
    this.lastOrigin.copy(this.origin.value);
    time_.run('clouds', () => this.clouds.render(r, altKm, ray, vp, move, this.quality.cloudSteps));
    this.skyU.uCloud.value = this.clouds.texture;
    this.overcast.visible = v.alt > 350;
    this.skyU.uRay.value.copy(ray);
    this.skyU.uPix.value = ((c.fov * Math.PI) / 180 / this.hdr.height) * 0.8;

    const u = this.seaU;
    // Ripples run before the wind at about 0.35 m/s.
    u.uRipple.value.set(this.windTo.x, this.windTo.y).multiplyScalar(((0.35 * time * 5) / this.ocean.patch.w) % 1000);
    for (let i = 0; i < 4; i++) {
      const L = this.ocean.patch.getComponent(i) / 1000;
      u[`uDisp${i}`].value = this.ocean.disp[i];
      u[`uSlope${i}`].value = this.ocean.slope[i];
      const m = (a: number): number => (((a % L) + L) % L) / L;
      u[`uTile${i}`].value.set(m(v.x), m(-v.y));
    }
    const horizon = dipAngle(altKm) * EARTH_KM * 1000;
    const inner = Math.max(0.25, v.alt * 0.12);
    // Low down, spend all triangles in front of the camera. High up, cover the whole circle.
    const down = THREE.MathUtils.smoothstep(-v.pitch, 0.35, 1.0);
    const half = THREE.MathUtils.lerp(((c.fov * c.aspect) / 2) * (Math.PI / 180) + 0.35, Math.PI, down);
    u.uFan.value.set(v.heading - Math.PI / 2, Math.min(Math.PI, half), inner, Math.log((horizon * 1.02 + 6000) / inner));
    u.uFlat.value = 1 - THREE.MathUtils.smoothstep(v.alt, 8_000, 25_000);
    u.uFlatF.value = v.alt < 30_000 ? 1 : 0;

    if (this.boat) {
      this.boat.haloPx.value = (this.hdr.height / 2) * c.projectionMatrix.elements[5];
      this.boat.haloLeast.value = 20 * (this.hdr.height / 1080);
      const at = this.place(this.boat.x, this.boat.y);
      this.boat.group.visible = at.distanceTo(c.position) < 2500; // under two pixels long beyond that
      if (this.boat.group.visible) {
        u.uToBoat.value.copy(this.boat.place(at)).invert();
        const b = this.boat;
        time_.run('shadow', () => b.renderShadow(r, this.sun.value.y > -0.02 ? this.sun.value : new THREE.Vector3(0, 1, 0.01).normalize()));
      } else u.uToBoat.value.makeTranslation(0, 1e6, 0);
    }

    let picture = this.quality.msaa && !(this.boat && !this.boat.group.visible) ? this.hdr : this.flat;
    time_.run('scene', () => {
      r.setRenderTarget(picture);
      r.clear(true, true, false);
      r.render(this.scene, c);
    });
    if (this.marks.children.some((m) => m.visible)) {
      time_.run('marks', () => {
        if (picture === this.hdr) {
          this.copy.u.uSrc.value = this.hdr.texture;
          this.copy.render(r, this.flat);
          picture = this.flat;
        }
        r.setRenderTarget(picture);
        r.render(this.marks, c);
      });
    }
    if (this.inset && picture === this.flat) {
      const [i, W, H] = [this.inset, picture.width, picture.height];
      for (const b of [picture.viewport, picture.scissor]) b.set(i.x * W, i.y * H, i.w * W, i.h * H);
      picture.scissorTest = true;
      r.setRenderTarget(picture);
      r.clear(false, true, false);
      r.render(i.scene, i.camera);
      for (const b of [picture.viewport, picture.scissor]) b.set(0, 0, W, H);
      picture.scissorTest = false;
    }
    time_.run('grade', () => this.grade.render(r, picture.texture, this.exposure, time, this.fade));
  }
}
