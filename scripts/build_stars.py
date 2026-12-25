#!/usr/bin/env python3
"""Packs the naked-eye stars of the HYG database v4.4 (David Nash, CC BY-SA 4.0) into public/stars.bin.

Each star is four little-endian int16: right ascension, declination, visual magnitude x 1000, B-V x 1000.
https://codeberg.org/astronexus/hyg
"""
import csv
import gzip
import io
import struct
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
URL = "https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz"
req = urllib.request.Request(URL, headers={"User-Agent": "last-seen-build/1.0"})
rows = csv.DictReader(io.TextIOWrapper(gzip.GzipFile(fileobj=io.BytesIO(urllib.request.urlopen(req, timeout=90).read())), "utf-8"))
out = []
for r in rows:
    if r["proper"] == "Sol" or not r["mag"] or float(r["mag"]) > 6.0:
        continue
    out.append((float(r["mag"]), float(r["ra"]) * 15, float(r["dec"]), float(r["ci"] or 0.6)))
out.sort()
with (ROOT / "public/stars.bin").open("wb") as f:
    for mag, ra, dec, bv in out:
        f.write(struct.pack("<4h", round((ra - 180) / 180 * 32767), round(dec / 90 * 32767), round(mag * 1000), round(bv * 1000)))
print(len(out), "stars; brightest", out[0])
