import type { Pt } from '../model/track.ts';
import type { View } from './world.ts';

const RAD = Math.PI / 180;

/**
 * A camera that sees `at` (km) with `wide` km across the picture, looking `down` degrees below level.
 * `side` moves the point sideways by that share of the width, `raise` tilts the picture up by degrees.
 */
export function viewOver(at: readonly [number, number], wide: number, heading: number, down: number, fov: number, aspect: number, side = 0, raise = 0): View {
  const far = wide / (2 * Math.tan((fov * RAD) / 2) * aspect);
  const d = far * Math.cos(down * RAD);
  const s = side * wide;
  return {
    x: at[0] - Math.sin(heading) * d - Math.cos(heading) * s, y: at[1] - Math.cos(heading) * d + Math.sin(heading) * s,
    alt: far * Math.sin(down * RAD) * 1000, heading, pitch: (raise - down) * RAD, roll: 0, fov,
  };
}

/** What a picture from above frames: a point (km) at `side` widths right of the middle, `wide` km across. */
export interface Frame { at: Pt; wide: number; turn: number; down: number; side: number }
export const toView = (f: Frame, aspect: number): View => viewOver(f.at, f.wide, f.turn, f.down, 28, Math.max(0.62, aspect), f.side);
/** Where places are on the page. The live sea is one, the plain 2D map of a browser without WebGL is the other. */
export interface Eye {
  readonly aspect: number;
  /** In CSS pixels, or null if it is out of sight. */
  toScreen(xKm: number, yKm: number): { x: number; y: number } | null;
}
