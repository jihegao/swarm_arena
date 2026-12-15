"""Trusted side of the match. Uploads are never imported by the referee."""
from __future__ import annotations

import json
import math
import random
import socket
import subprocess
import sys
import time
from contextlib import ExitStack
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace

from creature import Action, Creature
from food import Food
from world import PopulationStats, World

WIDTH, HEIGHT = 1660, 1080
MAX_PLAYERS = 48
MAX_SOURCE = 48 * 1024


class Invalid(Exception):
    """A private validation error to return to the submitting student."""


def finite(n):
    return type(n) in (float, int) and -1e15 < n < 1e15 and math.isfinite(n)


class Guest:
    """One persistent, resource-limited Python process per species."""

    def __init__(self, source, seed, *, probe=False):
        if len(source.encode("utf-8")) > MAX_SOURCE:
            raise Invalid("代码不能超过 48 KiB")
        self.sock, child = socket.socketpair()
        self.issue = None
        self.errors = 0
        self.slow = 0.0
        with child:
            self.process = subprocess.Popen(
                [sys.executable, "-ISB", str(Path(__file__).with_name("guest.py")),
                 "probe" if probe else "play"],
                stdin=child, stdout=child, stderr=subprocess.DEVNULL,
                env={}, cwd="/", close_fds=True,
            )
        try:
            if self.call(None, timeout=4) != "ready":
                raise RuntimeError("guest startup failed")
        except Exception as exc:
            self.close()
            raise RuntimeError("sandbox initialization failed") from exc
        try:
            if self.call(["load", [source, seed]], timeout=1.5) != "ok":
                raise Invalid("无法载入生物类")
        except Exception:
            self.close()
            raise

    def close(self):
        self.sock.close()
        if self.process.poll() is None:
            self.process.kill()
        self.process.wait()

    def call(self, request, timeout=0.5):
        """Bound writes and complete reads, including partial or oversized replies."""
        start = time.monotonic()
        try:
            if request is not None:
                self.sock.settimeout(timeout)
                self.sock.sendall(json.dumps(request, separators=(",", ":")).encode() + b"\n")
            data = bytearray()
            while not data.endswith(b"\n"):
                left = start + timeout - time.monotonic()
                if left <= 0:
                    raise TimeoutError
                self.sock.settimeout(left)
                chunk = self.sock.recv(65536)
                if not chunk or len(data) + len(chunk) > 65536:
                    raise Invalid("生物退出、超出资源限制或返回内容过长")
                data.extend(chunk)
            self.slow += max(0, time.monotonic() - start - 0.003)
            if self.slow > 5:
                raise TimeoutError
            result = json.loads(data)
            if isinstance(result, dict):
                msg = result.get("error")
                if isinstance(msg, str):
                    raise Invalid(msg[:200].encode("utf-8", "replace").decode())
                raise Invalid("响应格式不正确")
            return result
        except TimeoutError:
            raise Invalid("决策超时，请简化计算并检查循环") from None
        except (OSError, ValueError, RecursionError):
            raise Invalid("决策进程异常退出或响应无效") from None

    def spawn(self, key, x, y):
        reply = self.call(["spawn", [key, x, y]])
        if (type(reply) is not list or len(reply) != 5 or type(reply[0]) is not str
                or not all(finite(n) for n in reply[1:]) or reply[4] <= 0):
            raise Invalid("请检查生物名称、速度、能量和视野的初始值")
        return reply

    def actions(self, rows, *, strict=False):
        replies = self.call(["step", rows])
        if type(replies) is not list or len(replies) != len(rows):
            raise Invalid("decide 的响应数量不正确")
        for row, a in zip(rows, replies):
            if (type(a) is list and len(a) == 4 and finite(a[0]) and finite(a[1])
                    and (a[2] is None or type(a[2]) is int) and type(a[3]) is bool):
                yield Action(*a)
            else:
                self.errors += 1
                if strict or self.errors >= 10:
                    raise Invalid("decide 必须返回有效的 Action")
                yield Action(row[3], 0)

    def disqualify(self, issue):
        self.issue = issue
        self.close()


@dataclass(frozen=True)
class Inactive:
    """A submission can pass a probe but fail to load under the game seed."""

    issue: str = "载入失败"
    errors: int = 0


def probe(source):
    """Run constructor and two different perceptions in a disposable guest."""
    guest = Guest(source, 42, probe=True)
    try:
        name, speed, maximum, vision, energy = guest.spawn(0, 100, 100)
        if (not 1 <= len(name) <= 24 or name.lower() == "mycreature" or
                not all(c.isalnum() or c in "_-" for c in name)):
            raise Invalid("请取一个独特的生物名，限 1–24 个汉字、字母、数字、横线或下划线")
        # Supply the same, budget-clamped attributes a live creature receives.
        c = SimpleNamespace(energy=energy, max_energy=maximum, max_speed=speed, vision_radius=vision)
        Creature.clamp(c)
        row = [0, 100, 100, 0, 0, c.energy, c.max_energy, c.max_speed, c.vision_radius,
               0, 0, Creature.size.fget(c)]
        for field in [([], []), ([[111, 104, 35, 3]], [
                [88, 110, "Other", 2, 8, 1.4], [124, 103, "Other", 3, 4, 0.6]])]:
            list(guest.actions([[*row, *field]], strict=True))
        return {"name": name}
    finally:
        guest.close()


def proxy_class(name, guest):
    """Only numeric initial attributes cross into the authoritative World."""
    class Proxy(Creature):
        def __init__(self, x, y):
            super().__init__(x, y, name)
            if not guest.issue:
                try:
                    kind, self.max_speed, self.max_energy, self.vision_radius, self.energy = (
                        guest.spawn(self.id, x, y))
                    if kind != name:
                        raise Invalid("生物名称变化")
                except Invalid:
                    guest.disqualify("初始化失败")

        def decide(self, perception):
            raise RuntimeError("online decisions are batched")

    Proxy.__name__ = name
    return Proxy


class Arena(World):
    def __init__(self, guests):
        super().__init__(WIDTH, HEIGHT)
        self.guests = guests

    def _row(self, c):
        p = self._build_perception(c)
        return [c.id, c.x, c.y, c.angle, c.speed, c.energy, c.max_energy, c.max_speed,
                c.vision_radius, c.cooldown, c.reproduce_cooldown, c.size,
                [[f.x, f.y, f.amount, f.size] for f in p.nearby_food],
                [[o.x, o.y, o.creature_type, o.creature_id, o.size, o.energy_pct]
                 for o in p.nearby_creatures]]

    def _decisions(self, alive):
        batches = {}
        for c in alive:
            batches.setdefault(c.creature_type, []).append(c)
        actions = {}
        for kind, members in batches.items():
            guest = self.guests[kind]
            if not guest.issue:
                try:
                    answers = list(guest.actions([self._row(c) for c in members]))
                    actions.update((c.id, a) for c, a in zip(members, answers))
                    continue
                except Invalid:
                    guest.disqualify("多次异常" if guest.errors >= 10 else "超时或运行出错")
            for c in members:
                c.energy = 0
                actions[c.id] = Action(c.angle, 0)
        return [actions[c.id] for c in alive]

    def _check_win_condition(self):
        self.creatures = [c for c in self.creatures if not self.guests[c.creature_type].issue]
        super()._check_win_condition()


def match(entries, seed):
    """One game per server at a time. Yields replay keyframes, then the result."""
    if not 2 <= len(entries) <= MAX_PLAYERS:
        raise Invalid("需要 2–48 个物种")
    indices = {e["name"]: i for i, e in enumerate(entries)}
    if len(indices) != len(entries):
        raise Invalid("物种名重复")
    random.seed(seed)
    Creature._next_id = Food._next_id = 0
    deadline = time.monotonic() + 180
    with ExitStack() as stack:
        guests = {}
        for i, entry in enumerate(entries):
            try:
                guest = Guest(entry["source"], seed + i)
            except Invalid:
                # Propagate infrastructure errors, discard only a bad program.
                guest = Inactive()
            else:
                stack.callback(guest.close)
            guests[entry["name"]] = guest
        world = Arena(guests)
        world.spawn_creatures([proxy_class(name, g) for name, g in guests.items()])
        world.creatures = [c for c in world.creatures if not guests[c.creature_type].issue]
        stats = PopulationStats(world)
        while True:
            if world.tick % 10 == 0 or world.game_over:
                yield {"tick": world.tick, "creatures": [
                    [c.id, indices[c.creature_type], round(c.x), round(c.y),
                     round(c.size, 1), round(c.angle, 2)] for c in world.creatures
                ], "food": [[round(f.x), round(f.y), round(f.size)] for f in world.foods]}
            if world.game_over:
                break
            if time.monotonic() > deadline:
                raise RuntimeError("match time limit")
            world.update()
            stats.observe(world)
        yield {"result": {
            "winner": world.winner.creature_type if world.winner else None,
            "tick": world.tick,
            "scores": [{**stats.score(name),
                        "errors": g.errors, "issue": g.issue} for name, g in guests.items()],
        }}
