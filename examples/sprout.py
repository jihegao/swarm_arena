# Creature: Sprout
# Author: Swarm Arena
# Route: rule-based
# Behavior: 靠近最近的食物，能量充足时繁殖。
# Notes: 在无食物和有食物的场景中都能返回有效动作。
from __future__ import annotations

import math
from creature import Action, Creature, Perception


class Sprout(Creature):
    def __init__(self, x: float, y: float):
        super().__init__(x, y, "Sprout", (75, 212, 150))
        self.max_speed = 2.2
        self.max_energy = self.energy = 100
        self.vision_radius = 160

    def decide(self, p: Perception) -> Action:
        if p.self_energy >= 2.2 * p.self_max_energy:
            return Action(p.self_angle, 0, reproduce=True)
        if p.nearby_food:
            target = min(p.nearby_food, key=lambda f: self.distance_to(f.x, f.y))
            return Action(math.atan2(target.y - p.self_y, target.x - p.self_x), self.max_speed)
        return Action(p.self_angle, self.max_speed * 0.5)
