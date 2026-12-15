import assert from "node:assert/strict";
import test from "node:test";
import { addCourse } from "../worker/course-link.js";

test("append one course without replacing other courses or submission tools", () => {
  const list = '<ul class="courses" aria-label="课程列表">\n<li>course</li>\n</ul>';
  const html = list + '<script src="./submission.js"></script>';
  const after = addCourse(html);
  assert.match(after, /href="https:\/\/arena\.mc\.gaojihe\.cn\/"/);
  assert.match(after, />02<\/span>/);
  assert.equal(addCourse(after), after);
  assert.equal(after.replace(/        <li>.*<\/li>\n/, ""), html);
  for (const other of ["", "<ul></ul>", '<ul class="courses"></ul>']) {
    assert.equal(addCourse(other), other);
  }
});
