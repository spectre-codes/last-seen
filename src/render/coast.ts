// Land seen from above: dark, with a thin pale edge. Input: closed rings in km east / north of the last seen point.
import * as THREE from 'three';
import type { Pt } from '../model/track.ts';
import type { Clear } from './marks.ts';
import { uni } from './pass.ts';
import { SPHERE_GLSL } from './sea.ts';

export class Coast {
  readonly mesh = new THREE.Group();
  private readonly fill: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly edge: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;

  /** `clear`: the places of the words on the page (its shader text and values), which the edge leaves free. */
  constructor(origin: THREE.IUniform<THREE.Vector2>, res: THREE.IUniform<THREE.Vector2>, clear: Clear, clearing: string) {
    const look = (color: THREE.Vector4, line = false): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { uOrigin: origin, uColor: uni(color), uRes: res, ...(line ? clear.u : {}) }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `precision highp float; ${SPHERE_GLSL} uniform vec2 uOrigin;
        void main() { gl_Position = projectionMatrix * viewMatrix * vec4(onEarth(vec2(position.x - uOrigin.x, uOrigin.y - position.y) * 1000.0, 0.0), 1.0); }`,
      fragmentShader: `precision highp float; uniform vec4 uColor; uniform vec2 uRes; layout(location = 0) out vec4 o; ${line ? clearing : ''}
        void main() { o = uColor${line ? ' * clearOf(uRes)' : ''}; }`,
    });
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), look(new THREE.Vector4(0.0035, 0.0058, 0.0072, 0.97)));
    this.edge = new THREE.LineSegments(new THREE.BufferGeometry(), look(new THREE.Vector4(0.03, 0.045, 0.052, 0.3), true));
    this.fill.renderOrder = 2;
    this.edge.renderOrder = 3;
    this.fill.frustumCulled = this.edge.frustumCulled = false;
    this.mesh.add(this.fill, this.edge);
  }

  /** `reach`: where the rings were cut off, km. Edges along that cut are not coast and are left out. */
  set(rings: readonly Pt[][], reach: number): void {
    const [tri, line]: [number[], number[]] = [[], []];
    for (const r of rings) {
      const v = r.map((p) => new THREE.Vector2(...p));
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v, [])) for (const i of [a, b, c]) tri.push(v[i].x, v[i].y, 0);
      v.forEach((p, i) => {
        const q = v[(i + 1) % v.length];
        const cut = (a: number, b: number): boolean => Math.abs(Math.abs(a) - reach) < 0.01 && Math.abs(a - b) < 0.01;
        if (!cut(p.x, q.x) && !cut(p.y, q.y)) line.push(p.x, p.y, 0, q.x, q.y, 0);
      });
    }
    for (const [m, a] of [[this.fill, tri], [this.edge, line]] as const) {
      m.geometry.dispose();
      m.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
      m.visible = a.length > 0;
    }
  }
}
