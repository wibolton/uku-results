import { ENTRIES, L, SECTION_COLOURS, esc, fmt, gd, join2, label, medalLegend, nonSenior, one, ordinal, parseHash, pct, q, seasonSpan, shortSeason } from "./core";
import { filterSql } from "./filters";
import { CC, genderColour, legendHtml, placementChart, segmentRows, tableToggle, winLineChart } from "./charts";
"use strict";
/* Shared building blocks used by several pages: tournament table, titles, records, season tables. */

/* ---------- tournament table ---------- */
/* Show only the first N table rows (by CSS, so sorting keeps working) with a button to expand. A row-filter search expands it too. */
const COLLAPSE_N = 5;
export const collapseOpen = (n) => (n > COLLAPSE_N ? '<div class="collapsible">' : "<div>");
export const collapseClose = (n) => (n > COLLAPSE_N ? `<button type="button" class="more-toggle" aria-expanded="false" onclick="const w=this.closest('.collapsible');const o=w.classList.toggle('open');this.setAttribute('aria-expanded',o);this.textContent=o?'Show fewer':'Show all ${n}'">Show all ${n}</button></div>` : "</div>");
export function tournamentTable(rows, { showSeason = true, collapseAfter = null }: { showSeason?: boolean; collapseAfter?: number | null } = {}) {
  if (!rows.length) return '<p class="empty">No tournaments match these filters.</p>';
  return `<table class="tourn"><thead><tr><th>Tournament</th>${showSeason ? "<th>Season</th>" : ""}<th>Division</th><th>Champion</th><th class="n">Teams</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr${collapseAfter != null && i >= collapseAfter ? ' class="more"' : ""}><td class="team t-name">${L.t(r.id, r.name)}</td>${showSeason ? `<td class="t-season">${L.season(r.season)}</td>` : ""}
      <td class="tag t-div">${esc(join2([label(r.category), label(r.gender), nonSenior(r.age_category), r.tier, r.pitch_type]))}</td>
      <td class="team t-champ">${r.champ ? L.team(r.champ_club, r.champ, r.champ_g, r.champ_a) : '<span class="dim">–</span>'}</td><td class="n num t-n">${r.n_teams ? fmt(r.n_teams) : '<span class="dim">–</span>'}</td></tr>`).join("")}
    </tbody></table>`;
}
export const TCOLS = `t.id, t.name, t.season, t.category, t.gender, t.age_category, t.pitch_type, t.tier, t.n_games,
  COALESCE(NULLIF((SELECT COUNT(*) FROM standings st WHERE st.tournament_id = t.id), 0),
           (SELECT COUNT(*) FROM (SELECT home_team_id x FROM games WHERE tournament_id = t.id UNION SELECT away_team_id FROM games WHERE tournament_id = t.id))) n_teams`;

/* ---------- views ---------- */
export const SCOPE = ["div", "gender", "pitch"];
export function qhref2(changes) {
  const { parts, query } = parseHash();
  for (const [k, v] of Object.entries(changes as Record<string, string>)) { if (v) query[k] = v; else delete query[k]; }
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
function titlesTable(query, extraWhere: any[] = [], extraParams: any[] = [], limit = 10) {
  const f = filterSql(query, extraWhere);
  const rows = q(`SELECT c.id, c.name, SUM(s.rank = 1) gold, SUM(s.rank <= 3) podium, COUNT(*) apps
      FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${f.where}
      GROUP BY c.id HAVING gold > 0 ORDER BY gold DESC, podium DESC, apps DESC LIMIT ${limit}`, [...extraParams, ...f.params]);
  if (!rows.length) return '<p class="empty">No titles recorded for these filters.</p>';
  return `<table><thead><tr><th>Club</th><th class="n">1st</th><th class="n">Top 3</th><th class="n">Entries</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="n num">${r.gold}</td><td class="n num">${r.podium}</td><td class="n num dim">${r.apps}</td></tr>`).join("")}</tbody></table>`;
}

/* Medal chart: stacked gold/silver/bronze bars for the clubs with most titles, with the plain table collapsed beneath. */
export function titlesBlock(query, extraWhere: any[] = [], extraParams: any[] = [], limit = 10) {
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
export function seasonRows(whoSql, id, cond, fp, desc) {
  const rows = q(`SELECT t.season, MIN(t.year) y, COUNT(DISTINCT e.tournament_id) events, COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd
      FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id
      LEFT JOIN results r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id
      WHERE ${whoSql} = ? AND t.season IS NOT NULL ${cond} GROUP BY t.season ORDER BY y ${desc ? "DESC" : ""}, t.season ${desc ? "DESC" : ""}`, [id, ...fp]);
  const medals = Object.fromEntries(q(`SELECT t.season, SUM(s.rank = 1) gold, SUM(s.rank = 2) silver, SUM(s.rank = 3) bronze
      FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id WHERE ${whoSql} = ? AND t.season IS NOT NULL ${cond} GROUP BY t.season`, [id, ...fp]).map((m) => [m.season, m]));
  return rows.map((r) => ({ ...r, gold: medals[r.season]?.gold || 0, silver: medals[r.season]?.silver || 0, bronze: medals[r.season]?.bronze || 0 }));
}
/* Win % per season as columns, with first/second/third-place finishes as medal dots underneath. Expects oldest season first. */
export function seasonTimeline(rowsAsc) {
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
export const seasonTable = (rows) => `<table class="season-tbl"><thead><tr><th>Season</th><th class="n" title="First places">1st</th><th class="n" title="Second places">2nd</th><th class="n" title="Third places">3rd</th><th class="n">Games</th><th class="n">W–L</th><th class="n">Win %</th><th class="n">GD</th></tr></thead><tbody>
  ${rows.map((x) => `<tr><td>${L.season(x.season)}</td>${med(x.gold, "medal g")}${med(x.silver, "medal s")}${med(x.bronze, "medal b")}<td class="n num dim">${x.g || "–"}</td><td class="n num">${x.g ? `${x.w}–${x.l}` : "–"}</td><td class="n num">${x.g ? `${pct(x.w / x.g)}<span class="wl"><i style="width:${(x.w / x.g) * 100}%"></i></span>` : "–"}</td><td class="n num">${x.g ? gd(x.gd) : "–"}</td></tr>`).join("")}</tbody></table>`;
export function recordTable(query, extraWhere: any[] = [], extraParams: any[] = [], { limit = 40, minGames = 5 } = {}) {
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
  const th = (label, key, active?, title?) => `<th class="n${active ? " sorted" : ""}"><a href="${qhref("sort", key)}" title="${title || "Sort by " + label}">${label}${active ? " ▾" : ""}</a></th>`;
  return `<table class="season-t"><thead><tr><th>#</th><th>Club</th>${th("Medals", "medals", sort === "medals", "Sort by gold, then silver, then bronze")}<th class="n" title="First places">1st</th><th class="n" title="Second places">2nd</th><th class="n" title="Third places">3rd</th><th class="n">Games</th><th class="n">W–L</th>${th("Win %", "", sort === "win")}<th class="n">PF–PA</th>${th("GD", "gd", sort === "gd")}<th class="n">GD/game</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td class="dim">${i + 1}</td><td class="team">${L.club(r.id, r.name)}</td><td class="n num dim">${r.gold + r.silver + r.bronze || "–"}</td>${med(r.gold, "medal g")}${med(r.silver, "medal s")}${med(r.bronze, "medal b")}<td class="n num dim">${r.g}</td><td class="n num">${r.w}–${r.l}</td>
      <td class="n num">${pct(r.win)}<span class="wl"><i style="width:${r.win * 100}%"></i></span></td><td class="n num dim">${r.pf}–${r.pa}</td><td class="n num">${gd(r.gd)}</td><td class="n num">${(r.gd / r.g > 0 ? "+" : "") + (r.gd / r.g).toFixed(1)}</td></tr>`).join("")}</tbody></table>
    <p class="note" style="margin-top:8px">${minGames}+ games · medals = 1st/2nd/3rd place finishes, including events with standings only · intra-club games excluded · GD = points scored minus points conceded. Win % counts drawn games as not won, so it can be lower than W–L suggests.</p>`;
}

/* Finishing position per tournament over time (rank 1 at the top). `history` rows need season, rank, field, id, name, tg. */
export function placementBlock(history, withTeam = false) {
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
export function opponentBars(opps) {
  return segmentRows(opps.map((o) => ({
    label: o.label, action: o.action,
    parts: [{ n: o.w || 0, colour: CC.win }, { n: Math.max(0, o.g - (o.w || 0) - (o.l || 0)), colour: CC.silver }, { n: o.l || 0, colour: CC.loss }],
    text: `${o.w || 0}–${o.l || 0}`,
    tip: [o.name, `Won ${o.w || 0}, lost ${o.l || 0}${o.g - (o.w || 0) - (o.l || 0) > 0 ? `, drew ${o.g - (o.w || 0) - (o.l || 0)}` : ""}`, `${o.g} games`],
  })), {}) + legendHtml([["Won", CC.win], ["Drawn", CC.silver], ["Lost", CC.loss]]);
}

/* "Data last updated" date, written into the snapshot by web/build_data.py. */
export function updatedNote() {
  let d; try { d = one("SELECT value v FROM meta WHERE key = 'updated'").v; } catch { return ""; }
  const t = d && new Date(d + "T12:00:00");
  return t && !isNaN(t) ? ` <span class="updated">Data last updated ${t.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.</span>` : "";
}
