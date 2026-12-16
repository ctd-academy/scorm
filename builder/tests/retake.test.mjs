// Mã thi lại: công thức ở player/retake.js, dùng chung cho Player và trang ma-thi-lai.html
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const R = createRequire(import.meta.url)("../../player/retake.js");

test("mã có dạng XXX-XXX, không có ký tự dễ đọc nhầm (0 O 1 I L)", () => {
  for (let n = 1; n <= 50; n++) {
    const c = R.make("ATLD-01", "100234", n);
    assert.match(c, /^[2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{3}$/, c);
  }
});

test("mã cố định: đổi công thức là mọi mã đã cấp hết dùng được", () => {
  // Nếu test này đỏ vì cố ý đổi công thức: mã đã gửi cho học viên không còn đúng với gói xuất sau đó
  assert.equal(R.make("ATLD-DEMO", "100234", 1), R.make(" atld-demo ", " 100234 ", 1));
  assert.equal(R.make("ATLD-DEMO", "100234", 1), "T82-XUF");
});

test("mã đúng -> trả về lần cấp; gõ thường, có khoảng trắng, không gạch vẫn nhận", () => {
  const c = R.make("ATLD-01", "100234", 1);
  assert.equal(R.check(c, "ATLD-01", "100234", 0), 1);
  assert.equal(R.check(" " + c.toLowerCase().replace("-", " ") + " ", "atld-01", "100234", 0), 1);
  assert.equal(R.check(R.make("ATLD-01", "100234", 3), "ATLD-01", "100234", 1), 3, "dùng lần 3 khi mới dùng lần 1: được");
});

test("mã của người khác, khóa khác, mã sai -> 0", () => {
  const c = R.make("ATLD-01", "100234", 1);
  assert.equal(R.check(c, "ATLD-01", "100235", 0), 0);
  assert.equal(R.check(c, "ATLD-02", "100234", 0), 0);
  assert.equal(R.check("ABC-DEF", "ATLD-01", "100234", 0), 0);
  assert.equal(R.check("", "ATLD-01", "100234", 0), 0);
  assert.equal(R.check(c, "ATLD-01", "", 0), 0, "không có mã học viên thì không nhận mã nào");
});

test("mã đã dùng (lần cấp <= lần đã dùng) -> -1", () => {
  assert.equal(R.check(R.make("ATLD-01", "100234", 1), "ATLD-01", "100234", 1), -1);
  assert.equal(R.check(R.make("ATLD-01", "100234", 1), "ATLD-01", "100234", 2), -1);
  assert.equal(R.check(R.make("ATLD-01", "100234", 2), "ATLD-01", "100234", 1), 2);
});

test("1.000 học viên x 50 lần cấp: mã khác nhau, không nhận nhầm mã của người khác", () => {
  const seen = new Map();
  for (let s = 100000; s < 101000; s++) for (let n = 1; n <= 50; n++) {
    const c = R.make("ATLD-01", String(s), n);
    seen.set(c, (seen.get(c) || 0) + 1);
  }
  const dup = [...seen.values()].filter((v) => v > 1).length;
  assert.ok(dup < 5, `${dup} mã trùng trên 50.000 mã`);  // 31^6 ≈ 887 triệu mã: trùng gần như không có
});
