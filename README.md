# NASA Open Data Atlas

Plain answers from NASA's main open datasets, with the methods and data behind them. The site has six dashboards (global temperature, asteroid flybys, fireballs, exoplanets, space weather, Earth events) and a catalog of 67 data archives in 8 categories.

Live site: https://sahillab.com/nasa-open-data/

Built by Sahil Lab. Not an official NASA site; NASA has not endorsed or reviewed it.

## How it works

1. A GitHub Action runs `scripts/snapshot.py`. It downloads each source, validates it and writes compact files to `data/`.
2. A source that fails, or sends something implausible, does not replace the last good copy. `data/manifest.json` records the failure and the site shows it.
3. The pages compute every statistic in `calc.js`. The home page and the dashboards share that code, so they cannot disagree.
4. While a page is open it also reads recent EONET events and NOAA's Kp index directly.

The schedule asks for an hourly run. GitHub usually starts it less often: in December 2026 the median gap was 5.8 hours. The site therefore shows when each source was really checked.

| File | Purpose |
|---|---|
| `calc.js` | All statistics, as pure functions |
| `atlas.js` | Loading, status, exports |
| `dash.js`, `app.js` | Dashboards, home page |
| `scripts/atlas/` | Pipeline: `http.py`, `validate.py`, `sources.py`, `run.py` |
| `scripts/restore.py` | Put back an earlier copy of a dataset |
| `data/` | Published data, `manifest.json` (provenance), `status.json` |
| `tests/` | Python, JavaScript and browser tests |

There is no build step and no server. Hosting and automation use GitHub's free service for public repositories.

## Documentation

[Methodology](METHODOLOGY.md) · [Data dictionary](DATA_DICTIONARY.md) · [Data sources](DATA_SOURCES.md) · [Validation](VALIDATION.md) · [Reproducibility](REPRODUCIBILITY.md) · [How to cite](CITATION.cff)

## Run the tests

```
pip install -r tests/requirements.txt
npm install --prefix tests && npx --prefix tests playwright install chromium
node --test tests/js/*.test.js
python -m pytest tests/py
python tests/e2e/build_site.py . /tmp/site && node tests/e2e/run.mjs /tmp/site
```

Test feeds are synthetic. They are written only to temporary folders, never to `data/`.
