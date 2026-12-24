// What the sea shader knows about the boat: where its skin is (so no sea shows inside) and its wake.
// Boat axes: +z bow, +y up, +x port, origin on the waterline amidships. Metres.
import meta from '../data/boat.json';

const h = meta.hull;
const f = (n: number): string => n.toFixed(4);

export const HULL_GLSL = /* glsl */ `
uniform sampler2D uHull;
float skin(vec3 b) {
  vec2 uv = vec2((b.z - ${f(h.z0)}) / ${f(h.length)} * ${f(h.zn - 1)} + 0.5, (b.y - ${f(h.ylo)}) / ${f(h.yhi - h.ylo)} * ${f(h.yn - 1)} + 0.5) / vec2(${f(h.zn)}, ${f(h.yn)});
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0) return -1.0;
  return texture(uHull, vec2(uv.x, max(uv.y, 0.0))).r * ${f(h.max)} - abs(b.x);
}
bool insideHull(vec3 b) { return abs(b.x) < 1.3 && b.y > -1.2 && skin(vec3(b.x, max(b.y, -0.05), b.z)) > -0.03; } // cut inside the wood, not at its face
// Foam round the hull and behind it.
float wake(vec3 b, float speed) {
  if (abs(b.x) > 45.0 || b.z > 7.0 || b.z < -170.0) return 0.0;
  float ds = -skin(vec3(b.x, 0.03, clamp(b.z, -3.28, 3.5)));
  float ends = max(0.0, max(b.z - 3.5, -3.28 - b.z));
  float hull = smoothstep(0.16 + 0.22 * speed, 0.0, length(vec2(max(ds, 0.0), ends * 2.0))) * (0.40 + 0.35 * speed);
  float back = max(0.0, -3.0 - b.z);
  float churn = back > 0.0 ? exp(-back / (3.0 + 48.0 * speed)) * smoothstep(0.62 + back * 0.03, 0.12 + back * 0.004, abs(b.x)) * speed : 0.0;
  float bow = 3.0 - b.z;
  float ridge = bow > 0.0 ? smoothstep(0.22 + 0.035 * bow, 0.0, abs(abs(b.x) - 0.42 - 0.30 * bow)) * exp(-bow / 7.0) * speed * 0.75 : 0.0;
  return clamp(max(max(hull, churn), ridge), 0.0, 1.0);
}`;
