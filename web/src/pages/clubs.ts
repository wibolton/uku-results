import { qhref2 } from "../shared";
import { bindFilters, ctypeSelect, ctypeSql, filterBar, filterSql } from "../filters";
import { ENTRIES, L, app, cap, esc, fmt, gd, head, join, join2, label, nonSenior, one, ordinal, pct, q, wordLike } from "../core";
import { SCOPE, collapseClose, collapseOpen, opponentBars, placementBlock, seasonRows, seasonTable, seasonTimeline } from "../shared";
import { CC, tableToggle, tipAttr } from "../charts";
"use strict";
/* Pages: clubs list, club, team. */

export function clubs({ query }) {
  const f = filterSql(query);
  const cond = f.where ? f.where.replace("WHERE ", "AND ") : "";
  const where = ["c.id IN (SELECT club_id FROM teams)"], params: any[] = [];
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
    <div class="sec" style="margin-top:14px"><table class="clubs-t"><thead><tr>${th("Club", "name", "")}<th>Type</th>${th("Events", "events")}${th("Games", "games")}${th("Titles", "titles")}${th("Win %", "win")}${th("GD", "gd")}</tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="tag">${esc(r.club_type || "")}</td><td class="n num">${fmt(r.tourneys)}</td><td class="n num">${fmt(r.games)}</td><td class="n num">${r.gold || '<span class="dim">–</span>'}</td><td class="n num">${r.games >= 10 ? pct(r.win) : '<span class="dim">–</span>'}</td><td class="n num">${r.games ? gd(r.gd) : "–"}</td></tr>`).join("")}
    </tbody></table></div>`;
  bindFilters();
}

/* Win / draw / loss bar for one pairing, scaled against the largest pairing shown (max = its games). */
const vsBar = (p, max) => {
  const d = p.g - p.w - p.l;
  const seg = (n, col) => (n > 0 ? `<i style="flex:${n};background:${col}"></i>` : "");
  return `<div class="vs-bar" style="width:${(p.g / max) * 100}%">${seg(p.w, CC.win)}${seg(d, CC.silver)}${seg(p.l, CC.loss)}</div>`;
};
export function club({ parts, query }) {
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
  const pairs = q(`SELECT tm.id tid, tm.name tname, o.id oid, o.name oname, o.club_id ocid, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l
      FROM results r JOIN teams tm ON tm.id = r.team_id JOIN teams o ON o.id = r.opp_id JOIN tournaments t ON t.id = r.tournament_id
      WHERE tm.club_id = ? AND o.club_id != tm.club_id ${cond} GROUP BY tm.id, o.id ORDER BY g DESC`, [id, ...fp]);
  const maxG = Math.max(...pairs.map((p) => p.g), 1);
  const vsSec = pairs.length && opps.length ? `<section class="sec"><h2>Head to head by team</h2>${opps.map((o) => {
      const ps = pairs.filter((p) => p.ocid === o.id);
      return ps.length ? `<details class="vs-group"><summary>${esc(o.name)}</summary><ul class="vs-list">${ps.map((p) => `<li><div class="vs-main"><span class="vs-names">${esc(p.tname)} v ${esc(p.oname)}</span><span class="dim">${p.g} ${p.g === 1 ? "game" : "games"} · ${p.w}–${p.l}</span><a class="h2h-link" href="#/h2h/${p.tid}/${p.oid}" aria-label="View head to head: ${esc(p.tname)} v ${esc(p.oname)}">Vs</a></div>${vsBar(p, maxG)}</li>`).join("")}</ul></details>` : "";
    }).join("")}</section>` : "";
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
    + `<section class="sec"><h2>Tournament history</h2>${collapseOpen(history.length)}<table class="hist"><thead><tr><th>Season</th><th>Tournament</th><th>Team</th><th class="n">Place</th><th class="n">W–L</th></tr></thead><tbody>
      ${history.map((h) => `<tr><td>${L.season(h.season)}</td><td class="team">${L.t(h.id, h.name)}</td><td class="team">${L.teamPage(h.team_id, h.team, h.tg, h.ta)}</td><td class="n rk"><span class="${h.rank && h.rank <= 3 ? "p" + h.rank : ""}">${h.rank ? ordinal(h.rank) : "–"}</span></td><td class="n num">${h.g ? `${h.w || 0}–${h.l || 0}` : "–"}</td></tr>`).join("") || '<tr><td colspan="5" class="empty">No results recorded${cond ? " for these filters" : ""}.</td></tr>'}</tbody></table>${collapseClose(history.length)}</section>
    ${opps.length ? `<section class="sec"><h2>Most-played opponents</h2>${opponentBars(opps.map((o) => ({ ...o, label: L.club(o.id, o.name) })))}${tableToggle(`<table><thead><tr><th>Opponent</th><th class="n">Games</th><th class="n">W–L</th><th class="n"></th></tr></thead><tbody>
      ${opps.map((o) => `<tr><td class="team">${L.club(o.id, o.name)}</td><td class="n num">${o.g}</td><td class="n num">${o.w}–${o.l}</td><td class="n"><span class="wl"><i style="width:${(o.w / o.g) * 100}%"></i></span></td></tr>`).join("")}</tbody></table>`)}</section>` : ""}${vsSec}`;
  bindFilters();
}

export function team({ parts, query }) {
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
    + `<section class="sec"><h2>Tournament history</h2>${collapseOpen(history.length)}<table class="hist hist-team"><thead><tr><th>Season</th><th>Tournament</th><th class="n">Place</th><th class="n">W–L</th><th class="n">GD</th></tr></thead><tbody>
      ${history.map((h) => `<tr><td>${L.season(h.season)}</td><td class="team">${L.t(h.id, h.name)}</td><td class="n rk"><span class="${h.rank && h.rank <= 3 ? "p" + h.rank : ""}">${h.rank ? ordinal(h.rank) : "–"}</span></td><td class="n num">${h.g ? `${h.w || 0}–${h.l || 0}` : "–"}</td><td class="n num">${h.g ? gd(h.gd) : "–"}</td></tr>`).join("") || '<tr><td colspan="5" class="empty">No results recorded for these filters.</td></tr>'}</tbody></table>${collapseClose(history.length)}</section>`
    + (opps.length ? `<section class="sec"><h2>Most-played opponents</h2>${opponentBars(opps.map((o) => ({ ...o, label: L.teamPage(o.id, o.name, o.og, o.oa), action: `<a class="h2h-link" href="#/h2h/${id}/${o.id}" aria-label="View head to head: ${esc(tm.name)} v ${esc(o.name)}" ${tipAttr(["View head to head", `${tm.name} v ${o.name}`])}>vs</a>` })))}${tableToggle(`<table><thead><tr><th>Opponent</th><th class="n">Games</th><th class="n">W–L</th><th class="n"></th><th class="n"></th></tr></thead><tbody>
      ${opps.map((o) => `<tr><td class="team">${L.teamPage(o.id, o.name, o.og, o.oa)}</td><td class="n num">${o.g}</td><td class="n num">${o.w}–${o.l}</td><td class="n"><span class="wl"><i style="width:${(o.w / o.g) * 100}%"></i></span></td><td class="n"><a class="h2h-link" href="#/h2h/${id}/${o.id}" aria-label="View head to head: ${esc(tm.name)} v ${esc(o.name)}" ${tipAttr(["View head to head", `${tm.name} v ${o.name}`])}>vs</a></td></tr>`).join("")}</tbody></table>`)}</section>` : "")
    + (siblings.length ? `<section class="sec" id="sibs"><h2>Other ${esc(tm.club)} teams</h2>
      <div class="filters">${sibFilter("gender", "Gender")}${sibFilter("age_category", "Age")}</div>
      <table><tbody>${siblings.map((x) => `<tr data-gender="${esc(x.gender || "")}" data-age="${esc(x.age_category || "senior")}"><td class="team">${L.teamPage(x.id, x.name, x.gender, x.age_category)}</td><td class="n num dim">${x.g ? `${x.w || 0}–${x.l || 0}` : x.n + " event" + (x.n === 1 ? "" : "s")}</td></tr>`).join("")}</tbody></table></section>` : "");
  const sibSec = document.getElementById("sibs");
  if (sibSec) {
    const apply = () => {
      const g = sibSec.querySelector<HTMLSelectElement>('[data-sib="gender"]')?.value || "", a = sibSec.querySelector<HTMLSelectElement>('[data-sib="age_category"]')?.value || "";
      sibSec.querySelectorAll<HTMLElement>("tbody tr").forEach((r) => { r.hidden = !!((g && r.dataset.gender !== g) || (a && r.dataset.age !== a)); });
    };
    sibSec.querySelectorAll("select").forEach((s) => s.addEventListener("change", apply));
  }
  bindFilters();
}
