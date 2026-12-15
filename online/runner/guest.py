"""Child side of the referee protocol. This is the ONLY place uploads execute.

The interpreter preloads the supported modules, closes access to the operating
system, then reads a single submission. The parent treats every reply as hostile.
"""
from __future__ import annotations

import bisect
import collections
import ctypes
import errno
import functools
import heapq
import itertools
import json
import math
import operator
import os
import random
import resource
import statistics
import sys
import typing
import unicodedata  # CPython loads this lazily for Chinese class and variable names.
from pathlib import Path
from types import ModuleType

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from creature import Action, Creature, CreatureSpot, FoodSpot, Perception
from evolvable import EvolvableCreature


def isolate():
    """Fail closed. Only inherited pipes and anonymous memory are needed."""
    lib = ctypes.CDLL("libseccomp.so.2")
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    resource.setrlimit(resource.RLIMIT_NOFILE, (3, 3))
    cap = 80 * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (cap, cap))
    cpu = 2 if sys.argv[1] == "probe" else 18
    resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu))
    ptr, num = ctypes.c_void_p, ctypes.c_uint32
    lib.seccomp_init.argtypes = [num]
    lib.seccomp_init.restype = ptr
    lib.seccomp_rule_add.argtypes = [ptr, num, ctypes.c_int, num]
    lib.seccomp_load.argtypes = [ptr]
    lib.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    # SCMP_ACT_ERRNO(EPERM) for all operations except this short allowlist.
    ctx = lib.seccomp_init(0x00050000 | errno.EPERM)
    if not ctx:
        raise RuntimeError("no filter")
    for syscall in (
        "read", "write", "close", "exit", "exit_group", "brk", "mmap",
        "munmap", "mprotect", "mremap", "madvise", "futex", "clock_gettime",
        "rt_sigreturn", "rt_sigprocmask", "sigaltstack", "getrandom",
    ):
        code = lib.seccomp_syscall_resolve_name(syscall.encode())
        if code < 0 or lib.seccomp_rule_add(ctx, 0x7FFF0000, code, 0):
            raise RuntimeError("invalid filter")
    if lib.seccomp_load(ctx):
        raise RuntimeError("sandbox unavailable")


def load(source):
    module = ModuleType("entry")
    module.__file__ = "/entry.py"
    sys.modules["entry"] = module
    exec(compile(source, module.__file__, "exec", dont_inherit=True), vars(module))
    classes = [c for c in vars(module).values() if (
        isinstance(c, type) and c.__module__ == "entry" and issubclass(c, Creature)
        and not getattr(c, "__abstractmethods__", None)
    )]
    if len(classes) != 1:
        raise ValueError("每个文件应定义一个实现了 decide 的 Creature 或 EvolvableCreature 子类")
    return classes[0]


def decide(c, row):
    (c.id, c.x, c.y, c.angle, c.speed, c.energy, c.max_energy, c.max_speed,
     c.vision_radius, c.cooldown, c.reproduce_cooldown, size, foods, others) = row
    p = Perception(
        [FoodSpot(*f) for f in foods], [CreatureSpot(*o) for o in others],
        c.energy, c.max_energy, c.x, c.y, c.angle, size, 1660, 1080,
    )
    action = c.decide(p)
    if not isinstance(action, Action):
        raise TypeError("decide 必须返回 Action")
    if not all(isinstance(n, (int, float)) and math.isfinite(n)
               for n in (action.target_angle, action.target_speed)):
        raise ValueError("角度和速度必须是有限数值")
    return [action.target_angle, action.target_speed,
            action.attack_target_id, bool(action.reproduce)]


def main():
    stream = sys.stdout.buffer
    sys.stdout = sys.stderr

    def send(obj):
        stream.write(json.dumps(obj, separators=(",", ":"), allow_nan=False).encode() + b"\n")
        stream.flush()

    isolate()
    send("ready")
    instances = {}
    for packet in sys.stdin.buffer:
        try:
            op, data = json.loads(packet)
            if op == "load":
                source, seed = data
                random.seed(seed)
                cls = load(source)
                send("ok")
            elif op == "spawn":
                key, x, y = data
                Creature._next_id = key
                c = instances[key] = cls(x, y)
                send([c.creature_type, c.max_speed, c.max_energy, c.vision_radius, c.energy])
            elif op == "step":
                replies = []
                alive = {}
                for row in data:
                    c = alive[row[0]] = instances[row[0]]
                    try:
                        replies.append(decide(c, row))
                    except Exception:
                        if sys.argv[1] == "probe":
                            raise
                        replies.append(None)
                instances = alive
                send(replies)
        except BaseException as exc:
            line = ""
            tb = exc.__traceback__
            while tb:
                if tb.tb_frame.f_code.co_filename == "/entry.py":
                    line = f"第 {tb.tb_lineno} 行 "
                tb = tb.tb_next
            if isinstance(exc, SyntaxError):
                line = f"第 {exc.lineno} 行 "
            send({"error": f"{line}{type(exc).__name__} · {str(exc)[:155]}"})
            break


if __name__ == "__main__":
    main()
