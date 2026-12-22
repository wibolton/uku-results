import { filterSql } from "../filters";
import { L, REPORT_URL, app, fmt, one, q, seasonSpan, shortSeason } from "../core";
import { CC, dualSeriesChart, legendHtml, tableToggle } from "../charts";
"use strict";
/* Page: about (and the data-coverage block). */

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

export function about() {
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
