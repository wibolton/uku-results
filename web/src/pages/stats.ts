import { L, app, cap, divClass, esc, fmt, gd, label, noMatches, nonSenior, one, pct, q, recordBar, sect } from "../core";
import { CTYPE_KEY, bindFilters, ctypeSelect, ctypeSql, filterBar, filterSql } from "../filters";
import { bindTabs, duelRow, h2hLink, initPager, pairList, paged, tabbed, withDraws } from "../shared";
import { tournaments } from "./home";
import { clubs, team } from "./clubs";
import { allSeries, seriesHref, winnersByYear } from "./series";
/* Page: stats. */

/* The longest run of seasons in which one club (or team, when `byTeam`) won an event. Seasons with no recorded winner are passed over.
   Only events that pass the page's filters count, and a winner's club must pass the club type filter. */
function dynasties(f: ReturnType<typeof filterSql>, query, byTeam: boolean) {
  const ctype = ctypeSql(query, "c");
  const allowed = new Set(q(`SELECT t.id FROM tournaments t JOIN champions ch ON ch.tournament_id = t.id JOIN clubs c ON c.id = ch.club_id
    ${f.where} ${ctype.sql ? `${f.where ? "AND" : "WHERE"} ${ctype.sql}` : ""}`, [...f.params, ...ctype.params]).map((t) => t.id));
  const out: { s: any; id: number; n: number; from: string; to: string }[] = [];
  for (const s of allSeries().values()) {
    const seasons = new Map<string, Set<number>>();
    for (const e of winnersByYear(s).reverse()) {
      const winner = byTeam ? e.champ_team : e.champ_club;
      if (!winner || !allowed.has(e.id)) continue;
      if (!seasons.has(e.season)) seasons.set(e.season, new Set());
      seasons.get(e.season)!.add(winner);
    }
    let best = { s, id: 0, n: 0, from: "", to: "" }, run = { ...best };
    for (const [season, winners] of seasons) {
      const id = winners.size === 1 ? [...winners][0] : 0;  // two different winners in one season end a run
      run = id && id === run.id ? { ...run, n: run.n + 1, to: season } : { s, id, n: id ? 1 : 0, from: season, to: season };
      if (run.n > best.n) best = run;
    }
    if (best.n >= 3) out.push(best);
  }
  return out.sort((a, b) => b.n - a.n || (a.to < b.to ? 1 : -1));
}

export function stats({ query }) {
  const f = filterSql(query);
  const base = f.params;
  const joinT = (a) => `JOIN tournaments t ON t.id = ${a}.tournament_id`;
  const byTeam = query.by === "team";  // Clubs (default) or individual teams

  const andType = (alias) => { const t = ctypeSql(query, alias); return { w: t.sql ? (f.where ? f.where + " AND " : "WHERE ") + t.sql : f.where, p: [...base, ...t.params] }; };
  const ct = andType("c");
  // Team rows: name links to the team page, with its gender and age tags.
  const who = (r) => (byTeam ? L.teamPage(r.id, r.name, r.tg, r.ta) : L.club(r.id, r.name));
  const titles = byTeam
    ? q(`SELECT tm.id, tm.name, tm.gender tg, tm.age_category ta, SUM(s.rank = 1) gold, SUM(s.rank = 2) silver, SUM(s.rank = 3) bronze, SUM(s.rank <= 3) podium, COUNT(*) apps
        FROM standings s ${joinT("s")} JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY tm.id HAVING podium > 0 ORDER BY gold DESC, podium DESC, apps DESC`, ct.p)
    : q(`SELECT c.id, c.name, SUM(s.rank = 1) gold, SUM(s.rank = 2) silver, SUM(s.rank = 3) bronze, SUM(s.rank <= 3) podium, COUNT(*) apps
        FROM standings s ${joinT("s")} JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY c.id HAVING podium > 0 ORDER BY gold DESC, podium DESC, apps DESC`, ct.p);
  const winpct = byTeam
    ? q(`SELECT tm.id, tm.name, tm.gender tg, tm.age_category ta, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd FROM results r ${joinT("r")}
        JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY tm.id HAVING g >= 20 ORDER BY CAST(w AS REAL) / g DESC, g DESC`, ct.p)
    : q(`SELECT c.id, c.name, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd FROM club_results r ${joinT("r")}
        JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY c.id HAVING g >= 20 ORDER BY CAST(w AS REAL) / g DESC, g DESC`, ct.p);
  const most = byTeam
    ? q(`SELECT tm.id, tm.name, tm.gender tg, tm.age_category ta, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, COUNT(*) g FROM results r ${joinT("r")}
        JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY tm.id ORDER BY w DESC, CAST(w AS REAL) / g DESC`, ct.p)
    : q(`SELECT c.id, c.name, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, COUNT(*) g FROM club_results r ${joinT("r")}
        JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY c.id ORDER BY w DESC, CAST(w AS REAL) / g DESC`, ct.p);
  const unit = byTeam ? "Team" : "Club";
  const none = noMatches("results");

  /* Leaderboard: rank, name, a bar for the ranked figure, then the figures. cols: [[title, (row) => html, extra class], ...]; the first column is the one ranked. */
  const board = (rows, bar, cols) => (rows.length ? paged(rows, `<table class="rows board"><thead><tr><th class="n rank">#</th><th>${unit}</th><th class="bar-c hide-s"><span class="sr">Chart</span></th>${cols.map(([t, , c]) => `<th class="n ${c || ""}">${t}</th>`).join("")}</tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td class="n rank">${i + 1}</td><td class="main">${who(r)}</td><td class="bar-c hide-s">${bar(r)}</td>${cols.map(([, f, c], ci) => `<td class="n num ${ci ? "dim " : ""}${c || ""}">${f(r)}</td>`).join("")}</tr>`).join("")}</tbody></table>`) : none);
  const maxPod = Math.max(...titles.map((r) => r.podium), 1), maxG = Math.max(...most.map((r) => r.g), 1);
  const medalBar = (r) => `<span class="mbar" style="width:${(r.podium / maxPod) * 100}%" aria-hidden="true">${[["g", r.gold], ["s", r.silver], ["b", r.bronze]].map(([c, n]) => (n ? `<i class="${c}" style="flex:${n}"></i>` : "")).join("")}</span>`;

  /* Rivalries are by far the biggest list (thousands of pairings), so nothing is queried or built until the tab is opened,
     and then only the page on screen. */
  const loadRivals = () => {
    // Rivalries: each pair once (lower id first), record from the first side. Games between two teams of the same club are left out.
    const c1 = ctypeSql(query, "c1"), c2 = ctypeSql(query, "c2");
    const rivalWhere = `${f.where ? f.where + " AND" : "WHERE"} ${c1.sql ? c1.sql + " AND " + c2.sql + " AND " : ""}`;
    const rivals = byTeam
      ? q(`SELECT tm1.id id1, tm1.name n1, tm1.gender g1, tm1.age_category a1, tm2.id id2, tm2.name n2, tm2.gender g2, tm2.age_category a2, c1.club_type t1, c2.club_type t2, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf = r.pa) d, SUM(r.pf < r.pa) l
          FROM results r ${joinT("r")} JOIN teams tm1 ON tm1.id = r.team_id JOIN teams tm2 ON tm2.id = r.opp_id
          JOIN clubs c1 ON c1.id = tm1.club_id JOIN clubs c2 ON c2.id = tm2.club_id
          ${rivalWhere} r.team_id < r.opp_id AND tm1.club_id != tm2.club_id
          GROUP BY r.team_id, r.opp_id ORDER BY g DESC, tm1.name`, [...base, ...c1.params, ...c2.params])
      : q(`SELECT c1.id id1, c1.name n1, c2.id id2, c2.name n2, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf = r.pa) d, SUM(r.pf < r.pa) l
          FROM club_results r ${joinT("r")} JOIN clubs c1 ON c1.id = r.club_id JOIN clubs c2 ON c2.id = r.opp_club_id
          ${rivalWhere} r.club_id < r.opp_club_id
          GROUP BY r.club_id, r.opp_club_id ORDER BY g DESC, c1.name`, [...base, ...c1.params, ...c2.params]);
    // Team-vs-team pairings inside each club rivalry, for the club view's expandable list. One row per team pair, from the lower club's side.
    const clubTeamPairs = byTeam ? [] : q(`SELECT tm.id tid, tm.name tname, o.id oid, o.name oname, tm.club_id ca, o.club_id cb, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l
        FROM results r ${joinT("r")} JOIN teams tm ON tm.id = r.team_id JOIN teams o ON o.id = r.opp_id
        JOIN clubs c1 ON c1.id = tm.club_id JOIN clubs c2 ON c2.id = o.club_id
        ${rivalWhere} tm.club_id < o.club_id
        GROUP BY tm.id, o.id ORDER BY g DESC`, [...base, ...c1.params, ...c2.params]);
    const pairsByClub: Record<string, any> = {};
    clubTeamPairs.forEach((p) => { (pairsByClub[`${p.ca}|${p.cb}`] ||= []).push(p); });
    // Team tag for rivalries: gender, club type (junior shows its age group instead) and age group, joined with dots.
    const typeWord = { club: "Club", university: "Uni", national: "National" };
    const tagOf = (g, a, ct) => {
      const t = [g ? cap(g) : "", typeWord[ct] || "", nonSenior(a)].filter(Boolean).join(" · ");
      return t ? ` <span class="sect ${divClass(g)}">${esc(t)}</span>` : "";
    };
    const maxR = rivals.length ? rivals[0].g : 1;
    const rivalRow = (r, rank) => {
      const v = '<i class="v">v</i>', base = { w: r.w, d: r.d, l: r.l, g: r.g, max: maxR, sides: true, rank };
      if (!byTeam) {
        const ps = pairsByClub[`${r.id1}|${r.id2}`] || [];
        return duelRow({ ...base, label: `${L.club(r.id1, r.n1)} ${v} ${L.club(r.id2, r.n2)}`, extra: ps.length ? pairList(ps, true) : "" });
      }
      const same = r.g1 === r.g2 && r.a1 === r.a2 && r.t1 === r.t2;  // a shared tag is shown once, at the end
      const name = (id, n, tag) => `<a href="#/team/${id}">${esc(n)}</a>${tag}`;
      return duelRow({ ...base, action: h2hLink(r.id1, r.id2, r.n1, r.n2),
        label: `${name(r.id1, r.n1, same ? "" : tagOf(r.g1, r.a1, r.t1))} ${v} ${name(r.id2, r.n2, tagOf(r.g2, r.a2, r.t2))}` });
    };

    return { rows: rivals, row: rivalRow };
  };
  // Each run's club or team, named the way the rest of the page names them.
  const dynastyRows = dynasties(f, query, byTeam).map((r) => ({
    ...r, ...one(byTeam ? "SELECT name, gender tg, age_category ta FROM teams WHERE id = ?" : "SELECT name FROM clubs WHERE id = ?", [r.id]),
  }));
  const panels = [
    { tab: "Titles", note: "First places, counted for each separate event or division tier.<span class=\"hide-s\"> Bars show first, second and third places.</span>",
      body: board(titles, medalBar, [["1st", (r) => r.gold], ["2nd", (r) => r.silver || "–", "hide-s"], ["3rd", (r) => r.bronze || "–", "hide-s"], ["Top 3", (r) => r.podium], ["Entries", (r) => r.apps]]) },
    { tab: "Wins", note: "Games won.<span class=\"hide-s\"> The bar shows wins as a share of games played.</span>",
      body: board(most, (r) => recordBar(withDraws(r), { max: maxG }), [["Wins", (r) => r.w], ["W–L", (r) => `${r.w}–${r.l}`], ["Win %", (r) => pct(r.w / r.g)]]) },
    { tab: "Win rate", note: `${unit}s with 20 or more recorded games.`,
      body: board(winpct, (r) => `<span class="wl"><i style="width:${(r.w / r.g) * 100}%"></i></span>`, [["Win %", (r) => pct(r.w / r.g)], ["W–L", (r) => `${r.w}–${r.l}`], ["Games", (r) => r.g, "hide-s"], ["GD", (r) => gd(r.gd)]]) },
    { tab: "Dynasties", note: `Most consecutive seasons won by the same ${unit.toLowerCase()} at one event. Seasons with no recorded winner are skipped rather than breaking a run.`,
      body: dynastyRows.length ? paged(dynastyRows, `<table class="rows board"><thead><tr><th class="n rank">#</th><th>${unit} and event</th><th class="n">Seasons</th></tr></thead><tbody>${dynastyRows.map((r, i) => `<tr><td class="n rank">${i + 1}</td><td class="main">${who(r)}<span class="t-sub under"><a href="${seriesHref(r.s)}">${esc(r.s.name)}</a>, ${esc(r.from)} to ${esc(r.to)}</span></td><td class="n num">${r.n}</td></tr>`).join("")}</tbody></table>`) : none },
    { tab: "Rivalries", note: `${unit}s who have met most often.${byTeam ? "" : " Open a row for the team pairings."}`,
      body: '<div class="lazy"></div>' },
  ];

  const unitSwitch = `<div class="unit"><div class="seg" role="group" aria-label="Rank clubs or teams">${[["", "Clubs"], ["team", "Teams"]].map(([v, t]) => `<button type="button" data-seg="by" data-v="${v}" class="${(query.by || "") === v ? "on" : ""}" aria-pressed="${(query.by || "") === v}">${t}</button>`).join("")}</div></div>`;

  app.innerHTML = `<div class="pagehead"><h1>Stats</h1><p class="sub">All-time leaderboards. Filter to any season, division or surface.</p><p class="note"><a href="#/fun">Fun stats</a>: beat the champions and one-point wins.</p></div><div class="foldable">${filterBar(query, { extra: ctypeSelect(query), extraKeys: [CTYPE_KEY], seasonRange: true })}</div>
    ${tabbed("Leaderboards", "leaderboards", panels, unitSwitch)}`;
  const fillRivals = () => {
    const box = app.querySelector<HTMLElement>(".tab-panel:not([hidden]) .lazy");
    if (!box || box.firstChild) return;
    const { rows, row } = loadRivals();
    if (!rows.length) { box.innerHTML = none; return; }
    box.innerHTML = paged(rows, '<div class="duels"></div>');
    const list = box.querySelector<HTMLElement>(".duels")!, draw = (from, to) => {  // ranked down the first column, then the second
      const html = rows.slice(from, to).map((r, i) => row(r, from + i + 1)), half = Math.ceil(html.length / 2);
      list.innerHTML = `<div>${html.slice(0, half).join("")}</div><div>${html.slice(half).join("")}</div>`;
    };
    const pager = box.querySelector<HTMLElement>(".pager");
    if (pager) initPager(pager, { total: rows.length, draw }); else draw(0, rows.length);
  };
  bindTabs(fillRivals);
  fillRivals();
  bindFilters();
}
