import { L } from "../core";
import { app, cap, esc, gd, head, join2, label, nonSenior, one, q } from "../core";
import { marginChart, tipAttr } from "../charts";
"use strict";
/* Page: team head to head. */

/* Team head to head: every recorded meeting between two teams, from the first team's side. */
export function h2h({ parts }) {
  const [a, b] = [+parts[1], +parts[2]];
  const T = (id) => one("SELECT t.*, c.name club FROM teams t JOIN clubs c ON c.id = t.club_id WHERE t.id = ?", [id]);
  const A = T(a), B = T(b);
  if (!A.id || !B.id || a === b) { app.innerHTML = '<p class="empty">Teams not found.</p>'; return; }
  const meets = q(`SELECT g.id, g.stage, g.day, g.time, t.id tid, t.name tname, t.season, t.year,
        CASE WHEN g.home_team_id = ? THEN g.home_score ELSE g.away_score END pf,
        CASE WHEN g.home_team_id = ? THEN g.away_score ELSE g.home_score END pa
      FROM games g JOIN tournaments t ON t.id = g.tournament_id
      WHERE ((g.home_team_id = ? AND g.away_team_id = ?) OR (g.home_team_id = ? AND g.away_team_id = ?))
        AND g.home_score IS NOT NULL AND g.away_score IS NOT NULL
      ORDER BY t.year DESC, t.id DESC, g.id DESC`, [a, a, a, b, b, a]);   // latest first
  const n = meets.length;
  const res = (m) => (m.pf > m.pa ? "w" : m.pf < m.pa ? "l" : "d");
  const margin = (m) => m.pf - m.pa;
  const w = meets.filter((m) => res(m) === "w").length, l = meets.filter((m) => res(m) === "l").length, d = n - w - l;
  const gf = meets.reduce((x, m) => x + m.pf, 0), ga = meets.reduce((x, m) => x + m.pa, 0);
  const others = q(`SELECT o.id, o.name, o.gender, o.age_category, COUNT(*) g FROM results r JOIN teams o ON o.id = r.opp_id WHERE r.team_id = ? GROUP BY o.id ORDER BY g DESC, o.name`, [a]);
  const secT = (t) => esc(join2([label(t.gender), nonSenior(t.age_category)]));
  const nm = (t) => `${esc(t.name)}`;
  const chrono = [...meets].reverse();                       // oldest first
  const word = { w: "Won", l: "Lost", d: "Drew" };
  const meetTip = (m) => [m.tname, `${A.name} ${m.pf}–${m.pa} ${B.name}`, join2([m.stage ? cap(m.stage) : "", m.season])];

  /* scoreboard: big W / D / L numbers over a proportional split bar, then a goals tug-of-war and recent form */
  const seg = (cls, k, tip) => (k ? `<div class="hseg ${cls}" style="flex:${k}" ${tipAttr(tip)}></div>` : "");
  const gt = gf + ga;
  const form = chrono.slice(-6).map((m) => `<span class="chip ${res(m)}" ${tipAttr(meetTip(m))}>${word[res(m)][0]}</span>`).join("");
  const board = n ? `<section class="h2h-board">
      <div class="h2h-score">
        <div class="h2h-side"><span>${nm(A)}</span><b class="w">${w}</b><small>${w === 1 ? "win" : "wins"}</small></div>
        <div class="h2h-mid"><b class="d">${d}</b><small>${d === 1 ? "draw" : "draws"}</small></div>
        <div class="h2h-side r"><span>${nm(B)}</span><b class="l">${l}</b><small>${l === 1 ? "win" : "wins"}</small></div>
      </div>
      <div class="h2h-split" role="img" aria-label="${esc(A.name)} won ${w}, drew ${d}, lost ${l} of ${n} meetings">${seg("w", w, [`${A.name} wins`, `${w} of ${n}`])}${seg("d", d, ["Draws", `${d} of ${n}`])}${seg("l", l, [`${B.name} wins`, `${l} of ${n}`])}</div>
      <div class="h2h-goals">
        <div class="gl"><b>${gf}</b><small>goals scored</small></div>
        <div class="gbar" role="img" aria-label="Goals ${gf} to ${ga}"><i style="width:${gt ? (gf / gt) * 100 : 50}%"></i></div>
        <div class="gr"><b>${ga}</b><small>goals scored</small></div>
      </div>
      <div class="h2h-foot"><span>Average score <b>${(gf / n).toFixed(1)}–${(ga / n).toFixed(1)}</b> · goal difference ${gd(gf - ga)}</span><span class="form-l">Form <span class="form">${form}</span></span></div>
    </section>` : "";

  /* highlight cards */
  const best = n ? meets.reduce((x, m) => (margin(m) > margin(x) ? m : x)) : null;
  const worst = n ? meets.reduce((x, m) => (margin(m) < margin(x) ? m : x)) : null;
  const tight = meets.filter((m) => Math.abs(margin(m)) <= 1).length;
  let run = 0; if (n) { const r0 = res(meets[0]); while (run < n && res(meets[run]) === r0) run++; }
  const card = (k, v, sub) => `<div class="hl"><span class="hl-k">${k}</span><b class="hl-v">${v}</b><span class="hl-s">${sub}</span></div>`;
  const where = (m) => `${L.t(m.tid, m.tname)}<span class="t-sub">${esc(join2([m.stage ? cap(m.stage) : "", m.season]))}</span>`;
  const cards = n ? [
    card("Last meeting", `<span class="${res(meets[0])}">${meets[0].pf}–${meets[0].pa}</span>`, where(meets[0])),
    best && margin(best) > 0 ? card(`Biggest ${esc(A.name)} win`, `<span class="w">${best.pf}–${best.pa}</span>`, where(best)) : "",
    worst && margin(worst) < 0 ? card(`Biggest ${esc(B.name)} win`, `<span class="l">${worst.pf}–${worst.pa}</span>`, where(worst)) : "",
    card("Current run", `<span class="${res(meets[0])}">${word[res(meets[0])]} ${run > 1 ? run : "last"}</span>`, run > 1 ? `${esc(A.name)} ${word[res(meets[0])].toLowerCase()} the last ${run} meetings` : `${esc(A.name)} ${word[res(meets[0])].toLowerCase()} the latest meeting`),
    n > 1 ? card("Close games", `${tight}<span class="hl-of"> of ${n}</span>`, "decided by a goal or fewer") : "",
  ].join("") : "";

  /* margin timeline: one column per meeting, oldest to latest */
  let prevSeason = null;
  const timeline = n > 1 ? marginChart(chrono.map((m) => {
    const short = m.season && m.season !== prevSeason ? String(m.season).replace(/^20/, "") : ""; prevSeason = m.season;
    return { value: margin(m), short, tip: meetTip(m) };
  }), { aria: `${A.name}'s winning or losing margin in each meeting with ${B.name}, oldest to latest` }) : "";

  const rows = meets.map((m) => `<tr><td>${L.season(m.season)}</td><td class="team">${L.t(m.tid, m.tname)}${m.stage ? `<span class="t-sub">${esc(cap(m.stage))}</span>` : ""}</td>
      <td class="n num sc2">${m.pf}–${m.pa}</td><td class="n rk"><span class="res ${res(m)}">${word[res(m)]}</span></td></tr>`).join("");
  app.innerHTML = head("Head to head", `${nm(A)} <em class="vs">v</em> ${nm(B)}`,
      `<a href="#/team/${a}">${esc(A.club)}</a> ${secT(A) ? `· ${secT(A)}` : ""} &nbsp;|&nbsp; <a href="#/team/${b}">${esc(B.club)}</a> ${secT(B) ? `· ${secT(B)}` : ""} &nbsp;|&nbsp; <a href="#/h2h/${b}/${a}">Swap sides ⇄</a>`)
    + (n ? board + `<div class="h2h-hl">${cards}</div>` : '<p class="empty">No scored games between these teams.</p>')
    + (timeline ? `<section class="sec"><h2>Every meeting <small>win margin for ${esc(A.name)}, oldest to latest</small></h2>${timeline}</section>` : "")
    + `<section class="sec"><h2>Switch opponent</h2><select id="h2h-opp" aria-label="Choose another opponent for ${esc(A.name)}">${others.map((o) => `<option value="${o.id}"${o.id === b ? " selected" : ""}>${esc(o.name)}${secT(o) ? " (" + secT(o) + ")" : ""} · ${o.g} game${o.g === 1 ? "" : "s"}</option>`).join("")}</select></section>`
    + (n ? `<section class="sec"><h2>Meetings <small>${esc(A.name)}'s score first</small></h2><table><thead><tr><th>Season</th><th>Tournament</th><th class="n">Score</th><th class="n">Result</th></tr></thead><tbody>${rows}</tbody></table></section>` : "");
  app.querySelector("#h2h-opp")?.addEventListener("change", (e) => { location.hash = `#/h2h/${a}/${(e.target as HTMLSelectElement).value}`; });
}
