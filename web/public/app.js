/* UK Ultimate Results — static site. Queries a read-only SQLite snapshot in the browser (sql.js). */
"use strict";

let db;
const app = document.getElementById("app");

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const fmt = (n) => (n == null ? "–" : Number(n).toLocaleString("en-GB"));
// every (tournament, team) pair that has games or a standing (older events are standings-only)
const ENTRIES = "(SELECT tournament_id, team_id FROM results UNION SELECT tournament_id, team_id FROM standings)";
const pct = (n) => (n == null || isNaN(n) ? "–" : Math.round(n * 100) + "%");
const label = (v) => (v ? cap(v) : "");
const join2 = (arr) => arr.filter(Boolean).join(" · ");
const gd = (n) => (n == null ? "–" : `<span class="${n > 0 ? "w" : n < 0 ? "l" : ""}">${n > 0 ? "+" : ""}${n}</span>`);
const nonSenior = (a) => (a && a !== "senior" ? (a === a.toUpperCase() ? a : cap(a)) : "");

function q(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}
const one = (sql, p) => q(sql, p)[0] || {};

/* ---------- chart glue (helpers live in charts.js) ---------- */
let SEASONS_ASC;
const allSeasons = () => (SEASONS_ASC ||= q("SELECT season, MIN(year) y FROM tournaments WHERE season IS NOT NULL GROUP BY season ORDER BY y, season").map((r) => r.season));
/* Every season from the earliest to the latest in `list`, so seasons with no data show as gaps. */
const seasonSpan = (list) => {
  const a = allSeasons(), idx = list.map((s) => a.indexOf(s)).filter((i) => i >= 0);
  return idx.length ? a.slice(Math.min(...idx), Math.max(...idx) + 1) : [];
};
const shortSeason = (s) => (s && s.length === 7 ? s.slice(2) : s);
const ordinal = (n) => n + (["th", "st", "nd", "rd"][(n % 100 >> 3) ^ 1 && n % 10 < 4 ? n % 10 : 0]);
const gKey = (g) => (g === "men" ? "open" : g || "other");
const SECTION_COLOURS = [["Open / Men", CC.open], ["Women", CC.women], ["Mixed", CC.mixed]];
const medalLegend = legendHtml([["1st", CC.gold], ["2nd", CC.silver], ["3rd", CC.bronze]]);

/* Section tag shown after every team name: gender, plus age group when not senior (e.g. "Open · U14"). */
const sect = (g, a) => { const t = [g ? (g === "open" ? "Open" : cap(g)) : "", a && a !== "senior" ? (a === a.toUpperCase() ? a : cap(a)) : ""].filter(Boolean).join(" · "); return t ? ` <span class="sect">${esc(t)}</span>` : ""; };
const L = {
  t: (id, name) => `<a href="#/tournament/${id}">${esc(name)}</a>`,
  club: (id, name) => `<a href="#/club/${id}">${esc(name)}</a>`,
  team: (club_id, name, g, a) => (club_id ? `<a href="#/club/${club_id}">${esc(name)}</a>` : esc(name)) + sect(g, a),
  teamPage: (id, name, g, a) => (id ? `<a href="#/team/${id}">${esc(name)}</a>` : esc(name)) + sect(g, a),
  season: (s) => (s ? `<a href="#/season/${encodeURIComponent(s)}">${esc(s)}</a>` : "–"),
};

/* Text search matches from the start of a word, so "men" finds Men / Men's but not Women. */
const WORD_PREFIX = (t) => [`${t}%`, `% ${t}%`, `%-${t}%`, `%(${t}%`, `%/${t}%`];
const wordLike = (col, t) => ({ sql: "(" + WORD_PREFIX(t).map(() => `${col} LIKE ?`).join(" OR ") + ")", params: WORD_PREFIX(t) });
const wordMatch = (text, t) => { const e = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return new RegExp(`(^|[^\\p{L}\\p{N}])${e}`, "iu").test(text); };

function parseHash() {
  const [path, qs] = (location.hash.slice(1) || "/").split("?");
  return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), query: Object.fromEntries(new URLSearchParams(qs || "")) };
}
/* Surface / category / gender / age filters stick as you move between pages; "Clear filters" wipes them. */
const STICKY = ["pitch", "category", "gender", "age"];
const FILTER_PAGES = ["", "tournaments", "season", "seasons", "clubs", "stats"];
const loadSticky = () => { try { return JSON.parse(localStorage.getItem("uku-filters") || "{}"); } catch { return {}; } };
const saveSticky = (query) => { try { localStorage.setItem("uku-filters", JSON.stringify(Object.fromEntries(STICKY.filter((k) => query[k]).map((k) => [k, query[k]])))); } catch {} };
let userSet = false;
function setQuery(key, value) {
  const { parts, query } = parseHash();
  if (value) query[key] = value; else delete query[key];
  saveSticky(query); userSet = true;
  const qs = new URLSearchParams(query).toString();
  location.hash = "/" + parts.map(encodeURIComponent).join("/") + (qs ? "?" + qs : "");
}

/* Full-bleed navy page header. */
function head(kicker, title, meta = "", extra = "") {
  return `<div class="head"><div class="head-in">${kicker ? `<span class="kicker">${esc(kicker)}</span>` : ""}<h1>${title}</h1>${meta ? `<div class="meta">${meta}</div>` : ""}${extra}</div></div>`;
}
const slash = '<i>/</i>';
const join = (arr) => arr.filter(Boolean).join(slash);

/* Where corrections go: the site's GitHub repository. */
const REPORT_URL = "https://github.com/wibolton/uku-results/issues/new?labels=correction&title=Correction%3A+";

/* ---------- shared filters ---------- */
const FILTERS = [
  ["pitch", "Surface", "t.pitch_type"],
  ["season", "Season", "t.season"],
  ["category", "Competition", "t.category"],
  ["gender", "Gender", "t.gender"],
  ["age", "Team age", "t.age_category"],
  ["tier", "Tier", "t.tier"],
  ["type", "Event type", "t.tournament_type"],
];
function filterSql(query, extra = []) {
  const where = [...extra], params = [];
  for (const [k, , col] of FILTERS) {
    if (!query[k]) continue;
    if (STICKY.includes(k)) {  // multi-select: comma-separated values, any of them
      let vals = query[k].split(",").filter(Boolean);
      if (k === "gender" && vals.includes("open") && !vals.includes("men")) vals.push("men"); // open + men grouped when filtering
      where.push(`${col} IN (${vals.map(() => "?").join(",")})`); params.push(...vals);
    } else { where.push(`${col} = ?`); params.push(query[k]); }
  }
  return { where: where.length ? "WHERE " + where.join(" AND ") : "", params };
}
/* Season links grouped by decade (2020s, 2010s...). The newest decade, or the one holding the current season, starts open; the rest fold away. */
function seasonPicker(seasons, current, qs = "") {
  const decade = (s) => Math.floor(parseInt(s, 10) / 10) * 10;
  const groups = new Map();
  for (const s of seasons) { const d = decade(s); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(s); }
  const openDecade = current ? decade(current) : Math.max(...groups.keys());
  return `<div class="decades">${[...groups].sort((a, b) => b[0] - a[0]).map(([d, ss]) => `<details${d === openDecade ? " open" : ""}><summary>${d}s <small>${ss.length} season${ss.length === 1 ? "" : "s"}</small></summary>
    <div class="seasons">${ss.map((s) => `<a href="#/season/${encodeURIComponent(s)}${qs}" class="${s === current ? "on" : ""}">${esc(s)}</a>`).join("")}</div></details>`).join("")}</div>`;
}
/* Club type filter (club / university / junior / national, or "everything but national"), shared by Clubs and Stats. */
function ctypeSql(query, alias) {
  const v = query.ctype || "";
  if (!v) return { sql: "", params: [] };
  return v[0] === "-" ? { sql: `COALESCE(${alias}.club_type, '') != ?`, params: [v.slice(1)] } : { sql: `${alias}.club_type = ?`, params: [v] };
}
function ctypeSelect(query) {
  const o = (v, text) => `<option value="${v}"${query.ctype === v ? " selected" : ""}>${text}</option>`;
  return `<div><label>National teams</label><select data-k="ctype" class="${query.ctype ? "on" : ""}">${o("", "Included")}${o("-national", "Excluded")}${o("national", "Only")}</select></div>`;
}
/* `within` ({ sql, params }, a condition on tournaments) limits each filter to values that occur for the page's club, team or season;
   a filter with nothing to choose between is left out (unless it is currently set, so it can still be cleared). */
function filterBar(query, { search = false, only, within } = {}) {
  const fields = FILTERS.filter(([k]) => !only || only.includes(k)).map(([k, lab, col]) => {
    let vals = q(`SELECT DISTINCT ${col.replace("t.", "")} v FROM tournaments WHERE v IS NOT NULL${within ? " AND " + within.sql : ""} ORDER BY v`, within ? within.params : []).map((r) => r.v);
    if (k === "season") vals.reverse();
    if (k === "gender") vals = vals.filter((v) => v !== "men");  // folded into "Open / Men"
    const text = (v) => (k === "gender" && v === "open" ? "Open / Men" : k === "age" ? nonSenior(v) || "Senior" : label(v));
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
  return `<div class="filters">${s}${fields}${Object.keys(query).some((k) => !only || only.includes(k)) ? `<a class="clear" href="${here}?clear=1">Clear filters</a>` : ""}</div>`;
}
/* Every table with many rows gets a "Filter rows…" box that hides rows not containing the text. */
function addRowFilters() {
  if (app.querySelector('.filters [data-k="q"]')) return;  // the page already has its own search box
  app.querySelectorAll("table").forEach((tb) => {
    const rows = [...tb.tBodies[0]?.rows || []];
    if (rows.length < 8 || tb.classList.contains("xtab") || tb.closest(".tabs") || tb.previousElementSibling?.classList.contains("rowfilter")) return;
    const box = document.createElement("div");
    box.className = "rowfilter";
    box.innerHTML = `<input type="search" placeholder="Filter rows… (${rows.length})" aria-label="Filter rows">`;
    const input = box.firstElementChild;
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
function addSorting() {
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
        const key = (r) => { const v = vals.get(r); return numeric ? (num(v) ?? -Infinity) : v.toLowerCase(); };
        rows.sort((a, b) => { const x = key(a), y = key(b); const c = numeric ? (x === y ? 0 : x < y ? -1 : 1) : String(x).localeCompare(String(y), undefined, { numeric: true }); return dir === "asc" ? c : -c; });
        rows.forEach((r) => body.appendChild(r));
        if (tb.closest(".latest")) rows.forEach((r, i) => r.classList.toggle("more", i >= 5));  // keep the "show more" cut-off at the top five
        [...head.cells].forEach((c) => { delete c.dataset.dir; c.classList.remove("asc", "desc"); });
        th.dataset.dir = dir; th.classList.add(dir);
      });
    });
  });
}
let refocusSearch = false;
function bindFilters() {
  app.querySelectorAll(".filters [data-k]").forEach((el) => el.addEventListener("change", () => setQuery(el.dataset.k, el.value)));
  // Search boxes apply as you type (after a short pause); the page re-renders, so the cursor is put back afterwards.
  const box = app.querySelector('.filters input[data-k="q"]');
  if (box) {
    if (refocusSearch) { refocusSearch = false; box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
    let timer;
    box.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { refocusSearch = true; setQuery("q", box.value.trim()); }, 250); });
  }
  app.querySelectorAll("[data-seg]").forEach((el) => el.addEventListener("click", () => {
    const k = el.dataset.seg, v = el.dataset.v;
    if (!v) return setQuery(k, "");
    const cur = (parseHash().query[k] || "").split(",").filter(Boolean);
    setQuery(k, (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).join(","));
  }));
}

/* Temp views: per-team result rows (scored games only), club-level rows, and one champion per tournament. */
function createViews() {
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
const CHAMP_SQL = `(SELECT team FROM champions c WHERE c.tournament_id = t.id) champ, (SELECT club_id FROM champions c WHERE c.tournament_id = t.id) champ_club, (SELECT gender FROM champions c WHERE c.tournament_id = t.id) champ_g, (SELECT age_category FROM champions c WHERE c.tournament_id = t.id) champ_a`;

/* ---------- tournament table ---------- */
/* Show only the first N table rows (by CSS, so sorting keeps working) with a button to expand. A row-filter search expands it too. */
const COLLAPSE_N = 5;
const collapseOpen = (n) => (n > COLLAPSE_N ? '<div class="collapsible">' : "<div>");
const collapseClose = (n) => (n > COLLAPSE_N ? `<button type="button" class="more-toggle" aria-expanded="false" onclick="const w=this.closest('.collapsible');const o=w.classList.toggle('open');this.setAttribute('aria-expanded',o);this.textContent=o?'Show fewer':'Show all ${n}'">Show all ${n}</button></div>` : "</div>");
function tournamentTable(rows, { showSeason = true, collapseAfter = null } = {}) {
  if (!rows.length) return '<p class="empty">No tournaments match these filters.</p>';
  return `<table class="tourn"><thead><tr><th>Tournament</th>${showSeason ? "<th>Season</th>" : ""}<th>Division</th><th>Champion</th><th class="n">Teams</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr${collapseAfter != null && i >= collapseAfter ? ' class="more"' : ""}><td class="team">${L.t(r.id, r.name)}</td>${showSeason ? `<td>${L.season(r.season)}</td>` : ""}
      <td class="tag">${esc(join2([label(r.category), label(r.gender), nonSenior(r.age_category), r.tier, r.pitch_type]))}</td>
      <td class="team">${r.champ ? L.team(r.champ_club, r.champ, r.champ_g, r.champ_a) : '<span class="dim">–</span>'}</td><td class="n num">${r.n_teams ? fmt(r.n_teams) : '<span class="dim">–</span>'}</td></tr>`).join("")}
    </tbody></table>`;
}
const TCOLS = `t.id, t.name, t.season, t.category, t.gender, t.age_category, t.pitch_type, t.tier, t.n_games,
  COALESCE(NULLIF((SELECT COUNT(*) FROM standings st WHERE st.tournament_id = t.id), 0),
           (SELECT COUNT(*) FROM (SELECT home_team_id x FROM games WHERE tournament_id = t.id UNION SELECT away_team_id FROM games WHERE tournament_id = t.id))) n_teams`;

/* ---------- views ---------- */
const SCOPE = ["category", "gender", "age", "pitch"];
function qhref2(changes) {
  const { parts, query } = parseHash();
  for (const [k, v] of Object.entries(changes)) { if (v) query[k] = v; else delete query[k]; }
  const qs = new URLSearchParams(query).toString();
  return "#/" + parts.map(encodeURIComponent).join("/") + (qs ? "?" + qs : "");
}
function qhref(key, value) {
  const { parts, query } = parseHash();
  if (value) query[key] = value; else delete query[key];
  const qs = new URLSearchParams(query).toString();
  return "#/" + parts.map(encodeURIComponent).join("/") + (qs ? "?" + qs : "");
}

/* Most titles, scoped by the page's filters (category / gender / age group / surface). */
function titlesTable(query, extraWhere = [], extraParams = [], limit = 10) {
  const f = filterSql(query, extraWhere);
  const rows = q(`SELECT c.id, c.name, SUM(s.rank = 1) gold, SUM(s.rank <= 3) podium, COUNT(*) apps
      FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${f.where}
      GROUP BY c.id HAVING gold > 0 ORDER BY gold DESC, podium DESC, apps DESC LIMIT ${limit}`, [...extraParams, ...f.params]);
  if (!rows.length) return '<p class="empty">No titles recorded for these filters.</p>';
  return `<table><thead><tr><th>Club</th><th class="n">1st</th><th class="n">Top 3</th><th class="n">Entries</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="n num">${r.gold}</td><td class="n num">${r.podium}</td><td class="n num dim">${r.apps}</td></tr>`).join("")}</tbody></table>`;
}

/* Medal chart: stacked gold/silver/bronze bars for the clubs with most titles, with the plain table collapsed beneath. */
function titlesBlock(query, extraWhere = [], extraParams = [], limit = 10) {
  const f = filterSql(query, extraWhere);
  const rows = q(`SELECT c.id, c.name, SUM(s.rank = 1) gold, SUM(s.rank = 2) silver, SUM(s.rank = 3) bronze, COUNT(*) apps
      FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${f.where}
      GROUP BY c.id HAVING gold + silver + bronze > 0 ORDER BY gold DESC, silver DESC, bronze DESC, apps DESC LIMIT ${limit}`, [...extraParams, ...f.params]);
  if (!rows.length) return titlesTable(query, extraWhere, extraParams, limit);
  const chart = segmentRows(rows.map((r) => ({
    label: L.club(r.id, r.name),
    parts: [{ n: r.gold, colour: CC.gold }, { n: r.silver, colour: CC.silver }, { n: r.bronze, colour: CC.bronze }],
    text: `${r.gold}–${r.silver}–${r.bronze}`,
    tip: [r.name, `${r.gold} first, ${r.silver} second, ${r.bronze} third`, `${r.apps} entries`],
  })), { tall: true });
  return chart + medalLegend + tableToggle(titlesTable(query, extraWhere, extraParams, limit));
}

/* Club table: win/loss record, win % and goal (point) difference. Sort by win % (default) or GD. */
const med = (n, cls) => `<td class="n num ${n ? "" : "dim"}">${n ? `<span class="${cls}">${n}</span>` : "–"}</td>`;
/* "By season" rows: one per season the club/team has any entry (games or standings), with medals from the standings. */
function seasonRows(whoSql, id, cond, fp, desc) {
  const rows = q(`SELECT t.season, MIN(t.year) y, COUNT(DISTINCT e.tournament_id) events, COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd
      FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id
      LEFT JOIN results r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id
      WHERE ${whoSql} = ? AND t.season IS NOT NULL ${cond} GROUP BY t.season ORDER BY y ${desc ? "DESC" : ""}, t.season ${desc ? "DESC" : ""}`, [id, ...fp]);
  const medals = Object.fromEntries(q(`SELECT t.season, SUM(s.rank = 1) gold, SUM(s.rank = 2) silver, SUM(s.rank = 3) bronze
      FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id WHERE ${whoSql} = ? AND t.season IS NOT NULL ${cond} GROUP BY t.season`, [id, ...fp]).map((m) => [m.season, m]));
  return rows.map((r) => ({ ...r, gold: medals[r.season]?.gold || 0, silver: medals[r.season]?.silver || 0, bronze: medals[r.season]?.bronze || 0 }));
}
/* Win % per season as columns, with first/second/third-place finishes as medal dots underneath. Expects oldest season first. */
function seasonTimeline(rowsAsc) {
  const by = Object.fromEntries(rowsAsc.map((r) => [r.season, r]));
  const items = seasonSpan(rowsAsc.map((r) => r.season)).map((s) => {
    const r = by[s];
    if (!r) return { label: s, short: shortSeason(s), value: null, events: 0, tip: [s, "No entries"] };
    const medals = { g: r.gold, s: r.silver, b: r.bronze };
    const medalTxt = [r.gold && `${r.gold} first`, r.silver && `${r.silver} second`, r.bronze && `${r.bronze} third`].filter(Boolean).join(", ");
    return { label: s, short: shortSeason(s), medals, value: r.g ? (r.w / r.g) * 100 : null, events: r.events, faint: r.g > 0 && r.g < 5,
      tip: [s, r.g ? `${pct(r.w / r.g)} wins (${r.w}–${r.l})` : "No game scores recorded", r.g ? `${r.g} game${r.g === 1 ? "" : "s"}` : "", `${r.events} event${r.events === 1 ? "" : "s"} entered`, medalTxt] };
  });
  return winLineChart(items, { sw: 34, h: 120, barH: 44, aria: "Win percentage by season, with events entered and medals" })
    + `<p class="note">Line: win % per season. Bars underneath: events entered. Gaps are seasons with no game scores.</p>`;
}
const seasonTable = (rows) => `<table><thead><tr><th>Season</th><th class="n" title="First places">1st</th><th class="n" title="Second places">2nd</th><th class="n" title="Third places">3rd</th><th class="n">Games</th><th class="n">W–L</th><th class="n">Win %</th><th class="n">GD</th></tr></thead><tbody>
  ${rows.map((x) => `<tr><td>${L.season(x.season)}</td>${med(x.gold, "medal g")}${med(x.silver, "medal s")}${med(x.bronze, "medal b")}<td class="n num dim">${x.g || "–"}</td><td class="n num">${x.g ? `${x.w}–${x.l}` : "–"}</td><td class="n num">${x.g ? `${pct(x.w / x.g)}<span class="wl"><i style="width:${(x.w / x.g) * 100}%"></i></span>` : "–"}</td><td class="n num">${x.g ? gd(x.gd) : "–"}</td></tr>`).join("")}</tbody></table>`;
function recordTable(query, extraWhere = [], extraParams = [], { limit = 40, minGames = 5 } = {}) {
  const f = filterSql(query, extraWhere);
  const sort = query.sort === "gd" ? "gd" : query.sort === "medals" ? "medals" : "win";
  const order = { gd: "gd DESC, win DESC", medals: "gold DESC, silver DESC, bronze DESC, win DESC", win: "win DESC, gd DESC" }[sort];
  const rows = q(`SELECT c.id, c.name, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) pf, SUM(r.pa) pa,
        SUM(r.pf) - SUM(r.pa) gd, CAST(SUM(r.pf > r.pa) AS REAL) / COUNT(*) win,
        COALESCE(m.gold, 0) gold, COALESCE(m.silver, 0) silver, COALESCE(m.bronze, 0) bronze
      FROM club_results r JOIN tournaments t ON t.id = r.tournament_id JOIN clubs c ON c.id = r.club_id
      LEFT JOIN (SELECT tm.club_id, SUM(s.rank = 1) gold, SUM(s.rank = 2) silver, SUM(s.rank = 3) bronze
                 FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id ${f.where} GROUP BY tm.club_id) m ON m.club_id = c.id
      ${f.where} ${f.where ? "AND" : "WHERE"} r.opp_club_id != r.club_id
      GROUP BY c.id HAVING g >= ${minGames} ORDER BY ${order} LIMIT ${limit}`, [...extraParams, ...f.params, ...extraParams, ...f.params]);
  if (!rows.length) return `<p class="empty">No clubs with ${minGames}+ games for these filters.</p>`;
  const th = (label, key, active, title) => `<th class="n${active ? " sorted" : ""}"><a href="${qhref("sort", key)}" title="${title || "Sort by " + label}">${label}${active ? " ▾" : ""}</a></th>`;
  return `<table><thead><tr><th>#</th><th>Club</th>${th("Medals", "medals", sort === "medals", "Sort by gold, then silver, then bronze")}<th class="n" title="First places">1st</th><th class="n" title="Second places">2nd</th><th class="n" title="Third places">3rd</th><th class="n">Games</th><th class="n">W–L</th>${th("Win %", "", sort === "win")}<th class="n">PF–PA</th>${th("GD", "gd", sort === "gd")}<th class="n">GD/game</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td class="dim">${i + 1}</td><td class="team">${L.club(r.id, r.name)}</td><td class="n num dim">${r.gold + r.silver + r.bronze || "–"}</td>${med(r.gold, "medal g")}${med(r.silver, "medal s")}${med(r.bronze, "medal b")}<td class="n num dim">${r.g}</td><td class="n num">${r.w}–${r.l}</td>
      <td class="n num">${pct(r.win)}<span class="wl"><i style="width:${r.win * 100}%"></i></span></td><td class="n num dim">${r.pf}–${r.pa}</td><td class="n num">${gd(r.gd)}</td><td class="n num">${(r.gd / r.g > 0 ? "+" : "") + (r.gd / r.g).toFixed(1)}</td></tr>`).join("")}</tbody></table>
    <p class="note" style="margin-top:8px">${minGames}+ games · medals = 1st/2nd/3rd place finishes, including events with standings only · intra-club games excluded · GD = points scored minus points conceded. Win % counts drawn games as not won, so it can be lower than W–L suggests.</p>`;
}

/* Finishing position per tournament over time (rank 1 at the top). `history` rows need season, rank, field, id, name, tg. */
function placementBlock(history, withTeam = false) {
  const entries = history.filter((h) => h.rank != null && h.season).map((h) => ({
    season: h.season, rank: h.rank, colour: genderColour(h.tg), href: `#/tournament/${h.id}`,
    tip: [h.name, `Finished ${ordinal(h.rank)}${h.field ? ` of ${h.field}` : ""}`, withTeam ? join2([h.team, label(h.tg), nonSenior(h.ta)]) : "", h.season],
  }));
  if (entries.length < 3) return "";
  const present = SECTION_COLOURS.filter(([, col]) => entries.some((e) => e.colour === col));
  const chart = placementChart(entries, seasonSpan(entries.map((e) => e.season)), { legend: present, aria: "Finishing position in each tournament, by season" });
  return chart ? `<section class="sec"><h2>Placement over time <small>finishing position per tournament</small></h2>${chart}</section>` : "";
}
/* Head-to-head record against the most-played opponents as won/lost bars. rows: {label (html), name, g, w, l} */
function opponentBars(opps) {
  return segmentRows(opps.map((o) => ({
    label: o.label, action: o.action,
    parts: [{ n: o.w || 0, colour: CC.win }, { n: Math.max(0, o.g - (o.w || 0) - (o.l || 0)), colour: CC.silver }, { n: o.l || 0, colour: CC.loss }],
    text: `${o.w || 0}–${o.l || 0}`,
    tip: [o.name, `Won ${o.w || 0}, lost ${o.l || 0}${o.g - (o.w || 0) - (o.l || 0) > 0 ? `, drew ${o.g - (o.w || 0) - (o.l || 0)}` : ""}`, `${o.g} games`],
  })), {}) + legendHtml([["Won", CC.win], ["Drawn", CC.silver], ["Lost", CC.loss]]);
}

/* "Data last updated" date, written into the snapshot by web/build_data.py. */
function updatedNote() {
  let d; try { d = one("SELECT value v FROM meta WHERE key = 'updated'").v; } catch { return ""; }
  const t = d && new Date(d + "T12:00:00");
  return t && !isNaN(t) ? ` <span class="updated">Data last updated ${t.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.</span>` : "";
}
function home({ query }) {
  const c = one(`SELECT (SELECT COUNT(*) FROM tournaments) t, (SELECT COUNT(*) FROM games) g, (SELECT COALESCE(SUM(home_score + away_score), 0) FROM games) goals,
                        (SELECT COUNT(*) FROM clubs WHERE id IN (SELECT club_id FROM teams)) c,
                        (SELECT MIN(year) FROM tournaments) y0, (SELECT MAX(year) FROM tournaments WHERE n_games > 0) y1`);
  const hf = filterSql(query, ["t.n_games > 0"]);
  const recent = q(`SELECT ${TCOLS}, ${CHAMP_SQL} FROM tournaments t ${hf.where} ORDER BY t.year DESC, t.id DESC LIMIT 12`, hf.params);
  const seasons = q("SELECT DISTINCT season FROM tournaments WHERE season IS NOT NULL ORDER BY year DESC, season DESC").map((r) => r.season);
  const { season: _season, ...allSeasonsQuery } = query;  // the season filter applies to the list only, not the all-seasons charts
  app.innerHTML = `
    <div class="head"><div class="head-in hero">
      <h1>UK Ultimate <em>results</em></h1>
      <p>Every tournament, standing and score we can find, ${c.y0} to ${c.y1}. Explore by club, season and division.${updatedNote()}</p>
      <div class="searchbox"><input type="search" id="gs" placeholder="Search clubs and tournaments" autocomplete="off"><div id="sr" class="results" hidden></div></div>
      <div class="figures"><div><b>${fmt(c.t)}</b><span>Tournaments</span></div><div><b>${fmt(c.g)}</b><span>Games</span></div><div><b>${fmt(c.c)}</b><span>Clubs</span></div><div><b>${fmt(c.goals)}</b><span>Goals</span></div></div>
    </div></div>
    <section class="sec"><h2>Browse by season</h2>${seasonPicker(seasons)}</section>
    <section class="sec"><h2>Latest results <small><a href="#/tournaments">All tournaments →</a></small></h2>${filterBar(query, { only: [...SCOPE, "season", "tier", "type"] })}${recent.length ? `<div class="latest">${tournamentTable(recent, { collapseAfter: 5 })}${recent.length > 5 ? `<button type="button" class="more-toggle" onclick="const w=this.closest('.latest');w.classList.toggle('open');this.textContent=w.classList.contains('open')?'Show fewer':'Show ${recent.length - 5} more'">Show ${recent.length - 5} more</button>` : ""}</div>` : '<p class="empty">Nothing for these filters.</p>'}</section>
    <section class="sec"><h2>Most titles, all time <small><a href="#/stats">More stats →</a></small></h2>
      ${titlesBlock(allSeasonsQuery)}</section>`;
  bindFilters();
  const box = document.getElementById("sr");
  document.getElementById("gs").addEventListener("input", (e) => {
    const t = e.target.value.trim();
    if (t.length < 2) { box.hidden = true; return; }
    const like = `%${t}%`;
    const clubs = (() => { const w = wordLike("name", t); return q(`SELECT id, name, club_type FROM clubs WHERE ${w.sql} AND id IN (SELECT club_id FROM teams) ORDER BY name LIMIT 6`, w.params); })();
    const ts = (() => { const w = wordLike("name", t); return q(`SELECT id, name, season FROM tournaments WHERE ${w.sql} ORDER BY year DESC LIMIT 6`, w.params); })();
    box.innerHTML = clubs.map((r) => `<a href="#/club/${r.id}"><span>${esc(r.name)}</span><small>${esc(r.club_type || "club")}</small></a>`).join("")
      + ts.map((r) => `<a href="#/tournament/${r.id}"><span>${esc(r.name)}</span><small>${esc(r.season || "")}</small></a>`).join("");
    box.hidden = !box.innerHTML;
  });
}

function tournaments({ query }) {
  const extra = [], ep = [];
  if (query.q) { const w = wordLike("t.name", query.q); extra.push(w.sql); ep.push(...w.params); }
  const f = filterSql(query, extra);
  const rows = q(`SELECT ${TCOLS}, ${CHAMP_SQL} FROM tournaments t ${f.where} ORDER BY t.year DESC, t.name`, [...ep, ...f.params]);
  app.innerHTML = `<div class="pagehead"><h1>Tournaments</h1><p class="sub">${fmt(rows.length)} tournaments</p></div>${filterBar(query, { search: true })}<div class="sec" style="margin-top:14px">${tournamentTable(rows)}</div>`;
  bindFilters();
}

/* One game as a two-row box (home above away), winner in bold. Team rows link to the team and carry data-team for hover tracing. */
function bkBox(g, x, yy, BW, BH, tag, cls = "") {
  const clip = (s) => { s = s || "?"; return s.length > Math.floor(BW / 8) ? s.slice(0, Math.floor(BW / 8) - 1) + "…" : s; };
  const has = g.home_score != null && g.away_score != null;
  const hw = has && g.home_score > g.away_score, aw = has && g.away_score > g.home_score;
  const row = (t, name, score, c, dy) => `<a class="bk-team ${c}" data-team="${t}" href="#/team/${t}"><title>${esc(name || "?")}</title><rect x="${x}" y="${yy + dy}" width="${BW}" height="${BH / 2}"/><text x="${x + 9}" y="${yy + dy + BH / 4 + 5}">${esc(clip(name))}</text><text class="sc" x="${x + BW - 9}" y="${yy + dy + BH / 4 + 5}" text-anchor="end">${has ? score : ""}</text></a>`;
  return `<g class="bk-game">${tag ? `<text class="bk-tag" x="${x}" y="${yy - 7}">${tag}</text>` : ""}<rect class="bk-box ${cls}" x="${x}" y="${yy}" width="${BW}" height="${BH}" rx="3"/>
    <line class="bk-div" x1="${x}" x2="${x + BW}" y1="${yy + BH / 2}" y2="${yy + BH / 2}"/>${row(g.home_team_id, g.hn, g.home_score, hw ? "win" : aw ? "lose" : "", 0)}${row(g.away_team_id, g.an, g.away_score, aw ? "win" : hw ? "lose" : "", BH / 2)}</g>`;
}

/* Knockout bracket, read left to right: early rounds on the left, converging on the last round on the right.
   Built from the games themselves: a team's "previous game" is the one it played just before. Every game that is the last for both its
   teams (the final, 3rd place, 5th place...) is the root of a tree; its feeder games are each team's previous game, and so on outwards.
   Hover a team to trace its path;. Returns "" if the games don't make a tree. */
function bracketForest(gs, rankOf) {
  const WD = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const dayKey = (d) => {  // "Saturday", "Sat 22 Jun 2024" or nothing -> something sortable
    if (!d) return 9e9;
    const s = String(d).toLowerCase(), m = /(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4})/.exec(s);
    return m && MON[m[2]] ? +m[3] * 1e4 + MON[m[2]] * 100 + +m[1] : 1e9 + (WD[s.slice(0, 3)] ?? 8);
  };
  const mins = (t) => { const m = /(\d{1,2})[:.](\d{2})/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : 1e6; };  // "9:30" -> 570

  const seen = new Set(), games = [];
  for (const g of gs) {
    if (!g.home_team_id || !g.away_team_id || g.home_team_id === g.away_team_id) continue;
    const k = `${g.game_code}|${g.home_team_id}|${g.away_team_id}`;
    if (!seen.has(k)) { seen.add(k); games.push(g); }
  }
  if (games.length < 3) return "";
  const ordered = [...games].sort((a, b) => dayKey(a.day) - dayKey(b.day) || mins(a.time) - mins(b.time) || a.id - b.id);
  const idx = new Map(ordered.map((g, i) => [g, i]));
  const teamsIn = (g) => [g.home_team_id, g.away_team_id];
  const prev = (t, g) => { for (let i = idx.get(g) - 1; i >= 0; i--) if (teamsIn(ordered[i]).includes(t)) return ordered[i]; return null; };
  const next = (t, g) => { for (let i = idx.get(g) + 1; i < ordered.length; i++) if (teamsIn(ordered[i]).includes(t)) return ordered[i]; return null; };

  // Roots: games after which neither team plays again. Best-placed first, so the first tree is the main bracket.
  const best = (g) => { const a = rankOf[g.home_team_id] || 999, b = rankOf[g.away_team_id] || 999; return [Math.min(a, b), a + b, -idx.get(g)]; };
  const roots = ordered.filter((g) => !next(g.home_team_id, g) && !next(g.away_team_id, g))
    .sort((a, b) => { const x = best(a), y = best(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  const claimed = new Set(), edges = new Set();
  const build = (g) => {
    claimed.add(g);
    return { g, kids: teamsIn(g).map((t) => { const p = prev(t, g); if (!p || claimed.has(p)) return null; edges.add(`${p.id}>${g.id}`); return { t, node: build(p) }; }) };
  };
  const trees = [];
  for (const r of roots) if (!claimed.has(r)) trees.push(build(r));
  if (!trees.length) return "";

  const topRank = (n) => Math.min(rankOf[n.g.home_team_id] || 999, rankOf[n.g.away_team_id] || 999, ...n.kids.filter(Boolean).map((k) => topRank(k.node)));
  // Layout: leaves take vertical slots, a parent sits between its feeders, trees are stacked.
  const BW = 190, BH = 54, COL = 40, TOP = 34, STEP = BH + 12, TGAP = 34;
  const nodes = [];
  let cursor = 0;
  for (const tree of trees) {
    const mine = [], ctr = { i: 0 };
    const place = (n, d) => {
      n.depth = d; mine.push(n);
      const ks = n.kids.filter(Boolean).sort((a, b) => topRank(a.node) - topRank(b.node));  // the branch holding the best-ranked team goes on top
      if (!ks.length) { n.y = ctr.i++ * STEP; return; }
      ks.forEach((k) => place(k.node, d + 1));
      n.y = ks.reduce((a, k) => a + k.node.y, 0) / ks.length;
    };
    place(tree, 0);
    mine.forEach((n) => { n.y += cursor; nodes.push(n); });
    const rk = [rankOf[tree.g.home_team_id], rankOf[tree.g.away_team_id]].sort();
    const treeH = (Math.max(1, ctr.i) - 1) * STEP + BH, needH = tree === trees[0] && rk[0] === 1 && rk[1] === 2 ? tree.y + BH + 64 : 0;  // room for the Champion band under the final
    cursor += Math.max(treeH, needH) + TGAP;
  }
  const Dmax = Math.max(...nodes.map((n) => n.depth));
  if (Dmax > 7) return "";
  const colX = (c) => 6 + c * (BW + COL);
  const nodeOf = new Map(nodes.map((n) => [n.g, n]));
  for (const n of nodes) n.col = Dmax - n.depth;
  for (const tree of trees) {  // a lone game (3rd place, 5th place...) goes one column right of the games its teams came from
    if (tree.kids.some(Boolean)) continue;
    const cs = teamsIn(tree.g).map((t) => prev(t, tree.g)).map((p) => p && nodeOf.get(p)).filter((m) => m && m !== tree).map((m) => m.col);
    if (cs.length) tree.col = Math.min(Dmax, Math.max(...cs) + 1);
  }
  for (const n of nodes) { n.x = colX(n.col); n.top = n.y + TOP; }
  const rowY = (n, t) => n.top + (t === n.g.home_team_id ? BH * 0.25 : BH * 0.75);

  const tagFor = (n) => {
    if (n.depth) return "";
    const a = rankOf[n.g.home_team_id], b = rankOf[n.g.away_team_id];
    if (!a || !b) return "";
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return lo === 1 && hi === 2 ? "" : lo === 3 && hi === 4 ? "3rd place" : hi === lo + 1 ? `${ordinal(lo)} place` : "";
  };
  const main = trees[0], isFinal = [rankOf[main.g.home_team_id], rankOf[main.g.away_team_id]].sort().join() === "1,2";

  // Lines: only the winner's path, from the game it won to its next game.
  const won = (t, g) => { const mine = t === g.home_team_id ? g.home_score : g.away_score, theirs = t === g.home_team_id ? g.away_score : g.home_score; return mine == null || theirs == null || mine >= theirs; };
  let wins = "", boxes = "";
  const link = (c, n, t) => {
    const x1 = c.x + BW, y1 = rowY(c, t), x2 = n.x, y2 = rowY(n, t), xm = (x1 + x2) / 2;
    if (x2 <= x1) return;
    const lost = !won(t, c.g), d = `M${x1} ${y1} H${xm} V${y2} H${x2}`;
    if (!lost) wins += `<path class="bk-line" data-team="${t}" d="${d}"/>`;
  };
  for (const n of nodes) {
    for (const t of teamsIn(n.g)) { const p = prev(t, n.g), c = p && nodeOf.get(p); if (c) link(c, n, t); }
    boxes += bkBox(n.g, n.x, n.top, BW, BH, tagFor(n), n === main && isFinal ? "final" : "");
  }
  const lines = wins;
  const label = (c) => { const k = Dmax - c; return k === 0 ? (isFinal ? "Final" : "Last round") : isFinal && k === 1 ? "Semi-finals" : isFinal && k === 2 ? "Quarter-finals" : `Round ${c + 1}`; };
  const heads = Array.from({ length: Dmax + 1 }, (_, c) => `<text class="bk-round" x="${colX(c)}" y="16">${label(c)}</text>`).join("");
  const f = main.g, decided = isFinal && f.home_score != null && f.away_score != null && f.home_score !== f.away_score;
  const champ = decided ? (f.home_score > f.away_score ? f.hn : f.an) : "";
  const champBand = champ ? `<g class="bk-champ"><rect x="${main.x}" y="${main.top + BH + 12}" width="${BW}" height="40" rx="3"/><text class="bk-champ-l" x="${main.x + BW / 2}" y="${main.top + BH + 27}" text-anchor="middle">Champion</text><text class="bk-champ-n" x="${main.x + BW / 2}" y="${main.top + BH + 44}" text-anchor="middle">${esc(champ.length > 23 ? champ.slice(0, 22) + "…" : champ)}</text></g>` : "";
  const W = colX(Dmax) + BW + 6, H = Math.max(...nodes.map((n) => n.top)) + BH + (champ ? 66 : 12);
  return `<div class="bk-wrap"><svg class="bk-svg bk-poster" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="min-width:${Math.round(W * 0.8)}px" role="img" aria-label="Knockout bracket">${heads}${lines}${boxes}${champBand}</svg></div>`;
}

function tournament({ parts }) {
  const id = +parts[1];
  const t = one("SELECT * FROM tournaments WHERE id = ?", [id]);
  if (!t.id) { app.innerHTML = '<p class="empty">Tournament not found.</p>'; return; }
  const standings = q(`SELECT s.rank, tm.name, tm.club_id, tm.id team_id, tm.gender tg, tm.age_category ta,
        (SELECT COUNT(*) FROM results r WHERE r.tournament_id = s.tournament_id AND r.team_id = s.team_id) g,
        (SELECT SUM(pf > pa) FROM results r WHERE r.tournament_id = s.tournament_id AND r.team_id = s.team_id) w,
        (SELECT SUM(pf < pa) FROM results r WHERE r.tournament_id = s.tournament_id AND r.team_id = s.team_id) l
      FROM standings s JOIN teams tm ON tm.id = s.team_id WHERE s.tournament_id = ? ORDER BY s.rank, s.rowid`, [id]);
  const games = q(`SELECT g.*, h.name hn, h.club_id hc, h.gender hg, h.age_category ha, a.name an, a.club_id ac, a.gender ag, a.age_category aa FROM games g
                   LEFT JOIN teams h ON h.id = g.home_team_id LEFT JOIN teams a ON a.id = g.away_team_id
                   WHERE g.tournament_id = ? ORDER BY g.id`, [id]);
  const byStage = {};
  for (const g of games) (byStage[g.stage || "other"] ||= []).push(g);
  const champ = standings.find((s) => s.rank === 1);
  const meta = join([t.season ? L.season(t.season) : "", esc(join2([label(t.category), label(t.gender), nonSenior(t.age_category), t.tier, label(t.pitch_type), t.tournament_type])),
    esc(join2([t.region, t.location])), t.source_url ? `<a href="${esc(t.source_url)}" target="_blank" rel="noopener">Source ↗</a>` : ""]);
  /* Knockout games decided for 1st or 3rd place, read from the final standings (a pool game between the same two teams is not tagged). */
  const rankOf = Object.fromEntries(standings.map((s) => [s.team_id, s.rank]));
  const finalTag = (g) => {
    const a = rankOf[g.home_team_id], b = rankOf[g.away_team_id];
    if (!a || !b) return "";
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return lo === 1 && hi === 2 ? "" : lo === 3 && hi === 4 ? "3rd place" : "";
  };
  const gameRow = (g, knockout = false) => {
    const has = g.home_score != null && g.away_score != null;
    const mb = has ? Math.abs(g.home_score - g.away_score) : 0;
    const hw = has && g.home_score > g.away_score, aw = has && g.away_score > g.home_score;
    const tag = knockout && finalTag(g);
    return `<tr><td class="when">${esc([g.day, g.time].filter(Boolean).join(" "))}${tag ? ` <b class="gtag">${tag}</b>` : ""}</td>
      <td class="h ${hw ? "win" : aw ? "lose" : ""}">${g.hn ? L.teamPage(g.home_team_id, g.hn, g.hg, g.ha) : "?"}</td>
      <td class="sc">${has ? `${g.home_score}–${g.away_score}` : '<span class="dim">v</span>'}</td>
      <td class="a ${aw ? "win" : hw ? "lose" : ""}">${g.an ? L.teamPage(g.away_team_id, g.an, g.ag, g.aa) : "?"}</td>
      <td class="mb">${mb ? `<span class="margin-bar" style="width:${Math.min(mb, 15) * 4}px" title="Won by ${mb}" aria-hidden="true"></span>` : ""}</td></tr>`;
  };
  /* Pool cross-table: one row per team, scores from that team's point of view, shaded by margin. */
  const crossTable = (gs) => {
    const names = new Map(), parent = new Map();
    const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    for (const g of gs) {
      if (g.home_score == null || g.away_score == null || !g.home_team_id || !g.away_team_id) return "";
      names.set(g.home_team_id, g.hn); names.set(g.away_team_id, g.an);
      for (const t of [g.home_team_id, g.away_team_id]) if (!parent.has(t)) parent.set(t, t);
      parent.set(find(g.home_team_id), find(g.away_team_id));
    }
    const comps = {};
    for (const t of names.keys()) (comps[find(t)] ||= []).push(t);
    const groups = Object.values(comps);
    if (!groups.length || groups.some((m) => m.length < 3 || m.length > 8)) return "";  // too small or too big for a readable grid
    const cell = {};
    for (const g of gs) { (cell[g.home_team_id + ">" + g.away_team_id] ||= []).push([g.home_score, g.away_score]); (cell[g.away_team_id + ">" + g.home_team_id] ||= []).push([g.away_score, g.home_score]); }
    const shade = (a, b) => { const m = Math.min(Math.abs(a - b), 10) / 10; return a > b ? `rgba(29,122,75,${.12 + m * .3})` : a < b ? `rgba(179,64,47,${.1 + m * .26})` : "rgba(106,111,123,.18)"; };
    const grid = (ids) => `<div class="chart-wrap"><table class="xtab"><thead><tr><th></th>${ids.map((i) => `<th title="${esc(names.get(i))}">${esc(names.get(i))}</th>`).join("")}</tr></thead><tbody>
      ${ids.map((r) => `<tr><th><a href="#/team/${r}">${esc(names.get(r))}</a></th>${ids.map((c) => {
        if (r === c) return '<td class="self"></td>';
        const gm = cell[r + ">" + c]; if (!gm) return "<td></td>";
        return `<td style="background:${shade(gm[0][0], gm[0][1])}" title="${esc(names.get(r))} ${gm.map((x) => x.join("–")).join(", ")} ${esc(names.get(c))}">${gm.map((x) => x.join("–")).join(", ")}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div>`;
    return groups.map(grid).join("") + `<p class="note">Read across: each row is that team's score against the team in the column. Green = won, red = lost.</p>`;
  };
  /* Pools: one card per pool, from the game code (e.g. "A3vA5" is pool A). Teams ranked by wins, then goal difference. */
  const poolOf = (g) => { const m = /^([A-Za-z]+)\d/.exec(g.game_code || ""); return m ? m[1].toUpperCase() : null; };
  const poolsSection = (gs) => {
    const groups = {}, other = [];
    for (const g of gs) { const p = poolOf(g); if (p) (groups[p] ||= []).push(g); else other.push(g); }
    const letters = Object.keys(groups).sort();
    const plain = (list) => `<table class="games"><tbody>${list.map((g) => gameRow(g)).join("")}</tbody></table>`;
    if (!letters.length) return `<section class="sec"><h2>Pool games <small>${gs.length} games</small></h2>${plain(gs)}</section>`;
    const cards = letters.map((p) => {
      const pg = groups[p], rec = {};
      const side = (id, name, club, gender, age, pf, pa) => {
        if (!id) return;
        const r = rec[id] ||= { id, name, gender, age, w: 0, d: 0, l: 0, pf: 0, pa: 0 };
        if (pf == null || pa == null) return;
        r.pf += pf; r.pa += pa;
        if (pf > pa) r.w++; else if (pf < pa) r.l++; else r.d++;
      };
      for (const g of pg) {
        side(g.home_team_id, g.hn, g.hc, g.hg, g.ha, g.home_score, g.away_score);
        side(g.away_team_id, g.an, g.ac, g.ag, g.aa, g.away_score, g.home_score);
      }
      const order = Object.values(rec).sort((a, b) => b.w - a.w || (b.pf - b.pa) - (a.pf - a.pa) || b.pf - a.pf || (a.name || "").localeCompare(b.name || ""));
      const played = pg.filter((g) => g.home_score != null && g.away_score != null).length;
      const table = `<table class="pool-t"><thead><tr><th>#</th><th>Team</th><th class="n">W–D–L</th><th class="n">PF–PA</th><th class="n">GD</th></tr></thead><tbody>${order.map((r, i) => `<tr><td class="dim">${i + 1}</td><td class="team">${L.teamPage(r.id, r.name, r.gender, r.age)}</td><td class="n num">${r.w}–${r.d}–${r.l}</td><td class="n num dim">${r.pf}–${r.pa}</td><td class="n num">${gd(r.pf - r.pa)}</td></tr>`).join("")}</tbody></table>`;
      return `<div class="pool"><h3>Pool ${esc(p)} <small>${order.length} teams · ${played} of ${pg.length} games played</small></h3>${table}${crossTable(pg)}${tableToggle(plain(pg), "Show games")}</div>`;
    }).join("");
    return `<section class="sec"><h2>Pools <small>ranked by wins, then goal difference</small></h2><div class="pools">${cards}</div>${other.length ? plain(other) : ""}</section>`;
  };
  /* Knockout games: a left-to-right bracket (built from the teams' paths through the games) with a list view alongside.
     If the games don't form a sensible bracket it falls back to the list, grouped by day. */
  const knockoutSection = (stage, gs) => {
    const seen = new Set(), uniq = [];
    for (const g of gs) { const k = `${g.game_code}|${g.home_team_id}|${g.away_team_id}`; if (!seen.has(k)) { seen.add(k); uniq.push(g); } }
    // List view: best-ranked games first (the 1v2 final on top, then 3v4, 5v6...), then by time within the same level.
    const rk = (g) => [rankOf[g.home_team_id] || 999, rankOf[g.away_team_id] || 999];
    const listed = [...uniq].sort((a, b) => { const x = rk(a), y = rk(b); return Math.min(...x) - Math.min(...y) || x[0] + x[1] - y[0] - y[1] || (a.day || "").localeCompare(b.day || "") || (a.time || "").localeCompare(b.time || "") || a.id - b.id; });
    const body = `<table class="games"><tbody>${listed.map((g) => gameRow(g, true)).join("")}</tbody></table>`;
    const head = `<h2>${esc(cap(stage))} <small>${uniq.length} games</small></h2>`;
    const chart = bracketForest(gs, rankOf);
    if (!chart) return `<section class="sec">${head}${body}</section>`;
    return `<section class="sec">${head}
      <div class="kb" data-view="bracket"><div class="kb-tools"><button type="button" class="on" onclick="setKbView(this,'bracket')">Bracket</button><button type="button" onclick="setKbView(this,'list')">List</button></div>
      <div class="bk-view">${chart}</div><div class="bk-list">${body}</div></div></section>`;
  };
  const podium = (() => {
    if (games.length) return "";
    const at = (n) => standings.find((x) => x.rank === n);
    if (!at(1) || !at(2) || !at(3)) return "";
    const slot = (n) => { const x = at(n); return `<div class="p${n}"><b>${n}</b><a href="#/team/${x.team_id}">${esc(x.name)}</a><small>${esc(join2([label(x.tg), nonSenior(x.ta)]))}</small></div>`; };
    return `<section class="sec"><h2>Podium</h2><div class="podium">${slot(2)}${slot(1)}${slot(3)}</div></section>`;
  })();
  app.innerHTML = head(join2([label(t.category), label(t.gender)]) || "Tournament", esc(t.name), meta,
      champ ? `<div class="champ"><b>Champion</b>${L.team(champ.club_id, champ.name, champ.tg, champ.ta)}</div>` : "")
    + podium
    + (standings.length ? `<section class="sec"><h2>Final standings</h2><table><thead><tr><th>#</th><th>Team</th>${standings.some((s) => s.g) ? '<th class="n">W–L</th>' : ""}</tr></thead><tbody>
        ${standings.map((s) => `<tr><td class="rk"><span class="${s.rank <= 3 ? "p" + s.rank : ""}">${s.rank}</span></td><td class="team">${L.teamPage(s.team_id, s.name, s.tg, s.ta)}</td>
          ${standings.some((x) => x.g) ? `<td class="n num">${s.g ? `${s.w || 0}–${s.l || 0}` : '<span class="dim">–</span>'}</td>` : ""}</tr>`).join("")}</tbody></table></section>` : "")
    + (games.length ? Object.entries(byStage).map(([stage, gs]) => {
        if (/pool/i.test(stage)) return poolsSection(gs);
        if (/bracket|knock|playoff|final/i.test(stage)) return knockoutSection(stage, gs);
        return `<section class="sec"><h2>${esc(cap(stage))} <small>${gs.length} games</small></h2><table class="games"><tbody>${gs.map((g) => gameRow(g)).join("")}</tbody></table></section>`;
      }).join("")
      : '<p class="empty">No games recorded for this tournament.</p>');
}

function seasons({ parts, query }) {
  const all = q("SELECT DISTINCT season FROM tournaments WHERE season IS NOT NULL ORDER BY year DESC, season DESC").map((r) => r.season);
  const season = parts[1] || all[0];
  const sf = filterSql(query, ["t.season = ?"]);
  const rows = q(`SELECT ${TCOLS}, ${CHAMP_SQL} FROM tournaments t ${sf.where} ORDER BY t.category, t.age_category, t.gender, t.name`, [season, ...sf.params]);
  const st = one(`SELECT COUNT(DISTINCT t.id) n, COUNT(g.id) games FROM tournaments t LEFT JOIN games g ON g.tournament_id = t.id WHERE t.season = ?`, [season]);
  const clubsN = one(`SELECT COUNT(DISTINCT tm.club_id) n FROM results r JOIN teams tm ON tm.id = r.team_id JOIN tournaments t ON t.id = r.tournament_id WHERE t.season = ?`, [season]).n;
  const seasonQs = (() => { const qs = new URLSearchParams(Object.fromEntries(Object.entries(query).filter(([k]) => STICKY.includes(k) || k === "tier"))).toString(); return qs ? "?" + qs : ""; })();
  const groups = {};
  for (const r of rows) (groups[join2([label(r.category) || "Other", nonSenior(r.age_category)])] ||= []).push(r);
  app.innerHTML = head("Season", esc(season), join([`${fmt(st.n)} tournaments`, `${fmt(clubsN)} clubs`]))
    + seasonPicker(all, season, seasonQs)
    + filterBar(query, { only: [...SCOPE, "tier"], within: { sql: "season = ?", params: [season] } })
    + `<section class="sec"><h2>Medal table <small>first, second and third places</small></h2>${titlesBlock(query, ["t.season = ?"], [season])}</section>`
    + `<section class="sec"><h2>Season table <small>win % and goal difference</small></h2>${recordTable(query, ["t.season = ?"], [season])}</section>`
    + `<section class="sec"><h2>Tournaments</h2>${Object.entries(groups).map(([g, rs]) => `<div class="group-h">${esc(g)}</div>${tournamentTable(rs, { showSeason: false })}`).join("") || '<p class="empty">Nothing recorded for these filters.</p>'}</section>`;
  bindFilters();
}

function clubs({ query }) {
  const f = filterSql(query);
  const cond = f.where ? f.where.replace("WHERE ", "AND ") : "";
  const where = ["c.id IN (SELECT club_id FROM teams)"], params = [];
  if (query.q) { const w = wordLike("c.name", query.q); where.push(w.sql); params.push(...w.params); }
  const ct = ctypeSql(query, "c"); if (ct.sql) { where.push(ct.sql); params.push(...ct.params); }
  const SORTS = { name: "c.name COLLATE NOCASE", events: "tourneys", games: "games", titles: "gold", win: "(games >= 10) DESC, win", gd: "gd" };  // win %: clubs with fewer than 10 games sort below the ranked ones
  const sort = SORTS[query.sort] ? query.sort : "win";
  const minG = +query.min || 0, minE = +query.minev || 0;
  const dir = query.dir === (sort === "name" ? "desc" : "asc") ? (sort === "name" ? "DESC" : "ASC") : (sort === "name" ? "ASC" : "DESC");
  const rows = q(`SELECT c.id, c.name, c.club_type, COUNT(r.team_id) games, SUM(r.pf > r.pa) wins, SUM(r.pf) - SUM(r.pa) gd,
        CASE WHEN COUNT(r.team_id) > 0 THEN CAST(SUM(r.pf > r.pa) AS REAL) / COUNT(r.team_id) END win,
        COALESCE((SELECT SUM(s.rank = 1) FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id WHERE tm.club_id = c.id ${cond}), 0) gold,
        (SELECT COUNT(DISTINCT e.tournament_id) FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id WHERE tm.club_id = c.id ${cond}) tourneys
      FROM clubs c LEFT JOIN teams ct ON ct.club_id = c.id LEFT JOIN results r ON r.team_id = ct.id LEFT JOIN tournaments t ON t.id = r.tournament_id
      WHERE ${where.join(" AND ")} ${cond} GROUP BY c.id HAVING games >= ${minG} AND tourneys >= ${minE} ORDER BY ${SORTS[sort]} ${dir}, games DESC, c.name LIMIT 500`, [...f.params, ...f.params, ...params, ...f.params]);
  // Click a header to sort; click the active one again to flip direction.
  const th = (text, key, cls = "n") => {
    const active = sort === key;
    const flip = active && ((key === "name" ? "asc" : "desc") === (query.dir || (key === "name" ? "asc" : "desc")));
    const href = qhref2({ sort: key, dir: active ? (flip ? (key === "name" ? "desc" : "asc") : "") : "" });
    return `<th class="${cls}${active ? " sorted" : ""}"><a href="${href}">${text}${active ? (dir === "ASC" ? " ▴" : " ▾") : ""}</a></th>`;
  };
  const opt = (v, text) => `<option value="${v}"${(query.min || "") === v ? " selected" : ""}>${text}</option>`;
  const optE = (v, text) => `<option value="${v}"${(query.minev || "") === v ? " selected" : ""}>${text}</option>`;
  app.innerHTML = `<div class="pagehead"><h1>Clubs</h1><p class="sub">${fmt(rows.length)} clubs, ranked by win %, which needs 10+ games to show. Click a column heading to sort. Records, titles and goal difference follow the filters.</p></div>
    ${filterBar(query, { only: SCOPE })}
    <div class="filters"><div><label>Search</label><input type="search" data-k="q" placeholder="Club name…" value="${esc(query.q || "")}"></div>
    ${ctypeSelect(query)}
    <div><label>Min games</label><select data-k="min" class="${query.min ? "on" : ""}">${opt("", "Any")}${opt("10", "10+")}${opt("25", "25+")}${opt("50", "50+")}${opt("100", "100+")}</select></div>
    <div><label>Min events</label><select data-k="minev" class="${query.minev ? "on" : ""}">${optE("", "Any")}${optE("2", "2+")}${optE("5", "5+")}${optE("10", "10+")}${optE("20", "20+")}${optE("50", "50+")}</select></div></div>
    <div class="sec" style="margin-top:14px"><table><thead><tr>${th("Club", "name", "")}<th>Type</th>${th("Events", "events")}${th("Games", "games")}${th("Titles", "titles")}${th("Win %", "win")}${th("GD", "gd")}</tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="tag">${esc(r.club_type || "")}</td><td class="n num">${fmt(r.tourneys)}</td><td class="n num">${fmt(r.games)}</td><td class="n num">${r.gold || '<span class="dim">–</span>'}</td><td class="n num">${r.games >= 10 ? pct(r.win) : '<span class="dim">–</span>'}</td><td class="n num">${r.games ? gd(r.gd) : "–"}</td></tr>`).join("")}
    </tbody></table></div>`;
  bindFilters();
}

function club({ parts, query }) {
  const id = +parts[1];
  const c = one("SELECT * FROM clubs WHERE id = ?", [id]);
  if (!c.id) { app.innerHTML = '<p class="empty">Club not found.</p>'; return; }
  const f = filterSql(query);
  const cond = f.where ? f.where.replace("WHERE ", "AND ") : "", fp = f.params;
  const total = one(`SELECT COUNT(*) g, SUM(pf > pa) w, SUM(pf = pa) d, SUM(pf < pa) l, SUM(pf) - SUM(pa) gd FROM club_results r JOIN tournaments t ON t.id = r.tournament_id WHERE r.club_id = ? ${cond}`, [id, ...fp]);
  const titles = one(`SELECT SUM(s.rank = 1) gold, SUM(s.rank <= 3) podium FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id WHERE tm.club_id = ? ${cond}`, [id, ...fp]);
  const teams = q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, COUNT(DISTINCT e.tournament_id) n
                   FROM teams tm JOIN ${ENTRIES} e ON e.team_id = tm.id JOIN tournaments t ON t.id = e.tournament_id
                   LEFT JOIN results r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id WHERE tm.club_id = ? ${cond} GROUP BY tm.id ORDER BY n DESC, g DESC`, [id, ...fp]);
  const history = q(`SELECT t.id, t.name, t.season, t.year, tm.id team_id, tm.name team, tm.gender tg, tm.age_category ta,
        (SELECT s.rank FROM standings s WHERE s.tournament_id = t.id AND s.team_id = tm.id LIMIT 1) rank,
        (SELECT COUNT(*) FROM standings s2 WHERE s2.tournament_id = t.id) field,
        COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l
      FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id
      LEFT JOIN results r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id
      WHERE tm.club_id = ? ${cond} GROUP BY t.id, tm.id ORDER BY t.year DESC, t.name`, [id, ...fp]);
  const opps = q(`SELECT oc.id, oc.name, COUNT(*) g, SUM(pf > pa) w, SUM(pf < pa) l FROM club_results r
      JOIN clubs oc ON oc.id = r.opp_club_id JOIN tournaments t ON t.id = r.tournament_id WHERE r.club_id = ? AND r.opp_club_id != r.club_id ${cond} GROUP BY oc.id ORDER BY g DESC LIMIT 15`, [id, ...fp]);
  const bySeason = seasonRows("tm.club_id", id, cond, fp, false);
  const strip = `<div class="strip">
      <div><b><span class="w">${fmt(total.w)}</span>–<span class="d">${fmt(total.d)}</span>–<span class="l">${fmt(total.l)}</span></b><span>W–D–L${total.g ? ` · ${pct(total.w / total.g)} wins` : ""}</span></div>
      <div><b>${total.g ? gd(total.gd) : "–"}</b><span>Goal difference</span></div>
      <div><b>${fmt(titles.gold || 0)}</b><span>First places</span></div>
      <div><b>${fmt(titles.podium || 0)}</b><span>Top-3 finishes</span></div>
      <div><b>${fmt(total.g)}</b><span>Games</span></div></div>`;
  app.innerHTML = head(cap(c.club_type || "club"), esc(c.name), join2([`${teams.length} team${teams.length === 1 ? "" : "s"}`, history.length ? `${history.length} tournament entries` : ""]))
    + filterBar(query, { only: [...SCOPE, "season", "type"], within: { sql: `id IN (SELECT e.tournament_id FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id WHERE tm.club_id = ?)`, params: [id] } }) + strip
    + (teams.length > 1 ? `<section class="sec"><h2>Teams</h2><table><thead><tr><th>Team</th><th>Section</th><th class="n">Events</th><th class="n">Games</th><th class="n">W–L</th><th class="n">Win %</th></tr></thead><tbody>
        ${teams.map((t) => `<tr><td class="team">${L.teamPage(t.id, t.name)}</td><td class="tag">${esc(join2([label(t.gender), nonSenior(t.age_category)]))}</td><td class="n num">${t.n}</td><td class="n num">${t.g}</td><td class="n num">${t.w || 0}–${t.l || 0}</td><td class="n num">${pct(t.w / t.g)}</td></tr>`).join("")}</tbody></table></section>` : "")
    + (bySeason.length > 1 ? `<section class="sec"><h2>By season <small>win % and medals</small></h2>${seasonTimeline(bySeason)}${tableToggle(seasonTable([...bySeason].reverse()))}</section>` : "")
    + `<section class="sec"><h2>Tournament history</h2>${collapseOpen(history.length)}<table><thead><tr><th>Season</th><th>Tournament</th><th>Team</th><th class="n">Place</th><th class="n">W–L</th></tr></thead><tbody>
      ${history.map((h) => `<tr><td>${L.season(h.season)}</td><td class="team">${L.t(h.id, h.name)}</td><td class="team">${L.teamPage(h.team_id, h.team, h.tg, h.ta)}</td><td class="n rk"><span class="${h.rank && h.rank <= 3 ? "p" + h.rank : ""}">${h.rank ?? "–"}</span></td><td class="n num">${h.g ? `${h.w || 0}–${h.l || 0}` : "–"}</td></tr>`).join("") || '<tr><td colspan="5" class="empty">No results recorded${cond ? " for these filters" : ""}.</td></tr>'}</tbody></table>${collapseClose(history.length)}</section>
    ${opps.length ? `<section class="sec"><h2>Most-played opponents</h2>${opponentBars(opps.map((o) => ({ ...o, label: L.club(o.id, o.name) })))}${tableToggle(`<table><thead><tr><th>Opponent</th><th class="n">Games</th><th class="n">W–L</th><th class="n"></th></tr></thead><tbody>
      ${opps.map((o) => `<tr><td class="team">${L.club(o.id, o.name)}</td><td class="n num">${o.g}</td><td class="n num">${o.w}–${o.l}</td><td class="n"><span class="wl"><i style="width:${(o.w / o.g) * 100}%"></i></span></td></tr>`).join("")}</tbody></table>`)}</section>` : ""}`;
  bindFilters();
}

function team({ parts, query }) {
  const id = +parts[1];
  const tm = one("SELECT t.*, c.name club, c.club_type FROM teams t JOIN clubs c ON c.id = t.club_id WHERE t.id = ?", [id]);
  if (!tm.id) { app.innerHTML = '<p class="empty">Team not found.</p>'; return; }
  const f = filterSql(query);
  const cond = f.where ? f.where.replace("WHERE ", "AND ") : "", fp = f.params;
  const total = one(`SELECT COUNT(*) g, SUM(pf > pa) w, SUM(pf = pa) d, SUM(pf < pa) l, SUM(pf) - SUM(pa) gd FROM results r JOIN tournaments t ON t.id = r.tournament_id WHERE r.team_id = ? ${cond}`, [id, ...fp]);
  const titles = one(`SELECT SUM(s.rank = 1) gold, SUM(s.rank <= 3) podium FROM standings s JOIN tournaments t ON t.id = s.tournament_id WHERE s.team_id = ? ${cond}`, [id, ...fp]);
  const bySeason = seasonRows("tm.id", id, cond, fp, true);
  const history = q(`SELECT t.id, t.name, t.season, t.year, (SELECT s.rank FROM standings s WHERE s.tournament_id = t.id AND s.team_id = e.team_id LIMIT 1) rank,
        (SELECT COUNT(*) FROM standings s2 WHERE s2.tournament_id = t.id) field,
        COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd
      FROM ${ENTRIES} e JOIN tournaments t ON t.id = e.tournament_id
      LEFT JOIN results r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id
      WHERE e.team_id = ? ${cond} GROUP BY t.id ORDER BY t.year DESC, t.name`, [id, ...fp]);
  const opps = q(`SELECT o.id, o.name, o.gender og, o.age_category oa, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l FROM results r JOIN teams o ON o.id = r.opp_id
      JOIN tournaments t ON t.id = r.tournament_id WHERE r.team_id = ? ${cond} GROUP BY o.id ORDER BY g DESC LIMIT 15`, [id, ...fp]);
  const siblings = q(`SELECT t.id, t.name, t.gender, t.age_category, COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, COUNT(DISTINCT e.tournament_id) n FROM teams t JOIN ${ENTRIES} e ON e.team_id = t.id
      LEFT JOIN results r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id WHERE t.club_id = ? AND t.id != ? GROUP BY t.id ORDER BY t.gender, t.age_category, t.name`, [tm.club_id, id]);
  const sibOpts = (key) => [...new Set(siblings.map((x) => x[key] || (key === "age_category" ? "senior" : "")).filter(Boolean))].sort();
  const sibFilter = (key, lab) => { const o = sibOpts(key); return o.length > 1 ? `<select data-sib="${key}" aria-label="${lab}"><option value="">${lab}: all</option>${o.map((v) => `<option value="${esc(v)}">${esc(key === "gender" ? (v === "open" ? "Open" : cap(v)) : (v === v.toUpperCase() ? v : cap(v)))}</option>`).join("")}</select>` : ""; };
  const strip = `<div class="strip">
      <div><b><span class="w">${fmt(total.w)}</span>–<span class="d">${fmt(total.d)}</span>–<span class="l">${fmt(total.l)}</span></b><span>W–D–L${total.g ? ` · ${pct(total.w / total.g)} wins` : ""}</span></div>
      <div><b>${total.g ? gd(total.gd) : "–"}</b><span>Goal difference</span></div>
      <div><b>${fmt(titles.gold || 0)}</b><span>First places</span></div>
      <div><b>${fmt(titles.podium || 0)}</b><span>Top-3 finishes</span></div>
      <div><b>${fmt(total.g)}</b><span>Games</span></div></div>`;
  app.innerHTML = head("Team", esc(tm.name), join([`<a href="#/club/${tm.club_id}">${esc(tm.club)}</a>`, esc(join2([label(tm.gender), nonSenior(tm.age_category)]))]))
    + filterBar(query, { only: ["pitch", "season", "type"], within: { sql: `id IN (SELECT tournament_id FROM ${ENTRIES} WHERE team_id = ?)`, params: [id] } }) + strip
    + (bySeason.length ? `<section class="sec"><h2>By season <small>win % and medals</small></h2>${seasonTimeline([...bySeason].reverse())}${tableToggle(seasonTable(bySeason))}</section>` : "")
    + placementBlock(history.map((h) => ({ ...h, tg: tm.gender })), false)
    + `<section class="sec"><h2>Tournament history</h2>${collapseOpen(history.length)}<table><thead><tr><th>Season</th><th>Tournament</th><th class="n">Place</th><th class="n">W–L</th><th class="n">GD</th></tr></thead><tbody>
      ${history.map((h) => `<tr><td>${L.season(h.season)}</td><td class="team">${L.t(h.id, h.name)}</td><td class="n rk"><span class="${h.rank && h.rank <= 3 ? "p" + h.rank : ""}">${h.rank ?? "–"}</span></td><td class="n num">${h.g ? `${h.w || 0}–${h.l || 0}` : "–"}</td><td class="n num">${h.g ? gd(h.gd) : "–"}</td></tr>`).join("") || '<tr><td colspan="5" class="empty">No results recorded for these filters.</td></tr>'}</tbody></table>${collapseClose(history.length)}</section>`
    + (opps.length ? `<section class="sec"><h2>Most-played opponents</h2>${opponentBars(opps.map((o) => ({ ...o, label: L.teamPage(o.id, o.name, o.og, o.oa), action: `<a class="h2h-link" href="#/h2h/${id}/${o.id}" aria-label="View head to head: ${esc(tm.name)} v ${esc(o.name)}" ${tipAttr(["View head to head", `${tm.name} v ${o.name}`])}>vs</a>` })))}${tableToggle(`<table><thead><tr><th>Opponent</th><th class="n">Games</th><th class="n">W–L</th><th class="n"></th><th class="n"></th></tr></thead><tbody>
      ${opps.map((o) => `<tr><td class="team">${L.teamPage(o.id, o.name, o.og, o.oa)}</td><td class="n num">${o.g}</td><td class="n num">${o.w}–${o.l}</td><td class="n"><span class="wl"><i style="width:${(o.w / o.g) * 100}%"></i></span></td><td class="n"><a class="h2h-link" href="#/h2h/${id}/${o.id}" aria-label="View head to head: ${esc(tm.name)} v ${esc(o.name)}" ${tipAttr(["View head to head", `${tm.name} v ${o.name}`])}>vs</a></td></tr>`).join("")}</tbody></table>`)}</section>` : "")
    + (siblings.length ? `<section class="sec" id="sibs"><h2>Other ${esc(tm.club)} teams</h2>
      <div class="filters">${sibFilter("gender", "Gender")}${sibFilter("age_category", "Age")}</div>
      <table><tbody>${siblings.map((x) => `<tr data-gender="${esc(x.gender || "")}" data-age="${esc(x.age_category || "senior")}"><td class="team">${L.teamPage(x.id, x.name, x.gender, x.age_category)}</td><td class="n num dim">${x.g ? `${x.w || 0}–${x.l || 0}` : x.n + " event" + (x.n === 1 ? "" : "s")}</td></tr>`).join("")}</tbody></table></section>` : "");
  const sibSec = document.getElementById("sibs");
  if (sibSec) {
    const apply = () => {
      const g = sibSec.querySelector('[data-sib="gender"]')?.value || "", a = sibSec.querySelector('[data-sib="age_category"]')?.value || "";
      sibSec.querySelectorAll("tbody tr").forEach((r) => { r.hidden = (g && r.dataset.gender !== g) || (a && r.dataset.age !== a); });
    };
    sibSec.querySelectorAll("select").forEach((s) => s.addEventListener("change", apply));
  }
  bindFilters();
}

/* Team head to head: every recorded meeting between two teams, from the first team's side. */
function h2h({ parts }) {
  const [a, b] = [+parts[1], +parts[2]];
  const T = (id) => one("SELECT t.*, c.name club FROM teams t JOIN clubs c ON c.id = t.club_id WHERE t.id = ?", [id]);
  const A = T(a), B = T(b);
  if (!A.id || !B.id || a === b) { app.innerHTML = '<p class="empty">Teams not found.</p>'; return; }
  const meets = q(`SELECT g.id, g.stage, g.day, g.time, t.id tid, t.name tname, t.season, t.year,
        CASE WHEN g.home_team_id = ? THEN g.home_score ELSE g.away_score END pf,
        CASE WHEN g.home_team_id = ? THEN g.away_score ELSE g.home_score END pa
      FROM games g JOIN tournaments t ON t.id = g.tournament_id
      WHERE ((g.home_team_id = ? AND g.away_team_id = ?) OR (g.home_team_id = ? AND g.away_team_id = ?))
        AND g.home_score IS NOT NULL AND g.away_score IS NOT NULL
      ORDER BY t.year DESC, t.id DESC, g.id DESC`, [a, a, a, b, b, a]);   // latest first
  const n = meets.length;
  const res = (m) => (m.pf > m.pa ? "w" : m.pf < m.pa ? "l" : "d");
  const margin = (m) => m.pf - m.pa;
  const w = meets.filter((m) => res(m) === "w").length, l = meets.filter((m) => res(m) === "l").length, d = n - w - l;
  const gf = meets.reduce((x, m) => x + m.pf, 0), ga = meets.reduce((x, m) => x + m.pa, 0);
  const others = q(`SELECT o.id, o.name, o.gender, o.age_category, COUNT(*) g FROM results r JOIN teams o ON o.id = r.opp_id WHERE r.team_id = ? GROUP BY o.id ORDER BY g DESC, o.name`, [a]);
  const secT = (t) => esc(join2([label(t.gender), nonSenior(t.age_category)]));
  const nm = (t) => `${esc(t.name)}`;
  const chrono = [...meets].reverse();                       // oldest first
  const word = { w: "Won", l: "Lost", d: "Drew" };
  const meetTip = (m) => [m.tname, `${A.name} ${m.pf}–${m.pa} ${B.name}`, join2([m.stage ? cap(m.stage) : "", m.season])];

  /* scoreboard: big W / D / L numbers over a proportional split bar, then a goals tug-of-war and recent form */
  const seg = (cls, k, tip) => (k ? `<div class="hseg ${cls}" style="flex:${k}" ${tipAttr(tip)}></div>` : "");
  const gt = gf + ga;
  const form = chrono.slice(-6).map((m) => `<span class="chip ${res(m)}" ${tipAttr(meetTip(m))}>${word[res(m)][0]}</span>`).join("");
  const board = n ? `<section class="h2h-board">
      <div class="h2h-score">
        <div class="h2h-side"><span>${nm(A)}</span><b class="w">${w}</b><small>${w === 1 ? "win" : "wins"}</small></div>
        <div class="h2h-mid"><b class="d">${d}</b><small>${d === 1 ? "draw" : "draws"}</small></div>
        <div class="h2h-side r"><span>${nm(B)}</span><b class="l">${l}</b><small>${l === 1 ? "win" : "wins"}</small></div>
      </div>
      <div class="h2h-split" role="img" aria-label="${esc(A.name)} won ${w}, drew ${d}, lost ${l} of ${n} meetings">${seg("w", w, [`${A.name} wins`, `${w} of ${n}`])}${seg("d", d, ["Draws", `${d} of ${n}`])}${seg("l", l, [`${B.name} wins`, `${l} of ${n}`])}</div>
      <div class="h2h-goals">
        <div class="gl"><b>${gf}</b><small>goals scored</small></div>
        <div class="gbar" role="img" aria-label="Goals ${gf} to ${ga}"><i style="width:${gt ? (gf / gt) * 100 : 50}%"></i></div>
        <div class="gr"><b>${ga}</b><small>goals scored</small></div>
      </div>
      <div class="h2h-foot"><span>Average score <b>${(gf / n).toFixed(1)}–${(ga / n).toFixed(1)}</b> · goal difference ${gd(gf - ga)}</span><span class="form-l">Form <span class="form">${form}</span></span></div>
    </section>` : "";

  /* highlight cards */
  const best = n ? meets.reduce((x, m) => (margin(m) > margin(x) ? m : x)) : null;
  const worst = n ? meets.reduce((x, m) => (margin(m) < margin(x) ? m : x)) : null;
  const tight = meets.filter((m) => Math.abs(margin(m)) <= 1).length;
  let run = 0; if (n) { const r0 = res(meets[0]); while (run < n && res(meets[run]) === r0) run++; }
  const card = (k, v, sub) => `<div class="hl"><span class="hl-k">${k}</span><b class="hl-v">${v}</b><span class="hl-s">${sub}</span></div>`;
  const where = (m) => `${L.t(m.tid, m.tname)}<span class="t-sub">${esc(join2([m.stage ? cap(m.stage) : "", m.season]))}</span>`;
  const cards = n ? [
    card("Last meeting", `<span class="${res(meets[0])}">${meets[0].pf}–${meets[0].pa}</span>`, where(meets[0])),
    best && margin(best) > 0 ? card(`Biggest ${esc(A.name)} win`, `<span class="w">${best.pf}–${best.pa}</span>`, where(best)) : "",
    worst && margin(worst) < 0 ? card(`Biggest ${esc(B.name)} win`, `<span class="l">${worst.pf}–${worst.pa}</span>`, where(worst)) : "",
    card("Current run", `<span class="${res(meets[0])}">${word[res(meets[0])]} ${run > 1 ? run : "last"}</span>`, run > 1 ? `${esc(A.name)} ${word[res(meets[0])].toLowerCase()} the last ${run} meetings` : `${esc(A.name)} ${word[res(meets[0])].toLowerCase()} the latest meeting`),
    n > 1 ? card("Close games", `${tight}<span class="hl-of"> of ${n}</span>`, "decided by a goal or fewer") : "",
  ].join("") : "";

  /* margin timeline: one column per meeting, oldest to latest */
  let prevSeason = null;
  const timeline = n > 1 ? marginChart(chrono.map((m) => {
    const short = m.season && m.season !== prevSeason ? String(m.season).replace(/^20/, "") : ""; prevSeason = m.season;
    return { value: margin(m), short, tip: meetTip(m) };
  }), { aria: `${A.name}'s winning or losing margin in each meeting with ${B.name}, oldest to latest` }) : "";

  const rows = meets.map((m) => `<tr><td>${L.season(m.season)}</td><td class="team">${L.t(m.tid, m.tname)}${m.stage ? `<span class="t-sub">${esc(cap(m.stage))}</span>` : ""}</td>
      <td class="n num sc2">${m.pf}–${m.pa}</td><td class="n rk"><span class="res ${res(m)}">${word[res(m)]}</span></td></tr>`).join("");
  app.innerHTML = head("Head to head", `${nm(A)} <em class="vs">v</em> ${nm(B)}`,
      `<a href="#/team/${a}">${esc(A.club)}</a> ${secT(A) ? `· ${secT(A)}` : ""} &nbsp;|&nbsp; <a href="#/team/${b}">${esc(B.club)}</a> ${secT(B) ? `· ${secT(B)}` : ""} &nbsp;|&nbsp; <a href="#/h2h/${b}/${a}">Swap sides ⇄</a>`)
    + (n ? board + `<div class="h2h-hl">${cards}</div>` : '<p class="empty">No scored games between these teams.</p>')
    + (timeline ? `<section class="sec"><h2>Every meeting <small>win margin for ${esc(A.name)}, oldest to latest</small></h2>${timeline}</section>` : "")
    + `<section class="sec"><h2>Switch opponent</h2><select id="h2h-opp" aria-label="Choose another opponent for ${esc(A.name)}">${others.map((o) => `<option value="${o.id}"${o.id === b ? " selected" : ""}>${esc(o.name)}${secT(o) ? " (" + secT(o) + ")" : ""} · ${o.g} game${o.g === 1 ? "" : "s"}</option>`).join("")}</select></section>`
    + (n ? `<section class="sec"><h2>Meetings <small>${esc(A.name)}'s score first</small></h2><table><thead><tr><th>Season</th><th>Tournament</th><th class="n">Score</th><th class="n">Result</th></tr></thead><tbody>${rows}</tbody></table></section>` : "");
  app.querySelector("#h2h-opp")?.addEventListener("change", (e) => { location.hash = `#/h2h/${a}/${e.target.value}`; });
}

const STATS_TAB = {};  // section title -> index of the tab last chosen
function stats({ query }) {
  const f = filterSql(query);
  const base = f.params;
  const joinT = (a) => `JOIN tournaments t ON t.id = ${a}.tournament_id`;
  const empty = '<tr><td class="empty" colspan="5">No data for these filters.</td></tr>';

  const andType = (alias) => { const t = ctypeSql(query, alias); return { w: t.sql ? (f.where ? f.where + " AND " : "WHERE ") + t.sql : f.where, p: [...base, ...t.params] }; };
  const ct = andType("c");
  const titles = q(`SELECT c.id, c.name, SUM(s.rank = 1) gold, SUM(s.rank <= 3) podium, COUNT(*) apps
      FROM standings s ${joinT("s")} JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
      GROUP BY c.id HAVING podium > 0 ORDER BY gold DESC, podium DESC, apps DESC LIMIT 15`, ct.p);
  const winpct = q(`SELECT c.id, c.name, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf) - SUM(r.pa) gd FROM results r ${joinT("r")}
      JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
      GROUP BY c.id HAVING g >= 20 ORDER BY CAST(w AS REAL) / g DESC, g DESC LIMIT 15`, ct.p);
  // Rivalries: each pair of clubs once (lower id first), record from the first club's side. Games between two teams of the same club are left out.
  const rivals = q(`SELECT c1.id id1, c1.name n1, c2.id id2, c2.name n2, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf = r.pa) d, SUM(r.pf < r.pa) l
      FROM club_results r ${joinT("r")} JOIN clubs c1 ON c1.id = r.club_id JOIN clubs c2 ON c2.id = r.opp_club_id
      ${f.where ? f.where + " AND" : "WHERE"} r.club_id < r.opp_club_id ${ctypeSql(query, "c1").sql ? "AND " + ctypeSql(query, "c1").sql + " AND " + ctypeSql(query, "c2").sql : ""}
      GROUP BY r.club_id, r.opp_club_id ORDER BY g DESC, c1.name LIMIT 15`, [...base, ...ctypeSql(query, "c1").params, ...ctypeSql(query, "c2").params]);
  const most = q(`SELECT c.id, c.name, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, COUNT(*) g FROM results r ${joinT("r")}
      JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
      GROUP BY c.id ORDER BY w DESC, CAST(w AS REAL) / g DESC LIMIT 15`, ct.p);
  /* One list at a time: a section with a row of tabs and a panel per tab. */
  const tabbed = (title, panels) => {
    const cur = Math.min(STATS_TAB[title] || 0, panels.length - 1);  // the tab picked last time, so changing a filter doesn't reset it
    return `<section class="sec tabs"><h2>${title}</h2>
    <div class="seg" role="tablist">${panels.map((p, i) => `<button type="button" role="tab" data-tab="${i}" class="${i === cur ? "on" : ""}" aria-selected="${i === cur}">${p.tab}</button>`).join("")}</div>
    ${panels.map((p, i) => `<div class="tab-panel" data-panel="${i}" role="tabpanel"${i === cur ? "" : " hidden"}>${p.note ? `<p class="note">${p.note}</p>` : ""}${p.body}</div>`).join("")}</section>`;
  };
  const tbl = (head, rows) => `<table><thead><tr>${head}</tr></thead><tbody>${rows || empty}</tbody></table>`;

  const clubPanels = [
    { tab: "Most titles", note: "First places, counted in each separate event or division tier.",
      body: tbl('<th>Club</th><th class="n">1st</th><th class="n">Top 3</th><th class="n">Entries</th>',
        titles.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="n num">${r.gold}</td><td class="n num">${r.podium}</td><td class="n num dim">${r.apps}</td></tr>`).join("")) },
    { tab: "Most wins", note: "Games won across all recorded games.",
      body: tbl('<th>Club</th><th class="n">Wins</th><th class="n">W–L</th><th class="n">Win %</th>',
        most.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="n num">${r.w}</td><td class="n num dim">${r.w}–${r.l}</td><td class="n num">${pct(r.w / r.g)}</td></tr>`).join("")) },
    { tab: "Best win rate", note: "Clubs with 20+ games. The dot is the win rate; the number beside it is how many games it is based on.",
      body: (winpct.length ? lollipopRows(winpct.map((r) => ({ label: L.club(r.id, r.name), value: r.w / r.g, text: `${pct(r.w / r.g)} · ${r.g} games`, tip: [r.name, `${pct(r.w / r.g)} wins (${r.w}–${r.l})`, `${r.g} games`] }))) : '<p class="empty">No data for these filters.</p>')
        + (winpct.length ? tableToggle(tbl('<th>Club</th><th class="n">Games</th><th class="n">Win %</th><th class="n">GD</th>',
          winpct.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="n num dim">${r.g}</td><td class="n num">${pct(r.w / r.g)}</td><td class="n num">${gd(r.gd)}</td></tr>`).join(""))) : "") },
    { tab: "Biggest rivalries", note: "Pairs of clubs who have played each other the most.",
      body: tbl('<th>Club</th><th class="n">Record</th><th>Club</th><th class="n">Games</th>',
        rivals.map((r) => `<tr><td class="team">${L.club(r.id1, r.n1)}</td><td class="n num">${r.d ? `${r.w}–${r.d}–${r.l}` : `${r.w}–${r.l}`}</td><td class="team">${L.club(r.id2, r.n2)}</td><td class="n num dim">${r.g}</td></tr>`).join("")) },
  ];

  app.innerHTML = `<div class="pagehead"><h1>Stats</h1><p class="sub">Use the filters to slice everything below.</p></div>${filterBar(query)}<div class="filters" style="margin-top:-6px">${ctypeSelect(query)}</div>
    ${tabbed("Club leaderboards", clubPanels)}`;
  app.querySelectorAll(".tabs").forEach((sec) => sec.querySelector(".seg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tab]"); if (!btn) return;
    STATS_TAB[sec.querySelector("h2").textContent] = +btn.dataset.tab;
    sec.querySelectorAll("[data-tab]").forEach((b) => { const on = b === btn; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    sec.querySelectorAll("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== btn.dataset.tab; });
  }));
  bindFilters();
}

/* Games and events recorded per season (a data-coverage view, shown on About rather than the home page). */
function coverageBlock(query) {
  const { season: _season, ...allSeasonsQuery } = query;  // all seasons, whatever season is picked
  const cf = filterSql(allSeasonsQuery);
  const cov = Object.fromEntries(q(`SELECT t.season, COUNT(DISTINCT t.id) n, COUNT(g.id) games FROM tournaments t LEFT JOIN games g ON g.tournament_id = t.id ${cf.where ? cf.where + " AND" : "WHERE"} t.season IS NOT NULL GROUP BY t.season`, cf.params).map((r) => [r.season, r]));
  if (!Object.keys(cov).length) return "";
  const covItems = seasonSpan(Object.keys(cov)).map((s) => {
    const r = cov[s];
    return { label: s, short: shortSeason(s), value: r && r.games ? r.games : null,
      tip: [s, r ? (r.games ? `${fmt(r.games)} games` : "No game scores recorded") : "No tournaments found", r ? `${r.n} tournament${r.n === 1 ? "" : "s"}` : ""] };
  });
  return `<div class="sec"><h2>Coverage by season <small>games and events recorded</small></h2>
      ${legendHtml([["Games recorded (left axis)", "#c9c3b0"], ["Events (right axis)", CC.navy]])}${dualSeriesChart(covItems.map((i) => ({ short: i.short, label: i.label, a: i.value, b: cov[i.label]?.n ?? null, tip: [i.label, i.value ? `${fmt(i.value)} games` : "No game scores recorded", cov[i.label] ? `${cov[i.label].n} event${cov[i.label].n === 1 ? "" : "s"}` : "No events found"] })), { sw: 34, h: 130, aria: "Games and events recorded per season" })}
      <p class="note">${covItems.find((i) => i.value) ? `Game scores could not be found for seasons before ${covItems.find((i) => i.value).label}, so those show events only. ` : ""}Gaps are seasons where no game scores were found, so older seasons are patchier than recent ones.</p>${tableToggle(`<table><thead><tr><th>Season</th><th class="n">Tournaments</th><th class="n">Games</th></tr></thead><tbody>${[...covItems].reverse().map((i) => { const r = cov[i.label]; return `<tr><td>${L.season(i.label)}</td><td class="n num">${r ? r.n : "–"}</td><td class="n num">${r?.games ? fmt(r.games) : "–"}</td></tr>`; }).join("")}</tbody></table>`)}</div>`;
}

function about() {
  const n = one(`SELECT (SELECT COUNT(*) FROM tournaments) t,
      (SELECT COUNT(*) FROM tournaments WHERE n_games > 0) tg,
      (SELECT COUNT(*) FROM tournaments WHERE COALESCE(n_games, 0) = 0 AND id IN (SELECT tournament_id FROM standings)) so,
      (SELECT COUNT(*) FROM games) g,
      (SELECT COUNT(*) FROM clubs WHERE id IN (SELECT club_id FROM teams)) c,
      (SELECT COUNT(*) FROM teams) tm,
      (SELECT MIN(year) FROM tournaments) y0, (SELECT MAX(year) FROM tournaments WHERE n_games > 0) y1`);
  app.innerHTML = `<div class="pagehead"><h1>About this site</h1><p class="sub">An unofficial archive of UK Ultimate tournament results.</p></div>
    <div class="sec about-grid"><div class="about">
      <p>This site is an attempt to bring together every UK Ultimate tournament result we could find in one place: <b>${fmt(n.t)} tournaments</b>, <b>${fmt(n.g)} games</b>, <b>${fmt(n.c)} clubs</b> and <b>${fmt(n.tm)} teams</b>, from ${n.y0} to ${n.y1}.</p>
      <h2>Where it comes from</h2>
      <p>All of it comes from the tournament spreadsheets published by UK Ultimate over the years. Those sheets were never designed to be combined. Every organiser laid theirs out differently, team names were typed by hand, and a lot of older material is incomplete or has disappeared altogether. The data here was in quite a bad state when we started, and what you see is the result of a lot of tidying: our best effort, not a perfect record.</p>
      <h2>What we did to it</h2>
      <ul>
        <li>Read the results out of each spreadsheet with a mix of automatic extraction and manual checking.</li>
        <li>Merged the many spellings of the same club and team (for example "Clapham", "Clapham Ultimate" and "Clapham Open"), and worked out each team's gender and age group.</li>
        <li>Separated squads from the same club by number or name, so a club's first, second and "Dogs" teams stay distinct.</li>
        <li>Removed placeholder "BYE" entries, which are not real teams, and filled in missing tournament details such as season, surface and division where we could.</li>
      </ul>
      <h2>What to keep in mind</h2>
      <ul>
        <li><b>Some data is missing.</b> ${fmt(n.so)} tournaments here have a final standings table but no individual game scores, and some tournaments aren't here at all. Older seasons are patchier than recent ones.</li>
        <li><b>Records only count games we have.</b> Win percentages and goal difference are built from recorded scores, so a team's real record may be longer than the one shown. Medals and titles come from final standings, including events with no game scores.</li>
        <li><b>Mistakes will remain.</b> Scores, team names, divisions or the club a team is assigned to may be wrong. Treat totals and rankings as indicative, particularly for older seasons and events that were split into several divisions.</li>
        <li><b>How we group things.</b> Seasons run from October to August (2024-25 means autumn 2024 to summer 2025). When you filter by gender, "Open" also includes men's events. Age groups other than senior are shown next to the team name.</li>
        <li><b>Unofficial.</b> This site is not run by or endorsed by UK Ultimate. The original spreadsheets remain the official record.</li>
      </ul>
      <h2>Spotted something wrong?</h2>
      <p>Please do say so by raising an issue on GitHub. Corrections to team names, merged or split clubs, missing tournaments and wrong scores are all welcome, and this archive will keep improving as they are fixed.</p>
      <p><a class="report" href="${REPORT_URL}" target="_blank" rel="noopener">Raise an issue on GitHub →</a></p>
    </div>
    <aside class="about-side">
      <h2>The archive</h2>
      <div class="about-figs">
        <div><b>${fmt(n.t)}</b><span>Tournaments</span></div><div><b>${fmt(n.g)}</b><span>Games</span></div>
        <div><b>${fmt(n.c)}</b><span>Clubs</span></div><div><b>${fmt(n.tm)}</b><span>Teams</span></div>
        <div class="wide"><b>${n.y0}–${n.y1}</b><span>Years covered</span></div>
      </div>
      <div class="about-cta"><b>Spotted something wrong?</b><span>Corrections are welcome.</span><a class="report" href="${REPORT_URL}" target="_blank" rel="noopener">Raise an issue on GitHub →</a></div>
    </aside></div>
    ${coverageBlock({})}`;
}

/* Bracket / list toggle for knockout sections. */
function setKbView(btn, view) {
  const kb = btn.closest(".kb");
  kb.dataset.view = view;
  kb.querySelectorAll(".kb-tools button").forEach((b) => b.classList.toggle("on", b === btn));
}
/* Hovering a team in a bracket traces its games; the rest fade. */
function clearBracketHl(svg) { svg.classList.remove("dim"); delete svg.dataset.hl; svg.querySelectorAll(".hl").forEach((n) => n.classList.remove("hl")); }
document.addEventListener("mouseover", (e) => {
  const el = e.target.closest?.(".bk-svg [data-team]");
  if (!el) return;
  const svg = el.closest(".bk-svg"), id = el.dataset.team;
  if (svg.dataset.hl === id) return;
  clearBracketHl(svg);
  svg.dataset.hl = id; svg.classList.add("dim");
  svg.querySelectorAll(`[data-team="${id}"]`).forEach((n) => n.classList.add("hl"));
});
document.addEventListener("mouseout", (e) => {
  const svg = e.target.closest?.(".bk-svg");
  if (!svg || svg.contains(e.relatedTarget)) return;
  clearBracketHl(svg);
});

/* ---------- router ---------- */
const routes = { "": home, tournaments, tournament, season: seasons, seasons, clubs, club, team, h2h, stats, about };
let lastPath = null;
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
  userSet = false;
  const samePage = lastPath === here;
  lastPath = here;
  const section = { tournament: "tournaments", season: "seasons", club: "clubs", team: "clubs", h2h: "clubs" }[r.parts[0]] || r.parts[0] || "";
  document.querySelectorAll(".top nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#/" + section));
  if (!samePage) window.scrollTo(0, 0);
  try { (routes[r.parts[0] || ""] || home)(r); setTitle(); scopeHeaders(); addRowFilters(); addSorting(); app.querySelectorAll(".chart-wrap").forEach((w) => { w.scrollLeft = w.scrollWidth; }); }
  catch (e) { console.error(e); app.innerHTML = `<p class="empty">Something went wrong: ${esc(e.message)}</p>`; }
}
/* Top-nav / brand clicks start the destination with clean filters; filters only persist while you stay within a page. */
document.querySelector(".top").addEventListener("click", (e) => { if (e.target.closest("a")) saveSticky({}); });
window.addEventListener("hashchange", route);

/* Fetch the DB with a progress readout. "no-cache" makes the browser revalidate (ETag), so a data update is never served stale. */
async function fetchDb(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = +res.headers.get("Content-Length") || 0;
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
    const [SQL, buf] = await Promise.all([initSqlJs({ locateFile: (f) => `vendor/${f}` }), fetchDb("data/uku-web.db")]);
    db = new SQL.Database(buf);
    createViews();
    chartsInit();
    route();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<p class="empty" role="alert">Couldn't load the results (${esc(e.message)}). This can happen on a slow or blocked connection. <button type="button" onclick="location.reload()">Try again</button></p>`;
  }
})();
