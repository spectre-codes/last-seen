#!/usr/bin/env python3
"""
Step 2: Strictly leak-free tuning and blind evaluation for LAST SEEN.

Pre-registered rules:
- Data: real 2026 NOAA AOML OSMC_RealTime drifting buoys + Open-Meteo Marine & ERA5 Wind ONLY. Zero simulated fills.
- Disjoint Tune (Jan–May 2026, 5 dates) and Test (Jun–Dec 2026, 10 dates) splits: ZERO shared buoy IDs, ZERO shared days.
- Predictor uses ONLY (lat0, lon0, t_start, t_end) and Open-Meteo currents/wind — ZERO prior buoy motion.
- Physical RK2 Lagrangian Monte Carlo ensemble (1,500 particles advected through real spatial 5-point currents + wind
  + Tune-calibrated current-speed / mesoscale-eddy uncertainty).
- Equal fuel budget (L_FUEL = 120.0 km, R_SIGHT = 2.0 km, spacing S = 4.0 km) for all 3 strategies:
    (a) Expanding square from Last Seen
    (b) Expanding square from Drift Point
    (c) Probability-field optimal search planner (C1 adaptive sweep vs C2 Bayesian density walker, locked ONLY on Tune)
- PASS: best(b, c) finds strictly more Test buoys than (a), with paired 95% CI of gain strictly > 0.
- Full transparency: writes raw per-buoy CSV + JSON including EVERY miss, every basin, coastal flags, and drop log.
"""

import csv
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np

ROOT = Path(__file__).parent
DATA_PATH = ROOT / "real_buoy_dataset_2026.json"
OUT_JSON = ROOT / "last_seen_validation_results.json"
OUT_CSV = ROOT / "last_seen_test_buoys.csv"

# Pre-registered primary search parameters
FUEL_KM = 120.0
R_SIGHT_KM = 2.0
TRACK_SPACING_KM = 4.0  # 2 * R_SIGHT_KM -> solid coverage, zero unsearched gaps
N_MC = 1500
RNG_SEED = 20261224


def parse_iso(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(((lon2 - lon1 + 180.0) % 360.0) - 180.0)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def latlon_to_xy_km(lat: float, lon: float, lat0: float, lon0: float) -> Tuple[float, float]:
    dlat = lat - lat0
    dlon = ((lon - lon0 + 180.0) % 360.0) - 180.0
    x = dlon * 111.3195 * math.cos(math.radians(lat0))
    y = dlat * 111.1329
    return x, y


def xy_km_to_latlon(x: float, y: float, lat0: float, lon0: float) -> Tuple[float, float]:
    lat = lat0 + y / 111.1329
    cos_lat = max(math.cos(math.radians(lat0)), 0.1)
    lon = ((lon0 + x / (111.3195 * cos_lat) + 180.0) % 360.0) - 180.0
    return lat, lon


def preprocess_case(case: dict) -> dict:
    """Precompute fast hourly u,v arrays (km/h) for ocean current stencil and 10m wind."""
    lat0, lon0 = case["lat0"], case["lon0"]
    t_s = parse_iso(case["t_start"])
    t_e = parse_iso(case["t_end"])
    h0 = parse_iso(case["hours_utc"][0] + ":00Z")
    t_start_h = (t_s - h0).total_seconds() / 3600.0
    t_end_h = (t_e - h0).total_seconds() / 3600.0

    stencil_uv = {}
    for tag, st in case["marine_stencil"].items():
        vel = np.array(st["vel_kmh"], dtype=np.float64)
        rad = np.radians(np.array(st["dir_deg"], dtype=np.float64))
        # Open-Meteo ocean_current_direction is TOWARDS (0=N, 90=E)
        u = vel * np.sin(rad)
        v = vel * np.cos(rad)
        sx, sy = latlon_to_xy_km(st["lat"], st["lon"], lat0, lon0)
        stencil_uv[tag] = {"x": sx, "y": sy, "u": u, "v": v}

    w_spd_kmh = np.array(case["wind"]["speed_ms"], dtype=np.float64) * 3.6
    w_rad = np.radians(np.array(case["wind"]["dir_deg"], dtype=np.float64))
    # Open-Meteo wind_direction_10m is FROM (meteorological) -> pushing direction is opposite
    w_push_u = -w_spd_kmh * np.sin(w_rad)
    w_push_v = -w_spd_kmh * np.cos(w_rad)

    x_true, y_true = latlon_to_xy_km(case["lat_true"], case["lon_true"], lat0, lon0)
    true_disp_km = haversine_km(lat0, lon0, case["lat_true"], case["lon_true"])

    return {
        "raw": case,
        "lat0": lat0,
        "lon0": lon0,
        "hemi_sign": 1.0 if lat0 >= 0.0 else -1.0,
        "t_start_h": t_start_h,
        "t_end_h": t_end_h,
        "n_hours": len(case["hours_utc"]),
        "stencil_uv": stencil_uv,
        "w_push_u": w_push_u,
        "w_push_v": w_push_v,
        "x_true": x_true,
        "y_true": y_true,
        "true_disp_km": true_disp_km,
    }


def interp_time(arr: np.ndarray, t_h: float) -> float:
    n = len(arr)
    if t_h <= 0.0:
        return float(arr[0])
    if t_h >= n - 1:
        return float(arr[-1])
    i = int(t_h)
    f = t_h - i
    return float(arr[i] * (1.0 - f) + arr[i + 1] * f)


def sample_current_uv_scalar(pc: dict, x: float, y: float, t_h: float, use_spatial: bool) -> Tuple[float, float]:
    st = pc["stencil_uv"]
    c = st["C"]
    uc = interp_time(c["u"], t_h)
    vc = interp_time(c["v"], t_h)
    if not use_spatial or len(st) == 1:
        return uc, vc

    du_x = dv_x = du_y = dv_y = 0.0
    if x >= 0.0 and "E" in st and abs(st["E"]["x"]) > 1.0:
        frac = min(1.0, x / st["E"]["x"])
        du_x = frac * (interp_time(st["E"]["u"], t_h) - uc)
        dv_x = frac * (interp_time(st["E"]["v"], t_h) - vc)
    elif x < 0.0 and "W" in st and abs(st["W"]["x"]) > 1.0:
        frac = min(1.0, x / st["W"]["x"])
        du_x = frac * (interp_time(st["W"]["u"], t_h) - uc)
        dv_x = frac * (interp_time(st["W"]["v"], t_h) - vc)

    if y >= 0.0 and "N" in st and abs(st["N"]["y"]) > 1.0:
        frac = min(1.0, y / st["N"]["y"])
        du_y = frac * (interp_time(st["N"]["u"], t_h) - uc)
        dv_y = frac * (interp_time(st["N"]["v"], t_h) - vc)
    elif y < 0.0 and "S" in st and abs(st["S"]["y"]) > 1.0:
        frac = min(1.0, y / st["S"]["y"])
        du_y = frac * (interp_time(st["S"]["u"], t_h) - uc)
        dv_y = frac * (interp_time(st["S"]["v"], t_h) - vc)

    return uc + du_x + du_y, vc + dv_x + dv_y


def sample_current_uv_vec(pc: dict, xs: np.ndarray, ys: np.ndarray, t_h: float, use_spatial: bool) -> Tuple[np.ndarray, np.ndarray]:
    st = pc["stencil_uv"]
    c = st["C"]
    uc = interp_time(c["u"], t_h)
    vc = interp_time(c["v"], t_h)
    u = np.full_like(xs, uc)
    v = np.full_like(ys, vc)
    if not use_spatial or len(st) == 1:
        return u, v

    if "E" in st and abs(st["E"]["x"]) > 1.0:
        m = xs >= 0.0
        if np.any(m):
            frac = np.minimum(1.0, xs[m] / st["E"]["x"])
            u[m] += frac * (interp_time(st["E"]["u"], t_h) - uc)
            v[m] += frac * (interp_time(st["E"]["v"], t_h) - vc)
    if "W" in st and abs(st["W"]["x"]) > 1.0:
        m = xs < 0.0
        if np.any(m):
            frac = np.minimum(1.0, xs[m] / st["W"]["x"])
            u[m] += frac * (interp_time(st["W"]["u"], t_h) - uc)
            v[m] += frac * (interp_time(st["W"]["v"], t_h) - vc)
    if "N" in st and abs(st["N"]["y"]) > 1.0:
        m = ys >= 0.0
        if np.any(m):
            frac = np.minimum(1.0, ys[m] / st["N"]["y"])
            u[m] += frac * (interp_time(st["N"]["u"], t_h) - uc)
            v[m] += frac * (interp_time(st["N"]["v"], t_h) - vc)
    if "S" in st and abs(st["S"]["y"]) > 1.0:
        m = ys < 0.0
        if np.any(m):
            frac = np.minimum(1.0, ys[m] / st["S"]["y"])
            u[m] += frac * (interp_time(st["S"]["u"], t_h) - uc)
            v[m] += frac * (interp_time(st["S"]["v"], t_h) - vc)
    return u, v


def sample_wind_leeway_uv(pc: dict, t_h: float, alpha_w: float, theta_deg: float) -> Tuple[float, float]:
    if alpha_w == 0.0:
        return 0.0, 0.0
    wu = interp_time(pc["w_push_u"], t_h)
    wv = interp_time(pc["w_push_v"], t_h)
    ang = math.radians(theta_deg * pc["hemi_sign"])
    ca, sa = math.cos(ang), math.sin(ang)
    return alpha_w * (wu * ca + wv * sa), alpha_w * (-wu * sa + wv * ca)


def integrate_drift(
    pc: dict,
    alpha_c: float,
    alpha_w: float,
    theta_deg: float,
    use_spatial: bool,
    n_steps: int = 48,
) -> Tuple[float, float]:
    """Deterministic RK2 Lagrangian integration from t_start_h to t_end_h starting at (0, 0)."""
    t0 = pc["t_start_h"]
    dt = (pc["t_end_h"] - t0) / n_steps
    x, y = 0.0, 0.0
    for k in range(n_steps):
        tk = t0 + k * dt
        uc1, vc1 = sample_current_uv_scalar(pc, x, y, tk, use_spatial)
        uw1, vw1 = sample_wind_leeway_uv(pc, tk, alpha_w, theta_deg)
        u1 = alpha_c * uc1 + uw1
        v1 = alpha_c * vc1 + vw1

        xm = x + 0.5 * dt * u1
        ym = y + 0.5 * dt * v1
        tm = tk + 0.5 * dt
        uc2, vc2 = sample_current_uv_scalar(pc, xm, ym, tm, use_spatial)
        uw2, vw2 = sample_wind_leeway_uv(pc, tm, alpha_w, theta_deg)
        u2 = alpha_c * uc2 + uw2
        v2 = alpha_c * vc2 + vw2

        x += dt * u2
        y += dt * v2
    return x, y


def simulate_physical_mc_ensemble(
    pc: dict,
    cfg: dict,
    mc_params: dict,
    rng: np.random.Generator,
    n_mc: int = N_MC,
    n_steps: int = 24,
) -> np.ndarray:
    """
    True vectorized RK2 Lagrangian Monte Carlo particle cloud:
    Each particle experiences persistent model current-speed scaling uncertainty, bearing uncertainty,
    persistent unresolved mesoscale eddy velocity (24h correlated), and sub-grid hourly diffusion,
    advected through the real 5-point spatial ocean current stencil.
    """
    t0 = pc["t_start_h"]
    dt = (pc["t_end_h"] - t0) / n_steps
    alpha_c = cfg["alpha_c"]
    alpha_w = cfg["alpha_w"]
    theta_w = cfg["theta_w"]
    use_spatial = cfg["use_spatial"]

    xs = np.zeros(n_mc, dtype=np.float64)
    ys = np.zeros(n_mc, dtype=np.float64)

    # Persistent per-particle forcing uncertainty (24h Lagrangian integral timescale)
    speed_mult = np.clip(rng.normal(1.0, mc_params["sigma_speed"], size=n_mc), 0.15, 2.5)
    ang_err = np.radians(rng.normal(0.0, mc_params["sigma_deg"], size=n_mc))
    ca = np.cos(ang_err)
    sa = np.sin(ang_err)

    u_eddy = rng.normal(0.0, mc_params["sigma_eddy_kmh"], size=n_mc)
    v_eddy = rng.normal(0.0, mc_params["sigma_eddy_kmh"], size=n_mc)
    rw_step = mc_params["sigma_rw_km_sqrth"] * math.sqrt(dt)

    for k in range(n_steps):
        tk = t0 + k * dt
        uc1, vc1 = sample_current_uv_vec(pc, xs, ys, tk, use_spatial)
        # Rotate & scale ocean current per particle
        rc_u1 = alpha_c * speed_mult * (uc1 * ca - vc1 * sa)
        rc_v1 = alpha_c * speed_mult * (uc1 * sa + vc1 * ca)
        uw1, vw1 = sample_wind_leeway_uv(pc, tk, alpha_w, theta_w)
        u1 = rc_u1 + uw1 + u_eddy
        v1 = rc_v1 + vw1 + v_eddy

        xm = xs + 0.5 * dt * u1
        ym = ys + 0.5 * dt * v1
        tm = tk + 0.5 * dt
        uc2, vc2 = sample_current_uv_vec(pc, xm, ym, tm, use_spatial)
        rc_u2 = alpha_c * speed_mult * (uc2 * ca - vc2 * sa)
        rc_v2 = alpha_c * speed_mult * (uc2 * sa + vc2 * ca)
        uw2, vw2 = sample_wind_leeway_uv(pc, tm, alpha_w, theta_w)
        u2 = rc_u2 + uw2 + u_eddy
        v2 = rc_v2 + vw2 + v_eddy

        xs += dt * u2 + rng.normal(0.0, rw_step, size=n_mc)
        ys += dt * v2 + rng.normal(0.0, rw_step, size=n_mc)

    return np.column_stack([xs, ys])


# ---------------- Non-Parametric HDR Cloud Containment & Area ----------------

def cloud_hdr_eval(particles: np.ndarray, x_true: float, y_true: float, target_mass: float, cell_km: float = 2.0) -> Tuple[int, float]:
    """
    Build a 2D empirical probability density grid (2 km x 2 km cells, light 3x3 binomial smooth),
    find the smallest set of cells capturing `target_mass` of the ensemble probability,
    and test whether (x_true, y_true) falls inside that region + return its exact area (km^2).
    """
    xmin = float(np.min(particles[:, 0])) - 6.0
    xmax = float(np.max(particles[:, 0])) + 6.0
    ymin = float(np.min(particles[:, 1])) - 6.0
    ymax = float(np.max(particles[:, 1])) + 6.0

    nx = max(5, int(math.ceil((xmax - xmin) / cell_km)))
    ny = max(5, int(math.ceil((ymax - ymin) / cell_km)))
    # Guard extreme outlier grid size
    if nx > 250 or ny > 250:
        cell_km = max((xmax - xmin) / 200.0, (ymax - ymin) / 200.0)
        nx = max(5, int(math.ceil((xmax - xmin) / cell_km)))
        ny = max(5, int(math.ceil((ymax - ymin) / cell_km)))

    ix = np.clip(((particles[:, 0] - xmin) / cell_km).astype(int), 0, nx - 1)
    iy = np.clip(((particles[:, 1] - ymin) / cell_km).astype(int), 0, ny - 1)
    grid = np.zeros((nx, ny), dtype=np.float64)
    np.add.at(grid, (ix, iy), 1.0)

    # Light separable [1, 2, 1] / 4 smoothing along x and y (sigma ~ 1.4 km)
    pad_x = np.pad(grid, ((1, 1), (0, 0)), mode="constant")
    sm = 0.25 * pad_x[:-2, :] + 0.5 * pad_x[1:-1, :] + 0.25 * pad_x[2:, :]
    pad_y = np.pad(sm, ((0, 0), (1, 1)), mode="constant")
    sm = 0.25 * pad_y[:, :-2] + 0.5 * pad_y[:, 1:-1] + 0.25 * pad_y[:, 2:]

    total = float(np.sum(sm))
    if total <= 0.0:
        return 0, 0.0
    prob = sm / total

    flat = prob.ravel()
    order = np.argsort(flat)[::-1]
    csum = np.cumsum(flat[order])
    cutoff_idx = int(np.searchsorted(csum, target_mass))
    cutoff_idx = min(cutoff_idx, len(order) - 1)
    thresh = flat[order[cutoff_idx]]

    hdr_mask = prob >= thresh
    area_km2 = float(np.sum(hdr_mask)) * (cell_km ** 2)

    tx = int(math.floor((x_true - xmin) / cell_km))
    ty = int(math.floor((y_true - ymin) / cell_km))
    inside = 1 if (0 <= tx < nx and 0 <= ty < ny and hdr_mask[tx, ty]) else 0
    return inside, area_km2


# ---------------- Geometry & Search Tracks ----------------

def polyline_length(pts: np.ndarray) -> float:
    if len(pts) < 2:
        return 0.0
    diffs = np.diff(pts, axis=0)
    return float(np.sum(np.hypot(diffs[:, 0], diffs[:, 1])))


def truncate_polyline(pts: np.ndarray, max_len: float) -> np.ndarray:
    out = [pts[0].copy()]
    rem = max_len
    for i in range(len(pts) - 1):
        seg = pts[i + 1] - pts[i]
        L = float(math.hypot(seg[0], seg[1]))
        if L <= 1e-12:
            continue
        if L <= rem:
            out.append(pts[i + 1].copy())
            rem -= L
            if rem <= 1e-9:
                break
        else:
            frac = rem / L
            out.append(pts[i] + frac * seg)
            rem = 0.0
            break
    arr = np.array(out, dtype=np.float64)
    assert polyline_length(arr) <= max_len + 1e-5, f"Track exceeded fuel: {polyline_length(arr)}"
    return arr


def expanding_square_track(cx: float, cy: float, fuel_km: float = FUEL_KM, spacing_km: float = TRACK_SPACING_KM) -> np.ndarray:
    """Standard IAMSAR expanding square search centered at (cx, cy), truncated to exact fuel_km."""
    pts = [[cx, cy]]
    dirs = [(0.0, 1.0), (1.0, 0.0), (0.0, -1.0), (-1.0, 0.0)]  # N, E, S, W
    x, y = cx, cy
    total = 0.0
    step_mult = 1
    d_idx = 0
    while total < fuel_km - 1e-9:
        for _ in range(2):
            leg = step_mult * spacing_km
            dx, dy = dirs[d_idx % 4]
            x += dx * leg
            y += dy * leg
            pts.append([x, y])
            total += leg
            d_idx += 1
            if total >= fuel_km - 1e-9:
                break
        step_mult += 1
    return truncate_polyline(np.array(pts, dtype=np.float64), fuel_km)


def min_dist_points_to_polyline(points: np.ndarray, track: np.ndarray) -> np.ndarray:
    """Vectorized exact Euclidean distance from N points (N,2) to continuous polyline track (M,2)."""
    n = len(points)
    min_d2 = np.full(n, np.inf, dtype=np.float64)
    for i in range(len(track) - 1):
        a = track[i]
        b = track[i + 1]
        ab = b - a
        ab2 = float(ab[0] * ab[0] + ab[1] * ab[1])
        ap = points - a
        if ab2 <= 1e-12:
            d2 = ap[:, 0] ** 2 + ap[:, 1] ** 2
        else:
            t = np.clip((ap[:, 0] * ab[0] + ap[:, 1] * ab[1]) / ab2, 0.0, 1.0)
            proj_x = a[0] + t * ab[0]
            proj_y = a[1] + t * ab[1]
            d2 = (points[:, 0] - proj_x) ** 2 + (points[:, 1] - proj_y) ** 2
        min_d2 = np.minimum(min_d2, d2)
    return np.sqrt(min_d2)


def point_to_polyline_dist(px: float, py: float, track: np.ndarray) -> float:
    return float(min_dist_points_to_polyline(np.array([[px, py]], dtype=np.float64), track)[0])


def lawnmower_track(
    cx: float,
    cy: float,
    angle_rad: float,
    n_legs: int,
    fuel_km: float = FUEL_KM,
    spacing_km: float = TRACK_SPACING_KM,
) -> np.ndarray:
    turn_len = (n_legs - 1) * spacing_km
    if turn_len >= fuel_km:
        return expanding_square_track(cx, cy, fuel_km, spacing_km)
    leg_len = (fuel_km - turn_len) / n_legs
    ux, uy = math.cos(angle_rad), math.sin(angle_rad)
    vx, vy = -uy, ux

    width = (n_legs - 1) * spacing_km
    pts = []
    for k in range(n_legs):
        off_v = -0.5 * width + k * spacing_km
        if k % 2 == 0:
            u_start, u_end = -0.5 * leg_len, 0.5 * leg_len
        else:
            u_start, u_end = 0.5 * leg_len, -0.5 * leg_len
        pts.append([cx + u_start * ux + off_v * vx, cy + u_start * uy + off_v * vy])
        pts.append([cx + u_end * ux + off_v * vx, cy + u_end * uy + off_v * vy])
    return truncate_polyline(np.array(pts, dtype=np.float64), fuel_km)


def plan_c1_adaptive_sweep(
    particles: np.ndarray,
    fuel_km: float = FUEL_KM,
    spacing_km: float = TRACK_SPACING_KM,
    r_sight_km: float = R_SIGHT_KM,
) -> Tuple[np.ndarray, float, dict]:
    """Principal-axis covariance-aligned lawnmower optimizing strip count k to maximize MC POD."""
    mean = np.mean(particles, axis=0)
    centered = particles - mean
    cov = np.cov(centered.T)
    eigvals, eigvecs = np.linalg.eigh(cov)
    major = eigvecs[:, np.argmax(eigvals)]
    angle = math.atan2(major[1], major[0])

    best_track = None
    best_pod = -1.0
    best_k = 5
    for k in range(1, 9):
        if (k - 1) * spacing_km >= fuel_km - 2.0:
            continue
        trk = lawnmower_track(float(mean[0]), float(mean[1]), angle, k, fuel_km, spacing_km)
        pod = float(np.mean(min_dist_points_to_polyline(particles, trk) <= r_sight_km))
        if pod > best_pod + 1e-6:
            best_pod = pod
            best_track = trk
            best_k = k

    return best_track, best_pod, {"planner": "C1_adaptive_sweep", "n_legs": best_k, "angle_deg": round(math.degrees(angle), 1)}


def plan_c2_bayesian_walker(
    particles: np.ndarray,
    fuel_km: float = FUEL_KM,
    step_km: float = 4.0,
    r_sight_km: float = R_SIGHT_KM,
) -> Tuple[np.ndarray, float, dict]:
    """Receding-horizon Bayesian density walker starting at mode & masking cleared strips."""
    mean = np.mean(particles, axis=0)
    gx = mean[0] + np.linspace(-10.0, 10.0, 9)
    gy = mean[1] + np.linspace(-10.0, 10.0, 9)
    best_pt = mean.copy()
    best_cnt = -1
    for x in gx:
        for y in gy:
            cnt = int(np.sum((particles[:, 0] - x) ** 2 + (particles[:, 1] - y) ** 2 <= (r_sight_km * 1.5) ** 2))
            if cnt > best_cnt:
                best_cnt = cnt
                best_pt = np.array([x, y], dtype=np.float64)

    n_steps = int(round(fuel_km / step_km))
    angles = np.linspace(0.0, 2.0 * math.pi, 16, endpoint=False)
    dirs = np.column_stack([np.cos(angles), np.sin(angles)])

    alive = np.ones(len(particles), dtype=bool)
    cur = best_pt.copy()
    alive &= ((particles[:, 0] - cur[0]) ** 2 + (particles[:, 1] - cur[1]) ** 2) > (r_sight_km ** 2)

    pts = [cur.copy()]
    rem = fuel_km
    prev_dir = None

    for _ in range(n_steps):
        if rem <= 1e-6:
            break
        s = min(step_km, rem)
        alive_pts = particles[alive]
        if len(alive_pts) == 0:
            break

        best_score = -1.0
        best_next = None
        best_mask = None
        best_d = None

        for d in dirs:
            nxt = cur + s * d
            seg = nxt - cur
            ab2 = float(seg[0] ** 2 + seg[1] ** 2)
            ap = alive_pts - cur
            t = np.clip((ap[:, 0] * seg[0] + ap[:, 1] * seg[1]) / ab2, 0.0, 1.0)
            dx = alive_pts[:, 0] - (cur[0] + t * seg[0])
            dy = alive_pts[:, 1] - (cur[1] + t * seg[1])
            hit = (dx * dx + dy * dy) <= (r_sight_km ** 2)
            gain1 = float(np.sum(hit))
            d_nxt = np.hypot(alive_pts[:, 0] - nxt[0], alive_pts[:, 1] - nxt[1])
            lookahead = 0.15 * float(np.sum((~hit) & (d_nxt <= 2.5 * step_km)))
            smooth = 0.05 * float(np.dot(d, prev_dir)) if prev_dir is not None else 0.0
            score = gain1 + lookahead + smooth
            if score > best_score:
                best_score = score
                best_next = nxt
                best_mask = hit
                best_d = d

        if best_next is None:
            break
        alive_indices = np.where(alive)[0]
        alive[alive_indices[best_mask]] = False
        cur = best_next
        prev_dir = best_d
        pts.append(cur.copy())
        rem -= s

    trk = truncate_polyline(np.array(pts, dtype=np.float64), fuel_km)
    pod = float(np.mean(min_dist_points_to_polyline(particles, trk) <= r_sight_km))
    return trk, pod, {"planner": "C2_bayesian_walker", "n_waypoints": len(trk)}


def transit_adjusted_track(origin: Tuple[float, float], target_track: np.ndarray, fuel_km: float = FUEL_KM) -> np.ndarray:
    p0 = np.array([[origin[0], origin[1]]], dtype=np.float64)
    return truncate_polyline(np.vstack([p0, target_track]), fuel_km)


# ---------------- Statistics ----------------

def exact_mcnemar_p(n10: int, n01: int) -> float:
    n = n10 + n01
    if n == 0:
        return 1.0
    k = min(n10, n01)
    prob = sum(math.comb(n, i) for i in range(k + 1)) * (0.5 ** n)
    return min(1.0, 2.0 * prob)


def paired_gain_stats(y_model: np.ndarray, y_base: np.ndarray, rng: np.random.Generator, n_boot: int = 20000) -> dict:
    n = len(y_model)
    diff = y_model.astype(int) - y_base.astype(int)
    n10 = int(np.sum((y_model == 1) & (y_base == 0)))
    n01 = int(np.sum((y_model == 0) & (y_base == 1)))
    n11 = int(np.sum((y_model == 1) & (y_base == 1)))
    n00 = int(np.sum((y_model == 0) & (y_base == 0)))

    idx = rng.integers(0, n, size=(n_boot, n))
    boot_diffs = np.mean(diff[idx], axis=1)
    ci_lo, ci_hi = np.percentile(boot_diffs, [2.5, 97.5])

    return {
        "n": n,
        "model_found": int(np.sum(y_model)),
        "base_found": int(np.sum(y_base)),
        "gain_count": int(np.sum(diff)),
        "gain_rate": round(float(np.mean(diff)), 4),
        "gain_pct_pts": round(100.0 * float(np.mean(diff)), 2),
        "ci95_rate": [round(float(ci_lo), 4), round(float(ci_hi), 4)],
        "ci95_pct_pts": [round(100.0 * float(ci_lo), 2), round(100.0 * float(ci_hi), 2)],
        "ci95_count": [round(float(ci_lo * n), 1), round(float(ci_hi * n), 1)],
        "mcnemar_n10_model_only": n10,
        "mcnemar_n01_base_only": n01,
        "both_found": n11,
        "neither_found": n00,
        "mcnemar_exact_p": round(exact_mcnemar_p(n10, n01), 6),
    }


def main():
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    tune_cases = [preprocess_case(c) for c in data["tune"]]
    test_cases = [preprocess_case(c) for c in data["test"]]

    tune_ids = {c["raw"]["platform_code"] for c in tune_cases}
    test_ids = {c["raw"]["platform_code"] for c in test_cases}
    tune_days = {c["raw"]["day"] for c in tune_cases}
    test_days = {c["raw"]["day"] for c in test_cases}
    assert len(tune_ids & test_ids) == 0, "LEAKAGE: shared buoy IDs!"
    assert len(tune_days & test_days) == 0, "LEAKAGE: shared days!"

    print(f"Loaded Tune={len(tune_cases)} buoys ({sorted(tune_days)}), Test={len(test_cases)} buoys ({sorted(test_days)})")

    # ---- PHASE 1: TUNE ONLY ----
    print("\n=== PHASE 1: Tuning drift physics on TUNE split ONLY ===")

    pos_errs, neg_errs = [], []
    for pc in tune_cases:
        xp, yp = integrate_drift(pc, 1.0, 0.0, 0.0, False)
        pos_errs.append(math.hypot(pc["x_true"] - xp, pc["y_true"] - yp))
        xn, yn = integrate_drift(pc, -1.0, 0.0, 0.0, False)
        neg_errs.append(math.hypot(pc["x_true"] - xn, pc["y_true"] - yn))
    print(f"Sign sanity (Tune): +current median miss = {np.median(pos_errs):.2f} km vs -current = {np.median(neg_errs):.2f} km")
    assert np.median(pos_errs) < np.median(neg_errs), "Sign convention inverted!"

    best_cfg = None
    best_obj = (1e9, 1e9)
    for use_spatial in (False, True):
        for alpha_c in (0.75, 0.85, 0.95, 1.00, 1.05, 1.15):
            for alpha_w in (0.000, 0.005, 0.010, 0.015, 0.020):
                thetas = (0.0,) if alpha_w == 0.0 else (0.0, 15.0, 30.0)
                for theta_w in thetas:
                    errs = []
                    for pc in tune_cases:
                        xp, yp = integrate_drift(pc, alpha_c, alpha_w, theta_w, use_spatial)
                        errs.append(math.hypot(pc["x_true"] - xp, pc["y_true"] - yp))
                    obj = (float(np.median(errs)), float(np.mean(errs)))
                    if obj < best_obj:
                        best_obj = obj
                        best_cfg = {
                            "use_spatial": use_spatial,
                            "alpha_c": alpha_c,
                            "alpha_w": alpha_w,
                            "theta_w": theta_w,
                            "tune_median_miss_km": round(obj[0], 3),
                            "tune_mean_miss_km": round(obj[1], 3),
                        }

    print("Frozen drift config (Tune-only):", best_cfg)

    # Calibrate physical MC uncertainty parameters ONLY on Tune residuals
    tune_preds = []
    ea_list, ec_list, dpred_list, naive_disp_list = [], [], [], []
    for pc in tune_cases:
        xp, yp = integrate_drift(
            pc, best_cfg["alpha_c"], best_cfg["alpha_w"], best_cfg["theta_w"], best_cfg["use_spatial"]
        )
        tune_preds.append((xp, yp))
        d_pred = math.hypot(xp, yp)
        ux, uy = (xp / d_pred, yp / d_pred) if d_pred > 1e-6 else (1.0, 0.0)
        px, py = -uy, ux
        ex, ey = pc["x_true"] - xp, pc["y_true"] - yp
        ea_list.append(ex * ux + ey * uy)
        ec_list.append(ex * px + ey * py)
        dpred_list.append(d_pred)
        naive_disp_list.append(pc["true_disp_km"])

    ea_arr, ec_arr, dp_arr = np.array(ea_list), np.array(ec_list), np.array(dpred_list)
    med_dp = float(np.median(dp_arr))
    lo, hi = dp_arr <= med_dp, dp_arr > med_dp
    mad_a_lo = 1.4826 * float(np.median(np.abs(ea_arr[lo] - np.median(ea_arr[lo])))) if np.any(lo) else 7.0
    mad_a_hi = 1.4826 * float(np.median(np.abs(ea_arr[hi] - np.median(ea_arr[hi])))) if np.any(hi) else 12.0
    mad_c_all = 1.4826 * float(np.median(np.abs(ec_arr - np.median(ec_arr))))
    d_lo = float(np.median(dp_arr[lo])) if np.any(lo) else 10.0
    d_hi = float(np.median(dp_arr[hi])) if np.any(hi) else 30.0

    # Derive physical MC perturbation parameters strictly from Tune dispersion
    if mad_a_hi > mad_a_lo and d_hi > d_lo + 1.0:
        sigma_speed = math.sqrt(max(0.01, (mad_a_hi ** 2 - mad_a_lo ** 2) / (d_hi ** 2 - d_lo ** 2)))
        sigma_speed = min(0.65, max(0.15, sigma_speed))
    else:
        sigma_speed = 0.30
    sigma_eddy_kmh = max(0.15, min(0.80, (0.85 * min(mad_a_lo, mad_c_all)) / 24.0))

    mc_params = {
        "sigma_speed": round(sigma_speed, 4),
        "sigma_deg": 20.0,
        "sigma_eddy_kmh": round(sigma_eddy_kmh, 4),
        "sigma_rw_km_sqrth": 0.25,
        "tune_mad_along_lo_hi": [round(mad_a_lo, 2), round(mad_a_hi, 2)],
        "tune_mad_cross_all": round(mad_c_all, 2),
    }
    print("Calibrated physical MC params (Tune-only):", mc_params)

    # Generate Tune ensembles once -> calibrate HDR target_mass for 70% Tune catch AND select C1 vs C2
    rng_tune = np.random.default_rng(RNG_SEED)
    tune_ensembles = [simulate_physical_mc_ensemble(pc, best_cfg, mc_params, rng_tune) for pc in tune_cases]

    r70_naive_km = float(np.percentile(naive_disp_list, 70))
    naive_area_km2 = math.pi * (r70_naive_km ** 2)

    # Calibrate HDR probability level on Tune ONLY so it achieves >= 70% containment on Tune
    hdr_target_mass = 0.70
    for cand_m in (0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90):
        caught = sum(cloud_hdr_eval(ens, pc["x_true"], pc["y_true"], cand_m)[0] for ens, pc in zip(tune_ensembles, tune_cases))
        if caught / len(tune_cases) >= 0.70:
            hdr_target_mass = cand_m
            break
    tune_hdr_hits = [cloud_hdr_eval(ens, pc["x_true"], pc["y_true"], hdr_target_mass) for ens, pc in zip(tune_ensembles, tune_cases)]
    print(
        f"Tune 70% containment: naive R70={r70_naive_km:.2f} km (area={naive_area_km2:.0f} km^2) | "
        f"HDR level={hdr_target_mass:.2f} catches {sum(x[0] for x in tune_hdr_hits)}/{len(tune_cases)} "
        f"(median area={np.median([x[1] for x in tune_hdr_hits]):.0f} km^2)"
    )

    # Compare (a), (b), C1, C2 on TUNE ONLY
    tune_found_a, tune_found_b, tune_found_c1, tune_found_c2 = [], [], [], []
    for pc, (xp, yp), particles in zip(tune_cases, tune_preds, tune_ensembles):
        trk_a = expanding_square_track(0.0, 0.0, FUEL_KM, TRACK_SPACING_KM)
        trk_b = expanding_square_track(xp, yp, FUEL_KM, TRACK_SPACING_KM)
        trk_c1, _, _ = plan_c1_adaptive_sweep(particles, FUEL_KM, TRACK_SPACING_KM, R_SIGHT_KM)
        trk_c2, _, _ = plan_c2_bayesian_walker(particles, FUEL_KM, TRACK_SPACING_KM, R_SIGHT_KM)

        tune_found_a.append(int(point_to_polyline_dist(pc["x_true"], pc["y_true"], trk_a) <= R_SIGHT_KM))
        tune_found_b.append(int(point_to_polyline_dist(pc["x_true"], pc["y_true"], trk_b) <= R_SIGHT_KM))
        tune_found_c1.append(int(point_to_polyline_dist(pc["x_true"], pc["y_true"], trk_c1) <= R_SIGHT_KM))
        tune_found_c2.append(int(point_to_polyline_dist(pc["x_true"], pc["y_true"], trk_c2) <= R_SIGHT_KM))

    print(
        f"Tune search hits ({len(tune_cases)} buoys, 120 km): "
        f"(a) last-seen sq={sum(tune_found_a)}, (b) drift sq={sum(tune_found_b)}, "
        f"(c1) adaptive sweep={sum(tune_found_c1)}, (c2) bayesian walker={sum(tune_found_c2)}"
    )
    selected_c = "C1" if sum(tune_found_c1) >= sum(tune_found_c2) else "C2"
    print(f"Locked planner (c) from Tune ONLY: {selected_c}")

    # ---- PHASE 2: ONE-SHOT BLIND EVALUATION ON TEST SPLIT ----
    print("\n=== PHASE 2: Blind ONE-SHOT evaluation on TEST split ===")
    rng_test = np.random.default_rng(RNG_SEED + 1)

    rows_out = []
    ya_120, yb_120, yc_120 = [], [], []
    yb_120_transit, yc_120_transit = [], []
    ya_90, yb_90, yc_90 = [], [], []
    ya_150, yb_150, yc_150 = [], [], []
    in_naive_70, in_cloud_70, cloud_areas = [], [], []
    miss_naive_list, miss_pred_list, closer_list = [], [], []

    for pc in test_cases:
        raw = pc["raw"]
        xp, yp = integrate_drift(
            pc, best_cfg["alpha_c"], best_cfg["alpha_w"], best_cfg["theta_w"], best_cfg["use_spatial"]
        )
        d_pred = math.hypot(xp, yp)
        pred_lat, pred_lon = xy_km_to_latlon(xp, yp, pc["lat0"], pc["lon0"])
        miss_naive = pc["true_disp_km"]
        miss_pred = haversine_km(pred_lat, pred_lon, raw["lat_true"], raw["lon_true"])
        closer = int(miss_pred < miss_naive)

        particles = simulate_physical_mc_ensemble(pc, best_cfg, mc_params, rng_test)
        caught_cloud, cloud_area = cloud_hdr_eval(particles, pc["x_true"], pc["y_true"], hdr_target_mass)
        caught_naive = int(miss_naive <= r70_naive_km)

        in_naive_70.append(caught_naive)
        in_cloud_70.append(caught_cloud)
        cloud_areas.append(cloud_area)
        miss_naive_list.append(miss_naive)
        miss_pred_list.append(miss_pred)
        closer_list.append(closer)

        def eval_fuel(fuel_km: float):
            ta = expanding_square_track(0.0, 0.0, fuel_km, TRACK_SPACING_KM)
            tb = expanding_square_track(xp, yp, fuel_km, TRACK_SPACING_KM)
            if selected_c == "C1":
                tc, pod_c, meta_c = plan_c1_adaptive_sweep(particles, fuel_km, TRACK_SPACING_KM, R_SIGHT_KM)
            else:
                tc, pod_c, meta_c = plan_c2_bayesian_walker(particles, fuel_km, TRACK_SPACING_KM, R_SIGHT_KM)
            da = point_to_polyline_dist(pc["x_true"], pc["y_true"], ta)
            db = point_to_polyline_dist(pc["x_true"], pc["y_true"], tb)
            dc = point_to_polyline_dist(pc["x_true"], pc["y_true"], tc)
            return ta, tb, tc, da, db, dc, pod_c, meta_c

        ta, tb, tc, da, db, dc, pod_c, meta_c = eval_fuel(FUEL_KM)
        fa, fb, fc = int(da <= R_SIGHT_KM), int(db <= R_SIGHT_KM), int(dc <= R_SIGHT_KM)
        ya_120.append(fa)
        yb_120.append(fb)
        yc_120.append(fc)

        tb_tr = transit_adjusted_track((0.0, 0.0), tb, FUEL_KM)
        tc_tr = transit_adjusted_track((0.0, 0.0), tc, FUEL_KM)
        fb_tr = int(point_to_polyline_dist(pc["x_true"], pc["y_true"], tb_tr) <= R_SIGHT_KM)
        fc_tr = int(point_to_polyline_dist(pc["x_true"], pc["y_true"], tc_tr) <= R_SIGHT_KM)
        yb_120_transit.append(fb_tr)
        yc_120_transit.append(fc_tr)

        _, _, _, da90, db90, dc90, _, _ = eval_fuel(90.0)
        ya_90.append(int(da90 <= R_SIGHT_KM))
        yb_90.append(int(db90 <= R_SIGHT_KM))
        yc_90.append(int(dc90 <= R_SIGHT_KM))

        _, _, _, da150, db150, dc150, _, _ = eval_fuel(150.0)
        ya_150.append(int(da150 <= R_SIGHT_KM))
        yb_150.append(int(db150 <= R_SIGHT_KM))
        yc_150.append(int(dc150 <= R_SIGHT_KM))

        rows_out.append({
            "platform_code": raw["platform_code"],
            "day": raw["day"],
            "basin": raw["basin"],
            "t_start": raw["t_start"],
            "t_end": raw["t_end"],
            "dt_fcst_h": raw["dt_fcst_h"],
            "lat0": raw["lat0"],
            "lon0": raw["lon0"],
            "lat_true": raw["lat_true"],
            "lon_true": raw["lon_true"],
            "lat_pred": round(pred_lat, 5),
            "lon_pred": round(pred_lon, 5),
            "prior_disp_24h_km": raw["prior_disp_24h_km"],
            "coastal_stencil_nulls": ",".join(raw["coastal_stencil_nulls"]),
            "true_disp_km": round(miss_naive, 2),
            "pred_disp_km": round(d_pred, 2),
            "miss_naive_km": round(miss_naive, 2),
            "miss_pred_km": round(miss_pred, 2),
            "pred_closer": closer,
            "dist_track_a_km": round(da, 2),
            "dist_track_b_km": round(db, 2),
            "dist_track_c_km": round(dc, 2),
            "found_a_120": fa,
            "found_b_120": fb,
            "found_c_120": fc,
            "found_b_120_transit": fb_tr,
            "found_c_120_transit": fc_tr,
            "caught_naive_70": caught_naive,
            "caught_cloud_70": caught_cloud,
            "cloud_area_km2": round(cloud_area, 1),
            "planner_c_param": meta_c.get("n_legs", meta_c.get("n_waypoints")),
            "planner_c_mc_pod": round(pod_c, 3),
        })

    ya = np.array(ya_120)
    yb = np.array(yb_120)
    yc = np.array(yc_120)

    rng_boot = np.random.default_rng(RNG_SEED + 99)
    stats_b_vs_a = paired_gain_stats(yb, ya, rng_boot)
    stats_c_vs_a = paired_gain_stats(yc, ya, rng_boot)
    stats_c_vs_b = paired_gain_stats(yc, yb, rng_boot)

    best_strat = "c" if int(np.sum(yc)) > int(np.sum(yb)) else "b"
    best_vs_a = stats_c_vs_a if best_strat == "c" else stats_b_vs_a
    verdict = "PASS" if (best_vs_a["gain_count"] > 0 and best_vs_a["ci95_rate"][0] > 0.0) else "FAIL"

    basin_summary = {}
    for bname in sorted({r["basin"] for r in rows_out}):
        sub = [r for r in rows_out if r["basin"] == bname]
        basin_summary[bname] = {
            "n": len(sub),
            "median_miss_naive_km": round(float(np.median([r["miss_naive_km"] for r in sub])), 2),
            "median_miss_pred_km": round(float(np.median([r["miss_pred_km"] for r in sub])), 2),
            "pred_closer": sum(r["pred_closer"] for r in sub),
            "found_a": sum(r["found_a_120"] for r in sub),
            "found_b": sum(r["found_b_120"] for r in sub),
            "found_c": sum(r["found_c_120"] for r in sub),
        }

    day_summary = {}
    for dname in sorted({r["day"] for r in rows_out}):
        sub = [r for r in rows_out if r["day"] == dname]
        day_summary[dname] = {
            "n": len(sub),
            "median_miss_naive_km": round(float(np.median([r["miss_naive_km"] for r in sub])), 2),
            "median_miss_pred_km": round(float(np.median([r["miss_pred_km"] for r in sub])), 2),
            "found_a": sum(r["found_a_120"] for r in sub),
            "found_b": sum(r["found_b_120"] for r in sub),
            "found_c": sum(r["found_c_120"] for r in sub),
        }

    coastal_sub = [r for r in rows_out if r["coastal_stencil_nulls"] != ""]
    open_sub = [r for r in rows_out if r["coastal_stencil_nulls"] == ""]
    suspect_jumps = [r for r in rows_out if r["true_disp_km"] > 200.0]

    summary = {
        "verdict": verdict,
        "best_strategy_on_test": best_strat,
        "locked_planner_c_from_tune": selected_c,
        "primary_fuel_km": FUEL_KM,
        "sight_radius_km": R_SIGHT_KM,
        "data_meta": data["meta"],
        "tune_config": best_cfg,
        "tune_mc_params": mc_params,
        "tune_hdr_target_mass": hdr_target_mass,
        "tune_hits_120km": {
            "n": len(tune_cases),
            "a_last_seen_sq": int(sum(tune_found_a)),
            "b_drift_sq": int(sum(tune_found_b)),
            "c1_adaptive_sweep": int(sum(tune_found_c1)),
            "c2_bayesian_walker": int(sum(tune_found_c2)),
        },
        "test_headline": {
            "n_test": len(rows_out),
            "median_miss_naive_km": round(float(np.median(miss_naive_list)), 2),
            "median_miss_pred_km": round(float(np.median(miss_pred_list)), 2),
            "mean_miss_naive_km": round(float(np.mean(miss_naive_list)), 2),
            "mean_miss_pred_km": round(float(np.mean(miss_pred_list)), 2),
            "p90_miss_naive_km": round(float(np.percentile(miss_naive_list, 90)), 2),
            "p90_miss_pred_km": round(float(np.percentile(miss_pred_list, 90)), 2),
            "pred_closer_count": int(sum(closer_list)),
            "pred_closer_pct": round(100.0 * sum(closer_list) / len(rows_out), 1),
            "found_a_last_seen_sq_120km": int(np.sum(ya)),
            "found_b_drift_sq_120km": int(np.sum(yb)),
            "found_c_planner_120km": int(np.sum(yc)),
            "b_vs_a": stats_b_vs_a,
            "c_vs_a": stats_c_vs_a,
            "c_vs_b": stats_c_vs_b,
        },
        "containment_70pct": {
            "tune_naive_r70_km": round(r70_naive_km, 2),
            "naive_circle_area_km2": round(naive_area_km2, 1),
            "test_naive_caught_count": int(sum(in_naive_70)),
            "test_naive_caught_pct": round(100.0 * sum(in_naive_70) / len(rows_out), 1),
            "test_cloud_caught_count": int(sum(in_cloud_70)),
            "test_cloud_caught_pct": round(100.0 * sum(in_cloud_70) / len(rows_out), 1),
            "median_cloud_area_km2": round(float(np.median(cloud_areas)), 1),
            "mean_cloud_area_km2": round(float(np.mean(cloud_areas)), 1),
            "median_area_ratio_vs_naive": round(float(np.median(cloud_areas) / naive_area_km2), 3),
            "mean_area_ratio_vs_naive": round(float(np.mean(cloud_areas) / naive_area_km2), 3),
        },
        "secondary_stress_tests": {
            "transit_from_last_seen_120km": {
                "found_a": int(np.sum(ya)),
                "found_b_with_transit": int(sum(yb_120_transit)),
                "found_c_with_transit": int(sum(yc_120_transit)),
                "b_transit_vs_a": paired_gain_stats(np.array(yb_120_transit), ya, rng_boot),
                "c_transit_vs_a": paired_gain_stats(np.array(yc_120_transit), ya, rng_boot),
            },
            "fuel_90km": {
                "found_a": int(sum(ya_90)),
                "found_b": int(sum(yb_90)),
                "found_c": int(sum(yc_90)),
                "b_vs_a": paired_gain_stats(np.array(yb_90), np.array(ya_90), rng_boot),
                "c_vs_a": paired_gain_stats(np.array(yc_90), np.array(ya_90), rng_boot),
            },
            "fuel_150km": {
                "found_a": int(sum(ya_150)),
                "found_b": int(sum(yb_150)),
                "found_c": int(sum(yc_150)),
                "b_vs_a": paired_gain_stats(np.array(yb_150), np.array(ya_150), rng_boot),
                "c_vs_a": paired_gain_stats(np.array(yc_150), np.array(ya_150), rng_boot),
            },
        },
        "coastal_diagnostic": {
            "open_ocean_n": len(open_sub),
            "open_ocean_median_miss_pred_km": round(float(np.median([r["miss_pred_km"] for r in open_sub])), 2) if open_sub else None,
            "near_coast_stencil_null_n": len(coastal_sub),
            "near_coast_median_miss_pred_km": round(float(np.median([r["miss_pred_km"] for r in coastal_sub])), 2) if coastal_sub else None,
        },
        "suspect_post_t0_jumps_gt_200km_kept_in_test": [
            {"platform_code": r["platform_code"], "day": r["day"], "basin": r["basin"], "true_disp_km": r["true_disp_km"], "miss_pred_km": r["miss_pred_km"]}
            for r in suspect_jumps
        ],
        "basin_summary": basin_summary,
        "day_summary": day_summary,
        "all_test_rows": rows_out,
    }

    OUT_JSON.write_text(json.dumps(summary, indent=2), encoding="utf-8")

    with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows_out[0].keys()))
        writer.writeheader()
        writer.writerows(rows_out)

    print("\n" + "=" * 92)
    print(f"FINAL VERDICT: {verdict} (Best strategy = ({best_strat}), Test N = {len(rows_out)} unique buoys)")
    print("=" * 92)
    print(f"Drift accuracy (24h hidden): Naive median={summary['test_headline']['median_miss_naive_km']} km "
          f"-> Model median={summary['test_headline']['median_miss_pred_km']} km "
          f"| Model closer: {summary['test_headline']['pred_closer_count']}/{len(rows_out)} ({summary['test_headline']['pred_closer_pct']}%)")
    print(f"120 km search (2 km sight): (a) Last-seen sq = {np.sum(ya)}/{len(rows_out)} | "
          f"(b) Drift sq = {np.sum(yb)}/{len(rows_out)} | (c) Planner ({selected_c}) = {np.sum(yc)}/{len(rows_out)}")
    print(f"  (b) vs (a): gain={stats_b_vs_a['gain_count']:+d} ({stats_b_vs_a['gain_pct_pts']:+.2f} pp), "
          f"95% CI={stats_b_vs_a['ci95_pct_pts']} pp (count {stats_b_vs_a['ci95_count']}), "
          f"McNemar p={stats_b_vs_a['mcnemar_exact_p']} [n10={stats_b_vs_a['mcnemar_n10_model_only']}, n01={stats_b_vs_a['mcnemar_n01_base_only']}]")
    print(f"  (c) vs (a): gain={stats_c_vs_a['gain_count']:+d} ({stats_c_vs_a['gain_pct_pts']:+.2f} pp), "
          f"95% CI={stats_c_vs_a['ci95_pct_pts']} pp (count {stats_c_vs_a['ci95_count']}), "
          f"McNemar p={stats_c_vs_a['mcnemar_exact_p']} [n10={stats_c_vs_a['mcnemar_n10_model_only']}, n01={stats_c_vs_a['mcnemar_n01_base_only']}]")
    print(f"  (c) vs (b): gain={stats_c_vs_b['gain_count']:+d} ({stats_c_vs_b['gain_pct_pts']:+.2f} pp), "
          f"95% CI={stats_c_vs_b['ci95_pct_pts']} pp, "
          f"McNemar p={stats_c_vs_b['mcnemar_exact_p']} [n10={stats_c_vs_b['mcnemar_n10_model_only']}, n01={stats_c_vs_b['mcnemar_n01_base_only']}]")
    print(f"70% HDR Cloud: caught {summary['containment_70pct']['test_cloud_caught_count']}/{len(rows_out)} "
          f"({summary['containment_70pct']['test_cloud_caught_pct']}%) | "
          f"median area = {summary['containment_70pct']['median_cloud_area_km2']} km^2 "
          f"({100*summary['containment_70pct']['median_area_ratio_vs_naive']:.1f}% of naive {summary['containment_70pct']['naive_circle_area_km2']} km^2)")
    print("\nBasin breakdown:")
    for bname, bs in basin_summary.items():
        print(f"  {bname:16s} | n={bs['n']:3d} | naive={bs['median_miss_naive_km']:5.1f}km -> pred={bs['median_miss_pred_km']:5.1f}km | "
              f"closer={bs['pred_closer']:3d}/{bs['n']:<3d} | hits a/b/c = {bs['found_a']}/{bs['found_b']}/{bs['found_c']}")
    print("\nDay breakdown:")
    for dname, ds in day_summary.items():
        print(f"  {dname} | n={ds['n']:3d} | naive={ds['median_miss_naive_km']:5.1f}km -> pred={ds['median_miss_pred_km']:5.1f}km | "
              f"hits a/b/c = {ds['found_a']}/{ds['found_b']}/{ds['found_c']}")
    print("\nStress tests:")
    tr = summary["secondary_stress_tests"]["transit_from_last_seen_120km"]
    print(f"  Transit-included 120km: a={tr['found_a']}, b_transit={tr['found_b_with_transit']} "
          f"(95% CI {tr['b_transit_vs_a']['ci95_pct_pts']} pp), c_transit={tr['found_c_with_transit']} "
          f"(95% CI {tr['c_transit_vs_a']['ci95_pct_pts']} pp)")
    f90 = summary["secondary_stress_tests"]["fuel_90km"]
    f150 = summary["secondary_stress_tests"]["fuel_150km"]
    print(f"  90 km fuel : a={f90['found_a']}, b={f90['found_b']} (CI {f90['b_vs_a']['ci95_pct_pts']} pp), c={f90['found_c']} (CI {f90['c_vs_a']['ci95_pct_pts']} pp)")
    print(f"  150 km fuel: a={f150['found_a']}, b={f150['found_b']} (CI {f150['b_vs_a']['ci95_pct_pts']} pp), c={f150['found_c']} (CI {f150['c_vs_a']['ci95_pct_pts']} pp)")
    print(f"\nSaved full JSON: {OUT_JSON}")
    print(f"Saved full CSV : {OUT_CSV}")


if __name__ == "__main__":
    main()
