from __future__ import annotations

import argparse
from http.client import IncompleteRead
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import arena
from world import PopulationStats, World


class PopulationStatsTests(unittest.TestCase):
    def test_extinction_is_exact_even_between_keyframes(self):
        world = World()
        with patch.object(world, "alive_count_by_type", side_effect=[
                {"a": 2, "b": 2}, {"a": 3, "b": 4}, {"b": 1}, {"b": 2}]):
            stats = PopulationStats(world)
            for tick in (1, 2, 3):
                world.tick = tick
                stats.observe(world)
        self.assertEqual(stats.score("a"), {
            "name": "a", "start": 2, "peak": 3, "alive": 0, "extinctAt": 2,
        })
        self.assertEqual(stats.score("b"), {
            "name": "b", "start": 2, "peak": 4, "alive": 2, "extinctAt": None,
        })


class StudentCLITests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        (self.root / "creatures").mkdir()
        (self.root / "examples").mkdir()
        (self.root / "examples/sprout.py").write_bytes((arena.ROOT / "examples/sprout.py").read_bytes())
        root = patch.object(arena, "ROOT", self.root)
        root.start()
        self.addCleanup(root.stop)

    def test_init_does_not_overwrite_and_uses_student_name(self):
        args = argparse.Namespace(name="SeaPea", author="豆子", route="rule-based")
        result = arena.init(args)
        code = arena.source_file(Path(result["file"]))
        self.assertIn("# Author: 豆子", code)
        self.assertIn('super().__init__(x, y, "SeaPea"', code)
        self.assertIn("待填写", code)
        with self.assertRaises(ValueError):
            arena.init(args)
        for name in ("../file", "MyCreature", "if", "1code", "_hidden", "Action", "math"):
            args.name = name
            with self.assertRaises(ValueError):
                arena.init(args)

    @patch.dict(os.environ, {"ARENA_ENTRY_KEY": ""})
    def test_separate_credentials_per_room_and_host(self):
        first = arena.credential("https://a", "ABCDEF12")
        self.assertEqual(first, arena.credential("https://a", "ABCDEF12"))
        self.assertNotEqual(first, arena.credential("https://b", "ABCDEF12"))
        self.assertNotEqual(first, arena.credential("https://a", "ABCDEF13"))

    def test_syntax_check_and_submit_never_import_the_file(self):
        p = self.root / "submission.py"
        p.write_text("raise AssertionError('should not execute')", encoding="utf-8")
        self.assertIn("raise", arena.source_file(p))
        p.write_text("def invalid(", encoding="utf-8")
        with self.assertRaises(SyntaxError):
            arena.source_file(p)

    def test_only_https_or_localhost(self):
        self.assertEqual(arena.endpoint("http://localhost:8787/"), "http://localhost:8787")
        for invalid in ("http://other", "https://example.com/foo", "https://a:b@host/"):
            with self.assertRaises(ValueError):
                arena.endpoint(invalid)

    @patch("arena.time.sleep")
    @patch("arena.urllib.request.build_opener")
    def test_lost_receipt_retries_same_body_and_credential(self, build, sleep):
        opener = build.return_value
        opener.open.side_effect = [
            IncompleteRead(b'{"entry":'),
            io.BytesIO(b'{"entry":{"version":1}}'),
        ]
        url = "https://example.com/api/rooms/ABCDE234/entries?receipt=1"
        response = arena.request(url, {"source": "test"}, "test-key")
        self.assertEqual(response["entry"]["version"], 1)
        self.assertEqual(opener.open.call_count, 2)
        first, second = (call.args[0] for call in opener.open.call_args_list)
        self.assertEqual(first.data, second.data)
        self.assertEqual(first.headers["Authorization"], second.headers["Authorization"])
        sleep.assert_called_once()

    @patch("arena.urllib.request.build_opener")
    def test_no_automatic_retry_for_teacher_actions(self, build):
        build.return_value.open.side_effect = IncompleteRead(b"{")
        with self.assertRaisesRegex(ValueError, "响应不完整"):
            arena.request("https://example.com/api/rooms", {}, "test-key")
        self.assertEqual(build.return_value.open.call_count, 1)

    def test_sample_can_be_checked_without_packages(self):
        res = subprocess.run(
            [sys.executable, "-S", "arena.py", "check", "examples/sprout.py"],
            capture_output=True, text=True, check=True,
        )
        self.assertIn('"ok": true', res.stdout)


if __name__ == "__main__":
    unittest.main()
