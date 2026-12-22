import { stats } from "./pages/stats";
import { setDb } from "./core";
import { tournaments } from "./pages/home";
import { tournament } from "./pages/tournament";
import { club, clubs, team } from "./pages/clubs";
import { h2h } from "./pages/h2h";
import { about } from "./pages/about";
import initSqlJs from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { home } from "./pages/home";
import { seasons } from "./pages/seasons";
import { FILTER_PAGES, STICKY, app, db, esc, loadSticky, parseHash, saveSticky, setUserSet, userSet } from "./core";
import { addRowFilters, addSorting, createViews } from "./filters";
import { chartsInit } from "./charts";
"use strict";
/* Router, DB loading and startup. Must load last. */

/* ---------- router ---------- */
const routes = { "": home, tournaments, tournament, season: seasons, seasons, clubs, club, team, h2h, stats, about };
let lastPath: string | null = null;
/* Tab/history title from the page's own <h1>. */
function setTitle() {
  const h = app.querySelector("h1"), t = h && h.textContent.replace(/\s+/g, " ").trim();
  document.title = t && !/^UK Ultimate results$/i.test(t) ? `${t} · UK Ultimate Results` : "UK Ultimate Results";
}
/* Accessibility: header cells scope their column; first-cell <th> in body rows scope their row. */
function scopeHeaders() {
  app.querySelectorAll("thead th:not([scope])").forEach((th) => th.setAttribute("scope", "col"));
  app.querySelectorAll("tbody th:not([scope])").forEach((th) => th.setAttribute("scope", "row"));
}
function route() {
  if (!db) return;
  const r = parseHash();
  const here = "#/" + r.parts.map(encodeURIComponent).join("/");
  if (r.query.clear) { saveSticky({}); location.replace(here); return; }
  if (FILTER_PAGES.includes(r.parts[0] || "")) {
    const st = loadSticky();
    if (!userSet && !STICKY.some((k) => r.query[k]) && Object.keys(st).length) {
      location.replace(here + "?" + new URLSearchParams({ ...r.query, ...st }).toString()); return;
    }
    if (STICKY.some((k) => r.query[k])) saveSticky(r.query);
  }
  setUserSet(false);
  const samePage = lastPath === here;
  lastPath = here;
  const section = { tournament: "tournaments", season: "seasons", club: "clubs", team: "clubs", h2h: "clubs" }[r.parts[0]] || r.parts[0] || "";
  document.querySelectorAll(".top nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#/" + section));
  if (!samePage) window.scrollTo(0, 0);
  try { (routes[r.parts[0] || ""] || home)(r); setTitle(); scopeHeaders(); addRowFilters(); addSorting(); app.querySelectorAll(".chart-wrap").forEach((w) => { w.scrollLeft = w.scrollWidth; }); }
  catch (e) { console.error(e); app.innerHTML = `<p class="empty">Something went wrong: ${esc((e as Error).message)}</p>`; }
}
/* Top-nav / brand clicks start the destination with clean filters; filters only persist while you stay within a page. */
document.querySelector(".top")!.addEventListener("click", (e) => { if ((e.target as Element).closest("a")) saveSticky({}); });
window.addEventListener("hashchange", route);

/* Fetch the DB with a progress readout. "no-cache" makes the browser revalidate (ETag), so a data update is never served stale. */
async function fetchDb(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = +res.headers.get("Content-Length")! || 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader(), out = new Uint8Array(total);
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (got + value.length > total) return new Uint8Array(await (await fetch(url, { cache: "no-cache" })).arrayBuffer());
    out.set(value, got); got += value.length;
    const el = app.querySelector(".loading"); if (el) el.textContent = `Loading results… ${Math.round((got / total) * 100)}%`;
  }
  return out;
}

(async () => {
  try {
    const [SQL, buf] = await Promise.all([initSqlJs({ locateFile: () => wasmUrl }), fetchDb("data/uku-web.db")]);
    setDb(new SQL.Database(buf));
    createViews();
    chartsInit();
    route();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<p class="empty" role="alert">Couldn't load the results (${esc((e as Error).message)}). This can happen on a slow or blocked connection. <button type="button" onclick="location.reload()">Try again</button></p>`;
  }
})();
