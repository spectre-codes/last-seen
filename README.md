# Last Seen

[![Test, build and deploy](https://github.com/spectre-codes/last-seen/actions/workflows/deploy.yml/badge.svg)](https://github.com/spectre-codes/last-seen/actions) 79 unit tests and 44 browser tests

**Two minutes for a judge**

1. Open [the live page](https://spectre-codes.github.io/last-seen/).
2. Press **Search where it was last seen**, and watch the tank.
3. At the end take **Another real buoy** and try to beat the app.
4. Open [the proof page](https://spectre-codes.github.io/last-seen/#/proof): all 173 test buoys are run again on your own device.

A boat is missing. You know where it was last seen, 24 hours ago, and you have one boat and one tank of diesel. Where do you look?

Most people search where it was last seen. The sea has carried it away since then. Last Seen works out where to, from ocean current data, and plans a search that one tank can pay for, with the way home and a reserve.

**This is a student project. It has never been tested on a real missing boat. In an emergency call the coast guard or rescue service first.**

## What it does

| | |
|---|---|
| **The film** (`#/`) | One story in 78 seconds. You search where the boat was last seen and run dry. The app searches with the same diesel. Then the Sun comes up on what was really there: NOAA buoy 7810887, which drifted 69.7 km. |
| **Two more days** (`#/pacific`, `#/atlantic`) | The same film for two other buoys. In the Pacific the app finds it. In the North Atlantic it is 107.5 km off, its worst miss of all, and finds nothing. All three were chosen to tell a story; the proof is in the next row. |
| **All 173 buoys** (`#/proof`) | One buoy proves nothing, so here are all of them, drawn from one starting point, found and not found. |
| **Beat the app** (`#/beat`) | One of the 173, drawn at random, misses included. You see the last seen point and how the water moved, and tap once where you would search. Then your search, the one where it was last seen and the app's stand side by side, and the buoy shows where it was. The score stays in the page. |
| **Predictions made in advance** (`#/sealed`) | Rounds that are written down, fingerprinted and time-stamped before the answers exist. They live in a repository of their own, `last-seen-sealed`, and are read live. If they cannot be loaded, the page says so and shows nothing. |
| **Plan a search** (`#/search`) | Any sea between 70° south and 70° north. Give the last seen point, harbour, speed and fuel. You get a place to go, legs to steer by compass and clock, and a card to print in English and Urdu. Three practice searches work without a network. |

Without WebGL, or on a graphics card that gives up, the same page shows its poster, the results, the game and the search tool as plain 2D maps.

Four labels say what you are looking at, in every part: real data (buoys, currents), model (drift), calculated (the search, no boat went out), drawn (the boat, the sea).

## Results on 173 real buoys

Each buoy drifted for about 24 hours. Both searches get 120 km of fuel and see 2 km to each side. The app pays for its travel from the same tank.

79 of 173 is 45.7% (95% range 38.4 to 53.1), 55 of 173 is 31.8% (25.3 to 39.1). The gain is 13.9 points (4.5 to 23.3). The build works these numbers out again from the ocean currents and stops if this page says anything else.

| How far it really drifted | Buoys | Search where last seen | Ask the app |
|---|---:|---:|---:|
| Under 10 km | 48 | **46** | 24 |
| 10 to 20 km | 55 | 9 | **29** |
| Over 20 km | 70 | 0 | **26** |
| All | 173 | 55 | **79** |

Under 10 km the simple search wins clearly. You cannot know the real drift before you search, so here is the same count by what the model expected:

| How far the model expected | Buoys | Search where last seen | Ask the app |
|---|---:|---:|---:|
| Under 10 km | 25 | **16** | 14 |
| 10 to 20 km | 67 | 26 | **36** |
| Over 20 km | 81 | 13 | **29** |

The app never finds 94 of the 173.

## Limits

- The searches are calculated. No boat went out. Everything within 2 km counts as seen, and the test keeps no fuel for the way home; the search tool does.
- Tested on drifting buoys, not on boats. A boat also catches wind. The search tool adds wind at published rates, and that combination has not been tested.
- One drift of about 24 hours for each buoy, most of them in the Pacific. In the North Atlantic the app helps little: it finds 8 of 25, the simple search 6.
- The 173 use ocean current data from after the fact. The sealed rounds use real forecasts and may do worse.
- The grid of the current data is almost certainly placed half a cell (about 4.6 km) off. An outside check found this, and the shift seems to come from the data service.
- The 173 test assumes that the target holds still during the search: 120 km is 8 hours at 15 km/h. In our simulation with a 15 km/h boat and a target that keeps drifting, a pattern steered by compass finds 80 and the same pattern on fixed GPS points 67.
- The coast in the search tool is simplified and there are no depths. It is not a chart.

## Others do this too

[SAROPS](https://www.dcms.uscg.mil/Our-Organization/Assistant-Commandant-for-Acquisitions-CG-9/International-Acquisition/SAROPS/) of the US Coast Guard, the open [OpenDrift](https://opendrift.github.io/), and [SARAT](https://sarati.incois.gov.in/about) of INCOIS in India, which gives fishermen a search area in their own languages. Last Seen adds a plan for one boat and one tank, a card to steer by, and a public record of predictions, right and wrong.

## How it works

1. **Drift.** Hourly ocean currents at the last seen point and 39 km round it (Open-Meteo, MeteoFrance SMOC model) carry the target in half-hour steps. One number, 1.15 times the current, was tuned on 55 other buoys and then locked.
2. **Doubt.** The same drift runs 100,000 times on the graphics card with random errors sized on those 55 buoys. That is the glow in the film.
3. **Search.** Travel first, then a square that grows from the predicted point, until the tank is empty (in the test) or only the way home and the reserve are left (in the search tool).

Everything runs in the browser. There is no server, no account and no key. The search tool asks Open-Meteo for the place you give it, and nobody else.

The picture is drawn live with three.js and WebGL2: an ocean from the wave height, length and direction of that place and morning, clouds where a NASA satellite saw them, the Sun and stars where they stood.

**Speed**, measured on a Lenovo ThinkBook 14 G8 IAL (Intel integrated graphics) in Chrome at 1920x1080: the middle frame takes 16.7 ms (60 a second) in every shot of the film. The page lowers its own quality on slower machines. Other machines: not tested.

## Run it

```
npm ci
npm run dev         # http://localhost:5173/last-seen/
npm run build       # prints the table above from the data, then builds into dist/, for GitHub Pages under /last-seen/
npm test            # the model against the reference results on all 173 buoys, the search tool, the sealed rounds
npm run test:gpu    # in Google Chrome: the picture, the numbers on it, and every part played by mouse, touch and keyboard
```

To check the results without the app: `reference/` holds the original Python evaluation and `data/` the buoy data it runs on. `node scripts/compass_sim.ts` repeats the simulation of compass against GPS. `node scripts/big_test_2022.ts` repeats the test on the drifts of 2022 from the files in `data/big-test-2022/`, after it has checked itself on the 173.

`SEALED_LOCAL=1 npm run dev` reads the sealed rounds from a copy of `last-seen-sealed` next to this folder. The page then says "Local copy, for development".

## Made with

Built by a student with AI tools: Claude Code wrote most of the code, and Claude helped with planning and the look test. The data, the method and the results can all be checked with the commands above.

Code: MIT. Sources, licences and everything that is invented in the picture: [CREDITS.md](CREDITS.md).
