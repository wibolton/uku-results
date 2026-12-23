import { L, app, cap, divClass, esc, fmt, gd, label, noMatches, nonSenior, pct, q, recordBar, sect } from "../core";
import { CTYPE_KEY, bindFilters, ctypeSelect, ctypeSql, filterBar, filterSql } from "../filters";
import { duelRow, h2hLink, pairList, withDraws } from "../shared";
import { tournaments } from "./home";
import { clubs, team } from "./clubs";
/* Page: stats. */

const STATS_TAB: Record<string, any> = {};  // section key -> index of the tab last chosen (the key stays the same when switching clubs / teams)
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
  // One-point games: won and lost by a single point. A 1-0 is a win recorded without a score, so it doesn't count.
  const close = (cols, from) => q(`SELECT ${cols}, SUM(r.pf = r.pa + 1) w, SUM(r.pa = r.pf + 1) l FROM ${from} r ${joinT("r")}
      JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}${ct.w ? " AND" : " WHERE"} MAX(r.pf, r.pa) > 1
      GROUP BY ${byTeam ? "tm.id" : "c.id"} HAVING w > 0 ORDER BY w DESC, CAST(w AS REAL) / (w + l) DESC`, ct.p);
  const onePoint = byTeam ? close("tm.id, tm.name, tm.gender tg, tm.age_category ta", "results") : close("c.id, c.name", "club_results");
  const maxClose = Math.max(...onePoint.map((r) => r.w + r.l), 1);
  /* One list at a time: a section with a row of tabs and a panel per tab. */
  const tabbed = (title, key, panels, tool = "") => {
    const cur = Math.min(STATS_TAB[key] || 0, panels.length - 1);  // the tab picked last time, so changing a filter doesn't reset it
    return `<section class="tabs" data-key="${key}" aria-label="${title}">
    <div class="tablist" role="tablist">${panels.map((p, i) => `<button type="button" role="tab" data-tab="${i}" class="${i === cur ? "on" : ""}" aria-selected="${i === cur}">${p.tab}</button>`).join("")}</div>${tool}
    ${panels.map((p, i) => `<div class="tab-panel" data-panel="${i}" role="tabpanel"${i === cur ? "" : " hidden"}>${p.note ? `<p class="note">${p.note}</p>` : ""}${p.body}</div>`).join("")}</section>`;
  };
  const unit = byTeam ? "Team" : "Club";
  const none = noMatches("results");

  // Ranked lists show 20 per page with Previous / Next (see initPager).
  const PER = 20;
  const more = (rows, html) => rows.length > PER
    ? `<div class="pager" data-per="${PER}">${html}<div class="pager-nav"><button type="button" data-dir="-1">Previous</button><span></span><button type="button" data-dir="1">Next</button></div></div>`
    : html;
  /* Leaderboard: rank, name, a bar for the ranked figure, then the figures. cols: [[title, (row) => html, extra class], ...]; the first column is the one ranked. */
  const board = (rows, bar, cols) => (rows.length ? more(rows, `<table class="rows board"><thead><tr><th class="n rank">#</th><th>${unit}</th><th class="bar-c hide-s"><span class="sr">Chart</span></th>${cols.map(([t, , c]) => `<th class="n ${c || ""}">${t}</th>`).join("")}</tr></thead><tbody>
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
  const panels = [
    { tab: "Titles", note: "First places, counted for each separate event or division tier.<span class=\"hide-s\"> Bars show first, second and third places.</span>",
      body: board(titles, medalBar, [["1st", (r) => r.gold], ["2nd", (r) => r.silver || "–", "hide-s"], ["3rd", (r) => r.bronze || "–", "hide-s"], ["Top 3", (r) => r.podium], ["Entries", (r) => r.apps]]) },
    { tab: "Wins", note: "Games won.<span class=\"hide-s\"> The bar shows wins as a share of games played.</span>",
      body: board(most, (r) => recordBar(withDraws(r), { max: maxG }), [["Wins", (r) => r.w], ["W–L", (r) => `${r.w}–${r.l}`], ["Win %", (r) => pct(r.w / r.g)]]) },
    { tab: "Win rate", note: `${unit}s with 20 or more recorded games.`,
      body: board(winpct, (r) => `<span class="wl"><i style="width:${(r.w / r.g) * 100}%"></i></span>`, [["Win %", (r) => pct(r.w / r.g)], ["W–L", (r) => `${r.w}–${r.l}`], ["Games", (r) => r.g, "hide-s"], ["GD", (r) => gd(r.gd)]]) },
    { tab: "One-point wins", note: "Games won by a single point. The scores don’t show whether a game went to universe point.<span class=\"hide-s\"> The bar shows wins against losses by one.</span>",
      body: board(onePoint, (r) => recordBar({ w: r.w, d: 0, l: r.l }, { max: maxClose }), [["Won by 1", (r) => r.w], ["Lost by 1", (r) => r.l], ["Win %", (r) => pct(r.w / (r.w + r.l)), "hide-s"]]) },
    { tab: "Rivalries", note: `${unit}s who have met most often.${byTeam ? "" : " Open a row for the team pairings."}`,
      body: '<div class="lazy"></div>' },
  ];

  const unitSwitch = `<div class="unit"><div class="seg" role="group" aria-label="Rank clubs or teams">${[["", "Clubs"], ["team", "Teams"]].map(([v, t]) => `<button type="button" data-seg="by" data-v="${v}" class="${(query.by || "") === v ? "on" : ""}" aria-pressed="${(query.by || "") === v}">${t}</button>`).join("")}</div></div>`;

  app.innerHTML = `<div class="pagehead"><h1>Stats</h1><p class="sub">All-time leaderboards. Filter to any season, division or surface.</p></div>${filterBar(query, { extra: ctypeSelect(query), extraKeys: [CTYPE_KEY], seasonRange: true })}
    ${tabbed("Leaderboards", "leaderboards", panels, unitSwitch)}`;
  const fillRivals = () => {
    const box = app.querySelector<HTMLElement>(".tab-panel:not([hidden]) .lazy");
    if (!box || box.firstChild) return;
    const { rows, row } = loadRivals();
    if (!rows.length) { box.innerHTML = none; return; }
    box.innerHTML = more(rows, '<div class="duels"></div>');
    const list = box.querySelector<HTMLElement>(".duels")!, draw = (from, to) => {  // ranked down the first column, then the second
      const html = rows.slice(from, to).map((r, i) => row(r, from + i + 1)), half = Math.ceil(html.length / 2);
      list.innerHTML = `<div>${html.slice(0, half).join("")}</div><div>${html.slice(half).join("")}</div>`;
    };
    const pager = box.querySelector<HTMLElement>(".pager");
    if (pager) initPager(pager, { total: rows.length, draw }); else draw(0, rows.length);
  };
  app.querySelectorAll<HTMLElement>(".tabs").forEach((sec) => sec.querySelector<HTMLElement>(".tablist")!.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]"); if (!btn) return;
    STATS_TAB[sec.dataset.key!] = +btn.dataset.tab!;
    sec.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => { const on = b === btn; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
    sec.querySelectorAll<HTMLElement>("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== btn.dataset.tab; });
    fillRivals();
  }));
  app.querySelectorAll<HTMLElement>(".pager").forEach((el) => initPager(el));
  fillRivals();
  bindFilters();
}
/* Pages through a list, PER rows at a time. Table rows are all in the page and hidden or shown; a `lazy` list
   ({ total, draw(from, to) }) builds only the rows on screen. */
function initPager(el: HTMLElement, lazy?: { total: number; draw: (from: number, to: number) => void }) {
  let items: HTMLElement[] = lazy ? [] : [...el.querySelectorAll<HTMLElement>("tbody > tr")];
  const per = +el.dataset.per!, total = lazy ? lazy.total : items.length, pages = Math.ceil(total / per);
  const nav = el.querySelector<HTMLElement>(".pager-nav")!, label = nav.querySelector<HTMLElement>("span")!;
  let p = 0;
  const show = () => {
    items.forEach((it, i) => { it.hidden = i < p * per || i >= (p + 1) * per; });
    if (lazy) lazy.draw(p * per, (p + 1) * per);
    label.textContent = `${fmt(p * per + 1)} to ${fmt(Math.min(total, (p + 1) * per))} of ${fmt(total)}`;
    nav.querySelector<HTMLButtonElement>('[data-dir="-1"]')!.disabled = p === 0;
    nav.querySelector<HTMLButtonElement>('[data-dir="1"]')!.disabled = p >= pages - 1;
  };
  nav.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-dir]"); if (!b) return;
    p = Math.min(pages - 1, Math.max(0, p + +b.dataset.dir!)); show();
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  });
  el.addEventListener("resort", () => { items = [...el.querySelectorAll<HTMLElement>("tbody > tr")]; p = 0; show(); });
  show();
}
