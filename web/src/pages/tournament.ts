import { L, app, cap, esc, gd, head, join, join2, label, nonSenior, one, ordinal, q, sect } from "../core";
import { tableToggle } from "../charts";
"use strict";
/* Page: single tournament (pools, brackets, standings, games) and bracket interactions. */
/* A gender / age group shared by more than half the teams is shown once above the table; only teams that differ keep their own label. */
function sharedTags(teams, gk, ak) {
  const majority = (key) => {
    const counts: Record<string, number> = {};
    teams.forEach((t) => { if (t[key]) counts[t[key]] = (counts[t[key]] || 0) + 1; });
    const [v, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || [];
    return v && n > teams.length / 2 ? v : null;
  };
  const g = majority(gk), a = majority(ak);
  const html = sect(g, a).trim() ? `<p class="shared-tag">${sect(g, a).trim()}</p>` : "";
  return { g, a, html };
}

/* One game as a two-row box (home above away), winner in bold. Team rows link to the team and carry data-team for hover tracing. */
function bkBox(g, x, yy, BW, BH, tag, cls = "") {
  const clip = (s) => { s = s || "?"; return s.length > Math.floor(BW / 8) ? s.slice(0, Math.floor(BW / 8) - 1) + "…" : s; };
  const has = g.home_score != null && g.away_score != null;
  const hw = has && g.home_score > g.away_score, aw = has && g.away_score > g.home_score;
  const row = (t, name, score, c, dy) => `<a class="bk-team ${c}" data-team="${t}" href="#/team/${t}"><title>${esc(name || "?")}</title><rect x="${x}" y="${yy + dy}" width="${BW}" height="${BH / 2}"/><text x="${x + 9}" y="${yy + dy + BH / 4 + 5}">${esc(clip(name))}</text><text class="sc" x="${x + BW - 9}" y="${yy + dy + BH / 4 + 5}" text-anchor="end">${has ? score : ""}</text></a>`;
  return `<g class="bk-game">${tag ? `<text class="bk-tag" x="${x}" y="${yy - 7}">${tag}</text>` : ""}<rect class="bk-box ${cls}" x="${x}" y="${yy}" width="${BW}" height="${BH}" rx="3"/>
    <line class="bk-div" x1="${x}" x2="${x + BW}" y1="${yy + BH / 2}" y2="${yy + BH / 2}"/>${row(g.home_team_id, g.hn, g.home_score, hw ? "win" : aw ? "lose" : "", 0)}${row(g.away_team_id, g.an, g.away_score, aw ? "win" : hw ? "lose" : "", BH / 2)}</g>`;
}

/* Knockout bracket, read left to right: early rounds on the left, converging on the last round on the right.
   Built from the games themselves: a team's "previous game" is the one it played just before. Every game that is the last for both its
   teams (the final, 3rd place, 5th place...) is the root of a tree; its feeder games are each team's previous game, and so on outwards.
   Hover a team to trace its path;. Returns "" if the games don't make a tree. */
function bracketForest(gs, rankOf) {
  const WD = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const dayKey = (d) => {  // "Saturday", "Sat 22 Jun 2024" or nothing -> something sortable
    if (!d) return 9e9;
    const s = String(d).toLowerCase(), m = /(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4})/.exec(s);
    return m && MON[m[2]] ? +m[3] * 1e4 + MON[m[2]] * 100 + +m[1] : 1e9 + (WD[s.slice(0, 3)] ?? 8);
  };
  const mins = (t) => { const m = /(\d{1,2})[:.](\d{2})/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : 1e6; };  // "9:30" -> 570

  const seen = new Set<any>(), games: any[] = [];
  for (const g of gs) {
    if (!g.home_team_id || !g.away_team_id || g.home_team_id === g.away_team_id) continue;
    const k = `${g.game_code}|${g.home_team_id}|${g.away_team_id}`;
    if (!seen.has(k)) { seen.add(k); games.push(g); }
  }
  if (games.length < 3) return "";
  const ordered = [...games].sort((a, b) => dayKey(a.day) - dayKey(b.day) || mins(a.time) - mins(b.time) || a.id - b.id);
  const idx = new Map(ordered.map((g, i) => [g, i]));
  const teamsIn = (g) => [g.home_team_id, g.away_team_id];
  const prev = (t, g) => { for (let i = idx.get(g)! - 1; i >= 0; i--) if (teamsIn(ordered[i]).includes(t)) return ordered[i]; return null; };
  const next = (t, g) => { for (let i = idx.get(g)! + 1; i < ordered.length; i++) if (teamsIn(ordered[i]).includes(t)) return ordered[i]; return null; };

  // Roots: games after which neither team plays again. Best-placed first, so the first tree is the main bracket.
  const best = (g) => { const a = rankOf[g.home_team_id] || 999, b = rankOf[g.away_team_id] || 999; return [Math.min(a, b), a + b, -idx.get(g)!]; };
  const roots = ordered.filter((g) => !next(g.home_team_id, g) && !next(g.away_team_id, g))
    .sort((a, b) => { const x = best(a), y = best(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  const claimed = new Set<any>(), edges = new Set<any>();
  const build = (g) => {
    claimed.add(g);
    return { g, kids: teamsIn(g).map((t) => { const p = prev(t, g); if (!p || claimed.has(p)) return null; edges.add(`${p.id}>${g.id}`); return { t, node: build(p) }; }) };
  };
  const trees: any[] = [];
  for (const r of roots) if (!claimed.has(r)) trees.push(build(r));
  if (!trees.length) return "";

  const topRank = (n) => Math.min(rankOf[n.g.home_team_id] || 999, rankOf[n.g.away_team_id] || 999, ...n.kids.filter(Boolean).map((k) => topRank(k.node)));
  // Layout: leaves take vertical slots, a parent sits between its feeders, trees are stacked.
  const BW = 190, BH = 54, COL = 40, TOP = 34, STEP = BH + 12, TGAP = 34;
  const nodes: any[] = [];
  let cursor = 0;
  for (const tree of trees) {
    const mine: any[] = [], ctr = { i: 0 };
    const place = (n, d) => {
      n.depth = d; mine.push(n);
      const ks = n.kids.filter(Boolean).sort((a, b) => topRank(a.node) - topRank(b.node));  // the branch holding the best-ranked team goes on top
      if (!ks.length) { n.y = ctr.i++ * STEP; return; }
      ks.forEach((k) => place(k.node, d + 1));
      n.y = ks.reduce((a, k) => a + k.node.y, 0) / ks.length;
    };
    place(tree, 0);
    mine.forEach((n) => { n.y += cursor; nodes.push(n); });
    const rk = [rankOf[tree.g.home_team_id], rankOf[tree.g.away_team_id]].sort();
    const treeH = (Math.max(1, ctr.i) - 1) * STEP + BH, needH = tree === trees[0] && rk[0] === 1 && rk[1] === 2 ? tree.y + BH + 64 : 0;  // room for the Champion band under the final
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
  const rowY = (n, t) => n.top + (t === n.g.home_team_id ? BH * 0.25 : BH * 0.75);

  const tagFor = (n) => {
    if (n.depth) return "";
    const a = rankOf[n.g.home_team_id], b = rankOf[n.g.away_team_id];
    if (!a || !b) return "";
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return lo === 1 && hi === 2 ? "" : lo === 3 && hi === 4 ? "3rd place" : hi === lo + 1 ? `${ordinal(lo)} place` : "";
  };
  const main = trees[0], isFinal = [rankOf[main.g.home_team_id], rankOf[main.g.away_team_id]].sort().join() === "1,2";

  // Lines: only the winner's path, from the game it won to its next game.
  const won = (t, g) => { const mine = t === g.home_team_id ? g.home_score : g.away_score, theirs = t === g.home_team_id ? g.away_score : g.home_score; return mine == null || theirs == null || mine >= theirs; };
  let wins = "", boxes = "";
  const link = (c, n, t) => {
    const x1 = c.x + BW, y1 = rowY(c, t), x2 = n.x, y2 = rowY(n, t), xm = (x1 + x2) / 2;
    if (x2 <= x1) return;
    const lost = !won(t, c.g), d = `M${x1} ${y1} H${xm} V${y2} H${x2}`;
    if (!lost) wins += `<path class="bk-line" data-team="${t}" d="${d}"/>`;
  };
  for (const n of nodes) {
    for (const t of teamsIn(n.g)) { const p = prev(t, n.g), c = p && nodeOf.get(p); if (c) link(c, n, t); }
    boxes += bkBox(n.g, n.x, n.top, BW, BH, tagFor(n), n === main && isFinal ? "final" : "");
  }
  const lines = wins;
  const label = (c) => { const k = Dmax - c; return k === 0 ? (isFinal ? "Final" : "Last round") : isFinal && k === 1 ? "Semi-finals" : isFinal && k === 2 ? "Quarter-finals" : `Round ${c + 1}`; };
  const heads = Array.from({ length: Dmax + 1 }, (_, c) => `<text class="bk-round" x="${colX(c)}" y="16">${label(c)}</text>`).join("");
  const f = main.g, decided = isFinal && f.home_score != null && f.away_score != null && f.home_score !== f.away_score;
  const champ = decided ? (f.home_score > f.away_score ? f.hn : f.an) : "";
  const champBand = champ ? `<g class="bk-champ"><rect x="${main.x}" y="${main.top + BH + 12}" width="${BW}" height="40" rx="3"/><text class="bk-champ-l" x="${main.x + BW / 2}" y="${main.top + BH + 27}" text-anchor="middle">Champion</text><text class="bk-champ-n" x="${main.x + BW / 2}" y="${main.top + BH + 44}" text-anchor="middle">${esc(champ.length > 23 ? champ.slice(0, 22) + "…" : champ)}</text></g>` : "";
  const W = colX(Dmax) + BW + 6, H = Math.max(...nodes.map((n) => n.top)) + BH + (champ ? 66 : 12);
  return `<div class="bk-wrap"><svg class="bk-svg bk-poster" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="min-width:${Math.round(W * 0.8)}px" role="img" aria-label="Knockout bracket">${heads}${lines}${boxes}${champBand}</svg></div>`;
}

export function tournament({ parts }) {
  const id = +parts[1];
  const t = one("SELECT * FROM tournaments WHERE id = ?", [id]);
  if (!t.id) { app.innerHTML = '<p class="empty">Tournament not found.</p>'; return; }
  const standings = q(`SELECT s.rank, tm.name, tm.club_id, tm.id team_id, tm.gender tg, tm.age_category ta,
        (SELECT COUNT(*) FROM results r WHERE r.tournament_id = s.tournament_id AND r.team_id = s.team_id) g,
        (SELECT SUM(pf > pa) FROM results r WHERE r.tournament_id = s.tournament_id AND r.team_id = s.team_id) w,
        (SELECT SUM(pf < pa) FROM results r WHERE r.tournament_id = s.tournament_id AND r.team_id = s.team_id) l
      FROM standings s JOIN teams tm ON tm.id = s.team_id WHERE s.tournament_id = ? ORDER BY s.rank, s.rowid`, [id]);
  const games = q(`SELECT g.*, h.name hn, h.club_id hc, h.gender hg, h.age_category ha, a.name an, a.club_id ac, a.gender ag, a.age_category aa FROM games g
                   LEFT JOIN teams h ON h.id = g.home_team_id LEFT JOIN teams a ON a.id = g.away_team_id
                   WHERE g.tournament_id = ? ORDER BY g.id`, [id]);
  const byStage: Record<string, any> = {};
  for (const g of games) (byStage[g.stage || "other"] ||= []).push(g);
  const champ = standings.find((s) => s.rank === 1);
  /* The tag is shared across the whole tournament (every team in the standings or games), not per pool. */
  const seen = new Map();
  standings.forEach((s) => seen.set(s.team_id, { gender: s.tg, age: s.ta }));
  games.forEach((g) => {
    if (g.home_team_id && !seen.has(g.home_team_id)) seen.set(g.home_team_id, { gender: g.hg, age: g.ha });
    if (g.away_team_id && !seen.has(g.away_team_id)) seen.set(g.away_team_id, { gender: g.ag, age: g.aa });
  });
  const shared = sharedTags([...seen.values()], "gender", "age");
  const sharedG = shared.g, sharedA = shared.a;
  const meta = join([t.season ? L.season(t.season) : "", esc(join2([label(t.category), label(t.gender), nonSenior(t.age_category), t.tier, label(t.pitch_type), t.tournament_type])),
    esc(join2([t.region, t.location])), t.source_url ? `<a href="${esc(t.source_url)}" target="_blank" rel="noopener">Source ↗</a>` : ""]);
  /* Knockout games decided for 1st or 3rd place, read from the final standings (a pool game between the same two teams is not tagged). */
  const rankOf = Object.fromEntries(standings.map((s) => [s.team_id, s.rank]));
  const finalTag = (g) => {
    const a = rankOf[g.home_team_id], b = rankOf[g.away_team_id];
    if (!a || !b) return "";
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return lo === 1 && hi === 2 ? "" : lo === 3 && hi === 4 ? "3rd place" : "";
  };
  const gameRow = (g, knockout = false) => {
    const has = g.home_score != null && g.away_score != null;
    const mb = has ? Math.abs(g.home_score - g.away_score) : 0;
    const hw = has && g.home_score > g.away_score, aw = has && g.away_score > g.home_score;
    const tag = knockout && finalTag(g);
    return `<tr><td class="when">${esc([g.day, g.time].filter(Boolean).join(" "))}${tag ? ` <b class="gtag">${tag}</b>` : ""}</td>
      <td class="h ${hw ? "win" : aw ? "lose" : ""}">${g.hn ? L.teamPage(g.home_team_id, g.hn, g.hg, g.ha) : "?"}</td>
      <td class="sc">${has ? `${g.home_score}–${g.away_score}` : '<span class="dim">v</span>'}</td>
      <td class="a ${aw ? "win" : hw ? "lose" : ""}">${g.an ? L.teamPage(g.away_team_id, g.an, g.ag, g.aa) : "?"}</td>
      <td class="mb">${mb ? `<span class="margin-bar" style="width:${Math.min(mb, 15) * 4}px" title="Won by ${mb}" aria-hidden="true"></span>` : ""}</td></tr>`;
  };
  /* Pool cross-table: one row per team, scores from that team's point of view, shaded by margin. */
  const crossTable = (gs) => {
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
    const groups = Object.values(comps);
    if (!groups.length || groups.some((m) => m.length < 3 || m.length > 8)) return "";  // too small or too big for a readable grid
    const cell: Record<string, any> = {};
    for (const g of gs) { (cell[g.home_team_id + ">" + g.away_team_id] ||= []).push([g.home_score, g.away_score]); (cell[g.away_team_id + ">" + g.home_team_id] ||= []).push([g.away_score, g.home_score]); }
    const shade = (a, b) => { const m = Math.min(Math.abs(a - b), 10) / 10; return a > b ? `rgba(29,122,75,${.12 + m * .3})` : a < b ? `rgba(179,64,47,${.1 + m * .26})` : "rgba(106,111,123,.18)"; };
    const grid = (ids) => `<div class="chart-wrap"><table class="xtab"><thead><tr><th></th>${ids.map((i) => `<th title="${esc(names.get(i))}">${esc(names.get(i))}</th>`).join("")}</tr></thead><tbody>
      ${ids.map((r) => `<tr><th><a href="#/team/${r}">${esc(names.get(r))}</a></th>${ids.map((c) => {
        if (r === c) return '<td class="self"></td>';
        const gm = cell[r + ">" + c]; if (!gm) return "<td></td>";
        return `<td style="background:${shade(gm[0][0], gm[0][1])}" title="${esc(names.get(r))} ${gm.map((x) => x.join("–")).join(", ")} ${esc(names.get(c))}">${gm.map((x) => x.join("–")).join(", ")}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div>`;
    return groups.map(grid).join("") + `<p class="note">Read across: each row is that team's score against the team in the column. Green = won, red = lost.</p>`;
  };
  /* Pools: one card per pool, from the game code (e.g. "A3vA5" is pool A). Teams ranked by wins, then goal difference. */
  const poolOf = (g) => { const m = /^([A-Za-z]+)\d/.exec(g.game_code || ""); return m ? m[1].toUpperCase() : null; };
  const poolsSection = (gs) => {
    const groups: Record<string, any> = {}, other: any[] = [];
    for (const g of gs) { const p = poolOf(g); if (p) (groups[p] ||= []).push(g); else other.push(g); }
    const letters = Object.keys(groups).sort();
    const plain = (list) => `<table class="games"><tbody>${list.map((g) => gameRow(g)).join("")}</tbody></table>`;
    if (!letters.length) return `<section class="sec"><h2>Pool games <small>${gs.length} games</small></h2>${plain(gs)}</section>`;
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
      const order = Object.values(rec).sort((a, b) => b.w - a.w || (b.pf - b.pa) - (a.pf - a.pa) || b.pf - a.pf || (a.name || "").localeCompare(b.name || ""));
      const played = pg.filter((g) => g.home_score != null && g.away_score != null).length;
      const table = `<table class="pool-t"><thead><tr><th>#</th><th>Team</th><th class="n">W–D–L</th><th class="n">PF–PA</th><th class="n">GD</th></tr></thead><tbody>${order.map((r, i) => `<tr><td class="dim">${i + 1}</td><td class="team">${L.teamPage(r.id, r.name, r.gender !== sharedG ? r.gender : null, r.age !== sharedA ? r.age : null)}</td><td class="n num">${r.w}–${r.d}–${r.l}</td><td class="n num dim">${r.pf}–${r.pa}</td><td class="n num">${gd(r.pf - r.pa)}</td></tr>`).join("")}</tbody></table>`;
      return `<div class="pool"><h3>Pool ${esc(p)} <small>${order.length} teams · ${played} of ${pg.length} games played</small></h3>${table}${crossTable(pg)}${tableToggle(plain(pg), "Show games")}</div>`;
    }).join("");
    return `<section class="sec"><h2>Pools <small>ranked by wins, then goal difference</small></h2><div class="pools">${cards}</div>${other.length ? plain(other) : ""}</section>`;
  };
  /* Knockout games: a left-to-right bracket (built from the teams' paths through the games) with a list view alongside.
     If the games don't form a sensible bracket it falls back to the list, grouped by day. */
  const knockoutSection = (stage, gs) => {
    const seen = new Set<any>(), uniq: any[] = [];
    for (const g of gs) { const k = `${g.game_code}|${g.home_team_id}|${g.away_team_id}`; if (!seen.has(k)) { seen.add(k); uniq.push(g); } }
    // List view: best-ranked games first (the 1v2 final on top, then 3v4, 5v6...), then by time within the same level.
    const rk = (g) => [rankOf[g.home_team_id] || 999, rankOf[g.away_team_id] || 999];
    const listed = [...uniq].sort((a, b) => { const x = rk(a), y = rk(b); return Math.min(...x) - Math.min(...y) || x[0] + x[1] - y[0] - y[1] || (a.day || "").localeCompare(b.day || "") || (a.time || "").localeCompare(b.time || "") || a.id - b.id; });
    const body = `<table class="games"><tbody>${listed.map((g) => gameRow(g, true)).join("")}</tbody></table>`;
    const head = `<h2>${esc(cap(stage))} <small>${uniq.length} games</small></h2>`;
    const chart = bracketForest(gs, rankOf);
    if (!chart) return `<section class="sec">${head}${body}</section>`;
    return `<section class="sec">${head}
      <div class="kb" data-view="bracket"><div class="kb-tools"><button type="button" class="on" onclick="setKbView(this,'bracket')">Bracket</button><button type="button" onclick="setKbView(this,'list')">List</button></div>
      <div class="bk-view">${chart}</div><div class="bk-list">${body}</div></div></section>`;
  };
  const podium = (() => {
    if (games.length) return "";
    const at = (n) => standings.find((x) => x.rank === n);
    if (!at(1) || !at(2) || !at(3)) return "";
    const slot = (n) => { const x = at(n)!; return `<div class="p${n}"><b>${n}</b><a href="#/team/${x.team_id}">${esc(x.name)}</a><small>${esc(join2([label(x.tg), nonSenior(x.ta)]))}</small></div>`; };
    return `<section class="sec"><h2>Podium</h2><div class="podium">${slot(2)}${slot(1)}${slot(3)}</div></section>`;
  })();
  app.innerHTML = head(join2([label(t.category), label(t.gender)]) || "Tournament", esc(t.name), meta,
      champ ? `<div class="champ"><b>Champion</b>${L.team(champ.club_id, champ.name, champ.tg, champ.ta)}</div>` : "")
    + podium
    + shared.html
    + (standings.length ? `<section class="sec"><h2>Final standings</h2><table><thead><tr><th>#</th><th>Team</th>${standings.some((s) => s.g) ? '<th class="n">W–L</th>' : ""}</tr></thead><tbody>
        ${standings.map((s) => `<tr><td class="rk"><span class="${s.rank <= 3 ? "p" + s.rank : ""}">${s.rank}</span></td><td class="team">${L.teamPage(s.team_id, s.name, s.tg !== sharedG ? s.tg : null, s.ta !== sharedA ? s.ta : null)}</td>
          ${standings.some((x) => x.g) ? `<td class="n num">${s.g ? `${s.w || 0}–${s.l || 0}` : '<span class="dim">–</span>'}</td>` : ""}</tr>`).join("")}</tbody></table></section>` : "")
    + (games.length ? Object.entries(byStage).map(([stage, gs]) => {
        if (/pool/i.test(stage)) return poolsSection(gs);
        if (/bracket|knock|playoff|final/i.test(stage)) return knockoutSection(stage, gs);
        return `<section class="sec"><h2>${esc(cap(stage))} <small>${gs.length} games</small></h2><table class="games"><tbody>${gs.map((g) => gameRow(g)).join("")}</tbody></table></section>`;
      }).join("")
      : '<p class="empty">No games recorded for this tournament.</p>');
}

/* Bracket / list toggle for knockout sections. */
function setKbView(btn, view) {
  const kb = btn.closest(".kb");
  kb.dataset.view = view;
  kb.querySelectorAll(".kb-tools button").forEach((b) => b.classList.toggle("on", b === btn));
}
// The generated HTML calls this from inline onclick attributes, so it has to be a global.
Object.assign(window, { setKbView });
/* Hovering a team in a bracket traces its games; the rest fade. */
function clearBracketHl(svg) { svg.classList.remove("dim"); delete svg.dataset.hl; svg.querySelectorAll(".hl").forEach((n) => n.classList.remove("hl")); }
document.addEventListener("mouseover", (e) => {
  const el = (e.target as Element).closest?.(".bk-svg [data-team]") as HTMLElement | null;
  if (!el) return;
  const svg = el.closest(".bk-svg") as SVGElement, id = el.dataset.team;
  if (svg.dataset.hl === id) return;
  clearBracketHl(svg);
  svg.dataset.hl = id; svg.classList.add("dim");
  svg.querySelectorAll(`[data-team="${id}"]`).forEach((n) => n.classList.add("hl"));
});
document.addEventListener("mouseout", (e) => {
  const svg = (e.target as Element).closest?.(".bk-svg") as SVGElement | null;
  if (!svg || svg.contains(e.relatedTarget as Node | null)) return;
  clearBracketHl(svg);
});
