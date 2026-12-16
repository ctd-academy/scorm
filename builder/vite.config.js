import { defineConfig } from "vite";

// base "./" để chạy được ở bất kỳ đường dẫn nào (GitHub Pages: /scorm/)
// 3 trang: Builder (index.html), hướng dẫn cho trainer (huong-dan.html), tạo mã thi lại (ma-thi-lai.html)
export default defineConfig({
  base: "./",
  build: { rollupOptions: { input: { main: "index.html", guide: "huong-dan.html", retake: "ma-thi-lai.html" } } },
});
