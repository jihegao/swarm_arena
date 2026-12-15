// Original low-resolution swimmers. Each species keeps its silhouette and hue
// across the preview, room roster and leaderboard.
const skins = [
  [
    "       +        +   ",
    "       oo      oo   ",
    "        xo    ox    ",
    "      ++++++++++    ",
    "    ++**oooooooo++  ",
    "   +**ooooooo+oooo+ ",
    "  +*oooooWWWooWWWo+ ",
    "  +ooooxoW##ooW##oo+",
    " o+ooxoooW##ooW##oo+",
    "oo+ooooooWWWooWWWoo+",
    "x +ooooo+oooooooooox",
    "  xooooooooo##oooox ",
    "   xxoo++++++++oox  ",
    "     xxxxxxxxxxxx   ",
    "    ox   xx  x   xo ",
    "   oo    xo  oo  oo ",
  ],
  [
    "        +++        ",
    "       +**oo       ",
    "     ++*oooox+     ",
    "    +*oo+ooooo+    ",
    "  ++*oooooooooo+   ",
    " +*ooooo+ooo+ooo+  ",
    " +oooooWWWooWWWoo+ ",
    " +ooooxW##ooW##oo+ ",
    " xoooooW##ooW##oox ",
    " xxxxooooooooooxxx ",
    "   x+++++++++++x   ",
    "   xo  xx  xo ox   ",
    "  xo  xo   ox  ox  ",
    "  oo  o   oo   oo  ",
    "   ox  o    x  x   ",
  ],
  [
    "    +          +    ",
    "     ++      ++     ",
    "     oo+    +oo     ",
    " +   xxooooooxx   + ",
    " oo ++**oooooooo+oo ",
    "  xx*oooooWWWooWWoo ",
    "  +*ooooooW##ooW#oo ",
    "  +oooxoooW##ooW#oo+",
    " oooxoooooWWWooWWoo+",
    "oxxooooxoooooooooox ",
    " ooxoo+++++##+++oxx ",
    "   xxo+++++++++ox xx",
    "   oxxxxxxxxxxxx  ox",
    "  oo oo      oo     ",
    "     x        x     ",
  ],
  [
    "            +      ",
    "   +       ++      ",
    "   o+    ++oo  +   ",
    "    oo ++**oo++o   ",
    " +  xo+*o+ooooox   ",
    " oo++*oooooooooo+  ",
    "  xooooooWWWWWWoo+ ",
    "  xooooooW####Wooo+",
    " oxooooooW####Wooox",
    "oo xoooooW####Wooox",
    "   xooooooWWWWoooox",
    "   oxooooo+oooooox ",
    "  oo xxoo++++ooxx  ",
    "     oooxxxxxxox   ",
    "     xo  x   xoo   ",
    "         o         ",
  ],
  [
    "    +   ++         ",
    "   ++o o++o  +     ",
    "    xo+ooxo ++o    ",
    "     oo+oxo+x      ",
    "   +++**+++++      ",
    "  +*oooooooooo+    ",
    "  +oo+oooWWooWWo   ",
    " ooooooooW#ooW#o+  ",
    "oxxooooxoW#ooW#oo  ",
    "o xooooooooooooox  ",
    "  xxooo+ooo##oox   ",
    "   xxoo+++++++x    ",
    "     xxxxxxxx      ",
    "   ooox    xoo     ",
  ],
];
const colors = ["#69edac", "#ffb250", "#ff7877", "#70cafa", "#b39bff", "#f0e760",
  "#f186c4", "#45d5ce", "#f09050", "#a5df66", "#929afa", "#edbb9c"];
export const color = i => colors[i % colors.length];
export function matches(entry, query) {
  const folded = value => value.normalize("NFKC").toLowerCase();
  return [entry.name, entry.author].some(text => folded(text).includes(folded(query.trim())));
}
export const icon = name => '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';

function tint(hex, add) {
  const c = [1, 3, 5].map(i => Math.max(0, Math.min(255, parseInt(hex.slice(i, i + 2), 16) + add)));
  return "rgb(" + c.join(",") + ")";
}

const sprites = new Map();
export function sprite(index, phase = 0) {
  const key = index * 3 + phase;
  if (sprites.has(key)) return sprites.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = 22;
  canvas.height = 18;
  const ctx = canvas.getContext("2d");
  const base = color(index);
  const paint = { "+": tint(base, 36), x: tint(base, -52), "*": "#f7ffdf",
    o: base, W: "#fafff0", "#": "#10243b" };
  const skin = skins[index % skins.length];
  skin.forEach((line, y) => [...line].forEach((pixel, x) => {
    if (pixel === " ") return;
    const flick = y > skin.length - 4 || y < 2 || x < 2;
    ctx.fillStyle = phase === 2 && pixel === "W" ? base : paint[pixel];
    if (phase === 2 && pixel === "#" && (y < 7 || y === 8)) ctx.fillStyle = base;
    ctx.fillRect(x + 1 + (phase === 1 && flick ? 1 : 0), y + 1, 1, 1);
  }));
  sprites.set(key, canvas);
  return canvas;
}

export function avatar(index) {
  const img = document.createElement("canvas");
  img.width = 22;
  img.height = 18;
  img.getContext("2d").drawImage(sprite(index), 0, 0);
  img.setAttribute("aria-hidden", "true");
  img.className = "avatar";
  return img;
}

function background(w, h) {
  const back = document.createElement("canvas");
  back.width = Math.ceil(w);
  back.height = Math.ceil(h);
  const ctx = back.getContext("2d");
  const grad = ctx.createLinearGradient(0, h, w * 0.58, 0);
  grad.addColorStop(0, "#113340");
  grad.addColorStop(0.56, "#0c2338");
  grad.addColorStop(1, "#13283d");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#76b7d52c";
  for (let x = 12; x < w; x += 24) {
    for (let y = 12; y < h; y += 24) ctx.fillRect(x, y, 1.5, 1.5);
  }
  // Bathymetric contours recede into the corners of the pool.
  for (const [cx, cy, phase] of [[0.11, 1.11, 3], [1, 0.08, 1], [-0.09, 0.14, 0.12]]) {
    for (let j = 1; j <= 9; j++) {
      ctx.beginPath();
      for (let a = 0; a <= 6.3; a += 0.04) {
        const r = (0.056 + j * 0.031) * (1 + Math.cos(a * 3 + phase + j * 0.05) * 0.15 +
          Math.cos(a * 5 + phase) * 0.046);
        ctx.lineTo((cx + Math.cos(a) * r) * w, (cy + Math.sin(a) * r) * h);
      }
      ctx.strokeStyle = "rgba(83,166,185," + (0.24 - 0.017 * j) + ")";
      ctx.stroke();
    }
  }
  return back;
}

export function pond() {
  const canvas = document.querySelector("#pool");
  const ctx = canvas.getContext("2d");
  const play = document.querySelector("#pool-play");
  let running = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w, h, back, t = 0, last = 0, request = null;
  const dots = Array.from({ length: 68 }, (_, i) => [
    ((i * 23.43 + 0.43) % 17) / 17, (i * 9.83 % 41) / 41, i % 3,
  ]);
  const group = [
    // id, relative home, size, facing, phase
    [0, .36, .43, .24, 1, 0], [1, .73, .29, .15, -1, 2.7],
    [2, .69, .69, .18, -1, 4.2], [3, .19, .71, .136, 1, 1.5],
    [4, .53, .16, .092, -1, .5], [1, .87, .5, .073, -1, 4.1],
    [1, .91, .42, .052, -1, 5], [2, .8, .77, .065, -1, 2],
    [3, .12, .6, .058, 1, 1], [0, .2, .35, .075, 1, 3.7],
    [0, .14, .43, .055, 1, 6], [4, .42, .77, .067, 1, 3.1],
  ].map(([i, x, y, s, dir, a]) => ({ i, x, y, s, dir, a, dx:0, dy:0, vx:0, vy:0 }));
  let food = [], bursts = [];

  function paint(now) {
    request = null;
    const dt = last && running ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    t += dt;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(back, 0, 0, w, h);
    const k = Math.min(w / 610, h / 470);
    dots.forEach(([x, y, size], i) => {
      const a = 0.68 + 0.26 * Math.sin(t * 1.8 + i);
      const X = Math.round(w * x + 8 * Math.sin(t * 0.2 + i));
      const Y = Math.round(h * y + 6 * Math.cos(t * 0.5 + i));
      const d = (size + 1.65) * Math.max(k, .75);
      ctx.globalAlpha = a;
      ctx.fillStyle = ["#9becdc", "#87a7bc", "#ffecae"][size];
      ctx.fillRect(X, Y, d, d);
      if (i % 7 === 0) {
        ctx.fillRect(X - d, Y, d * 3, d);
        ctx.fillRect(X, Y - d, d, d * 3);
      }
      ctx.globalAlpha = 1;
    });
    for (const b of bursts) {
      ctx.strokeStyle = "rgba(169,255,219," + Math.max(.55 - (t - b.t), 0) + ")";
      ctx.beginPath();
      ctx.arc(b.x, b.y, 16 + (t - b.t) * 90, 0, Math.PI * 2);
      ctx.stroke();
    }
    bursts = bursts.filter(b => t - b.t < .6);
    food = food.filter(f => t - f.t < 4.5 && !f.eaten);
    for (const f of food) {
      ctx.fillStyle = "#fff3a3";
      ctx.fillRect(f.x - 3, f.y - 3, 7, 7);
    }
    for (const b of group) {
      const X = w * (b.x + .038 * Math.sin(t * .52 + b.a) * b.dir);
      const Y = h * (b.y + .036 * Math.cos(t * .85 + b.a));
      const size = 610 * k * b.s;
      const x = X + b.dx;
      const y = Y + b.dy;
      const target = food.find(f => !f.eaten && Math.hypot(x - f.x, y - f.y) < w * .46);
      if (target && Math.hypot(x - target.x, y - target.y) < size * .38) target.eaten = true;
      // Damped return to each swimmer's home after chasing a pellet.
      const gain = target ? 9 : 3;
      const friction = Math.exp(-dt * 3.7);
      b.vx = (b.vx + ((target?.x ?? X) - x) * dt * gain) * friction;
      b.vy = (b.vy + ((target?.y ?? Y) - y) * dt * gain) * friction;
      b.dx += b.vx * dt;
      b.dy += b.vy * dt;
      const dir = Math.abs(b.vx) > 8 ? Math.sign(b.vx) : b.dir;
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      ctx.scale(dir, 1);
      const phase = ((t + b.a) % 6.7 > 6.55) ? 2 : Math.round(t * 4 + b.a) % 2;
      for (let j = 0; j < 4; j++) {
        ctx.globalAlpha = .5 - .115 * j;
        ctx.fillStyle = color(b.i);
        const d = Math.max(2, size * (.048 - j * .005));
        ctx.fillRect(-size * (.55 + .12 * j), Math.sin(t * 3.2 - j * .9 + b.a) * size * .08, d, d);
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(sprite(b.i, phase), -size / 2, -size * .41, size, size * .82);
      ctx.restore();
    }
    if (running && !document.hidden && canvas.offsetWidth) request = requestAnimationFrame(paint);
  }

  function refresh() {
    if (request) cancelAnimationFrame(request);
    const ratio = Math.min(devicePixelRatio, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    back = background(w, h);
    play.innerHTML = icon(running ? "pause" : "play");
    play.setAttribute("aria-label", running ? "暂停预览" : "播放预览");
    paint(performance.now());
  }
  function feed(x, y) {
    bursts = [...bursts.slice(-4), { x, y, t }];
    food = food.slice(-18);
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 2) {
      food.push({ x: x + Math.cos(a) * 13, y: y + Math.sin(a) * 13, t });
    }
    if (!running) refresh();
  }
  canvas.addEventListener("click", e => feed(e.offsetX, e.offsetY));
  canvas.addEventListener("keydown", e => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      feed(w / 2, h / 2);
    }
  });
  play.onclick = () => { running = !running; refresh(); };
  new ResizeObserver(refresh).observe(canvas);
  document.addEventListener("visibilitychange", refresh);
  refresh();
}
