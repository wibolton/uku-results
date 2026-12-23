import { ENTRIES, L, STICKY, app, bareName, divClass, esc, fmt, head, join2, label, metaList, noMatches, noSplit, nonSenior, notFound, one, plural, q, sect, wordMatch } from "../core";
import { hit } from "../search";
import { CHAMP_SQL, bindFilters, filterBar, filterSql } from "../filters";
import { SCOPE, TCOLS, collapse } from "../shared";
import { tournaments } from "./home";
import { tournament } from "./tournament";
import { seasons } from "./seasons";
import { club, clubs } from "./clubs";
import type { Row } from "../core";
/* Pages: an event followed from year to year (a "series": every Uni Men's Indoor Nationals, say), and the list of them.
   The data gives each tournament a series_id. Data files from before that column fall back to the name with the season and division tier
   dropped, and Men's and Open counted as one. Regionals whose area changed stay separate series, linked as related. */

const isTop = (x) => !x.tier || /^(Div|Tier) 1$/.test(x.tier);  // the division whose winner is the event's winner
const seriesName = (x) => bareName(x.name, x.season).replace(/, (Div|Tier) \d+/, "");
const keyOf = (name: string) => name.replace(/\bMen's\b/, "Open");
const nameSlug = (x) => keyOf(seriesName(x)).toLowerCase().replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const seriesHref = (s: Series) => `#/series/${s.slug}`;
/* The two ways series relate: the same event for other divisions, and the same event and division elsewhere (another region, venue or tour). */
export const DIVISION_WORD = /\b(Open|Women's|Mixed|U14|U17|U20)\b\s*/g, PLACE_PART = /\([^)]*\)|\bTour \d+/g;

interface Series { slug: string; name: string; key: string; events: Row[] }
let SERIES: Map<string, Series>, SERIES_OF: Map<number, Series>;
/* slug -> { slug, name, events } with events newest first. Built once: the data never changes while the page is open. */
export function allSeries(): Map<string, Series> {
  if (SERIES) return SERIES;
  SERIES = new Map(); SERIES_OF = new Map();
  const ids = q("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'series'").length > 0;
  for (const t of q(`SELECT ${TCOLS}, ${ids ? "t.series_id, (SELECT name FROM series WHERE id = t.series_id) series_name" : "NULL series_id, NULL series_name"}, t.tournament_type, ${CHAMP_SQL}, (SELECT team_id FROM champions c WHERE c.tournament_id = t.id) champ_team FROM tournaments t WHERE t.season IS NOT NULL ORDER BY t.season DESC, t.tier, t.name`)) {
    const slug = t.series_id || nameSlug(t), name = t.series_name || seriesName(t);
    if (!SERIES.has(slug)) SERIES.set(slug, { slug, name, key: keyOf(name), events: [] });
    const s = SERIES.get(slug)!;
    s.events.push(t); SERIES_OF.set(t.id, s);
  }
  return SERIES;
}
export const seriesOf = (id: number) => { allSeries(); return SERIES_OF.get(id); };
export const seasonsIn = (s: Series): string[] => [...new Set(s.events.map((e) => e.season))];
/* What tells apart two events of a series in one season: "Jan", "Pool A". */
const PART = /\b(Pool \w+|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/;
/* The events of each season, newest first, for one division tier. The top division also covers years with a single, unnumbered division.
   Usually one a season; where there are more, each is listed with its `part`.
   If only lower divisions of a season are known, the top one is marked missing: a Div 2 winner never stands in for it. */
export function winnersByYear(s: Series, tier: string | null = null): Row[] {
  const top = isTop({ tier });
  return seasonsIn(s).flatMap((season): Row[] => {
    const hits = s.events.filter((e) => e.season === season && (top ? isTop(e) : e.tier === tier));
    if (hits.length > 1) return hits.map((e) => ({ ...e, part: (e.name.match(PART) || [""])[0] }));
    return hits.length ? hits : top ? [{ season, missing: true }] : [];
  });
}
/* A list of winners (newest first) with an entry wherever the archive has nothing at all for the event: one for each run of
   missing seasons, between the first and last in the list. `held` are the seasons the event does have. For display only. */
function withGaps(years: Row[], held: string[]): Row[] {
  const name = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`, have = new Set(held.map((s) => parseInt(s, 10)));
  return years.flatMap((row, i): Row[] => {
    const out: Row[] = [row], next = years[i + 1];
    let run: number[] = [];
    for (let y = parseInt(row.season, 10) - 1; next && y >= parseInt(next.season, 10); y--) {
      if (!have.has(y)) { run.push(y); continue; }
      if (run.length) out.push({ gap: run.length > 1 ? `${name(run[run.length - 1])} to ${name(run[0])}` : name(run[0]) });
      run = [];
    }
    return out;
  });
}
const NO_WINNER = "No winner recorded", NO_RESULTS = "No results here";
/* Clubs by number of wins in a list of years: [{ id, name, n, last }], most first. Two wins in one season count once. */
function winCounts(years: Row[]) {
  const by = new Map<any, any>(), seen = new Set<string>();
  for (const y of years) {
    const k = `${y.champ_club} ${y.season}`;
    if (!y.champ_club || seen.has(k)) continue;
    seen.add(k);
    const c = by.get(y.champ_club) || { id: y.champ_club, n: 0, last: y.season };
    c.n++; by.set(y.champ_club, c);
  }
  return [...by.values()].map((c) => ({ ...c, name: one("SELECT name FROM clubs WHERE id = ?", [c.id]).name })).sort((a, b) => b.n - a.n || (a.last < b.last ? 1 : -1));
}
/* Each club's record over those years: seasons entered, top-three finishes, finals (first or second) and wins, best first.
   A club counts once a season, by its best team. */
function clubRecords(years: Row[]): Row[] {
  const ids = years.filter((y) => !y.missing).map((y) => y.id), wins = new Map(winCounts(years).map((c) => [c.id, c.n]));
  if (!ids.length) return [];
  return q(`SELECT c.id, c.name, COUNT(*) apps, SUM(b.best <= 3) top3, SUM(b.best <= 2) finals
      FROM (SELECT tm.club_id, MIN(s.rank) best FROM ${ENTRIES} e JOIN teams tm ON tm.id = e.team_id JOIN tournaments t ON t.id = e.tournament_id
            LEFT JOIN standings s ON s.tournament_id = e.tournament_id AND s.team_id = e.team_id
            WHERE e.tournament_id IN (${ids.map(() => "?").join(",")}) GROUP BY tm.club_id, t.season) b
      JOIN clubs c ON c.id = b.club_id GROUP BY c.id`, ids)
    .map((r): Row => ({ ...r, wins: wins.get(r.id) || 0, top3: r.top3 || 0, finals: r.finals || 0 }))
    .sort((a, b) => b.wins - a.wins || b.finals - a.finals || b.top3 - a.top3 || b.apps - a.apps || a.name.localeCompare(b.name));
}
/* A grid of seasons and winners. `current` marks the tournament being viewed. */
export const winnersRoll = (years: Row[], current?: number, held?: string[]) => `<ol class="roll">${(held ? withGaps(years, held) : years).map((x) => {
  if (x.gap) return `<li class="none gap"><span><small>${x.gap}</small><b>${NO_RESULTS}</b></span></li>`;
  const body = `<small>${esc(x.season)}${x.part ? ` ${esc(noSplit(x.part))}` : ""}</small><b${x.champ ? "" : ' class="nowin"'}>${x.champ ? esc(x.champ) : NO_WINNER}</b>`;
  return x.missing ? `<li class="none"><span>${body}</span></li>` : `<li${x.id === current ? ' class="on" aria-current="page"' : ""}><a href="#/tournament/${x.id}">${body}</a></li>`;
}).join("")}</ol>`;

/* Switch between the two ways into the tournaments: by event (where the menu leads) and by season. The scope filters carry over. */
export function browseSwitch(current, query) {
  const qs = new URLSearchParams(Object.entries(query as Record<string, string>).filter(([k, v]) => v && (STICKY.includes(k) || k === "q"))).toString();
  return `<nav class="seg" aria-label="Browse tournaments">${[["series", "By event"], ["tournaments", "By season"]].map(([p, t]) => `<a href="#/${p}${qs ? "?" + qs : ""}"${p === current ? ' class="on" aria-current="page"' : ""}>${t}</a>`).join("")}</nav>`;
}

export function series({ parts, query }) {
  if (parts[1]) return seriesPage(parts[1]);
  const f = filterSql(query), ids = new Set(q(`SELECT t.id FROM tournaments t ${f.where}`, f.params).map((r) => r.id));
  const words = (query.q || "").split(/\s+/).filter(Boolean);
  const list = [...allSeries().values()].filter((s) => seasonsIn(s).length > 1 && s.events.some((e) => ids.has(e.id)) && words.every((w) => wordMatch(s.name, w)));
  const order = ["Nationals", "Tour", "Regionals"], rank = (s) => (order.indexOf(s.events[0].tournament_type) + 1) || 9;
  list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const groups = new Map<any, any>();
  for (const s of list) { const g = join2([label(s.events[0].category) || "Other", nonSenior(s.events[0].age_category)]); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); }
  const openAll = list.length <= 30;
  const most = (years) => {
    const c = winCounts(years), tied = c.filter((x) => x.n === c[0].n);
    if (!c.length || c[0].n < 2) return '<span class="dim">–</span>';
    return tied.length > 2 ? `${tied.length} clubs, ${c[0].n} each` : `${tied.map((x) => L.club(x.id, x.name)).join(" and ")} <span class="dim">(${c[0].n}${tied.length > 1 ? " each" : ""})</span>`;
  };
  const table = (rows) => `<table class="rows series-t"><thead><tr><th>Event</th><th class="hide-s">Latest winner</th><th class="hide-s">Most wins</th><th class="n">Seasons</th></tr></thead><tbody>${rows.map((s) => {
    const years = winnersByYear(s), latest = years.find((y) => y.champ);
    return `<tr><td class="main"><span class="mark ${divClass(s.events[0].gender)}"><a href="${seriesHref(s)}">${esc(noSplit(s.name))}</a></span>${latest ? `<span class="t-sub only-s">${esc(latest.season)} · Won by <b>${esc(latest.champ)}</b></span>` : ""}</td>
      <td class="hide-s">${latest ? `${L.teamPage(latest.champ_team, latest.champ)} <span class="dim">${esc(latest.season)}</span>` : '<span class="dim">–</span>'}</td><td class="hide-s">${most(years)}</td><td class="n num">${seasonsIn(s).length}</td></tr>`;
  }).join("")}</tbody></table>`;
  app.innerHTML = `<div class="pagehead with-tool"><div><h1>Tournaments</h1><p class="sub">${plural(list.length, "event")} held in more than one season, with every year’s winner. One-off events are listed by season.</p></div>${browseSwitch("series", query)}</div>${filterBar(query, { only: SCOPE, search: "Event name" })}
    ${list.length ? [...groups].map(([g, rows], i) => `<details class="season-group"${openAll || i < 1 ? " open" : ""}><summary><h2>${esc(g)}</h2><span>${plural(rows.length, "event")}</span></summary>${table(rows)}</details>`).join("") : noMatches("events")}`;
  bindFilters();
}

function seriesPage(slug) {
  const s = allSeries().get(slug);
  if (!s) {  // an address from before the data had series ids: go to the series that tournament is in now
    const now = [...allSeries().values()].find((x) => x.events.some((e) => nameSlug(e) === slug));
    return now ? location.replace(seriesHref(now)) : notFound("Event");
  }
  const latest = s.events[0], years = winnersByYear(s), counts = winCounts(years), seasons = seasonsIn(s), won = years.find((y) => y.champ);
  const second = (id) => one("SELECT tm.id, tm.name FROM standings s JOIN teams tm ON tm.id = s.team_id WHERE s.tournament_id = ? AND s.rank = 2 LIMIT 1", [id]);
  const rows = withGaps(years, seasons).map((y) => {
    if (y.gap) return `<tr class="gap"><td colspan="4">${y.gap}, ${NO_RESULTS.toLowerCase()}</td></tr>`;
    if (y.missing) return `<tr><td class="num">${esc(y.season)}</td><td class="dim">${NO_WINNER}</td><td class="hide-s"></td><td></td></tr>`;
    const r = second(y.id);
    return `<tr><td class="main num"><a href="#/tournament/${y.id}" aria-label="${esc(y.name)}">${esc(y.season)}</a>${y.part ? ` <small class="dim">${esc(noSplit(y.part))}</small>` : ""}</td><td>${y.champ ? `<b>${L.teamPage(y.champ_team, y.champ)}</b>` : `<span class="dim">${NO_WINNER}</span>`}</td><td class="hide-s">${r.id ? L.teamPage(r.id, r.name) : '<span class="dim">–</span>'}</td><td class="n num dim">${y.n_teams ? fmt(y.n_teams) : "–"}</td></tr>`;
  }).join("");
  const recs = clubRecords(years), max = Math.max(...recs.map((r) => r.top3), 1), cell = (n) => `<td class="n num${n ? "" : " dim"}">${n || "–"}</td>`;
  const bar = (r) => (r.top3 ? `<span class="mbar" style="width:${(r.top3 / max) * 100}%" aria-hidden="true">${[["g", r.wins], ["s", r.finals - r.wins], ["b", r.top3 - r.finals]].map(([c, n]) => (n > 0 ? `<i class="${c}" style="flex:${n}"></i>` : "")).join("")}</span>` : "");
  const records = recs.length ? collapse(`<table class="rows records" data-nofilter><thead><tr><th>Club</th><th class="n">Wins</th><th class="n" title="Finished first or second">Finals</th><th class="n">Top 3</th><th class="n" title="Seasons entered">Entered</th></tr></thead><tbody>${recs.map((r) => `<tr><td class="main">${L.club(r.id, r.name)}${bar(r)}</td>${cell(r.wins)}${cell(r.finals)}${cell(r.top3)}${cell(r.apps)}</tr>`).join("")}</tbody></table>`, recs.length, 10)
    + `<p class="note">Recorded seasons only${s.events.some((e) => !isTop(e)) ? ", top division only" : ""}. Finals means finishing first or second. A club counts once a season.</p>` : '<p class="note">No teams recorded.</p>';
  const lower = [...new Set(s.events.filter((e) => !isTop(e)).map((e) => e.tier))].sort();
  const others = [...allSeries().values()].filter((x) => x !== s && x.events[0].category === latest.category);
  const strip = (x: Series, re: RegExp) => x.key.replace(re, "").replace(/\s+/g, " ").trim();
  const links = (title: string, list: Series[], note = "") => (list.length ? `<section class="sec"><h2>${title}</h2><p class="sibs">${list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((x) => `<a class="mark ${divClass(x.events[0].gender)}" href="${seriesHref(x)}">${esc(noSplit(x.name))}</a>`).join("")}</p>${note}</section>` : "");
  const regional = latest.tournament_type === "Regionals", hasPlace = s.key.replace(PLACE_PART, "") !== s.key;
  app.innerHTML = head({
    crumbs: [["Tournaments", "#/series"]], title: esc(noSplit(s.name)), div: latest.gender,
    meta: metaList([sect(latest.gender, latest.age_category).trim(), seasons.length > 1 ? `${esc(seasons[seasons.length - 1])} to ${esc(seasons[0])}` : esc(seasons[0]), plural(seasons.length, "season"), counts.length > 1 ? `${counts.length} different winners` : ""]),
    aside: won ? `<div class="holder"><small>${won === years[0] ? "Latest winner" : "Last recorded winner"}, ${esc(won.season)}</small><ol class="podium"><li class="r1">${L.teamPage(won.champ_team, won.champ)}</li></ol></div>` : "",
  })
    + `<div class="split wide-main"><section class="sec"><h2>Every winner</h2><table class="rows winners" data-nofilter><thead><tr><th>Season</th><th>Winner</th><th class="hide-s">Runner-up</th><th class="n">Teams</th></tr></thead><tbody>${rows}</tbody></table></section>
      <section class="sec"><h2>Club records</h2>${records}</section></div>`
    + lower.map((t) => `<section class="sec"><h2>${esc(t)} winners</h2>${winnersRoll(winnersByYear(s, t), undefined, seasons)}</section>`).join("")
    + links("Other divisions", others.filter((x) => strip(x, DIVISION_WORD) === strip(s, DIVISION_WORD)))
    + (hasPlace ? links(regional ? "Other regions" : latest.tournament_type === "Tour" ? "Other tours" : "Other venues", others.filter((x) => strip(x, PLACE_PART) === strip(s, PLACE_PART)),
      regional ? '<p class="note">Regional areas have changed over the years, so each one is listed separately.</p>' : "") : "");
}
