"""Generate the public replay locally using only the five official species."""
from pathlib import Path
import json
import random

from creature import Creature
from creatures import Hunter, Grazer, PackHunter, Scavenger
from creatures.alpha import Alpha
from food import Food
from world import World


def record():
    seed = 42
    random.seed(seed)
    Creature._next_id = Food._next_id = 0
    world = World(1660, 1080)
    roster = [Grazer, Scavenger, PackHunter, Hunter, Alpha]
    names = [c.__name__ for c in roster]
    entries = [{"name": name, "author": "内置示例"} for name in names]
    world.spawn_creatures(roster)
    frames = []
    while True:
        if world.tick % 20 == 0 or world.game_over:
            frames.append({
                "tick": world.tick, "creatures": [
                    [c.id, names.index(c.creature_type), round(c.x), round(c.y),
                     round(c.size, 1), round(c.angle, 2)] for c in world.creatures],
                "food": [[round(f.x), round(f.y), round(f.size)] for f in world.foods],
            })
        if world.game_over:
            break
        world.update()
    counts = world.alive_count_by_type()
    return {
        "title": "示例对局", "phase": "finished", "entries": entries, "seed": seed,
        "frames": frames, "tick": world.tick, "round": 1,
        "result": {
            "winner": world.winner.creature_type if world.winner else None,
            "tick": world.tick, "scores": [
                {"name": name, "alive": counts.get(name, 0)} for name in names
            ],
        },
    }


if __name__ == "__main__":
    path = Path(__file__).parent / "public" / "sample.json"
    path.write_text(json.dumps(record(), separators=(",", ":")), encoding="utf-8")
