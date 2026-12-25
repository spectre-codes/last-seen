// Photographed skies for the shots at sea level (scripts/build_skies.py). The page turns each picture so that its Sun
// stands at the Sun's real bearing, and sets its brightness from the height of the real Sun. Mornings use the same
// pictures the other way round.
import * as THREE from 'three';
import meta from '../data/skies.json';
import { uni, type Uniforms } from './pass.ts';

export type SkyName = keyof typeof meta.skies;
export const SKY_NAMES = Object.keys(meta.skies) as SkyName[];

/** uPhoto: share of the picture against the computed sky, mix of the two pictures, brightness of each. */
export const PHOTO_GLSL = /* glsl */ `
uniform sampler2D uPhotoA, uPhotoB; uniform vec4 uPhoto; uniform vec4 uPhotoTurn;
vec3 photoOne(sampler2D s, vec3 d, vec2 turn, float lod) {
  vec2 uv = vec2(turn.x + turn.y * atan(d.x, -d.z) * 0.15915494, clamp(asin(clamp(d.y, 0.0, 1.0)) * 0.63661977, 0.002, 0.998));
  return pow(textureLod(s, uv, lod).rgb, vec3(${meta.gamma.toFixed(2)})) * ${meta.ceiling.toFixed(1)};
}
vec3 photoSky(vec3 d, float lod) {
  vec3 c = vec3(0.0);
  if (uPhoto.y < 1.0) c += (1.0 - uPhoto.y) * uPhoto.z * photoOne(uPhotoA, d, uPhotoTurn.xy, lod);
  if (uPhoto.y > 0.0) c += uPhoto.y * uPhoto.w * photoOne(uPhotoB, d, uPhotoTurn.zw, lod);
  return c;
}`;

export class PhotoSky {
  readonly u: Uniforms;

  constructor(private readonly pics: Record<SkyName, THREE.Texture>) {
    for (const t of Object.values(pics)) {
      t.colorSpace = THREE.NoColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
    }
    this.u = { uPhotoA: uni(pics.low), uPhotoB: uni(pics.dusk), uPhoto: uni(new THREE.Vector4()), uPhotoTurn: uni(new THREE.Vector4()) };
  }

  /** `sunAz` radians; `morning` mirrors the pictures; `drift` turns them slowly, as wind would. */
  set(on: number, a: SkyName, b: SkyName, mix: number, gainA: number, gainB: number, sunAz: number, morning: boolean, drift = 0): void {
    const k = morning ? -1 : 1;
    const turn = (n: SkyName): number => meta.skies[n].sunAt - (k * sunAz) / (2 * Math.PI) + drift;
    this.u.uPhotoA.value = this.pics[a];
    this.u.uPhotoB.value = this.pics[b];
    this.u.uPhoto.value.set(on, mix, gainA, gainB);
    this.u.uPhotoTurn.value.set(turn(a), k, turn(b), k);
  }
}
