import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Root is web/: index.html is the entry; web/public/ (the data DB, favicon, robots, sitemap) is copied as-is.
// Relative base so the build works from any path (GitHub Pages project site, local preview, tests).
const web = fileURLToPath(new URL("./web", import.meta.url));
export default defineConfig({
  root: web,
  base: "./",
  build: { outDir: fileURLToPath(new URL("./dist", import.meta.url)), emptyOutDir: true, target: "es2022" },
});
