#!/usr/bin/env python3
"""Share of pixels darker than 14/255 (brightness = 0.299 R + 0.587 G + 0.114 B) in frames of a film or in pictures.

Usage: scripts/dark.py film.mp4 38 42 46      or      scripts/dark.py a.png b.png
"""
import subprocess, sys
import numpy as np
def look(args):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', *args, '-frames:v', '1', '-vf', 'scale=1280:720:flags=area', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], stdout=subprocess.PIPE, check=True).stdout
    p = np.frombuffer(raw, np.uint8).reshape(-1, 3).astype(float)
    y = p @ [.299, .587, .114]
    return 100 * (y < 14).mean(), np.median(y)
a = sys.argv[1:]
jobs = [(f'{a[0]} at {t} s', ['-ss', t, '-i', a[0]]) for t in a[1:]] if a[0].endswith('.mp4') else [(f, ['-i', f]) for f in a]
res = [(n, *look(j)) for n, j in jobs]
for n, d, m in res: print(f'{d:5.1f}% darker than 14, middle brightness {m:5.1f}   {n}')
print(f'mean {np.mean([r[1] for r in res]):.1f}%')
