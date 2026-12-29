# Reproduce the main results

Source values change as NASA updates them. To repeat a published number exactly, use the data files from the same commit.

## With this repository

```
git clone https://github.com/sahiljangra12/nasa-open-data && cd nasa-open-data
ATLAS_FORCE=true python scripts/snapshot.py      # Python 3.12, no packages needed
pip install -r tests/requirements.txt
python -m pytest tests/py/test_crosscheck.py     # calc.js against SciPy and statsmodels; needs Node
```

The first command overwrites `data/` with fresh downloads. Skip it to check the committed files.

## From the original source, without this repository

Warming trend since 1970:

```python
import pandas as pd, numpy as np
from scipy import stats
g = pd.read_csv("https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv", skiprows=1, na_values="***")
g = g[(g.Year >= 1970) & g["J-D"].notna()]
x, y = g.Year.to_numpy(float), g["J-D"].to_numpy(float)
fit = stats.linregress(x, y)
e = y - fit.intercept - fit.slope * x
r = max(0, (e[1:] * e[:-1]).sum() / (e**2).sum())
n = len(x) * (1 - r) / (1 + r)
se = np.sqrt((e**2).sum() / (n - 2) / ((x - x.mean())**2).sum())
print(f"{fit.slope*10:.2f} ± {stats.t.ppf(.975, n-2)*se*10:.2f} °C per decade")
```

On December 29, 2026 this gave 0.20 ± 0.02.

Other headline numbers:

- **Asteroids**: `https://ssd-api.jpl.nasa.gov/cad.api?date-min=now&date-max=%2B60&dist-max=0.05`, field `count`. It can differ by one or two, because the site uses exact UTC times.
- **Fireballs**: `https://ssd-api.jpl.nasa.gov/fireball.api`, count rows dated in the past 365 days.
- **Exoplanets**: `select count(*) from pscomppars` in the archive's TAP service.
- **CMEs**: `https://ccmc.gsfc.nasa.gov/DONKI-API/get/CME?startDate=…&endDate=…`, at most 60 days per request; count distinct `activityID`.
- **Earth events**: `https://eonet.gsfc.nasa.gov/api/v3/events?status=all&days=365`, count distinct `id`.

## Verify a file

```python
import json, hashlib
d = json.load(open("data/gistemp.json")); d.pop("_updated")
print(hashlib.sha256(json.dumps(d, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest())
```

The result should equal `sha256` for that dataset in `data/manifest.json`.
