import { avatar, matches, pond } from "./pond.js";
import { race, exitRace } from "./race.js";

const $ = id => document.getElementById(id);
const routeLabels = {
  "rule-based": "规则行为", "genetic algorithm": "遗传算法",
  "q-learning": "Q-learning", llm: "LLM 离线策略",
};
const url = new URL(location.href);
let code = url.searchParams.get("room")?.toUpperCase();
let state, after = -1, rendered, generation = 0, timer, toastTimer;
const storageKey = name => "arena." + name + "." + code;
const get = name => localStorage.getItem(storageKey(name));
const set = (name,value) => localStorage.setItem(storageKey(name), value);
const roomUrl = room => location.origin + "/?room=" + room;

function notice(message, error = false) {
  clearTimeout(toastTimer);
  (document.querySelector("dialog[open]") || document.fullscreenElement || document.body).append($("toast"));
  $("toast").textContent = message;
  $("toast").dataset.error = String(error);
  $("toast").hidden = false;
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, error ? 5800 : 2500);
}

function show(id) {
  for (const section of ["lobby", "race", "home"]) $(section).hidden = section !== id;
}

function close(dialog) {
  dialog.returnValue = "";
  dialog.close();
}

function openDialog(id) {
  const dialog = $(id);
  const error = dialog.querySelector(".error");
  if (error) error.textContent = "";
  dialog.returnValue = "";
  dialog.showModal();
}

function confirmAction(title, body, action) {
  $("confirm-title").textContent = title;
  $("confirm-body").textContent = body;
  $("confirm-ok").textContent = action;
  openDialog("confirm");
  return new Promise(resolve => {
    $("confirm").onclose = () => resolve($("confirm").returnValue === "yes");
  });
}

async function copy(value, success) {
  try {
    await navigator.clipboard.writeText(value);
    notice(success);
  } catch {
    const area = $("copy-fallback").querySelector("textarea");
    area.value = value;
    openDialog("copy-fallback");
    area.select();
  }
}

async function busy(button, run, errorNode) {
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute("aria-busy","true");
  if (errorNode) errorNode.textContent = "";
  try {
    await run();
  } catch (e) {
    if (errorNode) errorNode.textContent = e.message;
    else notice(e.message, true);
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

async function api(path, data, token) {
  const headers = {};
  if (data) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  let response;
  try {
    response = await fetch("/api/rooms" + path, {
      method: data ? "POST" : "GET", headers, body: JSON.stringify(data),
      signal: AbortSignal.timeout(data ? 65_000 : 15_000),
    });
  } catch {
    throw new Error("连接未完成，请检查网络和名单后重试");
  }
  const result = await response.json().catch(() => ({ error: "服务器返回异常，请再试一次" }));
  if (!response.ok || result.error && !result.phase) {
    const error = new Error(result.error || "请求失败，请重试");
    error.status = response.status;
    throw error;
  }
  return result;
}

function member(e, i, host) {
  const row = document.createElement("div");
  row.className = "member";
  const body = document.createElement("div");
  body.className = "details";
  const heading = document.createElement("b");
  heading.textContent = e.name;
  const author = document.createElement("small");
  author.textContent = e.author + " · " + routeLabels[e.route] + " · v" + e.version;
  body.append(heading, author);
  if (get("id") === e.id) {
    const mark = document.createElement("mark");
    mark.textContent = "我的生物";
    body.append(mark);
  }
  const desc = document.createElement("p");
  desc.textContent = e.behavior;
  const notes = document.createElement("p");
  notes.className = "notes";
  notes.textContent = "实测 · " + e.notes;
  body.append(desc, notes);
  row.append(avatar(i), body);
  if (host) {
    const remove = document.createElement("button");
    remove.textContent = "移除";
    remove.className = "remove";
    remove.setAttribute("aria-label", "移除 " + e.name);
    remove.onclick = async () => {
      if (await confirmAction("移除 " + e.name + "？", "这份代码将退出名单。学生可在开赛前重新提交。", "移除")) {
        await command(remove, "remove", { id:e.id });
      }
    };
    row.append(remove);
  }
  return row;
}

function filterRoster() {
  const field = $("find-entry");
  let count = 0;
  for (const [i, row] of Array.from($("roster").children).entries()) {
    row.hidden = !matches(state.entries[i], field.value);
    if (!row.hidden) count++;
  }
  $("no-entry").hidden = count > 0 || !field.value;
}
$("find-entry").oninput = filterRoster;

function roster(data) {
  const host = !!get("host");
  const signature = [host, data.round, get("id"), ...data.entries.map(e => e.id + "-" + e.version)].join();
  if (rendered === signature) return;
  rendered = signature;
  $("room-title").textContent = data.title;
  $("code").textContent = data.code;
  $("joined").textContent = data.entries.length + " / 48";
  $("expiry").textContent = "房间有效至 " + new Date(data.expiresAt).toLocaleString("zh-CN",
    { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" });
  $("roster").replaceChildren(...data.entries.map((e,i) => member(e,i,host)));
  const field = $("find-entry");
  field.hidden = data.entries.length <= 6;
  if (field.hidden) field.value = "";
  filterRoster();
  $("empty").hidden = !!data.entries.length;
  $("empty-msg").textContent = host ? "分享房间码给同学，或加入两个示例对手试跑。" : "提交自己的生物，或留在房间里观战。";
  $("host-tools").hidden = !host;
  $("student-tools").hidden = $("recover").hidden = host;
  $("start").disabled = data.entries.length < 2;
  const own = data.entries.find(e => e.id === get("id"));
  $("receipt").hidden = !own;
  $("upload-open").querySelector("span").textContent = own ? "更新我的代码" : "上传 Python 文件";
  if (own) {
    const title = document.createElement("strong");
    title.textContent = own.name + " · v" + own.version + " 已通过检查";
    const digest = document.createElement("code");
    digest.textContent = "SHA-256 " + own.digest.slice(0,12);
    $("receipt").replaceChildren(title, digest);
  }
  document.querySelectorAll("[data-bot]").forEach(button => {
    button.disabled = data.entries.some(e => e.name === button.dataset.bot);
  });
}

function update(data) {
  state = data;
  clearTimeout(timer);
  if (data.phase === "waiting") {
    if (!$("race").hidden) exitRace();
    show("lobby");
    after = -1;
    roster(data);
  } else {
    if ($("upload").open) close($("upload"));
    show("race");
    after = race(data, !!get("host"));
  }
  const fetching = after < data.tick;
  timer = setTimeout(sync, fetching ? 30 : document.hidden ? 8500 :
    data.phase === "running" ? 700 : data.phase === "waiting" ? 2200 : 4500);
}

async function sync() {
  if (!code) return;
  const iteration = ++generation;
  clearTimeout(timer);
  try {
    const result = await api("/" + code + "?after=" + after + "&round=" + (state?.round ?? 0));
    if (iteration === generation) update(result);
  } catch (e) {
    if (iteration !== generation) return;
    if (e.status === 404) {
      if (localStorage.getItem("arena.recent") === code) localStorage.removeItem("arena.recent");
      for (const key of ["host","id","entry"]) localStorage.removeItem(storageKey(key));
      code = null;
      state = null;
      rendered = null;
      selected = null;
      form.reset();
      $("join").reset();
      $("seed").value = "";
      document.title = "生物竞技场 · Swarm Arena";
      document.querySelectorAll("dialog[open]").forEach(close);
      history.replaceState({}, "", "/");
      exitRace();
      show("home");
      $("recent").hidden = true;
      notice(e.message, true);
    } else {
      notice("暂时无法同步，正在重连…", true);
      timer = setTimeout(sync, 3500);
    }
  }
}

function enter(data) {
  code = data.code;
  generation++;
  if (data.hostToken) set("host", data.hostToken);
  localStorage.setItem("arena.recent", code);
  history.replaceState({}, "", "/?room=" + code);
  document.title = data.title + " · 生物竞技场";
  update(data);
}

async function command(button, op, body = {}) {
  await busy(button, async () => {
    const result = await api("/" + code + "/" + op, body, get("host"));
    generation++;
    if (op === "close") {
      for (const key of ["host","id","entry"]) localStorage.removeItem(storageKey(key));
      localStorage.removeItem("arena.recent");
      location.replace("/");
      return;
    }
    rendered = null;
    update(result);
  });
  if (state?.phase === "waiting") {
    $("start").disabled = state.entries.length < 2;
    if (button.dataset.bot) button.disabled = state.entries.some(e => e.name === button.dataset.bot);
  }
}

$("join").onsubmit = e => {
  e.preventDefault();
  const value = $("room-code").value.toUpperCase().replace(/[\s-]/g,"");
  busy(e.submitter, async () => {
    if (!/^[A-HJ-NP-Z2-9]{8}$/.test(value)) throw new Error("请输入老师分享的 8 位房间码");
    enter(await api("/" + value));
  }, $("join").querySelector(".error"));
};
for (const id of ["create","claim"]) {
  const form = $(id).querySelector("form");
  form.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const key = form.elements.key.value.trim();
      const data = id === "create" ?
        await api("", { title:form.elements.title.value }, key) :
        await api("/" + code + "/claim", {}, key);
      close($(id));
      form.reset();
      enter(data);
    }, form.querySelector(".error"));
  };
}

$("copy-link").onclick = () => copy(roomUrl(code), "已复制学生邀请链接");
$("task").onclick = () => copy([
  "请在 Swarm Arena 的 " + code + " 房间协助我参赛。房间链接 " + roomUrl(code),
  "如还没有本地仓库，请运行 " + $("clone").textContent + "，然后进入 swarm_arena。已有代码请保留，勿覆盖。",
  "读 AGENTS.md 和 docs/classroom.md。先询问我的观察、改进路线、昵称和独特的生物名。不要代替我选择，也不要虚构测试结果。",
  "只改进我的一个 .py 文件，用相同 seed 在本地做前后对比，记录一次真实结果，按要求填写文件头。",
  "确认文件不含密钥和私人资料后，用仓库虚拟环境运行 python arena.py submit " + code + " creatures/我的文件.py --server " + location.origin + "。只提交我的作品，保留 .arena 凭据，不要打印或分享。",
  "报告物种、版本、摘要和观赛链接。比赛结束后用 python arena.py status " + code + " --server " + location.origin + " 查看结果。",
].join("\n"), "已复制任务，粘贴给你的编程 Agent 即可");

const form = $("upload").querySelector("form");
let selected;
$("upload-open").onclick = () => openDialog("upload");
$("source").onchange = async () => {
  const file = $("source").files[0];
  selected = null;
  const error = form.querySelector(".error");
  error.textContent = "";
  if (!file) return;
  if (!file.name.endsWith(".py") || file.size > 49152) {
    error.textContent = "请选择不超过 48 KiB 的 .py 文件";
    return;
  }
  try {
    const source = new TextDecoder("utf-8", { fatal:true }).decode(await file.arrayBuffer()).replace(/\r\n?/g, "\n");
    if ($("source").files[0] !== file) return;
    for (const key of ["author","route","behavior","notes"]) {
      const line = source.split(/\r?\n/).find(line => line.toLowerCase().startsWith("# " + key + ":"));
      const value = line?.slice(key.length + 3).trim() ?? "";
      form.elements[key].value = /^(待填写|<)/.test(value) ? "" : value;
    }
    selected = source;
  } catch {
    error.textContent = "文件无法读取，请用 UTF-8 编码保存后重试";
  }
};
form.onsubmit = e => {
  e.preventDefault();
  busy(e.submitter, async () => {
    if (!selected) throw new Error("请选择有效的 Python 文件");
    const token = get("entry") || crypto.randomUUID();
    set("entry", token);
    const data = Object.fromEntries(new FormData(form));
    const result = await api("/" + code + "/entries", { ...data, source:selected }, token);
    generation++;
    set("id", result.entryId);
    close($("upload"));
    update(result);
    notice("代码已通过检查，开赛前可以继续更新");
  }, form.querySelector(".error"));
};

for (const button of document.querySelectorAll("[data-bot]")) {
  button.onclick = () => command(button, "example", { name:button.dataset.bot });
}
$("start").onclick = async () => {
  if (!$("seed").reportValidity()) return;
  const seed = $("seed").value ? Number($("seed").value) : null;
  if (await confirmAction("现在开赛？", "本轮将锁定 " + state.entries.length +
      " 个物种的当前版本。开赛后即使关闭网页，比赛仍会继续。", "确定开赛")) {
    await command($("start"), "start", { seed });
  }
};
$("close-room").onclick = async () => {
  if (await confirmAction("关闭这个房间？", "将清除本房间的参赛名单和代码。房间码随即失效。", "关闭房间")) {
    await command($("close-room"), "close");
  }
};
$("reopen").onclick = async () => {
  if (await confirmAction("重新开放提交？", "保留当前名单和版本，清除本局回放和结果。需要留档时，请先保存战报。", "开放下一轮")) {
    await command($("reopen"), "reopen");
  }
};

function instructions(windows) {
  const py = windows ? ".\\.venv\\Scripts\\python.exe" : ".venv/bin/python";
  $("win").setAttribute("aria-pressed", String(windows));
  $("mac").setAttribute("aria-pressed", String(!windows));
  $("setup").textContent = [
    $("clone").textContent, "cd swarm_arena",
    (windows ? "py -3.12" : "python3.12") + " -m venv .venv",
    py + " -m pip install pygame", py + " main.py --windowed",
  ].join("\n");
  $("practice").textContent = py + " run_headless.py --seed 42 --json";
  $("submit-cmd").textContent = py + " arena.py submit " + (code || "房间码") + " creatures/你的文件.py";
}
$("mac").onclick = () => instructions(false);
$("win").onclick = () => instructions(true);
for (const button of document.querySelectorAll("[data-open]")) {
  button.onclick = () => {
    if (button.dataset.open === "guide") instructions(/Win/.test(navigator.platform));
    openDialog(button.dataset.open);
  };
}
for (const button of document.querySelectorAll("[data-close]")) {
  button.onclick = () => close(button.closest("dialog"));
}
for (const button of document.querySelectorAll("[data-copy]")) {
  button.onclick = () => copy($(button.dataset.copy).textContent, "已复制命令");
}
$("sample").onclick = () => busy($("sample"), async () => {
  const response = await fetch("/sample.json");
  if (!response.ok) throw new Error("示例加载失败，请刷新后重试");
  const sample = await response.json();
  show("race");
  race(sample, false);
});
document.addEventListener("visibilitychange", () => {
  if (code && !document.hidden) sync();
});
const recent = localStorage.getItem("arena.recent");
if (recent && /^[A-HJ-NP-Z2-9]{8}$/.test(recent)) {
  $("recent").hidden = false;
  $("recent").href = roomUrl(recent);
  $("recent").textContent = "回到上次的房间 " + recent;
}
pond();
if (code && /^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
  $("room-code").value = code;
  $("join").querySelector("button").disabled = true;
  api("/" + code).then(enter).catch(e => {
    if (recent === code && e.status === 404) {
      $("recent").hidden = true;
      localStorage.removeItem("arena.recent");
    }
    code = null;
    $("join").querySelector(".error").textContent = e.message;
  }).finally(() => { $("join").querySelector("button").disabled = false; });
} else {
  code = null;
}
