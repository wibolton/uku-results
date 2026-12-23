import { tableToggle } from "./charts";
import { type Row, L, cap, db, esc, q, wordLike, wordMatch } from "./core";
/* A club's other names: nicknames ("Jedi" for Leeds University), former names, and, for a few clubs, the name its student side
   shared with a separate club. They say who a club is and help find it; tables and brackets keep to one name per team. */

/** Older data files have no name tables: add them empty, and gather each club's and team's searchable names. */
export function createNames() {
  db.run("CREATE TABLE IF NOT EXISTS club_names (club_id INTEGER, name TEXT, kind TEXT, other_club_id INTEGER)");
  db.run("CREATE TABLE IF NOT EXISTS entry_names (tournament_id INTEGER, team_id INTEGER, name TEXT, club_name TEXT)");
  db.run("CREATE TABLE IF NOT EXISTS sources (tournament_id INTEGER, n INTEGER, label TEXT, url TEXT)");
  db.run("CREATE INDEX IF NOT EXISTS ix_web_entry_names ON entry_names (tournament_id, team_id)");
  db.run("CREATE TEMP TABLE club_aka (club_id INTEGER PRIMARY KEY, names TEXT)");
  db.run("INSERT INTO club_aka SELECT club_id, GROUP_CONCAT(name, ' / ') FROM club_names GROUP BY club_id");
  db.run("CREATE TEMP TABLE team_listed (team_id INTEGER PRIMARY KEY, names TEXT)");
  db.run("INSERT INTO team_listed SELECT team_id, GROUP_CONCAT(name, ' / ') FROM (SELECT DISTINCT team_id, name FROM entry_names) GROUP BY team_id");
}
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0]);
const namesOf = (id) => q("SELECT n.name, n.kind, n.other_club_id other, c.name other_name FROM club_names n LEFT JOIN clubs c ON c.id = n.other_club_id WHERE n.club_id = ? ORDER BY n.rowid", [id]);
/** "Also known as ...", "Formerly ..." and any split with another club, each its own phrase. `linked` links the other club. */
function phrases(names, linked = false) {
  const of = (kind) => names.filter((n) => n.kind === kind), out: string[] = [];
  const nick = names.filter((n) => n.kind !== "former" && n.kind !== "student"), former = of("former"), student = of("student");
  if (nick.length) out.push(`Also known as ${list(nick.map((n) => esc(n.name)))}`);
  if (former.length) out.push(`Formerly ${list(former.map((n) => esc(n.name)))}`);
  if (student.length) out.push(`Played student events as ${list(student.map((n) => (linked && n.other ? L.club(n.other, n.name) : esc(n.name))))}`);
  return out;
}
/** The line under a club's title. */
export function otherNames(id) {
  const out = phrases(namesOf(id), true);
  const unis = q("SELECT DISTINCT c.id, c.name FROM club_names n JOIN clubs c ON c.id = n.club_id WHERE n.kind = 'student' AND n.other_club_id = ? ORDER BY c.name", [id]);
  if (unis.length) out.push(`Its student results count for ${list(unis.map((u) => L.club(u.id, u.name)))}`);
  return out.length ? `<p class="aka">${out.map((x) => `<span>${x}</span>`).join("")}</p>` : "";
}
/** The line under a team's title. The names are the club's, so say whose they are. */
export function clubOtherNames(id, club) {
  const names = namesOf(id), out = phrases(names, true).map((x) => x.replace(/^Also/, "is also").replace(/^Formerly/, "was formerly").replace(/^Played/, "played"));
  return out.length ? `<p class="aka">${out.map((x) => `<span>${esc(club)} ${x}</span>`).join("")}</p>` : "";
}
/** Why a club matched `text`: only the names that hold a typed word its own name doesn't. "" when its own name is enough. */
export function matchedNames(id, name, text) {
  const missing = text.split(/\s+/).filter((w) => w && !wordMatch(name, w));
  return missing.length ? phrases(namesOf(id).filter((n) => missing.some((w) => wordMatch(n.name, w)))).join(". ") : "";
}
const both = (a, b) => ({ sql: `(${a.sql} OR ${b.sql})`, params: [...a.params, ...b.params] });
/** Condition: the club's name and other names, read together, hold every word typed. Needs clubs as `c`. */
export const clubLike = (text) => wordLike("(c.name || ' ' || COALESCE((SELECT names FROM club_aka k WHERE k.club_id = c.id), ''))", text);

export function findClubs(text) {
  const w = clubLike(text);
  // an exact name first: "Hulltimate" is that club before it is Hull University's old student name
  return q(`SELECT c.id, c.name, c.club_type, (SELECT COUNT(*) FROM standings s JOIN teams x ON x.id = s.team_id WHERE x.club_id = c.id) n
      FROM clubs c WHERE ${w.sql} AND c.id IN (SELECT club_id FROM teams) ORDER BY LOWER(c.name) = LOWER(?) DESC, n DESC, c.name LIMIT 6`, [...w.params, text])
    .map((r): Row => ({ ...r, type: cap(r.club_type || "club"), why: matchedNames(r.id, r.name, text) }));
}
/** Teams by their own name, then by their club's other names ("Jedi 1" is Leeds 1), then as written on a sheet. */
export function findTeams(text) {
  const own = wordLike("tm.name", text), aka = wordLike("(tm.name || ' ' || COALESCE(k.names, ''))", text), listed = wordLike("l.names", text), any = both(aka, listed);
  return q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, tm.club_id, c.name club, ${own.sql} own, ${aka.sql} aka, (SELECT COUNT(*) FROM standings s WHERE s.team_id = tm.id) n
      FROM teams tm JOIN clubs c ON c.id = tm.club_id LEFT JOIN club_aka k ON k.club_id = tm.club_id LEFT JOIN team_listed l ON l.team_id = tm.id
      WHERE ${any.sql} ORDER BY own DESC, aka DESC, n DESC, tm.name LIMIT 6`, [...own.params, ...aka.params, ...any.params])
    .map((r): Row => ({ ...r, why: r.own ? "" : r.aka ? matchedNames(r.club_id, r.name, text) : listedAs(r.id, text) }));
}
function listedAs(id, text) {
  const w = wordLike("name", text), hit = q(`SELECT name FROM entry_names WHERE team_id = ? AND ${w.sql} GROUP BY name ORDER BY COUNT(*) DESC LIMIT 1`, [id, ...w.params])[0];
  return hit ? `Listed as ${esc(hit.name)}` : "";
}
/** How each team was entered at a tournament, where the sheet used one of its club's other names: {team id: html}. */
export function enteredAs(tournamentId) {
  const by: Record<string, string[]> = {};
  q("SELECT DISTINCT team_id, name FROM entry_names WHERE tournament_id = ? AND club_name IS NOT NULL ORDER BY name", [tournamentId]).forEach((r) => (by[r.team_id] ||= []).push(esc(r.name)));
  return Object.fromEntries(Object.entries(by).map(([id, n]) => [id, `<span class="t-sub as">Entered as ${list(n)}</span>`]));
}
/** For checking our sources: every other name a team has on the original sheets, and the events that used it. Closed, and last on the page. */
export function sheetNames(teamId) {
  const by = new Map<string, Row[]>();
  q("SELECT n.name, t.id, t.name event FROM entry_names n JOIN tournaments t ON t.id = n.tournament_id WHERE n.team_id = ? ORDER BY t.year DESC, t.name", [teamId])
    .forEach((r) => by.set(r.name, [...(by.get(r.name) || []), r]));
  if (!by.size) return "";
  const events = (rows: Row[]) => `<ul>${rows.map((r) => `<li><a href="#/tournament/${r.id}">${esc(r.event)}</a></li>`).join("")}</ul>`;
  const rows = [...by].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  return `<section class="sec sheet-names">${tableToggle(`<p class="note">Where a schedule used a different name from ours. Seeding codes are left out.</p><dl>${rows.map(([name, ev]) =>
    `<div><dt>${esc(name)}</dt><dd>${ev.length > 3 ? tableToggle(events(ev), `${ev.length} events`) : events(ev)}</dd></div>`).join("")}</dl>`, "Names on original schedules")}</section>`;
}
