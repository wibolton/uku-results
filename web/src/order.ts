/* Putting games in the order they were played, and pool teams in finishing order. No imports, so it can be run outside the page. */

const WD = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const dayKey = (d) => {  // "Saturday", "Sat 22 Jun 2024" or nothing -> something sortable
  if (!d) return 9e9;
  const s = String(d).toLowerCase(), m = /(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4})/.exec(s);
  return m && MON[m[2]] ? +m[3] * 1e4 + MON[m[2]] * 100 + +m[1] : 1e9 + (WD[s.slice(0, 3)] ?? 8);
};
const mins = (t) => { const m = /(\d{1,2})[:.](\d{2})/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : 1e6; };  // "9:30" -> 570
export const playOrder = (games: any[]) => [...games].sort((a, b) => dayKey(a.day) - dayKey(b.day) || mins(a.time) - mins(b.time) || a.id - b.id);

const scored = (g) => g.home_score != null && g.away_score != null;

/* Pool finishing order, by wins (a draw is not a win). Teams level on wins are split by the WFDF-style tiebreakers:
   wins, then goal difference, in the games between them; goal difference against common opponents; goals scored in the
   games between them; goals against common opponents. As soon as one of these separates some of the tied teams, each
   group still level starts again from the top. Forfeits (the second WFDF test) aren't recorded in the data.
   The data pipeline uses the same rules to hand seeds on after a pool (tools/seedings/game_seeds.py): change both together.
   `fallback` orders teams that nothing separates. */
export function poolOrder(games: any[], teams: any[], fallback: (a: any, b: any) => number): any[] {
  const played = games.filter(scored).flatMap((g) => [
    { t: g.home_team_id, o: g.away_team_id, f: g.home_score, a: g.away_score },
    { t: g.away_team_id, o: g.home_team_id, f: g.away_score, a: g.home_score }]);
  const total = (t, against: Set<any>, value: (p) => number) => played.reduce((n, p) => p.t === t && against.has(p.o) ? n + value(p) : n, 0);
  const win = (p) => p.f > p.a ? 1 : 0, diff = (p) => p.f - p.a, goals = (p) => p.f;
  /* Order by one measure and break each level group further; null if it leaves them all level. */
  const split = (group: any[], measure: (t) => number, then: (g: any[]) => any[]) => {
    const by = new Map<number, any[]>();
    for (const t of group) { const v = measure(t); (by.get(v) || by.set(v, []).get(v)!).push(t); }
    return by.size < 2 ? null : [...by.keys()].sort((a, b) => b - a).flatMap((v) => then(by.get(v)!));
  };
  const tiebreak = (group: any[]): any[] => {
    if (group.length < 2) return group;
    const tied = new Set(group);
    // opponents outside the tie that every one of the tied teams has played
    const common = new Set(played.map((p) => p.o).filter((o) => !tied.has(o) && group.every((t) => played.some((p) => p.t === t && p.o === o))));
    for (const [against, value] of [[tied, win], [tied, diff], [common, diff], [tied, goals], [common, goals]] as const) {
      const order = split(group, (t) => total(t, against, value), tiebreak);
      if (order) return order;
    }
    return [...group].sort(fallback);
  };
  const everyone = new Set(played.map((p) => p.o));
  return split(teams, (t) => total(t, everyone, win), tiebreak) || tiebreak(teams);
}
