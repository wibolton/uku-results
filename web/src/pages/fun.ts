import { L, app, esc, noMatches, ordinal, parseHash, q, sect, wordMatch } from "../core";
import { SCOPE, bindTabs, paged, tabbed } from "../shared";
import { bindFilters, filterBar, filterSql } from "../filters";
import { allSeries, winnersByYear } from "./series";
import { confetti } from "../eggs";
/* Page: fun stats. All-time lists that are more fun than serious, and a chain of wins to the national champions. */

/* A ranked list, a page at a time: rows are [main cell, ...figures]. `wide` adds a column of detail where there is room for it;
   `sorted` is the figure the list arrives ordered by, when its header should say so. */
const list = (heads: string[], rows: any[][], wide?: { head: string; cells: string[] }, sorted?: number, extra = 0) =>  // the last `extra` figures are left off phones
  paged(rows, `<table class="rows board"><thead><tr><th class="n rank">#</th><th>${heads[0]}</th>${wide ? `<th class="hide-s">${wide.head}</th>` : ""}${heads.slice(1).map((h, j) => `<th class="n${j >= heads.length - 1 - extra ? " hide-s" : ""}${j === sorted ? ` desc" data-dir="desc" aria-sort="descending` : ""}">${h}</th>`).join("")}</tr></thead><tbody>
  ${rows.map(([main, ...figs], i) => `<tr><td class="n rank">${i + 1}</td><td class="main">${main}</td>${wide ? `<td class="hide-s">${wide.cells[i]}</td>` : ""}${figs.map((f, j) => `<td class="n num${j ? " dim" : ""}${j >= figs.length - extra ? " hide-s" : ""}">${f}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
/* The "?" beside "Adjusted": its text shows on mouseover, keyboard focus or a tap, and pressing it doesn't sort the column. */
const ADJUSTED_HELP = "Places gained compared with what’s usual for a similar seed.";
const explain = (text: string) => `<span class="why" tabindex="0" role="note" aria-label="${text}" data-why="${text}">?</span>`;
/* A tournament and its season, as detail in a column of its own. */
const event = (tid: number, name: string, season: string) => `${L.t(tid, name, season)}<span class="t-sub under">${esc(season)}</span>`;

/* Every list takes the page's filters: `f` is a condition on tournaments `t`. */
type Filter = ReturnType<typeof filterSql>;
const and = (f: Filter, cond: string) => `${f.where ? f.where + " AND " : "WHERE "}${cond}`;

/* Won and lost by a single point. A 1-0 is a win recorded without a score, so it doesn't count. */
const onePoint = (f: Filter) => q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, SUM(r.pf = r.pa + 1) w, SUM(r.pa = r.pf + 1) l FROM results r
  JOIN tournaments t ON t.id = r.tournament_id JOIN teams tm ON tm.id = r.team_id
  ${and(f, "MAX(r.pf, r.pa) > 1")} GROUP BY tm.id HAVING w > 0 ORDER BY w DESC, l, tm.name`, f.params);

/* Teams by titles in which they won every one of their recorded games (six or more). */
const perfectTitles = (f: Filter) => `SELECT ch.team_id, ch.tournament_id, COUNT(*) games FROM champions ch
  JOIN tournaments t ON t.id = ch.tournament_id JOIN results r ON r.tournament_id = ch.tournament_id AND r.team_id = ch.team_id
  ${f.where} GROUP BY ch.tournament_id HAVING COUNT(*) >= 6 AND SUM(r.pf > r.pa) = COUNT(*)`;
const unbeaten = (f: Filter) => q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, COUNT(*) n FROM (${perfectTitles(f)}) u
  JOIN teams tm ON tm.id = u.team_id GROUP BY tm.id ORDER BY n DESC, tm.name`, f.params);

/* The most recent of a team's rows from a query that gives tid, event and season, newest first. */
const latest = (rows: any[], sql: (team: number) => Record<string, any>[]) => rows.map((r) => { const e = sql(r.id)[0]; return e ? event(e.tid, e.event, e.season) : ""; });

/* Teams by second places, one a tournament. */
const secondPlaces = (f: Filter) => q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, COUNT(DISTINCT t.id) n FROM standings s
  JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id ${and(f, "s.rank = 2")} GROUP BY tm.id ORDER BY n DESC, tm.name`, f.params);

/* Single tournaments where a team finished furthest above its seeding. Data files built before seedings have no seeds. */
const hasSeeds = () => q("PRAGMA table_info(standings)").some((c) => c.name === "seed");
const climbs = (f: Filter) => q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, t.id tid, t.name event, t.season, s.seed, s.rank, s.seed - s.rank up FROM standings s
  JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id ${and(f, "s.seed - s.rank >= 3")} ORDER BY up DESC, s.rank, t.year DESC, tm.name`, f.params);

/* Single games won by the side with the higher seed number, eight or more apart, the widest gap between the two first, then the winning margin.
   Seeds are the ones each side carried into the game. Data files built before game seeds have none. */
const MIN_GAP = 8;
const hasGameSeeds = () => q("PRAGMA table_info(games)").some((c) => c.name === "home_seed");
const shocks = (f: Filter) => q(`SELECT w.id aid, w.name a, l.id bid, l.name b, u.pf, u.pa, u.ws, u.ls, u.ws - u.ls gap, t.id tid, t.name event, t.season FROM (
    SELECT tournament_id, home_team_id w, away_team_id l, home_score pf, away_score pa, home_seed ws, away_seed ls FROM games WHERE home_score > away_score
    UNION ALL SELECT tournament_id, away_team_id, home_team_id, away_score, home_score, away_seed, home_seed FROM games WHERE away_score > home_score) u
  JOIN tournaments t ON t.id = u.tournament_id JOIN teams w ON w.id = u.w JOIN teams l ON l.id = u.l
  ${and(f, `u.ws - u.ls >= ${MIN_GAP}`)} ORDER BY gap DESC, u.pf - u.pa DESC, t.year DESC, t.name, w.name`, f.params);

/* The underdog's chance of winning, as a percentage, from the two seeds alone: a logistic curve in the difference of their
   square roots (so a place near the top counts for more), with a 4% floor. Fitted to the seeded games in the data. */
const chance = (under: number, fav: number) => 4 + 92 / (1 + Math.exp(1.5 * (Math.sqrt(under) - Math.sqrt(fav))));
const CHANCE_HELP = "An estimate of how often a team with this seed beats one with that seed, based on all seeded games here. It looks only at the seeds, not the teams.";

/* Teams that usually finish above their seed, over ten or more seeded entries. `gained` is the plain average of places gained. `adjusted`
   compares each entry with what is usual for a seed from the same tenth of its field, so a bottom seed gets no credit for having
   nowhere to go but up. The list is ordered by `adjusted`. */
const MIN_ENTRIES = 10;
function underrated(f: Filter) {
  const rows = q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, t.id tid, t.name event, t.season, s.seed, s.rank, n.field FROM standings s
    JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id
    JOIN (SELECT tournament_id, COUNT(*) field FROM standings GROUP BY tournament_id) n ON n.tournament_id = s.tournament_id
    ${and(f, "s.seed IS NOT NULL AND s.rank IS NOT NULL")} ORDER BY t.year DESC, t.name`, f.params);
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const group = (key: (r: any) => number) => {
    const groups = new Map<number, any[]>();
    for (const r of rows) { if (!groups.has(key(r))) groups.set(key(r), []); groups.get(key(r))!.push(r); }
    return groups;
  };
  const tenth = (r) => Math.min(9, Math.floor((10 * (r.seed - 1)) / Math.max(1, r.field - 1)));
  const usual = new Map([...group(tenth)].map(([k, v]) => [k, mean(v.map((r) => r.seed - r.rank))]));
  return [...group((r) => r.id).values()].filter((v) => v.length >= MIN_ENTRIES)
    .map((v) => ({ ...v[0], entries: v.length, gained: mean(v.map((r) => r.seed - r.rank)), adjusted: mean(v.map((r) => r.seed - r.rank - usual.get(tenth(r))!)),
      best: v.reduce((a, b) => (b.seed - b.rank > a.seed - a.rank ? b : a)) }))
    .filter((r) => r.adjusted > 0).sort((a, b) => b.adjusted - a.adjusted || b.entries - a.entries || a.name.localeCompare(b.name));
}
const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)}`;

/* What a row's figure is made of, opened under its name. */
const drill = (label: string, kind: string, team: number) => `<details class="drill" data-kind="${kind}" data-team="${team}"><summary>${label}</summary><ul></ul></details>`;
const titlesOf = (team: number, f: Filter): string[] => q(`SELECT t.id, t.name, t.season, u.games FROM (${perfectTitles(f)}) u
  JOIN tournaments t ON t.id = u.tournament_id WHERE u.team_id = ? ORDER BY t.season DESC, t.name`, [...f.params, team])
  .map((r) => `${L.t(r.id, r.name, r.season)}<small>${esc(r.season)}, ${r.games} games</small>`);
const winsOf = (team: number, f: Filter): string[] => q(`SELECT r.pf, r.pa, b.name b, t.id tid, t.name event, t.season FROM results r
  JOIN tournaments t ON t.id = r.tournament_id JOIN teams b ON b.id = r.opp_id
  ${and(f, "r.team_id = ? AND r.pf = r.pa + 1 AND r.pf > 1")} ORDER BY t.season DESC, t.name`, [...f.params, team])
  .map((r) => `<b class="num">${r.pf}–${r.pa}</b> against ${esc(r.b)}<small>${L.t(r.tid, r.event, r.season)}, ${esc(r.season)}</small>`);

const secondsOf = (team: number, f: Filter): string[] => q(`SELECT DISTINCT t.id, t.name, t.season FROM standings s JOIN tournaments t ON t.id = s.tournament_id
  ${and(f, "s.team_id = ? AND s.rank = 2")} ORDER BY t.season DESC, t.name`, [...f.params, team])
  .map((r) => `${L.t(r.id, r.name, r.season)}<small>${esc(r.season)}</small>`);

const lastTitle = (team: number, f: Filter) => q(`SELECT t.id tid, t.name event, t.season FROM (${perfectTitles(f)}) u
  JOIN tournaments t ON t.id = u.tournament_id WHERE u.team_id = ? ORDER BY t.season DESC, t.name LIMIT 1`, [...f.params, team]);
const lastSecond = (team: number, f: Filter) => q(`SELECT t.id tid, t.name event, t.season FROM standings s JOIN tournaments t ON t.id = s.tournament_id
  ${and(f, "s.team_id = ? AND s.rank = 2")} ORDER BY t.season DESC, t.name LIMIT 1`, [...f.params, team]);
const lastOnePoint = (team: number, f: Filter) => q(`SELECT t.id tid, t.name event, t.season FROM results r JOIN tournaments t ON t.id = r.tournament_id
  ${and(f, "r.team_id = ? AND r.pf = r.pa + 1 AND r.pf > 1")} ORDER BY t.season DESC, t.name LIMIT 1`, [...f.params, team]);

/* A team's name without its division word, split from what marks it as a first or second side: "Bristol Mixed 2" is Bristol, 2. */
function side(name: string) {
  const plain = name.replace(/\((mixed|men|women|open)\)|\b(mixed|men|women|open)\b/gi, "").replace(/\s+/g, " ").trim();
  const m = plain.match(/^(.*) (1|2|A|B|Reserves)$/);
  return m ? { base: m[1], mark: m[2] } : { base: plain, mark: "" };
}
/* "X 2" or "X Reserves" over "X 1" or plain "X", and "X B" over "X A". */
function secondBeatFirst(winner: string, loser: string) {
  const w = side(winner), l = side(loser);
  return w.base === l.base && ((["2", "Reserves"].includes(w.mark) && ["1", ""].includes(l.mark)) || (w.mark === "B" && l.mark === "A"));
}
const seconds = (f: Filter) => q(`SELECT r.pf, r.pa, a.id aid, a.name a, b.id bid, b.name b, t.id tid, t.name event, t.season
  FROM results r JOIN teams a ON a.id = r.team_id JOIN teams b ON b.id = r.opp_id JOIN tournaments t ON t.id = r.tournament_id
  ${and(f, "r.pf > r.pa AND a.club_id = b.club_id AND a.gender IS b.gender AND a.age_category IS b.age_category")}
  ORDER BY r.pf - r.pa DESC, t.year DESC, t.name`, f.params).filter((r) => secondBeatFirst(r.a, r.b));

/* ---------- beat the champions ---------- */
const GENDERS = [
  { label: "Open", genders: "'open', 'men'", slug: "open" },
  { label: "Women’s", genders: "'women'", slug: "womens" },
  { label: "Mixed", genders: "'mixed'", slug: "mixed" },
];
const AGES = ["senior", "U20", "U17", "U14"];
/* A team's division, and the nationals that crown its champions: club outdoor for seniors, its own age group's for juniors (indoor where there have been none outdoors). */
function divisionOf(team) {
  const g = GENDERS.find((x) => x.genders.includes(`'${team.gender}'`))!, age: string = team.age_category, junior = age !== "senior";
  const series = (junior ? ["outdoor", "indoor"] : ["outdoor"]).map((surface) => `${junior ? age.toLowerCase() : "club"}-${g.slug}-${surface}-nationals`);
  return { label: junior ? `${age} ${g.label}` : g.label, genders: g.genders, age, series };
}
/* The latest winner of the division's nationals. */
function champion(div: ReturnType<typeof divisionOf>) {
  for (const id of div.series) {
    const s = allSeries().get(id), won = s && winnersByYear(s).find((e) => e.champ_club);
    if (won) return won;
  }
}
/* The shortest chain of wins from one team to another, in games of one division and age group: each step is a win by the team before over the team after.
   Where two teams have met more than once, the latest such win is shown. */
function winChain(from: number, to: number, { genders, age }: ReturnType<typeof divisionOf>) {
  const wins = q(`SELECT r.team_id w, r.opp_id l, a.name wname, b.name lname, r.pf, r.pa, t.id tid, t.name event, t.season FROM results r
    JOIN teams a ON a.id = r.team_id JOIN teams b ON b.id = r.opp_id JOIN tournaments t ON t.id = r.tournament_id
    WHERE r.pf > r.pa AND a.age_category = ? AND b.age_category = ? AND a.gender IN (${genders}) AND b.gender IN (${genders}) ORDER BY t.year DESC, t.id DESC`, [age, age]);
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
/* Every senior and junior team with a recorded game. Its club's other names find it too ("Bears" for Warwick). */
const allTeams = () => q(`SELECT t.id, t.name, t.gender, t.age_category, c.name club_name, c.name || ' ' || COALESCE((SELECT names FROM club_aka k WHERE k.club_id = c.id), '') club
  FROM teams t JOIN clubs c ON c.id = t.club_id JOIN (SELECT team_id, COUNT(*) n FROM results GROUP BY team_id) g ON g.team_id = t.id
  WHERE t.age_category IN (${AGES.map((a) => `'${a}'`).join(", ")}) AND t.gender IN (${GENDERS.map((g) => g.genders).join(", ")}) ORDER BY g.n DESC, t.name`);
/* Teams holding every word typed, those whose own name does first. The busiest sixty, then listed by age group and gender. */
function matching(teams, text: string) {
  const words = text.split(/\s+/).filter(Boolean), has = (s: string) => words.every((w) => wordMatch(s, w));
  const found = teams.filter((t) => has(`${t.name} ${t.club}`));
  const order = (t) => AGES.indexOf(t.age_category) * 10 + GENDERS.findIndex((g) => g.genders.includes(`'${t.gender}'`));
  return [...found.filter((t) => has(t.name)), ...found.filter((t) => !has(t.name))].slice(0, 60)
    .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
}
/* Beside the search: the chosen team's club and division, as team names alone are often shared. */
const tagOf = (t) => `<small>${esc(t.club_name)}</small> ${sect(t.gender, t.age_category)}`;
function chainHtml(team: any) {
  if (!team) return "";
  const div = divisionOf(team), champ = champion(div);
  if (!champ) return `<p class="note">There are no recorded ${div.label} national champions to chase.</p>`;
  const title = `the ${champ.season} ${div.label} national champions`;
  if (team.id === champ.champ_team) return `<p class="note">${esc(team.name)} are ${title}. Nothing to prove.</p>`;
  const chain = winChain(team.id, champ.champ_team, div);
  if (!chain) return `<p class="note">No chain of recorded ${div.label} wins leads from ${esc(team.name)} to ${title}.</p>`;
  // A flow from the chosen team down to the champions: each team, then the game that leads to the next one.
  return `<ol class="chain">${chain.map((g) => `<li><b>${L.teamPage(g.w, g.wname)}</b>
    <p>beat <span class="num">${g.pf}–${g.pa}</span><small>${L.t(g.tid, g.event, g.season)}, ${esc(g.season)}</small></p></li>`).join("")}
    <li class="champ"><b>${L.teamPage(champ.champ_team, chain[chain.length - 1].lname)}</b><p><small>${title.replace(/^the /, "")}</small></p></li></ol>
    <p class="note">By this logic, ${esc(team.name)} should be national champions.</p>`;
}

export function fun({ query }) {
  const teams = allTeams();
  let team = teams.find((t) => t.id === +query.team) || null;
  const f = filterSql(query);
  const upsets = seconds(f), risers = hasSeeds() ? climbs(f) : null, under = hasSeeds() ? underrated(f) : null;
  // least likely first, then by winning margin
  const giants = hasGameSeeds() ? shocks(f).sort((a, b) => chance(a.ws, a.ls) - chance(b.ws, b.ls) || (b.pf - b.pa) - (a.pf - a.pa)) : null;
  const close = onePoint(f), perfect = unbeaten(f), nearly = secondPlaces(f);
  const orNone = (rows: any[], html: () => string) => (rows.length ? html() : noMatches("results"));
  const who = (r) => L.teamPage(r.id, r.name, r.gender, r.age_category);
  const panels = [
    { tab: "Unbeaten champions", note: "Six or more games, none lost.",
      body: `<div id="f-unbeaten">${orNone(perfect, () => list(["Team", "Titles"], perfect.map((r) => [who(r) + drill("Show titles", "titles", r.id), r.n]), { head: "Latest", cells: latest(perfect, (id) => lastTitle(id, f)) }))}</div>` },
    { tab: "Always the bridesmaid", body: `<div id="f-nearly">${orNone(nearly, () => list(["Team", "Silver medals"], nearly.map((r) => [who(r) + drill("Show tournaments", "seconds", r.id), r.n]), { head: "Latest", cells: latest(nearly, (id) => lastSecond(id, f)) }))}</div>` },
    { tab: "One-point wins", body: `<div id="f-close">${orNone(close, () => list(["Team", "Won by 1", "Lost by 1"], close.map((r) => [who(r) + drill("Show games", "games", r.id), r.w, r.l]), { head: "Latest one-point win", cells: latest(close, (id) => lastOnePoint(id, f)) }))}</div>` },
    { tab: "Seconds beat firsts", body: `<div id="f-seconds">${orNone(upsets, () => paged(upsets, `<table class="rows board"><thead><tr><th>Result</th><th class="hide-s">Tournament</th><th class="n">Score</th></tr></thead><tbody>${upsets.map((r) => `<tr><td class="main">${L.teamPage(r.aid, r.a)} beat ${L.teamPage(r.bid, r.b)}<span class="t-sub under only-s">${L.t(r.tid, r.event, r.season)}, ${esc(r.season)}</span></td><td class="hide-s">${event(r.tid, r.event, r.season)}</td><td class="n num">${r.pf}–${r.pa}</td></tr>`).join("")}</tbody></table>`))}</div>` },
  ];
  if (risers) panels.push({ tab: "Beat the seeding", note: "Three places or more, at events with a recorded seeding.",
    body: `<div id="f-climbs">${orNone(risers, () => list(["Team", "Places up", "Seed", "Finish"], risers.map((r) => [`${who(r)}<span class="t-sub under only-s">${L.t(r.tid, r.event, r.season)}, ${esc(r.season)}</span>`, `<span class="mv up">▲${r.up}</span>`, ordinal(r.seed), ordinal(r.rank)]), { head: "Tournament", cells: risers.map((r) => event(r.tid, r.event, r.season)) }))}</div>` });
  if (giants) panels.push({ tab: "Biggest upsets", note: "Wins over a team seeded eight or more places higher, going by the seeds at the time of the game. Least likely first.",
    body: `<div id="f-shocks">${orNone(giants, () => paged(giants, `<table class="rows board"><thead><tr><th>Result</th><th class="hide-s">Tournament</th><th class="n hide-s">Seeds</th><th class="n asc" data-first="asc" data-dir="asc" aria-sort="ascending">Chance ${explain(CHANCE_HELP)}</th><th class="n">Gap</th><th class="n">Score</th></tr></thead><tbody>${giants.map((r) => `<tr><td class="main">${L.teamPage(r.aid, r.a)} beat ${L.teamPage(r.bid, r.b)}<span class="t-sub under only-s">Seeds ${r.ws} v ${r.ls}</span><span class="t-sub under only-s">${L.t(r.tid, r.event, r.season)}, ${esc(r.season)}</span></td><td class="hide-s">${event(r.tid, r.event, r.season)}</td><td class="n num dim hide-s">${r.ws} v ${r.ls}</td><td class="n num">${chance(r.ws, r.ls).toFixed(1)}%</td><td class="n num dim">${r.gap}</td><td class="n num">${r.pf}–${r.pa}</td></tr>`).join("")}</tbody></table>`))}</div>` });
  if (under) panels.push({ tab: "Most underrated", note: "Teams that regularly finish higher than others with a similar seed.",
    body: `<div id="f-under">${orNone(under, () => list(["Team", `Adjusted ${explain(ADJUSTED_HELP)}`, "Avg. gained", "Tournaments"], under.map((r) => [who(r), signed(r.adjusted), signed(r.gained), r.entries]),
      { head: "Best climb", cells: under.map((r) => `<span class="mv up">▲${r.best.seed - r.best.rank}</span> ${L.t(r.best.tid, r.best.event, r.best.season)}<span class="t-sub under">${esc(r.best.season)}</span>`) }, 0, 1))}</div>` });
  // the most interesting first: the first one is what opens
  const ORDER = ["Most underrated", "Beat the seeding", "Biggest upsets", "Seconds beat firsts", "Unbeaten champions", "Always the bridesmaid", "One-point wins"];
  panels.sort((a, b) => ORDER.indexOf(a.tab) - ORDER.indexOf(b.tab));
  app.innerHTML = `<div class="pagehead"><h1>Fun stats</h1><p class="note"><a href="#/stats">Stats</a>: titles, wins and rivalries.</p></div>
    <section class="sec chain-sec" id="f-chain"><div><h2>Beat the champions</h2>
      <div class="chain-pick"><div class="searchbox"><input type="search" id="chain-find" placeholder="Find your team" aria-label="Find your team" autocomplete="off" enterkeyhint="go" value="${esc(team?.name || "")}"><div class="results" hidden></div></div><span id="chain-tag">${team ? tagOf(team) : ""}</span></div>
      </div><div id="chain-out" aria-live="polite">${chainHtml(team)}</div></section>
    <div class="fun-lists foldable">${filterBar(query, { only: [...SCOPE, "type", "season"], seasonRange: true })}
    ${tabbed("Fun lists", "fun", panels)}</div>`;
  bindTabs();
  app.querySelectorAll<HTMLElement>(".why").forEach((w) => ["click", "keydown"].forEach((type) => w.addEventListener(type, (e) => e.stopPropagation())));
  // A hidden extra: tapping the bridesmaids' tab when it is already open throws them some confetti.
  app.querySelector<HTMLElement>(".fun-lists .tablist")!.addEventListener("click", (e) => {
    const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
    if (tab?.textContent!.includes("bridesmaid") && tab.getAttribute("aria-selected") === "true") confetti();
  }, true);  // before the tabs mark it open
  app.querySelector<HTMLElement>(".fun-lists")!.addEventListener("toggle", (e) => {
    const d = e.target as HTMLDetailsElement, ul = d.querySelector("ul");
    if (!d.classList.contains("drill") || !d.open || !ul || ul.firstChild) return;
    const items = ({ titles: titlesOf, games: winsOf, seconds: secondsOf } as Record<string, typeof titlesOf>)[d.dataset.kind!](+d.dataset.team!, f);
    ul.innerHTML = items.map((i) => `<li>${i}</li>`).join("");
  }, true);  // toggle doesn't bubble
  bindFilters();
  const out = document.getElementById("chain-out")!, input = document.getElementById("chain-find") as HTMLInputElement;
  const box = input.nextElementSibling as HTMLElement, tag = document.getElementById("chain-tag")!;
  /* The choice is redrawn in place and kept in the address, so a chain can be shared. */
  const show = (next) => {  // null goes back to the start
    team = next;
    tag.innerHTML = team ? tagOf(team) : "";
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
    box.innerHTML = found.length ? `<div class="hits">${found.map((t) => `<button type="button" data-team="${t.id}"><span>${esc(t.name)}<small>${esc(t.club_name)}</small></span>${sect(t.gender, t.age_category)}</button>`).join("")}</div>`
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
