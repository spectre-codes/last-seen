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
// Height of the top plank along the boat (tools/make_boat.py, sheer).
float rail(float z) { float t = clamp((z + 3.3) / 6.9, 0.0, 1.0); return 0.60 + 0.60 * pow(max(0.0, (t - 0.32) / 0.68), 2.1) + 0.13 * pow(max(0.0, (0.32 - t) / 0.32), 2.0); }
// Cut inside the wood, not at its face, and only as wide as the boat is at that height: a stern lifted clear of the
// water must show water under it, not a hole.
// Ahead of the stem there is no wood at that height, and so no hole.
bool insideHull(vec3 b) { float k = skin(b); return abs(b.x) < 1.3 && b.y > ${f(h.ylo)} && k > -0.03 && k + abs(b.x) > 0.02; }
// Foam round the hull and behind it.
float wake(vec3 b, float speed, float slap) {
  if (abs(b.x) > 45.0 || b.z > 7.0 || b.z < -170.0) return 0.0;
  // Measured from the wood at the height the water really has here, so a raised stern leaves no slab of foam below it.
  float ds = -skin(vec3(b.x, clamp(b.y, -0.40, 0.5), clamp(b.z, -3.28, 3.5)));
  float ends = max(0.0, max(b.z - 3.5, -3.28 - b.z));
  // A slap throws foam out from the bow and along the side; it draws back in as the water settles.
  float fore = smoothstep(-2.5, 2.6, b.z);
  float reach = 0.30 + 0.35 * speed + slap * (0.35 + 1.0 * fore);
  float hull = smoothstep(reach, 0.0, length(vec2(max(ds, 0.0), ends * 2.0))) * (0.74 + 0.25 * speed + 0.35 * slap * fore);
  float back = max(0.0, -3.0 - b.z);
  float churn = back > 0.0 ? exp(-back / (3.0 + 48.0 * speed)) * smoothstep(0.62 + back * 0.03, 0.12 + back * 0.004, abs(b.x)) * speed : 0.0;
  float bow = 3.0 - b.z;
  float ridge = bow > 0.0 ? smoothstep(0.22 + 0.035 * bow, 0.0, abs(abs(b.x) - 0.42 - 0.30 * bow)) * exp(-bow / 7.0) * speed * 0.75 : 0.0;
  return clamp(max(max(hull, churn), ridge), 0.0, 1.0);
}
// How much of the lamp reaches the water at b: the sides of the boat stand in the way.
float lampShade(vec3 b, vec3 lamp) {
  float open_ = 1.0;
  for (int i = 1; i <= 6; i++) {
    vec3 p = mix(b, lamp, float(i) / 7.0);
    if (p.z < -3.28 || p.z > 3.5) continue;
    float wood = skin(vec3(p.x, clamp(p.y, -0.40, 0.75), p.z));
    open_ = min(open_, 1.0 - smoothstep(-0.10, 0.14, wood) * smoothstep(0.95, 0.60, p.y));
  }
  return open_;
}`;
