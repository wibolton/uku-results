/* The seed each team carries into each game. It starts as the initial seeding and is inherited from results:
   after a pool, the seeds that went into it are handed out again in finishing order (a pool of seeds 1, 5 and 8
   gives its winner 1, second 5, third 8); after a knockout or crossover game the winner takes the lower number.
   A knockout game code such as "3v6" names the two seeds outright. No imports, so it can be run outside the page. */

const WD = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const dayKey = (d) => {  // "Saturday", "Sat 22 Jun 2024" or nothing -> something sortable
  if (!d) return 9e9;
  const s = String(d).toLowerCase(), m = /(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4})/.exec(s);
  return m && MON[m[2]] ? +m[3] * 1e4 + MON[m[2]] * 100 + +m[1] : 1e9 + (WD[s.slice(0, 3)] ?? 8);
};
const mins = (t) => { const m = /(\d{1,2})[:.](\d{2})/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : 1e6; };  // "9:30" -> 570
export const playOrder = (games: any[]) => [...games].sort((a, b) => dayKey(a.day) - dayKey(b.day) || mins(a.time) - mins(b.time) || a.id - b.id);

/** The two seeds named by a knockout game code ("3v6" or "[3v6]"), in the order written. */
export const codeSeeds = (g): [number, number] | null => { const m = /^\[?(\d+)v(\d+)\]?$/.exec(g.game_code || ""); return m ? [+m[1], +m[2]] : null; };
const poolLetter = (g) => { const m = g.stage === "pool" && /^(\D+)\d/.exec(g.game_code || ""); return m ? m[1].toUpperCase() : null; };
const scored = (g) => g.home_score != null && g.away_score != null;

/* Pool finishing order: wins (a draw is half), then the games between the teams level on wins, then goal difference and goals. */
function finishingOrder(games: any[], entry: Map<any, number>) {
  const record = (list, among: Set<any> | null) => {
    const rec = new Map([...entry.keys()].map((t) => [t, { w: 0, gd: 0, gf: 0 }]));
    for (const g of list) {
      if (among && !(among.has(g.home_team_id) && among.has(g.away_team_id))) continue;
      for (const [t, f, a] of [[g.home_team_id, g.home_score, g.away_score], [g.away_team_id, g.away_score, g.home_score]]) {
        const r = rec.get(t)!;
        r.w += f > a ? 1 : f < a ? 0 : 0.5; r.gd += f - a; r.gf += f;
      }
    }
    return rec;
  };
  const all = record(games, null);
  const h2h = new Map([...entry.keys()].map((t) => [t, record(games, new Set([...entry.keys()].filter((u) => all.get(u)!.w === all.get(t)!.w))).get(t)!]));
  return [...entry.keys()].sort((a, b) => all.get(b)!.w - all.get(a)!.w || h2h.get(b)!.w - h2h.get(a)!.w || h2h.get(b)!.gd - h2h.get(a)!.gd
    || all.get(b)!.gd - all.get(a)!.gd || all.get(b)!.gf - all.get(a)!.gf || entry.get(a)! - entry.get(b)!);
}

/** For each game, { team id: seed } for the teams whose seed is known. `initial` is team id -> initial seed. */
export function gameSeeds(games: any[], initial: Map<any, number>) {
  const ordered = playOrder(games.filter((g) => g.home_team_id && g.away_team_id && g.home_team_id !== g.away_team_id));
  // a pool is the games under one letter that share teams
  const parent = new Map<string, string>();
  const find = (x: string): string => { if (!parent.has(x)) parent.set(x, x); const p = parent.get(x)!; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  for (const g of ordered) { const p = poolLetter(g); if (p) parent.set(find(`${p}|${g.home_team_id}`), find(`${p}|${g.away_team_id}`)); }
  const poolId = (g) => { const p = poolLetter(g); return p ? find(`${p}|${g.home_team_id}`) : null; };
  const poolGames = new Map<string, any[]>();
  for (const g of ordered) { const id = poolId(g); if (id) (poolGames.get(id) || poolGames.set(id, []).get(id)!).push(g); }

  /* Some events number their knockout games by place in a wider competition (a third division's "131v134" is its 1 v 4):
     when even the smallest number is more than there are teams, count from that one. */
  const teams = new Set(ordered.flatMap((g) => [g.home_team_id, g.away_team_id])).size;
  const lowest = Math.min(...ordered.flatMap((g) => (poolLetter(g) ? null : codeSeeds(g)) || []));
  const offset = lowest > teams && lowest < Infinity ? lowest - 1 : 0;

  const at = new Map(ordered.map((g, i) => [g, i]));
  const now = new Map(initial), open = new Map<any, string>(), entries = new Map<string, Map<any, any>>();
  /* A pool is settled when one of its teams next plays outside it. With a score or an entry seed missing, its teams' seeds are unknown. */
  const settle = (id: string) => {
    const entry = entries.get(id)!, list = poolGames.get(id)!;
    for (const g of list) for (const t of [g.home_team_id, g.away_team_id]) if (!entry.has(t)) entry.set(t, now.get(t));  // times out of order
    const seeds = [...entry.values()];
    entry.forEach((_, t) => open.delete(t));
    if (seeds.some((s) => s == null) || !list.every(scored)) { entry.forEach((_, t) => now.delete(t)); return; }
    seeds.sort((a, b) => a - b);
    // results between these teams in an earlier pool carry over into this one
    const last = Math.max(...list.map((g) => at.get(g)!));
    const counted = ordered.filter((g) => poolLetter(g) && scored(g) && at.get(g)! <= last && entry.has(g.home_team_id) && entry.has(g.away_team_id));
    finishingOrder(counted, entry).forEach((t, i) => now.set(t, seeds[i]));
  };
  const out = new Map<any, Record<string, number>>();
  const record = (g, h, a) => {
    const s: Record<string, number> = {};
    if (h != null) s[g.home_team_id] = h;
    if (a != null) s[g.away_team_id] = a;
    if (h != null || a != null) out.set(g, s);
  };
  for (const g of ordered) {
    const h = g.home_team_id, a = g.away_team_id, id = poolId(g);
    for (const t of [h, a]) if (open.has(t) && open.get(t) !== id) settle(open.get(t)!);
    if (id) {
      const entry = entries.get(id) || entries.set(id, new Map()).get(id)!;
      for (const t of [h, a]) { if (!entry.has(t)) entry.set(t, now.get(t)); open.set(t, id); }
      record(g, entry.get(h), entry.get(a));
      continue;
    }
    let sh = now.get(h), sa = now.get(a);
    const code = codeSeeds(g);
    if (code) {  // the code is not always written home first: match it to what each team was carrying
      const [x, y] = [code[0] - offset, code[1] - offset];
      const swap = sh === x || sa === y ? false : sh === y || sa === x ? true : sh != null && sa != null && (sh > sa) === (x < y);
      [sh, sa] = swap ? [y, x] : [x, y];
    }
    record(g, sh, sa);
    if (sh == null || sa == null) continue;
    if (scored(g) && g.home_score !== g.away_score) {
      const homeWon = g.home_score > g.away_score;
      now.set(homeWon ? h : a, Math.min(sh, sa)); now.set(homeWon ? a : h, Math.max(sh, sa));
    } else if (code) { now.delete(h); now.delete(a); }
  }
  return out;
}
