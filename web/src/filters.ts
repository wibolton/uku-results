import { label } from "./core";
import { STICKY, app, db, esc, nonSenior, parseHash, q, setQuery, wordMatch } from "./core";
"use strict";
/* Shared filter bar, row filters, sorting and DB views. */

/* ---------- shared filters ---------- */
const FILTERS: [string, string, any][] = [
  ["pitch", "Surface", "t.pitch_type"],
  ["season", "Season", "t.season"],
  ["div", "Division", null],
  ["gender", "Gender", "t.gender"],
  ["tier", "Tier", "t.tier"],
  ["type", "Event type", "t.tournament_type"],
];
/* Division = competition and team age in one: club (senior), university, masters, and the junior age groups. */
const DIVISIONS = [
  ["club", "Club", "t.category = 'club' AND COALESCE(t.age_category, 'senior') = 'senior'"],
  ["university", "University", "t.category = 'university'"],
  ["masters", "Masters", "t.age_category = 'masters'"],
  ["U14", "U14", "t.age_category = 'U14'"],
  ["U17", "U17", "t.age_category = 'U17'"],
  ["U20", "U20", "t.age_category = 'U20'"],
];
export function filterSql(query, extra: any[] = []) {
  const where = [...extra], params: any[] = [];
  // season range from the two-ended slider: seasons are "YYYY-YY", so string order is chronological
  if (query.season_from) { where.push("t.season >= ?"); params.push(query.season_from); }
  if (query.season_to) { where.push("t.season <= ?"); params.push(query.season_to); }
  for (const [k, , col] of FILTERS) {
    if (!query[k]) continue;
    if (k === "div") {
      const conds = DIVISIONS.filter(([v]) => query.div.split(",").includes(v)).map((d) => d[2]);
      where.push(conds.length ? `(${conds.join(" OR ")})` : "0");
      continue;
    }
    if (STICKY.includes(k)) {  // multi-select: comma-separated values, any of them
      let vals = query[k].split(",").filter(Boolean);
      if (k === "gender" && vals.includes("open") && !vals.includes("men")) vals.push("men"); // open + men grouped when filtering
      where.push(`${col} IN (${vals.map(() => "?").join(",")})`); params.push(...vals);
    } else { where.push(`${col} = ?`); params.push(query[k]); }
  }
  return { where: where.length ? "WHERE " + where.join(" AND ") : "", params };
}
/* Season links grouped by decade (2020s, 2010s...). The newest decade, or the one holding the current season, starts open; the rest fold away. */
export function seasonPicker(seasons, current?, qs = "") {
  const decade = (s) => Math.floor(parseInt(s, 10) / 10) * 10;
  const groups = new Map<any, any>();
  for (const s of seasons) { const d = decade(s); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(s); }
  const openDecade = current ? decade(current) : Math.max(...groups.keys());
  return `<div class="decades">${[...groups].sort((a, b) => b[0] - a[0]).map(([d, ss]) => `<details${d === openDecade ? " open" : ""}><summary>${d}s <small>${ss.length} season${ss.length === 1 ? "" : "s"}</small></summary>
    <div class="seasons">${ss.map((s) => `<a href="#/season/${encodeURIComponent(s)}${qs}" class="${s === current ? "on" : ""}">${esc(s)}</a>`).join("")}</div></details>`).join("")}</div>`;
}
/* Club type filter (club / university / junior / national, or "everything but national"), shared by Clubs and Stats. */
export function ctypeSql(query, alias) {
  const v = query.ctype || "";
  if (!v) return { sql: "", params: [] };
  return v[0] === "-" ? { sql: `COALESCE(${alias}.club_type, '') != ?`, params: [v.slice(1)] } : { sql: `${alias}.club_type = ?`, params: [v] };
}
export function ctypeSelect(query) {
  const o = (v, text) => `<option value="${v}"${query.ctype === v ? " selected" : ""}>${text}</option>`;
  return `<div><label>National teams</label><select data-k="ctype" class="${query.ctype ? "on" : ""}">${o("", "Included")}${o("-national", "Excluded")}${o("national", "Only")}</select></div>`;
}
/* `within` ({ sql, params }, a condition on tournaments) limits each filter to values that occur for the page's club, team or season;
   a filter with nothing to choose between is left out (unless it is currently set, so it can still be cleared). */
/* Two-ended season slider: thumbs pick the first and last season. Each thumb's change sets season_from / season_to (an end thumb at the extreme clears its limit). */
function seasonSlider(vals, query) {
  const n = vals.length;
  if (n < 2) return "";
  const at = (s, dflt) => (s && vals.indexOf(s) >= 0 ? vals.indexOf(s) : dflt);
  const a = at(query.season_from, 0), b = at(query.season_to, n - 1);
  const data = esc(JSON.stringify(vals));
  return `<div class="season-slider"><label>Seasons</label><div class="season-range" style="--a:${(a / (n - 1)) * 100}%;--b:${(b / (n - 1)) * 100}%"><div class="fill"></div><input type="range" min="0" max="${n - 1}" value="${a}" data-range="season_from" data-vals="${data}" aria-label="First season"><input type="range" min="0" max="${n - 1}" value="${b}" data-range="season_to" data-vals="${data}" aria-label="Last season"></div><div class="season-pick"><select data-pick="season_from" aria-label="From season">${vals.map((v, i) => `<option value="${esc(v)}"${i === a ? " selected" : ""}>${esc(v)}</option>`).join("")}</select><span>to</span><select data-pick="season_to" aria-label="To season">${vals.map((v, i) => `<option value="${esc(v)}"${i === b ? " selected" : ""}>${esc(v)}</option>`).join("")}</select></div></div>`;
}
/* Keeps the thumbs in order while dragging; `moved` is the thumb being dragged, which is the only one that can need pulling back. */
function updateSeasonSlider(moved: HTMLInputElement) {
  const slider = moved.closest(".season-slider")!;
  const [f, t] = slider.querySelectorAll<HTMLInputElement>("input");
  if (+f.value > +t.value) { if (moved === f) f.value = t.value; else t.value = f.value; }
  const vals = JSON.parse(f.dataset.vals!), n = vals.length, a = +f.value, b = +t.value;
  const r = slider.querySelector<HTMLElement>(".season-range")!;
  r.style.setProperty("--a", `${(a / (n - 1)) * 100}%`);
  r.style.setProperty("--b", `${(b / (n - 1)) * 100}%`);
  slider.querySelector<HTMLSelectElement>('[data-pick="season_from"]')!.value = vals[a];
  slider.querySelector<HTMLSelectElement>('[data-pick="season_to"]')!.value = vals[b];
}
export function filterBar(query, { search = false, only, within, extra = "", extraActive = false, seasonRange = false }: { search?: boolean; only?: string[]; within?: any; extra?: string; extraActive?: boolean; seasonRange?: boolean } = {}) {
  let active = extraActive ? 1 : 0;
  let fields = FILTERS.filter(([k]) => !only || only.includes(k)).map(([k, lab, col]) => {
    let vals = k === "div"
      ? DIVISIONS.filter((d) => q(`SELECT 1 FROM tournaments t WHERE ${d[2]}${within ? " AND " + within.sql : ""} LIMIT 1`, within ? within.params : []).length).map((d) => d[0])
      : q(`SELECT DISTINCT ${col.replace("t.", "")} v FROM tournaments WHERE v IS NOT NULL${within ? " AND " + within.sql : ""} ORDER BY v`, within ? within.params : []).map((r) => r.v);
    if (k === "season" && seasonRange) {  // range slider: ascending order, and both limits count as one active filter
      if (query.season_from || query.season_to) active++;
      return seasonSlider(vals, query);
    }
    if (query[k]) active++;
    if (k === "season") vals.reverse();
    if (k === "gender") vals = vals.filter((v) => v !== "men");  // folded into "Open / Men"
    const text = (v) => (k === "gender" && v === "open" ? "Open / Men" : k === "div" ? DIVISIONS.find((d) => d[0] === v)?.[1] || v : label(v));
    if (within && vals.length < 2 && !query[k]) return "";
    if (STICKY.includes(k)) {  // chips: click to toggle, several can be on
      if (k === "pitch") vals = ["indoor", "outdoor", "beach"].filter((v) => vals.includes(v));
      const on = (query[k] || "").split(",").filter(Boolean);
      return `<div><label>${lab}</label><div class="seg">${[["", "All"], ...vals.map((v) => [v, text(v)])].map(([v, t]) => `<button type="button" data-seg="${k}" data-v="${esc(v)}" class="${v ? (on.includes(v) ? "on" : "") : (on.length ? "" : "on")}">${esc(t)}</button>`).join("")}</div></div>`;
    }
    const opts = vals.map((v) => `<option value="${esc(v)}"${query[k] === v ? " selected" : ""}>${esc(text(v))}</option>`).join("");
    return `<div><label>${lab}</label><select data-k="${k}" class="${query[k] ? "on" : ""}"><option value="">All</option>${opts}</select></div>`;
  }).join("");
  const s = search ? `<div><label>Search</label><input type="search" data-k="q" placeholder="Name…" value="${esc(query.q || "")}"></div>` : "";
  const here = "#/" + parseHash().parts.map(encodeURIComponent).join("/");
  fields += extra;
  const clear = Object.keys(query).some((k) => !only || only.includes(k)) ? `<a class="clear" href="${here}?clear=1">Clear filters</a>` : "";
  if (!fields) return `<div class="filters">${s}${clear}</div>`;
  // On phones the filters fold behind a button (CSS shows them all on wider screens); the open state survives page re-renders.
  return `<div class="filters${filtersOpen ? " open" : ""}">${s}<button type="button" class="filter-toggle" aria-expanded="${filtersOpen}">Filters${active ? ` <b>${active}</b>` : ""}</button><div class="filter-fields">${fields}${clear}</div></div>`;
}
/* Long tables get a "Filter rows…" box that hides rows not containing the text, except on pages that already have a filter bar. */
export function addRowFilters() {
  if (app.querySelector(".filters")) return;  // the page already has a filter bar (and maybe its own search box)
  app.querySelectorAll("table").forEach((tb) => {
    const rows = [...tb.tBodies[0]?.rows || []];
    if (rows.length < 8 || tb.classList.contains("xtab") || tb.closest(".tabs") || tb.previousElementSibling?.classList.contains("rowfilter")) return;
    const box = document.createElement("div");
    box.className = "rowfilter";
    box.innerHTML = `<input type="search" placeholder="Filter rows… (${rows.length})" aria-label="Filter rows">`;
    const input = box.firstElementChild as HTMLInputElement;
    input.addEventListener("input", () => {
      const t = input.value.trim().toLowerCase();
      let shown = 0;
      tb.closest(".collapsible")?.classList.toggle("filtering", !!t);
      rows.forEach((r) => { const hit = !t || wordMatch(r.innerText, t); r.hidden = !hit; if (hit) shown++; });
      input.placeholder = `Filter rows… (${t ? shown + " of " : ""}${rows.length})`;
    });
    tb.before(box);
  });
}
/* Click a column title to sort a table by it (again to reverse). Tables that already sort through the URL (their titles are links) and the grid-style cross tables are left alone. */
export function addSorting() {
  const num = (t) => { const m = /^[+\-\u2212]?\s*\d[\d,]*(?:\.\d+)?/.exec(t); return m ? parseFloat(m[0].replace(/[,\s]/g, "").replace("\u2212", "-")) : null; };
  app.querySelectorAll("table").forEach((tb) => {
    const head = tb.tHead?.rows[0], body = tb.tBodies[0];
    if (!head || !body || body.rows.length < 2 || tb.classList.contains("xtab") || head.querySelector("a")) return;
    [...head.cells].forEach((th, ci) => {
      if (!th.textContent.trim()) return;
      th.classList.add("sortable");
      th.addEventListener("click", () => {
        const rows = [...body.rows], vals = new Map(rows.map((r) => [r, (r.cells[ci]?.innerText || "").trim()]));
        const numeric = rows.filter((r) => num(vals.get(r)) != null).length > rows.length / 2;
        const dir = th.dataset.dir === "asc" ? "desc" : th.dataset.dir === "desc" ? "asc" : numeric ? "desc" : "asc";
        const key = (r) => { const v = vals.get(r); return numeric ? (num(v) ?? -Infinity) : v!.toLowerCase(); };
        rows.sort((a, b) => { const x = key(a), y = key(b); const c = numeric ? (x === y ? 0 : x < y ? -1 : 1) : String(x).localeCompare(String(y), undefined, { numeric: true }); return dir === "asc" ? c : -c; });
        rows.forEach((r) => body.appendChild(r));
        if (tb.closest(".latest")) rows.forEach((r, i) => r.classList.toggle("more", i >= 5));  // keep the "show more" cut-off at the top five
        [...head.cells].forEach((c) => { delete c.dataset.dir; c.classList.remove("asc", "desc"); });
        th.dataset.dir = dir; th.classList.add(dir);
      });
    });
  });
}
let refocusSearch = false, filtersOpen = false;
export function bindFilters() {
  app.querySelectorAll(".filter-toggle").forEach((b) => b.addEventListener("click", () => {
    filtersOpen = !filtersOpen;
    app.querySelectorAll(".filters").forEach((f) => f.classList.toggle("open", filtersOpen));
    app.querySelectorAll(".filter-toggle").forEach((t) => t.setAttribute("aria-expanded", String(filtersOpen)));
  }));
  app.querySelectorAll<HTMLInputElement>(".filters [data-k]").forEach((el) => el.addEventListener("change", () => setQuery(el.dataset.k, el.value)));
  app.querySelectorAll<HTMLInputElement>(".season-slider input[data-range]").forEach((el) => {
    el.addEventListener("input", () => updateSeasonSlider(el));
    el.addEventListener("change", () => {
      updateSeasonSlider(el);
      const vals = JSON.parse(el.dataset.vals!), i = +el.value, k = el.dataset.range!;
      const atEnd = k === "season_from" ? i === 0 : i === vals.length - 1;  // an end at the extreme means no limit
      setQuery(k, atEnd ? "" : vals[i]);
    });
  });
  // The dropdowns set the same two limits as the thumbs, for entering an exact season.
  app.querySelectorAll<HTMLSelectElement>(".season-slider select[data-pick]").forEach((sel) => {
    sel.addEventListener("change", () => {
      const k = sel.dataset.pick!;
      const thumb = sel.closest(".season-slider")!.querySelector<HTMLInputElement>(`input[data-range="${k}"]`)!, vals = JSON.parse(thumb.dataset.vals!);
      thumb.value = vals.indexOf(sel.value);
      updateSeasonSlider(thumb);
      const i = +thumb.value, atEnd = k === "season_from" ? i === 0 : i === vals.length - 1;
      setQuery(k, atEnd ? "" : vals[i]);
    });
  });
  // Search boxes apply as you type (after a short pause); the page re-renders, so the cursor is put back afterwards.
  const box = app.querySelector<HTMLInputElement>('.filters input[data-k="q"]');
  if (box) {
    if (refocusSearch) { refocusSearch = false; box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
    let timer;
    box.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { refocusSearch = true; setQuery("q", box.value.trim()); }, 250); });
  }
  app.querySelectorAll<HTMLElement>("[data-seg]").forEach((el) => el.addEventListener("click", () => {
    const k = el.dataset.seg!, v = el.dataset.v;
    if (!v) return setQuery(k, "");
    const cur = (parseHash().query[k] || "").split(",").filter(Boolean);
    setQuery(k, (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).join(","));
  }));
}

/* Temp views: per-team result rows (scored games only), club-level rows, and one champion per tournament. */
export function createViews() {
  const ok = "g.home_score IS NOT NULL AND g.away_score IS NOT NULL AND g.home_team_id IS NOT NULL AND g.away_team_id IS NOT NULL AND g.home_team_id != g.away_team_id";
  db.run(`CREATE TEMP VIEW results AS
    SELECT g.tournament_id, g.stage, g.home_team_id team_id, g.away_team_id opp_id, g.home_score pf, g.away_score pa FROM games g WHERE ${ok}
    UNION ALL
    SELECT g.tournament_id, g.stage, g.away_team_id, g.home_team_id, g.away_score, g.home_score FROM games g WHERE ${ok}`);
  db.run(`CREATE TEMP VIEW club_results AS
    SELECT r.*, t.club_id, o.club_id opp_club_id FROM results r JOIN teams t ON t.id = r.team_id JOIN teams o ON o.id = r.opp_id`);
  db.run(`CREATE TEMP VIEW champions AS
    SELECT s.tournament_id, tm.id team_id, tm.name team, tm.club_id, tm.gender, tm.age_category FROM standings s JOIN teams tm ON tm.id = s.team_id
    WHERE s.rank = 1 AND s.rowid = (SELECT MIN(s2.rowid) FROM standings s2 WHERE s2.tournament_id = s.tournament_id AND s2.rank = 1)`);
}
export const CHAMP_SQL = `(SELECT team FROM champions c WHERE c.tournament_id = t.id) champ, (SELECT club_id FROM champions c WHERE c.tournament_id = t.id) champ_club, (SELECT gender FROM champions c WHERE c.tournament_id = t.id) champ_g, (SELECT age_category FROM champions c WHERE c.tournament_id = t.id) champ_a`;
