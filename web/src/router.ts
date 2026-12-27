import initSqlJs from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { chartsInit } from "./charts";
import { countPage } from "./count";
import { FILTER_PAGES, STICKY, app, db, emptyState, esc, loadSticky, notFound, parseHash, saveSticky, setDb, setUserSet, userSet } from "./core";
import { noteRecent } from "./search";
import { addRowFilters, addSorting, createViews } from "./filters";
import { createNames } from "./names";
import { showCurrentYear } from "./shared";
import { home, tournaments } from "./pages/home";
import { series } from "./pages/series";
import { tournament } from "./pages/tournament";
import { seasons } from "./pages/seasons";
import { club, clubs, team } from "./pages/clubs";
import { h2h } from "./pages/h2h";
import { stats } from "./pages/stats";
import { about } from "./pages/about";
import { fun } from "./pages/fun";
import { privacy } from "./pages/privacy";
/* Router, DB loading and startup. Imported last, by main.ts. */

/* ---------- router ---------- */
const routes = { "": home, tournaments, tournament, series, season: seasons, seasons, clubs, club, team, h2h, stats, about, fun, privacy };
let lastPath: string | null = null;
/* Tab/history title from the page's own <h1>. */
function setTitle() {
  const h = app.querySelector<HTMLElement>("h1")?.cloneNode(true) as HTMLElement | undefined;
  h?.querySelectorAll(".sect").forEach((n) => n.remove());  // division labels are not part of the name
  const t = h && h.textContent.replace(/\s+/g, " ").trim();
  document.title = t && !/^UK Ultimate results$/i.test(t) ? `${t} · UK Ultimate Results` : "UK Ultimate Results";
}
/* Accessibility: header cells scope their column; first-cell <th> in body rows scope their row. */
function scopeHeaders() {
  app.querySelectorAll<HTMLElement>("thead th:not([scope])").forEach((th) => th.setAttribute("scope", "col"));
  app.querySelectorAll<HTMLElement>("tbody th:not([scope])").forEach((th) => th.setAttribute("scope", "row"));
}
/* Changing a filter redraws the page. Keyboard users keep their place: note which control had focus, and find it again afterwards. */
function focusedControl() {
  const el = document.activeElement;
  if (!el || !app.contains(el)) return null;
  for (const [attr, more] of [["data-seg", "data-v"], ["data-range"], ["data-pick"], ["data-k"]]) {
    if (el.hasAttribute(attr)) return [attr, more].filter(Boolean).map((a) => `[${a}="${CSS.escape(el.getAttribute(a)!)}"]`).join("");
  }
  const th = el.closest<HTMLTableCellElement>("thead th");
  if (th && el.matches("a")) return `thead th:nth-child(${th.cellIndex + 1}) a`;
  return el.matches("[data-unset], .clear") ? ".filter-toggle, [data-seg]" : null;
}
function refocus(selector: string | null) {
  if (!selector || (document.activeElement && app.contains(document.activeElement))) return;  // the search box looks after itself
  [...app.querySelectorAll<HTMLElement>(selector)].find((el) => el.offsetParent)?.focus({ preventScroll: true });
}
/* Which folded groups were open is kept with the history entry, so Back returns to the page as it was left. */
const foldName = (d: HTMLElement) => d.querySelector<HTMLElement>("summary h2, summary h3")?.textContent || "";
app.addEventListener("click", (e) => {
  if (!(e.target as HTMLElement).closest<HTMLElement>(".season-group > summary") || (e.target as HTMLElement).closest<HTMLElement>("a")) return;
  setTimeout(() => history.replaceState({ ...history.state, folds: Object.fromEntries([...app.querySelectorAll<HTMLDetailsElement>(".season-group")].map((d) => [foldName(d), d.open])) }, ""));
});
function restoreFolds() {
  const folds = history.state?.folds;
  if (folds) app.querySelectorAll<HTMLDetailsElement>(".season-group").forEach((d) => { if (foldName(d) in folds) d.open = folds[foldName(d)]; });
}
function route() {
  if (!db) return;
  const r = parseHash();
  const here = "#/" + r.parts.map(encodeURIComponent).join("/");
  if (r.query.clear) {  // wipe the filters, but keep how the page is arranged (clubs or teams, sort order)
    saveSticky({});
    const keep = new URLSearchParams(Object.entries(r.query as Record<string, string>).filter(([k]) => ["by", "sort", "dir"].includes(k))).toString();
    location.replace(here + (keep ? "?" + keep : "")); return;
  }
  if (r.query.season) {  // old single-season links: the season filter is now a range
    const { season, ...rest } = r.query;
    location.replace(here + "?" + new URLSearchParams({ ...rest, season_from: season, season_to: season })); return;
  }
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
  const section = { tournament: "series", tournaments: "series", season: "seasons", club: "clubs", team: "clubs", h2h: "clubs" }[r.parts[0]] || r.parts[0] || "";
  document.querySelectorAll<HTMLElement>(".top nav a, .top-about").forEach((a) => {
    const on = a.getAttribute("href") === "#/" + section;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  if (!samePage) window.scrollTo(0, 0);
  const focused = samePage ? focusedControl() : null;
  try { const page = r.parts[0] || "";
    // own keys only: "#/constructor" is not a page
    (Object.hasOwn(routes, page) ? routes[page] : () => notFound("Page"))(r); restoreFolds(); setTitle(); noteRecent(r.parts); scopeHeaders(); addRowFilters(); addSorting(); app.querySelectorAll<HTMLElement>(".chart-wrap").forEach((w) => { w.scrollLeft = w.scrollWidth; }); showCurrentYear(); refocus(focused); if (!samePage) countPage(here); }
  catch (e) { console.error(e); app.innerHTML = emptyState(`Something went wrong: ${esc((e as Error).message)}`, [["Home", "#/"]]); }
}
/* Top-nav / brand clicks start the destination with clean filters; filters only persist while you stay within a page. */
document.querySelector<HTMLElement>(".top")!.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest<HTMLElement>("a")) saveSticky({}); });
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
    const el = app.querySelector<HTMLElement>(".loading"); if (el) el.style.setProperty("--p", String(got / total));
  }
  return out;
}

(async () => {
  try {
    const [SQL, buf] = await Promise.all([initSqlJs({ locateFile: () => wasmUrl }), fetchDb("data/uku-web.db")]);
    setDb(new SQL.Database(buf));
    createViews();
    createNames();
    chartsInit();
    route();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<p class="empty" role="alert">Couldn't load the results (${esc((e as Error).message)}). This can happen on a slow or blocked connection. <button type="button" onclick="location.reload()">Try again</button></p>`;
  }
})();
