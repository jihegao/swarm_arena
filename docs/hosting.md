# 课堂赛维护说明

[学生与教师操作](classroom.md) · [Web 页面](../online/public/) · [房间服务](../online/worker/) · [Python 裁判](../online/runner/)

## 架构与权限

- Cloudflare Worker 提供页面和 JSON API。每个 8 位房间码对应一个 Durable Object。房主的操作令牌与邀请链接分开，只有教师口令能创建房间或恢复房主权限。禁止把教师口令放在 URL、前端、仓库或学生提示词里。
- 每份参赛代码独立存储。房间持有个人提交凭据的摘要，用同一个凭据更新同一条目。网页与 CLI 分别生成凭据。公开视图含署名、说明、版本、代码摘要和战报，省略源码、房主令牌和个人凭据。房间码是共享访问凭据，课堂昵称没有实名验证。
- 每个活跃房间按需启动独立的裁判容器，禁止对外联网。只接受房间服务发起的内部 HTTP 请求。学生代码在非特权 Linux 子进程内执行。加载 seccomp 过滤器后，子进程才接收 Python 源码。初始化过滤器失败时拒绝试运行。容器不接收任何教师口令或云凭据。
- 各物种可用 80 MiB 地址空间。试运行 CPU 上限 2 秒，正赛每物种 CPU 上限 18 秒，每批决策最多 0.5 秒，额外限制累计慢调用。父进程校验动作、管理状态并生成关键帧。每间房每分钟最多接受 100 次试运行，满 48 个物种后只允许原作者更新。课堂内请勿公开传播邀请码。
- 开赛后由 Durable Object 闹钟驱动计算，浏览器轮询回放。计算超时或中断时保留参赛名单，教师可重开。下一轮删除上一轮的关键帧与结果。关房或 24 小时到期时清除在线房间数据。平台自己的备份和学生已下载的战报另计。
- 这是课堂对局工具。给无关公众开放自助开房前，请单独评估身份、滥用、隔离与费用。不要把上传文件放入网站源目录、在开发机执行或把 `LOCAL_REFEREE` 配成公网服务。

## 本地联调

准备 Python 3.12、Node.js 22 或以上、npm 和 Linux Docker 引擎。在仓库根目录运行。推荐用虚拟环境。开发秘钥只放在被忽略的 `.dev.vars` 文件中，请勿覆盖自己的现有配置。

```sh
npm ci
python3 -c 'import secrets; open(".dev.vars","x").write("TEACHER_KEY=" + secrets.token_urlsafe(24) + "\n")'
chmod 600 .dev.vars
docker build -t swarm-arena:local .
docker run --rm -i --network none --read-only --pids-limit 150 --cap-drop ALL --security-opt no-new-privileges swarm-arena:local python -B - < online/test/referee_checks.py
docker run -d --name arena-referee --read-only --pids-limit 150 --cap-drop ALL --security-opt no-new-privileges -p 127.0.0.1:39751:8080 swarm-arena:local
npm run dev
```

打开 `http://127.0.0.1:8787/`。开发配置 [wrangler.dev.jsonc](../wrangler.dev.jsonc) 只访问本机回环端口。示例对局由 `python3 -m online.sample` 生成，`npm run dev` 和 `npm run deploy` 会在启动时先生成一次。仅使用可信仓库生成示例。

在另一个终端测试。联调脚本创建临时房间、模拟并发提交、验证结果、重开和关闭，不碰已有房间。

```sh
npm test
python3 -m pip install pygame pytest
PYTHONPYCACHEPREFIX=.pycache_check python3 -m pytest -q
python3 -m online.test.rooms --players 48
docker stop arena-referee
docker rm arena-referee
```

## 服务端发布

先核对账号、区域、域名与原有路由，使用支持 Workers Containers 的账号。以下配置对应此课堂站点，部署到自己的环境时请替换域名、网页中的仓库链接和 CLI 默认地址。使用量可能产生费用，见 [Cloudflare 计费说明](https://developers.cloudflare.com/containers/platform/pricing/)。

1. 核对 [wrangler.jsonc](../wrangler.jsonc) 的 Worker 名、容器镜像、SQLite 房间类和独立域名。启动 Docker，使用 `npx wrangler whoami` 核对账号。
2. 首次部署时在仓库外的私密文件夹创建权限为 600 的 JSON 文件，只放 `TEACHER_KEY`，值为充分随机、仅含字母数字、下划线和横线的字符串。使用 `npm run deploy -- --secrets-file /private/path/deploy-secrets.json`。后续发布沿用已有密钥。不要把秘钥写到命令行或聊天记录。
3. 确认 `/api/health` 后，实际开一个测试房间、试运行代码、开赛、读取回放并关闭。健康接口仅代表入口可用。`python3 -m online.test.rooms` 支持通过环境变量 `ARENA_TEST_URL` 和 `TEACHER_KEY` 测试自己的部署。
4. 课程首页的原服务单独维护。仅需在当前站点添加入口时，检查根路由空闲后单独执行 `npx wrangler deploy --config wrangler.course.jsonc`。此 Worker 只处理 `mc.gaojihe.cn/` 这个精确路由，从原服务获取 HTML 并追加课程链接，不发布课程站点的其他资源。原站直接包含竞技场链接后可移除此精确路由。详见 [Cloudflare 自定义域名与路由](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)。

## Agent 接口

建议直接使用 `python arena.py`。自编客户端使用 UTF-8 JSON，禁用重定向，并保管好每个房间独立生成的随机令牌。令牌用 `Authorization: Bearer <token>` 发送，个人凭据为 32–128 个 URL 安全字符。不要用昵称或房间码代替令牌。

| 方法与路径 | 访问者 | 请求体或参数 |
| --- | --- | --- |
| `POST /api/rooms` | 教师 | `{"title":"课堂赛"}`，返回 `code` 和 `hostToken` |
| `POST /api/rooms/CODE/claim` | 教师 | `{}`，恢复房主权限 |
| `GET /api/rooms/CODE` | 持房间码者 | 可加 `?after=-1&round=1`，每次最多 50 帧，之后使用收到的最后一个 tick |
| `POST /api/rooms/CODE/entries` | 持个人凭据者 | `source` 必填，`author`、`route`、`behavior`、`notes` 默认读文件头。加 `?receipt=1` 只返回本人的 `entryId` 和 `entry`，含版本和 `digest` |
| `POST /api/rooms/CODE/example` | 房主 | `{"name":"Hunter"}` 或 `{"name":"Grazer"}` |
| `POST /api/rooms/CODE/remove` | 房主 | `{"id":"条目 ID"}` |
| `POST /api/rooms/CODE/start` | 房主 | `{}` 或 `{"seed":42}` |
| `POST /api/rooms/CODE/reopen` | 房主 | `{}`，开放下一轮 |
| `POST /api/rooms/CODE/close` | 房主 | `{}`，关闭房间 |

常见错误为 403 无权限、404 房间不存在或已关闭、409 名单冲突或已锁定、413 文件过大、422 Python 试运行失败、429 提交过快、503 服务暂不可用。错误体含 `error`。`status` 返回的 `phase` 为 `waiting`、`running`、`finished` 或 `failed`。
