/* ============================================================
   Coteccons SCORM Player v1
   Khung học dùng chung cho mọi khóa. Nội dung từng khóa nằm ở course.js.
   Luật chơi (đã chốt với L&OD):
   - Học tuần tự; bài sau mở khi bài trước xong
   - Video: chỉ tua lại trong phần đã xem, tốc độ tối đa 2x,
     tự dừng khi rời trang/chuyển tab
   - Pop-up: không tính điểm; trả lời sai -> chọn lại tới khi đúng (không phải xem
     lại video); trả lời đúng -> lưu ngay
   - Bài thi cuối: tùy chỉnh theo khóa (số câu, thời gian, hiện đáp án,
     điểm đạt, số lượt); hết lượt -> khóa bài thi, liên hệ L&OD. Làm từng câu,
     đi lại tự do, chỉ nộp khi đã trả lời hết (hết giờ thì tự nộp). Lưu bài làm dở:
     đóng cửa sổ thì mở lại làm tiếp lượt đó; rời sang video trong khóa thì mất lượt
   - Mã thi lại (retake.js): L&OD cấp mã theo mã học viên; nhập đúng mã thì
     tính như đã xem hết video và được lại đủ lượt thi
   - Tài liệu PDF theo từng video (không bắt buộc): xem song song khi video
     đang chạy, không có nút tải/in, ẩn khi làm bài thi
   - Chương (không bắt buộc): danh sách dưới video, bấm để nhảy tới đoạn đó;
     khóa Bắt buộc chỉ bấm được chương đã xem tới
   Khóa "Tham khảo" (settings.reference, cho tài liệu hướng dẫn): mở bài nào cũng được,
   tua tự do, chuyển tab không dừng video, không pop-up, không bài thi, mở khóa là
   báo "completed". Vẫn tối đa 2x, tài liệu PDF vẫn không tải/in được.
   Khóa không có câu CUOI KHOA: xem hết video là "completed". Khóa không có video
   (chỉ có bài kiểm tra): mở thẳng bài kiểm tra, đạt "passed", hết lượt "failed".
   ============================================================ */
(function () {
  "use strict";

  // ---------------------------------------------------------------- dữ liệu khóa
  var C = window.COURSE || { id: "x", title: "Chưa có nội dung", videos: [], popups: [], quiz: [] };
  var D = C.settings || {};
  var SET = {
    passScore: num(D.passScore, 80),
    maxAttempts: Math.max(1, num(D.maxAttempts, 3)),
    questionsPerAttempt: num(D.questionsPerAttempt, 0),
    timeLimitMinutes: num(D.timeLimitMinutes, 0),
    showAnswers: !!D.showAnswers,
    maxSpeed: Math.min(2, num(D.maxSpeed, 2)),
    // course.js luôn có nội dung liên hệ (mặc định ở builder/src/defaults.json); câu dưới chỉ để phòng hờ
    contact: D.contact || "Bạn đã dùng hết lượt làm bài. Vui lòng liên hệ L&OD để được cấp mã thi lại."
  };
  var REF = !!D.reference;  // khóa Tham khảo
  var VIDEOS = C.videos || [];
  var POPUPS = REF ? [] : (C.popups || []).map(function (p, i) { p.id = i; return p; });
  var QUIZ = REF ? [] : C.quiz || [];
  var HAS_QUIZ = QUIZ.length > 0;
  var N_Q = SET.questionsPerAttempt > 0 ? Math.min(SET.questionsPerAttempt, QUIZ.length) : QUIZ.length;
  var SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2].filter(function (s) { return s <= SET.maxSpeed; });

  function num(v, d) { var n = parseFloat(v); return isNaN(n) ? d : n; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function fmt(sec) { sec = Math.max(0, Math.floor(sec || 0)); var m = Math.floor(sec / 60), s = sec % 60; return m + ":" + (s < 10 ? "0" : "") + s; }
  function shuffle(a, rnd) { rnd = rnd || Math.random; a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  // Số ngẫu nhiên theo "hạt giống": cùng hạt giống -> cùng đề, cùng thứ tự đáp án (để làm tiếp lượt dở)
  function seeded(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------------------------------------------------------- trạng thái
  // v: [đã xem xa nhất (giây), vị trí lần cuối, xong 0/1] cho từng video
  // p: id các pop-up đã trả lời đúng · a: số lượt thi đã dùng
  // s: điểm cao nhất (-1 = chưa thi) · q: 0 chưa xong, 1 đạt, 2 hết lượt
  // r: lần cấp mã thi lại cao nhất đã dùng (0 = chưa dùng)
  // w: lượt thi đang làm dở (null nếu không có): r = hạt giống rút đề, n = dấu đề (số câu/ngân hàng),
  //    k = đáp án đã chọn mỗi câu ("0"-"3", "-" = chưa chọn), c = câu đang xem, d = hạn nộp (ms, 0 = không giới hạn)
  var S = { v: [], p: [], a: 0, s: -1, q: 0, r: 0, w: null };
  var startedAt = Date.now();
  var view = 0;            // số thứ tự video, hoặc "quiz"
  var curRate = 1;
  var vid = null, popupOpen = false, lastSave = 0;
  var quizTimer = null;
  var docOpen = false;     // học viên đang mở tài liệu: sang bài sau (có tài liệu) thì mở sẵn

  SCORM.start(C.id);
  var STUDENT = SCORM.get("cmi.core.student_id");   // mã học viên Workday gửi vào, dùng cho mã thi lại
  load();

  function load() {
    var raw = SCORM.get("cmi.suspend_data");
    if (raw) { try { var o = JSON.parse(raw); if (o && o.v) S = o; } catch (e) {} }
    for (var i = 0; i < VIDEOS.length; i++) if (!S.v[i]) S.v[i] = [0, 0, 0];
    S.v.length = VIDEOS.length;
    S.p = S.p || []; S.a = S.a || 0; S.s = (S.s === undefined) ? -1 : S.s; S.q = S.q || 0; S.r = S.r || 0;
    S.w = (HAS_QUIZ && S.q === 0 && S.w) ? S.w : null;
    // Hết lượt mà không còn lượt dở để làm tiếp -> khóa bài thi
    if (HAS_QUIZ && S.q === 0 && S.a >= SET.maxAttempts && !S.w) S.q = 2;

    var st = SCORM.get("cmi.core.lesson_status");
    if (st === "" || st === "not attempted") SCORM.set("cmi.core.lesson_status", "incomplete");
    pushStatus();

    var loc = SCORM.get("cmi.core.lesson_location");
    if ((loc === "quiz" || S.w) && allVideosDone()) view = "quiz";
    else { var n = parseInt(loc, 10); view = (!isNaN(n) && n >= 0 && n < VIDEOS.length && unlocked(n)) ? n : firstOpen(); }
  }

  function save(force) {
    var now = Date.now();
    if (!force && now - lastSave < 10000) return;
    lastSave = now;
    var compact = { v: S.v.map(function (x) { return [Math.round(x[0]), Math.round(x[1]), x[2]]; }), p: S.p, a: S.a, s: S.s, q: S.q, r: S.r };
    if (S.w) compact.w = S.w;
    SCORM.set("cmi.suspend_data", JSON.stringify(compact));
    SCORM.set("cmi.core.lesson_location", String(view));
    SCORM.commit();
  }

  function pushStatus() {
    if (REF) {
      // Tham khảo: mở khóa là hoàn thành
      SCORM.set("cmi.core.lesson_status", "completed");
    } else if (HAS_QUIZ) {
      if (S.s >= 0) {
        SCORM.set("cmi.core.score.min", 0); SCORM.set("cmi.core.score.max", 100);
        SCORM.set("cmi.core.score.raw", S.s);
      }
      if (S.q === 1) SCORM.set("cmi.core.lesson_status", "passed");
      else if (S.q === 2) SCORM.set("cmi.core.lesson_status", "failed");
    } else if (allVideosDone() && VIDEOS.length) {
      SCORM.set("cmi.core.lesson_status", "completed");
    }
  }

  function allVideosDone() { for (var i = 0; i < S.v.length; i++) if (!S.v[i][2]) return false; return true; }
  function unlocked(i) { return REF || i === 0 || (S.v[i - 1] && S.v[i - 1][2] === 1); }
  function firstOpen() { for (var i = 0; i < VIDEOS.length; i++) if (!S.v[i][2]) return i; return HAS_QUIZ ? "quiz" : Math.max(0, VIDEOS.length - 1); }
  function courseDone() { return REF || (HAS_QUIZ ? S.q === 1 : allVideosDone()); }

  // ---------------------------------------------------------------- khung chung
  function renderShell() {
    $("brand").innerHTML = '<img class="logo" src="' + esc(C.logo || "logo.png") + '" alt="Coteccons">';
    $("courseTitle").textContent = C.title || "";
    document.title = C.title || "Coteccons e-Learning";
    var name = SCORM.get("cmi.core.student_name");
    $("learner").textContent = name ? "Học viên: " + name : "";
    if (SCORM.preview) {
      $("previewBadge").innerHTML = '<span class="preview-badge">Xem thử<button id="resetBtn">Xóa tiến độ</button></span>';
      $("resetBtn").onclick = function () { SCORM.resetPreview(); location.reload(); };
    }
    $("tocToggle").onclick = function () { $("toc").classList.toggle("open"); };
  }

  function renderProgress() {
    if (REF) {
      // Tham khảo: đã hoàn thành ngay khi mở, không cần % tiến độ
      document.body.classList.add("ref");
      $("tocLabel").textContent = "Mục lục · " + VIDEOS.length + " bài";
      return;
    }
    var total = VIDEOS.length + (HAS_QUIZ ? 1 : 0), done = 0;
    S.v.forEach(function (x) { if (x[2]) done++; });
    if (HAS_QUIZ && S.q === 1) done++;
    var pct = total ? Math.round(done / total * 100) : 0;
    $("pctNum").textContent = pct + "%";
    $("pctBar").style.width = pct + "%";
    $("tocLabel").textContent = "Mục lục · " + done + "/" + total + " phần";
  }

  function renderToc() {
    var h = "";
    VIDEOS.forEach(function (v, i) {
      var done = S.v[i][2] === 1, open = unlocked(i);
      var cls = (view === i ? "active " : "") + (done && !REF ? "done " : "") + (!open ? "locked" : "");
      var nch = (v.chapters || []).length;
      h += '<li class="' + cls + '"><button data-i="' + i + '"' + (open ? "" : " disabled") + '>' +
        '<span class="ic">' + (done && !REF ? "✓" : (open ? i + 1 : "🔒")) + "</span>" +
        "<span>" + esc(v.title) + '<span class="meta">' + (v.duration ? fmt(v.duration) : "Video") + (nch ? " · " + nch + " chương" : "") + "</span></span></button></li>";
    });
    if (HAS_QUIZ) {
      var qOpen = allVideosDone();
      var qcls = "quiz " + (view === "quiz" ? "active " : "") + (S.q === 1 ? "done " : "") + (!qOpen ? "locked" : "");
      var meta = S.q === 1 ? "Đã đạt · " + S.s + " điểm" : S.q === 2 ? "Đã hết lượt" : N_Q + " câu · đạt từ " + SET.passScore + "%";
      h += '<li class="' + qcls + '"><button data-i="quiz"' + (qOpen ? "" : " disabled") + '>' +
        '<span class="ic">' + (S.q === 1 ? "✓" : (qOpen ? "?" : "🔒")) + "</span>" +
        '<span>Bài kiểm tra cuối khóa<span class="meta">' + meta + "</span></span></button></li>";
    }
    $("tocList").innerHTML = h;
    // Học viên được L&OD đăng ký lại (dữ liệu cũ bị xóa) nhập mã thi lại ở đây, khỏi xem lại video
    var rl = $("retakeLink");
    if (canRetake() && S.q === 0 && !allVideosDone()) {
      if (!rl) {
        rl = document.createElement("button"); rl.id = "retakeLink"; rl.className = "retake-link";
        rl.textContent = "Đã có mã thi lại? Nhập tại đây";
        rl.onclick = function () { $("toc").classList.remove("open"); openRetakeDialog(); };
        $("tocList").parentNode.appendChild(rl);
      }
    } else if (rl) rl.parentNode.removeChild(rl);
    Array.prototype.forEach.call($("tocList").querySelectorAll("button"), function (b) {
      b.onclick = function () { var t = b.getAttribute("data-i"); go(t === "quiz" ? "quiz" : parseInt(t, 10)); $("toc").classList.remove("open"); };
    });
    renderProgress();
  }

  function go(target) {
    if (S.w && view === "quiz" && target !== "quiz") {
      // Rời bài thi để xem video (trong khóa học) thì bỏ lượt này; đóng cửa sổ thì làm tiếp được
      if (!confirm("Bạn đang làm bài. Rời đi bây giờ sẽ mất lượt này. Vẫn rời đi?")) return;
      stopTimer();
      abandonAttempt();
    }
    if (vid) { if (typeof view === "number") S.v[view][1] = vid.currentTime; vid.pause(); vid.removeAttribute("src"); vid.load(); vid = null; }
    closeDocView();
    document.querySelector(".layout").classList.remove("doc-open");
    $("main").classList.remove("noselect");
    $("main").onchange = null;   // bỏ hàm lưu đáp án của bài thi (trang mới có thể có ô nhập, như mã thi lại)
    view = target;
    save(true);
    renderToc();
    if (view === "quiz") renderQuiz(); else renderVideo(view);
    window.scrollTo(0, 0);
  }

  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove("show"); }, 2800);
  }

  // ---------------------------------------------------------------- video
  function renderVideo(i) {
    var v = VIDEOS[i], st = S.v[i];
    var pops = POPUPS.filter(function (p) { return p.video === i; }).sort(function (a, b) { return a.time - b.time; });
    var speedOpts = SPEEDS.map(function (s) { return '<option value="' + s + '"' + (s === curRate ? " selected" : "") + ">" + s + "x</option>"; }).join("");
    var last = i === VIDEOS.length - 1;
    var nextLabel = !last ? "Bài tiếp theo →" : (HAS_QUIZ ? "Làm bài kiểm tra →" : "Hoàn thành");
    var showNext = !(REF && last);   // Tham khảo: bài cuối không cần nút "Hoàn thành"
    var nextOpen = REF || st[2];

    var docs = v.docs || [];
    var chaps = v.chapters || [];
    $("main").innerHTML =
      "<h2>" + esc(v.title) + "</h2>" +
      '<div class="sub">Bài ' + (i + 1) + "/" + VIDEOS.length + (pops.length ? " · " + pops.length + " câu hỏi giữa bài" : "") +
        (chaps.length ? " · " + chaps.length + " chương" : "") + "</div>" +
      '<div class="lesson" id="lesson"><div class="lesson-video">' +
      '<div class="vwrap"><video id="vid" playsinline preload="metadata" controls controlsList="nodownload noplaybackrate" disablePictureInPicture src="' + esc(v.src) + '"></video>' +
      '<div class="overlay" id="pop"></div></div>' +
      '<div class="vbar"><span class="watch" id="watch"></span>' +
      '<label>Tốc độ <select id="speed">' + speedOpts + "</select></label></div>" +
      (chaps.length ? '<div class="chapters"><h3>Chương trong bài này (' + chaps.length + ')</h3><ol id="chapList">' +
        chaps.map(function (c, k) { return '<li><button data-k="' + k + '"><span class="ct">' + fmt(c.time) + "</span><span>" + esc(c.title) + "</span></button></li>"; }).join("") +
        "</ol></div>" : "") +
      '<div class="next-row">' + (docs.length ? '<button class="btn" id="docBtn">📄 Tài liệu' + (docs.length > 1 ? " (" + docs.length + ")" : "") + "</button>" : "") +
      (showNext ? '<button class="btn primary" id="nextBtn"' + (nextOpen ? "" : " disabled") + ">" + nextLabel + "</button>" : "") + "</div>" +
      '</div><aside class="doc" id="doc" hidden></aside></div>';
    if (docs.length) {
      $("docBtn").onclick = function () { if (docView) closeDoc(); else openDoc(docs, 0); };
      if (docOpen) openDoc(docs, 0);
    }

    vid = $("vid");
    popupOpen = false;     // pop-up của bài trước (nếu đang mở dở) không còn
    // Chỉ xử lý sự kiện của video đang hiện: video cũ vẫn bắn pause/ratechange sau khi đã rời bài
    function on(ev, fn) { var el = vid; el.addEventListener(ev, function () { if (vid === el) fn(); }); }
    var maxW = st[0], seekGuard = false;

    function updateWatch() {
      updateChapters();
      if (REF) {
        var d = vid && isFinite(vid.duration) ? vid.duration : v.duration || 0;
        $("watch").innerHTML = d ? "Thời lượng <b>" + fmt(d) + "</b>" : "";
        return;
      }
      var passed = pops.filter(function (p) { return S.p.indexOf(p.id) >= 0; }).length;
      var dur = vid && isFinite(vid.duration) ? vid.duration : v.duration || 0;
      $("watch").innerHTML = (st[2] ? "<b>✓ Đã hoàn thành</b>" : "Đã xem tới <b>" + fmt(maxW) + "</b>" + (dur ? " / " + fmt(dur) : "")) +
        (pops.length ? " · Câu hỏi: <b>" + passed + "/" + pops.length + "</b>" : "");
    }

    // Chương: tô chương đang phát; khóa Bắt buộc làm mờ chương chưa xem tới
    var chapBtns = chaps.length ? $("chapList").querySelectorAll("button") : [];
    function chapterLocked(k) { return !REF && chaps[k].time > maxW + 0.75; }
    function updateChapters() {
      if (!chaps.length || !vid) return;
      var t = vid.currentTime, cur = -1;
      for (var k = 0; k < chaps.length; k++) if (chaps[k].time <= t + 0.25) cur = k;
      Array.prototype.forEach.call(chapBtns, function (b, k) {
        b.classList.toggle("now", k === cur);
        b.classList.toggle("locked", chapterLocked(k));
        b.setAttribute("aria-current", k === cur ? "true" : "false");
      });
    }
    Array.prototype.forEach.call(chapBtns, function (b, k) {
      b.onclick = function () {
        if (popupOpen) { toast("Hãy trả lời câu hỏi trước"); return; }
        if (chapterLocked(k)) { toast("Bạn chỉ có thể tua lại phần đã xem"); return; }
        vid.currentTime = chaps[k].time;
        updateChapters();
        var pr = vid.play(); if (pr && pr.catch) pr.catch(function () {});
      };
    });
    updateWatch();

    $("speed").onchange = function () { curRate = parseFloat(this.value); vid.playbackRate = curRate; };

    on("loadedmetadata", function () {
      vid.playbackRate = curRate;
      if (!v.duration) v.duration = vid.duration;
      if (st[2]) maxW = Math.max(maxW, vid.duration);
      var resume = Math.min(st[1], maxW);
      if (resume > 1 && resume < vid.duration - 2) { seekGuard = true; vid.currentTime = resume; }
      updateWatch();
    });
    on("ratechange", function () {
      if (vid.playbackRate > SET.maxSpeed) { vid.playbackRate = SET.maxSpeed; toast("Tốc độ tối đa là " + SET.maxSpeed + "x"); }
    });
    on("seeking", function () {
      if (seekGuard || REF) return;
      if (vid.currentTime > maxW + 0.75) {
        seekGuard = true;
        vid.currentTime = maxW;
        toast("Bạn chỉ có thể tua lại phần đã xem");
      }
    });
    on("seeked", function () { seekGuard = false; updateChapters(); });
    on("play", function () { if (popupOpen) vid.pause(); });
    on("timeupdate", function () {
      if (seekGuard || popupOpen) return;
      var t = vid.currentTime;
      if (t > maxW && (REF || t - maxW < 3)) maxW = t;
      st[0] = Math.max(st[0], maxW); st[1] = t;
      // pop-up chưa trả lời đúng gần nhất trong video này
      for (var k = 0; k < pops.length; k++) {
        var p = pops[k];
        if (S.p.indexOf(p.id) >= 0) continue;
        if (t >= p.time) { showPopup(p); return; }
        break;
      }
      if (!st[2] && isFinite(vid.duration) && maxW >= vid.duration - 0.5) markDone();
      updateWatch();
      save(false);
    });
    on("ended", function () { markDone(); });
    on("pause", function () { st[1] = vid.currentTime; save(true); });

    function markDone() {
      if (st[2]) return;
      var pending = pops.some(function (p) { return S.p.indexOf(p.id) < 0; });
      if (pending) return;
      st[2] = 1; st[0] = Math.max(st[0], vid.duration || st[0]);
      pushStatus(); save(true);
      renderToc(); updateWatch();
      if (REF) return;   // Tham khảo: không có gì để mở khóa
      $("nextBtn").disabled = false;
      toast(i < VIDEOS.length - 1 ? "Hoàn thành bài " + (i + 1) + ". Bài tiếp theo đã mở." : (HAS_QUIZ ? "Bạn đã xem hết video. Bài kiểm tra đã mở." : "Bạn đã hoàn thành khóa học!"));
    }

    function showPopup(p) {
      popupOpen = true;
      vid.pause();
      exitFullscreen();
      var box = $("pop");
      box.innerHTML = '<div class="card"><span class="tag">Câu hỏi nhanh</span><h4>' + esc(p.q) + "</h4>" +
        p.options.map(function (o, oi) { return '<button class="opt" data-o="' + oi + '">' + String.fromCharCode(65 + oi) + ". " + esc(o) + "</button>"; }).join("") +
        '<div id="popFb"></div></div>';
      box.classList.add("show");
      var myVid = vid;
      function resume() {
        // học viên đã sang bài khác trong lúc chờ thì thôi
        if (!popupOpen || vid !== myVid || !box.isConnected) return;
        box.classList.remove("show"); popupOpen = false; vid.play();
      }
      Array.prototype.forEach.call(box.querySelectorAll(".opt"), function (b) {
        b.onclick = function () {
          var fb = $("popFb");
          b.disabled = true;
          if (parseInt(b.getAttribute("data-o"), 10) !== p.answer) {
            // Sai: khóa riêng phương án này, chọn lại tới khi đúng (không phải xem lại video)
            b.classList.add("wrong");
            fb.innerHTML = '<div class="fb no">Chưa đúng, hãy chọn lại.</div>';
            return;
          }
          // Đúng: lưu ngay, không chờ học viên bấm tiếp
          b.classList.add("right");
          Array.prototype.forEach.call(box.querySelectorAll(".opt"), function (x) { x.disabled = true; });
          if (S.p.indexOf(p.id) < 0) S.p.push(p.id);
          save(true); updateWatch();
          if (p.explain) {
            // Có giải thích: để học viên đọc xong rồi tự bấm tiếp
            fb.innerHTML = '<div class="fb ok">Chính xác! ' + esc(p.explain) + '</div><button class="btn teal" id="popGo">Tiếp tục xem ▶</button>';
            $("popGo").onclick = resume;
          } else {
            fb.innerHTML = '<div class="fb ok">Chính xác!</div>';
            setTimeout(resume, 1500);
          }
        };
      });
    }

    if (showNext) $("nextBtn").onclick = function () {
      if (i < VIDEOS.length - 1) go(i + 1);
      else if (HAS_QUIZ) go("quiz");
      else renderCourseDone();
    };
  }

  // ---------------------------------------------------------------- tài liệu PDF
  // Vẽ PDF bằng PDF.js (pdfjs/, chỉ nạp khi mở tài liệu) lên canvas: không có nút tải/in của trình duyệt,
  // chạy giống nhau trên máy tính và điện thoại. Video vẫn chạy khi xem tài liệu.
  var pdfLib = null, docView = null;
  function abs(path) { return new URL(path, location.href).href; }
  function loadPdfLib() {
    if (!pdfLib) pdfLib = import(abs("pdfjs/pdf.min.js")).then(function (m) {
      m.GlobalWorkerOptions.workerSrc = abs("pdfjs/pdf.worker.min.js");
      return m;
    });
    return pdfLib;
  }

  function openDoc(docs, k) {
    closeDocView();
    docOpen = true;
    var box = $("doc"), lesson = $("lesson");
    document.querySelector(".layout").classList.add("doc-open");
    lesson.classList.add("with-doc");
    box.hidden = false;
    box.innerHTML = '<div class="doc-bar">' +
      (docs.length > 1 ? '<select id="docPick">' + docs.map(function (d, j) { return '<option value="' + j + '"' + (j === k ? " selected" : "") + ">" + esc(d.title) + "</option>"; }).join("") + "</select>"
        : '<b class="doc-title">' + esc(docs[k].title) + "</b>") +
      '<span class="doc-page" id="docPage"></span>' +
      '<span class="doc-zoom"><button id="docOut" title="Thu nhỏ">−</button><button id="docIn" title="Phóng to">+</button></span>' +
      '<button class="doc-close" id="docClose" title="Đóng tài liệu">✕</button></div>' +
      '<div class="doc-pages" id="docPages"><p class="doc-msg">Đang mở tài liệu…</p></div>';
    $("docBtn").textContent = "📄 Ẩn tài liệu";
    $("docClose").onclick = closeDoc;
    if ($("docPick")) $("docPick").onchange = function () { openDoc(docs, parseInt(this.value, 10)); };
    box.oncontextmenu = function (e) { e.preventDefault(); };

    var dv = docView = { docs: docs, zoom: 1, pdf: null, pages: [], obs: null, task: null };
    $("docOut").onclick = function () { setZoom(dv, dv.zoom / 1.25); };
    $("docIn").onclick = function () { setZoom(dv, dv.zoom * 1.25); };
    loadPdfLib().then(function (lib) {
      if (docView !== dv) return;
      dv.task = lib.getDocument({ url: abs(docs[k].src), isEvalSupported: false,
        standardFontDataUrl: abs("pdfjs/standard_fonts/"), wasmUrl: abs("pdfjs/wasm/") });
      return dv.task.promise;
    }).then(function (pdf) {
      if (!pdf) return;
      if (docView !== dv) { pdf.destroy(); return; }
      dv.pdf = pdf;
      return pdf.getPage(1).then(function (p1) { layoutPages(dv, p1.getViewport({ scale: 1 })); });
    }).catch(function () {
      if (docView === dv) $("docPages").innerHTML = '<p class="doc-msg">Không mở được tài liệu này. Bạn vẫn học tiếp video bình thường.</p>';
    });
  }

  // Khung trống cho mọi trang (theo kích thước trang 1); chỉ vẽ trang đang ở gần màn hình để đỡ tốn bộ nhớ
  function layoutPages(dv, vp1) {
    var wrap = $("docPages"), n = dv.pdf.numPages;
    wrap.innerHTML = "";
    dv.ratio = vp1.height / vp1.width;
    dv.obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var pg = dv.pages[+e.target.getAttribute("data-p")];
        if (e.isIntersecting) drawPage(dv, pg); else releasePage(pg);
      });
    }, { root: wrap, rootMargin: "150% 0px" });
    for (var j = 0; j < n; j++) {
      var el = document.createElement("div");
      el.className = "doc-sheet"; el.setAttribute("data-p", j);
      wrap.appendChild(el);
      dv.pages.push({ n: j + 1, el: el, ratio: dv.ratio, drawn: 0, job: null });
    }
    sizePages(dv);
    dv.pages.forEach(function (pg) { dv.obs.observe(pg.el); });
    wrap.onscroll = function () { showPageNo(dv); };
    showPageNo(dv);
  }

  function sheetWidth(dv) { return Math.max(120, ($("docPages").clientWidth - 20) * dv.zoom); }
  function sizePages(dv) {
    var w = sheetWidth(dv);
    dv.pages.forEach(function (pg) { pg.el.style.width = w + "px"; pg.el.style.height = Math.round(w * pg.ratio) + "px"; });
  }

  function drawPage(dv, pg) {
    var w = sheetWidth(dv);
    if (pg.drawn === w || pg.job) return;
    pg.job = dv.pdf.getPage(pg.n).then(function (page) {
      if (docView !== dv) return;
      var base = page.getViewport({ scale: 1 });
      pg.ratio = base.height / base.width;
      pg.el.style.height = Math.round(w * pg.ratio) + "px";
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var vp = page.getViewport({ scale: w / base.width * dpr });
      var c = document.createElement("canvas");
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      return page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise.then(function () {
        if (docView !== dv) return;
        pg.el.innerHTML = ""; pg.el.appendChild(c); pg.drawn = w;
      });
    }).catch(function () {}).then(function () { pg.job = null; });
  }
  function releasePage(pg) { if (pg && pg.drawn && !pg.job) { pg.el.innerHTML = ""; pg.drawn = 0; } }

  function setZoom(dv, z) {
    var wrap = $("docPages"), at = wrap.scrollTop / Math.max(1, wrap.scrollHeight);
    dv.zoom = Math.min(3, Math.max(0.5, z));
    if (!dv.pdf) return;
    sizePages(dv);
    wrap.scrollTop = at * wrap.scrollHeight;
    dv.pages.forEach(function (pg) { if (pg.drawn) { pg.drawn = -1; drawPage(dv, pg); } });
  }

  function showPageNo(dv) {
    var wrap = $("docPages"), mid = wrap.scrollTop + wrap.clientHeight / 3, cur = 1;
    dv.pages.forEach(function (pg) { if (pg.el.offsetTop <= mid) cur = pg.n; });
    if (wrap.scrollTop > 0 && wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 2) cur = dv.pages.length; // cuộn hết: trang cuối
    $("docPage").textContent = "Trang " + cur + "/" + dv.pages.length;
  }

  function closeDocView() {
    var dv = docView;
    docView = null;
    if (!dv) return;
    if (dv.obs) dv.obs.disconnect();
    if (dv.task) dv.task.destroy();
  }
  function closeDoc() {
    closeDocView();
    docOpen = false;
    document.querySelector(".layout").classList.remove("doc-open");
    if ($("lesson")) $("lesson").classList.remove("with-doc");
    if ($("doc")) { $("doc").hidden = true; $("doc").innerHTML = ""; }
    if ($("docBtn")) $("docBtn").textContent = "📄 Tài liệu" + (vidDocs() > 1 ? " (" + vidDocs() + ")" : "");
  }
  function vidDocs() { return typeof view === "number" && VIDEOS[view] && VIDEOS[view].docs ? VIDEOS[view].docs.length : 0; }

  var resizeT = null;
  window.addEventListener("resize", function () {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () { if (docView && docView.pdf) setZoom(docView, docView.zoom); }, 200);
  });

  function exitFullscreen() {
    try {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
      if (vid && vid.webkitDisplayingFullscreen && vid.webkitExitFullscreen) vid.webkitExitFullscreen();
    } catch (e) {}
  }

  // Rời trang / chuyển tab -> dừng video
  // (khóa Tham khảo: không dừng, học viên có thể vừa xem vừa làm theo trên phần mềm khác)
  document.addEventListener("visibilitychange", function () {
    if (REF) return;
    if (document.hidden && vid && !vid.paused) { vid.pause(); toast("Video đã tạm dừng vì bạn rời khỏi trang"); }
  });

  function renderCourseDone() {
    $("main").innerHTML = '<div class="result"><div class="big ok">✓</div><h2>Bạn đã hoàn thành khóa học</h2>' +
      '<p class="sub">Kết quả đã được ghi nhận. Bạn có thể đóng cửa sổ này.</p></div>';
  }

  // ---------------------------------------------------------------- bài kiểm tra
  function abandonAttempt() {
    S.w = null;
    if (S.a >= SET.maxAttempts) S.q = 2;
    pushStatus(); save(true);
  }

  function renderQuiz() {
    if (S.q === 0 && S.w) {
      if (S.w.n === quizSig()) return runQuiz(true);
      abandonAttempt();   // đề đã đổi (gói mới) -> không làm tiếp được, lượt đó tính đã dùng
    }
    var left = Math.max(0, SET.maxAttempts - S.a);
    var head = "<h2>Bài kiểm tra cuối khóa</h2>";

    if (S.q === 1) {
      $("main").innerHTML = head + '<div class="result"><div class="big ok">' + S.s + '</div><p><b>Bạn đã ĐẠT bài kiểm tra.</b></p>' +
        '<p class="sub">Khóa học đã hoàn thành. Giấy chứng nhận sẽ có trên Workday.</p></div>';
      return;
    }
    if (S.q === 2) {
      $("main").innerHTML = head + '<div class="result"><div class="big no">' + Math.max(0, S.s) + '</div>' +
        "<p><b>Bạn đã dùng hết " + SET.maxAttempts + " lượt làm bài.</b></p></div>" +
        lockedBox();
      bindRetake();
      return;
    }

    $("main").innerHTML = head +
      '<div class="sub">Hoàn thành bài kiểm tra để kết thúc khóa học.</div>' +
      '<div class="info">' +
      "<div><small>Số câu hỏi</small><b>" + N_Q + "</b></div>" +
      "<div><small>Thời gian</small><b>" + (SET.timeLimitMinutes ? SET.timeLimitMinutes + " phút" : "Không giới hạn") + "</b></div>" +
      "<div><small>Điểm đạt</small><b>" + SET.passScore + "%</b></div>" +
      "<div><small>Lượt còn lại</small><b>" + left + "/" + SET.maxAttempts + "</b></div></div>" +
      (S.s >= 0 ? '<p class="sub">Điểm cao nhất của bạn: <b>' + S.s + "</b></p>" : "") +
      '<div class="note">Lượt làm bài được tính ngay khi bạn bấm <b>Bắt đầu</b>. Bài làm được lưu sau mỗi câu: lỡ đóng cửa sổ hoặc mất mạng thì mở lại khóa học để làm tiếp' +
      (SET.timeLimitMinutes ? " (đồng hồ vẫn chạy trong lúc bạn rời đi)" : "") + ". Rời bài kiểm tra để xem lại video sẽ mất lượt đó.</div>" +
      '<div class="next-row"><button class="btn primary" id="startQuiz">Bắt đầu làm bài (lượt ' + (S.a + 1) + "/" + SET.maxAttempts + ")</button></div>";
    $("startQuiz").onclick = startQuiz;
  }

  function quizSig() { return N_Q + "/" + QUIZ.length; }

  function startQuiz() {
    S.a++;
    S.w = { r: Math.floor(Math.random() * 2147483647), n: quizSig(), k: "", c: 0,
            d: SET.timeLimitMinutes ? Date.now() + SET.timeLimitMinutes * 60000 : 0 };
    save(true);
    runQuiz(false);
  }

  function runQuiz(resumed) {
    var W = S.w, rnd = seeded(W.r);
    var picked = shuffle(QUIZ, rnd).slice(0, N_Q).map(function (q) {
      var order = shuffle(q.options.map(function (_, i) { return i; }), rnd);
      return { q: q.q, options: order.map(function (i) { return q.options[i]; }), answer: order.indexOf(q.answer), explain: q.explain };
    });

    // Mỗi màn 1 câu: các câu đều nằm trong trang, chỉ hiện câu đang làm (cur).
    // Chỉ nộp được khi đã trả lời hết; hết giờ thì tự nộp (câu bỏ trống tính sai).
    // Bài dài (trên 20 câu): dãy ô số thu gọn, bấm "Danh sách câu" mới mở.
    var cur = 0, LONG = N_Q > 20;
    var h = '<h2>Bài kiểm tra cuối khóa</h2><div class="timer"><span>Lượt ' + S.a + "/" + SET.maxAttempts + " · " + N_Q + ' câu</span>' +
      (SET.timeLimitMinutes ? '<span>Còn lại: <b id="clock"></b></span>' : '<span id="answered"></span>') + "</div>";
    h += '<div class="qmap" id="qMap"' + (LONG ? " hidden" : "") + ">";
    picked.forEach(function (_, qi) { h += '<button type="button" data-q="' + qi + '" aria-label="Câu ' + (qi + 1) + '">' + (qi + 1) + "</button>"; });
    h += '</div><div class="qpos"><span id="qPos"></span>' +
      (LONG ? '<button type="button" class="linkbtn" id="qMapBtn" aria-expanded="false">Danh sách câu ▾</button>' : "") + "</div>";
    picked.forEach(function (q, qi) {
      h += '<div class="qitem" id="q' + qi + '"' + (qi ? " hidden" : "") + "><p>" + (qi + 1) + ". " + esc(q.q) + "</p>";
      q.options.forEach(function (o, oi) {
        h += '<label><input type="radio" name="q' + qi + '" value="' + oi + '"><span>' + String.fromCharCode(65 + oi) + ". " + esc(o) + "</span></label>";
      });
      h += "</div>";
    });
    h += '<div class="qnav"><button class="btn" id="qPrev">← Câu trước</button><button class="btn" id="qNext">Câu sau →</button></div>' +
      '<div class="qsubmit"><span><span id="qLeft"></span> <button type="button" class="linkbtn" id="qTodo">Tới câu chưa làm</button></span>' +
      '<button class="btn primary" id="submitQuiz" disabled>Nộp bài</button></div>';
    $("main").innerHTML = h;
    $("main").classList.add("noselect");

    function isAnswered(qi) { return !!$("main").querySelector("input[name=q" + qi + "]:checked"); }
    function show(qi) {
      cur = qi;
      picked.forEach(function (_, k) { $("q" + k).hidden = k !== qi; });
      refresh();
      if (W.c !== qi) { W.c = qi; save(false); }
    }
    function refresh() {
      var left = [];
      picked.forEach(function (_, k) { if (!isAnswered(k)) left.push(k + 1); });
      Array.prototype.forEach.call($("qMap").children, function (b, k) {
        b.className = (isAnswered(k) ? "done " : "") + (k === cur ? "cur" : "");
      });
      $("qPos").textContent = "Câu " + (cur + 1) + "/" + N_Q + (LONG ? " · Đã trả lời " + (N_Q - left.length) + "/" + N_Q : "");
      $("qPrev").disabled = cur === 0;
      $("qNext").disabled = cur === N_Q - 1;
      var a = $("answered"); if (a) a.textContent = "Đã trả lời: " + (N_Q - left.length) + "/" + N_Q;
      $("submitQuiz").disabled = left.length > 0;
      $("qLeft").textContent = !left.length ? "Bạn đã trả lời hết " + N_Q + " câu." :
        "Trả lời hết các câu để nộp bài. Còn " + left.length + " câu" + (left.length <= 10 ? ": " + left.join(", ") : " chưa trả lời") + ".";
      $("qTodo").hidden = !left.length || (left.length === 1 && left[0] === cur + 1);   // chỉ còn câu đang xem
    }
    // Lưu đáp án ngay mỗi lần chọn: lỡ đóng cửa sổ thì mở lại làm tiếp
    $("main").onchange = function () {
      W.k = picked.map(function (_, k) { var el = $("main").querySelector("input[name=q" + k + "]:checked"); return el ? el.value : "-"; }).join("");
      save(true);
      refresh();
    };
    $("qTodo").onclick = function () {
      for (var k = 0; k < N_Q; k++) if (k !== cur && !isAnswered(k)) return show(k);   // câu chưa làm đầu tiên
    };
    if (LONG) $("qMapBtn").onclick = function () {
      var open = $("qMap").hidden;
      $("qMap").hidden = !open;
      $("qMapBtn").textContent = open ? "Ẩn danh sách câu ▴" : "Danh sách câu ▾";
      $("qMapBtn").setAttribute("aria-expanded", String(open));
    };
    $("qPrev").onclick = function () { if (cur > 0) show(cur - 1); };
    $("qNext").onclick = function () { if (cur < N_Q - 1) show(cur + 1); };
    Array.prototype.forEach.call($("qMap").children, function (b) {
      b.onclick = function () { show(parseInt(b.getAttribute("data-q"), 10)); };
    });
    // Làm tiếp lượt dở: chọn lại các đáp án đã lưu, mở đúng câu đang xem
    for (var k = 0; k < N_Q; k++) {
      var ch = W.k.charAt(k), el = ch && ch !== "-" && $("main").querySelector("input[name=q" + k + "][value='" + ch + "']");
      if (el) el.checked = true;
    }
    show(W.c >= 0 && W.c < N_Q ? W.c : 0);
    if (resumed) toast("Đang làm tiếp lượt " + S.a + "/" + SET.maxAttempts + ". Các câu đã trả lời vẫn được giữ.");

    $("submitQuiz").onclick = function () {
      if ($("submitQuiz").disabled) return;
      stopTimer(); grade(picked);
    };
    // Đặt đồng hồ sau cùng: mở lại khi đã quá hạn thì tick() nộp bài ngay, thay luôn nội dung trang
    if (W.d) {
      var deadline = W.d;
      var tick = function () {
        var ms = deadline - Date.now(), c = $("clock");
        if (!c) return;
        c.textContent = fmt(ms / 1000); c.className = ms < 60000 ? "low" : "";
        if (ms <= 0) { stopTimer(); toast("Hết giờ, bài đã được nộp tự động"); grade(picked); }
      };
      quizTimer = setInterval(tick, 500); tick();
    } else { quizTimer = true; }
  }

  function stopTimer() { if (quizTimer && quizTimer !== true) clearInterval(quizTimer); quizTimer = null; }

  function grade(picked) {
    var right = 0;
    picked.forEach(function (q, qi) {
      var el = document.querySelector("input[name=q" + qi + "]:checked");
      q.pick = el ? parseInt(el.value, 10) : -1;
      if (q.pick === q.answer) right++;
    });
    var score = N_Q ? Math.round(right / N_Q * 100) : 0;
    var passed = score >= SET.passScore;
    S.s = Math.max(S.s, score);
    S.w = null;
    if (passed) { S.q = 1; S.s = Math.max(S.s, score); }
    else if (S.a >= SET.maxAttempts) S.q = 2;
    pushStatus(); save(true);
    renderToc();

    var left = SET.maxAttempts - S.a;
    var h = '<h2>Kết quả bài kiểm tra</h2><div class="result"><div class="big ' + (passed ? "ok" : "no") + '">' + score + "</div>" +
      "<p><b>" + right + "/" + N_Q + " câu đúng · " + (passed ? "ĐẠT" : "CHƯA ĐẠT") + "</b></p>" +
      '<p class="sub">' + (passed ? "Chúc mừng! Khóa học đã hoàn thành. Giấy chứng nhận sẽ có trên Workday." :
        left > 0 ? "Điểm đạt là " + SET.passScore + "%. Bạn còn " + left + " lượt làm bài." : "Bạn đã dùng hết " + SET.maxAttempts + " lượt làm bài.") + "</p></div>";
    if (!passed && left <= 0) h += lockedBox();

    if (SET.showAnswers) {
      h += '<h3 style="color:var(--navy);margin-top:22px">Xem lại bài làm</h3>';
      picked.forEach(function (q, qi) {
        var ok = q.pick === q.answer;
        h += '<div class="qitem ' + (ok ? "r" : "w") + '"><p>' + (qi + 1) + ". " + esc(q.q) + "</p>" +
          '<div class="ans">' + (ok ? "✓ Đúng" : "✗ Bạn chọn: " + (q.pick >= 0 ? esc(q.options[q.pick]) : "(bỏ trống)")) +
          "<br>Đáp án đúng: <b>" + esc(q.options[q.answer]) + "</b>" + (q.explain ? "<br>" + esc(q.explain) : "") + "</div></div>";
      });
    }
    // Khóa chỉ có bài kiểm tra (không video): không có nút Xem lại video
    if (!passed && left > 0) h += '<div class="next-row">' + (VIDEOS.length ? '<button class="btn" id="rewatch">Xem lại video</button>' : "") +
      '<button class="btn primary" id="retry">Làm lại</button></div>';
    $("main").classList.remove("noselect");
    $("main").onchange = null;   // trang kết quả có ô nhập mã thi lại: không chạy hàm lưu đáp án nữa
    $("main").innerHTML = h;
    window.scrollTo(0, 0);
    if ($("retry")) $("retry").onclick = function () { renderQuiz(); };
    if ($("rewatch")) $("rewatch").onclick = function () { go(0); };
    if ($("rtGo")) bindRetake();
  }

  // ---------------------------------------------------------------- mã thi lại
  // Hết lượt: học viên chụp màn hình (mã nhân viên + mã khóa) gửi L&OD, L&OD tạo mã trên Builder (ma-thi-lai.html).
  // Mã đúng -> tính như đã xem hết video (kể cả khi L&OD đăng ký lại, dữ liệu cũ bị xóa) và được lại đủ lượt.
  function canRetake() { return HAS_QUIZ && !!STUDENT && !!window.RETAKE; }

  // Hết lượt: 1 khung có đủ câu liên hệ + nhắc chụp màn hình + 2 mã, để 1 tấm ảnh chụp là L&OD có đủ thông tin
  function lockedBox() {
    return '<div class="contact" id="lockedBox"><p>' + esc(SET.contact) + "</p>" +
      '<p class="shot">📸 Vui lòng chụp màn hình này và gửi cho L&amp;OD để được cấp mã thi lại.</p>' +
      '<div class="retake-ids"><span>Mã nhân viên: <b id="rtStudent">' + esc(STUDENT || "(không đọc được)") + "</b></span>" +
      '<span>Mã khóa: <b id="rtCourse">' + esc(C.id) + "</b></span></div></div>" + retakeForm();
  }

  // Ô nhập mã thi lại (màn hết lượt và hộp nhập mã ở mục lục)
  function retakeForm() {
    if (!canRetake()) return "";
    return '<div class="retake"><label for="rtCode">Đã có mã thi lại?</label><div class="retake-row">' +
      '<input id="rtCode" autocomplete="off" spellcheck="false" maxlength="12" placeholder="VD: K7P-3QX">' +
      '<button class="btn primary" id="rtGo">Xác nhận</button></div><div class="retake-msg" id="rtMsg"></div></div>';
  }

  function bindRetake(onDone) {
    var input = $("rtCode");
    if (!input) return;
    function submit() {
      var n = RETAKE.check(input.value, C.id, STUDENT, S.r);
      if (n > 0) { applyRetake(n); if (onDone) onDone(); return; }
      $("rtMsg").textContent = n < 0 ? "Mã này đã được dùng. Liên hệ L&OD để nhận mã mới." :
        "Mã không đúng. Kiểm tra lại hoặc liên hệ L&OD.";
      input.focus(); input.select();
    }
    $("rtGo").onclick = submit;
    input.onkeydown = function (e) { if (e.key === "Enter") submit(); };
  }

  function applyRetake(n) {
    VIDEOS.forEach(function (v, i) { var x = S.v[i]; x[2] = 1; x[0] = Math.max(x[0], v.duration || 0); });
    POPUPS.forEach(function (p) { if (S.p.indexOf(p.id) < 0) S.p.push(p.id); });
    S.a = 0; S.q = 0; S.r = n; S.w = null;
    SCORM.set("cmi.core.lesson_status", "incomplete");
    save(true);
    go("quiz");
    toast("Đã mở lại bài kiểm tra. Bạn có " + SET.maxAttempts + " lượt làm bài.");
  }

  function openRetakeDialog() {
    if (vid && !vid.paused) vid.pause();
    var back = document.createElement("div");
    back.className = "dlg-back"; back.id = "retakeDlg";
    back.innerHTML = '<div class="dlg" role="dialog" aria-label="Nhập mã thi lại"><h3>Nhập mã thi lại</h3>' +
      '<p class="sub">Dùng khi L&amp;OD đã cấp mã thi lại cho bạn. Nhập đúng mã thì vào thẳng bài kiểm tra, không cần xem lại video.</p>' +
      retakeForm() + '<div class="next-row"><button class="btn" id="rtClose">Đóng</button></div></div>';
    document.body.appendChild(back);
    function close() { if (back.parentNode) back.parentNode.removeChild(back); }
    $("rtClose").onclick = close;
    back.onclick = function (e) { if (e.target === back) close(); };
    bindRetake(close);
    $("rtCode").focus();
  }

  // ---------------------------------------------------------------- kết thúc phiên
  var ended = false;
  function finish() {
    if (ended) return; ended = true;
    if (vid) S.v[view][1] = vid.currentTime;
    var s = Math.floor((Date.now() - startedAt) / 1000);
    var hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60;
    SCORM.set("cmi.core.session_time", (hh < 10 ? "000" : hh < 100 ? "00" : "0") + hh + ":" + (mm < 10 ? "0" : "") + mm + ":" + (ss < 10 ? "0" : "") + ss);
    // Tham khảo: đã "completed" nhưng vẫn "suspend" để lần sau mở lại đúng bài, đúng chỗ đang xem
    SCORM.set("cmi.core.exit", !REF && (courseDone() || S.q === 2) ? "" : "suspend");
    save(true);
    SCORM.finish();
  }
  window.addEventListener("pagehide", finish);
  window.addEventListener("beforeunload", finish);

  // Đang làm bài: không bôi đen, không copy, không chuột phải (chỉ làm khó, không chặn được chụp màn hình)
  ["copy", "cut", "contextmenu"].forEach(function (ev) {
    $("main").addEventListener(ev, function (e) { if ($("main").classList.contains("noselect")) e.preventDefault(); });
  });

  // ---------------------------------------------------------------- khởi động
  renderShell();
  renderToc();
  if (view === "quiz") renderQuiz(); else if (VIDEOS.length) renderVideo(view);
  window.__ctd = { S: S, C: C, go: go };
})();
