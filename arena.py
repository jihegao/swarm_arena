"""Student/agent CLI. Only reads the submitted file, never imports it."""
from __future__ import annotations

import argparse
import ast
import hashlib
import http.client
import json
import keyword
import os
from pathlib import Path
import re
import secrets
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_SERVER = "https://arena.mc.gaojihe.cn"
ROUTES = ("rule-based", "genetic algorithm", "q-learning", "llm")
ROOT = Path(__file__).resolve().parent


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("提交地址发生重定向，已停止发送")


def endpoint(url):
    parsed = urllib.parse.urlsplit(url)
    local = parsed.hostname in ("localhost", "127.0.0.1", "::1")
    if (not parsed.hostname or parsed.username or parsed.password
            or parsed.query or parsed.fragment or parsed.path not in ("", "/")
            or parsed.scheme not in (("https", "http") if local else ("https",))):
        raise ValueError("请使用 HTTPS 站点根地址，本机调试可用 http://127.0.0.1:8787")
    return url.rstrip("/")


def credential(server, code):
    given = os.getenv("ARENA_ENTRY_KEY")
    if given:
        return given
    key_dir = ROOT / ".arena"
    key_dir.mkdir(mode=0o700, exist_ok=True)
    key = key_dir / (hashlib.sha256(server.encode()).hexdigest()[:16] + "-" + code)
    try:
        with os.fdopen(os.open(key, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as f:
            f.write(secrets.token_urlsafe(32))
    except FileExistsError:
        pass
    return key.read_text().strip()


def request(url, body=None, token=None):
    headers = {"Accept": "application/json", "User-Agent": "SwarmArenaStudent/1.0"}
    data = None
    if body is not None:
        headers.update({"Content-Type": "application/json", "Authorization": "Bearer " + token})
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers)
    handlers = [NoRedirect]
    parsed = urllib.parse.urlsplit(url)
    if parsed.hostname in ("localhost", "127.0.0.1", "::1"):
        handlers.append(urllib.request.ProxyHandler({}))
    opener = urllib.request.build_opener(*handlers)
    # Reading a room and submitting the same content under the same key are
    # idempotent. Do not automatically replay teacher actions.
    attempts = 3 if data is None or parsed.path.endswith("/entries") else 1
    for attempt in range(attempts):
        try:
            with opener.open(req, timeout=70) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            with error:
                if error.code not in (502, 503, 504) or attempt + 1 == attempts:
                    try:
                        reason = json.load(error)["error"]
                    except (ValueError, KeyError, TypeError, OSError, http.client.HTTPException):
                        reason = "服务器暂不可用"
                    raise ValueError(f"HTTP {error.code} · {reason}") from None
        except (OSError, http.client.HTTPException, json.JSONDecodeError, UnicodeDecodeError):
            if attempt + 1 == attempts:
                raise ValueError("网络中断或响应不完整，请查看房间状态后重试") from None
        time.sleep(0.6 * 2**attempt)


def init(args):
    name = unicodedata.normalize("NFKC", args.name)
    if (not name.isidentifier() or not name[0].isalpha() or keyword.iskeyword(name)
            or len(name) > 24 or not all(c.isalnum() or c == "_" for c in name)
            or name.lower() in ("mycreature", "creature", "sprout", "action",
                                "perception", "math", "super", "min")):
        raise ValueError("请用不超过 24 个字符的独特 Python 类名")
    if not args.author.strip() or len(args.author) > 24 or not args.author.isprintable():
        raise ValueError("请填写自己的课堂昵称或署名，最长 24 个字符")
    example = (ROOT / "examples" / "sprout.py").read_text(encoding="utf-8")
    code = re.sub(r"^# Notes: .*", "# Notes: 待填写本地测试结果", example, flags=re.M)
    code = code.replace("Sprout", name).replace("rule-based", args.route)
    code = code.replace("Swarm Arena", args.author.strip())
    target = ROOT / "creatures" / (name + ".py")
    if any(p.stem.lower() == name.lower() for p in target.parent.glob("*.py")):
        raise ValueError("已有同名文件，请换一个生物名")
    with target.open("x", encoding="utf-8") as f:
        f.write(code)
    return {"file": str(target), "next": "先在本地运行并改进策略，再更新文件头的 Behavior 和 Notes"}


def source_file(path):
    if path.suffix != ".py" or path.stat().st_size > 48 * 1024:
        raise ValueError("只能选择不超过 48 KiB 的 .py 文件")
    source = path.read_text(encoding="utf-8-sig")
    ast.parse(source, filename=str(path))
    return source


def run(args):
    if args.command == "init":
        return init(args)
    if args.command == "check":
        source = source_file(args.file)
        return {"ok": True, "syntax": "valid", "sha256": hashlib.sha256(source.encode()).hexdigest(),
                "next": "语法检查通过。运行本地比赛后再提交，线上会隔离试运行。"}
    server = endpoint(args.server)
    code = args.room.strip().upper()
    if not re.fullmatch("[A-HJ-NP-Z2-9]{8}", code):
        raise ValueError("请填写 8 位房间码")
    url = f"{server}/api/rooms/{code}"
    link = f"{server}/?room={code}"
    if args.command == "submit":
        source = source_file(args.file)
        meta = {k: getattr(args, k) for k in ("author", "route", "behavior", "notes") if getattr(args, k)}
        data = request(url + "/entries?receipt=1", {"source": source, **meta}, credential(server, code))
        entry = data.get("entry")
        if entry is None:  # Also support rooms running the original roster response.
            entry = next(e for e in data["entries"] if e["id"] == data["entryId"])
        if entry["digest"] != hashlib.sha256(source.encode()).hexdigest():
            raise ValueError("服务器回执与源文件摘要不一致，请核对版本")
        return {"ok": True, "room": code, "watch": link, "entry": entry}
    until = time.monotonic() + args.wait
    while True:
        data = request(url)
        if data["phase"] in ("finished", "failed") or time.monotonic() >= until:
            return {**data, "watch": link}
        time.sleep(2)


def main():
    parser = argparse.ArgumentParser(description="Swarm Arena · 本地准备、报名和查看比赛（输出 JSON）")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("init", help="从模板创建生物，不覆盖已有文件")
    create.add_argument("name")
    create.add_argument("--author", required=True)
    create.add_argument("--route", required=True, choices=ROUTES)
    check = commands.add_parser("check", help="本地语法检查，不执行代码")
    check.add_argument("file", type=Path)
    submit = commands.add_parser("submit", help="提交或更新本机在该房间的生物")
    status = commands.add_parser("status", help="查看房间状态、名单和比赛结果")
    for command in (submit, status):
        command.add_argument("room")
        command.add_argument("--server", default=os.getenv("ARENA_SERVER", DEFAULT_SERVER))
    submit.add_argument("file", type=Path)
    submit.add_argument("--author")
    submit.add_argument("--route", choices=ROUTES)
    submit.add_argument("--behavior")
    submit.add_argument("--notes")
    status.add_argument("--wait", type=int, default=0, help="最多等待多少秒以获取结果")
    args = parser.parse_args()
    try:
        print(json.dumps(run(args), ensure_ascii=False, indent=2))
    except (ValueError, OSError, SyntaxError, RecursionError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
