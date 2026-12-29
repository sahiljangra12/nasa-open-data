"""Validation layer shared by every dataset.

fail  -> the new snapshot is rejected and the last good file stays in place
warn  -> published, but flagged in data/manifest.json for a person to look at
Outliers are flagged, never deleted. Rows that cannot be parsed are left out and counted.
"""
import datetime as dt, math


class Rejected(Exception):
    """The candidate snapshot failed a blocking check."""


class Report:
    def __init__(self):
        self.checks, self.missing, self.review = [], {}, []
        self.records = self.valid = self.duplicates = 0

    def check(self, name, ok, detail="", level="fail"):
        self.checks.append({"check": name, "result": "pass" if ok else level, **({"detail": str(detail)[:300]} if detail and not ok else {})})
        return ok

    def flag(self, item):
        """Unusual but possibly real: keep the record, list it for review."""
        if len(self.review) < 25:
            self.review.append(str(item)[:160])

    @property
    def failures(self):
        return [c for c in self.checks if c["result"] == "fail"]

    def raise_if_failed(self):
        if self.failures:
            raise Rejected("; ".join(f'{c["check"]}: {c.get("detail", "failed")}' for c in self.failures))


def num(v):
    """Source value to float. Blank, null and asterisks are missing (None), never zero."""
    if v is None:
        return None
    s = str(v).strip()
    if s == "" or "*" in s:
        return None
    x = float(s)
    if not math.isfinite(x):
        raise ValueError(f"non-finite value {v!r}")
    return x


def iso(s):
    """Parse the UTC timestamp styles used by the sources; return 'YYYY-MM-DDTHH:MM[:SS]Z'."""
    t = str(s).strip().replace(" ", "T")
    if len(t) == 10:
        t += "T00:00"
    d = dt.datetime.fromisoformat(t.replace("Z", "+00:00"))
    d = d.replace(tzinfo=dt.timezone.utc) if d.tzinfo is None else d.astimezone(dt.timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%SZ" if d.second else "%Y-%m-%dT%H:%MZ")


def coords_ok(lat, lon):
    return lat is not None and lon is not None and -90 <= lat <= 90 and -180 <= lon <= 180


def dedupe(rows, key, better=None):
    """Keep one row per key (first seen, or the one `better` prefers). Returns rows, number dropped."""
    out, dropped = {}, 0
    for r in rows:
        k = key(r)
        if k in out:
            dropped += 1
            if better and better(r, out[k]):
                out[k] = r
        else:
            out[k] = r
    return list(out.values()), dropped


def shrink_check(rep, new, old, min_ratio, what="records"):
    """Block an unexpected fall in record count relative to the last good snapshot."""
    if old:
        rep.check(f"{what} not unexpectedly reduced", new >= old * min_ratio, f"{new} now, {old} before (limit {min_ratio:.0%})")
