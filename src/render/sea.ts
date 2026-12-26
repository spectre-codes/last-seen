// The sea surface: a fan of triangles around the point below the camera, fine near the eye and coarse
// at the horizon, bent over a round Earth. From a few km up the view from above (above.ts) takes over.
import * as THREE from 'three';
import { ATMO_GLSL, SKYVIEW_GLSL, SUNLIGHT_GLSL } from './atmosphere.ts';
import { ENV_SIZE, HEMI_GLSL } from './env.ts';
import { BUOY_R } from './buoy.ts';
import { HULL_GLSL } from './hull.ts';
import { PHOTO_GLSL } from './photo.ts';
import { N } from './ocean.ts';
import { uni, type Uniforms } from './pass.ts';

export const SPHERE_GLSL = /* glsl */ `
const float EARTH_M = 6371000.0;
// Lays a ground offset (m, measured along the surface from below the camera) onto the sphere.
vec3 onEarth(vec2 g, float h) {
  float r = length(g);
  float a = r / EARTH_M;
  float k = a < 1e-4 ? 1.0 : sin(a) / a;
  float s = sin(0.5 * a);
  float lift = 1.0 + h / EARTH_M;
  return vec3(g.x * k * lift, h * cos(a) - 2.0 * EARTH_M * s * s, g.y * k * lift);
}`;

const VERT = /* glsl */ `
precision highp float;
${SPHERE_GLSL}
uniform sampler2D uDisp0, uDisp1, uDisp2, uDisp3;
uniform vec4 uPatch, uFan;      // uFan: heading, half width, inner radius, log(outer / inner)
uniform vec2 uTile0, uTile1, uTile2, uTile3;
uniform float uRings, uFlat;
out vec2 vOff; out vec3 vPos; out float vHeight;
void main() {
  float az = uFan.x + position.x * uFan.y;
  float r = position.y <= 0.0 ? 0.0 : uFan.z * exp(uFan.w * position.y);
  vec2 g = r * vec2(cos(az), sin(az));
  float gap = max(r * uFan.w / uRings, 0.02);
  vec4 lod = max(vec4(0.0), log2(gap * ${N.toFixed(1)} / uPatch));
  vec3 d = vec3(0.0);
  if (uFlat > 0.0) {
    d += textureLod(uDisp0, g / uPatch.x + uTile0, lod.x).xyz;
    if (lod.y < 7.0) d += textureLod(uDisp1, g / uPatch.y + uTile1, lod.y).xyz;
    if (lod.z < 7.0) d += textureLod(uDisp2, g / uPatch.z + uTile2, lod.z).xyz;
    if (lod.w < 7.0) d += textureLod(uDisp3, g / uPatch.w + uTile3, lod.w).xyz;
    d *= uFlat;
  }
  vOff = g; vHeight = d.y;
  vPos = onEarth(g + d.xz, d.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
${ATMO_GLSL}${SUNLIGHT_GLSL}${SKYVIEW_GLSL}${HEMI_GLSL}${HULL_GLSL}${PHOTO_GLSL}
uniform sampler2D uSlope0, uSlope1, uSlope2, uSlope3, uDisp1, uDisp2;
uniform sampler2D uSkyLight, uSkyThrough, uEnv, uCover, uBuoyAt;
uniform vec4 uPatch;
uniform vec2 uTile0, uTile1, uTile2, uTile3, uRipple;
uniform vec3 uEye, uMoon, uMoonLight;
uniform float uRough, uCapillary, uCrest, uWake, uSlap, uLamp, uPaint, uBuoyOn; uniform vec3 uLampAt;
uniform mat4 uToBoat;
uniform float uFoam;
// Drawn on the water itself: foam lines (r), water one boat has looked at (g), and another (b). uChartAt: middle from under the eye, m; 1 / size; on.
uniform sampler2D uChart; uniform vec4 uChartAt;
in vec2 vOff; in vec3 vPos; in float vHeight;
layout(location = 0) out vec4 o;

const vec3 LAMP = vec3(1.0, 0.56, 0.21);
float smithL(float c, float s2) { float v = c / sqrt(max(1e-6, 2.0 * s2 * (1.0 - c * c))); return max(0.0, (exp(-v * v) - v * 1.7724539 * (1.0 - tanh(1.2 * v))) / (2.0 * v * 1.7724539)); }

vec3 glitter(vec3 L, vec3 V, vec2 m, vec2 s2) {
  if (L.y < -0.02) return vec3(0.0);
  vec3 H = normalize(L + V);
  if (H.y <= 0.01) return vec3(0.0);
  vec2 z = -H.xz / H.y - m;
  float p = exp(-0.5 * dot(z, z / s2)) / (2.0 * PI * sqrt(s2.x * s2.y));
  float f = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(V, H)), 5.0);
  float zv = max(V.y, 0.02), zl = max(L.y, 0.02);
  float s = 0.5 * (s2.x + s2.y);
  float h2 = H.y * H.y;
  return vec3(f * p / ((1.0 + smithL(zl, s) + smithL(zv, s)) * zv * h2 * h2 * 4.0));
}
// How much of the boat a ray from the water at b (boat axes) meets, and at what height on its side. The ray widens
// with distance, as a reflection in moving water does, so the edges of the mirror image are soft.
vec2 meetsHull(vec3 b, vec3 r) {
  if (abs(b.x) > 6.0 || abs(b.z) > 8.0) return vec2(0.0);
  float t = 0.03, cover = 0.0, y = 0.0, sum = 0.0;
  for (int i = 0; i < 14; i++) {
    vec3 p = b + r * t; float k = min(skin(p), (rail(p.z) - p.y) * 0.8), w = 0.03 + 0.20 * t, c = smoothstep(-w, w * 0.7, k);
    if (c > cover) cover = c;
    y += p.y * c; sum += c;
    if (cover > 0.98 || p.y > 1.5 || t > 4.0) break;
    t += clamp(-k * 0.5, 0.06, 0.42);
  }
  return vec2(cover, y / max(sum, 1e-3));
}
void main() {
  vec3 bp = (uToBoat * vec4(vPos, 1.0)).xyz;
  if (insideHull(bp)) discard;
  vec3 ray = vPos - uEye;
  float dist = length(ray);
  vec3 d = ray / dist;
  vec3 up = normalize(vPos + vec3(0.0, ${(6371000).toFixed(1)}, 0.0));
  vec3 V = -d;

  vec2 m, var; float foam;
  vec4 s0 = texture(uSlope0, vOff / uPatch.x + uTile0), s1 = texture(uSlope1, vOff / uPatch.y + uTile1);
  vec4 s2 = texture(uSlope2, vOff / uPatch.z + uTile2), s3 = texture(uSlope3, vOff / uPatch.w + uTile3);
  m = s0.xy + s1.xy + s2.xy + s3.xy;
  // Close to the eye the finest patch runs out of detail. Ripples a few centimetres long take over there.
  float close_ = exp(-dist / 7.0);
  if (close_ > 0.02) m += close_ * 0.42 * (texture(uSlope3, (vOff / uPatch.w + uTile3) * 5.0 + uRipple).yx * vec2(1.0, -1.0) + 0.7 * texture(uSlope3, (vOff / uPatch.w + uTile3) * 9.0 + uRipple * 1.4).xy);
  // Slopes too small for this pixel become roughness instead of disappearing.
  var = max(vec2(0.0), s0.zw - s0.xy * s0.xy) + max(vec2(0.0), s1.zw - s1.xy * s1.xy)
           + max(vec2(0.0), s2.zw - s2.xy * s2.xy) + max(vec2(0.0), s3.zw - s3.xy * s3.xy) + uCapillary;

  vec3 drawn = vec3(0.0);
  if (uChartAt.w > 0.0) {
    vec2 cu = (vOff + m * 1.6 - uChartAt.xy) * uChartAt.z + 0.5;
    if (all(greaterThan(cu, vec2(0.0))) && all(lessThan(cu, vec2(1.0)))) drawn = texture(uChart, cu).rgb * uChartAt.w;
    // Searched water lies smooth, like the water behind a boat.
    float calm = clamp(drawn.g + drawn.b + 0.7 * drawn.r, 0.0, 1.0);
    m *= 1.0 - 0.72 * calm; var *= 1.0 - 0.72 * calm;
  }

  // The boat's wake: churned water behind, two ridges spreading at the Kelvin angle.
  // Short waves break where a longer one lifts them, so their foam belongs to the upper half of the sea.
  float lifted = smoothstep(-0.25, 0.55, vHeight / uCrest);
  // The long crests only ever thin out into lace; the solid white is the short waves breaking on top of them.
  float big_ = texture(uDisp1, vOff / uPatch.y + uTile1).a, small_ = texture(uDisp2, vOff / uPatch.z + uTile2).a;
  float broken = min(0.92, big_ * 0.42 + small_ * (0.30 + 0.75 * lifted) * (0.55 + 0.9 * big_)) * uFoam;
  float side = wake(bp, uWake, uSlap);
  // Foam is a net of bubbles, not paint: thick where it is fresh, then threads, then holes, then nothing.
  vec2 q = vOff + m * 0.35;
  float coarse = texture(uCover, q / 9.0 + uTile2 * 5.0).a * 0.55 + texture(uCover, q / 2.3 + uTile3 * 3.0).g * 0.45;
  float fine = texture(uCover, q / 0.74 + uTile3 * 9.0).g * 0.6 + texture(uCover, q.yx / 0.31 + uTile3 * 21.0).g * 0.4;
  float net = mix(coarse, fine, 0.55 * exp(-dist / 60.0));
  // Foam that the current has drawn out: loose flecks along a smooth line, never a painted stroke.
  float fleck = smoothstep(0.36, 0.70, texture(uCover, q / 3.1 + uTile3 * 2.0).g * 0.55 + texture(uCover, q.yx / 0.9 + uTile3 * 7.0).g * 0.45);
  foam = max(max(broken, side), drawn.r * (0.50 + 0.44 * fleck));
  foam = foam <= 0.001 ? 0.0 : smoothstep(0.92 - 0.95 * foam, 1.20 - 0.70 * foam, 0.12 + smoothstep(0.28, 0.72, net) * 0.88) * smoothstep(0.0, 0.25, foam);
  var += foam * 0.05;

  // Seen at a low angle, only the slopes that face you are visible.
  float sig = sqrt(0.5 * (var.x + var.y));
  float cv = max(dot(up, V), 0.001);
  float x = sig * sqrt(1.0 - cv * cv) / cv;
  float tilt = sig * 1.2533 * x / (1.2533 + x);
  vec2 toEye = normalize(V.xz + 1e-6);
  vec3 n = normalize(up + vec3(-m.x + toEye.x * tilt, 0.0, -m.y + toEye.y * tilt));
  float nv = max(dot(n, V), 0.01);
  vec3 R = reflect(d, n);
  R.y = abs(R.y) + 0.004;
  float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  vec3 sky = textureLod(uEnv, hemiUv(normalize(R)), clamp(log2(max(sig * 1.1, 0.004) * ${ENV_SIZE.toFixed(1)}), 0.0, 6.0)).rgb;

  float muS = dot(up, uSun);
  vec3 sunE = toSun(RG + 0.002, muS);
  vec3 skyE = PI * textureLod(uEnv, vec2(0.5), 6.0).rgb;
  // Light that went in and came back out: clear tropical blue.
  vec3 water = (sunE * max(muS, 0.0) * 0.9 + skyE) / PI * vec3(0.0030, 0.0260, 0.0560);
  // Low sun shining through the thin top of a wave towards you.
  float through = pow(max(0.0, dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z)))), 3.0);
  float crest = smoothstep(0.1, 1.2, vHeight / uCrest) * (0.35 + 1.3 * clamp(dot(m, m) * 5.0, 0.0, 1.0));
  water += sunE * through * crest * vec3(0.004, 0.017, 0.017) * smoothstep(0.0, 0.25, 1.0 - V.y) * exp(-dist / 900.0 - max(uEye.y, 0.0) / 25.0);
  vec3 lv = uLampAt - vPos; float ld = dot(lv, lv) + 0.2;
  // The boat and the buoy stand in the way of the sky: the water next to them shows them, upside down and broken up.
  vec3 br = mat3(uToBoat) * R;
  vec2 hull = meetsHull(bp, br);
  if (hull.x > 0.0) {
    vec3 paint = uPaint > 0.5 ? (hull.y > 0.42 ? vec3(0.42, 0.40, 0.35) : vec3(0.30, 0.050, 0.028)) : vec3(0.20, 0.21, 0.20);
    vec3 out_ = normalize(vec3(sign(bp.x) * 1.0, 0.15, 0.0));
    vec3 lit = paint * (skyE * 0.34 + LAMP * uLamp * 1.1 / ld) / PI;
    sky = mix(sky, lit, hull.x);
    water *= 1.0 - 0.55 * hull.x;
  }
  // Right against the wood the water sees half as much sky.
  float beside = exp(-max(-skin(vec3(bp.x, clamp(bp.y, -0.35, 0.4), bp.z)), 0.0) * 5.0) * step(abs(bp.z), 3.6) * step(abs(bp.x), 3.0);
  water *= 1.0 - 0.6 * beside;
  if (uBuoyOn > 0.0) {
    vec3 c = texelFetch(uBuoyAt, ivec2(0), 0).xyz, w = vPos - c; float rr = ${BUOY_R.toFixed(4)};
    float b_ = dot(w, normalize(R)), q_ = dot(w, w) - rr * rr, D = b_ * b_ - q_;
    float near = exp(-max(length(w.xz) - rr, 0.0) * 9.0);
    float gap = sqrt(max(dot(w, w) - b_ * b_, 0.0)) - rr, soft_ = 0.012 + 0.16 * max(-b_, 0.0), sees = b_ < 0.0 ? smoothstep(soft_, -soft_ * 0.6, gap) : 0.0;
    if (sees > 0.0) {
      vec3 h = (w + normalize(R) * (-b_ - sqrt(max(D, 0.0)))) / rr;
      vec3 lit = vec3(0.52, 0.50, 0.45) * (skyE * (0.55 + 0.25 * h.y) + sunE * max(dot(h, uSun), 0.0)) / PI;
      sky = mix(sky, lit, sees * smoothstep(-0.25, 0.1, h.y + 0.1));
    }
    water *= 1.0 - 0.55 * near; sky *= 1.0 - 0.25 * near;
  }
  water += (sunE * 0.5 + skyE) / PI * (drawn.g * vec3(0.195, 0.115, 0.012) + drawn.b * vec3(0.004, 0.078, 0.086));
  vec3 col = water * (1.0 - F) + sky * F;
  col += sunE * glitter(uSun, V, m, var + 2e-5) + uMoonLight * glitter(uMoon, V, m, var + 2e-5);
  vec3 lampE = LAMP * uLamp / ld;
  if (uLamp > 0.0 && ld < 60.0) lampE *= lampShade(bp, (uToBoat * vec4(uLampAt, 1.0)).xyz);
  // A small lamp close to the water: bright on the slopes that face it, broken by the ones that do not.
  col += min(lampE * glitter(normalize(lv), V, m, var + 0.004), LAMP * uLamp * 7.0);
  col += lampE * vec3(0.006, 0.010, 0.010) * max(0.0, normalize(lv).y);
  // Starlight: the slopes that lean to the bright horizon stand out from the ones that lean away.
  col += smoothstep(-0.10, -0.20, uSun.y) * vec3(0.55, 0.84, 1.0) * 1.9e-5 * (0.30 + 3.4 * clamp(dot(m, normalize(vec2(d.x, d.z))) + 0.05, 0.0, 0.42)) * (1.0 - 0.6 * hull.x) * (1.0 - 0.5 * beside);
  float facing = 0.62 + 0.38 * clamp(dot(normalize(vec3(-m.x, 0.6, -m.y)), normalize(vec3(uSun.x, max(uSun.y, 0.25), uSun.z))), 0.0, 1.0);
  vec3 white = min(lampE * 0.12, vec3(0.6) * uLamp) + (sunE * (0.25 + max(muS, 0.0)) + skyE) / PI * 0.80 * facing;
  col = mix(col, white * (1.0 + 0.8 * drawn.r), foam * 0.85);

  // Air between the eye and the water.
  float el = asin(clamp(d.y, -1.0, 1.0));
  float eyeR = ${(6371000).toFixed(1)} + max(uEye.y, 0.3);
  float disc = eyeR * eyeR * (d.y * d.y - 1.0) + ${(6371000 ** 2).toExponential(6)};
  float full = disc > 0.0 && d.y < 0.0 ? -eyeR * d.y - sqrt(disc) : sqrt(2.0 * ${(6371000).toFixed(1)} * max(uEye.y, 0.3));
  float part = clamp(dist / max(full, 1.0), 0.0, 1.0);
  vec2 au = skyUv(d, -1.0);
  vec3 air = texture(uSkyLight, au).rgb * part;
  vec3 thr = pow(texture(uSkyThrough, au).rgb, vec3(part));
  if (uPhoto.x > 0.0) {
    // Under a photographed sky the far water fades into that picture's own horizon.
    float haze = 1.0 - exp(-dist / 6500.0);
    vec3 far_ = photoSky(normalize(vec3(d.x, 0.015 * length(d.xz), d.z)), 4.0) * 0.86;
    air = mix(air, far_ * haze, uPhoto.x); thr = mix(thr, vec3(1.0 - haze), uPhoto.x);
  }
  o = vec4(col * thr + air, 1.0);
}`;

export function makeSea(shared: Uniforms, rings: number, sectors: number): { mesh: THREE.Mesh; u: Uniforms } {
  const pos = new Float32Array((rings + 1) * (sectors + 1) * 3);
  const idx = new Uint32Array(rings * sectors * 6);
  let p = 0;
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= sectors; j++) {
    pos[p++] = (2 * j) / sectors - 1;
    pos[p++] = i / rings;
    pos[p++] = 0;
  }
  p = 0;
  for (let i = 0; i < rings; i++) for (let j = 0; j < sectors; j++) {
    const a = i * (sectors + 1) + j;
    const b = a + sectors + 1;
    idx.set([a, a + 1, b, b, a + 1, b + 1], p);
    p += 6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const u: Uniforms = {
    ...shared, uFan: uni(new THREE.Vector4()), uRings: uni(rings), uFlat: uni(1), uRipple: uni(new THREE.Vector2()),
  };
  const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: u, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, u };
}
