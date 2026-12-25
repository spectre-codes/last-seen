// The missing boat's lamp: a storm lantern on a pole that leans out over the side. Built here from simple turned
// shapes, in the boat's own axes (+z bow, +y up, +x port, metres).
import * as THREE from 'three';

/** Top of the pole, where the lantern hangs, and how far below it the flame is. */
export const HOOK = new THREE.Vector3(0.94, 1.36, -0.86);
export const DROP = 0.262;
const FOOT = new THREE.Vector3(0.16, 0.02, -0.02);
/** Materials of the boat's shader. */
const [WOOD, ROPE, METAL, FLAME] = [3, 4, 5, 8];

/** Joins shapes into one mesh with the numbers the boat's shader reads: open to the sky, edge wear, plank, material. */
function join(list: readonly [THREE.BufferGeometry, number][], scale: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], grain: number[] = [], dat: number[] = [], idx: number[] = [];
  list.forEach(([g, mat], n) => {
    const at = pos.length / 3;
    const [p, q, uv] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('uv')];
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i) / scale, p.getY(i) / scale, p.getZ(i) / scale);
      nor.push(q.getX(i), q.getY(i), q.getZ(i));
      grain.push(uv.getY(i) * 1.4, uv.getX(i) * 0.2);
      dat.push(1, 0.4, ((n * 37) % 100) / 100, mat / 16);
    }
    for (let i = 0; i < g.index!.count; i++) idx.push(at + g.index!.getX(i));
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('grain', new THREE.Float32BufferAttribute(grain, 2));
  out.setAttribute('dat', new THREE.Float32BufferAttribute(dat, 4));
  out.setIndex(idx);
  return out;
}

function rod(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides = 10): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return g.translate(...a.clone().add(b).multiplyScalar(0.5).toArray());
}

/** The pole, tied to the side. It does not move against the boat. */
export function pole(scale: number): THREE.BufferGeometry {
  const over = HOOK.clone().add(HOOK.clone().sub(FOOT).normalize().multiplyScalar(0.05));
  const tie = FOOT.clone().lerp(HOOK, 0.60);
  return join([
    [rod(FOOT, over, 0.021, 0.014), WOOD],
    ...[-0.02, 0, 0.02].map((k): [THREE.BufferGeometry, number] => { const d = HOOK.clone().sub(FOOT).normalize(); return [new THREE.TorusGeometry(0.022, 0.007, 8, 18).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d)).translate(...tie.clone().addScaledVector(d, k).toArray()), ROPE]; }),
  ], scale);
}

/** The lantern, hanging from the origin. */
export function lantern(scale: number): THREE.BufferGeometry {
  const turned = (pts: [number, number][], sides = 28): THREE.BufferGeometry => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), sides);
  const wire = (a: [number, number, number], b: [number, number, number], r = 0.0032): [THREE.BufferGeometry, number] => [rod(new THREE.Vector3(...a), new THREE.Vector3(...b), r, r, 6), METAL];
  const f = -DROP;
  return join([
    // Tank and burner, then the chimney's cap.
    [turned([[0.0001, f - 0.105], [0.066, f - 0.105], [0.070, f - 0.098], [0.070, f - 0.066], [0.058, f - 0.056], [0.030, f - 0.050], [0.030, f - 0.036], [0.0001, f - 0.036]]), METAL],
    [turned([[0.030, f + 0.060], [0.046, f + 0.064], [0.046, f + 0.074], [0.032, f + 0.090], [0.028, f + 0.112], [0.036, f + 0.116], [0.018, f + 0.130], [0.0001, f + 0.132]]), METAL],
    // The flame and the lit glass round it.
    [turned([[0.0001, f - 0.034], [0.024, f - 0.030], [0.037, f - 0.004], [0.036, f + 0.028], [0.027, f + 0.058], [0.0001, f + 0.060]]), FLAME],
    // Two tubes up the sides, a cross guard, and the handle.
    ...[-1, 1].flatMap((s) => [wire([s * 0.068, f - 0.080, 0], [s * 0.062, f + 0.060, 0], 0.006), wire([s * 0.062, f + 0.060, 0], [s * 0.034, f + 0.104, 0], 0.006), wire([s * 0.046, f + 0.106, 0], [s * 0.030, -0.034, 0]), wire([s * 0.030, -0.034, 0], [0, -0.006, 0])]),
    [new THREE.TorusGeometry(0.043, 0.0026, 6, 26).rotateX(Math.PI / 2).translate(0, f + 0.012, 0), METAL],
    wire([0, -0.010, 0], [0, 0.010, 0], 0.005),
  ], scale);
}
