import { ENTRIES, STICKY, allSeasons, app, bareName, divClass, esc, figures, fmt, head, join2, jumpNav, label, metaList, noMatches, nonSenior, notFound, one, plural, q } from "../core";
import { CHAMP_SQL, bindFilters, filterBar, filterSql } from "../filters";
import { SCOPE, TCOLS, recordTable, titlesBlock, tournamentTable, yearStrip } from "../shared";
import { tournaments } from "./home";
import { tournament } from "./tournament";
/* Page: seasons. */

export function seasons({ parts, query }) {
  const all = [...allSeasons()].reverse();  // latest first
  const season = parts[1] || all[0], at = all.indexOf(season);
  if (at < 0) return notFound("Season");
  const sf = filterSql(query, ["t.season = ?"]);
  const rows = q(`SELECT ${TCOLS}, t.region, ${CHAMP_SQL} FROM tournaments t ${sf.where} ORDER BY t.category, COALESCE(t.age_category, 'senior') != 'senior', t.age_category, t.gender, t.name`, [season, ...sf.params]);
  const st = one(`SELECT COUNT(DISTINCT t.id) n, COUNT(g.id) games, COALESCE(SUM(g.home_score + g.away_score), 0) goals FROM tournaments t LEFT JOIN games g ON g.tournament_id = t.id WHERE t.season = ?`, [season]);
  const clubsN = one(`SELECT COUNT(DISTINCT tm.club_id) n FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id WHERE t.season = ?`, [season]).n;
  const qs = new URLSearchParams(Object.entries(query as Record<string, string>).filter(([k]) => STICKY.includes(k) || k === "tier")).toString();
  const groups: Record<string, any> = {};
  for (const r of rows) (groups[join2([label(r.category) || "Other", nonSenior(r.age_category)])] ||= []).push(r);
  const step = (s, text, cls) => (s ? `<a class="${cls}" href="#/season/${s}${qs ? "?" + qs : ""}">${text} ${esc(s)}</a>` : "");
  // Categories start folded so the club table is not buried; a short list stays open. A single category needs no fold:
  // it is a plain table, whose heading lines up with the medal table's.
  const open = rows.length <= 12, single = Object.keys(groups).length === 1;
  const nationals = open || single ? [] : rows.filter((r) => r.champ && !r.region && /\bNationals\b/.test(r.name) && !/\bNot The\b/i.test(r.name) && (!r.tier || r.tier === "Div 1"));
  const senior = nationals.filter((r) => !nonSenior(r.age_category)), shown = senior.length ? senior : nationals;
  const event = (r) => esc(bareName(r.name, r.season).replace(/ Nationals\b/, "").replace(/, Div 1$/, ""));
  const champions = shown.length ? `<section class="sec champions"><h2>${senior.length && senior.length < nationals.length ? "Senior national champions" : "National champions"}</h2><ol class="roll">${shown.map((r) =>
    `<li><a href="#/tournament/${r.id}"><small class="mark ${divClass(r.gender)}">${event(r)}</small><b>${esc(r.champ)}</b></a></li>`).join("")}</ol></section>` : "";
  const groupHtml = ([g, rs]) => single ? tournamentTable(rs, { showSeason: false, title: esc(g) }) : `<details class="season-group"${open ? " open" : ""}><summary><h3>${esc(g)}</h3><span>${plural(rs.length, "tournament")}</span></summary>${tournamentTable(rs, { showSeason: false })}</details>`;
  app.innerHTML = head({
    crumbs: [["Seasons"]], title: `${esc(season)}`, meta: metaList([step(all[at + 1], "Previous:", "prev"), step(all[at - 1], "Next:", "next")]),
    aside: figures([[fmt(st.n), st.n === 1 ? "Tournament" : "Tournaments"], [fmt(clubsN), "Clubs"], ...(st.games ? [[fmt(st.games), "Games"], [fmt(st.goals), "Goals"]] : [])]),
    foot: yearStrip(season, qs ? "?" + qs : ""),
  })
    + filterBar(query, { only: [...SCOPE, "tier"], within: { sql: "season = ?", params: [season] } })
    + jumpNav([["s-events", "Tournaments"], ["s-medals", "Medals"], st.games && ["s-table", "Club table"]])
    + champions
    + `<div class="split wide-main"><section class="sec" id="s-events"><h2>Tournaments and champions</h2>${Object.entries(groups).map(groupHtml).join("") || noMatches("tournaments")}</section>
      <section class="sec" id="s-medals"><h2>Medal table</h2>${titlesBlock(query, ["t.season = ?"], [season])}</section></div>`
    + (st.games ? `<section class="sec" id="s-table"><h2>Club table</h2>${recordTable(query, ["t.season = ?"], [season])}</section>`
      : '<p class="note gap">No game scores survive for this season, so there is no win and loss table. Results come from final standings.</p>');
  bindFilters();
}
