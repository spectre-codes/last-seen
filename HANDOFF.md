# Handoff

State on 25 December 2026, after steps 1 to 5 of `8_FINAL_BRIEF.md` (one folder above this repo). Submissions close 27 December 2026, 03:00 Pakistan time.

- The owner pushes, see [PUSH.md](PUSH.md). No agent pushes, logs in, or uses `gh`.
- Off limits: `validation/` and `last-seen-sealed/`, both next to this repo. The second belongs to another agent. Reading them is fine.
- The drift model, its numbers and the results do not change.
- The demo video waits until the owner says that the app is frozen.

## Where things are

| Part | Address | Code |
|---|---|---|
| The film, three stories | `#/`, `#/pacific`, `#/atlantic` | `src/story/`. What differs between the stories: `stages.ts` |
| All 173 buoys | `#/proof` | `src/proof/` |
| Sealed rounds | `#/sealed` | `src/sealed/`. The file format is that repo's `SCHEMA.md` |
| Search tool and card | `#/search` | `src/search/` |
| "What is real here" | in every part | `src/story/notes.ts` |
| Drift model and search tracks | | `src/model/`, checked against `reference/` |
| The picture | | `src/render/` |

`src/main.ts` holds the parts together. One story is loaded at a time; another one reloads the page.

## For working on it

- `?step` hands the clock to a script: `window.frame(seconds, draw)`. `?quality=high|mid|low` fixes the quality. `window.lastSeen` holds the parts.
- Pictures: `scripts/look.sh` (the film, `HASH='#/pacific'` for another story), `scripts/proof.mjs`, `scripts/search.mjs`, `scripts/sealed.mjs`. Speed: `scripts/pace.mjs`, `scripts/pace_rooms.mjs`. The build at four screen sizes: `scripts/fit_check.mjs`.
- `SEALED_LOCAL=1 npm run dev` reads the sealed rounds from the copy next door. A build never does.
- `tests/fixtures/sealed-fixture.json` is made up, for tests only. A test makes sure that the app never mentions it.

## Known, and not done

- Not tested: Safari, a real phone, the Dell, the public page. The workflow has never run on GitHub.
- The sound was measured, never listened to.
- The Urdu on the card is our own translation. A native reader should check it before anyone relies on it.
- Wind drift for boats uses published rates, but the combination with our model has not been tested.
- The oldest NOAA positions come from `osmc.noaa.gov` (`OSMC_flattened`). The other server, `erddap.aoml.noaa.gov`, did not answer on 25 December.
