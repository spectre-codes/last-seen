# Credits

## Data
- **Drifting buoys**: NOAA OSMC (Observing System Monitoring Center). Positions of 173 test buoys and 55 tuning buoys, and the hourly fixes of buoy 5501724.
- **Ocean currents, waves and wind**: [Open-Meteo](https://open-meteo.com/), CC BY 4.0. Currents come from the MeteoFrance SMOC model.
- **Stars**: Yale Bright Star Catalogue, 5th edition (Hoffleit and Warren), from the copy at Harvard-Smithsonian CfA. 5,080 stars.

## What was changed or invented
- **The light was moved.** The 24 hours of buoy 5501724 ended in the early afternoon local time. The scene plays at that evening's sunset instead, and runs faster than real time. The Sun, Moon, Venus and stars are where they stood in that sky.
- Venus is drawn dimmer than it was.
- The clouds are invented, and so is the boat you sit in.
- The waves are generated, but as high, as long and from the same direction as the wave model gives for that place and evening.

## Software
- [three.js](https://threejs.org/) (MIT), [Astronomy Engine](https://github.com/cosinekitty/astronomy) (MIT), [Vite](https://vite.dev/) (MIT)
- Typeface: [Archivo](https://github.com/Omnibus-Type/Archivo) by Omnibus-Type, SIL Open Font License 1.1, through Fontsource
- The boat was modelled for this project with a script in Blender: `tools/make_boat.py`. No outside models, photos or recordings are used. All sound is made in the browser.

## Methods
- Sky: S. Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique", 2020
- Sea: J. Tessendorf, "Simulating Ocean Water"; JONSWAP spectrum, Hasselmann et al., 1973
- Tone curve: AgX by Troy Sobotka, polynomial fit by Benjamin Wrensch
