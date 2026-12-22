import { STICKY, app, esc, fmt, head, join, join2, label, nonSenior, one, q } from "../core";
import { CHAMP_SQL, bindFilters, filterBar, filterSql, seasonPicker } from "../filters";
import { SCOPE, TCOLS, recordTable, titlesBlock, tournamentTable } from "../shared";
"use strict";
/* Page: seasons. */

export function seasons({ parts, query }) {
  const all = q("SELECT DISTINCT season FROM tournaments WHERE season IS NOT NULL ORDER BY year DESC, season DESC").map((r) => r.season);
  const season = parts[1] || all[0];
  const sf = filterSql(query, ["t.season = ?"]);
  const rows = q(`SELECT ${TCOLS}, ${CHAMP_SQL} FROM tournaments t ${sf.where} ORDER BY t.category, t.age_category, t.gender, t.name`, [season, ...sf.params]);
  const st = one(`SELECT COUNT(DISTINCT t.id) n, COUNT(g.id) games FROM tournaments t LEFT JOIN games g ON g.tournament_id = t.id WHERE t.season = ?`, [season]);
  const clubsN = one(`SELECT COUNT(DISTINCT tm.club_id) n FROM results r JOIN teams tm ON tm.id = r.team_id JOIN tournaments t ON t.id = r.tournament_id WHERE t.season = ?`, [season]).n;
  const seasonQs = (() => { const qs = new URLSearchParams(Object.fromEntries(Object.entries(query as Record<string, string>).filter(([k]) => STICKY.includes(k) || k === "tier"))).toString(); return qs ? "?" + qs : ""; })();
  const groups: Record<string, any> = {};
  for (const r of rows) (groups[join2([label(r.category) || "Other", nonSenior(r.age_category)])] ||= []).push(r);
  app.innerHTML = head("Season", esc(season), join([`${fmt(st.n)} tournaments`, `${fmt(clubsN)} clubs`]))
    + seasonPicker(all, season, seasonQs)
    + filterBar(query, { only: [...SCOPE, "tier"], within: { sql: "season = ?", params: [season] } })
    + `<section class="sec"><h2>Medal table <small>first, second and third places</small></h2>${titlesBlock(query, ["t.season = ?"], [season])}</section>`
    + `<section class="sec"><h2>Season table <small>win % and goal difference</small></h2>${recordTable(query, ["t.season = ?"], [season])}</section>`
    + `<section class="sec"><h2>Tournaments</h2>${Object.entries(groups).map(([g, rs]) => `<div class="group-h">${esc(g)}</div>${tournamentTable(rs, { showSeason: false })}`).join("") || '<p class="empty">Nothing recorded for these filters.</p>'}</section>`;
  bindFilters();
}
