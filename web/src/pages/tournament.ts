import { tableToggle } from "../charts";
import { L, app, bareName, cap, divClass, esc, gKey, gd, head, join2, jumpNav, label, metaList, noSplit, notFound, one, ordinal, place, plural, q, sect } from "../core";
import { tournaments } from "./home";
import { DIVISION_WORD, allSeries, series, seriesHref, seriesOf, winnersByYear, winnersRoll } from "./series";
import { club, team } from "./clubs";
import { enteredAs } from "../names";
import { seedChart, trace as traceChart } from "../seeding";
/* Page: single tournament (podium, standings, brackets, pools, past winners) and bracket interactions. */
/* The gender / age group shared by more than half the teams; only teams that differ carry their own tag. */
function sharedTags(teams, gk, ak) {
  const majority = (key) => {
    const counts: Record<string, any> = {};
    teams.forEach((t) => { if (t[key]) counts[t[key]] = (counts[t[key]] || 0) + 1; });
    const [v, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || [];
    return v && n > teams.length / 2 ? v : null;
  };
  return { g: majority(gk), a: majority(ak) };
}

/* The same event in other seasons, with each winner in this event's division tier, and the other divisions of this event in the same season. */
function relatedEvents(t) {
  const s = seriesOf(t.id);
  if (!s) return { series: null, years: [], siblings: [] };
  const years = winnersByYear(s, t.tier || null), family = (x) => x.key.replace(DIVISION_WORD, "");
  const siblings = [...allSeries().values()].filter((x) => family(x) === family(s)).flatMap((x) => x.events).filter((x) => x.season === t.season && x.id !== t.id && x.category === t.category && x.pitch_type === t.pitch_type);
  return { series: s, years, siblings: siblings.sort((x, y) => x.name.localeCompare(y.name)) };
}
/* The last few winners, straight under the header: the earlier years, or the ones that followed for a first edition. */
function winnersStrip(rel, t) {
  const before = rel.years.filter((y) => y.season < t.season).slice(0, 4), after = rel.years.filter((y) => y.season > t.season).slice(-4);
  const list = before.length ? before : after;
  if (!list.length) return "";
  return `<section class="past"><h2>${before.length ? "Previous winners" : "Later winners"}</h2>${winnersRoll(list)}<a class="past-all" href="${seriesHref(rel.series!)}">Every winner</a></section>`;
}

/* One game as a two-row box (home above away), winner in bold. Team rows link to the team and carry data-team for hover tracing. */
/* A bracket row has a fixed width, so a name is fitted by its drawn width, not its letter count. A name that is too long
   first loses its "Open" or "Women" (the whole bracket is one division), then is cut short, keeping the team number.
   The full name stays in the row's tooltip. */
let pen: CanvasRenderingContext2D | null = null;
function fitName(name: string, room: number, weight: number) {
  pen ||= document.createElement("canvas").getContext("2d")!;
  pen.font = `${weight} 13px ${getComputedStyle(document.body).fontFamily}`;
  const fits = (s: string) => pen!.measureText(s).width <= room;
  if (fits(name)) return name;
  const short = name.replace(/ (Open|Women|Men|Mixed)(?=( (\d+|[A-D]))?$)/, "");
  if (fits(short)) return short;
  const tail = / (\d+|[A-D])$/.exec(short)?.[0] || "";
  let base = short.slice(0, short.length - tail.length);
  while (base.length > 1 && !fits(`${base.trimEnd()}…${tail}`)) base = base.slice(0, -1);
  return `${base.trimEnd()}…${tail}`;
}
function bkBox(g, x, yy, BW, BH, tag, cls = "", seeds: any = null, flip = false) {
  const pad = seeds ? 29 : 9, room = BW - pad - 34;  // 34: the score and the space before it
  const has = g.home_score != null && g.away_score != null;
  // the higher seed (lower number) goes on top; otherwise the home team does
  const H = { t: g.home_team_id, n: g.hn, s: g.home_score }, A = { t: g.away_team_id, n: g.an, s: g.away_score };
  const [top, bot] = flip ? [A, H] : [H, A];
  const tw = has && top.s > bot.s, bw = has && bot.s > top.s;
  const row = (t, name, score, c, dy) => `<a class="bk-team ${c}" data-team="${t}" href="#/team/${t}"><title>${esc(name || "?")}</title><rect x="${x}" y="${yy + dy}" width="${BW}" height="${BH / 2}"/>${seeds ? `<text class="bk-seed" x="${x + 22}" y="${yy + dy + BH / 4 + 4}" text-anchor="end">${seeds[t] ?? ""}</text>` : ""}<text x="${x + pad}" y="${yy + dy + BH / 4 + 5}">${esc(fitName(name || "?", room, c === "win" ? 700 : 400))}</text><text class="sc" x="${x + BW - 9}" y="${yy + dy + BH / 4 + 5}" text-anchor="end">${has ? score : ""}</text></a>`;
  return `<g class="bk-game">${tag ? `<text class="bk-tag" x="${x}" y="${yy - 7}">${tag}</text>` : ""}<rect class="bk-box ${cls}" x="${x}" y="${yy}" width="${BW}" height="${BH}" rx="3"/>
    <line class="bk-div" x1="${x}" x2="${x + BW}" y1="${yy + BH / 2}" y2="${yy + BH / 2}"/>${row(top.t, top.n, top.s, tw ? "win" : bw ? "lose" : "", 0)}${row(bot.t, bot.n, bot.s, bw ? "win" : tw ? "lose" : "", BH / 2)}</g>`;
}

const WD = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const dayKey = (d) => {  // "Saturday", "Sat 22 Jun 2024" or nothing -> something sortable
  if (!d) return 9e9;
  const s = String(d).toLowerCase(), m = /(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4})/.exec(s);
  return m && MON[m[2]] ? +m[3] * 1e4 + MON[m[2]] * 100 + +m[1] : 1e9 + (WD[s.slice(0, 3)] ?? 8);
};
const mins = (t) => { const m = /(\d{1,2})[:.](\d{2})/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : 1e6; };  // "9:30" -> 570
const playOrder = (games: any[]) => [...games].sort((a, b) => dayKey(a.day) - dayKey(b.day) || mins(a.time) - mins(b.time) || a.id - b.id);

/* Knockout bracket, read left to right: early rounds on the left, converging on the last round on the right.
   Built from the games themselves: a team's "previous game" is the one it played just before. Every game that is the last for both its
   teams (the final, 3rd place, 5th place...) is the root of a tree; its feeder games are each team's previous game, and so on outwards.
   Hover a team to trace its path. Returns "" if the games don't make a tree. */
function bracketForest(gs, rankOf, seeds: Map<any, any>) {
  const games = gs.filter((g) => g.home_team_id && g.away_team_id && g.home_team_id !== g.away_team_id);
  if (games.length < 3) return "";
  const ordered = playOrder(games);
  const idx = new Map(ordered.map((g, i) => [g, i]));
  const teamsIn = (g) => [g.home_team_id, g.away_team_id];
  const prev = (t, g) => { for (let i = idx.get(g)! - 1; i >= 0; i--) if (teamsIn(ordered[i]).includes(t)) return ordered[i]; return null; };
  const next = (t, g) => { for (let i = idx.get(g)! + 1; i < ordered.length; i++) if (teamsIn(ordered[i]).includes(t)) return ordered[i]; return null; };

  const won = (t, g) => { const mine = t === g.home_team_id ? g.home_score : g.away_score, theirs = t === g.home_team_id ? g.away_score : g.home_score; return mine == null || theirs == null || mine >= theirs; };

  // Roots: games after which neither team plays again. Best-placed first, so the first tree is the main bracket.
  const best = (g) => { const a = rankOf[g.home_team_id] || 999, b = rankOf[g.away_team_id] || 999; return [Math.min(a, b), a + b, -idx.get(g)!]; };
  const roots = ordered.filter((g) => !next(g.home_team_id, g) && !next(g.away_team_id, g))
    .sort((a, b) => { const x = best(a), y = best(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  /* Each game sends at most one line on: the winner to its next game or, if the winner doesn't play again, the loser. The trees are built from
     those same lines, so a game sits beside the games it connects to and lines don't cross. */
  const carried = (g) => {
    const [h, a] = teamsIn(g), w = won(h, g) ? h : a, l = w === h ? a : h;
    return next(w, g) ? w : l;
  };
  const feeder = (t, g) => { const p = prev(t, g); return p && carried(p) === t ? p : null; };
  const claimed = new Set<any>();
  const build = (g) => {
    claimed.add(g);
    return { g, kids: teamsIn(g).map((t) => { const p = feeder(t, g); if (!p || claimed.has(p)) return null; return { t, node: build(p) }; }) };
  };
  const trees: any[] = [];
  for (const r of roots) if (!claimed.has(r)) trees.push(build(r));
  if (!trees.length) return "";
  /* The final is the game between 1st and 2nd. Some events then play off for 2nd or 3rd place (qualifiers, triple elimination): there the
     champion's last game is the final, and it feeds into the play-offs, sometimes several games before the last one. */
  const ranksIn = (g) => teamsIn(g).map((t) => rankOf[t]).sort().join();
  const champLast = ordered.filter((g) => teamsIn(g).some((t) => rankOf[t] === 1)).pop();
  const find = (n) => n.g === champLast ? n : n.kids.reduce((found, k) => found || (k && find(k.node)), null);
  const wonBy1st = (g) => (rankOf[g.home_team_id] === 1 ? g.home_score - g.away_score : g.away_score - g.home_score) > 0;
  const beaten = champLast ? teamsIn(champLast).map((t) => rankOf[t]).find((r) => r !== 1) : null;
  /* Either the very next game is 2nd v 3rd, or both sides won their way into the champion's last game (so it isn't just a semi-final with the real final missing). */
  const wonInto = (g) => teamsIn(g).every((t) => { const p = prev(t, g); return !!p && won(t, p); });
  const justBefore = ranksIn(trees[0].g) === "2,3" && trees[0].kids.some((k) => k && k.node.g === champLast);
  const buried = champLast && (justBefore || (beaten >= 2 && beaten <= 4 && wonBy1st(champLast) && wonInto(champLast))) ? find(trees[0]) : null;
  const playedOff = buried !== trees[0] ? buried : null;
  const main = playedOff || trees[0], isFinal = !!playedOff || ranksIn(main.g) === "1,2";

  // Layout: leaves take vertical slots, a parent sits between its feeders, trees are stacked.
  const BW = 190, BH = 54, COL = 40, TOP = 34, STEP = BH + 12, TGAP = 34;
  const nodes: any[] = [];
  let cursor = 0;
  for (const tree of trees) {
    const mine: any[] = [], ctr = { i: 0 };
    const place = (n, d) => {
      n.depth = d; mine.push(n);
      const ks = n.kids.filter(Boolean);  // in the order of the rows they feed (home above away), so two lines into one game don't cross
      if (!ks.length) { n.y = ctr.i++ * STEP; return; }
      ks.forEach((k) => { place(k.node, d + 1); if (k.node === playedOff) ctr.i++; });  // a free slot under a final that isn't the last game, for the Champion band
      n.y = ks.reduce((a, k) => a + k.node.y, 0) / ks.length;
    };
    place(tree, 0);
    mine.forEach((n) => { n.y += cursor; nodes.push(n); });
    const treeH = (Math.max(1, ctr.i) - 1) * STEP + BH, needH = tree === main && isFinal ? tree.y + BH + 64 : 0;  // room for the Champion band under the final
    cursor += Math.max(treeH, needH) + TGAP;
  }
  const Dmax = Math.max(...nodes.map((n) => n.depth));
  if (Dmax > 7) return "";
  const colX = (c) => 6 + c * (BW + COL);
  const nodeOf = new Map(nodes.map((n) => [n.g, n]));
  for (const n of nodes) n.col = Dmax - n.depth;
  for (const tree of trees) {  // a lone game (3rd place, 5th place...) goes one column right of the games its teams came from
    if (tree.kids.some(Boolean)) continue;
    const cs = teamsIn(tree.g).map((t) => prev(t, tree.g)).map((p) => p && nodeOf.get(p)).filter((m) => m && m !== tree).map((m) => m.col);
    if (cs.length) tree.col = Math.min(Dmax, Math.max(...cs) + 1);
  }
  for (const n of nodes) { n.x = colX(n.col); n.top = n.y + TOP; }
  const rowY = (n, t) => n.top + (t === (flipped(n.g) ? n.g.away_team_id : n.g.home_team_id) ? BH * 0.25 : BH * 0.75);

  const tagFor = (n) => {
    if (n.depth) return "";
    const a = rankOf[n.g.home_team_id], b = rankOf[n.g.away_team_id];
    if (!a || !b) return "";
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return lo === 1 && hi === 2 ? "" : lo === 3 && hi === 4 ? "3rd place" : hi === lo + 1 ? `${ordinal(lo)} place` : "";
  };

  // The higher seed (lower number) is drawn on top: a game is flipped when its away team has the lower number.
  const flipped = (g) => { const s = seeds.get(g) || {}, h = s[g.home_team_id], a = s[g.away_team_id]; return h != null && a != null && a < h; };

  // Lines: solid for a winner, dotted for a loser (see `carried`).
  let wins = "", boxes = "";
  const link = (c, n, t) => {
    const x1 = c.x + BW, y1 = rowY(c, t), x2 = n.x, y2 = rowY(n, t), xm = (x1 + x2) / 2;
    if (x2 <= x1) return;
    wins += `<path class="bk-line${won(t, c.g) ? "" : " lost"}" data-team="${t}" d="M${x1} ${y1} H${xm} V${y2} H${x2}"/>`;
  };
  for (const n of nodes) {
    for (const t of teamsIn(n.g)) { const p = feeder(t, n.g), c = p && nodeOf.get(p); if (c) link(c, n, t); }
    boxes += bkBox(n.g, n.x, n.top, BW, BH, tagFor(n), n === main && isFinal ? "final" : "", seeds.get(n.g), flipped(n.g));
  }
  const lines = wins;
  const label = (c) => { const k = (playedOff ? main.col : Dmax) - c; return k < 0 ? "Play-offs" : k === 0 ? (isFinal ? "Final" : "Last round") : isFinal && k === 1 ? "Semi-finals" : isFinal && k === 2 ? "Quarter-finals" : `Round ${c + 1}`; };
  const heads = Array.from({ length: Dmax + 1 }, (_, c) => `<text class="bk-round" x="${colX(c)}" y="16">${label(c)}</text>`).join("");
  const f = main.g, decided = isFinal && f.home_score != null && f.away_score != null && f.home_score !== f.away_score;
  const champ = decided ? (f.home_score > f.away_score ? f.hn : f.an) : "";
  const champBand = champ ? `<g class="bk-champ"><rect x="${main.x}" y="${main.top + BH + 12}" width="${BW}" height="40" rx="3"/><text class="bk-champ-l" x="${main.x + BW / 2}" y="${main.top + BH + 27}" text-anchor="middle">Champion</text><text class="bk-champ-n" x="${main.x + BW / 2}" y="${main.top + BH + 44}" text-anchor="middle">${esc(champ.length > 23 ? champ.slice(0, 22) + "…" : champ)}</text></g>` : "";
  const W = colX(Dmax) + BW + 6, H = Math.max(...nodes.map((n) => n.top + BH + 12), champ ? main.top + BH + 58 : 0);
  return `<div class="bk-wrap"><svg class="bk-svg bk-poster" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="min-width:${Math.round(W * 0.8)}px" role="img" aria-label="Knockout bracket">${heads}${lines}${boxes}${champBand}</svg></div>`;
}

/** A link to every place the results came from. One sits in the details line; several get a line of their own. */
function sourceLinks(t) {
  const list = q("SELECT label, url FROM sources WHERE tournament_id = ? ORDER BY n", [t.id]);
  if (!list.length && t.source_url) list.push({ label: "Original schedule", url: t.source_url });  // data files before the sources table
  return list.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}<i> ↗</i></a>`);
}

export function tournament({ parts }) {
  const id = +parts[1];
  const t = one("SELECT * FROM tournaments WHERE id = ?", [id]);
  if (!t.id) { return notFound("Tournament"); }
  // data files built before seedings have no seed column
  const seedCol = q("PRAGMA table_info(standings)").some((c) => c.name === "seed") ? "s.seed" : "NULL";
  const standings = q(`SELECT s.rank, ${seedCol} seed, tm.name, tm.club_id, tm.id team_id, tm.gender tg, tm.age_category ta,
        (SELECT COUNT(*) FROM results r WHERE r.tournament_id = s.tournament_id AND r.team_id = s.team_id) g,
        (SELECT SUM(pf > pa) FROM results r WHERE r.tournament_id = s.tournament_id AND r.team_id = s.team_id) w,
        (SELECT SUM(pf < pa) FROM results r WHERE r.tournament_id = s.tournament_id AND r.team_id = s.team_id) l
      FROM standings s JOIN teams tm ON tm.id = s.team_id WHERE s.tournament_id = ? ORDER BY s.rank, s.rowid`, [id]);
  const games = q(`SELECT g.*, h.name hn, h.club_id hc, h.gender hg, h.age_category ha, a.name an, a.club_id ac, a.gender ag, a.age_category aa FROM games g
                   LEFT JOIN teams h ON h.id = g.home_team_id LEFT JOIN teams a ON a.id = g.away_team_id
                   WHERE g.tournament_id = ? ORDER BY g.id`, [id]);
  const poolTeams = q("SELECT 1 FROM sqlite_master WHERE name = 'pool_teams'").length
    ? q("SELECT pool, team_id, position, start_seed, end_seed FROM pool_teams WHERE tournament_id = ?", [id]) : [];
  const byStage: Record<string, any> = {};
  for (const g of games) (byStage[g.stage || "other"] ||= []).push(g);
  const champ = standings.find((s) => s.rank === 1);
  /* The tag is shared across the whole tournament (every team in the standings or games), not per pool. */
  const seen = new Map<any, any>();
  standings.forEach((s) => seen.set(s.team_id, { gender: s.tg, age: s.ta }));
  games.forEach((g) => {
    if (g.home_team_id && !seen.has(g.home_team_id)) seen.set(g.home_team_id, { gender: g.hg, age: g.ha });
    if (g.away_team_id && !seen.has(g.away_team_id)) seen.set(g.away_team_id, { gender: g.ag, age: g.aa });
  });
  const shared = sharedTags([...seen.values()], "gender", "age");
  const sharedG = shared.g, sharedA = shared.a;
  const teamLink = (id, name, g, a) => L.teamPage(id, name, gKey(g) !== gKey(sharedG) ? g : null, a !== sharedA ? a : null);
  /* Knockout games decided for 1st or 3rd place, read from the final standings (a pool game between the same two teams is not tagged). */
  const rankOf = Object.fromEntries(standings.map((s) => [s.team_id, s.rank]));
  const finalTag = (g) => {
    const a = rankOf[g.home_team_id], b = rankOf[g.away_team_id];
    if (!a || !b) return "";
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return lo === 1 && hi === 2 ? "" : lo === 3 && hi === 4 ? "3rd place" : "";
  };
  // team id -> the seed it carried into the game (data files built before these columns have none)
  const seeds = new Map<any, any>(games.filter((g) => g.home_seed != null || g.away_seed != null).map((g) => [g, { [g.home_team_id]: g.home_seed, [g.away_team_id]: g.away_seed }]));
  /* `matchup` names the two seeds under the time, for games outside a pool (a pool gives each team's seed once, in its table).
     Either way the higher seed (lower number) goes on the left, as it goes on top in the bracket. */
  const gameRow = (g, knockout = false, matchup = false) => {
    const has = g.home_score != null && g.away_score != null;
    const hw = has && g.home_score > g.away_score, aw = has && g.away_score > g.home_score;
    const tag = knockout && finalTag(g);
    const when = [String(g.day || "").replace(/^(\w{3})\w*day$/, "$1"), g.time].filter(Boolean).join(" ");
    const flip = g.home_seed != null && g.away_seed != null && g.away_seed < g.home_seed;
    const home = { id: g.home_team_id, name: g.hn, g: g.hg, a: g.ha, won: hw, lost: aw, score: g.home_score, seed: g.home_seed };
    const away = { id: g.away_team_id, name: g.an, g: g.ag, a: g.aa, won: aw, lost: hw, score: g.away_score, seed: g.away_seed };
    const [l, r] = flip ? [away, home] : [home, away];
    const vs = matchup && l.seed != null && r.seed != null ? `<span class="g-seeds">Seeds ${l.seed} v ${r.seed}</span>` : "";
    const side = (t, cls) => `<td class="${cls} ${t.won ? "win" : t.lost ? "lose" : ""}" data-team="${t.id ?? ""}">${t.name ? teamLink(t.id, t.name, t.g, t.a) : "?"}</td>`;
    return `<tr${when || tag || vs ? "" : ' class="no-when"'}><td class="when">${esc(when)}${tag ? ` <b class="gtag">${tag}</b>` : ""}${vs}</td>
      ${side(l, "h")}
      <td class="sc">${has ? `${l.score}–${r.score}` : '<span class="dim">v</span>'}</td>
      ${side(r, "a")}</tr>`;
  };
  /* Pool cross-table: one row per team, scores from that team's point of view, shaded by margin. */
  const crossTable = (gs, order) => {
    const names = new Map<any, any>(), parent = new Map<any, any>();
    const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    for (const g of gs) {
      if (g.home_score == null || g.away_score == null || !g.home_team_id || !g.away_team_id) return "";
      names.set(g.home_team_id, g.hn); names.set(g.away_team_id, g.an);
      for (const t of [g.home_team_id, g.away_team_id]) if (!parent.has(t)) parent.set(t, t);
      parent.set(find(g.home_team_id), find(g.away_team_id));
    }
    const comps: Record<string, any> = {};
    for (const t of names.keys()) (comps[find(t)] ||= []).push(t);
    const groups = Object.values(comps).map((ids) => ids.sort((x, y) => order.indexOf(x) - order.indexOf(y)));  // rows in pool order
    if (!groups.length || groups.some((m) => m.length < 3 || m.length > 8)) return "";  // too small or too big for a readable grid
    const cell: Record<string, any> = {};
    for (const g of gs) { (cell[g.home_team_id + ">" + g.away_team_id] ||= []).push([g.home_score, g.away_score]); (cell[g.away_team_id + ">" + g.home_team_id] ||= []).push([g.away_score, g.home_score]); }
    const shade = (a, b) => { const m = Math.min(Math.abs(a - b), 10) / 10; return a > b ? `rgba(184,226,40,${(.3 + m * .6).toFixed(2)})` : a < b ? "transparent" : "var(--paper-2)"; };
    const grid = (ids) => `<div class="scroll-x"><table class="xtab"><thead><tr><th></th>${ids.map((i) => `<th title="${esc(names.get(i))}" data-team="${i}">${esc(names.get(i))}</th>`).join("")}</tr></thead><tbody>
      ${ids.map((r) => `<tr data-team="${r}"><th><a href="#/team/${r}">${esc(names.get(r))}</a></th>${ids.map((c) => {
        if (r === c) return '<td class="self"></td>';
        const gm = cell[r + ">" + c]; if (!gm) return "<td></td>";
        return `<td style="background:${shade(gm[0][0], gm[0][1])}" title="${esc(names.get(r))} ${gm.map((x) => x.join("–")).join(", ")} ${esc(names.get(c))}">${gm.map((x) => x.join("–")).join(", ")}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div>`;
    return groups.map(grid).join("");
  };
  /* Pools: one card per pool, from the game code (e.g. "A3vA5" is pool A). Order and seeds come from the data's pool_teams table. */
  const poolOf = (g) => { const m = /^([A-Za-z]+)\d/.exec(g.game_code || ""); return m ? m[1].toUpperCase() : null; };
  const poolsSection = (gs) => {
    const groups: Record<string, any> = {}, other: any[] = [];
    for (const g of gs) { const p = poolOf(g); if (p) (groups[p] ||= []).push(g); else other.push(g); }
    const letters = Object.keys(groups).sort();
    const plain = (list, matchup = false) => `<table class="games"><tbody>${list.map((g) => gameRow(g, false, matchup)).join("")}</tbody></table>`;
    if (!letters.length) return `<section class="sec" id="s-pools"><h2>Pool games</h2>${plain(gs, true)}</section>`;
    const cards = letters.map((p) => {
      const pg = groups[p], rec: Record<string, any> = {};
      const side = (id, name, club, gender, age, pf, pa) => {
        if (!id) return;
        const r = rec[id] ||= { id, name, gender, age, w: 0, d: 0, l: 0, pf: 0, pa: 0 };
        if (pf == null || pa == null) return;
        r.pf += pf; r.pa += pa;
        if (pf > pa) r.w++; else if (pf < pa) r.l++; else r.d++;
      };
      for (const g of pg) {
        side(g.home_team_id, g.hn, g.hc, g.hg, g.ha, g.home_score, g.away_score);
        side(g.away_team_id, g.an, g.ac, g.ag, g.aa, g.away_score, g.home_score);
      }
      // finishing place and seeds come with the data; older data files fall back to this pool's record
      const info = new Map(poolTeams.filter((r) => r.pool === p).map((r) => [r.team_id, r]));
      const place = (t) => info.get(t.id)?.position ?? Infinity, entry = (t) => info.get(t)?.start_seed ?? 999, end = (t) => info.get(t)?.end_seed ?? 999;
      const order = Object.values(rec).sort((a, b) => (place(a) - place(b) || 0) || b.w - a.w || (b.pf - b.pa) - (a.pf - a.pa) || b.pf - a.pf || (a.name || "").localeCompare(b.name || ""));
      const played = pg.filter((g) => g.home_score != null && g.away_score != null).length;
      const seeded = order.some((r) => entry(r.id) !== 999), seedCell = (n) => `<td class="n num dim">${n === 999 ? "–" : n}</td>`;
      const table = `<table class="rows"><thead><tr><th class="n rank" data-first="asc">#</th><th>Team</th>${seeded ? '<th class="n seed" data-first="asc">Start seed</th><th class="n seed" data-first="asc">End seed</th>' : ""}<th class="n">${order.some((r) => r.d) ? "W–D–L" : "W–L"}</th><th class="n hide-s">Goals</th><th class="n">GD</th></tr></thead><tbody>${order.map((r, i) => `<tr data-team="${r.id}"><td class="n rank">${i + 1}</td><td class="main">${teamLink(r.id, r.name, r.gender, r.age)}</td>${seeded ? seedCell(entry(r.id)) + seedCell(end(r.id)) : ""}<td class="n num">${order.some((x) => x.d) ? `${r.w}–${r.d}–${r.l}` : `${r.w}–${r.l}`}</td><td class="n num dim hide-s">${r.pf}–${r.pa}</td><td class="n num">${gd(r.pf - r.pa)}</td></tr>`).join("")}</tbody></table>`;
      const grid = crossTable(pg, order.map((r) => r.id));
      return `<div class="pool"><h3>Pool ${esc(p)}${played < pg.length ? ` <small>${played} of ${pg.length} games have scores</small>` : ""}</h3>${table}<div class="folds">${grid ? tableToggle(grid, "Score grid") : ""}${tableToggle(plain(pg), plural(pg.length, "game"))}</div></div>`;
    }).join("");
    return `<section class="sec" id="s-pools"><h2>Pools</h2><div class="pools${poolTeams.some((r) => r.start_seed != null) ? " seeded" : ""}">${cards}</div>${other.length ? plain(other, true) : ""}<p class="note">Pools are ordered by points (3 for a win, 1 for a draw), counting results carried over from an earlier pool. Level teams are split by the games between them, then by games against common opponents.</p></section>`;
  };
  /* Knockout games: a left-to-right bracket (built from the teams' paths through the games) with a list view alongside.
     If the games don't form a sensible bracket it falls back to the list, grouped by day. */
  const knockoutSection = (stage, gs) => {
    // List view: best-ranked games first (the 1v2 final on top, then 3v4, 5v6...), then by time within the same level.
    const rk = (g) => [rankOf[g.home_team_id] || 999, rankOf[g.away_team_id] || 999];
    const listed = [...gs].sort((a, b) => { const x = rk(a), y = rk(b); return Math.min(...x) - Math.min(...y) || x[0] + x[1] - y[0] - y[1] || (a.day || "").localeCompare(b.day || "") || (a.time || "").localeCompare(b.time || "") || a.id - b.id; });
    const body = `<table class="games"><tbody>${listed.map((g) => gameRow(g, true, true)).join("")}</tbody></table>`;
    const chart = bracketForest(gs, rankOf, seeds);
    if (!chart) return `<section class="sec" id="s-bracket"><h2>Knockout games</h2>${body}</section>`;
    return `<section class="sec" id="s-bracket"><div class="kb" data-view="bracket"><div class="sec-h"><h2>Bracket</h2><div class="seg kb-tools" role="group" aria-label="Show knockout games as"><button type="button" class="on" aria-pressed="true" onclick="setKbView(this,'bracket')">Bracket</button><button type="button" aria-pressed="false" onclick="setKbView(this,'list')">List</button></div></div>
      <div class="bk-view">${chart}</div><div class="bk-list">${body}</div></div></section>`;
  };
  /* Podium in the page header: the champion large, second and third beneath. */
  const podium = [1, 2, 3].map((n) => standings.find((x) => x.rank === n)).filter((x) => x != null);
  const podiumHtml = podium.length ? `<ol class="podium">${podium.map((x) => `<li class="r${x.rank}"><span class="place p${x.rank}">${ordinal(x.rank)}</span>${teamLink(x.team_id, x.name, x.tg, x.ta)}</li>`).join("")}</ol>` : "";
  const hasRecord = standings.some((s) => s.g), entered = enteredAs(id);
  // a handful of seeds is needed before there is anything to compare
  const hasSeeds = standings.filter((s) => s.seed != null).length >= 3;
  const standRows = (list) => `<table class="rows standings"><thead><tr><th>#</th><th>Team</th>${hasRecord ? '<th class="n">W–L</th>' : ""}</tr></thead><tbody>
      ${list.map((s) => `<tr data-stand="${s.team_id}"><td class="pl"><span class="place${s.rank <= 3 ? " p" + s.rank : ""}">${s.rank}</span></td><td class="main">${teamLink(s.team_id, s.name, s.tg, s.ta)}${entered[s.team_id] || ""}</td>${hasRecord ? `<td class="n num">${s.g ? `${s.w || 0}–${s.l || 0}` : '<span class="dim">–</span>'}</td>` : ""}</tr>`).join("")}</tbody></table>`;
  // Standings-only events have the full width to themselves, so a long table is split into columns.
  const perCol = standings.length > 24 ? Math.ceil(standings.length / 3) : standings.length > 8 ? Math.ceil(standings.length / 2) : standings.length;
  const standBody = games.length ? standRows(standings)
    : `<div class="stand-cols">${Array.from({ length: Math.ceil(standings.length / perCol) }, (_, i) => standRows(standings.slice(i * perCol, (i + 1) * perCol))).join("")}</div>`;
  const standHtml = !standings.length ? "" : !hasSeeds ? `<section class="sec" id="s-standings"><h2>Final standings</h2>${standBody}</section>`
    : `<section class="sec" id="s-standings"><div class="st" data-view="table"><div class="sec-h"><h2>Final standings</h2><div class="seg" role="group" aria-label="Show standings as"><button type="button" class="on" aria-pressed="true" onclick="setStandView(this,'table')">Table</button><button type="button" aria-pressed="false" onclick="setStandView(this,'seeding')">Seeding</button></div></div>
      <div class="st-table">${standBody}</div><div class="st-seeding">${seedChart(standings, (s) => teamLink(s.team_id, s.name, s.tg, s.ta))}</div></div></section>`;
  const stages = Object.entries(byStage).map(([stage, gs]) => {
    if (/pool/i.test(stage)) return { o: 2, nav: ["s-pools", "Pools"], html: poolsSection(gs) };
    if (/bracket|knock|playoff|final/i.test(stage)) return { o: 1, nav: ["s-bracket", "Bracket"], html: knockoutSection(stage, gs) };
    const name = stage === "other" ? "Games" : cap(stage);
    return { o: 3, nav: ["s-games", esc(name)], html: `<section class="sec" id="s-games"><h2>${esc(name)}</h2><table class="games"><tbody>${gs.map((g) => gameRow(g, false, true)).join("")}</tbody></table></section>` };
  }).sort((a, b) => a.o - b.o);
  const rel = relatedEvents(t), short = esc(noSplit(bareName(t.name, t.season)));
  const sib = rel.siblings.length ? `<section class="sec"><h2>Also in ${esc(t.season)}</h2><p class="sibs">${rel.siblings.map((x) => `<a class="mark ${divClass(x.gender)}" href="#/tournament/${x.id}">${esc(noSplit(bareName(x.name, x.season)))}</a>`).join("")}</p></section>` : "";
  const links = sourceLinks(t);
  app.innerHTML = head({
    crumbs: [["Tournaments", "#/series"], ...(t.season ? [[t.season, `#/season/${t.season}`]] : [])],
    title: `${short}${t.season ? ` <span class="h-season">${esc(t.season)}</span>` : ""}`, div: t.gender, aside: podiumHtml,
    meta: metaList([sect(t.gender, t.age_category).trim(), esc(join2([label(t.category), label(t.pitch_type), t.tournament_type, t.tier])), esc(join2([t.region, t.location])),
      seen.size ? plural(seen.size, "team") : "", games.length ? plural(games.length, "game") : "", links.length === 1 && links[0]])
      + (links.length > 1 ? `<span class="links">${links.join("")}</span>` : ""),
  })
    + winnersStrip(rel, t)
    + jumpNav([standings.length && ["s-standings", "Standings"], ...stages.map((x) => x.nav)])
    + (games.length ? `<div class="${standings.length ? "split side-first" : ""}">${standHtml}<div>${stages.map((x) => x.html).join("")}</div></div>`
      : standHtml + `<p class="note gap">${standings.length ? "Only the final standings survive for this event. No game scores were found." : "No standings or game scores were found for this event."}</p>`)
    + sib;
}

/* The two-way switches: bracket / list on knockout sections, table / seeding on the standings. */
function setView(btn: HTMLElement, box: string, view: string) {
  const el = btn.closest<HTMLElement>(box)!;
  el.dataset.view = view;
  el.querySelectorAll<HTMLElement>(".seg button").forEach((b) => { b.classList.toggle("on", b === btn); b.setAttribute("aria-pressed", String(b === btn)); });
}
const setKbView = (btn: HTMLElement, view: string) => setView(btn, ".kb", view);
const setStandView = (btn: HTMLElement, view: string) => setView(btn, ".st", view);
/* Hovering a team in a bracket traces its games; the rest fade. */
function clearBracketHl(svg: HTMLElement) { svg.classList.remove("dim"); delete svg.dataset.hl; svg.querySelectorAll<HTMLElement>(".hl").forEach((n) => n.classList.remove("hl")); }
document.addEventListener("mouseover", (e) => {
  const el = (e.target as HTMLElement).closest?.<HTMLElement>(".bk-svg [data-team]");
  if (!el) return;
  traceBracket(el.closest<HTMLElement>(".bk-svg")!, el.dataset.team!);
  markStanding(el.dataset.team);
});
/* The other way round: the team pointed at in a bracket is picked out in the standings, table and chart. */
function markStanding(id?: string) {
  document.querySelectorAll<HTMLElement>("#s-standings tr[data-stand]").forEach((tr) => tr.classList.toggle("lit", tr.dataset.stand === id));
  document.querySelectorAll("#s-standings .sd").forEach((sd) => traceChart(sd, id && sd.querySelector(`[data-seed-team="${id}"]`) ? id : undefined));
}
function traceBracket(svg: HTMLElement, id: string) {
  if (svg.dataset.hl === id) return;
  clearBracketHl(svg);
  svg.dataset.hl = id; svg.classList.add("dim");
  svg.querySelectorAll<HTMLElement>(`[data-team="${id}"]`).forEach((n) => n.classList.add("hl"));
}
document.addEventListener("mouseout", (e) => {
  const svg = (e.target as HTMLElement).closest?.<HTMLElement>(".bk-svg");
  if (!svg || svg.contains(e.relatedTarget as Node | null)) return;
  clearBracketHl(svg);
  markStanding();
});
/* Pointing at (or tabbing to) a team in the standings, table or chart, traces its games in the bracket beside them. */
const standing = (e: Event) => (e.target as Element).closest?.<HTMLElement>("#s-standings [data-stand], #s-standings [data-seed-team]");
function traceStanding(id?: string) {
  document.querySelectorAll<HTMLElement>(".bk-svg").forEach((svg) => {
    if (id && svg.querySelector(`[data-team="${id}"]`)) traceBracket(svg, id); else clearBracketHl(svg);
  });
  // the same team in the pools, the score grids and the game lists (not the bracket, which is traced above)
  document.querySelectorAll<HTMLElement>("[data-team]").forEach((el) => {
    if (!el.closest(".bk-svg")) el.classList.toggle("pick", !!id && el.dataset.team === id);
  });
}
for (const type of ["mouseover", "focusin"]) document.addEventListener(type, (e) => { const el = standing(e); if (el) traceStanding(el.dataset.stand || el.dataset.seedTeam); });
for (const type of ["mouseout", "focusout"]) document.addEventListener(type, (e) => { const el = standing(e); if (el && !el.contains((e as MouseEvent).relatedTarget as Node | null)) traceStanding(); });
/* The toggle is wired with inline onclick, which needs a global. */
Object.assign(window, { setKbView, setStandView });
