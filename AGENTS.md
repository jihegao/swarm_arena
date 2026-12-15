# Swarm Arena Developer Guide / 开发者指南

This file replaces `agent.md`. It is the single guide for building competitive
creatures using rule-based behavior, genetic algorithms, reinforcement learning,
and embedded LLM decision engines.

本文件替代 `agent.md`，是使用规则行为、遗传算法、强化学习和嵌入式 LLM 决策引擎构建竞争力生物的唯一指南。

## 1. Project Overview / 项目概览

Swarm Arena is a 2D competitive survival simulator. Creatures compete for food,
avoid predators, and reproduce. The species with the most survivors at tick
5000 wins.

Swarm Arena 是一个二维竞争生存仿真。生物争夺食物、躲避天敌、繁殖后代。5000 tick 时存活数量最多的物种获胜。

Four improvement routes, in order of complexity:

四条改进路线，按复杂度递增：

| Route | When to use | 适用场景 |
|-------|-------------|----------|
| A: Rule-Based | You can describe the behavior in words | 能用自然语言描述行为 |
| B: GA | Behavior structure is good, numbers need tuning | 行为结构合理，数值需要调优 |
| C: RL | You want to discover high-level action tradeoffs | 想发现高层动作取舍 |
| D: LLM | You want adaptive, context-aware decisions | 想要自适应、上下文感知的决策 |

## 2. Creature API Quick Reference / 生物 API 速查

A valid creature:

合法生物需要：

- inherits `Creature` or `EvolvableCreature`
- provides `__init__(self, x: float, y: float)`
- calls `super().__init__(x, y, creature_type, color)`
- implements `decide(self, perception: Perception) -> Action`

`Perception` fields:

| Field | Type | Description |
|-------|------|-------------|
| `self_x`, `self_y` | `float` | 当前坐标 |
| `self_angle` | `float` | 朝向，弧度 |
| `self_size` | `float` | 体型（由能量计算） |
| `self_energy` | `float` | 当前能量 |
| `self_max_energy` | `float` | 最大能量 |
| `world_width`, `world_height` | `int` | 世界尺寸 |
| `nearby_food` | `list[FoodSpot]` | 视野内食物 |
| `nearby_creatures` | `list[CreatureSpot]` | 视野内其他生物 |

`Action` output:

```python
Action(
    target_angle,      # float, radians
    target_speed,      # float, clamped to 0..max_speed
    attack_target_id,  # int | None
    reproduce,         # bool
)
```

Attribute budget: `normalized_speed + normalized_energy + normalized_vision <= 1.5`.

属性预算：`归一化速度 + 归一化能量 + 归一化视野 <= 1.5`。

## 3. Route A: Rule-Based Behavior / 规则行为

### Cycle / 循环

```text
observe -> hypothesize -> code one rule -> validate -> repeat
观察 -> 假设 -> 编码一条规则 -> 验证 -> 重复
```

### Template / 模板

```python
from __future__ import annotations
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from creature import Creature, Perception, Action


class MyCreature(Creature):
    def __init__(self, x: float, y: float):
        super().__init__(x, y, "MyCreature", (255, 128, 0))
        self.max_speed = 2.2
        self.max_energy = 100.0
        self.energy = self.max_energy
        self.vision_radius = 160.0

    def decide(self, perception: Perception) -> Action:
        energy_ratio = perception.self_energy / perception.self_max_energy

        # Priority 1: Flee bigger creatures
        bigger = [c for c in perception.nearby_creatures
                  if c.size > perception.self_size * 1.1]
        if bigger:
            nearest = min(bigger, key=lambda c: math.hypot(
                c.x - perception.self_x, c.y - perception.self_y))
            angle = math.atan2(
                perception.self_y - nearest.y,
                perception.self_x - nearest.x)
            return Action(angle, self.max_speed)

        # Priority 2: Reproduce when energy is high
        if energy_ratio >= 2.5:
            return Action(perception.self_angle, 0, reproduce=True)

        # Priority 3: Seek food
        if perception.nearby_food:
            food = min(perception.nearby_food, key=lambda f: math.hypot(
                f.x - perception.self_x, f.y - perception.self_y))
            angle = math.atan2(
                food.y - perception.self_y, food.x - perception.self_x)
            return Action(angle, self.max_speed * 0.7)

        # Priority 4: Wander
        angle = perception.self_angle + math.sin(
            perception.self_x * 0.013) * 0.3
        return Action(angle, self.max_speed * 0.4)
```

### Validation / 验证

```bash
.venv/bin/python main.py
```

Watch: survival time, food seeking accuracy, flee timing, reproduction count.

观察：存活时间、找食物准确度、逃跑时机、繁殖次数。

## 4. Route B: GA Parameter Optimization / GA 参数优化

Use GA when the rule structure works but numeric thresholds need tuning.

当规则结构已经合理，但数值阈值需要调优时使用 GA。

### Step 1: Convert to EvolvableCreature / 转为可调参生物

```python
from evolvable import EvolvableCreature

class MyEvolvable(EvolvableCreature):
    gene_defs = {
        "max_speed": (1.5, 3.5),
        "max_energy": (50.0, 150.0),
        "vision_radius": (100.0, 280.0),
        "flee_distance": (40.0, 150.0),
        "reproduce_ratio": (1.8, 3.0),
        "forage_speed_ratio": (0.3, 0.8),
    }

    def __init__(self, x, y, genes=None):
        super().__init__(x, y, genes, "MyEvolvable", (255, 128, 0))

    def decide(self, perception: Perception) -> Action:
        # Use self.genes["flee_distance"] instead of hardcoded values
        ...
```

### Step 2: Train / 训练

```bash
.venv/bin/python train.py \
  --method ga \
  --creature creatures/my_evolvable.py \
  --generations 30 \
  --population-size 30 \
  --output best_params.json \
  --history-output ga_history.json
```

### Step 3: Inspect and Apply / 检查并应用

Open `best_params.json`. Compare tuned values with originals. Apply only the
changes that make biological sense.

打开 `best_params.json`，对比调优前后的值。只应用有合理解释的改动。

```bash
.venv/bin/python main.py
```

Compare before/after survival and population.

对比前后存活时间和种群数量。

## 5. Route C: RL Policy Exploration / RL 策略探索

Use RL to discover high-level action tradeoffs: flee vs chase vs forage vs
reproduce.

用 RL 发现高层动作取舍：逃跑 vs 追击 vs 觅食 vs 繁殖。

### Train / 训练

```bash
.venv/bin/python train.py --method rl --episodes 200 --output best_policy.json
```

### Inspect Policy / 检查策略

Open `best_policy.json`. Focus on which action is preferred in each state:

打开 `best_policy.json`，关注每种状态下偏好的动作：

```text
State: low|near|none|none|safe  → SEEK_FOOD
State: mid|none|near|near|safe  → FLEE_THREAT
State: high|far|none|near|safe  → REPRODUCE
```

### Migrate to Rules / 迁移为规则

Translate the useful pattern into readable creature code:

将有价值的模式转化为可读的生物代码：

```python
def decide(self, perception):
    energy = "low" if energy_pct < 0.8 else "mid" if energy_pct < 1.8 else "high"
    # Apply learned policy as readable rules
    if energy == "low" and food_near:
        return seek_food(perception)
    if energy == "mid" and threat_near:
        return flee(perception)
    if energy == "high":
        return Action(perception.self_angle, 0, reproduce=True)
```

## 6. Route D: LLM Decision Engine / LLM 决策引擎

Embed an LLM directly in the creature's `decide()` method. The LLM receives
perception state and returns an action. This enables adaptive, context-aware
behavior that goes beyond fixed rules.

将 LLM 直接嵌入生物的 `decide()` 方法。LLM 接收感知状态并返回动作，实现超越固定规则的自适应、上下文感知行为。

### Architecture / 架构

```text
Perception → encode state → LLM prompt → parse response → Action
感知 → 编码状态 → LLM 提示词 → 解析响应 → 动作
```

Key challenges:

关键挑战：

| Challenge | Solution | 解决方案 |
|-----------|----------|----------|
| Latency | Cache by state key, async prefetch | 按状态键缓存，异步预取 |
| Cost | Discretize perception, batch similar states | 离散化感知，批量相似状态 |
| Reliability | Fallback to rule-based on timeout/error | 超时/出错时回退到规则 |
| Rate limits | Throttle to N calls per second | 限制每秒调用次数 |

### Template: LLMCreature / 模板

```python
from __future__ import annotations
import hashlib, json, math, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from creature import Creature, Perception, Action


class LLMCreature(Creature):
    CACHE_MAX = 2000
    CALL_INTERVAL = 0.05  # seconds between API calls

    def __init__(self, x: float, y: float):
        super().__init__(x, y, "LLMCreature", (160, 80, 255))
        self.max_speed = 2.5
        self.max_energy = 80.0
        self.energy = self.max_energy
        self.vision_radius = 200.0
        self._cache: dict[str, dict] = {}
        self._last_call = 0.0

    def decide(self, perception: Perception) -> Action:
        state_key = self._encode_state(perception)

        if state_key in self._cache:
            return self._decode_action(self._cache[state_key], perception)

        if time.time() - self._last_call < self.CALL_INTERVAL:
            return self._fallback(perception)

        try:
            response = self._call_llm(perception, state_key)
            self._cache_response(state_key, response)
            return self._decode_action(response, perception)
        except Exception:
            return self._fallback(perception)

    def _encode_state(self, p: Perception) -> str:
        energy = "low" if p.self_energy / p.self_max_energy < 0.8 \
            else "mid" if p.self_energy / p.self_max_energy < 1.8 else "high"
        food_count = len(p.nearby_food)
        threat_count = sum(1 for c in p.nearby_creatures
                          if c.size >= p.self_size)
        prey_count = sum(1 for c in p.nearby_creatures
                         if c.size < p.self_size)
        nearest_food = min(
            (math.hypot(f.x - p.self_x, f.y - p.self_y)
             for f in p.nearby_food),
            default=999)
        nearest_threat = min(
            (math.hypot(c.x - p.self_x, c.y - p.self_y)
             for c in p.nearby_creatures if c.size >= p.self_size),
            default=999)
        raw = f"{energy}|f{food_count}|t{threat_count}|p{prey_count}" \
              f"|fd{nearest_food:.0f}|td{nearest_threat:.0f}"
        return hashlib.md5(raw.encode()).hexdigest()[:12]

    def _build_prompt(self, p: Perception) -> str:
        energy_pct = p.self_energy / p.self_max_energy
        threats = [c for c in p.nearby_creatures if c.size >= p.self_size]
        prey = [c for c in p.nearby_creatures if c.size < p.self_size]
        return (
            f"You control a creature in a survival arena.\n"
            f"Energy: {energy_pct:.1f}x max. Size: {p.self_size:.1f}.\n"
            f"Threats (bigger): {len(threats)}, nearest at "
            f"{min((math.hypot(c.x-p.self_x,c.y-p.self_y) for c in threats), default=999):.0f}px.\n"
            f"Prey (smaller): {len(prey)}.\n"
            f"Food spots: {len(p.nearby_food)}.\n"
            f"Respond with JSON only: "
            f'{{"action":"flee|chase|seek_food|reproduce|wander",'
            f'"angle_offset":0.0,"speed_ratio":1.0}}'
        )

    def _call_llm(self, p: Perception, state_key: str) -> dict:
        import openai
        self._last_call = time.time()
        client = openai.OpenAI()
        resp = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": self._build_prompt(p)}],
            max_tokens=60,
            temperature=0.3,
        )
        return json.loads(resp.choices[0].message.content)

    def _cache_response(self, key: str, response: dict):
        if len(self._cache) >= self.CACHE_MAX:
            oldest = next(iter(self._cache))
            del self._cache[oldest]
        self._cache[key] = response

    def _decode_action(self, resp: dict, p: Perception) -> Action:
        action = resp.get("action", "wander")
        speed_ratio = float(resp.get("speed_ratio", 0.5))
        angle_offset = float(resp.get("angle_offset", 0.0))

        if action == "flee":
            threats = [c for c in p.nearby_creatures if c.size >= p.self_size]
            if threats:
                nearest = min(threats, key=lambda c: math.hypot(
                    c.x - p.self_x, c.y - p.self_y))
                angle = math.atan2(p.self_y - nearest.y, p.self_x - nearest.x)
                return Action(angle, self.max_speed)

        if action == "chase":
            prey = [c for c in p.nearby_creatures if c.size < p.self_size]
            if prey:
                target = min(prey, key=lambda c: math.hypot(
                    c.x - p.self_x, c.y - p.self_y))
                angle = math.atan2(target.y - p.self_y, target.x - p.self_x)
                return Action(angle, self.max_speed,
                              attack_target_id=target.creature_id)

        if action == "seek_food" and p.nearby_food:
            food = min(p.nearby_food, key=lambda f: math.hypot(
                f.x - p.self_x, f.y - p.self_y))
            angle = math.atan2(food.y - p.self_y, food.x - p.self_x)
            return Action(angle, self.max_speed * 0.7)

        if action == "reproduce":
            return Action(p.self_angle + angle_offset, 0, reproduce=True)

        angle = p.self_angle + angle_offset + math.sin(p.self_x * 0.01) * 0.3
        return Action(angle, self.max_speed * speed_ratio)

    def _fallback(self, p: Perception) -> Action:
        if p.nearby_food:
            food = min(p.nearby_food, key=lambda f: math.hypot(
                f.x - p.self_x, f.y - p.self_y))
            angle = math.atan2(food.y - p.self_y, food.x - p.self_x)
            return Action(angle, self.max_speed * 0.7)
        return Action(p.self_angle, self.max_speed * 0.4)
```

### Prompt Design Tips / 提示词设计技巧

1. **Keep it short.** Arena ticks run at 60fps. Every token costs time.
   保持简短。竞技场 tick 在 60fps 运行，每个 token 都消耗时间。

2. **Request structured output.** JSON with fixed keys is faster to parse than
   free text.
   请求结构化输出。固定键的 JSON 比自由文本解析更快。

3. **Include only relevant perception.** Do not send the full world state.
   只包含相关感知。不要发送完整世界状态。

4. **Use temperature 0.2-0.4.** Low randomness for consistent decisions.
   使用 temperature 0.2-0.4。低随机性保证决策一致。

### Caching Strategy / 缓存策略

The state key discretizes perception into a hash. Same state → cached response.
This reduces API calls from thousands per match to dozens.

状态键将感知离散化为哈希。相同状态→缓存响应。将 API 调用从每场数千次降到数十次。

For finer control, adjust `_encode_state` to include or exclude features:

更精细控制可调整 `_encode_state` 包含或排除的特征：

```python
# Coarse: fewer cache misses, less precise
key = f"{energy_bucket}|{threat_present}|{food_present}"

# Fine: more cache misses, more precise
key = f"{energy_pct:.2f}|{nearest_threat_dist:.0f}|{food_count}"
```

### Local LLM Alternative / 本地 LLM 替代

For zero-latency decisions, use a local model via `ollama` or `llama.cpp`:

零延迟决策可使用 `ollama` 或 `llama.cpp` 本地模型：

```python
import requests

def _call_local_llm(self, prompt: str) -> dict:
    resp = requests.post("http://localhost:11434/api/generate", json={
        "model": "qwen2.5:3b",
        "prompt": prompt,
        "stream": False,
        "options": {"temperature": 0.3, "num_predict": 60},
    })
    return json.loads(resp.json()["response"])
```

### GA + LLM: Tune LLM Parameters / GA 调 LLM 参数

Use GA to optimize LLM prompt parameters (temperature, speed thresholds,
cache granularity) instead of behavior rules:

用 GA 优化 LLM 提示词参数（temperature、速度阈值、缓存粒度），而不是行为规则：

```python
class LLMEvolvable(EvolvableCreature):
    gene_defs = {
        "max_speed": (1.5, 3.5),
        "max_energy": (50.0, 150.0),
        "vision_radius": (100.0, 280.0),
        "llm_temperature": (0.1, 0.7),
        "cache_granularity": (1.0, 5.0),
        "fallback_speed_ratio": (0.2, 0.8),
    }
    # decide() uses self.genes["llm_temperature"] in API call
```

```bash
.venv/bin/python train.py \
  --method ga \
  --creature creatures/llm_evolvable.py \
  --generations 20 \
  --output best_llm_params.json
```

### RL + LLM: Policy Distillation / RL 策略蒸馏

1. Train RL policy with `train.py --method rl`
2. Inspect `best_policy.json` for dominant action patterns
3. Encode the top patterns as LLM prompt instructions or system message
4. The LLM handles edge cases; known-good patterns are hardcoded

1. 用 `train.py --method rl` 训练 RL 策略
2. 检查 `best_policy.json` 中的主导动作模式
3. 将顶级模式编码为 LLM 提示词指令或系统消息
4. LLM 处理边缘情况；已知好的模式硬编码

## 7. Combining Techniques / 组合进阶

| Combination | How | 方法 |
|-------------|-----|------|
| GA + Rules | GA tunes numeric thresholds in rule-based creature | GA 调规则生物的数值阈值 |
| RL + Rules | Train RL, migrate learned policy to readable rules | 训练 RL，将策略迁移为可读规则 |
| GA + LLM | GA optimizes LLM prompt parameters and cache settings | GA 优化 LLM 提示词参数和缓存设置 |
| RL + LLM | RL discovers patterns, encode as LLM system prompt | RL 发现模式，编码为 LLM 系统提示词 |
| All three | RL discovers → LLM adapts → GA tunes the whole system | RL 发现 → LLM 适应 → GA 调优整体 |

## 8. Classroom Coach Protocol / 课堂教练协议

When guiding a student through one practice cycle:

引导学生完成一次实践循环时：

### Stage 1: Observation / 观察

```text
你观察了哪种生物？它出现了什么有趣行为、弱点或机会？
```

Capture: creature type, situation, cause hypothesis, improvement criteria.

记录：生物类型、情境、原因假设、改进标准。

### Stage 2: Route Choice / 选择路线

Ask the student to pick one route (A/B/C/D). Do not pick for them.

让学生选择一条路线（A/B/C/D）。不要替他们选。

### Stage 3: Validate One Change / 验证一个改动

```text
现象：
假设：
本轮改动：
验证方式：
观察结果：
下一轮建议：
```

### Stage 4: Publish / 发布

Require:

- unique creature name (not `MyCreature`)
- student's own name as author
- short behavior description
- chosen route
- one validation note

Record in creature file header:

记录在生物文件头部：

```python
# Creature: <UniqueCreatureName>
# Author: <Student Name>
# Route: rule-based | genetic algorithm | q-learning | llm
# Behavior: <one short description>
# Notes: <one short validation result>
```

### Classroom match / 课堂赛

Read [docs/classroom.md](docs/classroom.md) for the room workflow. The student's
coding agent assists them locally. Ask for their observation, route, chosen name
and attribution. Check a single change against the same seed before submission.
Report real measurements even when the change performed worse.

课堂赛只提交本人指定的一个 Python 文件。确认房间码，检查文件不含密钥、
私人资料或外部依赖。不要把同学的文件放进本地 `creatures/` 执行。在线裁判
不提供网络、文件或模型调用，路线 D 请先在本地提炼为离线规则。

```bash
.venv/bin/python run_headless.py --seed 42 --json
.venv/bin/python arena.py check creatures/你的文件.py
.venv/bin/python arena.py submit 房间码 creatures/你的文件.py
.venv/bin/python arena.py status 房间码
```

Return the species name, version, digest and watch link. Never share or commit
`.arena/`, teacher credentials or private training artifacts.

## 9. Command Reference / 命令速查

```bash
# Run visible simulation / 运行可视化仿真
.venv/bin/python main.py

# Run headless match / 运行无头比赛
.venv/bin/python run_headless.py

# GA training / GA 训练
.venv/bin/python train.py --method ga \
  --creature creatures/<file>.py \
  --generations 30 \
  --output best_params.json \
  --history-output ga_history.json

# RL training / RL 训练
.venv/bin/python train.py --method rl \
  --episodes 200 \
  --output best_policy.json

# Run tests / 运行测试
PYTHONPYCACHEPREFIX=.pycache_check .venv/bin/python -m pytest -q
```

## 10. Publishing Checklist / 发布检查清单

Before committing a creature change:

提交生物改动前：

- [ ] Creature imports without errors / 生物能正常导入
- [ ] `main.py` runs without crashes / `main.py` 运行无崩溃
- [ ] Creature has unique name and author / 生物有唯一名称和作者
- [ ] `best_params.json` or `best_policy.json` inspected, not blindly copied / 已检查生成文件，未盲目复制
- [ ] Tests pass / 测试通过
- [ ] Generated experiment files excluded from commit / 实验生成文件未提交
