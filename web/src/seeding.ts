/* Initial seeding against final placing: the seed-to-finish chart behind the standings' Seeding view. */
import { esc, ordinal } from "./core";

/* Places gained on the seed: positive = finished higher than seeded. */
const gained = (s) => s.seed - s.rank;
const way = (n: number) => n > 0 ? "up" : n < 0 ? "down" : "level";

function seedMove(s) {
  const n = gained(s);
  return `<span class="mv ${way(n)}" title="${n ? `${way(n)} ${Math.abs(n)} on seeding` : "finished as seeded"}">${n > 0 ? "▲" + n : n < 0 ? "▼" + -n : "="}</span>`;
}

const ROW = 36, W = 112, X1 = 30, X2 = W - 6;

/* One row per team in finishing order, with a line from where it was seeded: seed 6 starts level with 6th place
   (teams without a seed get no line). If the seeds don't fit the rows (a team withdrew, or two share a number),
   the seeded rows are shared out among the seeded teams in seed order instead. */
export function seedChart(standings, link: (s) => string) {
  const y = (i: number) => i * ROW + ROW / 2;
  const seeded = standings.map((s, i) => ({ s, i })).filter((x) => x.s.seed != null);
  const fits = new Set(seeded.map((x) => x.s.seed)).size === seeded.length && seeded.every((x) => x.s.seed <= standings.length);
  const slots = seeded.map((x) => x.i), bySeed = [...seeded].sort((a, b) => a.s.seed - b.s.seed || a.i - b.i);
  const lines = bySeed.map(({ s, i }, k) => {
    const n = gained(s), a = y(fits ? s.seed - 1 : slots[k]), b = y(i), d = `M${X1} ${a} C${(X1 + X2) / 2} ${a} ${(X1 + X2) / 2} ${b} ${X2} ${b}`;
    return `<g class="${way(n)}${Math.abs(n) >= 4 ? " big" : ""}" data-seed-team="${s.team_id}"><text x="${X1 - 8}" y="${a + 4}" text-anchor="end">${s.seed}</text><path d="${d}"/><circle cx="${X1}" cy="${a}" r="3"/><circle cx="${X2}" cy="${b}" r="3"/><path class="hit" d="M0 ${a} H${X1} ${d.slice(d.indexOf("C"))}"/></g>`;
  }).join("");
  /* The one-line story: the biggest climb, the best finisher if two climbed as far. */
  const climb = seeded.reduce((best, x) => (!best || gained(x.s) > gained(best) ? x.s : best), null as any);
  const story = climb && gained(climb) > 1 ? `<p class="sd-story">Biggest climb: ${link(climb)}, seeded ${ordinal(climb.seed)}, finished ${ordinal(climb.rank)}.</p>` : "";
  return `${story}<div class="sd"><div class="sd-head"><span>Seed</span><span>Finish</span></div>
    <div class="sd-body"><svg width="${W}" height="${standings.length * ROW}" viewBox="0 0 ${W} ${standings.length * ROW}" aria-hidden="true">${lines}</svg>
    <ol>${standings.map((s) => `<li data-seed-team="${s.team_id}"><span class="place${s.rank <= 3 ? " p" + s.rank : ""}">${s.rank}</span><span class="sd-team">${link(s)}</span>${s.seed != null ? seedMove(s) : ""}<span class="sr">${s.seed != null ? `seeded ${ordinal(s.seed)}` : "no seed recorded"}</span></li>`).join("")}</ol></div></div>`;
}

/* Pointing at (or tabbing to) a team picks out its line; tapping a line holds it, for touch screens. */
const held = new WeakMap<Element, string>();
export function trace(sd: Element, id?: string) {
  sd.classList.toggle("dim", !!id);
  sd.querySelectorAll<HTMLElement | SVGElement>("[data-seed-team]").forEach((n) => n.classList.toggle("lit", n.dataset.seedTeam === id));
}
const hit = (e: Event) => (e.target as Element).closest?.<HTMLElement>(".sd [data-seed-team]");
for (const type of ["mouseover", "focusin"]) document.addEventListener(type, (e) => { const el = hit(e); if (el) trace(el.closest(".sd")!, el.dataset.seedTeam); });
for (const type of ["mouseout", "focusout"]) document.addEventListener(type, (e) => {
  const sd = (e.target as Element).closest?.(".sd");
  if (sd && !sd.contains((e as MouseEvent).relatedTarget as Node | null)) trace(sd, held.get(sd));
});
document.addEventListener("click", (e) => {
  const g = (e.target as Element).closest?.<SVGElement>(".sd svg [data-seed-team]");
  if (!g) return;
  const sd = g.closest(".sd")!, id = g.dataset.seedTeam!;
  if (held.get(sd) === id) { held.delete(sd); trace(sd); } else { held.set(sd, id); trace(sd, id); }
});
