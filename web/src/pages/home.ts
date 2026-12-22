import { tournamentTable } from "../shared";
import { app, esc, fmt, one, q, wordLike } from "../core";
import { CHAMP_SQL, bindFilters, filterBar, filterSql, seasonPicker } from "../filters";
import { SCOPE, TCOLS, titlesBlock, updatedNote } from "../shared";
"use strict";
/* Pages: home and tournaments list. */

export function home({ query }) {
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
      <p>Results, standings and scores from UK Ultimate tournaments, ${c.y0} to ${c.y1}. Browse by club, season or division.${updatedNote()}</p>
      <div class="searchbox"><input type="search" id="gs" placeholder="Search clubs and tournaments" autocomplete="off"><div id="sr" class="results" hidden></div></div>
      <div class="figures"><div><b>${fmt(c.t)}</b><span>Tournaments</span></div><div><b>${fmt(c.c)}</b><span>Clubs</span></div><div><b>${fmt(c.g)}</b><span>Games</span></div><div><b>${fmt(c.goals)}</b><span>Goals</span></div></div>
    </div></div>
    <section class="sec"><h2>Browse by season</h2>${seasonPicker(seasons)}</section>
    <section class="sec"><h2>Latest results <small><a href="#/tournaments">All tournaments →</a></small></h2>${filterBar(query, { only: [...SCOPE, "season", "tier", "type"] })}${recent.length ? `<div class="latest">${tournamentTable(recent, { collapseAfter: 5 })}${recent.length > 5 ? `<button type="button" class="more-toggle" onclick="const w=this.closest('.latest');w.classList.toggle('open');this.textContent=w.classList.contains('open')?'Show fewer':'Show ${recent.length - 5} more'">Show ${recent.length - 5} more</button>` : ""}</div>` : '<p class="empty">Nothing for these filters.</p>'}</section>
    <section class="sec"><h2>Most titles, all time <small><a href="#/stats">More stats →</a></small></h2>
      ${titlesBlock(allSeasonsQuery)}</section>`;
  bindFilters();
  const box = document.getElementById("sr")!;
  document.getElementById("gs")!.addEventListener("input", (e) => {
    const t = (e.target as HTMLInputElement).value.trim();
    if (t.length < 2) { box.hidden = true; return; }
    const like = `%${t}%`;
    const clubs = (() => { const w = wordLike("name", t); return q(`SELECT id, name, club_type FROM clubs WHERE ${w.sql} AND id IN (SELECT club_id FROM teams) ORDER BY name LIMIT 6`, w.params); })();
    const ts = (() => { const w = wordLike("name", t); return q(`SELECT id, name, season FROM tournaments WHERE ${w.sql} ORDER BY year DESC LIMIT 6`, w.params); })();
    box.innerHTML = clubs.map((r) => `<a href="#/club/${r.id}"><span>${esc(r.name)}</span><small>${esc(r.club_type || "club")}</small></a>`).join("")
      + ts.map((r) => `<a href="#/tournament/${r.id}"><span>${esc(r.name)}</span><small>${esc(r.season || "")}</small></a>`).join("");
    box.hidden = !box.innerHTML;
  });
}

export function tournaments({ query }) {
  const extra: any[] = [], ep: any[] = [];
  if (query.q) { const w = wordLike("t.name", query.q); extra.push(w.sql); ep.push(...w.params); }
  const f = filterSql(query, extra);
  const rows = q(`SELECT ${TCOLS}, ${CHAMP_SQL} FROM tournaments t ${f.where} ORDER BY t.year DESC, t.name`, [...ep, ...f.params]);
  app.innerHTML = `<div class="pagehead"><h1>Tournaments</h1><p class="sub">${fmt(rows.length)} tournaments</p></div>${filterBar(query, { search: true })}<div class="sec" style="margin-top:14px">${tournamentTable(rows)}</div>`;
  bindFilters();
}
