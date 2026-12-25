# LAST SEEN big test: plan written BEFORE any result was computed
Written 25 Dec 2026 by the Duet session, before a single prediction was run on this data.

## Data
- Truth: NOAA Global Drifter Program, hourly quality-controlled v2.01.1 (public bucket `noaa-oar-hourly-gdp-pds`), Jan to Oct 2022.
- Currents: Open-Meteo public bucket `openmeteo`, `meteofrance_currents` (MeteoFrance SMOC, 1/12 degree, hourly). Same source that the app uses.
- Wind (only for new models): ERA5 or ECMWF IFS from the same bucket.
- After-the-fact currents and wind, not forecasts.

## Cases
- One case = 24 h, start 00:00 UTC. Every buoy starts at most one case in 5 days.
- Keep a case only if all 25 hourly positions exist, the gap between real fixes is at most 3 h at start and at end, |lat| < 70, and currents exist at the start point and at the four points 0.35 degrees away.

## Split (by buoy AND by time)
- TUNE: buoys with even hash, start before 1 June 2022.
- TEST: buoys with odd hash, start on or after 6 June 2022.
- hash = first byte of sha256(buoy id) modulo 2.
- All new models are chosen on TUNE only. TEST is run once for them.
- The app's locked model was tuned on 55 buoys of 2026, so for it both halves are unseen. It is reported on ALL and on TEST.

## Main question
Same 120 km of diesel, 2 km sight each side, 4 km track spacing. Found = track passes within 2 km of the true 24 h position. Path from the last seen point to the search area costs fuel and counts as searched.
- (a) expanding square around the last seen point
- (b) app: locked model (alpha 1.15, five-point stencil), travel, expanding square around the prediction
Main number: found(b) minus found(a), with a 95% range from resampling whole buoys.

## Also reported, whatever comes out
- median miss, by drogue state, by ocean area, by predicted drift; tanks 60 to 300 km
- how often the truth is inside the app's own 50/80/90/95% cloud
- new model: linear correction of current plus wind, learned on TUNE
- new route: chosen on TUNE from the measured spread of errors
Fri Dec 25 16:53:57 UTC 2026
