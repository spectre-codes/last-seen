#!/usr/bin/env python3
"""Photographed skies for the shots at sea level. All from Poly Haven, licence CC0.

Keeps the half above the horizon, evens out the brightness (the page sets it from the height of the Sun), and
notes where the Sun stands in the picture so that the page can turn it to the Sun's real bearing.
Run from the repo root: python3 scripts/build_skies.py
Writes public/sky/<name>.webp and src/data/skies.json.
"""
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SKIES = {"low": "kloppenheim_06_puresky", "dusk": "evening_road_01_puresky", "day": "kloofendal_48d_partly_cloudy_puresky"}
CEILING = 10.0   # brightest value kept, in units of the sky's mean
GAMMA = 2.6


def read_hdr(b: bytes) -> np.ndarray:
    head, rest = b.split(b"\n\n", 1)
    size, rest = rest.split(b"\n", 1)
    _, h, _, w = size.split()
    h, w = int(h), int(w)
    d = np.frombuffer(rest, dtype=np.uint8)
    out = np.empty((h, 4, w), dtype=np.uint8)
    i = 0
    for y in range(h):
        assert d[i] == 2 and d[i + 1] == 2, "not a run-length picture"
        i += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(d[i])
                if n > 128:
                    out[y, c, x:x + n - 128] = d[i + 1]
                    x += n - 128
                    i += 2
                else:
                    out[y, c, x:x + n] = d[i + 1:i + 1 + n]
                    x += n
                    i += n + 1
    e = np.ldexp(1.0, out[:, 3].astype(np.int32) - 136).astype(np.float32)
    return np.stack([out[:, k] * e for k in range(3)], axis=2)


def plain_horizon(pic: np.ndarray) -> np.ndarray:
    """The lowest 2.6 degrees, widened sideways: a chimney's smoke on land has no place on the open sea."""
    h, w, _ = pic.shape
    rows = int(h / 90 * 2.6)
    low = pic[-rows:]
    wide = np.concatenate([low[:, -160:], low, low[:, :160]], axis=1)
    med = np.median(np.stack([wide[:, 160 + s: 160 + s + w] for s in range(-150, 151, 15)]), axis=0)
    k = np.hanning(121); k /= k.sum()
    pad = np.concatenate([med[:, -60:], med, med[:, :60]], axis=1)
    soft = np.stack([np.stack([np.convolve(r[:, c], k, "valid") for c in range(3)], axis=1) for r in pad])
    a = np.clip((np.arange(rows) + 1) / (rows * 0.35), 0, 1)[:, None, None]
    pic = pic.copy()
    pic[-rows:] = low * (1 - a) + soft * a
    return pic


def main() -> None:
    out = ROOT / "public/sky"
    out.mkdir(parents=True, exist_ok=True)

    def get(n: str) -> bytes:
        req = urllib.request.Request(f"https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/{n}_4k.hdr", headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=300) as r:
            return r.read()

    with ThreadPoolExecutor(3) as ex:
        files = dict(zip(SKIES, ex.map(get, SKIES.values())))
    meta = {}
    for k, b in files.items():
        full = read_hdr(b)
        h, w, _ = full.shape
        y = full @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
        r, c = np.unravel_index(np.argmax(y), y.shape)
        up = full[: h // 2]
        el = (0.5 - (np.arange(h // 2) + 0.5) / h) * np.pi
        weight = (np.cos(el) * np.sin(el))[:, None]
        lum = np.minimum(y[: h // 2], np.percentile(y[: h // 2], 99))
        mean = float((lum * weight).sum() / (weight.sum() * w))
        pic = np.clip(up / mean / CEILING, 0, 1) ** (1 / GAMMA)
        pic = plain_horizon(pic)
        noise = np.random.default_rng(1).uniform(-0.5, 0.5, pic.shape)
        Image.fromarray(np.clip(pic * 255 + 0.5 + noise * 0.8, 0, 255).astype(np.uint8)).save(out / f"{k}.webp", quality=86, method=6)
        meta[k] = {"from": SKIES[k], "sunAt": round((c + 0.5) / w, 4), "sunAlt": round((0.5 - (r + 0.5) / h) * 180, 1)}
        print(k, meta[k], "mean", round(mean, 4), (out / f"{k}.webp").stat().st_size, "bytes")
    (ROOT / "src/data/skies.json").write_text(json.dumps({"ceiling": CEILING, "gamma": GAMMA, "skies": meta}, indent=1) + "\n")


if __name__ == "__main__":
    main()
