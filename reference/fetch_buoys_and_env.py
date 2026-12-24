#!/usr/bin/env python3
"""
Step 1: Fetch real 2026 NOAA OSMC_RealTime drifting buoys and Open-Meteo Marine/Wind data.

Strict anti-leakage protocol:
- 2026 real-time data ONLY (AOML OSMC_RealTime + Open-Meteo Marine & ERA5 Archive Wind).
- ZERO simulated or filled missing data. Every null or dropped buoy is logged with exact reason.
- Completely disjoint buoy IDs (SHA-256 hash split) AND completely disjoint half-years/months:
    Tune days: Jan - May 2026 (2026-01-20, 2026-02-15, 2026-03-15, 2026-04-15, 2026-05-15)
    Test days: Jun - Dec 2026 (2026-06-15, 2026-07-15, 2026-08-15, 2026-09-10, 2026-09-28,
                               2026-10-18, 2026-11-08, 2026-11-28, 2026-12-06, 2026-12-16)
- Each physical platform_code appears AT MOST ONCE in the entire dataset.
- Stuck-buoy filtering uses ONLY movement BEFORE t0 (never during the hidden [t0, t0+24h] window).
"""

import csv
import hashlib
import io
import json
import math
import time
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests

ROOT = Path(__file__).parent
CACHE = ROOT / "cache_2026_full"
CACHE.mkdir(parents=True, exist_ok=True)

OSMC_URL = "https://erddap.aoml.noaa.gov/gdp/erddap/tabledap/OSMC_RealTime.csv"
OM_MARINE_URL = "https://marine-api.open-meteo.com/v1/marine"
OM_WIND_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
OM_WIND_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

# Disjoint half-years & seasons (2026 ONLY):
# Tune = Jan - May 2026 (5 dates), Test = Jun - Dec 2026 (10 dates)
TUNE_DAYS = ["2026-01-20", "2026-02-15", "2026-03-15", "2026-04-15", "2026-05-15"]
TEST_DAYS = [
    "2026-06-15", "2026-07-15", "2026-08-15",
    "2026-09-10", "2026-09-28", "2026-10-18",
    "2026-11-08", "2026-11-28", "2026-12-06", "2026-12-16",
]

# Pre-registered anti-leakage thresholds
MAX_LAT_ABS = 65.0           # Exclude polar/sea-ice regions where marine currents are null/ice-bound
FIX_TOL_H = 2.0              # Must have obs within +/-2h of t0 and t0+24h
PRIOR_TOL_H = 3.0            # Must have obs within +/-3h of t0-24h
MIN_PRIOR_DISP_KM_24H = 1.5  # Stuck buoy threshold based ONLY on [t0-24h, t0] movement
MAX_PRIOR_SPEED_MS = 3.0     # Corrupt GPS / ship-carried threshold based ONLY on [t0-24h, t0]
STENCIL_DEG = 0.35           # ~39 km spatial stencil for RK2 advection & coastal null detection

# Stratified caps (plenty above 150+ test buoys, polite to Open-Meteo rate limits)
TARGET_TUNE_MAX = 90
TARGET_TEST_MAX = 260

SESSION = requests.Session()
SESSION.headers.update({"User-Agent": "LastSeen-Validation/1.0"})


def parse_iso(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(((lon2 - lon1 + 180.0) % 360.0) - 180.0)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def classify_basin(lat: float, lon: float) -> str:
    lon = ((lon + 180.0) % 360.0) - 180.0
    if lat < -40.0:
        return "Southern Ocean"
    if 20.0 <= lon <= 120.0 and lat < 30.0:
        return "Indian Ocean"
    if -70.0 <= lon <= 20.0:
        if lat >= 0.0:
            if -6.0 <= lon <= 37.0 and 30.0 <= lat <= 46.0:
                return "Mediterranean"
            return "North Atlantic"
        return "South Atlantic"
    if -100.0 <= lon < -70.0 and lat >= 10.0:
        if lat > 18.0 or lon > -84.0:
            return "North Atlantic"
    if lat >= 0.0:
        return "North Pacific"
    return "South Pacific"


def split_bucket(platform_code: str) -> str:
    h = int(hashlib.sha256(platform_code.encode("utf-8")).hexdigest()[:8], 16)
    return "tune" if (h % 4 == 0) else "test"


def stable_rank(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def wrap_lon(lon: float) -> float:
    return ((lon + 180.0) % 360.0) - 180.0


def verify_open_meteo_dates():
    """Fail fast if any target 2026 date returns nulls on Open-Meteo Marine or Wind."""
    print("=== Pre-check: Verifying Open-Meteo 2026 coverage across all target dates ===", flush=True)
    for d in TUNE_DAYS + TEST_DAYS:
        r_m = SESSION.get(
            OM_MARINE_URL,
            params={
                "latitude": 30.0, "longitude": -40.0,
                "hourly": "ocean_current_velocity,ocean_current_direction",
                "start_date": d, "end_date": d, "timezone": "UTC",
            },
            timeout=25,
        )
        r_m.raise_for_status()
        mv = r_m.json()["hourly"]["ocean_current_velocity"]
        nn_m = sum(1 for x in mv if x is not None)

        r_w = SESSION.get(
            OM_WIND_ARCHIVE_URL,
            params={
                "latitude": 30.0, "longitude": -40.0,
                "hourly": "wind_speed_10m,wind_direction_10m",
                "wind_speed_unit": "ms",
                "start_date": d, "end_date": d, "timezone": "UTC",
            },
            timeout=25,
        )
        r_w.raise_for_status()
        wv = r_w.json()["hourly"]["wind_speed_10m"]
        nn_w = sum(1 for x in wv if x is not None)
        print(f"  {d}: marine={nn_m}/{len(mv)}, wind_archive={nn_w}/{len(wv)}", flush=True)
        assert nn_m == len(mv) and nn_w == len(wv), f"Nulls on pre-check for {d}!"
        time.sleep(0.2)


def fetch_osmc_window(day_str: str) -> List[Tuple[str, str, float, float]]:
    cpath = CACHE / f"osmc_aoml_{day_str}.json"
    if cpath.exists():
        return json.loads(cpath.read_text(encoding="utf-8"))

    t0 = datetime.fromisoformat(f"{day_str}T00:00:00+00:00")
    slices = [
        ("prev", t0 - timedelta(hours=27), t0 - timedelta(hours=21)),
        ("t0",   t0 - timedelta(hours=2),  t0 + timedelta(hours=2)),
        ("end",  t0 + timedelta(hours=22), t0 + timedelta(hours=26)),
    ]

    rows: List[Tuple[str, str, float, float]] = []
    for label, a, b in slices:
        ta = a.strftime("%Y-%m-%dT%H:%M:%SZ")
        tb = b.strftime("%Y-%m-%dT%H:%M:%SZ")
        url = (
            f"{OSMC_URL}?platform_code,time,latitude,longitude"
            f'&platform_type="DRIFTING BUOYS (GENERIC)"'
            f"&time>={ta}&time<={tb}"
        )
        print(f"  [OSMC AOML] {day_str} {label} ...", flush=True)
        for attempt in range(4):
            try:
                r = SESSION.get(url, timeout=60)
                r.raise_for_status()
                break
            except Exception as exc:
                if attempt == 3:
                    raise
                print(f"    retry {attempt+1}: {exc}", flush=True)
                time.sleep(3.0)

        reader = csv.reader(io.StringIO(r.text))
        header = next(reader, None)
        units = next(reader, None)
        if not header or not units:
            continue
        for rec in reader:
            if len(rec) < 4:
                continue
            pid, ts, lat_s, lon_s = rec[0].strip(), rec[1].strip(), rec[2].strip(), rec[3].strip()
            if not pid or not ts or lat_s in ("", "NaN") or lon_s in ("", "NaN"):
                continue
            try:
                lat, lon = float(lat_s), float(lon_s)
            except ValueError:
                continue
            if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 360.0):
                continue
            if lon > 180.0:
                lon -= 360.0
            rows.append((pid, ts, lat, lon))
        time.sleep(0.25)

    cpath.write_text(json.dumps(rows), encoding="utf-8")
    return rows


def extract_candidates(days: List[str], target_split: str, drop_log: Counter) -> List[dict]:
    per_buoy_candidates: Dict[str, List[dict]] = defaultdict(list)
    seen_buoys_in_split = set()
    # Track per-buoy drop reason if a buoy never passes on any day
    buoy_day_reasons: Dict[str, Counter] = defaultdict(Counter)

    for day_str in days:
        t0_nom = datetime.fromisoformat(f"{day_str}T00:00:00+00:00")
        rows = fetch_osmc_window(day_str)
        by_pid: Dict[str, List[Tuple[datetime, float, float]]] = defaultdict(list)
        for pid, ts, lat, lon in rows:
            if split_bucket(pid) != target_split:
                continue
            by_pid[pid].append((parse_iso(ts), lat, lon))

        for pid, obs in by_pid.items():
            seen_buoys_in_split.add(pid)
            obs.sort(key=lambda x: x[0])

            t0_cands = [o for o in obs if abs((o[0] - t0_nom).total_seconds()) <= FIX_TOL_H * 3600]
            if not t0_cands:
                buoy_day_reasons[pid]["missing_t0_fix"] += 1
                continue
            t_start, lat0, lon0 = min(t0_cands, key=lambda o: abs((o[0] - t0_nom).total_seconds()))

            t_prev_target = t_start - timedelta(hours=24)
            prev_cands = [o for o in obs if abs((o[0] - t_prev_target).total_seconds()) <= PRIOR_TOL_H * 3600]
            if not prev_cands:
                buoy_day_reasons[pid]["missing_prior_fix"] += 1
                continue
            t_prev, lat_prev, lon_prev = min(prev_cands, key=lambda o: abs((o[0] - t_prev_target).total_seconds()))

            t_end_target = t_start + timedelta(hours=24)
            end_cands = [o for o in obs if abs((o[0] - t_end_target).total_seconds()) <= FIX_TOL_H * 3600]
            if not end_cands:
                buoy_day_reasons[pid]["missing_24h_truth_fix"] += 1
                continue
            t_end, lat_true, lon_true = min(end_cands, key=lambda o: abs((o[0] - t_end_target).total_seconds()))

            dt_prior_h = (t_start - t_prev).total_seconds() / 3600.0
            dt_fcst_h = (t_end - t_start).total_seconds() / 3600.0
            if not (20.0 <= dt_prior_h <= 28.0) or not (22.0 <= dt_fcst_h <= 26.0):
                buoy_day_reasons[pid]["bad_dt_interval"] += 1
                continue

            if abs(lat0) > MAX_LAT_ABS:
                buoy_day_reasons[pid]["polar_lat_gt_65"] += 1
                continue

            prior_dist_km = haversine_km(lat_prev, lon_prev, lat0, lon0)
            prior_disp_24h_km = prior_dist_km * (24.0 / dt_prior_h)
            prior_speed_ms = (prior_dist_km * 1000.0) / (dt_prior_h * 3600.0)

            if prior_disp_24h_km < MIN_PRIOR_DISP_KM_24H:
                buoy_day_reasons[pid]["stuck_before_t0_lt_1.5km_day"] += 1
                continue
            if prior_speed_ms > MAX_PRIOR_SPEED_MS:
                buoy_day_reasons[pid]["pre_t0_gps_jump_gt_3ms"] += 1
                continue

            per_buoy_candidates[pid].append({
                "split": target_split,
                "platform_code": pid,
                "day": day_str,
                "basin": classify_basin(lat0, lon0),
                "t_prev": t_prev.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "lat_prev": round(lat_prev, 5),
                "lon_prev": round(lon_prev, 5),
                "t_start": t_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "lat0": round(lat0, 5),
                "lon0": round(lon0, 5),
                "t_end": t_end.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "lat_true": round(lat_true, 5),
                "lon_true": round(lon_true, 5),
                "dt_prior_h": round(dt_prior_h, 3),
                "dt_fcst_h": round(dt_fcst_h, 3),
                "prior_disp_24h_km": round(prior_disp_24h_km, 3),
            })

    # Log exact unique-buoy drop reasons (for buoys that passed on 0 days)
    for pid in seen_buoys_in_split:
        if pid not in per_buoy_candidates:
            # Primary drop reason = most frequent failure reason for that buoy
            top_reason = buoy_day_reasons[pid].most_common(1)[0][0]
            drop_log[f"{target_split}:dropped_unique_buoy:{top_reason}"] += 1

    unique_cases: List[dict] = []
    for pid, cands in per_buoy_candidates.items():
        cands.sort(key=lambda c: stable_rank(f"{pid}:{c['day']}"))
        unique_cases.append(cands[0])

    drop_log[f"{target_split}:total_unique_buoys_seen"] = len(seen_buoys_in_split)
    drop_log[f"{target_split}:unique_buoys_passing_pre_t0"] = len(unique_cases)
    return unique_cases


def stratified_select(cases: List[dict], max_n: int) -> List[dict]:
    if len(cases) <= max_n:
        return sorted(cases, key=lambda c: (c["day"], c["platform_code"]))

    buckets: Dict[Tuple[str, str], List[dict]] = defaultdict(list)
    for c in cases:
        buckets[(c["basin"], c["day"])].append(c)
    for k in buckets:
        buckets[k].sort(key=lambda c: stable_rank(f"{c['platform_code']}:{c['day']}"))

    keys = sorted(buckets.keys())
    selected: List[dict] = []
    idx = 0
    while len(selected) < max_n:
        added = False
        for k in keys:
            if idx < len(buckets[k]):
                selected.append(buckets[k][idx])
                added = True
                if len(selected) >= max_n:
                    break
        if not added:
            break
        idx += 1
    return sorted(selected, key=lambda c: (c["day"], c["platform_code"]))


def fetch_open_meteo_batch(
    url: str,
    lats: List[float],
    lons: List[float],
    start_date: str,
    end_date: str,
    hourly: str,
    extra_params: Optional[dict] = None,
) -> List[dict]:
    params = {
        "latitude": ",".join(f"{x:.4f}" for x in lats),
        "longitude": ",".join(f"{x:.4f}" for x in lons),
        "hourly": hourly,
        "start_date": start_date,
        "end_date": end_date,
        "timezone": "UTC",
    }
    if extra_params:
        params.update(extra_params)

    for attempt in range(6):
        r = SESSION.get(url, params=params, timeout=45)
        if r.status_code == 429:
            wait = 10.0 * (attempt + 1)
            print(f"    [429 rate limit] sleeping {wait}s ...", flush=True)
            time.sleep(wait)
            continue
        r.raise_for_status()
        data = r.json()
        return data if isinstance(data, list) else [data]
    raise RuntimeError(f"Open-Meteo batch failed after retries: {url}")


def attach_env_for_day(cases: List[dict], day_str: str, drop_log: Counter) -> List[dict]:
    if not cases:
        return []

    t0_dt = datetime.fromisoformat(f"{day_str}T00:00:00+00:00")
    start_date = (t0_dt - timedelta(days=1)).strftime("%Y-%m-%d")
    end_date = (t0_dt + timedelta(days=2)).strftime("%Y-%m-%d")

    cache_key = hashlib.sha256(
        json.dumps([(c["platform_code"], c["lat0"], c["lon0"]) for c in cases]).encode("utf-8")
    ).hexdigest()[:12]
    env_cache = CACHE / f"env_{cases[0]['split']}_{day_str}_{cache_key}.json"

    if env_cache.exists():
        env_map = json.loads(env_cache.read_text(encoding="utf-8"))
    else:
        stencil_offsets = [
            ("C", 0.0, 0.0),
            ("N", STENCIL_DEG, 0.0),
            ("S", -STENCIL_DEG, 0.0),
            ("E", 0.0, STENCIL_DEG),
            ("W", 0.0, -STENCIL_DEG),
        ]
        marine_lats, marine_lons, marine_meta = [], [], []
        wind_lats, wind_lons, wind_pids = [], [], []
        for c in cases:
            lat0, lon0 = c["lat0"], c["lon0"]
            cos_lat = max(math.cos(math.radians(lat0)), 0.25)
            for tag, dlat, dlon_eq in stencil_offsets:
                slat = max(-85.0, min(85.0, lat0 + dlat))
                slon = wrap_lon(lon0 + dlon_eq / cos_lat)
                marine_lats.append(slat)
                marine_lons.append(slon)
                marine_meta.append((c["platform_code"], tag, round(slat, 4), round(slon, 4)))
            wind_lats.append(lat0)
            wind_lons.append(lon0)
            wind_pids.append(c["platform_code"])

        env_map = {c["platform_code"]: {"marine": {}, "wind": None} for c in cases}

        batch_sz = 25
        for i in range(0, len(marine_lats), batch_sz):
            res = fetch_open_meteo_batch(
                OM_MARINE_URL,
                marine_lats[i:i + batch_sz],
                marine_lons[i:i + batch_sz],
                start_date,
                end_date,
                "ocean_current_velocity,ocean_current_direction",
            )
            for meta, item in zip(marine_meta[i:i + batch_sz], res):
                pid, tag, slat, slon = meta
                h = item.get("hourly", {})
                env_map[pid]["marine"][tag] = {
                    "req_lat": slat,
                    "req_lon": slon,
                    "time": h.get("time", []),
                    "vel_kmh": h.get("ocean_current_velocity", []),
                    "dir_deg": h.get("ocean_current_direction", []),
                }
            time.sleep(1.0)

        w_batch = 25
        for i in range(0, len(wind_lats), w_batch):
            res = fetch_open_meteo_batch(
                OM_WIND_ARCHIVE_URL,
                wind_lats[i:i + w_batch],
                wind_lons[i:i + w_batch],
                start_date,
                end_date,
                "wind_speed_10m,wind_direction_10m",
                extra_params={"wind_speed_unit": "ms"},
            )
            for pid, item in zip(wind_pids[i:i + w_batch], res):
                h = item.get("hourly", {})
                env_map[pid]["wind"] = {
                    "time": h.get("time", []),
                    "speed_ms": h.get("wind_speed_10m", []),
                    "dir_deg": h.get("wind_direction_10m", []),
                }
            time.sleep(1.0)

        env_cache.write_text(json.dumps(env_map), encoding="utf-8")

    valid_cases = []
    for c in cases:
        pid = c["platform_code"]
        split = c["split"]
        t_s = parse_iso(c["t_start"])
        t_e = parse_iso(c["t_end"])
        h_start = t_s.replace(minute=0, second=0, microsecond=0)
        h_end = (t_e + timedelta(minutes=59, seconds=59)).replace(minute=0, second=0, microsecond=0)

        m_center = env_map[pid]["marine"]["C"]
        w_center = env_map[pid]["wind"]

        m_idx = {ts: idx for idx, ts in enumerate(m_center["time"])}
        w_idx = {ts: idx for idx, ts in enumerate(w_center["time"])}

        req_hours = []
        cur = h_start
        while cur <= h_end:
            req_hours.append(cur.strftime("%Y-%m-%dT%H:00"))
            cur += timedelta(hours=1)

        if any(
            (m_idx.get(h) is None) or (m_center["vel_kmh"][m_idx[h]] is None) or (m_center["dir_deg"][m_idx[h]] is None)
            for h in req_hours
        ):
            drop_log[f"{split}:dropped_unique_buoy:open_meteo_null_marine_current"] += 1
            continue

        if any(
            (w_idx.get(h) is None) or (w_center["speed_ms"][w_idx[h]] is None) or (w_center["dir_deg"][w_idx[h]] is None)
            for h in req_hours
        ):
            drop_log[f"{split}:dropped_unique_buoy:open_meteo_null_wind"] += 1
            continue

        stencil_clean = {}
        stencil_null_neighbors = []
        for tag in ("C", "N", "S", "E", "W"):
            mt = env_map[pid]["marine"][tag]
            mt_idx = {ts: idx for idx, ts in enumerate(mt["time"])}
            if all(
                (mt_idx.get(h) is not None) and (mt["vel_kmh"][mt_idx[h]] is not None) and (mt["dir_deg"][mt_idx[h]] is not None)
                for h in req_hours
            ):
                stencil_clean[tag] = {
                    "lat": mt["req_lat"],
                    "lon": mt["req_lon"],
                    "vel_kmh": [float(mt["vel_kmh"][mt_idx[h]]) for h in req_hours],
                    "dir_deg": [float(mt["dir_deg"][mt_idx[h]]) for h in req_hours],
                }
            else:
                stencil_null_neighbors.append(tag)

        rec = dict(c)
        rec["hours_utc"] = req_hours
        rec["marine_stencil"] = stencil_clean
        rec["coastal_stencil_nulls"] = stencil_null_neighbors
        rec["wind"] = {
            "speed_ms": [float(w_center["speed_ms"][w_idx[h]]) for h in req_hours],
            "dir_deg": [float(w_center["dir_deg"][w_idx[h]]) for h in req_hours],
        }
        valid_cases.append(rec)

    return valid_cases


def main():
    verify_open_meteo_dates()

    drop_log = Counter()
    print("\n=== Step 1A: Downloading AOML OSMC_RealTime drifting buoys (Jan-Dec 2026) ===", flush=True)
    tune_cands = extract_candidates(TUNE_DAYS, "tune", drop_log)
    test_cands = extract_candidates(TEST_DAYS, "test", drop_log)

    tune_pids = {c["platform_code"] for c in tune_cands}
    test_pids = {c["platform_code"] for c in test_cands}
    assert len(tune_pids & test_pids) == 0, "LEAKAGE: overlapping buoy IDs!"
    assert len(set(TUNE_DAYS) & set(TEST_DAYS)) == 0, "LEAKAGE: overlapping days!"

    print(f"Pre-env unique candidates: Tune={len(tune_cands)}, Test={len(test_cands)}", flush=True)

    tune_sel = stratified_select(tune_cands, TARGET_TUNE_MAX)
    test_sel = stratified_select(test_cands, TARGET_TEST_MAX)
    drop_log["tune:not_selected_by_cap"] = max(0, len(tune_cands) - len(tune_sel))
    drop_log["test:not_selected_by_cap"] = max(0, len(test_cands) - len(test_sel))

    print(f"Selected for Open-Meteo fetch: Tune={len(tune_sel)}, Test={len(test_sel)}", flush=True)

    print("\n=== Step 1B: Fetching Open-Meteo Marine Currents (5-pt stencil) & ERA5 10m Wind ===", flush=True)
    tune_ready = []
    for d in TUNE_DAYS:
        sub = [c for c in tune_sel if c["day"] == d]
        print(f"  [Open-Meteo TUNE {d}] {len(sub)} buoys ...", flush=True)
        tune_ready.extend(attach_env_for_day(sub, d, drop_log))

    test_ready = []
    for d in TEST_DAYS:
        sub = [c for c in test_sel if c["day"] == d]
        print(f"  [Open-Meteo TEST {d}] {len(sub)} buoys ...", flush=True)
        test_ready.extend(attach_env_for_day(sub, d, drop_log))

    drop_log["tune:final_valid_buoys"] = len(tune_ready)
    drop_log["test:final_valid_buoys"] = len(test_ready)

    dataset = {
        "meta": {
            "source_buoys": "NOAA AOML ERDDAP OSMC_RealTime (platform_type=DRIFTING BUOYS (GENERIC))",
            "source_currents": "Open-Meteo Marine API (ocean_current_velocity, ocean_current_direction)",
            "source_wind": "Open-Meteo Historical ERA5 Archive API (wind_speed_10m, wind_direction_10m)",
            "tune_days": TUNE_DAYS,
            "test_days": TEST_DAYS,
            "max_lat_abs": MAX_LAT_ABS,
            "min_prior_disp_km_24h": MIN_PRIOR_DISP_KM_24H,
            "max_prior_speed_ms": MAX_PRIOR_SPEED_MS,
            "stencil_deg": STENCIL_DEG,
            "drop_log": dict(sorted(drop_log.items())),
            "tune_basins": dict(Counter(c["basin"] for c in tune_ready)),
            "test_basins": dict(Counter(c["basin"] for c in test_ready)),
            "tune_days_counts": dict(Counter(c["day"] for c in tune_ready)),
            "test_days_counts": dict(Counter(c["day"] for c in test_ready)),
        },
        "tune": tune_ready,
        "test": test_ready,
    }

    out_path = ROOT / "real_buoy_dataset_2026.json"
    out_path.write_text(json.dumps(dataset), encoding="utf-8")

    print("\n=== DATASET BUILD COMPLETE ===")
    print(json.dumps(dataset["meta"], indent=2))
    print(f"Saved: {out_path} ({out_path.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
