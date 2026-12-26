# LAST SEEN

[![Test, build and deploy](https://github.com/spectre-codes/last-seen/actions/workflows/deploy.yml/badge.svg)](https://github.com/spectre-codes/last-seen/actions) 89 unit tests and 74 browser tests

**A boat is missing. You have one tank of diesel. Where would you look?**

LAST SEEN works out where the sea carried a drifting boat and turns that into a search that fits your fuel. It is tested on real NOAA drifting buoys, and your browser runs the test on the 173 buoys of 2026 again.

**Live:** [spectre-codes.github.io/last-seen](https://spectre-codes.github.io/last-seen/) · **Sealed predictions:** [last-seen-sealed](https://github.com/spectre-codes/last-seen-sealed)

> **Call the coast guard or rescue service first.** This is a student project. It has never been used on a real missing boat.

## Try it in two minutes

1. Open the live link and press the one button, **Search where it was last seen**.
2. Watch the tank. Then the app searches with the same diesel.
3. At the end take **Another real buoy** and try to beat the app.
4. Open [the proof page](https://spectre-codes.github.io/last-seen/#/proof). It runs all 173 test buoys again in your browser and says how long that took.

## Results

Same fuel for both searches: 120 km, sight 2 km to each side, about 24 hours of drift. The trip to the search area is paid from the tank.

| Test | Drifts | Around the last seen point | LAST SEEN |
|---|---:|---:|---:|
| 2026, June to December, unseen buoys | 173 | 55 (31.8%) | **79 (45.7%)** |
| 2022, January to October, surface buoys | 23,338 | 7,134 (30.6%) | **11,677 (50.0%)** |

The settings were tuned on 55 other buoys from early 2026. Nothing was changed for 2022. The gain is 13.9 points in 2026 (95% range 4.5 to 23.3) and 19.5 points in 2022 (17.7 to 21.2). 391 more drifts of 2022 had gaps in the current data. If they all count as misses for the app, it is 49.2% against 31.1%.

### Where it loses

**One check failed.** On 25 December 2026 the app's model ran on 68 buoys that had never been used before, on 8 days of 2026, with the same fuel and the trip paid from the tank. **The app found 16 and the last seen point 18.** The check was planned before its data was downloaded, and its result file marks the main claim as failed. The sample is small: the 95% range of the difference goes from 11 points worse to 20 points better. The 2022 test above is much larger, with 23,338 drifts. [Result file](https://github.com/spectre-codes/last-seen-sealed/blob/main/research/new_days/results.json): `strictly_new_buoys`, `found_a` and `found_b_transit`. The same file counts 264 buoys in all, but most of them had been used before, so that count is not a new result.

| How far the buoy really went (173 test) | Buoys | Last seen point | LAST SEEN |
|---|---:|---:|---:|
| Under 10 km | 48 | **46** | 24 |
| 10 to 20 km | 55 | 9 | **29** |
| 20 to 40 km | 50 | 0 | **23** |
| 40 km and over | 20 | 0 | **3** |

| How far the buoy really went (2022 test) | Drifts | Last seen point | LAST SEEN |
|---|---:|---:|---:|
| Under 10 km | 5,333 | **5,236** | 3,213 |
| 10 to 20 km | 8,348 | 1,898 | **4,516** |
| 20 to 40 km | 7,860 | 0 | **3,571** |
| 40 km and over | 1,797 | 0 | **377** |

You cannot know the real drift before you search. This is the same count by what the model expected:

| How far the model expected (173 test) | Buoys | Last seen point | LAST SEEN |
|---|---:|---:|---:|
| Under 10 km | 25 | **16** | 14 |
| 10 to 20 km | 67 | 26 | **36** |
| Over 20 km | 81 | 13 | **29** |

- The app never finds 94 of the 173.
- Median miss: 13.1 km in 2026 and 11.9 km in 2022. If you assume that the buoy never moved: 15.6 km and 17.4 km.
- In the North Atlantic the app helps little: of the 173 it finds 8 of 25, the simple search 6.
- The 2022 test holds only buoys that had lost their 15 m deep sail. Buoys that still carry it move with deeper water. The app was not run on those from 2022.

### Tried, not in the app

A formula that adds wind and searches in parallel lines found 87 of the 173 buoys of 2026, against 79 for the app. That is too small a difference to be sure (p = 0.24), so it stays out.

### A mistake we caught

The earlier 2022 test ran on a copy of the model, not on the app. A check showed that the two did not match, so those numbers were dropped. The table above comes from the app's own code. The old files are kept in [data/big-test](data/big-test) with a note.

## How it works

1. Read hourly currents at the last position and at four points around it.
2. Move the boat in half-hour steps for 24 hours. One number, 1.15 times the current, was tuned on the 55 buoys and then locked.
3. Do that 100,000 times with small random errors. In the film each run becomes one small light. The wider they are spread, the less sure the answer is.
4. Travel to the predicted place and search in a growing square until the tank is empty.

The search tool also keeps fuel for the way home and a reserve, and gives headings and minutes instead of GPS points, because the search boat drifts with the same water. In our simulation with a 15 km/h boat and a target that keeps drifting, a pattern steered by compass finds 80 and the same pattern on fixed GPS points 67.

Everything runs in the browser, drawn live with three.js and WebGL2. There is no server, no account and no key. The search tool asks Open-Meteo for the place you give it, and nobody else.

## What is in it

| | |
|---|---|
| **The film** (`#/`) | One story in 81 seconds, about NOAA buoy 7810887, which drifted 69.7 km. |
| **Two more days** (`#/pacific`, `#/atlantic`) | In the Pacific the app finds the buoy. In the North Atlantic it is 107.5 km off, its worst miss of all, and finds nothing. All three were chosen to tell a story; the proof is in the next row. |
| **All 173 buoys** (`#/proof`) | Drawn from one starting point, found and not found. Under them the drifts of 2022. |
| **Beat the app** (`#/beat`) | One of the 173, drawn at random, misses included. You tap the sea where you would search. The current carries a boat away, as the model works it out. Then you and the app search with the same diesel, and it ends beside the buoy. The sea and the boats are drawn, and the distances are shrunk; the page says so. |
| **Predictions made in advance** (`#/sealed`) | Rounds that are written down, fingerprinted and time-stamped before the answers exist. They live in a repository of their own, `last-seen-sealed`, and are read live. If they cannot be loaded, the page shows a stored copy with its date and says so. |
| **Plan a search** (`#/search`) | Any sea between 70° south and 70° north. You get a place to go, legs to steer by compass and clock, and a card to print in English and Urdu. Three practice searches work without a network, on ocean data stored on 25 December 2026. |

Four labels say what you are looking at: real data (buoys, currents), model (drift), calculated (the search, no boat went out), drawn (the boat, the sea). Without WebGL the same page shows its results, the game and the search tool as plain 2D maps.

**Speed**, measured on a Lenovo ThinkBook 14 G8 IAL (Intel integrated graphics) in Chrome at 1920x1080: the middle frame takes 16.7 ms (60 a second) in every shot of the film. The page lowers its own quality on slower machines. Other machines: not tested.

## Run it

```
npm ci
npm run dev         # http://localhost:5173/last-seen/
npm test            # the model, both tests on real buoys, the search tool, the sealed rounds
npm run test:gpu    # in Google Chrome: every part played by mouse, touch and keyboard
npm run build       # stops if the results in this file are not the ones in the data
```

**The 173 buoys:** open `#/proof`, which runs them again by itself, or run `npm test`. The test compares every buoy with `data/last_seen_test_buoys.csv`. `reference/` holds the original Python evaluation.

**The 2022 test:** `npm test` runs all 23,338 drifts again and compares every count with `data/big-test-2022/result.json`. The inputs are in the same folder. `cases_result.csv` holds the result, one row per drift. `node scripts/big_test_2022.ts` writes both files again.

`node scripts/compass_sim.ts` repeats the simulation of compass against GPS.

## Limits

- Buoys, not boats. A boat also catches wind. The search tool adds wind at published rates, and that combination has not been tested.
- The tests used current data from after the fact. Only the sealed rounds use forecasts, and they may do worse.
- No boat went out. The search is calculated, the target is held still while the boat searches, and everything within 2 km counts as seen. The tests keep no fuel for the way home; the search tool does.
- Current data is weak near the coast. The app warns, or refuses. The coast in the search tool is simplified and there are no depths. It is not a chart.
- The current grid that we read is probably placed half a cell (about 4.6 km) off. The effect on the app's own result has not been measured.
- No drift of the 2022 test started near Pakistan (20 to 26° north, 58 to 70° east), so nothing is shown for that sea.
- The film's boats are a story. The drift, the sea positions and the buoy are data.

## Others who did this before

[maritime-search-radius](https://github.com/MHKhan50/maritime-search-radius) (Muzammal Hussain) measured search radii on real NOAA drifters with 34,511 start points, test year 2022, in three seas. Different question: how big the area must be, not one route for one tank. [SAROPS](https://en.wikipedia.org/wiki/Search_and_Rescue_Optimal_Planning_System) (US Coast Guard), [OpenDrift](https://github.com/OpenDrift/opendrift) (Norway), SAR DRIFT, and [SARAT](https://sarati.incois.gov.in/about) of INCOIS in India, which already gives fishermen a search area in their own languages. Checking predictions against tracked buoys is an old method, for example [Ullman and others, 2006](https://www.codar.com/images/about/2006Ullman_JGR.pdf). A [2026 review](https://www.mdpi.com/2077-1312/14/20/1886) asks for shared cases that test drift and search together. This project adds a fuel limit, a card to steer by and a public test.

## Data and credits

- Drifting buoys of 2022: NOAA Global Drifter Program, hourly v2.01.1, [doi:10.25921/x46c-3620](https://doi.org/10.25921/x46c-3620). Buoys of 2026: NOAA's live buoy feed ([OSMC](https://osmc.noaa.gov/)).
- Currents: MeteoFrance SMOC through [Open-Meteo](https://open-meteo.com), CC BY 4.0. The waves, and the wind in the search tool, come from Open-Meteo too.
- Wind for the formula that is not in the app: ERA5, Copernicus Climate Change Service, through Open-Meteo.
- Clouds: NASA GIBS / VIIRS, 17 December, 15 August and 15 July 2026.
- Models, textures, sounds, fonts and everything that is invented in the picture: see [CREDITS.md](CREDITS.md).

## AI tools used

Most of the code was written by an AI coding agent, Claude Code. A second agent keeps the sealed predictions and reviews the app. Other agents designed the night scenes and prepared the 2022 data. I set the question, the rules and the limits, and I am responsible for what is here.

## Licence

MIT for the code. Data and assets keep their own licences.
