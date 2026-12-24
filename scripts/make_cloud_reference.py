#!/usr/bin/env python3
"""Mean and spread of the drift cloud from the original numpy code, 50,000 particles, 10 buoys.

Run from the repo root: python3 scripts/make_cloud_reference.py
Writes data/cloud_reference.json, which the TypeScript and GPU clouds are tested against.
"""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "reference"))
sys.dont_write_bytecode = True
import evaluate_last_seen as ref  # noqa: E402

CFG = {"alpha_c": 1.15, "alpha_w": 0.0, "theta_w": 0.0, "use_spatial": True}
MC = {"sigma_speed": 0.4061, "sigma_deg": 20.0, "sigma_eddy_kmh": 0.2864, "sigma_rw_km_sqrth": 0.25}
N = 50_000

test = json.loads((ROOT / "data/real_buoy_dataset_2026.json").read_text())["test"]
# The three story buoys, then every 25th buoy in file order.
story = ["5501724", "7810887", "7810646"]
ids = story + [c["platform_code"] for c in test[::25] if c["platform_code"] not in story][:7]
rng = np.random.default_rng(20261225)
out = []
for pid in ids:
    case = next(c for c in test if c["platform_code"] == pid)
    p = ref.simulate_physical_mc_ensemble(ref.preprocess_case(case), CFG, MC, rng, n_mc=N, n_steps=24)
    out.append({"id": pid, "mean": p.mean(axis=0).round(4).tolist(), "std": p.std(axis=0).round(4).tolist()})
(ROOT / "data/cloud_reference.json").write_text(json.dumps({"n": N, "steps": 24, "buoys": out}, indent=1) + "\n")
print(f"{len(out)} buoys written")
