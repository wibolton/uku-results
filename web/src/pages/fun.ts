import { L, app, esc, noMatches, one, parseHash, q, sect, wordMatch } from "../core";
import { SCOPE } from "../shared";
import { bindFilters, filterBar, filterSql } from "../filters";
import { allSeries, seriesHref, winnersByYear } from "./series";
/* Page: fun stats. All-time lists that are more fun than serious, and a chain of wins to the national champions. */

/* A top ten: rows are [main cell, ...figures]. */
const list = (heads: string[], rows: any[][]) =>
  `<table class="rows"><thead><tr><th class="n rank">#</th><th>${heads[0]}</th>${heads.slice(1).map((h) => `<th class="n">${h}</th>`).join("")}</tr></thead><tbody>
  ${rows.map(([main, ...figs], i) => `<tr><td class="n rank">${i + 1}</td><td class="main">${main}</td>${figs.map((f, j) => `<td class="n num${j ? " dim" : ""}">${f}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const section = (id: string, title: string, note: string, body: string) =>
  `<section class="sec" id="${id}"><h2>${title}</h2><p class="note">${note}</p><div>${body}</div></section>`;

/* Every list takes the page's filters: `f` is a condition on tournaments `t`. */
type Filter = ReturnType<typeof filterSql>;
const and = (f: Filter, cond: string) => `${f.where ? f.where + " AND " : "WHERE "}${cond}`;

/* Won and lost by a single point. A 1-0 is a win recorded without a score, so it doesn't count. */
const onePoint = (f: Filter) => q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, SUM(r.pf = r.pa + 1) w, SUM(r.pa = r.pf + 1) l FROM results r
  JOIN tournaments t ON t.id = r.tournament_id JOIN teams tm ON tm.id = r.team_id
  ${and(f, "MAX(r.pf, r.pa) > 1")} GROUP BY tm.id HAVING w > 0 ORDER BY w DESC, l, tm.name LIMIT 10`, f.params);

/* The longest run of seasons in which one club won an event. Seasons with no recorded winner are passed over. */
function dynasties(f: Filter) {
  const wanted = new Set(q(`SELECT t.id FROM tournaments t ${f.where}`, f.params).map((t) => t.id));
  const out: { s: any; club: number; n: number; from: string; to: string }[] = [];
  for (const s of allSeries().values()) {
    const seasons = new Map<string, Set<number>>();
    for (const e of winnersByYear(s).reverse()) {
      if (!e.champ_club || !wanted.has(e.id)) continue;
      if (!seasons.has(e.season)) seasons.set(e.season, new Set());
      seasons.get(e.season)!.add(e.champ_club);
    }
    let best = { s, club: 0, n: 0, from: "", to: "" }, run = { ...best };
    for (const [season, clubs] of seasons) {
      const club = clubs.size === 1 ? [...clubs][0] : 0;  // two different winners in one season end a run
      run = club && club === run.club ? { ...run, n: run.n + 1, to: season } : { s, club, n: club ? 1 : 0, from: season, to: season };
      if (run.n > best.n) best = run;
    }
    if (best.n >= 3) out.push(best);
  }
  return out.sort((a, b) => b.n - a.n || (a.to < b.to ? 1 : -1)).slice(0, 10);
}

/* Teams by titles in which they won every one of their recorded games (six or more). */
const perfectTitles = (f: Filter) => `SELECT ch.team_id, ch.tournament_id, COUNT(*) games FROM champions ch
  JOIN tournaments t ON t.id = ch.tournament_id JOIN results r ON r.tournament_id = ch.tournament_id AND r.team_id = ch.team_id
  ${f.where} GROUP BY ch.tournament_id HAVING COUNT(*) >= 6 AND SUM(r.pf > r.pa) = COUNT(*)`;
const unbeaten = (f: Filter) => q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, COUNT(*) n FROM (${perfectTitles(f)}) u
  JOIN teams tm ON tm.id = u.team_id GROUP BY tm.id ORDER BY n DESC, tm.name LIMIT 10`, f.params);

/* What a row's figure is made of, opened under its name. */
const drill = (label: string, items: string[]) => `<details class="drill"><summary>${label}</summary><ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul></details>`;
const titlesOf = (team: number, f: Filter) => drill("Show titles", q(`SELECT t.id, t.name, t.season, u.games FROM (${perfectTitles(f)}) u
  JOIN tournaments t ON t.id = u.tournament_id WHERE u.team_id = ? ORDER BY t.season DESC, t.name`, [...f.params, team])
  .map((r) => `${L.t(r.id, r.name, r.season)}<small>${esc(r.season)}, ${r.games} games</small>`));
const winsOf = (team: number, f: Filter) => drill("Show games", q(`SELECT r.pf, r.pa, b.name b, t.id tid, t.name event, t.season FROM results r
  JOIN tournaments t ON t.id = r.tournament_id JOIN teams b ON b.id = r.opp_id
  ${and(f, "r.team_id = ? AND r.pf = r.pa + 1 AND r.pf > 1")} ORDER BY t.season DESC, t.name`, [...f.params, team])
  .map((r) => `<b class="num">${r.pf}–${r.pa}</b> against ${esc(r.b)}<small>${L.t(r.tid, r.event, r.season)}, ${esc(r.season)}</small>`));

const seconds = (f: Filter) => q(`SELECT r.pf, r.pa, a.id aid, a.name a, b.id bid, b.name b, t.id tid, t.name event, t.season
  FROM results r JOIN teams a ON a.id = r.team_id JOIN teams b ON b.id = r.opp_id JOIN tournaments t ON t.id = r.tournament_id
  ${and(f, `r.pf > r.pa AND a.club_id = b.club_id AND a.gender IS b.gender AND a.age_category IS b.age_category
    AND a.name LIKE '% 2' AND b.name IN (substr(a.name, 1, length(a.name) - 2), substr(a.name, 1, length(a.name) - 1) || '1')`)}
  ORDER BY r.pf - r.pa DESC, t.year DESC, t.name`, f.params);

/* ---------- beat the champions ---------- */
const DIVS = [
  { v: "open", label: "Open", genders: "'open', 'men'", series: "club-open-outdoor-nationals" },
  { v: "women", label: "Women’s", genders: "'women'", series: "club-womens-outdoor-nationals" },
  { v: "mixed", label: "Mixed", genders: "'mixed'", series: "club-mixed-outdoor-nationals" },
];
/* The latest winner of the division's club outdoor nationals. */
function champion(div: typeof DIVS[number]) {
  const s = allSeries().get(div.series);
  return s && winnersByYear(s).find((e) => e.champ_club);
}
/* The shortest chain of wins from one team to another, in senior games of one division: each step is a win by the team before over the team after.
   Where two teams have met more than once, the latest such win is shown. */
function winChain(from: number, to: number, genders: string) {
  const wins = q(`SELECT r.team_id w, r.opp_id l, a.name wname, b.name lname, r.pf, r.pa, t.id tid, t.name event, t.season FROM results r
    JOIN teams a ON a.id = r.team_id JOIN teams b ON b.id = r.opp_id JOIN tournaments t ON t.id = r.tournament_id
    WHERE r.pf > r.pa AND a.age_category = 'senior' AND b.age_category = 'senior' AND a.gender IN (${genders}) AND b.gender IN (${genders}) ORDER BY t.year DESC, t.id DESC`);
  const beaters = new Map<number, any[]>();
  for (const g of wins) { if (!beaters.has(g.l)) beaters.set(g.l, []); beaters.get(g.l)!.push(g); }
  // Search outwards from the champions, so next.get(team) is that team's first step towards them.
  const next = new Map<number, any>([[to, null]]), queue = [to];
  for (const team of queue) for (const g of beaters.get(team) || []) if (!next.has(g.w)) { next.set(g.w, g); queue.push(g.w); }
  if (!next.has(from)) return null;
  const chain: any[] = [];
  for (let team = from; team !== to; team = next.get(team).l) chain.push(next.get(team));
  return chain;
}
const divisionOf = (gender: string) => DIVS.find((d) => d.genders.includes(`'${gender}'`));
/* Every senior team with a recorded game, most games first. Its club's other names find it too ("Bears" for Warwick). */
const allTeams = () => q(`SELECT t.id, t.name, t.gender, c.name || ' ' || COALESCE((SELECT names FROM club_aka k WHERE k.club_id = c.id), '') club
  FROM teams t JOIN clubs c ON c.id = t.club_id JOIN (SELECT team_id, COUNT(*) n FROM results GROUP BY team_id) g ON g.team_id = t.id
  WHERE t.age_category = 'senior' AND t.gender IN (${DIVS.map((d) => d.genders).join(", ")}) ORDER BY g.n DESC, t.name`);
/* Teams holding every word typed, those whose own name does first. */
function matching(teams, text: string) {
  const words = text.split(/\s+/).filter(Boolean), has = (s: string) => words.every((w) => wordMatch(s, w));
  const found = teams.filter((t) => has(`${t.name} ${t.club}`));
  return [...found.filter((t) => has(t.name)), ...found.filter((t) => !has(t.name))].slice(0, 8);
}
function chainHtml(team: any) {
  if (!team) return `<p class="note">Type your team’s name to see its route to the national champions.</p>`;
  const div = divisionOf(team.gender)!, champ = champion(div);
  if (!champ) return "";
  const title = `the ${champ.season} ${div.label} national champions`;
  if (team.id === champ.champ_team) return `<p class="note">${esc(team.name)} are ${title}. Nothing to prove.</p>`;
  const chain = winChain(team.id, champ.champ_team, div.genders);
  if (!chain) return `<p class="note">No chain of recorded ${div.label} wins leads from ${esc(team.name)} to ${title}.</p>`;
  // A flow from the chosen team down to the champions: each team, then the game that leads to the next one.
  return `<ol class="chain">${chain.map((g) => `<li><b>${L.teamPage(g.w, g.wname)}</b>
    <p>beat <span class="num">${g.pf}–${g.pa}</span><small>${L.t(g.tid, g.event, g.season)}, ${esc(g.season)}</small></p></li>`).join("")}
    <li class="champ"><b>${L.teamPage(champ.champ_team, chain[chain.length - 1].lname)}</b><p><small>${title.replace(/^the /, "")}</small></p></li></ol>
    <p class="note">By this logic, ${esc(team.name)} should be national champions.</p>`;
}

const clubName = (id: number) => one("SELECT name FROM clubs WHERE id = ?", [id]).name;
export function fun({ query }) {
  const teams = allTeams();
  let team = teams.find((t) => t.id === +query.team) || null;
  const f = filterSql(query);
  const upsets = seconds(f);
  const close = onePoint(f), perfect = unbeaten(f), runs = dynasties(f);
  const orNone = (rows: any[], html: () => string) => (rows.length ? html() : noMatches("results"));
  app.innerHTML = `<div class="pagehead"><h1>Fun stats</h1></div>
    <section class="sec chain-sec" id="f-chain"><div><h2>Beat the champions</h2>
      <div class="chain-pick"><div class="searchbox"><input type="search" id="chain-find" placeholder="Find your team" aria-label="Find your team" autocomplete="off" enterkeyhint="go" value="${esc(team?.name || "")}"><div class="results" hidden></div></div><span id="chain-tag">${team ? sect(team.gender, "senior") : ""}</span></div>
      </div><div id="chain-out" aria-live="polite">${chainHtml(team)}</div></section>
    <div class="fun-lists foldable">${filterBar(query, { only: [...SCOPE, "type", "season"], seasonRange: true })}
    <div class="fun-grid">
    ${section("f-unbeaten", "Unbeaten champions", "Titles won without dropping a game, with at least six games played.",
      orNone(perfect, () => list(["Team", "Titles"], perfect.map((r) => [L.teamPage(r.id, r.name, r.gender, r.age_category) + titlesOf(r.id, f), r.n]))))}
    ${section("f-close", "Most games won by a single point", "",
      orNone(close, () => list(["Team", "Won by 1", "Lost by 1"], close.map((r) => [L.teamPage(r.id, r.name, r.gender, r.age_category) + winsOf(r.id, f), r.w, r.l]))))}
    ${section("f-runs", "Dynasties", "Most seasons in a row winning the same event. Seasons with no recorded winner are passed over.",
      orNone(runs, () => list(["Club and event", "Seasons"], runs.map((r) => [`${L.club(r.club, clubName(r.club))}<span class="t-sub under"><a href="${seriesHref(r.s)}">${esc(r.s.name)}</a>, ${esc(r.from)} to ${esc(r.to)}</span>`, String(r.n)]))))}
    ${section("f-seconds", "Seconds beat firsts", `${upsets.length > 10 ? "Top 10 biggest" : "Biggest"} wins by a club’s second team over its first.`, orNone(upsets, () => 
      `<table class="rows"><thead><tr><th>Result</th><th class="n">Score</th></tr></thead><tbody>${upsets.slice(0, 10).map((r) => `<tr><td class="main">${L.teamPage(r.aid, r.a)} beat ${L.teamPage(r.bid, r.b)}<span class="t-sub under">${L.t(r.tid, r.event, r.season)}, ${esc(r.season)}</span></td><td class="n num">${r.pf}–${r.pa}</td></tr>`).join("")}</tbody></table>`))}
    </div></div>`;
  bindFilters();
  const out = document.getElementById("chain-out")!, input = document.getElementById("chain-find") as HTMLInputElement;
  const box = input.nextElementSibling as HTMLElement, tag = document.getElementById("chain-tag")!;
  /* The choice is redrawn in place and kept in the address, so a chain can be shared. */
  const show = (next) => {  // null goes back to the start
    team = next;
    tag.innerHTML = team ? sect(team.gender, "senior") : "";
    out.innerHTML = chainHtml(team);
    const { team: _old, ...rest } = parseHash().query;
    const params = String(new URLSearchParams({ ...rest, ...(team ? { team: String(team.id) } : {}) }));
    history.replaceState(history.state, "", `#/fun${params ? "?" + params : ""}`);
  };
  const pick = (id: number) => {
    show(teams.find((t) => t.id === id)!);
    input.value = team!.name; box.hidden = true;
  };
  const suggest = () => {
    const text = input.value.trim(), found = text.length < 2 ? [] : matching(teams, text);
    box.innerHTML = found.length ? `<div class="hits">${found.map((t) => `<button type="button" data-team="${t.id}"><span>${esc(t.name)}</span>${sect(t.gender, "senior")}</button>`).join("")}</div>`
      : text.length < 2 ? "" : `<p class="no-hits">No team matches “${esc(text)}”.</p>`;
    box.hidden = !box.innerHTML;
  };
  input.addEventListener("input", () => {
    if (!input.value.trim() && team) show(null);  // emptying the box, by hand or with its ×, resets
    suggest();
  });
  input.addEventListener("focus", () => input.select());
  box.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-team]"); if (b) pick(+b.dataset.team!); });
  const wrap = input.parentElement!;
  wrap.addEventListener("focusout", (e) => { if (!wrap.contains(e.relatedTarget as Node)) setTimeout(() => { if (!wrap.contains(document.activeElement)) box.hidden = true; }, 150); });
  wrap.addEventListener("keydown", (e) => {  // arrows move through the matches, Enter takes the first
    const items = [...box.querySelectorAll<HTMLElement>("button")], i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" && items.length) { e.preventDefault(); items[Math.min(i + 1, items.length - 1)].focus(); }
    else if (e.key === "ArrowUp" && i >= 0) { e.preventDefault(); (items[i - 1] || input).focus(); }
    else if (e.key === "Enter" && e.target === input && items.length) { e.preventDefault(); items[0].click(); }
    else if (e.key === "Escape") { box.hidden = true; input.focus(); }
  });
}
