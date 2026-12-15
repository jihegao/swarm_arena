"""Private container endpoint, reached only by its room Durable Object."""
from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from online.runner.referee import Invalid, MAX_SOURCE, match, probe

validating = threading.BoundedSemaphore(6)
playing = threading.Lock()


def encode(obj):
    return json.dumps(obj, separators=(",", ":"), allow_nan=False).encode() + b"\n"


class RefereeHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_json(self, status, body):
        response = encode(body)
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)

    def do_GET(self):
        self.send_json(200 if self.path == "/health" else 404, {})

    def do_POST(self):
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 16 * 1024 * 1024:
            return self.send_json(413, {})
        data = json.loads(self.rfile.read(size))
        if self.path == "/probe":
            if not isinstance(data.get("source"), str) or len(data["source"].encode()) > MAX_SOURCE:
                return self.send_json(413, {})
            with validating:
                try:
                    self.send_json(200, probe(data["source"]))
                except Invalid as exc:
                    self.send_json(422, {"error": str(exc)})
                except RuntimeError:
                    self.send_json(503, {"error": "sandbox unavailable"})
            return
        if self.path != "/match":
            return self.send_json(404, {})
        if not playing.acquire(blocking=False):
            return self.send_json(409, {})
        try:
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.end_headers()
            for item in match(data["entries"], data["seed"]):
                self.wfile.write(encode(item))
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            self.wfile.write(encode({"error": "referee failed"}))
        finally:
            playing.release()


class RefereeServer(ThreadingHTTPServer):
    request_queue_size = 64


if __name__ == "__main__":
    RefereeServer(("0.0.0.0", 8080), RefereeHandler).serve_forever()
