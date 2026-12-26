// The handle of the can. The one in boat.bin was bent from seven straight pieces, and its ends stood on the can with a gap.
// Here it is one round arch that grows out of the shoulder, as on a moulded can.
import * as THREE from 'three';

interface Can { x: number; y: number; z: number; h: number }
/** Half the thickness of the handle, up and to the sides, and how much wider it gets where it meets the can. Metres. */
const [THICK, WIDE, FOOT] = [0.0115, 0.0145, 0.011];
const [ALONG, ROUND] = [72, 20];

/** The arch, from foot to foot, against the middle of the can and its shoulder. */
const ARCH = new THREE.CatmullRomCurve3([[-0.116, -0.030], [-0.116, -0.008], [-0.114, 0.018], [-0.103, 0.041], [-0.080, 0.054], [-0.045, 0.059], [-0.010, 0.059], [0.025, 0.054], [0.048, 0.041], [0.059, 0.018], [0.061, -0.008], [0.061, -0.030]].map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');

/** The can's shape with the old handle taken out and the new one put in. */
export function withHandle(g: THREE.BufferGeometry, can: Can): THREE.BufferGeometry {
  const [p, q, m] = (['position', 'normal', 'mat'] as const).map((n) => g.getAttribute(n));
  const top = can.y + can.h - 0.02;
  const old = (i: number): boolean => Math.abs(p.getZ(i) - can.z) < 0.0135 && p.getX(i) > can.x - 0.135 && p.getX(i) < can.x + 0.078 && p.getY(i) > top - 0.0005;
  const [pos, nor, mat] = [p, q, m].map((a) => Array.from(a.array as Float32Array));
  const idx: number[] = [];
  const from = g.index!;
  for (let i = 0; i < from.count; i += 3) {
    const t = [from.getX(i), from.getX(i + 1), from.getX(i + 2)];
    if (!t.every(old)) idx.push(...t);
  }
  const first = pos.length / 3;
  const side = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= ALONG; i++) {
    const at = ARCH.getPointAt(i / ALONG);
    const out = side.clone().cross(ARCH.getTangentAt(i / ALONG)).normalize();
    const wider = FOOT * Math.exp(-(((at.y + 0.004) / 0.011) ** 2)) * (at.y < 0.05 ? 1 : 0);
    for (let k = 0; k < ROUND; k++) {
      const a = (2 * Math.PI * k) / ROUND;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const v = at.clone().addScaledVector(out, c * (THICK + wider)).addScaledVector(side, s * (WIDE + wider));
      const n = out.clone().multiplyScalar(c / THICK).addScaledVector(side, s / WIDE).normalize();
      pos.push(can.x + v.x, top + v.y, can.z + v.z);
      nor.push(n.x, n.y, n.z);
      mat.push(0);
      if (i < ALONG) {
        const [b, d] = [first + i * ROUND + k, first + i * ROUND + ((k + 1) % ROUND)];
        idx.push(b, d, b + ROUND, d, d + ROUND, b + ROUND);
      }
    }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  o.setAttribute('mat', new THREE.Float32BufferAttribute(mat, 1));
  o.setIndex(idx);
  return o;
}
