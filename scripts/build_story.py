#!/usr/bin/env python3
"""Builds src/data/story-<buoy>.json for the opening scene.

The drift inputs are copied from data/real_buoy_dataset_2026.json. Two things are fetched:
the NOAA fixes between start and end, and the sea state at the place the scene shows.
Run from the repo root: python3 scripts/build_story.py 5501724
"""
import csv
import io
import json
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# The same NOAA observations from two of its servers. The last keeps 90 days and has fewer fixes per day.
ERDDAP = ["https://erddap.aoml.noaa.gov/gdp/erddap/tabledap/OSMC_RealTime.csv",
          "https://osmc.noaa.gov/erddap/tabledap/OSMC_flattened.csv",
          "https://osmc.noaa.gov/erddap/tabledap/OSMC_30day.csv"]
MARINE = "https://marine-api.open-meteo.com/v1/marine"
WIND = "https://archive-api.open-meteo.com/v1/archive"


def get(url: str) -> str:
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read().decode()


def fixes_of(q: str) -> list[list[str]]:
    for server in ERDDAP:
        try:
            with urllib.request.urlopen(server + urllib.parse.quote(q, safe="?&=,:"), timeout=45 if "flattened" in server else 8) as r:
                return list(csv.reader(io.StringIO(r.read().decode())))[2:]
        except OSError as e:
            print("no answer from", server.split("/")[2], e)
    raise SystemExit("no NOAA server answered")


def main(pid: str) -> None:
    data = json.loads((ROOT / "data/real_buoy_dataset_2026.json").read_text())
    c = next(x for x in data["test"] if x["platform_code"] == pid)
    q = f'?platform_code,time,latitude,longitude&platform_code="{pid}"&time>={c["t_start"]}&time<={c["t_end"]}'
    rows = fixes_of(q)
    fixes = sorted({(r[1], float(r[2]), float(r[3])) for r in rows})
    assert (fixes[0][1], fixes[0][2]) == (c["lat0"], c["lon0"]), "start fix differs from the dataset"
    assert (fixes[-1][1], fixes[-1][2]) == (c["lat_true"], c["lon_true"]), "end fix differs from the dataset"

    # Both searches play on the morning after the 24 hours ended: the next local solar 06:00.
    end = datetime.fromisoformat(c["t_end"].replace("Z", "+00:00"))
    solar = end + timedelta(hours=c["lon0"] / 15)
    morning = end + timedelta(hours=(6 - (solar.hour + solar.minute / 60)) % 24)
    hour = morning.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:00")
    day = hour[:10]
    at = f"latitude={c['lat0']}&longitude={c['lon0']}&start_date={day}&end_date={day}"
    wave_vars = ["wave_height", "wave_direction", "wave_period", "wind_wave_height", "wind_wave_direction",
                 "wind_wave_period", "swell_wave_height", "swell_wave_direction", "swell_wave_period"]
    m = json.loads(get(f"{MARINE}?{at}&hourly={','.join(wave_vars)}"))["hourly"]
    w = json.loads(get(f"{WIND}?{at}&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=ms"))["hourly"]
    i = m["time"].index(hour)
    sea = {"time": hour + "Z", **{k: m[k][i] for k in wave_vars},
           "wind_speed_ms": w["wind_speed_10m"][i], "wind_direction": w["wind_direction_10m"][i]}
    keep = ["platform_code", "basin", "day", "t_start", "t_end", "dt_fcst_h", "lat0", "lon0", "lat_true", "lon_true",
            "hours_utc", "marine_stencil", "coastal_stencil_nulls"]
    out = {"case": {k: c[k] for k in keep}, "fixes": [list(f) for f in fixes], "sea": sea}
    path = ROOT / f"src/data/story-{pid}.json"
    path.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(path.relative_to(ROOT), path.stat().st_size, "bytes,", len(fixes), "fixes,", sea)


if __name__ == "__main__":
    main(sys.argv[1])
