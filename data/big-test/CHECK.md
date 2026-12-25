# Independent check of the big test
25 Dec 2026, 17:09 to 17:20 UTC. Own code (`mine.py`, `ev.py`, `a.py` and others in this folder), nothing imported from the project. Currents and wind were read again from the raw `.om` files, distances on the WGS84 shape, search paths cut at 120.0 km and tested every 25 m.

**Verdict: the main numbers hold. No leak found. One real input error (the current grid sits half a cell off), which does not change the result. Several sentences need fixing.**

## 1. Numbers, same cases (2,952 random TEST cases, 232 buoys)
| Method | Mine | Theirs, same cases | Cases that disagree | Claimed on all 4,564 |
|---|---:|---:|---:|---:|
| Last seen point | 31.2% | 31.2% | 1 | 31.9% |
| Today's app | 45.0% | 45.0% | 2 | 44.7% |
| New drift, square | 52.7% | 52.7% | 3 | 52.8% |
| New drift, lines | 55.5% | 55.5% | 2 | 55.6% |
| `new_method.py` | 55.2% | 55.3% | 1 | 55.2% |

- Coefficients fitted again by me on 3,948 random TUNE cases: 55.2% (full field), 55.3% (five points). So the result does not hang on their fit.
- Gains, resampling buoys: app minus last seen 13.8 (10.4 to 17.1), new minus app 10.5 (8.5 to 12.5), new minus last seen 24.3 (20.9 to 27.6). Resampling start weeks gives about the same.
- All of 2022, 1,970 random surface cases: last seen 31.8%, app 46.1% (claimed 31.0% and 45.7% on 23,338).
- The gain is there in each of the five TEST months (new 54.3 to 56.2%, app 41.9 to 46.3%).
- Most of the gain over the app comes from making the drift shorter. Without wind the lines still find 53.0%; wind adds about 2 points.

## 2. Problems, most serious first
1. **The current grid is half a cell off.** Assumed first cell centre: -80+1/24, -180+1/24. Real: almost certainly -80, -180.
   - 2,041 rows of 1/12 degree from -80 end exactly at 90 N. With the assumed start the last row would be at 90.04 N, which does not exist.
   - Land and sea cells against the Natural Earth 1:10m coast, 25 shifts tried: mismatch is lowest at half a cell south and west (0.50%), against 0.65% as assumed.
   - The offset comes from Open-Meteo's own source code (`MfWaveDomain.swift` adds half a cell on purpose), so the app most likely gets it through the API too. The coast test contradicts it. I did not see the grid file of the original Copernicus product. Size: 4.6 km north-south, up to 4.6 km east-west.
   - Effect is small. App 44.9% as is, 43.9% with the right cells. `new_method.py` 55.1% and 55.3%. Full field version, fitted again: 55.2% and 55.5% (all on about 2,945 TEST cases).
2. **The headline group was changed after TUNE was seen.** PROTOCOL.md asked for all buoys. The addendum made it surface buoys only. The reason is fair and the addendum says so, but section 1 of RESULTS.md does not. For all buoys the new method gains 17.1 points over last seen, not 23.8 (over the app: 10.9, nearly the same as 11.0).
3. **The hashes do not prove the order.** Addendum, hash file, `test.py` and `test_surface.npz` were all written within about 2 seconds (17:02:19 to 17:02:21). Nothing suggests cheating, and my refit gives the same result, but an outsider cannot verify "before".
4. **Dropped cases favour the new method a little.** 76 of 4,640 TEST cases have no current data at the five points or along the path. Their median true drift is 3.5 km and searching the last seen point finds 73.7% of them. If the app and the new method fall back to the last seen point there: 32.5%, 45.1%, 55.9%. If they miss all 76: 32.5%, 43.9%, 54.7%. The conclusion stays.
5. **Section 6 is thin.** My rerun gives the same 406 cases, 42 buoys, 43.6% to 58.9%. But buoys that help each other are not independent: resampling the 33 linked groups, the gain is 15.3 (6.5 to 22.6), not 8.0 to 22.0. Two buoys give 55 of the 406 cases. It holds. (This rerun used their sampled currents and wind.)
6. **"Today's app" is a rewrite of the app's method in `core.py`.** Nothing in the folder shows it gives 55 and 79 on the 173 buoys. Not checked here.
7. Pass rule in PROMPT_ANTIGRAVITY_NEW.txt ("more than 79") is weak. If the claim is right, about 96 of 173 should be found. 80 would pass and not confirm an 11 point gain.

## 3. Looked for and not found
- Shared buoys TUNE/TEST: 0. TUNE starts 1 Jan to 31 May, TEST starts 6 June to 30 Oct.
- True position or later data in the prediction: none, apart from the disclosed currents and wind of the same 24 h.
- Sail filter: all 4,640 TEST cases without a sail at the start stay without it, so nothing from during the drift is used.
- Made-up positions: 97% of start and end hours have gap 0, which I read as a fix at that hour. 3 cases look doubtful. 14% have a straight run of 3 h or more inside the 24 h; without them and without position jumps: 31.3%, 44.3%, 55.7%.
- 7 cases have a jump faster than 3 m/s (one 23 m/s), so bad positions. No effect on the result.

## 4. Grid shift on TUNE (3,946 surface cases, refitted for each shift)
Mean error in km. Shift in cells, + is north or east.

| North shift | East shift | Mean error |
|---:|---:|---:|
| 0 (as assumed) | 0 | 12.944 |
| +0.5 | 0 | 13.031 |
| **-0.5** | 0 | **12.912** |
| 0 | +0.5 | 12.973 |
| 0 | -0.5 | 12.953 |
| -0.5 | -0.5 | 12.917 |
| +0.5 | +0.5 | 13.059 |
| +1 | 0 | 13.167 |
| -1 | 0 | 12.921 |
| 0 | +1 | 13.028 |
| 0 | -1 | 12.999 |

The buoys alone cannot decide: -0.5/-0.5 is better by 0.03 km (range -0.09 to +0.03). They point the same way as the coast test, which decides it.

## 5. Sentences to correct in RESULTS.md
1. "Every number here comes from `RESULTS.json` or `EXTRA.json`." Not true for section 4, the checks in section 9 and the first 173. Write: "The numbers in sections 1, 2, 5, 6 and 7 come from `RESULTS.json` or `EXTRA.json`, except those of the first 173. The rest come from script output that was not saved."
2. "Two numbers and a simpler route." Write: "Four fitted numbers (a length and a turn for current, the same for wind) and a route with a few fixed rules. If the predicted drift is under 7 km (14% of cases) it still uses the square."
3. "So the app needs no new data source, only wind." Write: "So the app needs one new input: wind."
4. "A second program in plain Python gives the same share found, 0 disagreements in 4,564." Write: "For the 55.2% version, a second program gives the same answer from the same sampled currents and wind. A separate check that read the raw data again agrees on 2,952 cases, with 1 to 3 disagreements per method."
5. "Not checked: whether the published current grid is shifted by half a cell." Write: "The grid is almost certainly shifted by half a cell (coast test). The shift seems to come from Open-Meteo's grid definition. With it corrected the app finds 43.9% in place of 44.9% and the new method 55.3% in place of 55.1% (2,945 cases)."
6. "a search boat could throw in a cheap GPS float and correct the plan ... What we add is the measured gain with limited fuel." Not measured: the test used buoys that had already drifted for a full day before the loss. Write: "This suggests that a float near the scene could help. We measured it only for buoys that had already drifted for a day, not for a float thrown in during the search."
7. "random groups of 173 buoys showed gains from 1.7 to 20.5 points." Write: "95% of random groups of 173, drawn from the 238 TEST buoys, showed gains from 1.7 to 20.5 points."
8. "The plan was written before the test." Add: "The choice of surface buoys only was made after we saw the TUNE half. For all buoys the gain over the last seen point is 17.1 points. There is no outside time stamp."
9. "6 days between them." Write: "the last TUNE drift ends on 1 June, the first TEST drift starts on 6 June".
10. "Over 40 km of true drift the new method finds 16.0%, today's app 18.5%." Correct, but add: "difference not clear (-2.6 points, range -6.4 to 1.3)".

## 6. Not checked
Section 4 (machine learning), section 5 (cloud), tanks other than 120 km, ocean regions, the papers in section 8, and the app's own code.
