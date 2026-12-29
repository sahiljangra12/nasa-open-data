# Validation

Passing these checks means that the data arrived intact and the arithmetic is right. It is not peer review, and it cannot correct errors in a source.

## Before data is published

A **failed** check rejects the new file and keeps the last good one. A **warning** publishes it and lists the check in `data/manifest.json`. Unusual records are kept and listed under `review`.

| Dataset | Rejects the file if | Warns if |
|---|---|---|
| All | Request fails after 4 tries; malformed or unexpected format; record count falls too far | |
| Global temperature | Years are not consecutive from 1880; months are repeated, out of order or in the future; an anomaly is 4 °C or more; the 1951–1980 mean is not zero (±0.02); any months disappear | A past month changes by more than 0.2 °C; an annual value lacks twelve months |
| Asteroid flybys | Row count differs from the API's count; list is empty; over 2% of rows unreadable | API version changes; hazard or Sentry list missing |
| Fireballs | Row count differs; over 2% unreadable; an event is in the future; located events fall by over 2% | |
| Exoplanets | 5,000 planets or fewer; count falls by over 1% | Count differs from the archive's `ps` table |
| DONKI (each feed) | Over 5% unreadable; an event is in the future; Kp outside 0–9; a busy feed is suddenly empty | |
| NOAA | Over 5% unreadable; no observed Kp | |
| Earth events | Over 3% unreadable; dates out of order; events in the 30-day request are missing from the 12-month one; count falls by over 40% | Cross-check or category list unavailable |

## Tests

| Suite | Covers |
|---|---|
| `tests/py/test_http.py` | Retries, `Retry-After`, timeouts, truncated and malformed answers, against a real local server |
| `tests/py/test_pipeline.py` | Every collector; 429, 500, timeout, malformed and empty answers for every source; last-good recovery; duplicates; UTC and leap days; missing values; secrets never written out |
| `tests/py/test_crosscheck.py` | Published data calculated twice: by `calc.js` and by pandas, SciPy and statsmodels |
| `tests/js/calc.test.js` | Known answers for every statistic and status label |
| `tests/e2e/run.mjs` | Both pages in Chromium: charts, controls, exports, failures, refresh, keyboard, touch, 11 screen sizes, axe accessibility rules |

Tolerances in the cross-check: counts and ranks exact; means 1e-12; trend slopes 1e-9 relative; confidence intervals 1e-6 relative; light years 1e-6 relative.

Browser tests replace outside services with stand-ins, so they do not show that a NASA service is up. `data/manifest.json` and the Action's run page show that.
