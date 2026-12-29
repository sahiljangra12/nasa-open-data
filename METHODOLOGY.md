# Methodology

All times are UTC. A window of N days means N × 24 hours ending at the moment of viewing. Missing values stay missing; they are never counted as zero or filled in. Rounding happens only when a number is written on the page.

<a id="climate"></a>
## Global temperature

Source: NASA GISS GISTEMP v4, global land-ocean means. Values are **anomalies**: differences from the 1951–1980 mean, not absolute temperatures.

- **Annual values** are NASA's own January–December means (`J-D`), used only when all twelve months are published.
- **Year so far** is the mean of the published months. It is ranked only against the same months of other years, and never listed as an annual value.
- **Ranks** use NASA's two-decimal values. Equal values share a rank, and a tie at tenth place is shown in full.
- **10-year mean** is a trailing mean and needs all ten years.
- **Last 10 years vs 1880–1909** is the difference of two plain means.
- **Trend** is ordinary least squares on annual values. The 95% interval uses an effective sample size n(1−r)/(1+r), where r is the lag-1 autocorrelation of the residuals ([Santer et al. 2008](https://doi.org/10.1002/joc.1756)). It covers scatter about the line, not measurement uncertainty. No interval is given when three or fewer effective points remain.
- **Measurement uncertainty** published by GISS is about ±0.04 °C (95%) for recent annual means and ±0.11 °C for 1880 ([Lenssen et al. 2024](https://doi.org/10.1029/2023JD040179); the published table ends in 2020). Ranks a few hundredths apart are not meaningful.
- **Revisions**: NASA recalculates past months. The pipeline takes the new values and records how many months changed.

<a id="asteroids"></a>
## Asteroid flybys

Source: JPL CNEOS close-approach API, passes within 0.05 au of Earth.

- **Time**: JPL gives Barycentric Dynamical Time (TDB). The site converts the Julian date to UTC by subtracting 69.184 s (32.184 s plus 37 leap seconds).
- **Distance**: 1 au = 149,597,870.7 km and 1 lunar distance = 384,400 km. "Closer than the Moon" is tested on the unrounded nominal distance. The 3-sigma range is in the tooltip and the CSV.
- **Past and upcoming** passes are always counted separately. One object passing twice is two passes.
- **Size**: a measured diameter is used when JPL has one. Otherwise D = 1329 km ÷ √albedo × 10^(−H/5) with albedo 0.14, marked `~`; the range shown uses albedos of 0.25 to 0.05.
- **Hazard class** and **impact risk** come only from JPL (the `pha` filter and the Sentry list). The site does not derive risk from distance.

Only known objects are listed. Small asteroids are often found days before or after they pass.

<a id="fireballs"></a>
## Fireballs

Source: JPL CNEOS fireball API, all events, with or without a location.

- **Impact energy** is JPL's estimate of total energy in kilotons of TNT. **Radiated energy** is the measured light, in units of 10^10 J.
- **Map circles**: radius = 5.5 × √(kt) pixels, so area is proportional to energy. The minimum is 2.5 px (also used when energy is not reported) and the maximum 22 px (16 kt).
- The list holds events that US government sensors detected and released, sometimes weeks later. It is not complete, and yearly changes may reflect reporting.

<a id="exoplanets"></a>
## Exoplanets

Source: NASA Exoplanet Archive, Planetary Systems Composite Parameters (`pscomppars`), one row per confirmed planet. The count is checked against distinct names in the archive's `ps` table.

- **Measured and estimated values**: the archive fills gaps with a mass-radius relation. Radii it marks "Calculated Value" are left out of size counts, the size chart and the radius distribution. Masses are labelled measured, minimum (`Msini`) or estimated.
- **Size classes** follow Kepler ([Borucki et al. 2011](https://doi.org/10.1088/0004-637X/736/1/19)): Earth-size below 1.25 Earth radii, super-Earth-size to 2, Neptune-size to 6, Jupiter-size to 15.
- **1.6 Earth radii** is a commonly used upper limit for mostly rocky planets ([Rogers 2015](https://doi.org/10.1088/0004-637X/801/1/41)). Size alone does not make a planet rocky, Earth-like or habitable.
- **Distance**: 1 parsec = 3.26156 light years.
- **Selection effects**: transits favour large planets close to their stars; other methods have other biases. Discovery counts show what surveys can find, not how common planets are.

<a id="spaceweather"></a>
## Space weather

Main source: NASA CCMC DONKI. Flares, coronal mass ejections (CMEs) and geomagnetic storms are downloaded and checked as three separate feeds, 30 days per request because the API refuses more than 60.

- **CME speed** is the analysis DONKI marks most accurate. Plane-of-sky speeds can understate the true speed. CMEs without a speed are counted but not plotted.
- **Flare class** orders by letter, then number (X10 > X2 > M9.9). DONKI logs selected flares only.
- **Supplement**: NOAA SWPC gives the 3-hour Kp index and a GOES X-ray flare list. They are always labelled NOAA and never merged with NASA counts. Those products cover seven days, so this site keeps what it has collected, for up to 92 days, and says when that record starts.
- **Kp estimates and forecasts** are NOAA's and are drawn fainter than observations. This site makes no forecasts.
- **Zero or unknown**: a feed that answers with no events reads 0. A feed that has never answered reads "—". A feed that fails keeps its last good copy, with its date.

<a id="events"></a>
## Earth events

Source: NASA EONET v3, the past 12 months, plus the newest 10 days read live by the page.

- One **event** can have many **observations**. Each event is counted once, by its identifier.
- **Observed**: the latest observation is in the window. **First seen**: the first one is. **Open**: EONET gives no closing date. **Closed** dates come from EONET's sources and can lag.
- **Monthly bars** use the month of first observation. An event with two types is counted under the first.
- **Map position** is the latest one; an area is shown at the mean of its outline.
- **Reversed positions**: EONET publishes some flood outlines as latitude, longitude instead of longitude, latitude (for example EONET_24832). Where the result is impossible, the event is counted but gets no position. A reversed position that still falls on Earth cannot be detected, so treat flood locations with care.
- EONET documents no paging and gives no total, so the pipeline checks that a separate 30-day request is contained in the 12-month one.

EONET is a curated list, not a census. Counts say nothing about severity, people affected or cost.

## Status labels

| Label | Meaning |
|---|---|
| Live | Read from the source by this page within the past hour |
| Current | Last check worked and is on schedule |
| Delayed | The refresh, or the source itself, is later than expected |
| Partially available | At least one feed failed; the others are fresh |
| Cached | The last check failed; the last good copy is shown |
| Stale | No successful download for longer than the source's limit |
| Unavailable | There is no usable copy |

Limits per dataset are in `CATALOG` in `scripts/atlas/run.py`. The site keeps four times apart: when it checked, when it last downloaded, when the source published, and when the observation was made.
