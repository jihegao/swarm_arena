# Swarm Arena 课堂赛

[进入生物竞技场](https://arena.mc.gaojihe.cn/) · [课程首页](https://mc.gaojihe.cn/) · [生物 API 和四条改进路线](../AGENTS.md) · [示例生物](../examples/sprout.py)

## 老师开一局

1. 点「教师开房」，输入房间名和教师口令。只分享 8 位房间码或「复制邀请链接」得到的学生链接。保存好教师口令，在另一台投影电脑上可用它「恢复房主权限」。
2. 让学生在房间内复制 Agent 指令或上传个人作品。名单显示昵称、物种、版本、路线、行为和实测记录。老师可移除误提交的条目。快速试课可直接加入 Grazer 和 Hunter 两个示例。
3. 2 至 48 个物种可以比赛。核对名单，按需填写种子，点「开始比赛」并确认。开赛后锁定版本，关掉网页也会继续计算。每个房间一次跑一局。
4. 在投影电脑点「投屏」。大家默认跟随同一播放进度。超过 6 个物种时可按物种名或昵称搜索。点排行中的物种高亮，点「原比例」看碰撞圈。暂停、拖动进度条和变速只影响本机。点「同步」重新加入全班默认进度。
5. 结束后可重播，点「保存战报」下载 JSON。每个种群都记录了版本摘要、初始数量、峰值、最终存活数和灭绝时刻。**下一轮会清除上一局回放和成绩**，保留名单和代码供更新。课后可返回报名页关闭房间。房间自创建起 24 小时有效。

知道房间码的人可以观战，在报名期也可加入。使用课堂昵称，别在公共渠道贴邀请码或填入隐私。系统按个人提交凭据识别更新，不能核验学校身份。请老师在开赛前核对名单。

## 学生和自己的编程 Agent

打开邀请链接，点「复制 Agent 指令」，粘贴给本机编程 Agent。它会获得房间号、仓库地址和提交命令。你来描述观察、选择路线、命名生物，Agent 可以协助写代码、做前后对照和提交。没有 Agent 也能按下面的步骤练习。

### 1. 克隆并试跑

安装 Git 和 Python 3.12。初次使用在终端执行下列命令。已有自己的代码时请保留原目录，避免覆盖。

```sh
git clone -b codex/classroom-arena https://github.com/jihegao/swarm_arena.git
cd swarm_arena
```

**macOS / Linux**

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install pygame
.venv/bin/python main.py --windowed --seed 42
```

**Windows PowerShell**

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install pygame
.\.venv\Scripts\python.exe main.py --windowed --seed 42
```

空格暂停，R 按同一种子重开，Esc 退出。下文用 `python` 代指上面的虚拟环境解释器。只跑无窗口比赛和报名工具时，Python 标准库就够用。学生无需安装 Node、Docker 或登录 GitHub。

**本地游戏会直接导入 `creatures/` 中的 Python 文件。只运行自己信任的代码。** 遇到其他人发来的文件，不要让 Agent 直接导入试跑。

### 2. 设计自己的物种

先看一局，记下一个现象，比如自己的物种常在尚未繁殖时耗尽能量。自行选择规则行为、遗传算法、Q-learning 或 LLM 辅助设计。下面演示一名选择规则路线的同学如何开始，请换成你的独特物种名、课堂署名和所选路线。

```sh
python arena.py init SeaBean --author 青豆 --route rule-based
python arena.py check creatures/SeaBean.py
python run_headless.py --seed 42 --json
```

`init` 从 [Sprout](../examples/sprout.py) 创建单文件起点，不会覆盖旧文件。`--route` 可填 `rule-based`、`"genetic algorithm"`、`q-learning` 或 `llm`，记录的是学生选择的方向。训练步骤见 [AGENTS.md](../AGENTS.md)，选择路线本身不会自动训练。

只改一条规则，再跑同一个种子。比较 `scores` 中该物种的 `start`、`peak`、`alive` 和 `extinctAt`。最后一项为空表示结束时还有个体。可以多试几个种子，避免只在一次布局上取得好成绩。保留真实结果，包括效果退步的情况。

文件开头写明以下信息，把示例换成自己的实测情况。`# Creature` 方便阅读，比赛以构造函数传给 `super().__init__` 的物种名为准。

```python
# Creature: SeaBean
# Author: 青豆
# Route: rule-based
# Behavior: 吃饱后优先繁殖，平时寻找最近食物。
# Notes: <填写种子、改动和观察结果>
```

### 3. 提交和更新

把下方「房间码」换成老师给你的 8 位码。提交前删除密钥、个人资料和本地路径。`check` 只做单文件语法检查，服务端还会在隔离进程里试运行构造函数和两种感知场景。

```sh
python arena.py check creatures/SeaBean.py
python arena.py submit 房间码 creatures/SeaBean.py
python arena.py status 房间码
python arena.py status 房间码 --wait 120
```

收到 `ok: true` 后，核对 `entry.name`、`entry.version`、`entry.digest` 和 `watch`。摘要按 UTF-8 内容计算，去掉文件开头的 BOM 并统一换行符。旧文件缺少文件头时，也可以传 `--author`、`--route`、`--behavior`、`--notes` 填写。

- **命令行**会把每个房间的个人提交凭据保存到本机 `.arena/`。同一份仓库再次提交即可更新。不要打印、分享、提交到 Git 或打包发送此目录。
- **网页**可点「上传 Python 文件」。使用原浏览器更新同一份作品。个人凭据保存在该浏览器内。网页和命令行的凭据各自独立，换设备或换提交方式时请老师先移除旧作品。
- **失败时**请查看错误行号或重名提示，修正后重试。相同代码和说明重复提交会返回原版本。旧版本会保留到新版通过检查。开赛后请等老师开放下一轮。

### 4. 比赛规则

- 场地为 1660 × 1080。初始每个物种分到 `floor(200 / 物种数)` 只个体。生物竞争食物、追逐、躲避、繁殖，每 tick 消耗能量。只剩一种时提前获胜。到第 5000 tick 时存活数最多的种群获胜。若并列，沿用原模拟器的存活列表顺序选出胜者。全部灭绝则没有胜者。
- 速度 0.5–4.0、能量上限 30–200、视野 50–300，三项归一化预算之和最多 1.5，由裁判限制。自己的 `decide` 只能通过 `Action` 改变行为，直接赋值给坐标和能量不会改变裁判的世界。
- 线上接受一个 UTF-8 的 `.py` 文件，最大 48 KiB。只定义一个具体的 `Creature` 或 `EvolvableCreature` 子类，支持 `(x, y)` 构造和 `decide(self, perception) -> Action`。用稳定、唯一的物种名，限 1–24 个汉字、字母、数字、下划线或横线。
- 线上环境为 Python 3.12。可以用 `creature`、`evolvable`、`config` 和预载的 `math`、`random`、`collections`、`heapq`、`itertools`、`functools`、`bisect`、`statistics` 等。不要依赖额外文件、网络、在线模型、第三方库或其他进程。GA、RL 和 LLM 在本地完成实验后，把选定的数字、规则或小型查表直接写进文件。
- 每个物种在独立进程中做决策。单批决策超时、进程退出或累计 10 次无效动作会导致该物种退出，结果中会给出标记。正常参赛应避免长循环和大对象。房间接口不提供参赛源码下载。
- 本地与线上共用 `World` 和计分逻辑。线上每个物种有自己的随机数序列，起始顺序和对手也可能不同。使用种子做前后对照时，请固定环境、对手和顺序。网站上的像素形象是观赛标记，回放会在裁判记录的关键帧之间插值。
