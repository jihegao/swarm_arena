import { DurableObject } from "cloudflare:workers";
import { InputError, label, parseEntry, requireValue as check, validateSlot } from "./protocol.js";
import { ready, streamEvents } from "./runner.js";

function summary(room) {
  const { host, attempts, entries, ...publicState } = room;
  return { ...publicState, serverNow: Date.now(), entries: entries.map(({ owner, ...entry }) => entry) };
}

function receipt(room, submission, receiptOnly) {
  const { owner, ...entry } = submission;
  if (receiptOnly) return { entryId: entry.id, entry };
  return { ...summary(room), entryId: entry.id };
}

const expiresIn = 24 * 60 * 60 * 1000;
const matchTimeout = 5 * 60 * 1000;

export class Room extends DurableObject {
  pending = new Set();
  boot = null;

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
  }

  initialize() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, body TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, code TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS frames (tick INTEGER PRIMARY KEY, body TEXT)");
  }

  load() {
    if (!this.sql.exec("SELECT 1 FROM sqlite_schema WHERE name='state'").toArray().length) return;
    const row = this.sql.exec("SELECT body FROM state WHERE id=1").toArray()[0];
    if (row) return JSON.parse(row.body);
  }

  save(room) {
    this.sql.exec("INSERT OR REPLACE INTO state VALUES(1, ?)", JSON.stringify(room));
  }

  current() {
    const room = this.load();
    check(room && room.expiresAt > Date.now(), "房间不存在或已过期，请核对房间码", 404);
    return room;
  }

  async referee(path, body) {
    const options = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(path === "/probe" ? 25_000 : 220_000),
    };
    if (this.env.LOCAL_REFEREE === "http://127.0.0.1:39751" && !this.ctx.container) {
      return fetch(this.env.LOCAL_REFEREE + path, options);
    }
    const container = this.ctx.container;
    this.boot ??= ready(container).finally(() => { this.boot = null; });
    await this.boot;
    return container.getTcpPort(8080).fetch("http://container" + path, options);
  }

  async submit(room, owner, data, digest, receiptOnly = false) {
    check(room.phase === "waiting", "已锁定参赛名单，请等待下一轮", 409);
    const { source, ...info } = parseEntry(data);
    validateSlot(room.entries, owner, info.author);
    const old = room.entries.find(e => e.owner === owner);
    check(!this.pending.has(owner), "正在检查上一次提交", 409);
    // A retry after a lost response must not increment the student's version.
    if (old?.digest === digest && Object.entries(info).every(([k, v]) => old[k] === v)) {
      return receipt(room, old, receiptOnly);
    }
    check(this.pending.size < 48, "正在校验全班代码，请稍后重试", 429);
    const now = Date.now();
    room.attempts = room.attempts.filter(t => t + 60_000 > now);
    check(room.attempts.length < 100, "本分钟提交较多，请稍后重试", 429);
    room.attempts.push(now);
    this.save(room);
    this.pending.add(owner);
    try {
      const response = await this.referee("/probe", { source });
      if (response.status === 422) throw new InputError(422, (await response.json()).error);
      check(response.ok, "裁判暂时不可用，请稍后重试", 503);
      const { name } = await response.json();
      // Never overwrite a concurrently accepted entry or revive a removed one.
      const fresh = this.current();
      const previous = fresh.entries.find(e => e.owner === owner);
      check(fresh.phase === "waiting" && fresh.round === room.round && fresh.host === room.host &&
            previous?.id === old?.id && previous?.version === old?.version,
            "名单已变更，请刷新后重试", 409);
      validateSlot(fresh.entries, owner, info.author, name);
      const entry = {
        id: previous?.id ?? crypto.randomUUID(), owner, ...info, name,
        version: (previous?.version ?? 0) + 1, digest,
      };
      if (previous) Object.assign(previous, entry);
      else fresh.entries.push(entry);
      this.sql.exec("INSERT OR REPLACE INTO sources VALUES(?, ?)", entry.id, source);
      this.save(fresh);
      return receipt(fresh, entry, receiptOnly);
    } finally {
      this.pending.delete(owner);
    }
  }

  async execute(op, input) {
    try {
      return { data: await this.handle(op, input) };
    } catch (error) {
      if (error instanceof InputError) return { status: error.status, error: error.message };
      // Do not put submitted Python or request credentials in logs.
      console.error("room operation failed", op, error.name);
      return { status: 503, error: "房间服务暂时不可用，请稍后重试" };
    }
  }

  async handle(op, input) {
    if (op === "create") {
      check(!this.load(), "房间码冲突，请重试", 409);
      const room = {
        code: input.code, title: label(input.title || "生物竞技场", "房间名", 30),
        host: crypto.randomUUID(), phase: "waiting", round: 0, entries: [], attempts: [],
        expiresAt: Date.now() + expiresIn, seed: null, tick: -1, result: null, error: null,
      };
      this.initialize();
      this.save(room);
      await this.ctx.storage.setAlarm(room.expiresAt);
      return { ...summary(room), hostToken: room.host };
    }
    const room = this.current();
    if (op === "claim") return { ...summary(room), hostToken: room.host };
    if (op === "view") {
      const view = summary(room);
      if (input.after !== null) {
        const after = input.round === room.round ? input.after : -1;
        view.frames = this.sql.exec(
          "SELECT body FROM frames WHERE tick > ? ORDER BY tick LIMIT 50", after,
        ).toArray().map(row => JSON.parse(row.body));
      }
      return view;
    }
    if (op === "submit") return this.submit(room, input.owner, input.data, input.digest, input.receiptOnly);
    check(input.host === room.host, "需要房主权限", 403);
    if (op === "close") {
      check(room.phase !== "running", "对局还在进行", 409);
      room.expiresAt = 0;
      this.save(room);
      await this.erase();
      return { closed: true };
    }
    if (op === "remove") {
      check(room.phase === "waiting", "已锁定参赛名单", 409);
      const target = room.entries.find(e => e.id === input.id);
      check(target, "未找到该物种", 404);
      room.entries = room.entries.filter(e => e.id !== target.id);
      this.sql.exec("DELETE FROM sources WHERE id = ?", target.id);
    } else if (op === "example") {
      return this.submit(room, input.owner, input.data, input.digest);
    } else if (op === "start") {
      check(room.phase === "waiting", "本轮已经开始", 409);
      check(this.pending.size === 0, "还有代码正在检查，请稍后开赛", 409);
      check(room.entries.length >= 2, "至少需要两个不同物种", 409);
      check(room.expiresAt - Date.now() > matchTimeout, "房间即将到期，请另开房间", 409);
      const seed = input.seed ?? crypto.getRandomValues(new Uint32Array(1))[0];
      check(Number.isInteger(seed) && seed >= 0 && seed <= 4294967295, "种子应为 0 至 4294967295 的整数");
      Object.assign(room, { phase: "running", round: room.round + 1, seed, startedAt: Date.now() });
      this.save(room);
      await this.ctx.storage.setAlarm(Date.now() + 1);
      return summary(room);
    } else if (op === "reopen") {
      check(["finished", "failed"].includes(room.phase), "请等待本局结束", 409);
      this.sql.exec("DELETE FROM frames");
      Object.assign(room, { phase: "waiting", result: null, error: null, seed: null, tick: -1 });
      delete room.startedAt;
      delete room.playAt;
    } else {
      throw new InputError(404, "未知操作");
    }
    this.save(room);
    return summary(room);
  }

  async erase() {
    if (this.ctx.container?.running) await this.ctx.container.destroy();
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async alarm() {
    const room = this.load();
    if (!room || room.expiresAt <= Date.now()) return this.erase();
    if (room.phase !== "running") return this.ctx.storage.setAlarm(room.expiresAt);
    // Keep a watchdog alarm in case the current invocation is interrupted.
    await this.ctx.storage.setAlarm(Date.now() + matchTimeout);
    try {
      if (room.tick !== -1 || Date.now() > room.startedAt + matchTimeout) {
        throw new Error("interrupted run");
      }
      const entries = room.entries.map(({ id, name }) => ({
        name, source: this.sql.exec("SELECT code FROM sources WHERE id=?", id).one().code,
      }));
      const response = await this.referee("/match", { seed: room.seed, entries });
      for await (const event of streamEvents(response)) {
        if (event.result && event.result.tick === room.tick) {
          room.result = event.result;
          break;
        }
        if (!Number.isInteger(event.tick) || event.tick <= room.tick || event.tick > 5000) {
          throw new Error("invalid match frame");
        }
        this.sql.exec("INSERT INTO frames VALUES (?, ?)", event.tick, JSON.stringify(event));
        // Anchor the common presentation clock to the first real frame.
        room.playAt ??= Date.now() + 1000;
        room.tick = event.tick;
        this.save(room);
      }
      if (!room.result) throw new Error("no result");
      room.phase = "finished";
    } catch (error) {
      console.error("match unavailable", error.name);
      room.phase = "failed";
      room.error = "裁判未能完成本局。名单已保留，请重新开放后再开赛。";
    }
    this.save(room);
    await this.ctx.storage.setAlarm(room.expiresAt);
  }
}
