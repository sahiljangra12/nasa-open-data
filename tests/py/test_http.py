"""Real sockets: the client against a local server that misbehaves on purpose."""
import http.server, threading, time
import pytest
import fakes  # noqa: F401  (sets the import path)
from atlas import http as H


@pytest.fixture
def server():
    script, seen = [], []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(dict(self.headers))
            code, headers, body, delay = script.pop(0) if script else (200, {}, b"{}", 0)
            time.sleep(delay)
            try:
                self.send_response(code)
                for k, v in {"Content-Length": str(len(body)), **headers}.items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(body)
            except OSError:
                pass

        def log_message(self, *a):
            pass
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    import urllib.request
    direct = urllib.request.build_opener(urllib.request.ProxyHandler({})).open
    waits = []
    get = lambda **k: H.fetch(f"http://127.0.0.1:{s.server_port}/", opener=direct, sleep=waits.append, **k)
    yield script, seen, waits, get
    s.shutdown()


def test_retries_500_then_succeeds(server):
    script, seen, waits, get = server
    script += [(500, {}, b"", 0), (503, {}, b"", 0), (200, {}, b'{"a":1}', 0)]
    assert get().json() == {"a": 1} and len(seen) == 3 and 1 <= waits[0] <= 2 and 2 <= waits[1] <= 4


def test_honours_retry_after(server):
    script, _, waits, get = server
    script += [(429, {"Retry-After": "7"}, b"", 0), (200, {}, b"{}", 0)]
    get(); assert waits == [7.0]


def test_gives_up_on_long_retry_after(server):
    script, seen, _, get = server
    script += [(429, {"Retry-After": "3600"}, b"", 0)]
    with pytest.raises(H.FetchError, match="3600"):
        get()
    assert len(seen) == 1


def test_bounded(server):
    script, seen, _, get = server
    script += [(500, {}, b"", 0)] * 9
    with pytest.raises(H.FetchError) as e:
        get()
    assert e.value.status == 500 and len(seen) == 4


def test_client_error_is_not_retried(server):
    script, seen, _, get = server
    script += [(400, {}, b"API Error: Date range cannot exceed 60 days.", 0)]
    with pytest.raises(H.FetchError, match="60 days"):
        get()
    assert len(seen) == 1


def test_timeout(server):
    script, _, _, get = server
    script += [(200, {}, b"{}", 1.0)] * 2
    with pytest.raises(H.FetchError, match="(?i)time"):
        get(timeout=0.2, tries=2)


def test_not_modified_sends_etag(server):
    script, seen, _, get = server
    script += [(304, {"Content-Length": "0"}, b"", 0)]
    assert get(headers={"If-None-Match": '"x"'}).not_modified and seen[0]["If-None-Match"] == '"x"'


def test_truncated_body(server):
    script, _, _, get = server
    script += [(200, {"Content-Length": "50"}, b"{}", 0)]
    with pytest.raises((H.FetchError, Exception)):
        get(tries=1)


def test_malformed_json(server):
    script, _, _, get = server
    script += [(200, {}, b"<html>", 0)]
    with pytest.raises(H.FetchError, match="malformed"):
        get().json()


def test_retry_after_date():
    assert H.retry_after("Tue, 29 Dec 2026 10:00:30 GMT", now=1798538400) == 30 and H.retry_after("junk") is None
