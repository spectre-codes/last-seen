#!/usr/bin/env python3
"""Packs the Yale Bright Star Catalogue (CDS V/50, public domain) into public/stars.bin.

Each star is four little-endian int16: right ascension, declination, visual magnitude x 1000, B-V x 1000.
"""
import gzip
import math
import struct
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
raw = urllib.request.urlopen("http://tdc-www.harvard.edu/catalogs/ybsc5.gz", timeout=60).read()
out = []
for ln in gzip.decompress(raw).decode("latin-1").splitlines():
    try:
        ra = (int(ln[75:77]) + int(ln[77:79]) / 60 + float(ln[79:83]) / 3600) * 15
        dec = (int(ln[84:86]) + int(ln[86:88]) / 60 + int(ln[88:90]) / 3600) * (-1 if ln[83] == "-" else 1)
        mag = float(ln[102:107])
    except ValueError:
        continue
    bv = float(ln[109:114]) if ln[109:114].strip() else 0.6
    if mag <= 6.0:
        out.append((mag, ra, dec, bv))
out.sort()
(ROOT / "public").mkdir(exist_ok=True)
with (ROOT / "public/stars.bin").open("wb") as f:
    for mag, ra, dec, bv in out:
        f.write(struct.pack("<4h", round((ra - 180) / 180 * 32767), round(dec / 90 * 32767), round(mag * 1000), round(bv * 1000)))
print(len(out), "stars; brightest", out[0])
