import { bindFilters, ctypeSelect, ctypeSql, filterBar, filterSql } from "../filters";
import { L, app, gd, pct, q } from "../core";
import { lollipopRows, tableToggle } from "../charts";
"use strict";
/* Page: stats. */

const STATS_TAB: Record<string, any> = {};  // section title -> index of the tab last chosen
export function stats({ query }) {
  const f = filterSql(query);
  const base = f.params;
  const joinT = (a) => `JOIN tournaments t ON t.id = ${a}.tournament_id`;
  const empty = '<tr><td class="empty" colspan="5">No data for these filters.</td></tr>';

  const andType = (alias) => { const t = ctypeSql(query, alias); return { w: t.sql ? (f.where ? f.where + " AND " : "WHERE ") + t.sql : f.where, p: [...base, ...t.params] }; };
  const ct = andType("c");
  const titles = q(`SELECT c.id, c.name, SUM(s.rank = 1) gold, SUM(s.rank <= 3) podium, COUNT(*) apps
      FROM standings s ${joinT("s")} JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
      GROUP BY c.id HAVING podium > 0 ORDER BY gold DESC, podium DESC, apps DESC LIMIT 15`, ct.p);
  const winpct = q(`SELECT c.id, c.name, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf) - SUM(r.pa) gd FROM results r ${joinT("r")}
      JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
      GROUP BY c.id HAVING g >= 20 ORDER BY CAST(w AS REAL) / g DESC, g DESC LIMIT 15`, ct.p);
  // Rivalries: each pair of clubs once (lower id first), record from the first club's side. Games between two teams of the same club are left out.
  const rivals = q(`SELECT c1.id id1, c1.name n1, c2.id id2, c2.name n2, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf = r.pa) d, SUM(r.pf < r.pa) l
      FROM club_results r ${joinT("r")} JOIN clubs c1 ON c1.id = r.club_id JOIN clubs c2 ON c2.id = r.opp_club_id
      ${f.where ? f.where + " AND" : "WHERE"} r.club_id < r.opp_club_id ${ctypeSql(query, "c1").sql ? "AND " + ctypeSql(query, "c1").sql + " AND " + ctypeSql(query, "c2").sql : ""}
      GROUP BY r.club_id, r.opp_club_id ORDER BY g DESC, c1.name LIMIT 15`, [...base, ...ctypeSql(query, "c1").params, ...ctypeSql(query, "c2").params]);
  const most = q(`SELECT c.id, c.name, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, COUNT(*) g FROM results r ${joinT("r")}
      JOIN teams tm ON tm.id = r.team_id JOIN clubs c ON c.id = tm.club_id ${ct.w}
      GROUP BY c.id ORDER BY w DESC, CAST(w AS REAL) / g DESC LIMIT 15`, ct.p);
  /* One list at a time: a section with a row of tabs and a panel per tab. */
  const tabbed = (title, panels) => {
    const cur = Math.min(STATS_TAB[title] || 0, panels.length - 1);  // the tab picked last time, so changing a filter doesn't reset it
    return `<section class="sec tabs"><h2>${title}</h2>
    <div class="seg" role="tablist">${panels.map((p, i) => `<button type="button" role="tab" data-tab="${i}" class="${i === cur ? "on" : ""}" aria-selected="${i === cur}">${p.tab}</button>`).join("")}</div>
    ${panels.map((p, i) => `<div class="tab-panel" data-panel="${i}" role="tabpanel"${i === cur ? "" : " hidden"}>${p.note ? `<p class="note">${p.note}</p>` : ""}${p.body}</div>`).join("")}</section>`;
  };
  const tbl = (head, rows) => `<table><thead><tr>${head}</tr></thead><tbody>${rows || empty}</tbody></table>`;

  const clubPanels = [
    { tab: "Most titles", note: "First places, counted in each separate event or division tier.",
      body: tbl('<th>Club</th><th class="n">1st</th><th class="n">Top 3</th><th class="n">Entries</th>',
        titles.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="n num">${r.gold}</td><td class="n num">${r.podium}</td><td class="n num dim">${r.apps}</td></tr>`).join("")) },
    { tab: "Most wins", note: "Games won across all recorded games.",
      body: tbl('<th>Club</th><th class="n">Wins</th><th class="n">W–L</th><th class="n">Win %</th>',
        most.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="n num">${r.w}</td><td class="n num dim">${r.w}–${r.l}</td><td class="n num">${pct(r.w / r.g)}</td></tr>`).join("")) },
    { tab: "Best win rate", note: "Clubs with 20+ games. The dot is the win rate; the number beside it is how many games it is based on.",
      body: (winpct.length ? lollipopRows(winpct.map((r) => ({ label: L.club(r.id, r.name), value: r.w / r.g, text: `${pct(r.w / r.g)} · ${r.g} games`, tip: [r.name, `${pct(r.w / r.g)} wins (${r.w}–${r.l})`, `${r.g} games`] }))) : '<p class="empty">No data for these filters.</p>')
        + (winpct.length ? tableToggle(tbl('<th>Club</th><th class="n">Games</th><th class="n">Win %</th><th class="n">GD</th>',
          winpct.map((r) => `<tr><td class="team">${L.club(r.id, r.name)}</td><td class="n num dim">${r.g}</td><td class="n num">${pct(r.w / r.g)}</td><td class="n num">${gd(r.gd)}</td></tr>`).join(""))) : "") },
    { tab: "Biggest rivalries", note: "Pairs of clubs who have played each other the most.",
      body: tbl('<th>Club</th><th class="n">Record</th><th>Club</th><th class="n">Games</th>',
        rivals.map((r) => `<tr><td class="team">${L.club(r.id1, r.n1)}</td><td class="n num">${r.d ? `${r.w}–${r.d}–${r.l}` : `${r.w}–${r.l}`}</td><td class="team">${L.club(r.id2, r.n2)}</td><td class="n num dim">${r.g}</td></tr>`).join("")) },
  ];

  app.innerHTML = `<div class="pagehead"><h1>Stats</h1><p class="sub">Use the filters to slice everything below.</p></div>${filterBar(query)}<div class="filters" style="margin-top:-6px">${ctypeSelect(query)}</div>
    ${tabbed("Club leaderboards", clubPanels)}`;
  app.querySelectorAll(".tabs").forEach((sec) => sec.querySelector(".seg")!.addEventListener("click", (e) => {
    const btn = (e.target as Element).closest<HTMLElement>("[data-tab]"); if (!btn) return;
    STATS_TAB[sec.querySelector("h2")!.textContent!] = +btn.dataset.tab!;
    sec.querySelectorAll("[data-tab]").forEach((b) => { const on = b === btn; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
    sec.querySelectorAll<HTMLElement>("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== btn.dataset.tab; });
  }));
  bindFilters();
}
