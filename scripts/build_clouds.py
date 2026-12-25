#!/usr/bin/env python3
"""Turns NASA's daily satellite pictures of the three places into cloud maps for the page.

Each picture is split by brightness: what is brighter than the sea around it is cloud. Only that is kept, as one
grey picture (how much light the cloud sends back, 0..1). The sea and its glint are ours.
Run from the repo root: python3 scripts/build_clouds.py [indian pacific atlantic]
Writes public/sky/<name>-near.webp, public/sky/<name>-wide.webp and src/data/clouds.json.
"""
import io
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
API = ("https://wvs.earthdata.nasa.gov/api/v1/snapshot?REQUEST=GetSnapshot&CRS=EPSG:4326"
       "&LAYERS=VIIRS_NOAA20_CorrectedReflectance_TrueColor&FORMAT=image/jpeg")
# date, middle of the drift (lat, lon)
PLACES = {
    "indian": ("2026-12-17", -4.2, 58.6),
    "pacific": ("2026-08-15", 5.8, -148.0),
    "atlantic": ("2026-07-15", 40.0, -62.8),
}
SIZE = 2048
BOX = {"near": 4.4, "wide": 14.0}   # degrees


def fetch(date: str, lat: float, lon: float, deg: float) -> np.ndarray:
    h = deg / 2
    url = f"{API}&TIME={date}&BBOX={lat - h:.4f},{lon - h:.4f},{lat + h:.4f},{lon + h:.4f}&WIDTH={SIZE}&HEIGHT={SIZE}"
    with urllib.request.urlopen(url, timeout=120) as r:
        return np.asarray(Image.open(io.BytesIO(r.read())).convert("RGB"), dtype=np.float32) / 255


def soft(a: np.ndarray, s: float) -> np.ndarray:
    k = np.exp(-0.5 * (np.arange(-6, 7) / s) ** 2)
    k /= k.sum()
    p = np.pad(a, 6, mode="edge")
    p = np.apply_along_axis(lambda v: np.convolve(v, k, "valid"), 0, p)
    return np.apply_along_axis(lambda v: np.convolve(v, k, "valid"), 1, p)


def cloud(rgb: np.ndarray, km_px: float) -> np.ndarray:
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    y = lin @ np.array([0.30, 0.55, 0.15], dtype=np.float32)
    # The sea here: the darkest fifth of each 16 km square, smoothed. It follows the Sun's glint, which is not cloud.
    b = max(4, round(16 / km_px))
    n = y.shape[0] // b
    dark = np.percentile(y[: n * b, : n * b].reshape(n, b, n, b).swapaxes(1, 2).reshape(n, n, -1), 20, axis=2)
    dark = np.minimum(dark, 0.10)   # under solid cloud there is no sea to measure
    sea = np.asarray(Image.fromarray(soft(dark, 1.6).astype(np.float32), "F").resize(y.shape[::-1], Image.BICUBIC))
    return np.clip((y - sea - 0.012) / (0.80 - sea), 0, 1)


def main(names: list[str]) -> None:
    out = ROOT / "public/sky"
    out.mkdir(parents=True, exist_ok=True)
    path = ROOT / "src/data/clouds.json"
    meta = json.loads(path.read_text()) if path.exists() else {}
    jobs = [(n, k) for n in names for k in BOX]
    with ThreadPoolExecutor(4) as ex:
        pics = list(ex.map(lambda j: fetch(*PLACES[j[0]], BOX[j[1]]), jobs))
    for (n, k), rgb in zip(jobs, pics):
        date, lat, lon = PLACES[n]
        c = cloud(rgb, BOX[k] * 111.2 / SIZE)
        # Square root, so that thin cloud keeps its steps in eight bits.
        Image.fromarray((np.sqrt(c) * 255 + 0.5).astype(np.uint8), "L").save(out / f"{n}-{k}.webp", quality=82, method=6)
        meta.setdefault(n, {}).update({"date": date, "lat": lat, "lon": lon, k: BOX[k]})
        print(n, k, "black gaps", f"{(rgb.sum(2) == 0).mean():.3f}", "cloud", f"{(c > 0.1).mean():.2f}", (out / f"{n}-{k}.webp").stat().st_size, "bytes")
    path.write_text(json.dumps(meta, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1:] or list(PLACES))
