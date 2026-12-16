// Trang tạo mã thi lại (ma-thi-lai.html). Công thức: player/retake.js (window.RETAKE), dùng chung với Player.
import "./style.css";

const $ = (id) => document.getElementById(id);
const COURSE_ID = /^[A-Za-z0-9_-]+$/;  // giống kiểm tra Mã khóa trong course.js

function copy(text, btn) {
  const done = () => { const t = btn.textContent; btn.textContent = "✓ Đã sao chép"; setTimeout(() => (btn.textContent = t), 1500); };
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => {});
}

function make() {
  const course = $("rtCourse").value.trim().toUpperCase();
  const student = $("rtStudent").value.trim();
  const n = Number($("rtN").value);
  const err = !course ? "Chưa nhập Mã khóa." : !COURSE_ID.test(course) ? "Mã khóa chỉ có chữ không dấu, số, gạch ngang (-), gạch dưới (_)." :
    !student ? "Chưa nhập Mã nhân viên." : !(Number.isInteger(n) && n >= 1 && n <= window.RETAKE.MAX) ? `Lần cấp phải từ 1 đến ${window.RETAKE.MAX}.` : "";
  $("rtErr").textContent = err;
  $("rtOut").hidden = !!err;
  if (err) return;
  const code = window.RETAKE.make(course, student, n);
  $("rtCourse").value = course;
  $("rtCode").textContent = code;
  $("rtMsg").value = `Mã thi lại khóa ${course} của bạn: ${code}\nMở lại khóa trên Workday, vào "Bài kiểm tra cuối khóa", nhập mã rồi bấm Xác nhận. ` +
    `Nếu khóa mở lại từ bài đầu, bấm "Đã có mã thi lại? Nhập tại đây" ở cuối mục lục.`;
  $("rtLog").value = [new Date().toLocaleDateString("vi-VN"), course, student, n, code].join("\t");
}

$("rtMake").onclick = make;
for (const id of ["rtCourse", "rtStudent", "rtN"]) $(id).addEventListener("keydown", (e) => e.key === "Enter" && make());
$("rtCopy").onclick = (e) => copy($("rtCode").textContent, e.target);
$("rtCopyMsg").onclick = (e) => copy($("rtMsg").value, e.target);
$("rtCopyLog").onclick = (e) => copy($("rtLog").value, e.target);
