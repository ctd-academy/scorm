/* ============================================================
   Coteccons SCORM Player — mã thi lại
   Dùng chung cho: Player (gói SCORM, kiểm tra mã học viên nhập)
                   Builder (trang ma-thi-lai.html, L&OD tạo mã)
                   test logic (builder/tests/retake.test.mjs)
   Mã = băm(Mã khóa + Mã học viên + Lần cấp), 6 ký tự dạng "K7P-3QX".
   - Gắn với 1 học viên và 1 khóa: mã của người khác / khóa khác không dùng được.
   - "Lần cấp" (1, 2, 3…): gói nhớ lần cấp cao nhất đã dùng, nên mỗi mã chỉ dùng 1 lần
     và mã lần trước không dùng lại được (trừ khi L&OD đăng ký lại: dữ liệu cũ bị xóa).
   Không có máy chủ nên ai đọc được mã nguồn vẫn tự tạo mã được: chấp nhận cho khóa nội bộ.
   ĐỔI CÔNG THỨC (SALT, bảng chữ) THÌ MỌI MÃ ĐÃ CẤP HẾT DÙNG ĐƯỢC với gói xuất sau đó.
   ============================================================ */
(function (root) {
  "use strict";

  var ABC = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";  // 31 ký tự, bỏ 0 O 1 I L cho khỏi đọc nhầm
  var SALT = "CTD-LOD-THI-LAI-1";
  var MAX = 50;                                  // lần cấp tối đa cho 1 học viên, 1 khóa

  function norm(s) { return String(s == null ? "" : s).trim().toUpperCase(); }

  // FNV-1a 32 bit + trộn bit cuối (murmur3 fmix)
  function hash(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  /** Mã thi lại "XXX-XXX" cho (Mã khóa, Mã học viên, Lần cấp) */
  function make(courseId, studentId, n) {
    var x = hash(SALT + "|" + norm(courseId) + "|" + norm(studentId) + "|" + n) % 887503681;  // 31^6
    var out = "";
    for (var i = 0; i < 6; i++) { out = ABC.charAt(x % 31) + out; x = Math.floor(x / 31); }
    return out.slice(0, 3) + "-" + out.slice(3);
  }

  /** Mã thi lại học viên gõ vào -> dạng chuẩn: bỏ khoảng trắng và gạch, chữ thường thành chữ hoa */
  function clean(code) { return norm(code).replace(/[^0-9A-Z]/g, ""); }

  /** Kiểm tra mã. `used` = lần cấp cao nhất đã dùng trong gói.
      Trả về: lần cấp của mã (số > 0) · -1 nếu mã đúng nhưng đã dùng (lần cấp <= used) · 0 nếu mã sai */
  function check(code, courseId, studentId, used) {
    var c = clean(code);
    if (c.length !== 6 || !norm(studentId)) return 0;
    for (var n = 1; n <= MAX; n++) if (make(courseId, studentId, n).replace("-", "") === c) return n > (used || 0) ? n : -1;
    return 0;
  }

  var api = { make: make, check: check, clean: clean, MAX: MAX };
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RETAKE = api;
})(typeof window !== "undefined" ? window : null);
