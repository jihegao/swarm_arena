export const maxPlayers = 48;
export const maxSource = 48 * 1024;
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const encoder = new TextEncoder();

export class InputError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireValue(condition, message, status = 400) {
  if (!condition) throw new InputError(status, message);
}

export function code() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), x => alphabet[x % 32]).join("");
}

export async function hash(value) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

export function label(raw, field, limit) {
  const text = typeof raw === "string" ? raw.trim().normalize("NFC") : "";
  requireValue(text && text.length <= limit && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(text),
               "请填写" + field + "，最多 " + limit + " 个字符");
  return text;
}

export function parseEntry(data) {
  const source = data.source;
  requireValue(typeof source === "string" && source.trim() && !/[\0\p{Cs}]/u.test(source),
               "请选择 UTF-8 编码的 Python 文件");
  requireValue(encoder.encode(source).byteLength <= maxSource, "代码不能超过 48 KiB", 413);
  const read = (key, title, limit) => {
    const header = source.slice(0, 4096).split(/\r?\n/).find(line =>
      line.toLowerCase().startsWith("# " + key + ":"));
    return label(data[key] || header?.slice(key.length + 3), title, limit);
  };
  const author = read("author", "署名或课堂昵称", 24);
  const route = read("route", "改进路线", 24);
  const behavior = read("behavior", "行为简介", 100);
  const notes = read("notes", "本地验证记录", 120);
  requireValue(["rule-based", "genetic algorithm", "q-learning", "llm"].includes(route),
               "请选择一种改进路线");
  requireValue(![author, notes, behavior].some(s => s.startsWith("<") || s.startsWith("待填写")),
               "请替换文件头的占位内容，写上自己的署名、行为和实测记录");
  return { source, author, route, behavior, notes };
}

export function validateSlot(entries, owner, author, name) {
  const other = entries.filter(e => e.owner !== owner);
  const folded = value => value.normalize("NFKC").toLowerCase();
  requireValue(other.length < maxPlayers, "房间已满", 409);
  requireValue(!other.some(e => folded(e.author) === folded(author)),
               "该署名已参赛。请用原设备和提交方式更新，或请老师移除旧版本", 409);
  if (name) {
    requireValue(!other.some(e => folded(e.name) === folded(name)),
                 "生物重名，请修改构造函数中的物种名", 409);
  }
}

export async function readJSON(request) {
  requireValue(request.headers.get("content-type")?.split(";")[0].trim() === "application/json",
               "请使用 application/json", 415);
  const size = 128 * 1024;
  requireValue(Number(request.headers.get("content-length")) <= size, "请求过大", 413);
  requireValue(request.body, "缺少 JSON 数据");
  const chunks = [];
  let length = 0;
  for await (const chunk of request.body) {
    length += chunk.byteLength;
    requireValue(length <= size, "请求过大", 413);
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await new Blob(chunks).arrayBuffer()));
  } catch {
    throw new InputError(400, "请使用 UTF-8 编码的 JSON");
  }
  requireValue(data && typeof data === "object" && !Array.isArray(data), "需要 JSON 对象");
  return data;
}
