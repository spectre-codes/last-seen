#!/usr/bin/env python3
"""Packs what the proof scene needs from the 173-row test table (data/last_seen_test_buoys.csv) into src/data/proof.json.

Positions only, and the verdicts of the Python evaluation. The page runs both searches again itself; a test compares.
"""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
rows = list(csv.DictReader((ROOT / "data/last_seen_test_buoys.csv").open()))
f = lambda r, *k: [float(r[x]) for x in k]
out = [{"id": r["platform_code"], "basin": r["basin"], "start": r["t_start"], "hours": float(r["dt_fcst_h"]),
        "from": f(r, "lat0", "lon0"), "to": f(r, "lat_true", "lon_true"), "app": f(r, "lat_pred", "lon_pred"),
        "km": float(r["true_disp_km"]), "expected": float(r["pred_disp_km"]), "miss": float(r["miss_pred_km"]),
        "found": [int(r["found_a_120"]), int(r["found_b_120_transit"])]} for r in rows]
(ROOT / "src/data/proof.json").write_text("[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in out) + "\n]\n")
print(len(out), "buoys;", sum(r["found"][0] for r in out), "and", sum(r["found"][1] for r in out), "found")
