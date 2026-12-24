# Last Seen

A boat is missing. You know where it was last seen, 24 hours ago, and you have one tank of diesel.
This app predicts where the sea has carried it and plans the search. It is tested on 173 real NOAA drifting buoys.

This is a student project. It has never been tested on a real missing boat.

```
npm ci
npm test            # the model against the reference results, all 173 buoys
npm run test:gpu    # in Google Chrome: the particle cloud against the CPU version, the wave height,
                    # and the page played with mouse, touch and keyboard
npm run dev
```

`reference/` holds the original Python evaluation and `data/` the real buoy data it runs on.
Sources, and what is invented in the picture, are in [CREDITS.md](CREDITS.md).
