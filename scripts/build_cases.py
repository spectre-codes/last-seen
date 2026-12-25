"""The 173 tested buoys with their ocean currents, for the page: public/cases.json.
Copied field by field from data/real_buoy_dataset_2026.json, nothing worked out and nothing rounded. A unit test compares the two."""
import json, pathlib

root = pathlib.Path(__file__).parent.parent
KEEP = ['platform_code', 'day', 'basin', 't_start', 't_end', 'lat0', 'lon0', 'lat_true', 'lon_true', 'dt_fcst_h', 'hours_utc', 'marine_stencil', 'coastal_stencil_nulls']
cases = json.loads((root / 'data/real_buoy_dataset_2026.json').read_text())['test']
out = json.dumps([{k: c[k] for k in KEEP} for c in cases], separators=(',', ':'))
(root / 'public/cases.json').write_text(out)
print(len(cases), 'buoys,', len(out), 'bytes')
