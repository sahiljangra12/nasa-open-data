"""HTTP client: timeouts, bounded backoff with jitter, Retry-After, conditional requests."""
import json, os, random, re, time
import email.utils
import urllib.error, urllib.request

UA = "nasa-open-data-atlas/2 (+https://github.com/sahiljangra12/nasa-open-data)"
RETRY = {408, 425, 429, 500, 502, 503, 504}
MAX_WAIT = 60.0


class FetchError(Exception):
    def __init__(self, msg, status=None):
        super().__init__(scrub(msg))
        self.status = status


def scrub(text):
    """Never let a credential reach a log, a commit or a public JSON file."""
    text = re.sub(r"(api_key=)[^&\s'\"]+", r"\1***", str(text))
    key = os.environ.get("NASA_API_KEY")
    return text.replace(key, "***") if key else text


def retry_after(value, now=None):
    """Seconds to wait from a Retry-After header (delta-seconds or HTTP date), or None."""
    if not value:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        try:
            return max(0.0, email.utils.parsedate_to_datetime(value).timestamp() - (now or time.time()))
        except (TypeError, ValueError):
            return None


class Response:
    def __init__(self, status, body, headers):
        self.status, self.body, self.headers = status, body, {k.lower(): v for k, v in headers.items()}

    @property
    def not_modified(self):
        return self.status == 304

    @property
    def text(self):
        return self.body.decode("utf-8")

    def json(self):
        try:
            return json.loads(self.text)
        except (ValueError, UnicodeDecodeError) as e:
            raise FetchError(f"malformed JSON ({len(self.body)} bytes): {e}")


def fetch(url, timeout=60, tries=4, headers=None, opener=None, sleep=time.sleep, rng=random.random):
    """GET with full-jitter exponential backoff. 4xx other than 408/425/429 fail at once."""
    opener = opener or urllib.request.urlopen
    last = None
    for attempt in range(tries):
        wait = None
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
            with opener(req, timeout=timeout) as r:
                body = r.read()
                want = r.headers.get("Content-Length")
                if want and want.isdigit() and not r.headers.get("Content-Encoding") and len(body) != int(want):
                    raise FetchError(f"truncated response: {len(body)} of {want} bytes")
                return Response(r.status, body, dict(r.headers))
        except urllib.error.HTTPError as e:
            if e.code == 304:
                return Response(304, b"", dict(e.headers or {}))
            detail = ""
            try:
                detail = " " + e.read(160).decode("utf-8", "replace").strip()
            except Exception:
                pass
            last = FetchError(f"HTTP {e.code}{detail}", e.code)
            if e.code not in RETRY:
                raise last
            wait = retry_after((e.headers or {}).get("Retry-After"))
            if wait is not None and wait > MAX_WAIT:
                raise FetchError(f"HTTP {e.code}; server asked to wait {wait:.0f} s", e.code)
        except FetchError as e:
            last = e
        except (OSError, TimeoutError) as e:  # URLError, timeouts, resets
            last = FetchError(f"{type(e).__name__}: {e}")
        if attempt < tries - 1:
            sleep(wait if wait is not None else min(MAX_WAIT, 2.0 * 2 ** attempt) * (0.5 + rng() / 2))
    raise last
