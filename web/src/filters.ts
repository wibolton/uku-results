import { STICKY, app, cap, clearHref, db, esc, head, label, one, parseHash, q, setQuery, wordMatch } from "./core";
import { hit } from "./search";
import { tournaments } from "./pages/home";
import { club, team } from "./pages/clubs";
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
/* Club type filter (club / university / junior / national, or "everything but national"), shared by Clubs and Stats. */
export function ctypeSql(query, alias) {
  const v = query.ctype || "";
  if (!v) return { sql: "", params: [] };
  return v[0] === "-" ? { sql: `COALESCE(${alias}.club_type, '') != ?`, params: [v.slice(1)] } : { sql: `${alias}.club_type = ?`, params: [v] };
}
export const CTYPE_KEY = ["ctype", (v) => (v === "national" ? "National teams only" : v === "-national" ? "No national teams" : cap(v))];
export function ctypeSelect(query) {
  const o = (v, text) => `<option value="${v}"${query.ctype === v ? " selected" : ""}>${text}</option>`;
  return `<div class="f-sel"><label for="f-ctype">National teams</label><select id="f-ctype" data-k="ctype" class="${query.ctype ? "on" : ""}">${o("", "Included")}${o("-national", "Excluded")}${o("national", "Only")}</select></div>`;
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
/* One labelled dropdown. options: [[value, text], ...]. */
export const filterSelect = (key, lab, options, value) => `<div class="f-sel"><label for="f-${key}">${lab}</label><select id="f-${key}" data-k="${key}" class="${value ? "on" : ""}">${options.map(([v, t]) => `<option value="${esc(v)}"${(value || "") === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
/* The filter bar: search, then chips (surface, division, gender), then dropdowns. `extra` adds page-specific dropdowns; `extraKeys` are their query keys.
   On phones everything but the search folds behind a button, with the active filters listed beside it as removable chips. */
export function filterBar(query, { search = "", only, within, extra = "", extraKeys = [], seasonRange = false }: { search?: string; only?: string[]; within?: { sql: string; params: any[] }; extra?: string; extraKeys?: any[]; seasonRange?: boolean } = {}) {
  const active: any[] = [];  // [query key, text]
  const chips: any[] = [], drops: any[] = [];
  for (const [k, lab, col] of FILTERS.filter(([k]) => !only || only.includes(k))) {
    let vals = k === "div"
      ? DIVISIONS.filter((d) => q(`SELECT 1 FROM tournaments t WHERE ${d[2]}${within ? " AND " + within.sql : ""} LIMIT 1`, within ? within.params : []).length).map((d) => d[0])
      : q(`SELECT DISTINCT ${col.replace("t.", "")} v FROM tournaments WHERE v IS NOT NULL${within ? " AND " + within.sql : ""} ORDER BY v`, within ? within.params : []).map((r) => r.v);
    if (k === "season" && seasonRange) {  // range slider: ascending order, and both limits count as one active filter
      if (query.season_from || query.season_to) active.push(["season_from,season_to", `${query.season_from || vals[0]} to ${query.season_to || vals[vals.length - 1]}`]);
      drops.push(seasonSlider(vals, query));
      continue;
    }
    if (k === "season") vals.reverse();
    if (k === "gender") vals = vals.filter((v) => v !== "men");  // folded into "Open / Men"
    const text = (v) => (k === "gender" && v === "open" ? "Open / Men" : k === "div" ? DIVISIONS.find((d) => d[0] === v)?.[1] || v : label(v));
    if (query[k]) active.push([k, query[k].split(",").map(text).join(", ")]);
    if (within && vals.length < 2 && !query[k]) continue;
    if (STICKY.includes(k)) {  // chips: one at a time (an old link can still carry several)
      if (k === "pitch") vals = ["indoor", "outdoor", "beach"].filter((v) => vals.includes(v));
      if (k === "gender") vals = ["open", "women", "mixed"].filter((v) => vals.includes(v));
      const on = (query[k] || "").split(",").filter(Boolean);
      chips.push(`<div class="f-seg"><label id="f-${k}">${lab}</label><div class="seg" role="group" aria-labelledby="f-${k}">${[["", "All"], ...vals.map((v) => [v, text(v)])].map(([v, t]) => { const sel = v ? on.includes(v) : !on.length; return `<button type="button" data-seg="${k}" data-v="${esc(v)}" class="${sel ? "on" : ""}" aria-pressed="${sel}">${esc(t)}</button>`; }).join("")}</div></div>`);
    } else drops.push(filterSelect(k, lab, [["", "All"], ...vals.map((v) => [v, text(v)])], query[k]));
  }
  extraKeys.forEach(([k, name]) => { if (query[k]) active.push([k, name(query[k])]); });
  const s = search ? `<div class="f-search"><label for="f-q">Search</label><input id="f-q" type="search" data-k="q" placeholder="${esc(search)}" value="${esc(query.q || "")}" autocomplete="off"></div>` : "";
  const fields = chips.join("") + drops.join("") + extra;
  const clear = active.length || query.q ? `<a class="clear" href="${clearHref()}">Clear filters</a>` : "";
  if (!fields) return s ? `<div class="filters">${s}${clear}</div>` : "";
  return `<div class="filters${filtersOpen ? " open" : ""}">${s}<button type="button" class="filter-toggle" aria-expanded="${filtersOpen}">Filters${active.length ? ` <b>${active.length}</b>` : ""}</button>${active.length ? `<div class="active-f">${active.map(([k, t]) => `<button type="button" data-unset="${k}" aria-label="Remove filter: ${esc(t)}">${esc(t)}<i aria-hidden="true">×</i></button>`).join("")}</div>` : ""}<div class="filter-fields">${fields}${clear}</div></div>`;
}
/* The tables one long list is split into (side by side on wide screens, stacked on phones), or just the table itself. */
const columnsOf = (tb: HTMLTableElement) => { const c = tb.closest(".stand-cols"); return c ? [...c.querySelectorAll("table")] : [tb]; };
/* Long tables get a "Find a team" box (named after their main column) that hides rows not containing the text, except on pages that already have a filter bar. */
export function addRowFilters() {
  if (app.querySelector<HTMLElement>(".filters")) return;  // the page already has a filter bar (and maybe its own search box)
  const done = new Set<HTMLTableElement>();
  app.querySelectorAll<HTMLTableElement>("table:not([data-nofilter])").forEach((tb) => {
    if (done.has(tb)) return;
    const tables = columnsOf(tb), whole = tables.length > 1 ? tb.closest(".stand-cols")! : tb;  // a list split into columns gets one box for all of it
    tables.forEach((t) => done.add(t));
    const rows = tables.flatMap((t) => [...t.tBodies[0]?.rows || []]);
    if (rows.length <= 20 || tb.classList.contains("xtab") || tb.closest(".tabs") || whole.previousElementSibling?.classList.contains("rowfilter")) return;
    const box = document.createElement("div");
    box.className = "rowfilter";
    const at = [...rows[0].cells].findIndex((c) => c.classList.contains("main")), what = tb.tHead?.rows[0]?.cells[at]?.textContent?.replace(/[^A-Za-z ]/g, "").trim().toLowerCase();
    const find = what ? `Find a ${what}` : "Find in this list";
    box.innerHTML = `<input type="search" placeholder="${find} (${rows.length})" aria-label="${find}">`;
    const input = box.firstElementChild as HTMLInputElement;
    input.addEventListener("input", () => {
      const t = input.value.trim().toLowerCase();
      let shown = 0;
      tb.closest(".collapsible")?.classList.toggle("filtering", !!t);
      // the cells are matched apart, so a rank and the name after it stay two words
      rows.forEach((r) => { const hit = !t || wordMatch([...r.cells].map((c) => c.textContent).join(" "), t); r.hidden = !hit; if (hit) shown++; });
      input.placeholder = `${find} (${t ? shown + " of " : ""}${rows.length})`;
    });
    whole.before(box);
  });
}
/* Click a column title to sort a table by it (again to reverse). Tables that already sort through the URL (their titles are links) and the grid-style cross tables are left alone. */
export function addSorting() {
  const num = (t) => { const m = /^[+\-\u2212]?\s*\d[\d,]*(?:\.\d+)?/.exec(t); return m ? parseFloat(m[0].replace(/[,\s]/g, "").replace("\u2212", "-")) : null; };
  app.querySelectorAll<HTMLTableElement>("table").forEach((tb) => {
    const head = tb.tHead?.rows[0], body = tb.tBodies[0];
    if (!head || !body || body.rows.length < 2 || tb.classList.contains("xtab") || head.querySelector<HTMLElement>("a")) return;
    [...head.cells].forEach((th, ci) => {
      if (!th.textContent.trim()) return;
      th.classList.add("sortable");
      th.tabIndex = 0;
      th.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); th.click(); } });
      th.addEventListener("click", () => {
        const tables = columnsOf(tb), sizes = tables.map((t) => t.tBodies[0].rows.length);  // a split list sorts as one
        const rows = tables.flatMap((t) => [...t.tBodies[0].rows]), vals = new Map(rows.map((r) => [r, (r.cells[ci]?.innerText || "").trim()]));
        const numeric = rows.filter((r) => num(vals.get(r)) != null).length > rows.length / 2;
        // a column of places or seeds starts from 1 (`data-first`), with unknown ones last
        const first = th.dataset.first || (numeric ? "desc" : "asc");
        const dir = th.dataset.dir === "asc" ? "desc" : th.dataset.dir === "desc" ? "asc" : first;
        const key = (r) => { const v = vals.get(r); return numeric ? (num(v) ?? (th.dataset.first === "asc" ? Infinity : -Infinity)) : v!.toLowerCase(); };
        rows.sort((a, b) => { const x = key(a), y = key(b); const c = numeric ? (x === y ? 0 : x < y ? -1 : 1) : String(x).localeCompare(String(y), undefined, { numeric: true }); return dir === "asc" ? c : -c; });
        let from = 0;
        tables.forEach((t, i) => {
          rows.slice(from, (from += sizes[i])).forEach((r) => t.tBodies[0].appendChild(r));
          [...t.tHead!.rows[0].cells].forEach((c, j) => {
            delete c.dataset.dir; c.removeAttribute("aria-sort"); c.classList.remove("asc", "desc");
            if (j === ci) { c.dataset.dir = dir; c.classList.add(dir); c.setAttribute("aria-sort", dir === "asc" ? "ascending" : "descending"); }
          });
        });
        rows.forEach((r) => { if (r.classList.contains("gap")) r.hidden = ci !== 0; });  // a gap in the seasons only means something in season order
        tb.closest(".pager")?.dispatchEvent(new Event("resort"));  // back to page one of the new order
      });
    });
  });
}
let refocusSearch = false, filtersOpen = false;
export function bindFilters() {
  app.querySelectorAll<HTMLElement>(".filter-toggle").forEach((b) => b.addEventListener("click", () => {
    filtersOpen = !filtersOpen;
    app.querySelectorAll<HTMLElement>(".filters").forEach((f) => f.classList.toggle("open", filtersOpen));
    app.querySelectorAll<HTMLElement>(".filter-toggle").forEach((t) => t.setAttribute("aria-expanded", String(filtersOpen)));
  }));
  app.querySelectorAll<HTMLElement>("[data-unset]").forEach((b) => b.addEventListener("click", () => setQuery(b.dataset.unset, "")));
  app.querySelectorAll<HTMLInputElement | HTMLSelectElement>(".filters [data-k]").forEach((el) => el.addEventListener("change", () => setQuery(el.dataset.k, el.value)));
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
      const slider = sel.closest(".season-slider")!, k = sel.dataset.pick;
      const thumb = slider.querySelector<HTMLInputElement>(`input[data-range="${k}"]`)!, vals = JSON.parse(thumb.dataset.vals!);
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
    let timer: number | undefined;
    box.addEventListener("input", () => { clearTimeout(timer); timer = window.setTimeout(() => { refocusSearch = true; setQuery("q", box.value.trim()); }, 250); });
  }
  app.querySelectorAll<HTMLElement>("[data-seg]").forEach((el) => el.addEventListener("click", () => {
    // One at a time: picking a chip replaces the last one, and picking it again goes back to All.
    const k = el.dataset.seg!, v = el.dataset.v;
    setQuery(k, parseHash().query[k] === v ? "" : v);
  }));
}

/* Temp tables, built once when the database loads: per-team result rows (scored games only), club-level rows, every
   (tournament, team) entry, and one champion per tournament. As views they were rebuilt by every query, which made
   pages that run many queries (club, team) slow to redraw. */
export function createViews() {
  db.run("CREATE INDEX IF NOT EXISTS ix_web_standings_champion ON standings (tournament_id, rank)");
  const ok = "g.home_score IS NOT NULL AND g.away_score IS NOT NULL AND g.home_team_id IS NOT NULL AND g.away_team_id IS NOT NULL AND g.home_team_id != g.away_team_id";
  db.run(`CREATE TEMP TABLE results AS
    SELECT g.tournament_id, g.stage, g.home_team_id team_id, g.away_team_id opp_id, g.home_score pf, g.away_score pa FROM games g WHERE ${ok}
    UNION ALL
    SELECT g.tournament_id, g.stage, g.away_team_id, g.home_team_id, g.away_score, g.home_score FROM games g WHERE ${ok}`);
  // games between clubs: two teams of one club would give it a win and a loss from the same game
  db.run(`CREATE TEMP TABLE club_results AS
    SELECT r.*, t.club_id, o.club_id opp_club_id FROM results r JOIN teams t ON t.id = r.team_id JOIN teams o ON o.id = r.opp_id WHERE t.club_id != o.club_id`);
  db.run(`CREATE TEMP TABLE champions AS
    SELECT s.tournament_id, tm.id team_id, tm.name team, tm.club_id, tm.gender, tm.age_category FROM standings s JOIN teams tm ON tm.id = s.team_id
    WHERE s.rank = 1 AND s.rowid = (SELECT MIN(s2.rowid) FROM standings s2 WHERE s2.tournament_id = s.tournament_id AND s2.rank = 1)`);
  // every (tournament, team) pair that has games or a standing (older events are standings-only)
  db.run("CREATE TEMP TABLE entries AS SELECT tournament_id, team_id FROM results UNION SELECT tournament_id, team_id FROM standings");
  for (const [table, cols] of [["results", "team_id, tournament_id"], ["results", "tournament_id"], ["club_results", "club_id"], ["entries", "team_id"], ["entries", "tournament_id"],
    ["champions", "tournament_id"], ["teams", "club_id"], ["standings", "tournament_id, team_id"], ["standings", "team_id"]]) {
    db.run(`CREATE INDEX IF NOT EXISTS ix_web_${table}_${cols.replace(/\W+/g, "_")} ON ${table} (${cols})`);
  }
}
export const CHAMP_SQL = `(SELECT team FROM champions c WHERE c.tournament_id = t.id) champ, (SELECT club_id FROM champions c WHERE c.tournament_id = t.id) champ_club, (SELECT gender FROM champions c WHERE c.tournament_id = t.id) champ_g, (SELECT age_category FROM champions c WHERE c.tournament_id = t.id) champ_a`;
