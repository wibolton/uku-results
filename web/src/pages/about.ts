import { columnChart, tableToggle } from "../charts";
import { L, REPORT_URL, allSeasons, app, figures, fmt, one, plural, q, seasonSpan, shortSeason } from "../core";
import { filterSql } from "../filters";
import { slotWidth } from "../shared";
import { tournaments } from "./home";
import { tournament } from "./tournament";
import { seasons } from "./seasons";
import { club, clubs, team } from "./clubs";
/* Page: about (and the data-coverage block). */

/* Games and events recorded per season (a data-coverage view, shown on About rather than the home page). */
function coverageBlock(query) {
  const { season: _season, ...allSeasonsQuery } = query;  // all seasons, whatever season is picked
  const cf = filterSql(allSeasonsQuery);
  const cov = Object.fromEntries(q(`SELECT t.season, COUNT(DISTINCT t.id) n, COUNT(g.id) games FROM tournaments t LEFT JOIN games g ON g.tournament_id = t.id ${cf.where ? cf.where + " AND" : "WHERE"} t.season IS NOT NULL GROUP BY t.season`, cf.params).map((r) => [r.season, r]));
  if (!Object.keys(cov).length) return "";
  const span = seasonSpan(Object.keys(cov)), sw = slotWidth(span.length);
  const chart = (key, word, aria) => columnChart(span.map((s) => { const r = cov[s], v = r && r[key]; return { label: s, short: shortSeason(s), value: v || null, tip: [s, v ? plural(v, word) : `No ${word === "game" ? "game scores" : "tournaments"} found`] }; }), { sw, h: 110, aria });
  const first = span.find((s) => cov[s]?.games);
  return `<section class="sec"><h2>Coverage by season</h2>
      <h3>Tournaments</h3>${chart("n", "tournament", "Tournaments recorded per season")}<h3>Games with scores</h3>${chart("games", "game", "Games recorded per season")}
      <p class="note">${first ? `Game scores could not be found for seasons before ${first}, so those have final standings only.` : ""}</p>${tableToggle(`<table><thead><tr><th>Season</th><th class="n">Tournaments</th><th class="n">Games</th></tr></thead><tbody>${[...span].reverse().map((s) => { const r = cov[s]; return `<tr><td>${L.season(s)}</td><td class="n num">${r ? r.n : "–"}</td><td class="n num">${r?.games ? fmt(r.games) : "–"}</td></tr>`; }).join("")}</tbody></table>`)}</section>`;
}

export function about() {
  const n = one(`SELECT (SELECT COUNT(*) FROM tournaments) t,
      (SELECT COUNT(*) FROM tournaments WHERE n_games > 0) tg,
      (SELECT COUNT(*) FROM tournaments WHERE COALESCE(n_games, 0) = 0 AND id IN (SELECT tournament_id FROM standings)) so,
      (SELECT COUNT(*) FROM games) g,
      (SELECT COUNT(*) FROM clubs WHERE id IN (SELECT club_id FROM teams)) c,
      (SELECT COUNT(*) FROM teams) tm`);
  app.innerHTML = `<div class="pagehead"><h1>About this site</h1><p class="sub">An unofficial archive of UK Ultimate tournament results.</p></div>
    <div class="split wide-main about-grid"><div class="about">
      <p>This site is an attempt to bring together every UK Ultimate tournament result we could find in one place: <b>${fmt(n.t)} tournaments</b>, <b>${fmt(n.g)} games</b>, <b>${fmt(n.c)} clubs</b> and <b>${fmt(n.tm)} teams</b>, from the ${allSeasons()[0]} season to ${allSeasons().at(-1)}.</p>
      <h2>Where it comes from</h2>
      <p>All of it comes from the tournament spreadsheets published by UK Ultimate over the years. Each event was recorded on its own sheet, so layouts vary from one to the next, team names were entered by hand, and some older material is incomplete or no longer available. We've brought it all into one consistent format, and what you see is our best effort, not a perfect record.</p>
      <h2>What we did to it</h2>
      <ul>
        <li>Read the results out of each spreadsheet with a mix of automatic extraction and manual checking.</li>
        <li>Merged the many spellings of the same club and team (for example "Clapham", "Clapham Ultimate" and "Clapham Open"), and worked out each team's gender and age group.</li>
        <li>Counted student sides that played under a nickname with their university, where we know which one it was. The nickname is on the club's page and finds it in search, and an event's standings say when a team was entered under it.</li>
        <li>Separated squads from the same club by number or name, so a club's first, second and "Dogs" teams stay distinct.</li>
        <li>Removed placeholder "BYE" entries, which are not real teams, and filled in missing tournament details such as season, surface and division where we could.</li>
      </ul>
      <h2>What to keep in mind</h2>
      <ul>
        <li><b>Some data is missing.</b> ${fmt(n.so)} tournaments here have a final standings table but no individual game scores, and some tournaments aren't here at all. Older seasons are patchier than recent ones.</li>
        <li><b>Records only count games we have.</b> Win percentages and goal difference are built from recorded scores, so a team's real record may be longer than the one shown. Medals and titles come from final standings, including events with no game scores.</li>
        <li><b>Mistakes will remain.</b> Scores, team names, divisions or the club a team is assigned to may be wrong. Treat totals and rankings as indicative, particularly for older seasons and events that were split into several divisions.</li>
        <li><b>How we group things.</b> Seasons run from October to September (2024-25 means autumn 2024 to summer 2025). When you filter by gender, "Open" also includes men's events. Age groups other than senior are shown next to the team name.</li>
        <li><b>Unofficial.</b> This site is not run by or endorsed by UK Ultimate. The original spreadsheets remain the official record.</li>
      </ul>
    </div>
    <aside class="about-side">
      ${figures([[fmt(n.t), "Tournaments"], [fmt(n.g), "Games"], [fmt(n.c), "Clubs"], [fmt(n.tm), "Teams"]])}
      <div class="about-cta"><b>Spotted something wrong?</b><span>Corrections are welcome.</span><a class="report" href="${REPORT_URL}" target="_blank" rel="noopener">Raise an issue on GitHub</a></div>
    </aside></div>
    ${coverageBlock({})}`;
}
