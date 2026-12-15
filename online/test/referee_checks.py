"""Linux integration tests. Pipe into python -B - inside the referee image."""
import time
import unittest

from online.runner.referee import Guest, Invalid, match, probe, proxy_class


def creature(name="Minnow", decide="return Action(0, 0)"):
    return f'''
from creature import Creature, Action

class {name}(Creature):
    def __init__(self, x, y):
        super().__init__(x, y, "{name}")

    def decide(self, p):
        {decide}
'''


class RefereeTests(unittest.TestCase):
    def test_probe_and_import(self):
        self.assertEqual(probe(creature()), {"name": "Minnow"})
        self.assertEqual(probe(creature("海洋扁豆")), {"name": "海洋扁豆"})
        with self.assertRaisesRegex(Invalid, "唯一|一个"):
            probe(creature() + creature("Other"))
        with self.assertRaisesRegex(Invalid, "Action"):
            probe(creature(decide="return None"))
        with self.assertRaisesRegex(Invalid, "有限"):
            probe(creature(decide="return Action(float('nan'), 0)"))
        with self.assertRaisesRegex(Invalid, "第 1 行"):
            probe("no such syntax\n")

    def test_file_access_denied(self):
        with self.assertRaisesRegex(Invalid, "PermissionError"):
            probe("open('/etc/hostname')\n" + creature())

    def test_resource_limits(self):
        start = time.monotonic()
        with self.assertRaisesRegex(Invalid, "超时|资源限制"):
            probe(creature(decide="while True: pass"))
        self.assertLess(time.monotonic() - start, 6)
        with self.assertRaisesRegex(Invalid, "MemoryError|资源限制"):
            probe("a = bytearray(100_000_000)\n" + creature())

    def test_referee_clamps_even_modified_constructor(self):
        source = creature().replace('y, "Minnow")', '''y, "Minnow")
        self.max_speed = self.max_energy = self.vision_radius = self.energy = 900
        self.x = -100''')
        guest = Guest(source, 5)
        self.addCleanup(guest.close)
        c = proxy_class("Minnow", guest)(40, 80)
        c.clamp()
        self.assertAlmostEqual(c.budget_cost(), 1.5)
        self.assertEqual(c.x, 40)
        self.assertEqual(c.energy, c.max_energy)

    def test_other_species_survives_failure(self):
        sources = [
            'raise ValueError("bad load")',
            creature("Bad", "return None"),
            creature("Bad", "while True: pass"),
        ]
        for source in sources:
            with self.subTest(source=source):
                events = list(match([{"name": "Bad", "source": source},
                                     {"name": "Minnow", "source": creature()}], 42))
                result = events[-1]["result"]
                self.assertEqual(result["winner"], "Minnow")
                self.assertTrue(result["scores"][0]["issue"])
                self.assertEqual(result["scores"][0]["alive"], 0)
                self.assertIsNone(result["scores"][1]["issue"])
                self.assertEqual(events[-2]["tick"], result["tick"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
