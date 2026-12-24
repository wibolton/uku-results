import { tableToggle } from "../charts";
import { ENTRIES, L, app, cap, esc, fmt, gd, head, jumpNav, metaList, noMatches, notFound, one, plural, q, sect } from "../core";
import { CTYPE_KEY, bindFilters, ctypeSelect, ctypeSql, filterBar, filterSelect, filterSql } from "../filters";
import { SCOPE, activeYears, bindSeasonPick, collapse, duelRow, h2hLink, historyTable, honours, pairList, placementBlock, qhref2, recordFigures, recordLegend, seasonRows, seasonTable, seasonTimeline, winCell, withDraws } from "../shared";
import { clubLike, clubOtherNames, matchedNames, otherNames, sheetNames } from "../names";
import { wakeBear } from "../eggs";
import { tournaments } from "./home";
import { seasons } from "./seasons";
/* Pages: clubs list, club, team. */

export function clubs({ query }) {
  const f = filterSql(query);
  const cond = f.where ? f.where.replace("WHERE ", "AND ") : "";
  const where = ["c.id IN (SELECT club_id FROM teams)"], params: any[] = [];
  if (query.q) { const w = clubLike(query.q); where.push(w.sql); params.push(...w.params); }
  const ct = ctypeSql(query, "c"); if (ct.sql) { where.push(ct.sql); params.push(...ct.params); }
  const SORTS = { name: "c.name COLLATE NOCASE", events: "tourneys", games: "games", titles: "gold", win: "(games >= 10) DESC, win", gd: "gd" };  // win %: clubs with fewer than 10 games sort below the ranked ones
  const sort = SORTS[query.sort] ? query.sort : "titles";
  const minG = +query.min || 0, minE = +query.minev || 0;
  const dir = query.dir === (sort === "name" ? "desc" : "asc") ? (sort === "name" ? "DESC" : "ASC") : (sort === "name" ? "ASC" : "DESC");
  const rows = q(`SELECT c.id, c.name, c.club_type, COUNT(r.team_id) games, SUM(r.pf > r.pa) wins, SUM(r.pf) - SUM(r.pa) gd,
        CASE WHEN COUNT(r.team_id) > 0 THEN CAST(SUM(r.pf > r.pa) AS REAL) / COUNT(r.team_id) END win,
        COALESCE((SELECT SUM(s.rank = 1) FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id WHERE tm.club_id = c.id ${cond}), 0) gold,
        (SELECT COUNT(DISTINCT e.tournament_id) FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id WHERE tm.club_id = c.id ${cond}) tourneys
      FROM clubs c LEFT JOIN club_results r ON r.club_id = c.id LEFT JOIN tournaments t ON t.id = r.tournament_id
      WHERE ${where.join(" AND ")} ${cond} GROUP BY c.id HAVING games >= ${minG} AND tourneys >= ${minE} ORDER BY ${SORTS[sort]} ${dir}, tourneys DESC, games DESC, c.name`, [...f.params, ...f.params, ...params, ...f.params]);
  // Click a header to sort; click the active one again to flip direction.
  const th = (text, key, cls = "n", title = "") => {
    const active = sort === key;
    const flip = active && ((key === "name" ? "asc" : "desc") === (query.dir || (key === "name" ? "asc" : "desc")));
    const href = qhref2({ sort: key, dir: active ? (flip ? (key === "name" ? "desc" : "asc") : "") : "" });
    return `<th class="${cls}${active ? " sorted" : ""}${active && dir === "ASC" ? " asc" : ""}"${active ? ` aria-sort="${dir === "ASC" ? "ascending" : "descending"}"` : ""}><a href="${href}"${title ? ` title="${title}"` : ""}>${text}</a></th>`;
  };
  const why = (r) => { const w = query.q ? matchedNames(r.id, r.name, query.q) : ""; return w ? `<span class="t-sub under">${w}</span>` : ""; };
  const steps = (list) => [["", "Any"], ...list.map((n) => [String(n), `${n} or more`])];
  app.innerHTML = `<div class="pagehead"><h1>Clubs</h1><p class="sub">${plural(rows.length, "club")}. Choose a column heading to re-order. Every figure follows the filters.</p></div>
    ${filterBar(query, { only: SCOPE, search: "Club name", extra: ctypeSelect(query) + filterSelect("min", "Games played", steps([10, 25, 50, 100]), query.min) + filterSelect("minev", "Events entered", steps([2, 5, 10, 20, 50]), query.minev),
      extraKeys: [CTYPE_KEY, ["min", (v) => `${v}+ games`], ["minev", (v) => `${v}+ events`]] })}
    ${rows.length ? `<div class="reveal" data-step="50"><table class="rows"><thead><tr>${th("Club", "name", "")}<th class="hide-m">Type</th>${th("Titles", "titles")}${th("Events", "events")}${th("Games", "games", "n hide-s")}${th("Win %", "win", "n", "Win % is shown from 10 recorded games. Clubs with fewer are ranked below the rest.")}${th("GD", "gd", "n hide-s")}</tr></thead><tbody>
    ${rows.map((r, i) => `<tr${i >= 50 ? " hidden" : ""}><td class="main">${L.club(r.id, r.name)}${why(r)}</td><td class="dim hide-m">${esc(cap(r.club_type || ""))}</td><td class="n num">${r.gold || '<span class="dim">–</span>'}</td><td class="n num dim">${fmt(r.tourneys)}</td><td class="n num dim hide-s">${fmt(r.games)}</td>${r.games >= 10 ? winCell(r.win) : `<td class="n num"><span class="dim" title="Shown from 10 recorded games">–</span></td>`}<td class="n num hide-s">${r.games ? gd(r.gd) : '<span class="dim">–</span>'}</td></tr>`).join("")}
    </tbody></table></div><p class="note">Win % is shown from 10 recorded games. Games between two teams of the same club are left out.</p>` : noMatches("clubs")}`;
  app.querySelectorAll<HTMLElement>(".reveal").forEach(initReveal);
  bindFilters();
}
/* A long list shown `data-step` rows at a time, with a button for the next batch. */
function initReveal(el: HTMLElement) {
  const step = +el.dataset.step!, rows = [...el.querySelectorAll<HTMLElement>("tbody > tr")];
  if (rows.length <= step) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "more-toggle";
  let shown = step;
  const text = () => { b.textContent = `Show ${Math.min(step, rows.length - shown)} more`; b.insertAdjacentHTML("beforeend", ` <small>${fmt(shown)} of ${fmt(rows.length)}</small>`); b.hidden = shown >= rows.length; };
  b.addEventListener("click", () => { const from = shown; shown += step; rows.slice(from, shown).forEach((r) => { r.hidden = false; }); text(); rows[from].querySelector<HTMLElement>("a")?.focus({ preventScroll: true }); });
  text(); el.append(b);
}

export function club({ parts, query }) {
  const id = +parts[1];
  const c = one("SELECT * FROM clubs WHERE id = ?", [id]);
  if (!c.id) return notFound("Club");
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
        COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf = r.pa) d, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd
      FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id
      LEFT JOIN results r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id
      WHERE tm.club_id = ? ${cond} GROUP BY t.id, tm.id ORDER BY t.year DESC, t.name`, [id, ...fp]);
  const opps = q(`SELECT oc.id, oc.name, COUNT(*) g, SUM(pf > pa) w, SUM(pf < pa) l FROM club_results r
      JOIN clubs oc ON oc.id = r.opp_club_id JOIN tournaments t ON t.id = r.tournament_id WHERE r.club_id = ? ${cond} GROUP BY oc.id ORDER BY g DESC LIMIT 15`, [id, ...fp]);
  const pairs = q(`SELECT tm.id tid, tm.name tname, o.id oid, o.name oname, o.club_id ocid, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l
      FROM results r JOIN teams tm ON tm.id = r.team_id JOIN teams o ON o.id = r.opp_id JOIN tournaments t ON t.id = r.tournament_id
      WHERE tm.club_id = ? AND o.club_id != tm.club_id ${cond} GROUP BY tm.id, o.id ORDER BY g DESC`, [id, ...fp]);
  const bySeason = seasonRows("tm.club_id", id, cond, fp, false);
  const maxG = Math.max(...opps.map((o) => o.g), 1);
  app.innerHTML = head({
    crumbs: [["Clubs", "#/clubs"], [cap(c.club_type || "club")]], title: esc(c.name), aside: honours("tm.club_id", id),
    meta: otherNames(id) + metaList([activeYears("tm.club_id", id), plural(one("SELECT COUNT(*) n FROM teams WHERE club_id = ?", [id]).n, "team")]),
  })
    + filterBar(query, { only: [...SCOPE, "season", "type"], within: { sql: `id IN (SELECT e.tournament_id FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id WHERE tm.club_id = ?)`, params: [id] }, seasonRange: true })
    + recordFigures(total, f.where && titles)
    + jumpNav([["s-history", "Results"], teams.length > 1 && ["s-teams", "Teams"], bySeason.length > 1 && ["s-seasons", "By season"], opps.length && ["s-opps", "Opponents"]])
    + `<div class="${teams.length > 1 ? "split wide-main" : ""}"><section class="sec" id="s-history"><h2>Results</h2>${historyTable(history, { teams: teams.length > 1 })}</section>
      ${teams.length > 1 ? `<section class="sec" id="s-teams"><h2>Teams</h2>${teamsTable(teams)}</section>` : ""}</div>`
    + (bySeason.length > 1 ? `<section class="sec" id="s-seasons"><h2>By season</h2>${seasonTimeline(bySeason)}${tableToggle(seasonTable([...bySeason].reverse()))}</section>` : "")
    + (opps.length ? `<section class="sec" id="s-opps"><h2>Most-played opponents</h2>${recordLegend}<div class="duels">${opps.map((o) => {
        const ps = pairs.filter((p) => p.ocid === o.id);
        return duelRow({ ...withDraws(o), max: maxG, label: L.club(o.id, o.name), extra: ps.length ? pairList(ps) : "" });
      }).join("")}</div></section>` : "");
  bindFilters();
  bindSeasonPick(history, { teams: teams.length > 1 });
  if (c.name === "Warwick University") wakeBear(app.querySelector<HTMLElement>(".head")!);
}
/* A club's teams: name with its tag, events entered, and record where scores exist. */
const teamsTable = (teams) => collapse(`<table class="rows"><thead><tr><th>Team</th><th class="n">Events</th><th class="n">W–L</th></tr></thead><tbody>
  ${teams.map((t) => `<tr><td class="main">${L.teamPage(t.id, t.name, t.gender, t.age_category)}</td><td class="n num dim">${t.n}</td><td class="n num">${t.g ? `${t.w || 0}–${t.l || 0}` : '<span class="dim" title="No game scores recorded">–</span>'}</td></tr>`).join("")}</tbody></table>`, teams.length, 10);

export function team({ parts, query }) {
  const id = +parts[1];
  const tm = one("SELECT t.*, c.name club, c.club_type FROM teams t JOIN clubs c ON c.id = t.club_id WHERE t.id = ?", [id]);
  if (!tm.id) return notFound("Team");
  const f = filterSql(query);
  const cond = f.where ? f.where.replace("WHERE ", "AND ") : "", fp = f.params;
  const total = one(`SELECT COUNT(*) g, SUM(pf > pa) w, SUM(pf = pa) d, SUM(pf < pa) l, SUM(pf) - SUM(pa) gd FROM results r JOIN tournaments t ON t.id = r.tournament_id WHERE r.team_id = ? ${cond}`, [id, ...fp]);
  const titles = one(`SELECT SUM(s.rank = 1) gold, SUM(s.rank <= 3) podium FROM standings s JOIN tournaments t ON t.id = s.tournament_id WHERE s.team_id = ? ${cond}`, [id, ...fp]);
  const bySeason = seasonRows("tm.id", id, cond, fp, true);
  const history = q(`SELECT t.id, t.name, t.season, t.year, (SELECT s.rank FROM standings s WHERE s.tournament_id = t.id AND s.team_id = e.team_id LIMIT 1) rank,
        (SELECT COUNT(*) FROM standings s2 WHERE s2.tournament_id = t.id) field,
        COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf = r.pa) d, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd
      FROM ${ENTRIES} e JOIN tournaments t ON t.id = e.tournament_id
      LEFT JOIN results r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id
      WHERE e.team_id = ? ${cond} GROUP BY t.id ORDER BY t.year DESC, t.name`, [id, ...fp]);
  const opps = q(`SELECT o.id, o.name, o.gender og, o.age_category oa, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l FROM results r JOIN teams o ON o.id = r.opp_id
      JOIN tournaments t ON t.id = r.tournament_id WHERE r.team_id = ? ${cond} GROUP BY o.id ORDER BY g DESC LIMIT 15`, [id, ...fp]);
  const siblings = q(`SELECT t.id, t.name, t.gender, t.age_category, COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, COUNT(DISTINCT e.tournament_id) n FROM teams t JOIN ${ENTRIES} e ON e.team_id = t.id
      LEFT JOIN results r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id WHERE t.club_id = ? AND t.id != ? GROUP BY t.id ORDER BY n DESC, t.name`, [tm.club_id, id]);
  const maxG = Math.max(...opps.map((o) => o.g), 1);
  app.innerHTML = head({
    crumbs: [["Clubs", "#/clubs"], [tm.club, `#/club/${tm.club_id}`], ["Team"]], title: esc(tm.name), div: tm.gender, aside: honours("tm.id", id),
    meta: clubOtherNames(tm.club_id, tm.club) + metaList([sect(tm.gender, tm.age_category).trim(), activeYears("tm.id", id)]),
  })
    + filterBar(query, { only: ["pitch", "season", "type"], within: { sql: `id IN (SELECT tournament_id FROM ${ENTRIES} WHERE team_id = ?)`, params: [id] }, seasonRange: true })
    + recordFigures(total, f.where && titles)
    + jumpNav([["s-history", "Results"], siblings.length && ["s-teams", "Teams"], bySeason.length && ["s-seasons", "By season"], opps.length && ["s-opps", "Opponents"]])
    + `<div class="${siblings.length ? "split wide-main" : ""}"><section class="sec" id="s-history"><h2>Results</h2>${historyTable(history.map((h) => ({ ...h, tg: tm.gender })))}</section>
      ${siblings.length ? `<section class="sec" id="s-teams"><h2>Other ${esc(tm.club)} teams</h2>${teamsTable(siblings)}</section>` : ""}</div>`
    + (bySeason.length ? `<section class="sec" id="s-seasons"><h2>By season</h2>${seasonTimeline([...bySeason].reverse())}${tableToggle(seasonTable(bySeason))}</section>` : "")
    + placementBlock(history.map((h) => ({ ...h, tg: tm.gender })), false)
    + (opps.length ? `<section class="sec" id="s-opps"><h2>Most-played opponents</h2>${recordLegend}<div class="duels">${opps.map((o) => duelRow({ ...withDraws(o), max: maxG, label: L.teamPage(o.id, o.name, o.og !== tm.gender ? o.og : null, o.oa !== tm.age_category ? o.oa : null), action: h2hLink(id, o.id, tm.name, o.name) })).join("")}</div></section>` : "")
    + sheetNames(id);
  bindFilters();
  bindSeasonPick(history.map((h) => ({ ...h, tg: tm.gender })));
}
