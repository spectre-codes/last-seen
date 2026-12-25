#!/usr/bin/env python3
"""Compares every pair of neighbouring frames in a film and lists sudden jumps.

Usage: scripts/jumps.py film.mp4 [fps]      Exit code 1 if anything stands out.
A jump is a change much larger than the changes just before and after it. Slow moves, however strong, are not jumps.
Two measures: the mean change of the whole picture, and the strongest change in any 40 x 40 pixel tile
(a label or a line that snaps moves few pixels but moves them a lot).
"""
import subprocess, sys
import numpy as np

W, H, T = 640, 360, 20
film, fps = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 30.0
raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', film, '-vf', f'scale={W}:{H}:flags=area,format=gray', '-f', 'rawvideo', '-'], stdout=subprocess.PIPE, check=True).stdout
f = np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(np.int16)
d = np.abs(np.diff(f, axis=0))
whole = d.mean((1, 2))
tiles = d.reshape(len(d), H // T, T, W // T, T).mean((2, 4))
tile = tiles.max((1, 2))

def spikes(x, floor, ratio):
    out = []
    for i in range(len(x)):
        near = np.r_[x[max(0, i - 6):i], x[i + 1:i + 7]]
        if x[i] > floor and x[i] > ratio * max(np.median(near), floor / ratio): out.append(i)
    return out

found = {i: 'whole picture' for i in spikes(whole, 1.2, 2.5)}
for i in spikes(tile, 14.0, 2.5): found.setdefault(i, 'one place')
print(f'{len(f)} frames, {len(d)} pairs compared. Mean change {whole.mean():.2f}, largest {whole.max():.2f} at {(whole.argmax() + 1) / fps:.2f} s (of 255)')
for i, what in sorted(found.items()):
    r, c = np.unravel_index(tiles[i].argmax(), tiles[i].shape)
    print(f'  {(i + 1) / fps:6.2f} s  {what:13}  picture {whole[i]:5.2f}  strongest tile {tile[i]:5.1f} at {100 * (c + .5) * T / W:.0f}% across, {100 * (r + .5) * T / H:.0f}% down')
print('no jumps' if not found else f'{len(found)} jumps')
sys.exit(bool(found))
