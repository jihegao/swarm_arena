import grazer from "../../creatures/grazer.py";
import hunter from "../../creatures/hunter.py";
import { code, hash, InputError, readJSON, requireValue as check } from "./protocol.js";
export { Room } from "./room.js";

const examples = {
  Grazer: { source: grazer, route: "rule-based", behavior: "绕开近处的生物，寻找最近的食物" },
  Hunter: { source: hunter, route: "genetic algorithm", behavior: "在觅食和追逐更小的生物之间切换" },
};

function json(data, status = 200) {
  return Response.json(data, { status, headers: {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  } });
}

async function api(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const auth = request.headers.get("Authorization")?.match(/^Bearer ([\w-]{1,128})$/)?.[1] ?? "";
  const teacher = () => check(
    !!env.TEACHER_KEY && auth === env.TEACHER_KEY, "教师口令不正确", 403,
  );
  if (method === "GET" && path === "/api/health") return json({ ok: true, version: 1 });
  if (request.headers.has("origin") && method !== "GET") {
    check(request.headers.get("origin") === url.origin, "不接受跨站提交", 403);
  }
  const invoke = async (roomCode, op, payload) => {
    const room = env.ROOMS.getByName(roomCode, { locationHint: "apac" });
    const result = await room.execute(op, payload);
    if (result.error) return json({ error: result.error }, result.status);
    return json(result.data, op === "create" ? 201 : 200);
  };
  if (method === "POST" && path === "/api/rooms") {
    teacher();
    const body = await readJSON(request);
    const roomCode = code();
    return invoke(roomCode, "create", { code: roomCode, title: body.title });
  }
  const match = path.match(/^\/api\/rooms\/([A-HJ-NP-Z2-9]{8})(?:\/([a-z]+))?$/);
  check(match, "未找到接口，请核对八位房间码", 404);
  const [, roomCode, op] = match;
  if (method === "GET" && !op) {
    const after = url.searchParams.get("after");
    const round = Number(url.searchParams.get("round"));
    check(after === null || /^(-1|\d{1,4})$/.test(after), "无效的回放位置");
    return invoke(roomCode, "view", { after: after === null ? null : Number(after), round });
  }
  check(method === "POST", "请求方式不正确", 405);
  if (op === "claim") {
    teacher();
    return invoke(roomCode, "claim", {});
  }
  check(auth.length >= 32, "缺少个人提交凭据或房主权限", 403);
  const data = await readJSON(request);
  if (op === "entries") {
    check(typeof data.source === "string", "请选择 Python 文件");
    return invoke(roomCode, "submit", {
      data, owner: await hash(auth), digest: await hash(data.source),
      receiptOnly: url.searchParams.get("receipt") === "1",
    });
  }
  if (op === "example") {
    check(["Grazer", "Hunter"].includes(data.name), "未知示例");
    const example = examples[data.name];
    return invoke(roomCode, op, {
      host: auth, owner: "example-" + data.name, digest: await hash(example.source),
      data: { ...example, author: "示例 · " + data.name, notes: "仓库内置示例，已通过试运行" },
    });
  }
  check(["start", "reopen", "close", "remove"].includes(op), "未找到接口", 404);
  return invoke(roomCode, op, { host: auth, id: data.id, seed: data.seed });
}

export default {
  async fetch(request, env) {
    try {
      return await api(request, env);
    } catch (error) {
      if (error instanceof InputError) return json({ error: error.message }, error.status);
      console.error("request failed", error.name);
      return json({ error: "服务暂时不可用，请稍后重试" }, 503);
    }
  },
};
