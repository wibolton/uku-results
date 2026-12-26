import { genderColour, placementChart, winLineChart } from "./charts";
import { ENTRIES, L, SECTION_COLOURS, allSeasons, app, divClass, esc, figures, fmt, gKey, gd, join2, label, noMatches, nonSenior, one, ordinal, parseHash, pct, place, plural, q, recordBar, recordText, seasonSpan, sect, shortSeason } from "./core";
import { filterSql } from "./filters";
import { tournaments } from "./pages/home";
import { tournament } from "./pages/tournament";
import { seasons } from "./pages/seasons";
import { club, clubs } from "./pages/clubs";
import { h2h } from "./pages/h2h";
/* Shared building blocks used by several pages: tournament table, titles, records, season tables. */

/* ---------- long tables ---------- */
/* Show only the first `first` rows (by CSS, so sorting keeps working) with a button to expand. A row-filter search expands it too.
   `first` must have a matching .c<n> rule in style.css. */
export const collapse = (html, n, first = 10) => (n > first
  ? `<div class="collapsible c${first}">${html}<button type="button" class="more-toggle" aria-expanded="false" data-all="${n}">Show all ${fmt(n)}</button></div>` : html);
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest?.<HTMLElement>(".more-toggle[data-all]"); if (!b) return;
  const w = b.closest(".collapsible")!, open = w.classList.toggle("open");
  b.setAttribute("aria-expanded", String(open));
  b.textContent = open ? "Show fewer" : `Show all ${fmt(b.dataset.all)}`;
  if (!open) w.scrollIntoView({ block: "nearest" });
});

/* ---------- tournament table ---------- */
/* The whole row opens the tournament. The name already gives division, gender and surface, so only its colour marker is added.
   The champion's own tag shows only when it differs from the event's (e.g. an U20 side winning an U14 event). */
export function tournamentTable(rows, { showSeason = true, title = "Tournament" } = {}) {
  if (!rows.length) return noMatches("tournaments");
  const champTag = (r) => (gKey(r.champ_g) !== gKey(r.gender) || nonSenior(r.champ_a) !== nonSenior(r.age_category) ? sect(gKey(r.champ_g) !== gKey(r.gender) ? r.champ_g : null, String(r.champ).includes(nonSenior(r.champ_a)) ? null : r.champ_a) : "");
  return `<table class="tourn rows${title === "Tournament" ? "" : " named"}"><thead><tr><th>${title}</th>${showSeason ? '<th class="hide-s">Season</th>' : ""}<th class="hide-s">Champion</th><th class="n hide-s">Games</th><th class="n">Teams</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="main"><span class="mark ${divClass(r.gender)}">${L.t(r.id, r.name, r.season)}</span>
      <span class="t-sub only-s">${showSeason ? `${esc(r.season)}${r.champ ? " · " : ""}` : ""}${r.champ ? `Won by <b>${esc(r.champ)}</b>` : showSeason ? "" : "No winner recorded"}</span></td>
      ${showSeason ? `<td class="hide-s">${L.season(r.season)}</td>` : ""}
      <td class="hide-s">${r.champ ? L.club(r.champ_club, r.champ) + champTag(r) : '<span class="dim">–</span>'}</td>
      <td class="n num dim hide-s">${r.n_games ? fmt(r.n_games) : '<span title="Final standings only">–</span>'}</td><td class="n num">${r.n_teams ? fmt(r.n_teams) : '<span class="dim">–</span>'}</td></tr>`).join("")}
    </tbody></table>`;
}
export const TCOLS = `t.id, t.name, t.season, t.category, t.gender, t.age_category, t.pitch_type, t.tier, t.n_games,
  COALESCE(NULLIF((SELECT COUNT(*) FROM standings st WHERE st.tournament_id = t.id), 0),
           (SELECT COUNT(*) FROM (SELECT home_team_id x FROM games WHERE tournament_id = t.id UNION SELECT away_team_id FROM games WHERE tournament_id = t.id))) n_teams`;

/* ---------- views ---------- */
export const SCOPE = ["div", "gender", "pitch"];
export function qhref2(changes) {
  const { parts, query } = parseHash();
  for (const [k, v] of Object.entries(changes)) { if (v) query[k] = v; else delete query[k]; }
  const qs = new URLSearchParams(query).toString();
  return "#/" + parts.map(encodeURIComponent).join("/") + (qs ? "?" + qs : "");
}

/* Every season as a bar (height = tournaments recorded, bright part = those with game scores), linking to its season page.
   The archive's main way of moving through time: on the home page and at the top of each season. */
export function yearStrip(current: string | null = null, qs = "") {
  const by = Object.fromEntries(q("SELECT season, COUNT(*) n, SUM(n_games > 0) g FROM tournaments WHERE season IS NOT NULL GROUP BY season").map((r) => [r.season, r])) as Record<string, any>;
  const all = allSeasons(), first = parseInt(all[0], 10), last = parseInt(all[all.length - 1], 10);
  const max = Math.max(...Object.values(by).map((r) => r.n));
  const slots = Array.from({ length: last - first + 1 }, (_, i) => `${first + i}-${String(first + i + 1).slice(2)}`);
  return `<nav class="years" aria-label="Seasons"><ol>${slots.map((s) => {
    const r = by[s], lab = `<span>${shortSeason(s)}</span>`;
    if (!r) return `<li class="none" title="${s}: nothing recorded"><div class="yb"></div>${lab}</li>`;
    return `<li><a href="#/season/${s}${qs}"${s === current ? ' class="on" aria-current="page"' : ""} aria-label="${s}, ${plural(r.n, "tournament")}" title="${s}: ${plural(r.n, "tournament")}, ${r.g} with game scores"><div class="yb"><i style="height:${Math.max(4, (r.n / max) * 100)}%"><b style="height:${(r.g / r.n) * 100}%"></b></i></div>${lab}</a></li>`;
  }).join("")}</ol></nav><p class="years-key"><i></i>Tournaments with game scores<i class="so"></i>Final standings only</p>`;
}
/* The strip scrolls sideways on narrow screens: bring the current season (or the latest) into view. */
export function showCurrentYear() {
  app.querySelectorAll<HTMLElement>(".years").forEach((n) => { const on = n.querySelector<HTMLElement>(".on"); n.scrollLeft = on ? on.offsetLeft - n.clientWidth / 2 + on.offsetWidth / 2 : n.scrollWidth; });
}

/* Clubs with most first, second and third places, as a ranked list with a medal bar. */
export function titlesBlock(query, extraWhere: any[] = [], extraParams: any[] = [], limit = 10) {
  const f = filterSql(query, extraWhere);
  const rows = q(`SELECT c.id, c.name, SUM(s.rank = 1) gold, SUM(s.rank = 2) silver, SUM(s.rank = 3) bronze, COUNT(*) apps
      FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id JOIN clubs c ON c.id = tm.club_id ${f.where}
      GROUP BY c.id HAVING gold + silver + bronze > 0 ORDER BY gold DESC, silver DESC, bronze DESC, apps DESC LIMIT ${limit}`, [...extraParams, ...f.params]);
  if (!rows.length) return noMatches("results");
  const max = Math.max(...rows.map((r) => r.gold + r.silver + r.bronze));
  return `<table class="rows medals-t"><thead><tr><th>Club</th><th class="n"><span class="place p1">1st</span></th><th class="n"><span class="place p2">2nd</span></th><th class="n"><span class="place p3">3rd</span></th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="main">${L.club(r.id, r.name)}<span class="mbar" style="width:${((r.gold + r.silver + r.bronze) / max) * 100}%" aria-hidden="true">${[["g", r.gold], ["s", r.silver], ["b", r.bronze]].map(([c, n]) => (n ? `<i class="${c}" style="flex:${n}"></i>` : "")).join("")}</span></td>${[r.gold, r.silver, r.bronze].map((n, i) => `<td class="n num${i || !n ? " dim" : ""}">${n || "–"}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

/* Club table: win/loss record, win % and goal (point) difference. Sort by win % (default) or GD. */
const med = (n, cls) => `<td class="n num ${n ? "" : "dim"}">${n ? `<span class="${cls}">${n}</span>` : "–"}</td>`;
/* "By season" rows: one per season the club/team has any entry (games or standings), with medals from the standings. */
export function seasonRows(whoSql, id, cond, fp, desc) {
  const results = whoSql === "tm.club_id" ? "club_results" : "results";
  const rows = q(`SELECT t.season, MIN(t.year) y, COUNT(DISTINCT e.tournament_id) events, COUNT(r.team_id) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) - SUM(r.pa) gd
      FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id
      LEFT JOIN ${results} r ON r.tournament_id = e.tournament_id AND r.team_id = e.team_id
      WHERE ${whoSql} = ? AND t.season IS NOT NULL ${cond} GROUP BY t.season ORDER BY y ${desc ? "DESC" : ""}, t.season ${desc ? "DESC" : ""}`, [id, ...fp]);
  const medals = Object.fromEntries(q(`SELECT t.season, SUM(s.rank = 1) gold, SUM(s.rank = 2) silver, SUM(s.rank = 3) bronze
      FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id WHERE ${whoSql} = ? AND t.season IS NOT NULL ${cond} GROUP BY t.season`, [id, ...fp]).map((m) => [m.season, m]));
  return rows.map((r) => ({ ...r, gold: medals[r.season]?.gold || 0, silver: medals[r.season]?.silver || 0, bronze: medals[r.season]?.bronze || 0 }));
}
/* Width of one season's slot, so a chart fills the page on wide screens and scrolls on narrow ones. */
export const slotWidth = (n) => Math.max(34, Math.min(72, Math.floor((Math.min(app.clientWidth, 1280) - 130) / n)));
/* Win % per season as columns, with first/second/third-place finishes as medal dots underneath. Expects oldest season first. */
export function seasonTimeline(rowsAsc) {
  const by = Object.fromEntries(rowsAsc.map((r) => [r.season, r]));
  const items = seasonSpan(rowsAsc.map((r) => r.season)).map((s) => {
    const r = by[s];
    if (!r) return { label: s, short: shortSeason(s), value: null, events: 0, tip: [s, "No entries"] };
    const medals = { g: r.gold, s: r.silver, b: r.bronze };
    const medalTxt = [r.gold && `${r.gold} first`, r.silver && `${r.silver} second`, r.bronze && `${r.bronze} third`].filter(Boolean).join(", ");
    return { pick: s, label: s, short: shortSeason(s), medals, value: r.g ? (r.w / r.g) * 100 : null, events: r.events, faint: r.g > 0 && r.g < 5,
      tip: [s, r.g ? `${pct(r.w / r.g)} wins (${r.w}–${r.l})` : "No game scores recorded", r.g ? `${r.g} game${r.g === 1 ? "" : "s"}` : "", `${r.events} event${r.events === 1 ? "" : "s"} entered`, medalTxt] };
  });
  return winLineChart(items, { sw: slotWidth(items.length), h: 120, barH: 44, aria: "Win percentage by season, with events entered and medals. Pick a season to list its results." })
    + `<p class="note key"><i class="ln"></i>Win %<i class="ev"></i>Events</p><div class="pick" aria-live="polite" hidden></div>`;
}
/* Picking a season on the timeline lists its results under the chart, best finish first, so the chart stays in view.
   Picking it again closes the list. The choice is kept with the history entry, so Back returns to it. */
export function bindSeasonPick(rows: any[], opts: { teams?: boolean } = {}) {
  const sec = app.querySelector<HTMLElement>("#s-seasons"); if (!sec) return;
  const box = sec.querySelector<HTMLElement>(".pick")!, cols = [...sec.querySelectorAll<SVGElement>("[data-pick]")];
  let picked: string | null = null;
  const show = (season: string | null) => {
    picked = season;
    cols.forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.pick === season)));
    box.hidden = !season;
    const mine = rows.filter((h) => h.season === season).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.name.localeCompare(b.name));
    const total = mine.reduce((t, h) => ({ g: t.g + h.g, w: t.w + (h.w || 0), d: t.d + (h.d || 0), l: t.l + (h.l || 0) }), { g: 0, w: 0, d: 0, l: 0 });
    box.innerHTML = season ? `<div class="pick-head"><h3>${L.season(season)}</h3><span>${plural(new Set(mine.map((h) => h.id)).size, "event")}${total.g ? ` · ${recordText(total)}` : ""}</span><button type="button" class="btn-s">Close</button></div>${historyTable(mine, { ...opts, seasons: false })}` : "";
  };
  const pick = (season: string | null) => {
    show(season === picked ? null : season);
    history.replaceState({ ...history.state, season: picked }, "");
    const tip = document.getElementById("chart-tip"); if (tip) tip.hidden = true;
  };
  cols.forEach((c) => {
    c.addEventListener("click", () => { pick(c.dataset.pick!); if (picked) box.querySelector(".pick-head")!.scrollIntoView({ block: "nearest" }); });
    c.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter" || (e as KeyboardEvent).key === " ") { e.preventDefault(); pick(c.dataset.pick!); } });
  });
  box.addEventListener("click", (e) => {
    if (!(e.target as HTMLElement).closest(".pick-head button")) return;
    const col = cols.find((c) => c.dataset.pick === picked); pick(null); (col as SVGElement | undefined)?.focus();
  });
  if (rows.some((h) => h.season === history.state?.season)) show(history.state.season);
}
export const seasonTable = (rows) => `<table><thead><tr><th>Season</th><th class="n" title="First places">1st</th><th class="n" title="Second places">2nd</th><th class="n" title="Third places">3rd</th><th class="n">Games</th><th class="n">W–L</th><th class="n">Win %</th><th class="n hide-s">GD</th></tr></thead><tbody>
  ${rows.map((x) => `<tr><td>${L.season(x.season)}</td>${med(x.gold, "medal g")}${med(x.silver, "medal s")}${med(x.bronze, "medal b")}<td class="n num dim">${x.g || "–"}</td><td class="n num">${x.g ? `${x.w}–${x.l}` : "–"}</td><td class="n num">${x.g ? pct(x.w / x.g) : "–"}</td><td class="n num hide-s">${x.g ? gd(x.gd) : "–"}</td></tr>`).join("")}</tbody></table>`;
/* A win % cell: thin bar, then the figure. The bar goes on phones. */
export const winCell = (win) => `<td class="n num win-c"><span class="wl"><i style="width:${win * 100}%"></i></span>${pct(win)}</td>`;
/* Sort keys for the club table: `by` is the column, `dir` its first direction, `then` breaks ties before win % and GD. */
const RECORD_SORTS: Record<string, { by: string; dir: "ASC" | "DESC"; then?: string }> = {
  win: { by: "win", dir: "DESC" },
  name: { by: "c.name COLLATE NOCASE", dir: "ASC" },
  w: { by: "SUM(r.pf > r.pa)", dir: "DESC" },
  gd: { by: "SUM(r.pf) - SUM(r.pa)", dir: "DESC" },
  gpg: { by: "(SUM(r.pf) - SUM(r.pa)) * 1.0 / COUNT(*)", dir: "DESC" },
  pf: { by: "SUM(r.pf)", dir: "DESC" },
  g: { by: "COUNT(*)", dir: "DESC" },
  medals: { by: "gold", dir: "DESC", then: "silver DESC, bronze DESC" },
  silver: { by: "silver", dir: "DESC", then: "gold DESC, bronze DESC" },
  bronze: { by: "bronze", dir: "DESC", then: "gold DESC, silver DESC" },
};
export function recordTable(query, extraWhere: any[] = [], extraParams: any[] = [], { minGames = 5 } = {}) {
  const f = filterSql(query, extraWhere);
  const sort = Object.hasOwn(RECORD_SORTS, query.sort) ? query.sort : "win", s = RECORD_SORTS[sort];
  const dir = query.dir === "asc" ? "ASC" : query.dir === "desc" ? "DESC" : s.dir;
  const rows = q(`SELECT c.id, c.name, COUNT(*) g, SUM(r.pf > r.pa) w, SUM(r.pf < r.pa) l, SUM(r.pf) pf, SUM(r.pa) pa,
        SUM(r.pf) - SUM(r.pa) gd, CAST(SUM(r.pf > r.pa) AS REAL) / COUNT(*) win,
        COALESCE(m.gold, 0) gold, COALESCE(m.silver, 0) silver, COALESCE(m.bronze, 0) bronze
      FROM club_results r JOIN tournaments t ON t.id = r.tournament_id JOIN clubs c ON c.id = r.club_id
      LEFT JOIN (SELECT tm.club_id, SUM(s.rank = 1) gold, SUM(s.rank = 2) silver, SUM(s.rank = 3) bronze
                 FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id ${f.where} GROUP BY tm.club_id) m ON m.club_id = c.id
      ${f.where}
      GROUP BY c.id HAVING g >= ${minGames} ORDER BY ${s.by} ${dir}, ${s.then ? s.then + ", " : ""}win DESC, gd DESC, c.name COLLATE NOCASE`, [...extraParams, ...f.params, ...extraParams, ...f.params]);
  if (!rows.length) return `<p class="note">No clubs with ${minGames} or more recorded games here. Many older events survive only as final standings.</p>`;
  // Click a header to sort; click the active one again to flip direction. The # column goes back to the default order.
  const th = (text, key, cls = "n", title = "") => {
    const on = sort === key;
    return `<th class="${cls}${on ? " sorted" : ""}${on && dir === "ASC" ? " asc" : ""}"${on ? ` aria-sort="${dir === "ASC" ? "ascending" : "descending"}"` : ""}><a href="${qhref2({ sort: key, dir: on ? (dir === "ASC" ? "desc" : "asc") : "" })}" title="${title || "Sort by " + text}">${text}</a></th>`;
  };
  const table = `<table class="rows"><thead><tr><th class="n rank"><a href="${qhref2({ sort: "", dir: "" })}" title="Back to the default order">#</a></th>${th("Club", "name", "", "Sort by club name")}${th("Win %", "win", "n", `Sort by Win %. Only clubs with ${minGames} or more recorded games are listed.`)}${th("W–L", "w", "n", "Sort by wins")}${th("GD", "gd", "n", "Sort by goal difference")}${th("GD / game", "gpg", "n hide-m", "Sort by goal difference per game")}${th("Goals", "pf", "n hide-m", "Sort by goals scored")}${th("Games", "g", "n hide-s", "Sort by games played")}${th("1st", "medals", "n hide-s", "Sort by first, then second, then third places")}${th("2nd", "silver", "n hide-s", "Sort by second places")}${th("3rd", "bronze", "n hide-s", "Sort by third places")}</tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td class="n rank">${i + 1}</td><td class="main">${L.club(r.id, r.name)}</td>${winCell(r.win)}<td class="n num">${r.w}–${r.l}</td><td class="n num">${gd(r.gd)}</td>
      <td class="n num dim hide-m">${(r.gd > 0 ? "+" : r.gd < 0 ? "\u2212" : "") + Math.abs(r.gd / r.g).toFixed(1)}</td><td class="n num dim hide-m">${r.pf}–${r.pa}</td><td class="n num dim hide-s">${r.g}</td>${med(r.gold, "medal g").replace('class="', 'class="hide-s ')}${med(r.silver, "medal s").replace('class="', 'class="hide-s ')}${med(r.bronze, "medal b").replace('class="', 'class="hide-s ')}</tr>`).join("")}</tbody></table>`;
  return collapse(table, rows.length, 15) + `<p class="note">${minGames}+ games. Games within a club are left out.</p>`;
}

/* Tournament history for a club (teams: true adds the team) or a single team: place first, then the event. */
export function historyTable(rows, { teams = false, seasons: bySeason = true } = {}) {
  if (!rows.length) return noMatches("results");
  const name = (h) => esc(join2([h.team, nonSenior(h.ta)]));
  return collapse(`<table class="rows"><thead><tr><th>Place</th><th>Tournament</th>${bySeason ? '<th class="hide-s">Season</th>' : ""}${teams ? '<th class="hide-s">Team</th>' : ""}<th class="n">W–L</th><th class="n hide-s">GD</th></tr></thead><tbody>
    ${rows.map((h) => `<tr><td class="pl">${place(h.rank)}${h.rank && h.field >= h.rank ? `<small class="hide-m"> of ${h.field}</small>` : ""}</td><td class="main"><span class="mark ${divClass(h.tg)}">${L.t(h.id, h.name, h.season)}</span>${bySeason || teams ? `<span class="t-sub only-s">${[bySeason && esc(h.season), teams && name(h)].filter(Boolean).join(" · ")}</span>` : ""}</td>
      ${bySeason ? `<td class="hide-s">${L.season(h.season)}</td>` : ""}${teams ? `<td class="hide-s">${L.teamPage(h.team_id, h.team)}${sect(null, h.ta)}</td>` : ""}<td class="n num">${h.g ? recordText(h) : '<span class="dim" title="No game scores recorded">–</span>'}</td><td class="n num hide-s">${h.g ? gd(h.gd) : '<span class="dim">–</span>'}</td></tr>`).join("")}</tbody></table>`, rows.length, 10);
}
/* W–D–L, win % and goal difference for a club or team page, following the page's filters. The header has the all-time
   finishes, so `titles` is only passed when a filter makes them different. */
export const recordFigures = (total, titles) => figures([
  [recordText({ w: total.w || 0, d: total.d, l: total.l }), total.d ? "Won, drawn, lost" : "Won, lost"], [total.g ? pct(total.w / total.g) : "–", "Win rate"],
  [total.g ? gd(total.gd) : "–", "Goal difference"], [fmt(total.g), "Games"],
  ...(titles ? [[fmt(titles.gold || 0), "First places"], [fmt(titles.podium || 0), "Top-3 finishes"]] : [])], titles ? "strip" : "strip four");
/* All-time first, second and third places, for the page header. */
export const honours = (where, id) => {
  const h = one(`SELECT SUM(s.rank = 1) g, SUM(s.rank = 2) s, SUM(s.rank = 3) b, MIN(t.season) y0, MAX(t.season) y1 FROM standings s JOIN tournaments t ON t.id = s.tournament_id JOIN teams tm ON tm.id = s.team_id WHERE ${where} = ?`, [id]);
  return h.g || h.s || h.b ? `<div class="honours"><div class="hon-row">${[["p1", "1st", h.g], ["p2", "2nd", h.s], ["p3", "3rd", h.b]].map(([c, t, n]) => `<div class="${n ? "" : "nil"}"><b>${n || 0}</b><span class="place ${c}">${t}</span></div>`).join("")}</div><small>All-time finishes</small></div>` : "";
};
export const activeYears = (where, id) => {
  const y = one(`SELECT MIN(t.season) a, MAX(t.season) b FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id WHERE ${where} = ?`, [id]);
  return y.a ? (y.a === y.b ? esc(y.a) : `${esc(y.a)} to ${esc(y.b)}`) : "";
};

/* One opponent or pairing: name, record bar scaled against the most-played (`max`), record, games, and an optional action or fold-out.
   Used for a club's or team's opponents, team pairings inside a club rivalry, and the rivalries list. */
export function duelRow({ label: lab, w, d, l, g, max, sides = false, rank = 0, action = "", extra = "" }: { label: string; w: number; d: number; l: number; g: number; max: number; sides?: boolean; rank?: number; action?: string; extra?: string }) {
  const cls = rank ? "duel ranked" : "duel";
  const body = `${rank ? `<span class="du-k">${fmt(rank)}</span>` : ""}<span class="du-n">${lab}</span><span class="du-b">${recordBar({ w, d, l }, { max, sides })}</span><span class="du-r"><b>${recordText({ w, d, l })}</b><small>${plural(g, "game")}</small></span>`;
  return extra ? `<details class="${cls}"><summary>${body}<span class="du-a chev" aria-hidden="true"></span></summary>${extra}</details>` : `<div class="${cls}">${body}<span class="du-a">${action}</span></div>`;
}
export const withDraws = (r) => ({ ...r, w: r.w || 0, l: r.l || 0, d: r.g - (r.w || 0) - (r.l || 0) });
export const h2hLink = (a, b, an, bn) => `<a class="btn-s" href="#/h2h/${a}/${b}" aria-label="Head to head: ${esc(an)} v ${esc(bn)}">H2H</a>`;
/* Teams whose club fields more than one gender or age group, where a name like "Warwick 1" alone is ambiguous. Read once. */
let ambiguous: Map<number, { gender: string; age: string }> | null = null;
const ambiguousTeams = () => {
  if (ambiguous) return ambiguous;
  const key = (t) => `${gKey(t.gender)}|${t.age_category || "senior"}`;
  const teams = q("SELECT id, club_id, gender, age_category FROM teams"), kinds = new Map<number, Set<string>>();
  teams.forEach((t) => kinds.set(t.club_id, (kinds.get(t.club_id) || new Set<string>()).add(key(t))));
  return (ambiguous = new Map(teams.filter((t) => kinds.get(t.club_id)!.size > 1).map((t) => [t.id, { gender: t.gender, age: t.age_category }])));
};
/* "A v B" with gender and age tags on ambiguous names; a tag both sides share is shown once, at the end. */
const pairLabel = (p) => {
  const tag = (id) => { const t = ambiguousTeams().get(id); return t ? sect(t.gender, t.age) : ""; };
  const a = tag(p.tid), b = tag(p.oid);
  return `${esc(p.tname)}${a === b ? "" : a} <i class="v">v</i> ${esc(p.oname)}${b}`;
};
/* Team-against-team pairings inside a club pairing. p: { tid, tname, oid, oname, g, w, l } */
export const pairList = (pairs, sides = false) => { const max = Math.max(...pairs.map((p) => p.g), 1); return `<div class="pairs">${pairs.map((p) => duelRow({ ...withDraws(p), sides, max, label: pairLabel(p), action: h2hLink(p.tid, p.oid, p.tname, p.oname) })).join("")}</div>`; };
export const recordLegend = '<p class="note key"><i class="w"></i>Won<i class="d"></i>Drawn<i class="l"></i>Lost</p>';

/* Finishing position per tournament over time (rank 1 at the top). `history` rows need season, rank, field, id, name, tg. */
export function placementBlock(history, withTeam = false) {
  const entries = history.filter((h) => h.rank != null && h.season).map((h) => ({
    season: h.season, rank: h.rank, colour: genderColour(h.tg), href: `#/tournament/${h.id}`,
    tip: [h.name, `Finished ${ordinal(h.rank)}${h.field ? ` of ${h.field}` : ""}`, withTeam ? join2([h.team, label(h.tg), nonSenior(h.ta)]) : "", h.season],
  }));
  if (entries.length < 3) return "";
  const present = SECTION_COLOURS.filter(([, col]) => entries.some((e) => e.colour === col));
  const chart = placementChart(entries, seasonSpan(entries.map((e) => e.season)), { sw: slotWidth(seasonSpan(entries.map((e) => e.season)).length), legend: present, aria: "Finishing position in each tournament, by season" });
  return chart ? `<section class="sec" id="s-placing"><h2>Every finish</h2>${chart}</section>` : "";
}
/* "Data last updated" date, written into the snapshot by web/build_data.py. */
export function updatedNote() {
  let d; try { d = one("SELECT value v FROM meta WHERE key = 'updated'").v; } catch { return ""; }
  const t = d && new Date(d + "T12:00:00");
  return t && !isNaN(t) ? ` <span class="updated">Data last updated ${t.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.</span>` : "";
}

/* ---------- tabbed, paged lists (Stats and Fun stats) ---------- */
const TAB: Record<string, any> = {};  // section key -> index of the tab last chosen (the key stays the same when switching clubs / teams)
/* One list at a time: a section with a row of tabs and a panel per tab. */
export const tabbed = (title, key, panels, tool = "") => {
  const cur = Math.min(TAB[key] || 0, panels.length - 1);  // the tab picked last time, so changing a filter doesn't reset it
  return `<section class="tabs" data-key="${key}" aria-label="${title}">
    <div class="tablist" role="tablist">${panels.map((p, i) => `<button type="button" role="tab" data-tab="${i}" class="${i === cur ? "on" : ""}" aria-selected="${i === cur}">${p.tab}</button>`).join("")}</div>${tool}
    ${panels.map((p, i) => `<div class="tab-panel" data-panel="${i}" role="tabpanel"${i === cur ? "" : " hidden"}><p class="note">${p.note || "&nbsp;"}</p>${p.body}</div>`).join("")}</section>`;
};
/* Ranked lists show 20 per page with Previous / Next (see initPager). */
const PER = 20;
export const paged = (rows: any[], html: string) => rows.length > PER
  ? `<div class="pager" data-per="${PER}">${html}<div class="pager-nav"><button type="button" data-dir="-1">Previous</button><span></span><button type="button" data-dir="1">Next</button></div></div>`
  : html;
/* Switches tabs and starts the pagers. `shown` runs after a change of tab. */
export function bindTabs(shown: () => void = () => {}) {
  app.querySelectorAll<HTMLElement>(".tabs").forEach((sec) => sec.querySelector<HTMLElement>(".tablist")!.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]"); if (!btn) return;
    TAB[sec.dataset.key!] = +btn.dataset.tab!;
    sec.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => { const on = b === btn; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
    sec.querySelectorAll<HTMLElement>("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== btn.dataset.tab; });
    shown();
  }));
  app.querySelectorAll<HTMLElement>(".tablist").forEach((list) => {  // an arrow at the edge while tabs are still out of sight
    const hint = () => list.classList.toggle("more", list.scrollLeft + list.clientWidth < list.scrollWidth - 4);
    list.addEventListener("scroll", hint, { passive: true });
    new ResizeObserver(hint).observe(list);
  });
  app.querySelectorAll<HTMLElement>(".pager").forEach((el) => initPager(el));
}
/* Pages through a list, PER rows at a time. Table rows are all in the page and hidden or shown; a `lazy` list
   ({ total, draw(from, to) }) builds only the rows on screen. */
export function initPager(el: HTMLElement, lazy?: { total: number; draw: (from: number, to: number) => void }) {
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
