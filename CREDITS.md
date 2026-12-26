# Credits

Everything here that did not come from this project, with its source and licence.

## Data

| What | Source | Licence or terms |
|---|---|---|
| Drifting buoys: positions of 173 test buoys and 55 tuning buoys, and the fixes of the buoys in the stories | [NOAA OSMC](https://osmc.noaa.gov/) through its ERDDAP server | US government data, public domain |
| Drifting buoys of 2022: 23,338 drifts of 759 buoys | [NOAA Global Drifter Program](https://doi.org/10.25921/x46c-3620), hourly, v2.01.1 | Cited as NOAA asks: Elipot, Shane; Sykulski, Adam; Lumpkin, Rick; Centurioni, Luca; Pazos, Mayra (2022). Hourly location, current velocity, and temperature collected from Global Drifter Program drifters world-wide. Subset used: 24-hour drifts of 759 buoys, January to October 2022. NOAA National Centers for Environmental Information. Dataset. https://doi.org/10.25921/x46c-3620. Accessed 25 December 2026 |
| Ocean currents (MeteoFrance SMOC model), waves and wind | [Open-Meteo](https://open-meteo.com/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Weather data by Open-Meteo.com. Changed: we turn it into drift and into a wave field. Open-Meteo's own credit for its sources: "MeteoFrance MFWAM waves, SMOC currents and tides, and sea surface temperature: generated using E.U. Copernicus Marine Service Information (https://doi.org/10.48670/moi-00017, https://doi.org/10.48670/moi-00016)" |
| Past wind (ERA5) in the test files of 2026 and in the formula that is not in the app | [Open-Meteo, historical weather](https://open-meteo.com/en/docs/historical-weather-api) | CC BY 4.0. ERA5: "generated using Copernicus Climate Change Service information". Hersbach, H., Bell, B., Berrisford, P., Biavati, G., Horányi, A., Muñoz Sabater, J., Nicolas, J., Peubey, C., Radu, R., Rozum, I., Schepers, D., Simmons, A., Soci, C., Dee, D., Thépaut, J-N. (2023). ERA5 hourly data on single levels from 1940 to present [Data set]. ECMWF. https://doi.org/10.24381/cds.adbb2d47 |
| Cloud positions: VIIRS corrected reflectance, 17 December, 15 August and 15 July 2026 | [NASA GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api) | Free to use. "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS)." |
| Stars: the 5,070 brightest of the HYG database v4.4, by David Nash | [HYG database](https://codeberg.org/astronexus/hyg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Our file `public/stars.bin` is made from it and has the same licence |
| Coastlines: 1:50m land, version of the natural-earth-vector repository. Our file `public/land.bin` | [Natural Earth](https://www.naturalearthdata.com/downloads/50m-physical-vectors/50m-land/) | Public domain |
| How the wind pushes boats and people: five of the rates in Allen's field data | [Breivik and Allen, 2008](https://arxiv.org/abs/1111.1102), J. Marine Systems 69, compared with the table in [OpenDrift](https://github.com/OpenDrift/opendrift) | Published numbers, cited |
| Difference between magnetic and true north: World Magnetic Model 2025 | [NOAA and British Geological Survey](https://www.ncei.noaa.gov/products/world-magnetic-model), through the geomagnetism package | Public domain |

## Pictures

| What | Source | Licence |
|---|---|---|
| Sky, morning and evening: "Kloppenheim 06 (Pure Sky)" | [Poly Haven](https://polyhaven.com/a/kloppenheim_06_puresky) | CC0 |
| Sky, sunset: "Evening Road 01 (Pure Sky)" | [Poly Haven](https://polyhaven.com/a/evening_road_01_puresky) | CC0 |
| Sky, day: "Kloofendal 48d Partly Cloudy (Pure Sky)" | [Poly Haven](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | CC0 |
| Photograph of two drifting buoys on deck | [NOAA Climate.gov](https://www.climate.gov/news-features/climate-tech/doing-their-part-drifter-buoys-provide-ground-truth-climate-data), courtesy NOAA Atlantic Oceanographic and Meteorological Laboratory | US government work, free to use with credit ([Climate.gov terms](https://www.climate.gov/faqs)). Its use here does not mean that NOAA endorses this project |

## Software

The full licence texts of everything in the built page are in [THIRD_PARTY_LICENSES.txt](public/THIRD_PARTY_LICENSES.txt), which is published [with the page](https://spectre-codes.github.io/last-seen/THIRD_PARTY_LICENSES.txt).

| What | Licence |
|---|---|
| [three.js](https://threejs.org/) | MIT |
| [Astronomy Engine](https://github.com/cosinekitty/astronomy) | MIT |
| [geomagnetism](https://github.com/naturalatlas/geomagnetism) | Apache 2.0 |
| [Vite](https://vite.dev/), [Rolldown](https://rolldown.rs/), [Vitest](https://vitest.dev/) | MIT |
| [TypeScript](https://www.typescriptlang.org/), [Playwright](https://playwright.dev/) | Apache 2.0 |
| Typeface [Archivo](https://github.com/Omnibus-Type/Archivo) by Omnibus-Type, through [Fontsource](https://fontsource.org/fonts/archivo) | SIL Open Font License 1.1 |
| Typeface [Noto Nastaliq Urdu](https://fonts.google.com/noto/specimen/Noto+Nastaliq+Urdu), through [Fontsource](https://fontsource.org/fonts/noto-nastaliq-urdu) | SIL Open Font License 1.1 |

## Made for this project

- The view from above (clouds, sea and glow in `src/render/above.ts`) was written by Duet for this project as a look test, and rewritten here to run on the app's data.
- The boats, the lantern, the can and the buoy. The boat comes from a script in Blender: `tools/make_boat.py`. The wood texture is made by the same script.
- All sound is made in the browser. There are no recordings.
- The Urdu on the search card is our own translation.

## Methods we followed

- Sky: S. Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique", 2020
- Sea: J. Tessendorf, "Simulating Ocean Water"; JONSWAP spectrum, Hasselmann et al., 1973
- Tone curves: AgX by Troy Sobotka, with the polynomial fit by Benjamin Wrensch as it is used in three.js (MIT); [ACES filmic fit](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/) by Krzysztof Narkowicz (CC0 or MIT)

## What we changed or invented

- **Story:** both boats, the lamp, and that anyone is missing. The drift is the drift of a real buoy.
- **The hour:** the missing boat's day is played later than the data, so that each story ends at sunrise: 1 hour in the Indian Ocean, 15 in the Pacific, 8 in the North Atlantic. The searches are on the morning after.
- **Clouds:** their places are real. Their height, fine shape and light are ours. The satellite picture was taken by day and is shown as night. We opened the clouds over the drift.
- **Waves:** generated, but as high, as long and from the same direction as the wave model gives for that place and morning.
- Venus is drawn dimmer than it was, and the night sky far brighter than the eye would see it.
