import argparse
from contextlib import redirect_stdout
import json
import random
import sys
from world import World
from creature_loader import load_creatures
from creature import Creature
from food import Food


def main():
    parser = argparse.ArgumentParser(description="Run local, trusted creatures without a window.")
    parser.add_argument("--seed", type=int, help="Reuse a starting layout for comparisons.")
    parser.add_argument("--json", action="store_true", help="Print a machine-readable practice report.")
    args = parser.parse_args()
    if args.json:
        # Warnings and student print statements should not corrupt the report.
        with redirect_stdout(sys.stderr):
            report = simulate(args.seed, report=True)
        print(json.dumps(report, ensure_ascii=False))
    else:
        simulate(args.seed)


def simulate(seed, *, report=False):
    if seed is not None:
        random.seed(seed)
        if not report:
            print(f"Seed: {seed}")
    Creature._next_id = 0
    Food._next_id = 0

    creature_classes = load_creatures()
    if not creature_classes:
        print("No creature classes found!")
        sys.exit(1)

    names = [c.__name__ for c in creature_classes]
    if not report:
        print(f"参赛生物: {', '.join(names)}")
        print()

    world = World(1660, 1080)
    world.spawn_creatures(creature_classes)

    initial_counts = world.alive_count_by_type()
    if not report:
        print(f"初始数量: {dict(sorted(initial_counts.items()))}")
    peak = initial_counts.copy()
    extinct = {}

    while not world.game_over:
        world.update()
        if report:
            counts = world.alive_count_by_type()
            for kind in initial_counts:
                peak[kind] = max(peak[kind], counts.get(kind, 0))
                if kind not in counts:
                    extinct.setdefault(kind, world.tick)

    if report:
        return {
            "seed": seed, "tick": world.tick,
            "winner": world.winner.creature_type if world.winner else None,
            "scores": [
                {"name": name, "start": n, "peak": peak[name],
                 "alive": counts.get(name, 0), "extinctAt": extinct.get(name)}
                for name, n in sorted(initial_counts.items())
            ],
        }

    print()
    print(f"游戏结束于 Tick: {world.tick}")
    print()

    final_counts = world.alive_count_by_type()
    print(f"最终存活数量: {dict(sorted(final_counts.items()))}")
    print()

    if world.winner:
        winner = world.winner
        print(f"🏆 获胜种群: {winner.creature_type}")
        print(f"   个体: {winner.name}")
        print(f"   能量: {winner.energy:.1f}")
        print(f"   体型: {winner.size:.1f}")
    else:
        print("没有获胜者")

    ranking = world.population_ranking()
    if ranking:
        print()
        print("排名 (按种群数量):")
        for i, (ctype, count) in enumerate(ranking, 1):
            print(f"  {i}. {ctype}: {count}")

    top = world.top_creatures(limit=5)
    if top:
        print()
        print("最强个体:")
        for name, ctype, energy, size, _color in top:
            print(f"  {name} ({ctype}): 能量={energy:.0f}, 体型={size:.1f}")


if __name__ == "__main__":
    main()
