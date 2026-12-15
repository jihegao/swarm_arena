"""Exercise a disposable room with the real Worker and Linux referee.

Run from the repository root: python -m online.test.rooms [--players 48]
Defaults to local development. To test your own deployment set ARENA_TEST_URL
and supply TEACHER_KEY via the environment. Credentials are never printed.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import os
from pathlib import Path
import secrets
import time

from arena import endpoint, request, source_file


def expect_error(status, url, *args):
    try:
        request(url, *args)
    except ValueError as exc:
        if not str(exc).startswith(f"HTTP {status} "):
            raise
    else:
        raise AssertionError(f"Expected an HTTP {status} error")


def run(players):
    server = endpoint(os.getenv("ARENA_TEST_URL", "http://127.0.0.1:8787"))
    teacher = os.getenv("TEACHER_KEY")
    if not teacher and server == "http://127.0.0.1:8787":
        for line in Path(".dev.vars").read_text().splitlines():
            if line.startswith("TEACHER_KEY="):
                teacher = line.split("=", 1)[1].strip().strip("'\"")
    if not teacher:
        raise SystemExit("Set TEACHER_KEY to test a deployment")
    base = server + "/api/rooms"
    key = secrets.token_urlsafe(32)
    expect_error(403, base, {}, key)
    start = time.monotonic()
    room = request(base, {"title": "课堂联调"}, teacher)
    url = base + "/" + room["code"]
    host = room["hostToken"]
    source = source_file(Path("examples/sprout.py"))
    keys = [secrets.token_urlsafe(32) for _ in range(players)]

    def log(*msg):
        print(f"{time.monotonic() - start:.1f}s", *msg, flush=True)

    def action(op, **data):
        return request(url + "/" + op, data, host)

    def submit(i, revision=1):
        name = f"Swimmer{i}" if i else "海洋扁豆"
        text = source.replace("Sprout", name) + f"\n# Revision {revision}\n"
        data = request(url + "/entries?receipt=1", {"author": f"同学{i}", "source": text}, keys[i])
        entry = data["entry"]
        assert "entries" not in data and entry["id"] == data["entryId"]
        assert "owner" not in entry and "source" not in entry
        assert entry["digest"] == hashlib.sha256(text.encode()).hexdigest()
        return entry

    try:
        assert request(url + "/claim", {}, teacher)["hostToken"] == host
        expect_error(403, url + "/claim", {}, key)
        expect_error(403, url + "/start", {}, key)
        expect_error(409, url + "/start", {}, host)
        expect_error(400, url + "/entries", {"source": "x=0"}, key)
        expect_error(422, url + "/entries", {"source": source + "\nsyntax error"}, key)
        log("teacher checks and probe passed")
        with ThreadPoolExecutor(max_workers=min(16, players)) as pool:
            entries = list(pool.map(submit, range(players)))
        view = request(url)
        assert len(view["entries"]) == players
        assert all("owner" not in e and "source" not in e for e in view["entries"])
        assert not {"host", "hostToken", "attempts"} & view.keys()
        assert submit(0)["version"] == 1
        assert submit(0, 2)["version"] == 2
        expect_error(409, url + "/entries", {"source": source, "author": "同学0"}, key)
        expect_error(409, url + "/entries", {"source": source.replace("Sprout", "海洋扁豆")}, key)
        log(players, "submissions accepted and receipts verified")
        assert action("start", seed=42)["phase"] == "running"
        expect_error(409, url + "/entries", {"source": source}, key)
        expect_error(409, url + "/start", {}, host)
        deadline = time.monotonic() + 320
        while time.monotonic() < deadline:
            state = request(url)
            if state["phase"] != "running":
                break
            time.sleep(2)
        assert state["phase"] == "finished", state.get("error")
        result = state["result"]
        assert all(not row["issue"] and not row["errors"] for row in result["scores"])
        for row in result["scores"]:
            assert row["start"] == 200 // players
            assert row["peak"] >= max(row["start"], row["alive"])
            assert (row["extinctAt"] is None) == (row["alive"] > 0)
        assert len(result["scores"]) == players
        log("tick", result["tick"], "winner", result["winner"])
        last = -1
        while last < state["tick"]:
            frames = request(f"{url}?after={last}&round=1")["frames"]
            assert 1 <= len(frames) <= 50
            for frame in frames:
                assert frame["tick"] > last
                last = frame["tick"]
        assert last == state["tick"] == result["tick"]
        assert len(frames[-1]["creatures"]) == sum(e["alive"] for e in result["scores"])
        view = action("reopen")
        assert view["phase"] == "waiting" and view["result"] is None
        assert request(url + "?after=-1&round=1")["frames"] == []
        assert submit(0, 3)["version"] == 3
        assert len(action("remove", id=entries[0]["id"])["entries"]) == players - 1
        log("verified replay, reopen, update, removal")
    finally:
        action("close")
    expect_error(404, url)
    log("room closed and no longer readable")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--players", choices=range(2, 49), type=int, default=2)
    run(parser.parse_args().players)
