# Data dictionary

Every file has `source` and `_updated` (when its content last changed). `null` means not reported.

<a id="climate"></a>
## data/gistemp.json
| Field | Meaning | Unit |
|---|---|---|
| `annual` | `[year, anomaly]`, complete years only | °C vs 1951–1980 |
| `monthly` | `["YYYY-MM", anomaly]` | °C vs 1951–1980 |
| `revision` | Past months NASA changed in the latest update, and the largest change | count, °C |

<a id="asteroids"></a>
## data/closeapproach.json, `rows`
| Field | Meaning | Unit |
|---|---|---|
| `name`, `des` | Full name, designation | |
| `utc` | Close-approach time | UTC |
| `date`, `jd_tdb` | Time as published by JPL | TDB |
| `t_sigma` | 3-sigma time uncertainty | h:min or d_h:min |
| `au`, `au_min`, `au_max` | Nominal, 3-sigma minimum and maximum distance | au |
| `ld` | Nominal distance, rounded; use `au` to calculate | 384,400 km |
| `v` | Speed relative to Earth | km/s |
| `h` | Absolute magnitude | mag |
| `diam_km`, `diam_sigma_km` | Measured diameter and 1-sigma uncertainty | km |
| `pha` | In JPL's potentially hazardous class; `null` if the list was unavailable | |
| `sentry` | On JPL's Sentry list; `null` if unavailable | |

<a id="fireballs"></a>
## data/fireballs.json, `rows` and `rows_unlocated`
| Field | Meaning | Unit |
|---|---|---|
| `date` | Time of peak brightness | UTC |
| `lat`, `lon` | Position (`rows` only) | degrees, north and east positive |
| `e` | Radiated energy | 10^10 J |
| `kt` | Estimated total impact energy | kt TNT |
| `alt`, `vel` | Altitude, speed | km, km/s |

<a id="exoplanets"></a>
## data/exoplanets.json, `rows` in the order of `cols`
| Column | Meaning | Unit |
|---|---|---|
| `pl_name`, `hostname` | Planet, host star | |
| `disc_year`, `discoverymethod` | Discovery | |
| `pl_rade` | Radius | Earth radii |
| `rade_calc` | 1 = radius estimated by the archive, 0 = from a publication | |
| `pl_bmasse` | Best mass | Earth masses |
| `mass_prov` | `Mass`, `Msini` (minimum), `Msin(i)/sin(i)`, or `M-R` (estimated from radius) | |
| `pl_orbper` | Orbital period | days |
| `sy_dist` | Distance | parsec |
| `pl_eqt` | Equilibrium temperature | K |
| `sy_pnum` | Known planets in the system | |
| `controversial` | 1 = existence questioned in the literature | |

<a id="spaceweather"></a>
## data/donki.json (NASA)
| Field | Meaning |
|---|---|
| `flr[]` | `t` peak (or start) time, `begin`, `cls` class, `loc` source location, `id`, `link` |
| `cme[]` | `t` first seen, `speed` km/s, `half` half-angle in degrees, `type`, `tech` measurement method, `cat` catalog, `id`, `link` |
| `gst[]` | `t` start, `kp` maximum Kp, `kps` each reading, `id`, `link` |
| `flr_stale`, `cme_stale`, `gst_stale` | `true` when that feed failed at the last check and an older copy is kept |

## data/swpc.json (NOAA)
| Field | Meaning |
|---|---|
| `kp` | `[start of 3-hour interval, observed Kp]` |
| `kp_forecast` | `[start, Kp, "estimated" or "predicted"]` |
| `flares` | `[peak time, class]` from GOES X-ray data |
| `flares_since` | Start of the flare record kept here |

<a id="events"></a>
## data/eonet.json, `rows` in the order of `cols`
`id`, `title`, `categories`, `closed` (UTC or null), `first` and `last` observation (UTC), `observations` (distinct times), `lon`, `lat` (latest position, WGS 84 degrees), `source_url`

## data/manifest.json, one entry per dataset
| Field | Meaning |
|---|---|
| `checked`, `retrieved` | Last attempt, last successful download |
| `published`, `latest`, `coverage` | Source's own date if stated, newest observation, range |
| `changed` | When the file's content last changed |
| `ok`, `error`, `failures` | Result of the last attempt, failures in a row |
| `records`, `valid`, `missing`, `duplicates` | Counts |
| `validation`, `review` | Check results; unusual records kept for a person to look at |
| `feeds` | The same per feed, for DONKI and NOAA |
| `units`, `baseline`, `cadence`, `expect` | Units, reference period, publication rhythm, status limits in hours |
| `sha256` | Checksum of the content without `_updated` |
| `transform`, `code` | Processing version, git revision |

`data/status.json`, `data/snapshot.json` and `data/apod.json` keep their original form.
