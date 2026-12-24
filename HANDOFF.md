# Handoff

State of the project on 25 December 2026, at the end of Gate 2. Submissions close 27 December 2026, 03:00 Pakistan time.

- The code described here is tag `gate-2` (`a8c1ce2`). This file is the only thing added after it.
- Gate 2's direction is approved. **A graphics pass comes next, then Gate 3.** What the graphics pass covers has not been written down yet.
- This clone shows nothing pushed yet. The repo owner pushes; no agent does, and `gh` is not used.
- "The prompt file" below is `prompts/1_CLAUDE_CODE_BUILD.md`, one folder above this repo. Later messages from the owner override it.
- Off limits: `validation/` and `last-seen-sealed/`, both next to this repo. The second belongs to another agent.

## 1. Done

| Part | State |
|---|---|
| Drift model and search tracks in TypeScript | Match the Python results for all 173 buoys |
| 100,000 drift runs on the graphics card | Within 0.8% of the CPU version (limit 3%) |
| Opening, search, engine stop, climb and answer for buoy 5501724 | Plays start to finish |
| Mouse, touch, keyboard, skip, reduced motion, phone layout | Covered by browser tests |
| Sound made in the browser | Levels measured, **never listened to** |
| Notes dialog ("What is real here"), `CREDITS.md` | Written |
| GitHub Actions workflow for Pages | Written, **never run** |

**Checks at `gate-2`:** 16 of 16 unit tests, 8 of 8 browser tests. A fresh clone installs, tests, builds and opens with no errors. Waves are drawn 1.87 m high against 1.88 m in the forecast data.

**Speed of the built page**, in a real Chrome 159 window on a Lenovo ThinkBook 14 G8 IAL (Core Ultra 7 255H, its built-in Intel graphics). The screen caps it at 60 fps.

| Run | Median | Worst 1% | Longest frame |
|---|---:|---:|---:|
| 1920x1080, automatic quality, whole story | 60 | 57 | 33 ms |
| Same run, search and descent only (slowest part) | 60 | 50 | 33 ms |
| 1280x720, low tier, CPU slowed 4x, opening | 60 | 60 | 17 ms |
| 1280x720, low tier, CPU slowed 4x, climb | 60 | 56 | 33 ms |

- An earlier run, on older code from the dev server, had one 67 ms frame in the opening (worst 1%: 39 fps). It did not come back.
- These runs used the "Search around the last seen point" button, not a hand-drawn route.
- The sea appears after 3.7 s on a simulated 10 Mbit/s, 40 ms connection (2.4 MB).
- The slowed run is not a Dell result. The Dell has not been tested.

## 2. Not done

- **Graphics pass**: section 4 lists what looks weak now.
- **Gate 3**: buoys 7810887 and 7810646, and `#/proof`. There is no router yet.
- **Gate 4**: sealed rounds, the globe of regions, the sealed alternatives side by side. The formats come from the other agent. `last-seen-sealed` now has a `SCHEMA.md`, which has not been read yet.
- **Gate 5**: `#/search`, the card in English and Urdu, reopening a saved card with no internet.
- **Gate 6**: full README, `docs/devpost.md`, `docs/video.md`.
- **Not tested**: the Dell, Safari, a real phone, the public page, resizing during the story. Firefox 162 draws the same picture, but its speed was not measured.

### Tied to buoy 5501724

Gate 3 has to change these before another buoy will work:

- `src/main.ts` imports `story-5501724.json` directly. Make others with `python3 scripts/build_story.py <id>`, which fetches from NOAA and Open-Meteo.
- `src/story/story.ts`: `WEST` (284°) and `MOONWARD` (266°) are that evening's sunset and Moon directions. The climb's headings (252°, 290°), heights and framing suit a 77 km drift.
- `src/render/marks.ts`: the searched-water map is 220 km wide and centred on (20, 12) km, so it ends 90 to 130 km from the last seen point. A route can reach 120 km in any direction.

## 3. Decisions that differ from the prompt file

### Asked for by the owner
- The table by true drift uses the travel-paid column: **24, 29, 23, 3**. Say that travel is included.
- Speed is measured on the Lenovo and named as such, plus the low tier with the CPU slowed 4x.
- No `gh`, no public link at Gate 2.
- "About 24 hours" for the full set; each buoy's real duration for a single one. 5501724 is exactly 24.
- Sections 7 and 8 are the minimum, with free choice of technique.
- Claim English and Urdu only.
- Allowed extra fact, with its source: "Of fishing vessels with a known length, 89% were under 12 m in 2022." FAO, State of World Fisheries and Aquaculture 2024, fishing fleet page.

### Chosen while building
| Prompt file | Built | Why |
|---|---|---|
| Sun at the real place and time | That evening's sunset; sky positions are real for that evening | The 24 hours ended in early afternoon light |
| (not covered) | Dusk holds still while 24 hours of drift play | One unbroken shot. The page says the scene was moved to sunset, but not this |
| Gull height for the search | 50 km up, following the route | 120 km of route does not fit lower down |
| Leaves a wake | A line and a lit strip from above; foam only near the boat | A wake is too small to see from 50 km |
| Climb from the boat | Camera first returns to the boat as the diesel ends | The silence happens on the water |
| Straight climb | Climbs, swings in front of the drift, rises into sunlight, drops to the buoy | Best of four versions; the others are `?shot=west`, `overhead`, `follow` |
| Dashed line if fixes are missing | Real path from 25 hourly NOAA fixes | The fixes were available |
| Logarithmic depth buffer | Near plane that moves with height, plus floating origin | Cheaper; no shaking seen in captures |
| 48 model steps | 48 for the predicted path, 24 for each particle | The original Python cloud also uses 24 |
| Urdu font bundled | Left for Gate 5 | Nothing shows Urdu yet |
| (not covered) | Venus drawn dimmer than real; clouds invented and parted over the search | Star table limit; keeps the search readable |

### Not met, and missing from the Gate 2 report
- **"No on-screen gauge."** The page shows "44 km of diesel" beside the boat and "N km of diesel left to use" while drawing.
- **"Diesel visibly falling."** The level does fall, but the camera is far above while it does. You see the can full, then empty.
- **Gerstner waves without float textures.** Not built. Such a browser gets a plain message.
- **"Skip" always there.** It is hidden once the climb starts.

## 4. Known bugs and weak spots

### Bugs
1. **A failed download hangs the page.** If `boat.bin`, `stars.bin` or `wood.webp` does not load, "Loading the sea." stays up. Nothing catches the error (`src/main.ts`).
2. **A lost graphics context is not handled.** The picture would stop until a reload.
3. **Beads on the route at dusk** (film 33 s). The line's segments overlap at each joint while it is half transparent.
4. **Tracks and particles draw over clouds.** They are drawn last with no cloud test, while the searched strip is part of the sea and goes under them.
5. **The can casts no shadow.** Only the hull mesh is in the shadow pass (`src/render/boat.ts`).
6. **`scripts/open_build.mjs` fails while a preview server is running.** Vite 8 refuses a second preview of the same project, and the script does not show that error. Stop the first one, or pass the script a URL.
7. **Leftover code:** the `straight` track, `uDash`, the second `damp_` line in `boat.ts`, `GLTFLoader` in `vite.config.ts`.

### What looks weak
Times are in the film, `review/gate-2/last-seen-gate-2.mp4`. Causes marked "likely" are not proven.

| Where | What you see | Cause |
|---|---|---|
| Opening | Near water looks smeared, like brushed metal: no fine ripples, no visible foam | Not investigated |
| Opening | Distant clouds have dark speckles, faint bands and soft edges | Likely the march at 1/2.5 resolution |
| Opening | The Sun is a small hard white dot with almost no glare | Disc capped at 90, glow mix 0.05 |
| Opening | Stepped edges on the can, gunwale and horizon | Likely 2x antialiasing resolved before the tone curve |
| Opening | The can looks painted, with a bright outline. Dots sparkle on the fuel hose | Shell shader; likely thin highlights |
| Opening | Soft dark blotches on the planks | Likely ambient light stored per vertex |
| 15 to 17 s | The way up is an almost empty blue frame | Clouds are parted round the camera |
| 24 to 31 s | The search view turns strongly pink and purple, close to the "purple gradient" the prompt bans | Likely dusk light on the high cloud |
| 32 to 34.5 s, 45 to 47 s | Dark empty water on the way down and up. **The weakest moments** | Little light reaches the sea |
| 41 to 44 s | The stern light is a hard white polygon | Likely the bright flat mesh, with no glow of its own |
| 48 to 52 s | Blurry cloud sits over the start of the drift | Likely the gap in the clouds, which is centred further along |
| 60 s to the end | Most of the lower picture is near black, with no sea surface | Sun is 6° below the horizon there; exposure set for the bright air |

## 5. How to run

Node 24 (used here: 24.23.0). Everything below runs from the repo root.

```
npm ci
npm run dev                                   # http://localhost:5173/last-seen/
npm run build && npx vite preview             # http://localhost:4173/last-seen/
```

| Address option | Effect |
|---|---|
| `?quality=high`, `mid`, `low` | Fixes the detail level; resolution can still drop |
| `?shot=west`, `overhead`, `follow` | The other climb versions |
| `?step` | Stops the clock. Call `frame(seconds, draw)` from the console |

`window.lastSeen` holds `tale`, `world`, `governor`, `answer`, `cloud` and `QUALITY`.

The scripts expect fixed ports: **5199** for the dev server, **5198** for a preview of the build.

```
npx vite --port 5199 --strictPort
npm run build && npx vite preview --port 5198 --strictPort
```

## 6. How to test

```
npm test                                      # model, a few seconds
npm run test:gpu                              # 8 browser tests in Google Chrome, about 35 s
SHOTS=/some/folder npm run test:gpu           # the same, saving pictures
scripts/clean_check.sh "$PWD" /empty/folder   # fresh clone: install, test, build, open
```

The browser tests need a real graphics card, so the GitHub workflow runs only `npm test` and the build. They start the dev server themselves if port 5199 is free.

| Measure | Command | Server |
|---|---|---|
| Speed, whole story (75 s) | `URL=http://localhost:5198/last-seen/ LONG=1 node scripts/fps.mjs 1920x1080 window "" 1 all` | 5198 |
| Speed, low tier | `URL=http://localhost:5198/last-seen/ node scripts/fps.mjs 1280x720 window "quality=low" 4 climb` | 5198 |
| Milliseconds per part of the frame | `node scripts/parts.mjs 1920x1080 high` | 5199 |
| First view on a slow connection | `node scripts/first_view.mjs http://localhost:5198/last-seen/ 10 40` | 5198 |
| Firefox | `node scripts/firefox.mjs <folder> http://localhost:5198/last-seen/` | 5198 |

Run speed tests one at a time, with nothing else using the graphics card.

### Pictures while working
```
# chosen moments of the story ("draw" steers a spiral; also "square" and "skip")
node scripts/film.mjs <folder> 1920x1080 draw "opening:4,run:7,climb:14.5,end:3"
# several parts at once, tiled into one sheet
COLS_=3 W_=640 scripts/strip.sh <folder>/sheet.jpg 1280x720 draw "" "opening:4,rise:3" "run:7,dead:3" "climb:10,end:3"
# one frame with free camera, sun height (degrees) and exposure, no story
node scripts/shot.mjs <folder> '[{"name":"low-sun","sun":6,"exp":8,"alt":2.2}]'
```

## 7. How to record the film

Pictures are drawn one at a time on a fixed clock; sound is recorded from a separate live run. **The film looks smooth on any machine, so it is not evidence of speed.**

Record from the build (5198), not the dev server: saving a source file reloads the page and spoils the take.

```
export URL=http://localhost:5198/last-seen/
mkdir -p take

# 1. Pictures: three ranges at once, about 3 minutes at 1080p
node scripts/record.mjs frames take/film 1920x1080 30 0 27 &
node scripts/record.mjs frames take/film 1920x1080 30 27 54 &
node scripts/record.mjs frames take/film 1920x1080 30 54 90 &
wait

# 2. Sound: about 80 seconds, plays live. Prints the time of each part of the story
node scripts/record.mjs sound take/sound.webm

# 3. Together
ffmpeg -framerate 30 -i take/film/%05d.jpg -ss 0.281 -i take/sound.webm \
  -c:v libopenh264 -b:v 10M -maxrate 16M -pix_fmt yuv420p -c:a aac -b:a 160k \
  -shortest -movflags +faststart take/film.mp4
```

- **Lining up the sound:** 0.281 belongs to the Gate 2 recording only. Use the first number that step 2 prints, beside `"opening"`. If it is −0.281, use `-ss 0.281`. If it is positive, use `-itsoffset <number>` in place of `-ss`.
- **Check:** step 1 and step 2 should print the same times within about 0.05 s.
- `take/` is not ignored by git. `review/` is, and holds the Gate 2 film, its sound and the 8 screenshots.

| Film time | Part |
|---|---|
| 0 to 11.6 s | opening |
| 11.6 to 17.6 | rise |
| 17.6 to 24.5 | plan (drawing) |
| 24.5 to 36.3 | run, ending with the descent |
| 36.3 to 40.3 | dead (engine stops) |
| 40.3 to 71.3 | climb |
| 71.3 to 77.4 | end |

## 8. Scene and shaders

### From data to picture
```
story-5501724.json ─ answer.ts    predicted path, app's plan, true path, who found it
                   ├ cloudSim.ts  100,000 particles x 25 hourly layers in one array texture
                   └ ocean.ts     wave spectrum from the real height, period and direction

main.ts ─ Story.step(dt) ┬ moves the boat, picks the camera (Cam)
                         ├ Evening.set     Sun, Moon, stars, exposure, colour balance
                         ├ openSky, marks  cloud gap; brightness of lines and particles
                         ├ Strips.update   map of searched water
                         └ World.look, World.render
        ├ Page.update    words, buttons, labels
        ├ Sound.update
        └ Governor.frame lowers resolution, then detail, if frames run long
```

### Axes and units
- Chart positions are **km east and north of the last seen point**.
- The scene is in **metres: x east, y up, z south**, centred on the sea below the camera every frame. `World.place()` turns chart km into scene metres on a round Earth; `pick()` and `toScreen()` go between screen and chart.
- Boat axes: +z bow, +y up, +x port.
- The air and cloud shaders work in **km**.

### Order of one frame (`World.render`)
Milliseconds are for the opening at 1920x1080, high: **12.1 ms of the 16.7 available at 60 fps**. It is the most expensive moment measured. Search and climb cost 6 to 9 ms.

| # | Pass | ms | What it does |
|---|---|---:|---|
| 1 | air | 0.1 | Two sky tables, seen from the camera and from the sea. Redone only if height or Sun changes |
| 2 | env | 0.4 | Sky and clouds in a 128² map, every sixth frame. Lights the sea and boat |
| 3 | waves | 1.0 | Four 256² wave patches (1583, 283, 47.3 and 7.1 m). Off above 30 km |
| 4 | clouds | 1.7 | March at reduced resolution, then blend with the last frame |
| 5 | shadow | 0.4 | 1536² depth map of the hull |
| 6 | **scene** | **7.2** | Sea, boat, sky, stars, clouds seen from above, can |
| 7 | marks | 0 | Particles, tracks, beacons. Up to 1.1 ms in the climb |
| 8 | grade | 1.6 | Glow, exposure, tone curve, grain |

- Order inside the scene pass: sea and hull, diesel (1), sky (5), stars (6), `overcast` (7), can shell (8). In marks: particles (10), planned route (11), your route (12), app's plan (13), true path and beacons (14).
- The scene pass has 2x antialiasing only while the boat is within 2.5 km. Marks are drawn after it is resolved; before that, particle trails cost about 10 ms.
- `overcast` is a second full-screen layer that puts clouds between the eye and the sea above 350 m.

### Files in `src/render`
| File | Holds |
|---|---|
| `world.ts` | Renderer, both scenes, frame order, quality tiers, sky and star shaders, `warm()` |
| `atmosphere.ts` | Hillaire sky tables. `ATMO_GLSL`, `SUNLIGHT_GLSL` (`toSun`), `SKYVIEW_GLSL` (`skyUv`) |
| `ocean.ts` | Spectrum, FFT, slopes and folding. `heightAt()` floats the boat on the CPU |
| `sea.ts` | Sea mesh and shader: reflection, glitter, foam, light through crests, cloud shadow, searched strip, haze. `SPHERE_GLSL` |
| `clouds.ts` | Noise, cumulus march, high ice layer, reuse of the last frame. `CLOUD_GLSL`, `GAP_GLSL` |
| `env.ts` | The 128² sky map. `HEMI_GLSL` |
| `boat.ts` | Hull, diesel and can shaders, shadow, floating, sloshing |
| `hull.ts` | Cuts the sea out of the boat; wake shape. `HULL_GLSL` |
| `marks.ts` | `Particles`, `Track`, `Strips`, `Beacon` |
| `grade.ts` | Five-level glow, AgX, vignette, grain |
| `pass.ts`, `limits.ts`, `gputime.ts` | Full-screen pass helper, shared constants, GPU timer |

Shaders are GLSL 3 strings inside these files, joined from the shared `*_GLSL` pieces. Uniforms are shared **by object**: `world.lighting` is passed to the boat, so changing the Sun once changes it everywhere.

### Story, light and quality
- **Camera:** `Story.camera()` returns the view for each phase; `Story.climb()` holds the climb. Heights blend by ratio (`between`). Text and line timings are in `CUE`.
- **Exposure:** `LOW` and `HIGH` curves in `src/story/light.ts`, by Sun height. Change these before touching brightness in a shader.
- **Cloud amount:** set once near the end of `src/main.ts`. The gap is set each frame in `Story.openSky()`.
- **Boat model:** `blender -b --factory-startup -P tools/make_boat.py` (Blender 5.3.0) writes `public/boat.bin`, `public/wood.webp` and `src/data/boat.json`. 60,308 vertices, 58,426 triangles.

| Tier | Resolution | Clouds | Cloud steps (view, light) | Sea mesh | Antialiasing |
|---|---:|---:|---|---|---:|
| high | 1.0 | 1/2.5 | 84, 5 | 380 x 340 | 2x |
| mid | 0.85 | 1/4 | 60, 4 | 320 x 280 | 2x |
| low | 0.8 | 1/4 | 42, 3 | 220 x 180 | none |

## 9. Before changing the picture

- **Keep the data honest.** Particles, tracks, distances and wave height come from the model or real data. A look can change; those cannot.
- **Rerun the wave height test** after touching `ocean.ts`. It fails beyond 10%.
- **New materials must be drawn in `World.warm()`**, or the first use stalls. Stalls reached 500 ms before it existed.
- **`cloudShade` in `sea.ts` repeats the cover formula** from `clouds.ts`, with slightly different limits for small clouds. Change both, or shadows stop matching the clouds.
- **Do not put `font-stretch` on `body`.** The CSS minifier folds it into `font` and breaks the typeface, in the build only.
- **Keep the fixed tolerance in the cloud blend small** (`resolve` in `clouds.ts`). At dusk exposure a larger one shows as a pale veil with a straight edge.
- **Orange is kept for the missing boat** and used for nothing else.
- Look at the built page, not only the dev server, before calling a change finished.
