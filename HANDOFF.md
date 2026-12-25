# Handoff

State of the project on 25 December 2026, during the graphics pass that follows Gate 2. Submissions close 27 December 2026, 03:00 Pakistan time.

- Gate 2 is tag `gate-2` (`a8c1ce2`). This file describes the code after the graphics pass on top of it.
- The owner's message for this pass covers the reveal, Moon patches, night, jerks, camera speed and water. It also names `prompts/4_GRAPHICS_PASS.md`. **That file is not on this computer**, so nothing that only it describes has been done. Gate 3 comes after.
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

**Checks after the graphics pass:** 34 of 34 unit tests, 11 of 11 browser tests. Waves are drawn 1.87 m high against 1.88 m in the forecast data. The fresh-clone check (`scripts/clean_check.sh`) was last run at `gate-2`, not since.

**Speed of the built page**, in a real Chrome 159 window on a Lenovo ThinkBook 14 G8 IAL (Core Ultra 7 255H, its built-in Intel graphics). The screen caps it at 60 fps.

| Run at 1920x1080, automatic quality, on battery, after the graphics pass | Median | Worst 1% | Longest frame |
|---|---:|---:|---:|
| Whole story | 60 | 50 | 33 ms |
| Search and descent only | 60 | 53 | 33 ms |
| Climb and answer only (now the slowest part) | 60 | 45 | 33 ms |

- About a dozen single frames were dropped while the mist was on screen. One of two climb runs also had a 67 ms and a 50 ms frame there; they did not repeat.
- The runs with the CPU slowed 4x have **not** been repeated since Gate 2.
- These runs used the "Search around the last seen point" button, not a hand-drawn route.
- The sea appears after 3.7 s on a simulated 10 Mbit/s, 40 ms connection (2.4 MB).
- The slowed run is not a Dell result. The Dell has not been tested.

## 2. Not done

- **Graphics pass**: the owner's message is done. `prompts/4_GRAPHICS_PASS.md` is missing, see the top.
- **The owner has not picked a telling** of the 24 hours: `?telling=clock` or `passes`. Clips of both are in `review/reveal-choice/`.
- **The not-found story** (7810646) is covered by unit tests only. No page shows it until Gate 3.
- **Gate 3**: buoys 7810887 and 7810646, and `#/proof`. There is no router yet.
- **Gate 4**: sealed rounds, the globe of regions, the sealed alternatives side by side. The formats come from the other agent. `last-seen-sealed` now has a `SCHEMA.md`, which has not been read yet.
- **Gate 5**: `#/search`, the card in English and Urdu, reopening a saved card with no internet.
- **Gate 6**: full README, `docs/devpost.md`, `docs/video.md`.
- **Not tested**: the Dell, Safari, a real phone, the public page, resizing during the story. Firefox 162 draws the same picture, but its speed was not measured.

### Tied to buoy 5501724

Gate 3 has to change these before another buoy will work:

- `src/main.ts` imports `story-5501724.json` directly. Make others with `python3 scripts/build_story.py <id>`, which fetches from NOAA and Open-Meteo.
- `src/story/story.ts`: `WEST` (284°) is that evening's sunset. `LOOK` (268°) is the one heading of the climb. Its heights scale with the length of the drift, but only 5501724 has been filmed.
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
| Night | Blue hour: the Sun stops 3.6° below the horizon | Asked for: wood, rope, waves and the can must be readable |
| (not covered) | Dusk holds still while 24 hours of drift play | One unbroken shot. The page says the scene was moved to sunset, but not this |
| Gull height for the search | 50 km up, following the route | 120 km of route does not fit lower down |
| Leaves a wake | A line and a lit strip from above; foam only near the boat | A wake is too small to see from 50 km |
| Climb from the boat | Camera first returns to the boat as the diesel ends | The silence happens on the water |
| Straight climb | One heading, slow near the boat, then almost still while the drift plays | Asked for: never climb fast while the particles spread |
| (not covered) | More whitecaps and short waves than a 3.3 m/s wind raises | Asked for. The notes dialog says so; total wave height is unchanged |
| (not covered) | Hand-drawn corners are rounded; the rounded route is the one judged | Asked for. Squares and key presses are not touched |
| Dashed line if fixes are missing | Real path from 25 hourly NOAA fixes | The fixes were available |
| Logarithmic depth buffer | Near plane that moves with height, plus floating origin | Cheaper; no shaking seen in captures |
| 48 model steps | 48 for the predicted path, 24 for each particle | The original Python cloud also uses 24 |
| Urdu font bundled | Left for Gate 5 | Nothing shows Urdu yet |
| (not covered) | Venus drawn dimmer than real; clouds invented and parted over the search | Star table limit; keeps the search readable |

### Not met, and missing from the Gate 2 report
- **"No on-screen gauge."** The page shows "44 km of diesel" beside the boat and "N km of diesel left to use" while drawing.
- **"Diesel visibly falling."** Met for the app's search, where the can stands beside the words. In the visitor's own search the camera is far above, so you see the can full, then empty.
- **Gerstner waves without float textures.** Not built. Such a browser gets a plain message.

## 4. Known bugs and weak spots

### Bugs
1. **A failed download hangs the page.** If `boat.bin`, `stars.bin` or `wood.webp` does not load, "Loading the sea." stays up. Nothing catches the error (`src/main.ts`).
2. **A lost graphics context is not handled.** The picture would stop until a reload.
3. **Tracks draw over clouds.** The particles are now hidden by clouds, the lines are not.
4. **The first sound costs two frames** (about 35 ms) the first time a browser opens the sound device. It happens as the mouse button goes down, while the view is still. By finger or keyboard it still falls on the click.
5. **The can casts no shadow.** Only the hull mesh is in the shadow pass (`src/render/boat.ts`).
6. **`scripts/open_build.mjs` fails while a preview server is running.** Vite 8 refuses a second preview of the same project, and the script does not show that error. Stop the first one, or pass the script a URL.
7. **Leftover code:** the second `damp_` line in `boat.ts`, `GLTFLoader` in `vite.config.ts`.

### What looks weak
Seen in `review/pass-a/last-seen-pass-a.mp4`. The Gate 2 list was reviewed; what is not here was fixed.

| Where | What you see | Cause |
|---|---|---|
| Opening | Distant clouds have faint bands and soft edges | Likely the march at 1/2.5 resolution |
| Opening | The Sun is a small hard white dot with almost no glare | Disc capped at 90, glow mix 0.05 |
| Opening | Stepped edges on the can, gunwale and horizon | Likely 2x antialiasing resolved before the tone curve |
| Search view | The smallest clouds look like specks | Too few steps for thin puffs seen from 50 km |
| Dusk, near the boat | The light leans mauve as much as blue | Pink cloud light reflected by the sea |
| Hull | From the seat, bow spray is only a few small drops over the side | The bow meets this gentle swell at 0.15 m/s at most |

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
| `?telling=clock`, `passes` | Two ways to play the 24 hours: once, or three times. `clock` is the default until the owner picks |
| `?step` | Stops the clock. Call `frame(seconds, draw)` from the console |

`window.lastSeen` holds `tale`, `world`, `governor`, `answer`, `cloud`, `region`, `reveal` and `QUALITY`.

The scripts expect fixed ports: **5199** for the dev server, **5198** for a preview of the build.

```
npx vite --port 5199 --strictPort
npm run build && npx vite preview --port 5198 --strictPort
```

## 6. How to test

```
npm test                                      # model, a few seconds
npm run test:gpu                              # 11 browser tests in Google Chrome, three at a time, about 23 s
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

# 1. Pictures: three ranges at once, about 2 minutes at 1080p
node scripts/record.mjs frames take/film 1920x1080 30 0 36 &
node scripts/record.mjs frames take/film 1920x1080 30 36 72 &
node scripts/record.mjs frames take/film 1920x1080 30 72 125 &
wait

# 2. Sound: about 115 seconds, plays live. Prints the time of each part of the story
node scripts/record.mjs sound take/sound.webm

# 3. Together
ffmpeg -framerate 30 -i take/film/%05d.jpg -itsoffset 0.100 -i take/sound.webm \
  -vf scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p \
  -c:v libopenh264 -b:v 14M -maxrate 20M -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -c:a aac -b:a 160k -shortest -movflags +faststart take/film.mp4

# 4. Compare every pair of neighbouring frames; explain anything it lists
python3 scripts/jumps.py take/film.mp4
```

- **Keep the `scale=` line.** The pictures are full range and a film is not. Without it, everything near black turns black. The Gate 2 film was made without it, so it looks darker than the page did.
- **Lining up the sound:** 0.100 belongs to this recording only. Use the first number that step 2 prints, beside `"opening"`. If it is negative, use `-ss <number without the minus>` in place of `-itsoffset`.
- **Where to cut ranges:** not in the search view. Its smallest clouds settle differently in each piece and the seam shows.
- **Check:** step 1 and step 2 should print the same times within about 0.05 s.
- `take/` is not ignored by git. `review/` is, and holds the Gate 2 film, its sound and the 8 screenshots.

| Film time | Part |
|---|---|
| 0 to 11.6 s | opening |
| 11.6 to 23.2 | rise |
| 23.2 to 30.1 | plan (drawing) |
| 30.1 to 47.1 | run, ending with the descent |
| 47.1 to 51.2 | dead (engine stops) |
| 51.2 to 105.7 | climb: still from 65.8, app's search from 89, found at 99 |
| 105.7 to 111.5 | end |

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
| `marks.ts` | `Particles` (counted into their own picture, then laid over the sea with a ceiling, so they cannot burn to white), `FewRuns`, `Track`, `Strips`, `Beacon` |
| `grade.ts` | Five-level glow, AgX, vignette, grain |
| `pass.ts`, `limits.ts`, `gputime.ts` | Full-screen pass helper, shared constants, GPU timer |

Shaders are GLSL 3 strings inside these files, joined from the shared `*_GLSL` pieces. Uniforms are shared **by object**: `world.lighting` is passed to the boat, so changing the Sun once changes it everywhere.

### Story, light and quality
- **Camera:** `Story.camera()` returns the view for each phase; `Story.climb()` holds the climb. Heights blend by ratio (`between`); `riseAlt` and `climbAlt` are the two height curves.
- **The answer:** `Reveal` in `src/story/reveal.ts` owns every time and caption of the climb. `beat(t)` says how far each step has got. The line round half comes from `src/model/region.ts`.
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
- **three.js keeps the first size of an instanced buffer.** A `Track` that grew stopped at 64 pieces in live Chrome. Its buffers now start large and are disposed when they grow.
- **New materials must be drawn in `World.warm()`**, or the first use stalls. Stalls reached 500 ms before it existed.
- **`cloudShade` in `sea.ts` repeats the cover formula** from `clouds.ts`, with slightly different limits for small clouds. Change both, or shadows stop matching the clouds.
- **Do not put `font-stretch` on `body`.** The CSS minifier folds it into `font` and breaks the typeface, in the build only.
- **Keep the fixed tolerance in the cloud blend small** (`resolve` in `clouds.ts`). At dusk exposure a larger one shows as a pale veil with a straight edge.
- **Orange is kept for the missing boat** and used for nothing else. `AMBER` is corrected for the colour balance every frame, so change the balance freely, not the marks.
- **Never divide a view ray by `f.w`.** It is 1 / far plane, which rounds to zero at some heights. That blanked the sky for single frames. A browser test watches for it.
- Look at the built page, not only the dev server, before calling a change finished.
