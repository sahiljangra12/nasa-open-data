# Data sources

| Dataset | Provider and query | Updates | Citation or terms |
|---|---|---|---|
| Global temperature | NASA GISS, [GLB.Ts+dSST.csv](https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv) | Monthly | GISTEMP Team, 2026: GISS Surface Temperature Analysis (GISTEMP), version 4. Lenssen et al. 2024, [doi:10.1029/2023JD040179](https://doi.org/10.1029/2023JD040179) |
| Asteroid flybys | JPL CNEOS, [cad.api](https://ssd-api.jpl.nasa.gov/doc/cad.html): 31 days back to 62 ahead, `dist-max=0.05`; [sentry.api](https://ssd-api.jpl.nasa.gov/doc/sentry.html) | Continuous | NASA/JPL CNEOS |
| Fireballs | JPL CNEOS, [fireball.api](https://ssd-api.jpl.nasa.gov/doc/fireball.html), no filter | Irregular | NASA/JPL CNEOS |
| Exoplanets | NASA Exoplanet Archive, [TAP](https://exoplanetarchive.ipac.caltech.edu/docs/TAP/usingTAP.html), table `pscomppars` | About weekly | [doi:10.26133/NEA13](https://doi.org/10.26133/NEA13) |
| Space weather | NASA CCMC, [DONKI API](https://ccmc.gsfc.nasa.gov/tools/DONKI/): FLR, CME, GST, 90 days | As analysed | CCMC asks that event and validation studies involve the submitting forecasters; see its page |
| Kp index, GOES flares | NOAA SWPC, [products](https://services.swpc.noaa.gov/products/) | 3-hourly | NOAA, not NASA |
| Earth events | NASA [EONET v3](https://eonet.gsfc.nasa.gov/docs/v3), `status=all&days=365` | Hourly to daily | See EONET's disclaimer |
| Picture of the day | NASA APOD feed | Daily | Some images are copyrighted; the credit is shown |
| Read by the browser only | EPIC, GIBS, CMR, NASA Image and Video Library, SDO | | See each service |

## Change on September 30, 2026

CCMC moved the DONKI API from `kauai.ccmc.gsfc.nasa.gov/DONKI/WS/get/` to `ccmc.gsfc.nasa.gov/DONKI-API/get/` and switched the old service off. The new API refuses ranges over 60 days.

## Reuse

Most NASA data are free to reuse with credit, but check each provider's terms. NASA's name and logos may not be used to suggest endorsement. This repository does not yet state a licence for its own code.

Software included: Chart.js (MIT), Leaflet 1.9.4 (BSD 2-Clause).
