import { avatar, color, icon, matches, sprite } from "./pond.js";

const $ = id => document.getElementById(id);
const player = $("play");
const scrub = $("scrub");
const ctx = $("world").getContext("2d");
ctx.canvas.width = 1660;
ctx.canvas.height = 1080;
const speeds = [1, 2, 4, .5];
let room, frames = [], rows = [], focus = -1;
let position = 0, rate = 0, playing = true, frame = 0, last = 0, raf, current;
let lastOrder = "", ended = false, actualSize = false;
let following = false, playAt = null;
const latest = () => frames.at(-1)?.tick ?? 0;
const complete = () => room?.result && latest() === room.result.tick;

function render(a, b, delta) {
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#102738";
  ctx.fillRect(0, 0, 1660, 1080);
  ctx.fillStyle = "#2a4657";
  for (let x=20; x<1660; x+=40) for (let y=20; y<1080; y+=40) ctx.fillRect(x, y, 2, 2);
  for (const [x,y,r] of a.food) {
    const d = actualSize ? r : Math.max(5, r);
    ctx.fillStyle = "#e0f6e2";
    ctx.fillRect(x - d/2, y - d/2, d, d);
  }
  if (!b.points) b.points = new Map(b.creatures.map(c => [c[0], c]));
  for (const [id, kind, x, y, radius, angle] of a.creatures) {
    const next = b.points.get(id);
    const px = next ? x + delta * (next[2] - x) : x;
    const py = next ? y + delta * (next[3] - y) : y;
    const r = actualSize ? radius : Math.max(9, radius * 2);
    const active = focus === kind;
    ctx.globalAlpha = focus < 0 || active ? 1 : .2;
    if (active) {
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = "#fafbe6";
      ctx.beginPath();
      ctx.arc(px, py, r + 7, 0, 2 * Math.PI);
      ctx.stroke();
    }
    if (!actualSize) {
      ctx.save();
      ctx.translate(Math.round(px), Math.round(py));
      if (Math.cos(angle) < 0) ctx.scale(-1,1);
      ctx.drawImage(sprite(kind, (Math.floor(position / 20) + id) % 2), -r * 1.22, -r, r * 2.44, r * 2);
      ctx.restore();
      continue;
    }
    ctx.fillStyle = color(kind);
    ctx.beginPath();
    ctx.arc(px, py, r, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = "#082133";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = "#133041";
    ctx.arc(px + Math.cos(angle) * r * .46, py + Math.sin(angle) * r * .46,
      r * .25, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function showRanks(a) {
  const counts = room.entries.map(() => 0);
  for (const c of a.creatures) counts[c[1]]++;
  const winner = a.tick === room.result?.tick ?
    room.entries.findIndex(e => e.name === room.result.winner) : -1;
  const order = rows.map((_, i) => i).sort((i,j) =>
    counts[j] - counts[i] || Number(j === winner) - Number(i === winner));
  $("alive").textContent = a.creatures.length + " 只";
  rows.forEach((row, i) => {
    row.classList.toggle("gone", counts[i] === 0);
    row.lastChild.textContent = counts[i];
    row.setAttribute("aria-pressed", String(i === focus));
  });
  if (order.join() !== lastOrder) {
    lastOrder = order.join();
    const active = document.activeElement;
    $("ranking").replaceChildren(...order.map(i => rows[i]));
    if (rows.includes(active)) active.focus({ preventScroll: true });
  }
}

function playButton() {
  player.innerHTML = icon(ended ? "replay" : playing ? "pause" : "play");
  player.setAttribute("aria-label", ended ? "重新播放" : playing ? "暂停播放" : "继续播放");
}

function finish() {
  const { winner, scores, tick } = room.result;
  const top = scores.find(s => s.name === winner);
  const author = room.entries.find(e => e.name === winner)?.author;
  const title = document.createElement("strong");
  title.textContent = top ? winner + " 获胜 · " + author : "所有种群均已灭绝";
  const desc = document.createElement("p");
  desc.textContent = "第 " + tick + " tick 结束" + (top ? "，获胜种群存活 " + top.alive + " 只" : "");
  const replay = document.createElement("button");
  replay.className = "text";
  replay.innerHTML = icon("replay") + "再看一遍";
  replay.onclick = () => player.click();
  $("verdict").replaceChildren(title, desc, replay);
  $("verdict").hidden = false;
  scores.forEach((score, i) => {
    const small = rows[i].querySelector("small");
    const details = [room.entries[i].author];
    if (score.issue) details.push(score.issue + "退出");
    else if (score.extinctAt) details.push("第 " + score.extinctAt + " tick 灭绝");
    else if (score.peak) details.push("峰值 " + score.peak);
    if (score.errors) details.push(score.errors + " 次异常");
    small.textContent = details.join(" · ");
  });
}

function draw(now) {
  raf = null;
  if (!room || !frames.length || $("race").hidden) return;
  const dt = last ? Math.max(0, Math.min(0.15, (now - last) / 1000)) : 0;
  last = now;
  if (playing) {
    const target = following && playAt !== null
      ? Math.max(position, (now - playAt) * 60 / 1000)
      : position + 60 * speeds[rate] * dt;
    position = Math.min(latest(), target);
  }
  while (frame && frames[frame].tick > position) frame--;
  while (frame + 1 < frames.length && frames[frame+1].tick <= position) frame++;
  const a = frames[frame], b = frames[frame+1] ?? a;
  render(a, b, (position - a.tick) / (b.tick - a.tick || 1));
  if (a !== current) {
    showRanks(a);
    current = a;
  }
  $("ticks").textContent = Math.round(position) + " / " + (complete() ? room.tick : 5000);
  scrub.value = Math.round(position);
  if (!ended && complete() && position >= room.tick) {
    ended = true;
    playing = false;
    playButton();
    finish();
  }
  if (playing && position < latest()) raf = requestAnimationFrame(draw);
}

function refresh() {
  if (raf) cancelAnimationFrame(raf);
  last = 0;
  current = null;
  draw(performance.now());
}

function seek(to) {
  position = Math.max(0, Math.min(latest(), to));
  if (ended) {
    rows.forEach((row,i) => { row.querySelector("small").textContent = room.entries[i].author; });
    ended = false;
    $("verdict").hidden = true;
  }
  refresh();
  playButton();
}

function filterRanking() {
  const query = $("find-rank").value;
  rows.forEach((row, i) => { row.hidden = !matches(room.entries[i], query); });
  $("rank-tip").textContent = rows.every(row => row.hidden) ? "没有匹配的物种或昵称" :
    focus < 0 ? "选择物种，在场内高亮" : "再次点击取消高亮";
}
$("find-rank").oninput = filterRanking;

function reset(data) {
  frames = [];
  position = frame = rate = 0;
  focus = -1;
  ended = false;
  playing = true;
  following = !!data.code;
  playAt = null;
  lastOrder = "";
  $("speed").textContent = "1×";
  $("verdict").hidden = true;
  $("ticks").textContent = "0 / 5000";
  $("alive").textContent = "";
  $("ranking").replaceChildren();
  $("rank-tip").textContent = "选择物种，在场内高亮";
  $("find-rank").hidden = data.entries.length <= 6;
  $("find-rank").value = "";
  ctx.clearRect(0,0,1660,1080);
  playButton();
  rows = data.entries.map((entry, i) => {
    const button = document.createElement("button");
    const text = document.createElement("span");
    text.textContent = entry.name;
    text.style.color = color(i);
    const author = document.createElement("small");
    author.textContent = entry.author;
    text.append(author);
    button.append(avatar(i), text, document.createElement("b"));
    button.onclick = () => {
      focus = focus === i ? -1 : i;
      filterRanking();
      refresh();
    };
    return button;
  });
}

export function race(data, host) {
  if (room?.code !== data.code || room?.round !== data.round || !room) reset(data);
  room = data;
  $("race-name").textContent = data.title;
  $("race-code").textContent = data.code ? data.code + " · 第 " + data.round + " 轮" : "";
  $("race-seed").textContent = (data.code ? "种子 " : "示例 · 种子 ") + data.seed;
  $("race-recover").hidden = !data.code || host;
  $("reopen").hidden = !host || !["finished", "failed"].includes(data.phase);
  $("download").hidden = !data.result;
  if (data.frames) {
    for (const item of data.frames) {
      if (!frames.length || item.tick > latest()) frames.push(item);
    }
  }
  if (data.playAt && data.serverNow) playAt = performance.now() + data.playAt - data.serverNow;
  $("live").hidden = !data.code || following || data.phase === "failed";
  $("curtain").textContent = data.error || (frames.length ? "" : "正在初始化比赛…");
  scrub.max = data.result?.tick ?? 5000;
  scrub.disabled = player.disabled = frames.length < 2;
  if (!raf) refresh();
  return frames.at(-1)?.tick ?? -1;
}

export function exitRace() {
  if (raf) cancelAnimationFrame(raf);
  raf = null;
  room = null;
  frames = [];
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  projection(false);
}

function manual() {
  following = false;
  $("live").hidden = !room?.code;
}

player.onclick = () => {
  manual();
  if (ended) {
    playing = true;
    seek(0);
  } else {
    playing = !playing;
    playButton();
    refresh();
  }
};
scrub.oninput = () => { manual(); seek(Number(scrub.value)); };
$("live").onclick = () => {
  playing = following = true;
  rate = 0;
  $("speed").textContent = "1×";
  $("live").hidden = true;
  seek(playAt === null ? 0 : (performance.now() - playAt) * 60 / 1000);
};
$("view-mode").onclick = () => {
  actualSize = !actualSize;
  $("view-mode").setAttribute("aria-pressed", String(actualSize));
  $("view-mode").textContent = actualSize ? "像素" : "原比例";
  refresh();
};
$("speed").onclick = () => {
  manual();
  rate = (rate + 1) % speeds.length;
  $("speed").textContent = speeds[rate] + "×";
};

$("download").onclick = () => {
  const { title, code, round, entries, seed, result } = room;
  const blob = new Blob([JSON.stringify({ title, code, round, seed, entries, result }, null, 2)],
    { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "swarm-" + (code ?? "sample") + "-" + round + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
};

function projection(on) {
  $("race").classList.toggle("project", on);
  $("full").querySelector("span").textContent = on ? "退出投屏" : "投屏";
}
$("full").onclick = async () => {
  const on = !$("race").classList.contains("project");
  projection(on);
  try {
    if (on) await $("race").requestFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
  } catch { /* Keep the in-page presentation layout when fullscreen is unsupported. */ }
};
document.addEventListener("fullscreenchange", () => projection(!!document.fullscreenElement));
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !document.fullscreenElement) projection(false);
});
