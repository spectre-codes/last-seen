# 2022 inputs for LAST SEEN

Real buoy tracks and the currents at the app's five points, for 23,338 drifts of 24 hours by 759 buoys, January to October 2022. This folder holds inputs and true positions. It holds no result of the app.

Check that everything arrived whole: `node check_files.mjs`

## Files

| File | What it is |
|---|---|
| `cases.csv` | One row per drift |
| `currents.i8.gz` | Currents for the same rows, in the same order |
| `dropped_cases.csv` | 391 surface drifts left out because current data was missing |
| `read_inputs.mjs` | A reader for Node, no packages needed |
| `check_files.mjs`, `expected.json`, `reference_cases.json` | The check |

### cases.csv
- `index`: 0 to 23337, the position in `currents.i8.gz`
- `buoy_id`: NOAA Global Drifter Program id
- `start_utc`: always 00:00 UTC. The true position is exactly 24 hours later.
- `lat0`, `lon0`: position at the start, degrees north and east, -180 to 180
- `lat_true_24h`, `lon_true_24h`: position 24 hours later. **Use these two for the truth.**
- `true_dx_km` (east), `true_dy_km` (north): the same drift in the simple formula of the old test, `dx = dlon * 111.32 * cos(mean lat)`, `dy = dlat * 110.9`. Only for comparison. It differs from the WGS84 shape by 0.02 km in the middle and 0.33 km at most.
- `half`: `TEST` (4,564 drifts, the old test half), `TUNE` (7,329) or `OTHER`. The app was not tuned on any of them.

### currents.i8.gz
- After unpacking: 5,834,500 signed bytes (int8), no header.
- One value = byte * 0.05, in m/s. The byte -128 means missing. There are none.
- Order, slowest to fastest: `index`, component, point, hour.
- Position of a value: `index * 250 + (component * 5 + point) * 25 + hour`
- Component: 0 = u, water going TO the east. 1 = v, water going TO the north.
- Point: 0 = centre, 1 = north, 2 = south, 3 = east, 4 = west.
- North and south lie 0.35 degrees of latitude from the centre. East and west lie 0.35 / max(cos(lat0), 0.25) degrees of longitude from it.
- Hour: 0 to 24 after `start_utc`, so 25 values.
- Each value is the nearest cell of the 1/12 degree grid, not interpolated. The source stores steps of 0.05 m/s, so nothing was lost by packing.

## Which drifts are in
Same choice as the old test, so the two can be compared: every hourly position exists, at most 3 hours to a real fix at start and end, latitude under 70 degrees, at most one start per buoy in 5 days, the buoy had lost its 15 m deep sail for all 24 hours, and current data exists at the five points and along the way.

391 of 23,729 surface drifts had no complete current data: 362 at one of the five points, 29 along the way. Leaving them out helps the app a little, because most of them moved little: the median is 6.4 km.

## Checks done on 25 December 2026
| Check | Result |
|---|---|
| Drifts and buoys, against the old `RESULTS.json` | 23,338 and 759, the same |
| The 24 reference cases: start, truth, all 250 currents each | 24 of 24 exactly the same |
| The old Python copy of the app, run on these packed files | gives its old two shares again, 31.0% and 45.7%, equal to 4 decimals |
| The 4,564 rows of the old `test_points.csv`: position, truth, drift, both found flags | 0 differences beyond rounding |
| The same old copy typed again in JavaScript, read through `read_inputs.mjs` | the same two shares, so Node reads the file the right way round |
| 400 random drifts against the raw current files, with separate code | 100,000 values compared, 0 different |
| 25 random drifts against the raw NOAA table | 25 of 25 the same |

**The shares 31.0% and 45.7% belong to the old copy, not to the app.** They show only that this file holds the same inputs. Never show them as a result. The app's own 2022 result does not exist until the app has run on this file.

## Known limits
- Buoys, not boats.
- Currents after the fact (analysis), not forecasts.
- The current grid that we read is probably placed half a cell off, about 4.6 km. The cause seems to lie in the source's own grid definition, so the app's live data and the 173 buoys most likely have the same shift.
- The app gets speed and direction from the Open-Meteo API, which rounds them. These files come from the same model in Open-Meteo's public archive, as u and v. Tiny differences are possible.

## Sources
- Buoys: NOAA Global Drifter Program, hourly, v2.01.1, doi:10.25921/x46c-3620
- Currents: MeteoFrance SMOC through Open-Meteo, CC BY 4.0, public bucket `openmeteo`, chunks 1266 to 1286
