"""Coastlines for the search tool: Natural Earth 1:50m land (public domain) -> public/land.bin.

Usage: python3 scripts/build_land.py ne_50m_land.geojson
Source: https://www.naturalearthdata.com/downloads/50m-physical-vectors/50m-land/
Format: int32 count of rings; then for each ring int32 count of points; then all points as int16 lon, lat in 1/180 degree.
Outer rings only: the few holes are lakes and inland seas, where there is no ocean data anyway.
"""
import json
import struct
import sys
from pathlib import Path

rings = []
for f in json.load(open(sys.argv[1], encoding="utf-8"))["features"]:
    g = f["geometry"]
    for poly in [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]:
        out = []
        for lon, lat in poly[0]:
            p = (round(max(-180, min(180, lon)) * 180), round(lat * 180))
            if not out or out[-1] != p:
                out.append(p)
        if len(out) >= 4:
            rings.append(out)
rings.sort(key=len, reverse=True)
b = struct.pack("<i", len(rings)) + b"".join(struct.pack("<i", len(r)) for r in rings)
b += b"".join(struct.pack("<hh", *p) for r in rings for p in r)
out = Path(__file__).resolve().parent.parent / "public" / "land.bin"
out.write_bytes(b)
print(len(rings), "rings,", sum(map(len, rings)), "points,", len(b), "bytes")
