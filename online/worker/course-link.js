/** Add one link to the live course list without republishing the course site.
 * The exact root route sits in front of its existing custom-domain Worker.
 * Once the origin includes this link, this route can simply be removed.
 */
const arena = "https://arena.mc.gaojihe.cn/";

export function addCourse(html) {
  if (html.includes(arena)) return html;
  return html.replace(/(<ul class="courses"[^>]*>[\s\S]*?)([ \t]*<\/ul>)/i, (_, list, end) => {
    const count = list.match(/<li\b/g)?.length ?? 0;
    if (!count) return list + end;
    const number = String(count + 1).padStart(2, "0");
    return list + '        <li><a class="course" href="' + arena + '">' +
      '<span class="course-number" aria-hidden="true">' + number + '</span>' +
      '<div class="course-copy"><h2>Swarm Arena · 生物竞技场</h2>' +
      '<p>用 Python 设计生物，在本地改进策略，进入班级房间和同学一起比赛。</p></div>' +
      '<span class="course-arrow" aria-hidden="true">→</span></a></li>\n' + end;
  });
}

export default {
  async fetch(request, env, ctx) {
    ctx.passThroughOnException();
    const url = new URL(request.url);
    if (request.method !== "GET" || url.hostname !== "mc.gaojihe.cn" || url.pathname !== "/") {
      return fetch(request);
    }
    const origin = new Request(request);
    origin.headers.delete("If-None-Match");
    origin.headers.delete("If-Modified-Since");
    const response = await fetch(origin);
    if (response.status !== 200 || !response.headers.get("Content-Type")?.includes("text/html")) {
      return response;
    }
    const html = await response.text();
    const headers = new Headers(response.headers);
    for (const name of ["Content-Encoding", "Content-Length", "ETag", "Last-Modified"]) {
      headers.delete(name);
    }
    return new Response(addCourse(html), { headers });
  },
};
