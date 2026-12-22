import { allSeasons, app, esc, figures, fmt, head, label, noMatches, one, plural, q, wordLike } from "../core";
import { bindSearch } from "../search";
import { CHAMP_SQL, bindFilters, filterBar, filterSql } from "../filters";
import { SCOPE, TCOLS, titlesBlock, tournamentTable, updatedNote, yearStrip } from "../shared";
import { browseSwitch } from "./series";
import { tournament } from "./tournament";
import { club, clubs, team } from "./clubs";
import { stats } from "./stats";
/* Pages: home and tournaments list. */

export function home({ query }) {
  const c = one(`SELECT (SELECT COUNT(*) FROM tournaments) t, (SELECT COUNT(*) FROM games) g, (SELECT COALESCE(SUM(home_score + away_score), 0) FROM games) goals,
                        (SELECT COUNT(*) FROM clubs WHERE id IN (SELECT club_id FROM teams)) c`);
  const hf = filterSql(query, ["t.n_games > 0"]);
  const recent = q(`SELECT ${TCOLS}, ${CHAMP_SQL} FROM tournaments t ${hf.where} ORDER BY t.year DESC, t.id DESC LIMIT 12`, hf.params);
  const { season: _season, ...allSeasonsQuery } = query;  // the season filter applies to the list only, not the all-time titles
  app.innerHTML = `
    <div class="head hero"><div class="head-in"><div class="head-main">
      <h1>UK Ultimate results</h1>
      <p>Every tournament we could find since ${esc(allSeasons()[0].slice(0, 4))}: scores, standings and champions.${updatedNote()}</p>
      <div class="searchbox"><input type="search" id="gs" placeholder="Find your club, team or tournament" aria-label="Search clubs, teams and tournaments" autocomplete="off" enterkeyhint="go"><div id="sr" class="results" hidden></div></div>
      </div><div class="head-aside">${figures([[fmt(c.t), "Tournaments"], [fmt(c.c), "Clubs"], [fmt(c.g), "Games"], [fmt(c.goals), "Goals"]])}</div>
    </div>${yearStrip()}</div>
    ${filterBar(query, { only: SCOPE })}
    <div class="split wide-main">
      <section class="sec"><div class="sec-h"><h2>Latest results</h2><a href="#/tournaments">All tournaments</a></div>${tournamentTable(recent)}</section>
      <section class="sec"><div class="sec-h"><h2>Most titles</h2><a href="#/stats">More stats</a></div>${titlesBlock(allSeasonsQuery)}</section>
    </div>`;
  bindFilters();
  const input = document.getElementById("gs") as HTMLInputElement, box = document.getElementById("sr")!;
  bindSearch(input, box);
  const wrap = input.closest<HTMLElement>(".searchbox")!;
  wrap.addEventListener("focusout", (e) => { if (e.relatedTarget && !wrap.contains(e.relatedTarget as Node)) box.hidden = true; });
}

export function tournaments({ query }) {
  const extra: any[] = [], ep: any[] = [];
  if (query.q) { const w = wordLike("t.name", query.q); extra.push(w.sql); ep.push(...w.params); }
  const f = filterSql(query, extra);
  const rows = q(`SELECT ${TCOLS}, ${CHAMP_SQL} FROM tournaments t ${f.where} ORDER BY t.year DESC, t.name`, [...ep, ...f.params]);
  const groups = new Map<any, any>();
  for (const r of rows) { if (!groups.has(r.season)) groups.set(r.season, []); groups.get(r.season).push(r); }
  // The newest two seasons start open; a short result list (after filtering or searching) opens fully.
  const openAll = rows.length <= 60;
  app.innerHTML = `<div class="pagehead with-tool"><div><h1>Tournaments</h1><p class="sub">${plural(rows.length, "tournament")} in ${plural(groups.size, "season")}</p></div>${browseSwitch("tournaments", query)}</div>${filterBar(query, { search: "Tournament name", seasonRange: true })}
    ${rows.length ? [...groups].map(([s, rs], i) => {
      const games = rs.reduce((n, r) => n + (r.n_games || 0), 0);
      return `<details class="season-group"${openAll || i < 2 ? " open" : ""}><summary><h2>${esc(s || "Season unknown")}</h2><span>${plural(rs.length, "tournament")}${games ? `<span class="hide-s">, ${fmt(games)} games</span>` : ""}</span>${s ? `<a href="#/season/${encodeURIComponent(s)}">Season page</a>` : ""}</summary>${tournamentTable(rs, { showSeason: false })}</details>`;
    }).join("") : noMatches("tournaments")}`;
  bindFilters();
}
