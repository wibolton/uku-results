import { marginChart, tipAttr } from "../charts";
import { L, app, cap, emptyState, esc, head, join2, label, metaList, nonSenior, notFound, one, plural, q, recordBar, sect } from "../core";
import { tournaments } from "./home";
import { club, clubs, team } from "./clubs";
/* Page: team head to head. */

/* Team head to head: every recorded meeting between two teams, from the first team's side. */
export function h2h({ parts }) {
  const [a, b] = [+parts[1], +parts[2]];
  const T = (id) => one("SELECT t.*, c.name club FROM teams t JOIN clubs c ON c.id = t.club_id WHERE t.id = ?", [id]);
  const A = T(a), B = T(b);
  if (!A.id || !B.id || a === b) return notFound("Head to head");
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

  /* scoreboard: wins either side of a split bar, goals beneath, then recent form. Each side keeps one colour throughout: navy for A, lime for B. */
  const form = chrono.slice(-6).map((m) => `<span class="chip ${res(m)}" ${tipAttr(meetTip(m))}>${word[res(m)][0]}</span>`).join("");
  const board = n ? `<section class="h2h-board">
      <div class="h2h-side"><span class="side-a">${nm(A)}</span><b>${w}<small> ${w === 1 ? "win" : "wins"}</small></b></div>
      <div class="h2h-mid">${d ? `<b>${d}</b><small>${d === 1 ? "draw" : "draws"}</small>` : ""}</div>
      <div class="h2h-side r"><span class="side-b">${nm(B)}</span><b>${l}<small> ${l === 1 ? "win" : "wins"}</small></b></div>
      <div class="h2h-split" role="img" aria-label="${esc(A.name)} won ${w}, drew ${d}, lost ${l} of ${n} meetings">${recordBar({ w, d, l }, { sides: true })}</div>
      <dl class="h2h-facts"><div><dt>Goals</dt><dd>${gf}–${ga}</dd></div><div><dt>Average score</dt><dd>${(gf / n).toFixed(1)}–${(ga / n).toFixed(1)}</dd></div><div><dt>${esc(A.name)}’s last ${Math.min(6, n)}, latest on the right</dt><dd class="form">${form}</dd></div></dl>
    </section>` : "";

  /* highlight cards */
  const best = n ? meets.reduce((x, m) => (margin(m) > margin(x) ? m : x)) : null;
  const worst = n ? meets.reduce((x, m) => (margin(m) < margin(x) ? m : x)) : null;
  const tight = meets.filter((m) => Math.abs(margin(m)) <= 1).length;
  let run = 0; if (n) { const r0 = res(meets[0]); while (run < n && res(meets[run]) === r0) run++; }
  const card = (k, v, sub) => `<div class="hl"><span class="hl-k">${k}</span><b class="hl-v">${v}</b><span class="hl-s">${sub}</span></div>`;
  const where = (m) => `${L.t(m.tid, m.tname, m.season)}<span class="t-sub">${esc(join2([m.stage ? cap(m.stage) : "", m.season]))}</span>`;
  const cards = n ? [
    card("Last meeting", `${meets[0].pf}–${meets[0].pa}`, where(meets[0])),
    best && margin(best) > 0 ? card(`Biggest ${esc(A.name)} win`, `${best.pf}–${best.pa}`, where(best)) : "",
    worst && margin(worst) < 0 ? card(`Biggest ${esc(B.name)} win`, `${worst.pf}–${worst.pa}`, where(worst)) : "",
    card("Current run", `${run} ${{ w: run > 1 ? "wins" : "win", l: run > 1 ? "losses" : "loss", d: run > 1 ? "draws" : "draw" }[res(meets[0])]}`, run > 1 ? `${esc(A.name)} ${word[res(meets[0])].toLowerCase()} the last ${run} meetings` : `${esc(A.name)} ${word[res(meets[0])].toLowerCase()} the latest meeting`),
    n > 1 ? card("Close games", `${tight}<span class="hl-of"> of ${n}</span>`, "drawn or decided by one goal") : "",
  ].join("") : "";

  /* margin timeline: one column per meeting, oldest to latest */
  let prevSeason = null;
  const timeline = n > 1 ? marginChart(chrono.map((m) => {
    const short = m.season && m.season !== prevSeason ? String(m.season).replace(/^20/, "") : ""; prevSeason = m.season;
    return { value: margin(m), short, tip: meetTip(m) };
  }), { aria: `${A.name}'s winning or losing margin in each meeting with ${B.name}, oldest to latest` }) : "";

  const rows = meets.map((m) => `<tr><td class="pl"><span class="chip ${res(m)}">${word[res(m)][0]}</span></td><td class="n num score">${m.pf}–${m.pa}</td><td class="main">${L.t(m.tid, m.tname, m.season)}<span class="t-sub only-s">${esc(join2([m.season, m.stage ? cap(m.stage) : ""]))}</span></td><td class="hide-s">${L.season(m.season)}</td><td class="dim hide-s">${esc(cap(m.stage || ""))}</td></tr>`).join("");
  /* The title names both sides once: each links to its team page and carries its division. On phones it is laid out like the scoreboard below. */
  const titleSide = (t, c) => `<span class="${c}">${L.teamPage(t.id, t.name)}${sect(t.gender, t.age_category)}</span>`;
  app.innerHTML = head({
    crumbs: [["Clubs", "#/clubs"], ["Head to head"]], title: `<span class="h2h-title">${titleSide(A, "t-a")} <em class="vs">v</em> ${titleSide(B, "t-b")}</span>`,
    meta: metaList([`<a href="#/h2h/${b}/${a}">Swap sides</a>`]),
    aside: `<div class="opp-pick"><label for="h2h-opp">Opponent</label><select id="h2h-opp">${others.some((o) => o.id === b) ? "" : `<option value="${b}" selected>${nm(B)}</option>`}${others.map((o) => `<option value="${o.id}"${o.id === b ? " selected" : ""}>${esc(o.name)}${secT(o) ? " (" + secT(o) + ")" : ""}, ${plural(o.g, "game")}</option>`).join("")}</select></div>`,
  })
    + (n ? board + `<div class="h2h-hl">${cards}</div>` : emptyState("These teams have no scored games against each other in the archive.", [[A.name, `#/team/${a}`], [B.name, `#/team/${b}`]]))
    + (n ? `<div class="${timeline ? "split wide-main" : ""}"><section class="sec"><h2>Meetings</h2><table class="rows"><thead><tr><th><span class="sr">Result</span></th><th class="n">Score</th><th>Tournament</th><th class="hide-s">Season</th><th class="hide-s">Stage</th></tr></thead><tbody>${rows}</tbody></table></section>
      ${timeline ? `<section class="sec"><h2>Winning margins</h2><p class="note key"><i class="w"></i>${esc(A.name)}<i class="b"></i>${esc(B.name)}</p>${timeline}<p class="note">Oldest to latest.</p></section>` : ""}</div>` : "");
  app.querySelector<HTMLElement>("#h2h-opp")?.addEventListener("change", (e) => { location.hash = `#/h2h/${a}/${(e.target as HTMLSelectElement).value}`; });
}
