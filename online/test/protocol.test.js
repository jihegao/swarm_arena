import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { code, hash, label, parseEntry, readJSON, validateSlot } from "../worker/protocol.js";
import { streamEvents } from "../worker/runner.js";

const source = readFileSync(new URL("../../examples/sprout.py", import.meta.url), "utf-8");

test("room codes exclude ambiguous letters and keep 40 random bits", () => {
  for (let i = 0; i < 100; i++) assert.match(code(), /^[A-HJ-NP-Z2-9]{8}$/);
});

test("metadata from Python headers and explicit overrides", async () => {
  const entry = parseEntry({ source });
  assert.equal(entry.author, "Swarm Arena");
  assert.equal(entry.route, "rule-based");
  assert.match(entry.behavior, /食物/);
  assert.match(entry.behavior, /，/);
  assert.match(entry.notes, /有效/);
  assert.equal(parseEntry({ source, author: "小绿" }).author, "小绿");
  assert.equal((await hash(source)).length, 64);
});

test("requires a student's own validation and bounded readable labels", () => {
  assert.throws(() => parseEntry({ source, notes: "待填写本地测试结果" }), /占位/);
  assert.throws(() => parseEntry({ source: "print('test')" }), /署名/);
  assert.throws(() => parseEntry({ source: "#".repeat(49153) }), /48/);
  assert.throws(() => parseEntry({ source: source + "\udc00" }), /UTF-8/);
  assert.throws(() => parseEntry({ source, route: "whatever" }), /路线/);
  assert.throws(() => label("user\u202egab", "署名", 30), /署名/);
});

test("no one can replace a different nickname or species", () => {
  const entries = [{ author: "Lan", name: "Sprout", owner: "key" }];
  validateSlot(entries, "key", "Lan", "Sprout");
  assert.throws(() => validateSlot(entries, "any", "LAN", "Bird"), /署名/);
  assert.throws(() => validateSlot(entries, "any", "ＬＡＮ", "Bird"), /署名/);
  assert.throws(() => validateSlot(entries, "any", "Kai", "sprout"), /生物重名/);
  assert.throws(() => validateSlot(Array(48).fill(entries[0]), "any", "Y"), /已满/);
});

test("invalid JSON, type and bytes are rejected before the referee starts", async () => {
  const make = (body, type = "application/json") => new Request("https://local/", {
    method: "POST", headers: { "content-type": type }, body,
  });
  assert.deepEqual(await readJSON(make('{"name":"小绿"}')), { name: "小绿" });
  await assert.rejects(() => readJSON(make("null")), /对象/);
  await assert.rejects(() => readJSON(make("{}", "text/plain")), /application/);
  await assert.rejects(() => readJSON(make(new Uint8Array(131073))), /过大/);
  await assert.rejects(() => readJSON(make(new Uint8Array([0xff]))), /UTF-8/);
});

test("match stream handles arbitrary network chunk boundaries and truncation", async () => {
  async function consume(text) {
    const parts = new TextEncoder().encode(text);
    const response = new Response(new ReadableStream({
      start(c) {
        for (const byte of parts) c.enqueue(new Uint8Array([byte]));
        c.close();
      },
    }));
    return Array.fromAsync(streamEvents(response));
  }
  assert.deepEqual(await consume('{"tick":0}\n{"result":"青鸟"}\n'), [{tick:0},{result:"青鸟"}]);
  await assert.rejects(() => consume('{"tick":2'), /truncated/);
});
