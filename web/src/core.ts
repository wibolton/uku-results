import { CC, legendHtml } from "./charts";
/* UK Ultimate Results — static site. Queries a read-only SQLite snapshot in the browser (sql.js). */
"use strict";

import type { Database } from "sql.js";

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
// every (tournament, team) pair that has games or a standing (older events are standings-only)
export const ENTRIES = "(SELECT tournament_id, team_id FROM results UNION SELECT tournament_id, team_id FROM standings)";
export const pct = (n) => (n == null || isNaN(n) ? "–" : Math.round(n * 100) + "%");
export const label = (v) => (v ? cap(v) : "");
export const join2 = (arr) => arr.filter(Boolean).join(" · ");
export const gd = (n) => (n == null ? "–" : `<span class="${n > 0 ? "w" : n < 0 ? "l" : ""}">${n > 0 ? "+" : ""}${n}</span>`);
export const nonSenior = (a) => (a && a !== "senior" ? (a === a.toUpperCase() ? a : cap(a)) : "");

export function q(sql: string, params: any[] = []): Row[] {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: Row[] = [];
  while (stmt.step()) rows.push(stmt.getAsObject() as Row);
  stmt.free();
  return rows;
}
export const one = (sql: string, p?: any[]): Row => q(sql, p)[0] || {};

/* ---------- chart glue (helpers live in charts.js) ---------- */
let SEASONS_ASC;
const allSeasons = () => (SEASONS_ASC ||= q("SELECT season, MIN(year) y FROM tournaments WHERE season IS NOT NULL GROUP BY season ORDER BY y, season").map((r) => r.season));
/* Every season from the earliest to the latest in `list`, so seasons with no data show as gaps. */
export const seasonSpan = (list) => {
  const a = allSeasons(), idx = list.map((s) => a.indexOf(s)).filter((i) => i >= 0);
  return idx.length ? a.slice(Math.min(...idx), Math.max(...idx) + 1) : [];
};
export const shortSeason = (s) => (s && s.length === 7 ? s.slice(2) : s);
export const ordinal = (n) => n + (["th", "st", "nd", "rd"][(n % 100 >> 3) ^ 1 && n % 10 < 4 ? n % 10 : 0]);
const gKey = (g) => (g === "men" ? "open" : g || "other");
export const SECTION_COLOURS = [["Open / Men", CC.open], ["Women", CC.women], ["Mixed", CC.mixed]];
export const medalLegend = legendHtml([["1st", CC.gold], ["2nd", CC.silver], ["3rd", CC.bronze]]);

/* Section tag shown after every team name: gender, plus age group when not senior (e.g. "Open · U14"). */
export const sect = (g, a) => { const t = [g ? (g === "open" ? "Open" : cap(g)) : "", a && a !== "senior" ? (a === a.toUpperCase() ? a : cap(a)) : ""].filter(Boolean).join(" · "); return t ? ` <span class="sect">${esc(t)}</span>` : ""; };
export const L = {
  t: (id, name) => `<a href="#/tournament/${id}">${esc(name)}</a>`,
  club: (id, name) => `<a href="#/club/${id}">${esc(name)}</a>`,
  team: (club_id, name, g?, a?) => (club_id ? `<a href="#/club/${club_id}">${esc(name)}</a>` : esc(name)) + sect(g, a),
  teamPage: (id, name, g?, a?) => (id ? `<a href="#/team/${id}">${esc(name)}</a>` : esc(name)) + sect(g, a),
  season: (s) => (s ? `<a href="#/season/${encodeURIComponent(s)}">${esc(s)}</a>` : "–"),
};

/* Text search matches from the start of a word, so "men" finds Men / Men's but not Women. */
const WORD_PREFIX = (t) => [`${t}%`, `% ${t}%`, `%-${t}%`, `%(${t}%`, `%/${t}%`];
export const wordLike = (col, t) => ({ sql: "(" + WORD_PREFIX(t).map(() => `${col} LIKE ?`).join(" OR ") + ")", params: WORD_PREFIX(t) });
export const wordMatch = (text, t) => { const e = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return new RegExp(`(^|[^\\p{L}\\p{N}])${e}`, "iu").test(text); };

export function parseHash() {
  const [path, qs] = (location.hash.slice(1) || "/").split("?");
  return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), query: legacyDivision(Object.fromEntries(new URLSearchParams(qs || ""))) };
}
/* Old links used separate ?category= and ?age= filters; they are now one ?div= (Division) filter. */
function legacyDivision(query: Record<string, any>) {
  if (!("category" in query) && !("age" in query)) return query;
  const { category, age, ...rest } = query;
  const map: Record<string, string> = { club: "club,masters", university: "university", junior: "U14,U17,U20", senior: "club,university" };
  const vals = (age || category || "").split(",").flatMap((v: string) => (age ? (map[v] ? map[v].split(",") : [v]) : (map[v] || v).split(","))).filter(Boolean);
  if (vals.length && !rest.div) rest.div = [...new Set(vals)].join(",");
  return rest;
}
/* Surface / division / gender filters stick as you move between pages; "Clear filters" wipes them. */
export const STICKY = ["pitch", "div", "gender"];
export const FILTER_PAGES = ["", "tournaments", "season", "seasons", "clubs", "stats"];
export const loadSticky = () => { try { return legacyDivision(JSON.parse(localStorage.getItem("uku-filters") || "{}")); } catch { return {}; } };
export const saveSticky = (query) => { try { localStorage.setItem("uku-filters", JSON.stringify(Object.fromEntries(STICKY.filter((k) => query[k]).map((k) => [k, query[k]])))); } catch {} };
export let userSet = false;
export const setUserSet = (v: boolean) => { userSet = v; };
export function setQuery(key, value) {
  const { parts, query } = parseHash();
  if (value) query[key] = value; else delete query[key];
  saveSticky(query); userSet = true;
  const qs = new URLSearchParams(query).toString();
  location.hash = "/" + parts.map(encodeURIComponent).join("/") + (qs ? "?" + qs : "");
}

/* Full-bleed navy page header. */
export function head(kicker, title, meta = "", extra = "") {
  return `<div class="head"><div class="head-in">${kicker ? `<span class="kicker">${esc(kicker)}</span>` : ""}<h1>${title}</h1>${meta ? `<div class="meta">${meta}</div>` : ""}${extra}</div></div>`;
}
const slash = '<i>/</i>';
export const join = (arr) => arr.filter(Boolean).join(slash);

/* Where corrections go: the site's GitHub repository. */
export const REPORT_URL = "https://github.com/wibolton/uku-results/issues/new?labels=correction&title=Correction%3A+";
