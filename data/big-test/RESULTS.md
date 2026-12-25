# LAST SEEN: the big test
25 Dec 2026. The numbers in sections 1, 2, 3, 5, 6 and 7 come from `RESULTS.json` or `EXTRA.json`, except those of the first 173. An independent check is in `CHECK.md`: the main numbers hold, and this page is corrected after it.

The plan (`PROTOCOL.md`) was written before any prediction was run. It asked for all buoys together. The choice to put surface buoys in the headline (`PROTOCOL_ADDENDUM.md`) was made after we saw the TUNE half and before TEST. There is no outside time stamp for that. For all buoys together the new method gains 17.1 points over the last seen point in place of 23.8, and 10.9 over the app in place of 11.0.

## 1. Same diesel, more found
120 km tank, sight 2 km each side, 24 h drift. TEST half: **4,564 drifts of 238 surface buoys**, June to October 2022. The new method was learned on other buoys in earlier months.

| Method | Found | Median miss |
|---|---:|---:|
| Search around the last seen point | 31.9% | 17.0 km |
| LAST SEEN as it is today | 44.7% | 13.1 km |
| New drift, same square | 52.8% | 11.1 km |
| **New drift, line search** | **55.6%** | 11.1 km |

- Today's app against the last seen point: **+12.8 points** (95% range 9.6 to 15.8).
- New method against today's app: **+11.0 points** (9.4 to 12.5).
- New method against the last seen point: **+23.8 points** (20.7 to 26.8).

## 2. The first 173 were not luck
Today's app was tuned on 2026 buoys, so all of 2022 is new to it. On all **23,338** surface drifts (759 buoys) it finds **45.7%** against **31.0%**. The first 173 gave 45.7% (79) and 31.8% (55).

A test of only 173 is shaky, though: 95% of random groups of 173, drawn from the 238 TEST buoys, showed gains from 1.7 to 20.5 points.

## 3. What the new method is
Four fitted numbers (a length and a turn for the current, the same for the wind) and a simple route. No AI. If the predicted drift is under 7 km (14% of cases) it still uses the square.
1. Move the boat with about 66 to 70% of the predicted current path, in place of today's 115%.
2. Add wind: about 0.6 km a day for each 1 m/s, turned slightly to the right in the north and to the left in the south.
3. Search in parallel lines across the drift, starting 8 km before the predicted point. This is the known "creeping line" pattern.

It works with the app's own five current points: 55.2% in place of 55.6%. So the app needs one new input: wind. `new_method.py` holds it, with 24 reference cases.

## 4. Machine learning: a small gain, not yet confirmed
Gradient boosting on 17 plain numbers added nothing (11.02 km against 11.04 km). A net that also sees the **map of currents** around the boat, with more drifts, did: 59.1% against 55.9% for the formula, +3.2 points (95% range 2.4 to 4.1). Measured on the TUNE half with buoys kept apart, 7,425 drifts. TEST stayed closed. The full run is `ml/LAST_SEEN_ML.ipynb`, with a pass rule fixed in `ml/ML_PLAN.md`.

## 5. The cloud is now honest
How often the true position is inside the predicted area (1,500 TEST drifts):

| Area should hold | Today | New |
|---:|---:|---:|
| 50% | 52.6% | 50.7% |
| 80% | 78.4% | 80.5% |
| 90% | 86.6% | 90.3% |
| 95% | 90.7% | 94.7% |

## 6. A new lead: let the sea correct the model
If another buoy within 25 km drifted the day before, its error corrects ours: found goes from **43.6% to 58.9%** (+15.3 points, 95% range 6.5 to 22.6 when linked buoys are grouped). Small test: 406 daily drifts of only 42 buoys. Beyond 50 km it is no use.

This suggests that a float near the scene could help. We measured it only for buoys that had already drifted for a day, not for a float thrown in during the search. The coast guard already uses such floats (datum marker buoys). This is the best question for January.

## 7. Where we lose or do not know
- Buoys that still carry the 15 m deep sail move with deeper water. For all buoys together (6,987 drifts): last seen 36.1%, today 42.3%, new 53.2%.
- If the sea moves the target under 10 km, searching the last seen point still wins: 98% against 72%. Nobody knows this in advance. By **predicted** drift the new method wins in every group.
- Over 40 km of true drift the new method finds 16.0%, today's app 18.5% (difference not clear: range -6.4 to 1.3).
- Indian Ocean is the hardest: 37.7%. Almost no surface buoys near Pakistan in the test, so nothing is proven for the Arabian Sea.
- With a 300 km tank the old square is slightly better than lines (79.6% against 77.8%).
- Buoys, not boats. Currents and wind after the fact, not forecasts. The target stands still during the search.
- The path from the last seen point to the search area counts as searched.

## 8. Why this matters in research
A review of October 2026, [Hong and Kim](https://www.mdpi.com/2077-1312/14/20/1886), says that better drift prediction does not automatically mean better search, and asks for shared cases that test both together. That is what this test is. Cite it.

Closest work found: [He and Yan, 9 Dec 2026](https://doi.org/10.3390/jmse14242398): 1,352 drifters, calibrated search regions, learns from the buoy's own past track. A missing boat gives no such track, and I saw no fuel limit in the abstract. Read it in full before the paper. Also [OceanBench](https://scholarbro.com/p/5422-oceanbench-a-benchmark-for-data-driven-global-ocean-forecasting-syste) for ocean forecasts. Never write "first".

## 9. Checks done
- A second program gives the same answers for the 55.2% version from the same sampled currents and wind.
- A separate checker with its own code read the raw data again for 2,952 random TEST cases: 1 to 3 disagreements for each method.
- No shared buoys between TUNE and TEST. The last TUNE drift ends on 1 June, the first TEST drift starts on 6 June.
- **Known error:** the current grid is almost certainly placed half a cell (about 4.6 km) off. The shift seems to come from Open-Meteo's own grid definition, so the app gets it too. Corrected, the app finds 43.9% in place of 44.9%, and the new method 55.3% in place of 55.1% (2,945 cases). The conclusion stays.
- 76 TEST cases without current data were dropped. If both methods miss all of them: app 43.9%, new 54.7%.
- `core.py` is a rewrite of the app's method. It has not been shown to give 55 and 79 on the first 173. The Antigravity job checks that.

## 10. Data and terms
NOAA Global Drifter Program hourly v2.01.1 (DOI 10.25921/x46c-3620). Currents: MeteoFrance SMOC through Open-Meteo, CC BY 4.0. Wind: ERA5, Copernicus Climate Change Service, through Open-Meteo.
Scripts are in `scripts/`, as they ran, with their working paths. They need cleaning before publishing. Order: ex, cases, dl, dlw, sample, wind, route3, test, extra, verify, fig. For section 6 also: allcases, sample_all, wind (all cases), near, n3.
