import { bindFilters, ctypeSelect, ctypeSql, filterBar, filterSql } from "../filters";
import { L, app, cap, esc, gd, pct, q } from "../core";
import { CC, lollipopRows, tableToggle } from "../charts";
"use strict";
/* Page: stats. */

const STATS_TAB: Record<string, any> = {};  // section key -> index of the tab last chosen (the key stays the same when switching clubs / teams)
export function stats({ query }) {
  const f = filterSql(query);
  const base = f.params;
  const joinT = (a) => `JOIN tournaments t ON t.id = ${a}.tournament_id`;
  const empty = '<tr><td class="empty" colspan="5">No data for these filters.</td></tr>';
  const byTeam = query.by === "team";  // Clubs (default) or individual teams

  const andType = (alias) => { const t = ctypeSql(query, alias); return { w: t.sql ? (f.where ? f.where + " AND " : "WHERE ") + t.sql : f.where, p: [...base, ...t.params] }; };
  const ct = andType("c");
  // Team rows: name links to the team page, with its gender and age tags.
  const who = (r) => (byTeam ? L.teamPage(r.id, r.name, r.tg, r.ta) : L.club(r.id, r.name));
  const titles = byTeam
    ? q(`SELECT tm.id, tm.name, tm.gender tg, tm.age_category ta, SUM(s.rank = 1) gold, SUM(s.rank <= 3) podium, COUNT(*) apps
        FROM standings s ${joinT("s")} JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY tm.id HAVING podium > 0 ORDER BY gold DESC, podium DESC, apps DESC`, ct.p)
    : q(`SELECT c.id, c.name, SUM(s.rank = 1) gold, SUM(s.rank <= 3) podium, COUNT(*) apps
        FROM standings s ${joinT("s")} JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY c.id HAVING podium > 0 ORDER BY gold DESC, podium DESC, apps DESC`, ct.p);
  const winpct = byTeam
    ? q(`SELECT tm.id, tm.name, tm.gender tg, tm.age_category ta, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd FROM results r ${joinT("r")}
        JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY tm.id HAVING g >= 20 ORDER BY CAST(w AS REAL) / g DESC, g DESC`, ct.p)
    : q(`SELECT c.id, c.name, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd FROM results r ${joinT("r")}
        JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY c.id HAVING g >= 20 ORDER BY CAST(w AS REAL) / g DESC, g DESC`, ct.p);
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
  const pairsByClub = {};
  clubTeamPairs.forEach((p) => { (pairsByClub[`${p.ca}|${p.cb}`] ||= []).push(p); });
  const most = byTeam
    ? q(`SELECT tm.id, tm.name, tm.gender tg, tm.age_category ta, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, COUNT(*) g FROM results r ${joinT("r")}
        JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY tm.id ORDER BY w DESC, CAST(w AS REAL) / g DESC`, ct.p)
    : q(`SELECT c.id, c.name, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, COUNT(*) g FROM results r ${joinT("r")}
        JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
        GROUP BY c.id ORDER BY w DESC, CAST(w AS REAL) / g DESC`, ct.p);
  /* One list at a time: a section with a row of tabs and a panel per tab. */
  const tabbed = (title, key, panels) => {
    const cur = Math.min(STATS_TAB[key] || 0, panels.length - 1);  // the tab picked last time, so changing a filter doesn't reset it
    return `<section class="sec tabs" data-key="${key}"><h2>${title}</h2>
    <div class="seg" role="tablist">${panels.map((p, i) => `<button type="button" role="tab" data-tab="${i}" class="${i === cur ? "on" : ""}" aria-selected="${i === cur}">${p.tab}</button>`).join("")}</div>
    ${panels.map((p, i) => `<div class="tab-panel" data-panel="${i}" role="tabpanel"${i === cur ? "" : " hidden"}>${p.note ? `<p class="note">${p.note}</p>` : ""}${p.body}</div>`).join("")}</section>`;
  };
  const tbl = (head, rows) => `<table><thead><tr>${head}</tr></thead><tbody>${rows || empty}</tbody></table>`;
  const unit = byTeam ? "Team" : "Club";

  // Ranked lists show 15 per page with Previous / Next (see initPager).
  const PER = 15;
  const more = (rows, html) => rows.length > PER
    ? `<div class="pager" data-per="${PER}">${html}<div class="pager-nav"><button type="button" data-dir="-1">‹ Previous</button><span></span><button type="button" data-dir="1">Next ›</button></div></div>`
    : html;
  // Rivalry: two teams stacked, with the record and games on the right.
  // Rivalry row: the two teams on one title line (a shared gender / age tag at the end), then a footer with a win / draw / loss bar,
  // the record and games, and the Vs button. `extra` is an optional expandable part under the row.
  // Team tag: gender, club type (Club / Uni / National; junior shows its age group) and age group, joined with dots.
  const typeWord = { club: "Club", university: "Uni", national: "National" };
  const tagOf = (g, a, ct) => {
    const t = [g ? (g === "open" ? "Open" : cap(g)) : "", typeWord[ct] || "", a && a !== "senior" ? (a === a.toUpperCase() ? a : cap(a)) : ""].filter(Boolean).join(" · ");
    return t ? ` <span class="sect">${esc(t)}</span>` : "";
  };
  const rivRow = (a, b, r, { tag = "", link = "", extra = "" } = {}) => {
    const seg = (n, col) => (n > 0 ? `<i style="flex:${n};background:${col}"></i>` : "");
    const rec = r.d ? `${r.w}–${r.d}–${r.l}` : `${r.w}–${r.l}`;
    return `<div class="riv-row"><div class="riv-title">${a}<span class="riv-v">v</span>${b}${tag}</div>`
      + `<div class="riv-foot"><div class="riv-bar" aria-hidden="true">${seg(r.w, CC.navy)}${seg(r.d || 0, CC.silver)}${seg(r.l, CC.lime)}</div>`
      + `<span class="riv-rec"><b>${rec}</b> · ${r.g} games</span>${link}</div>${extra}</div>`;
  };
  // One team-vs-team pairing with its win / draw / loss bar, as on the club page.
  const pairItem = (p, max) => {
    const d = p.g - p.w - p.l, seg = (n, col) => (n > 0 ? `<i style="flex:${n};background:${col}"></i>` : "");
    return `<li><div class="vs-main"><span class="vs-names">${esc(p.tname)} v ${esc(p.oname)}</span><span class="dim">${p.g} ${p.g === 1 ? "game" : "games"} · ${p.w}–${p.l}</span><a class="h2h-link" href="#/h2h/${p.tid}/${p.oid}" aria-label="View head to head: ${esc(p.tname)} v ${esc(p.oname)}">Vs</a></div>`
      + `<div class="vs-bar" style="width:${(p.g / max) * 100}%">${seg(p.w, CC.navy)}${seg(d, CC.silver)}${seg(p.l, CC.lime)}</div></li>`;
  };

  const panels = [
    { tab: "Most titles", note: "First places, counted in each separate event or division tier.",
      body: more(titles, tbl(`<th>${unit}</th><th class="n">1st</th><th class="n">Top 3</th><th class="n">Entries</th>`,
        titles.map((r) => `<tr><td class="team">${who(r)}</td><td class="n num">${r.gold}</td><td class="n num">${r.podium}</td><td class="n num dim">${r.apps}</td></tr>`).join(""))) },
    { tab: "Most wins", note: "Games won across all recorded games.",
      body: more(most, tbl(`<th>${unit}</th><th class="n">Wins</th><th class="n">W–L</th><th class="n">Win %</th>`,
        most.map((r) => `<tr><td class="team">${who(r)}</td><td class="n num">${r.w}</td><td class="n num dim">${r.w}–${r.l}</td><td class="n num">${pct(r.w / r.g)}</td></tr>`).join(""))) },
    { tab: "Best win rate", note: `${byTeam ? "Teams" : "Clubs"} with 20+ games. The dot is the win rate; the number beside it is how many games it is based on.`,
      body: (winpct.length ? more(winpct, lollipopRows(winpct.map((r) => ({ label: who(r), value: r.w / r.g, text: `${pct(r.w / r.g)} · ${r.g} games`, tip: [r.name, `${pct(r.w / r.g)} wins (${r.w}–${r.l})`, `${r.g} games`] })))) : '<p class="empty">No data for these filters.</p>')
        + (winpct.length ? tableToggle(tbl(`<th>${unit}</th><th class="n">Games</th><th class="n">Win %</th><th class="n">GD</th>`,
          winpct.map((r) => `<tr><td class="team">${who(r)}</td><td class="n num dim">${r.g}</td><td class="n num">${pct(r.w / r.g)}</td><td class="n num">${gd(r.gd)}</td></tr>`).join(""))) : "") },
    { tab: "Biggest rivalries", note: `Pairs of ${byTeam ? "teams" : "clubs"} who have played each other the most. In the bar, dark is the first team's wins, lime the second's, and grey the draws.`,
      body: rivals.length
        ? more(rivals, `<div class="riv-list">${rivals.map((r) => {
          if (byTeam) {
            const same = r.g1 === r.g2 && r.a1 === r.a2 && r.t1 === r.t2;
            const tag = same ? tagOf(r.g1, r.a1, r.t1) : "";
            const link = `<a class="h2h-link" href="#/h2h/${r.id1}/${r.id2}" aria-label="View head to head: ${esc(r.n1)} v ${esc(r.n2)}">Vs</a>`;
            return same
              ? rivRow(`<a href="#/team/${r.id1}">${esc(r.n1)}</a>`, `<a href="#/team/${r.id2}">${esc(r.n2)}</a>`, r, { tag, link })
              : rivRow(`<a href="#/team/${r.id1}">${esc(r.n1)}</a>${tagOf(r.g1, r.a1, r.t1)}`, `<a href="#/team/${r.id2}">${esc(r.n2)}</a>${tagOf(r.g2, r.a2, r.t2)}`, r, { link });
          }
          const ps = pairsByClub[`${r.id1}|${r.id2}`] || [];
          const max = Math.max(...ps.map((p) => p.g), 1);
          const extra = ps.length ? `<details class="vs-group"><summary>Team pairings</summary><ul class="vs-list">${ps.map((p) => pairItem(p, max)).join("")}</ul></details>` : "";
          return rivRow(L.club(r.id1, r.n1), L.club(r.id2, r.n2), r, { extra });
        }).join("")}</div>`)
        : `<p class="empty">No data for these filters.</p>` },
  ];

  const switcher = `<div class="unit-toggle"><span class="unit-label">Show</span><div class="seg" role="group" aria-label="Show leaderboards by">${[["", "Clubs"], ["team", "Teams"]].map(([v, t]) => `<button type="button" data-seg="by" data-v="${v}" class="${(query.by || "") === v ? "on" : ""}">${t}</button>`).join("")}</div></div>`;

  app.innerHTML = `<div class="pagehead"><h1>Stats</h1><p class="sub">Use the filters to slice everything below.</p></div>${filterBar(query, { extra: ctypeSelect(query), extraActive: !!query.ctype, seasonRange: true })}
    ${switcher}
    ${tabbed(`${unit} leaderboards`, "leaderboards", panels)}`;
  app.querySelectorAll(".tabs").forEach((sec) => sec.querySelector(".seg")!.addEventListener("click", (e) => {
    const btn = (e.target as Element).closest<HTMLElement>("[data-tab]"); if (!btn) return;
    STATS_TAB[(sec as HTMLElement).dataset.key!] = +btn.dataset.tab!;
    sec.querySelectorAll("[data-tab]").forEach((b) => { const on = b === btn; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
    sec.querySelectorAll<HTMLElement>("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== btn.dataset.tab; });
  }));
  app.querySelectorAll(".pager").forEach(initPager);
  bindFilters();
}
/* Pages through a list: shows PER rows at a time (table rows, lollipop rows or rivalry rows inside the pager). */
function initPager(el) {
  const items = [...el.querySelectorAll("tbody > tr, .lolli-row, .riv-row")];
  const per = +el.dataset.per, pages = Math.ceil(items.length / per);
  const nav = el.querySelector(".pager-nav"), label = nav.querySelector("span");
  let p = 0;
  const show = () => {
    items.forEach((it, i) => { it.hidden = i < p * per || i >= (p + 1) * per; });
    label.textContent = `Page ${p + 1} of ${pages} · ${items.length} in total`;
    nav.querySelector('[data-dir="-1"]').disabled = p === 0;
    nav.querySelector('[data-dir="1"]').disabled = p >= pages - 1;
  };
  nav.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dir]"); if (!b) return;
    p = Math.min(pages - 1, Math.max(0, p + +b.dataset.dir)); show();
  });
  show();
}
