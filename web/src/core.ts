import type { Database } from "sql.js";
import { CC } from "./charts";
import { DISC } from "./eggs";
import { tournaments } from "./pages/home";
import { series } from "./pages/series";
import { tournament } from "./pages/tournament";
import { seasons } from "./pages/seasons";
import { club, clubs, team } from "./pages/clubs";
import { stats } from "./pages/stats";
/* UK Ultimate Results — static site. Queries a read-only SQLite snapshot in the browser (sql.js). */

/** The open SQLite snapshot; set once at startup by router.ts via setDb(). */
export let db: Database;
export const setDb = (d: Database) => { db = d; };
/** A result row from q(): column name to value (SQLite gives numbers, strings or null). */
export type Row = Record<string, any>;
export const app = document.getElementById("app")!;

/* ---------- helpers ---------- */
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
export const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
export const fmt = (n) => (n == null ? "–" : Number(n).toLocaleString("en-GB"));
// every (tournament, team) pair that has games or a standing: a temp table made by createViews
export const ENTRIES = "entries";
export const pct = (n) => (n == null || isNaN(n) ? "–" : Math.round(n * 100) + "%");
export const label = (v) => (v ? cap(v) : "");
export const join2 = (arr) => arr.filter(Boolean).join(" · ");
export const gd = (n) => (n == null ? "–" : `<span class="${n > 0 ? "pos" : n < 0 ? "neg" : ""}">${n > 0 ? "+" : n < 0 ? "\u2212" : ""}${fmt(Math.abs(n))}</span>`);
export const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;
export const nonSenior = (a) => (a && a !== "senior" ? (a === a.toUpperCase() ? a : cap(a)) : "");

export function q(sql: string, params: any[] = []): Row[] {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: any[] = [];
  while (stmt.step()) rows.push(stmt.getAsObject() as Row);
  stmt.free();
  return rows;
}
export const one = (sql: string, p?: any[]): Row => q(sql, p)[0] || {};

/* ---------- chart glue (helpers live in charts.js) ---------- */
let SEASONS_ASC;
export const allSeasons = () => (SEASONS_ASC ||= q("SELECT season, MIN(year) y FROM tournaments WHERE season IS NOT NULL GROUP BY season ORDER BY y, season").map((r) => r.season));
/* Every season from the earliest to the latest in `list`, so seasons with no data show as gaps. */
export const seasonSpan = (list) => {
  const a = allSeasons(), idx = list.map((s) => a.indexOf(s)).filter((i) => i >= 0);
  return idx.length ? a.slice(Math.min(...idx), Math.max(...idx) + 1) : [];
};
export const shortSeason = (s) => (s && s.length === 7 ? s.slice(2) : s);
export const ordinal = (n) => n + (["th", "st", "nd", "rd"][(n % 100 >> 3) ^ 1 && n % 10 < 4 ? n % 10 : 0]);
export const gKey = (g) => (g === "men" ? "open" : g || "other");
export const SECTION_COLOURS = [["Open / Men", CC.open], ["Women", CC.women], ["Mixed", CC.mixed]];

/* Division class for a gender, used by every tag, marker and header stripe ("men" shares Open's colour). */
export const divClass = (g) => (g === "women" ? "d-women" : g === "mixed" ? "d-mixed" : g === "open" || g === "men" ? "d-open" : "");
/* Section tag after a team name: gender, plus age group when not senior (e.g. "Open · U14"), with a slash in the division colour. */
export const sect = (g, a) => { const t = [g ? cap(g) : "", nonSenior(a)].filter(Boolean).join(" · "); return t ? ` <span class="sect ${divClass(g)}">${esc(t)}</span>` : ""; };
/* Tournament names end with (or contain) their season. Where the season is already shown beside the name, drop it. */
export const bareName = (name, season) => (season ? String(name).replace(season, "").replace(/\s+,/g, ",").replace(/\s{2,}/g, " ").trim() : name);
/* Keep "Div 2", "Tour 1" and "Pool A" on one line. */
export const noSplit = (s) => String(s).replace(/\b(Div|Tour|Pool) (?=\w{1,2}\b)/g, "$1\u00a0");
export const L = {
  t: (id, name, season?) => `<a href="#/tournament/${id}"${season ? ` title="${esc(name)}"` : ""}>${esc(noSplit(bareName(name, season)))}</a>`,
  club: (id, name) => `<a href="#/club/${id}">${esc(name)}</a>`,
  team: (club_id, name, g?, a?) => (club_id ? `<a href="#/club/${club_id}">${esc(name)}</a>` : esc(name)) + sect(g, a),
  teamPage: (id, name, g?, a?) => (id ? `<a href="#/team/${id}">${esc(name)}</a>` : esc(name)) + sect(g, a),
  season: (s) => (s ? `<a href="#/season/${encodeURIComponent(s)}">${esc(s)}</a>` : "–"),
};

/* Finishing place as a slanted medal chip (1st to 3rd) or plain text. */
export const place = (rank) => (rank ? `<span class="place${rank <= 3 ? " p" + rank : ""}">${ordinal(rank)}</span>` : '<span class="dim">–</span>');
/* Thin bar with won / drawn / lost parts. `sides` colours it as two teams (navy v lime) rather than won v lost. */
export const recordBar = ({ w = 0, d = 0, l = 0 }, { max = 0, sides = false } = {}) => {
  const n = w + d + l, seg = (k, c) => (k > 0 ? `<i class="${c}" style="flex:${k}"></i>` : "");
  return `<span class="rbar${sides ? " sides" : ""}" style="width:${max ? (n / max) * 100 : 100}%" aria-hidden="true">${seg(w, "w")}${seg(d, "d")}${seg(l, "l")}</span>`;
};
export const recordText = ({ w = 0, d = 0, l = 0 }) => (d ? `${w}–${d}–${l}` : `${w || 0}–${l || 0}`);
/* Empty or not-found message with a way out: links = [[text, href], ...]. */
export const emptyState = (text, links: string[][] = []) => `<div class="empty"><p>${text}</p>${links.length ? `<p class="empty-links">${links.map(([t, h]) => `<a href="${h}">${esc(t)}</a>`).join("")}</p>` : ""}</div>`;
export const clearHref = () => "#/" + parseHash().parts.map(encodeURIComponent).join("/") + "?clear=1";
export const noMatches = (what) => emptyState(`No ${what} match these filters.`, [["Clear filters", clearHref()]]);
export const notFound = (what) => {
  app.innerHTML = `<div class="pagehead"><h1>Turnover</h1><button type="button" class="turnover" aria-label="Throw it: play a game">${DISC}<span>Throw it?</span></button></div><div class="discgame"></div>` + emptyState(`${esc(what)} not found. The link may be old or mistyped. Try searching, or start from one of these.`, [["Tournaments", "#/series"], ["Clubs", "#/clubs"], ["Home", "#/"]]);
  const disc = app.querySelector<HTMLButtonElement>(".turnover")!;
  disc.addEventListener("click", () => import("./game/game").then(({ startGame }) => { disc.hidden = true; startGame(app.querySelector<HTMLElement>(".discgame")!); }), { once: true });
};

/* Text search matches from the start of a word, so "men" finds Men / Men's but not Women. */
const WORD_PREFIX = (t) => [`${t}%`, `% ${t}%`, `%-${t}%`, `%(${t}%`, `%/${t}%`];
/* Every word typed must match, in any order ("nationals mixed 2024"). */
export const wordLike = (col, text) => {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return { sql: "1", params: [] };  // only spaces typed: everything matches
  return { sql: "(" + words.map((t) => "(" + WORD_PREFIX(t).map(() => `${col} LIKE ?`).join(" OR ") + ")").join(" AND ") + ")", params: words.flatMap(WORD_PREFIX) };
};
export const wordMatch = (text, t) => { const e = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return new RegExp(`(^|[^\\p{L}\\p{N}])${e}`, "iu").test(text); };

/* A hand-typed or cut-off address can hold a broken "%" escape: keep that part as written, so it reads as not found. */
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
export function parseHash() {
  const [path, qs] = (location.hash.slice(1) || "/").split("?");
  return { parts: path.split("/").filter(Boolean).map(decode), query: legacyDivision(Object.fromEntries(new URLSearchParams(qs || ""))) };
}
/* Old links used separate ?category= and ?age= filters; they are now one ?div= (Division) filter. */
function legacyDivision(query: Record<string, any>): Record<string, any> {
  if (!("category" in query) && !("age" in query)) return query;
  const { category, age, ...rest } = query;
  const map: Record<string, string> = { club: "club,masters", university: "university", junior: "U14,U17,U20", senior: "club,university" };
  const vals = (age || category || "").split(",").flatMap((v) => (age ? (map[v] ? map[v].split(",") : [v]) : (map[v] || v).split(","))).filter(Boolean);
  if (vals.length && !rest.div) rest.div = [...new Set(vals)].join(",");
  return rest;
}
/* Surface / division / gender filters stick as you move between pages; "Clear filters" wipes them. */
export const STICKY = ["pitch", "div", "gender"];
export const FILTER_PAGES = ["", "tournaments", "season", "seasons", "clubs", "stats", "fun"];
export const loadSticky = () => { try { return legacyDivision(JSON.parse(localStorage.getItem("uku-filters") || "{}")); } catch { return {}; } };
export const saveSticky = (query) => { try { localStorage.setItem("uku-filters", JSON.stringify(Object.fromEntries(STICKY.filter((k) => query[k]).map((k) => [k, query[k]])))); } catch {} };
export let userSet = false;
export const setUserSet = (v: boolean) => { userSet = v; };
export function setQuery(key, value) {
  const { parts, query } = parseHash();
  for (const k of key.split(",")) { if (value) query[k] = value; else delete query[k]; }
  saveSticky(query); userSet = true;
  const qs = new URLSearchParams(query).toString();
  location.hash = "/" + parts.map(encodeURIComponent).join("/") + (qs ? "?" + qs : "");
}

/* Full-bleed navy page header. crumbs: [[text, href], ...]; aside: the page's headline facts, shown on the right on wide screens;
   div: gender, which colours the stripe under the header. */
export function head({ crumbs = [], title, meta = "", aside = "", div = "", foot = "" }: { crumbs?: string[][]; title: string; meta?: string; aside?: string; div?: string; foot?: string }) {
  return `<div class="head ${divClass(div)}"><div class="head-in"><div class="head-main">${crumbs.length ? `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map(([t, h]) => (h ? `<a href="${h}">${esc(t)}</a>` : `<span>${esc(t)}</span>`)).join('<i aria-hidden="true"></i>')}</nav>` : ""}
    <h1>${title}</h1>${meta ? `<div class="meta">${meta}</div>` : ""}</div>${aside ? `<div class="head-aside">${aside}</div>` : ""}</div>${foot}</div>`;
}
export const metaList = (arr) => arr.filter(Boolean).map((x) => `<span>${x}</span>`).join("");
/* Big number + label pairs: [[value, label], ...]. */
export const figures = (list, cls = "") => `<div class="figures ${cls}">${list.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join("")}</div>`;
/* Jump links to the sections of a long page: [[section id, text], ...]. */
export const jumpNav = (list) => { const l = list.filter(Boolean); return l.length > 1 ? `<nav class="jump" aria-label="On this page">${l.map(([id, t]) => `<button type="button" data-jump="${id}">${t}</button>`).join("")}</nav>` : ""; };
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest?.<HTMLElement>("[data-jump]"), el = b && document.getElementById(b.dataset.jump!);
  if (!el) return;
  el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  el.tabIndex = -1; el.focus({ preventScroll: true });
});

/* Where corrections go: the site's GitHub repository. */
export const REPORT_URL = "https://github.com/wibolton/uku-results/issues/new?labels=correction&title=Correction%3A+";
