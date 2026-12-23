import { ENTRIES, STICKY, allSeasons, app, divClass, esc, figures, fmt, gKey, head, join2, jumpNav, label, metaList, noMatches, nonSenior, notFound, one, plural, q } from "../core";
import { CHAMP_SQL, bindFilters, filterBar, filterSql } from "../filters";
import { SCOPE, TCOLS, recordTable, titlesBlock, tournamentTable, yearStrip } from "../shared";
import { tournaments } from "./home";
import { tournament } from "./tournament";
/* Page: seasons. */

/* ---------- national champions ---------- */
/* Two tables: adults, then juniors. Each is made of levels (Club, U17 ...), one row per surface, one column per division. */
const LEVELS: [string, (r) => boolean][][] = [
  [["Club", (r) => r.category === "club" && !nonSenior(r.age_category)], ["University", (r) => r.category === "university"], ["Masters", (r) => r.age_category === "masters"]],
  ["U20", "U17", "U14"].map((a) => [a, (r) => r.age_category === a]),
];
const SURFACES = ["indoor", "outdoor", "beach"];
const DIVS = [["open", "Open"], ["women", "Women's"], ["mixed", "Mixed"]];
/* The data decides what a national championship is; a region's own "Nationals" is not one. */
const isNational = (r) => r.tournament_type === "Nationals" && !r.region;
const isTop = (r) => !r.tier || r.tier === "Div 1";
/* What tells an event apart from the usual one in its place: a month, or the schools' own championship. */
const qualifier = (r) => (/\bSchools\b/.test(r.name) ? "Schools" : (r.name.match(/\(([A-Z][a-z]+)\)/) || [])[1] || "");

/* `gaps`: say so when only a lower division is recorded (not when the page is filtered to one tier). */
function championsSection(rows, gaps) {
  const nationals = rows.filter((r) => isNational(r) && (isTop(r) || gaps));
  const cell = (events) => {
    const top = events.filter(isTop);
    if (!events.length) return '<span class="none" aria-hidden="true">–</span><span class="sr">None recorded</span>';
    if (!top.length) return '<span class="none">No winner recorded</span>';
    return top.map((r) => `<a href="#/tournament/${r.id}">${r.champ ? `<b>${esc(r.champ.replace(/ (?=\d$)/, r.age_category === "senior" ? " " : "\u00a0"))}</b>` : '<span class="none">No winner recorded</span>'}${qualifier(r) ? ` <small>${esc(qualifier(r))}</small>` : ""}</a>`).join("");
  };
  const tables = LEVELS.map((levels) => {
    const mine = nationals.filter((r) => levels.some(([, is]) => is(r)));
    const divs = DIVS.filter(([k]) => mine.some((r) => gKey(r.gender) === k));  // no column for a division nobody played
    const body = levels.map(([name, is]) => {
      const events = mine.filter(is), surfaces = SURFACES.filter((s) => events.some((r) => r.pitch_type === s));
      return surfaces.length ? `<tbody><tr class="level"><th colspan="${divs.length + 1}" scope="rowgroup">${name}</th></tr>${surfaces.map((s) =>
        `<tr><th scope="row">${label(s)}</th>${divs.map(([k]) => `<td>${cell(events.filter((r) => r.pitch_type === s && gKey(r.gender) === k))}</td>`).join("")}</tr>`).join("")}</tbody>` : "";
    }).join("");
    return body && `<table class="champs"><thead><tr><td></td>${divs.map(([k, name]) => `<th scope="col"><span class="mark ${divClass(k)}">${name}</span></th>`).join("")}</tr></thead>${body}</table>`;
  }).filter(Boolean);
  return tables.length ? `<section class="sec champions" id="s-champions"><h2>National champions</h2><div class="champ-tables">${tables.join("")}</div></section>` : "";
}

export function seasons({ parts, query }) {
  const all = [...allSeasons()].reverse();  // latest first
  const season = parts[1] || all[0], at = all.indexOf(season);
  if (at < 0) return notFound("Season");
  const sf = filterSql(query, ["t.season = ?"]);
  const rows = q(`SELECT ${TCOLS}, t.region, t.tournament_type, ${CHAMP_SQL} FROM tournaments t ${sf.where} ORDER BY t.category, COALESCE(t.age_category, 'senior') != 'senior', t.age_category, t.gender, t.name`, [season, ...sf.params]);
  const st = one(`SELECT COUNT(DISTINCT t.id) n, COUNT(g.id) games, COALESCE(SUM(g.home_score + g.away_score), 0) goals FROM tournaments t LEFT JOIN games g ON g.tournament_id = t.id WHERE t.season = ?`, [season]);
  const clubsN = one(`SELECT COUNT(DISTINCT tm.club_id) n FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id WHERE t.season = ?`, [season]).n;
  const qs = new URLSearchParams(Object.entries(query as Record<string, string>).filter(([k]) => STICKY.includes(k) || k === "tier")).toString();
  const groups: Record<string, any> = {};
  for (const r of rows) (groups[join2([label(r.category) || "Other", nonSenior(r.age_category)])] ||= []).push(r);
  const step = (s, text, cls) => (s ? `<a class="${cls}" href="#/season/${s}${qs ? "?" + qs : ""}">${text} ${esc(s)}</a>` : "");
  // Categories start folded so the club table is not buried; a short list stays open. A single category needs no fold:
  // it is a plain table, whose heading lines up with the medal table's.
  const open = rows.length <= 12, single = Object.keys(groups).length === 1;
  const champions = open || single ? "" : championsSection(rows, !query.tier);
  const groupHtml = ([g, rs]) => single ? tournamentTable(rs, { showSeason: false, title: esc(g) }) : `<details class="season-group"${open ? " open" : ""}><summary><h3>${esc(g)}</h3><span>${plural(rs.length, "tournament")}</span></summary>${tournamentTable(rs, { showSeason: false })}</details>`;
  app.innerHTML = head({
    crumbs: [["Seasons"]], title: `${esc(season)}`, meta: metaList([step(all[at + 1], "Previous:", "prev"), step(all[at - 1], "Next:", "next")]),
    aside: figures([[fmt(st.n), st.n === 1 ? "Tournament" : "Tournaments"], [fmt(clubsN), "Clubs"], ...(st.games ? [[fmt(st.games), "Games"], [fmt(st.goals), "Goals"]] : [])]),
    foot: yearStrip(season, qs ? "?" + qs : ""),
  })
    + filterBar(query, { only: [...SCOPE, "tier"], within: { sql: "season = ?", params: [season] } })
    + jumpNav([champions && ["s-champions", "Champions"], ["s-events", "Tournaments"], ["s-medals", "Medals"], st.games && ["s-table", "Club table"]])
    + champions
    + `<div class="split wide-main"><section class="sec" id="s-events"><h2>Tournaments and champions</h2>${Object.entries(groups).map(groupHtml).join("") || noMatches("tournaments")}</section>
      <section class="sec" id="s-medals"><h2>Medal table</h2>${titlesBlock(query, ["t.season = ?"], [season])}</section></div>`
    + (st.games ? `<section class="sec" id="s-table"><h2>Club table</h2>${recordTable(query, ["t.season = ?"], [season])}</section>`
      : '<p class="note gap">No game scores survive for this season, so there is no win and loss table. Results come from final standings.</p>');
  bindFilters();
}
