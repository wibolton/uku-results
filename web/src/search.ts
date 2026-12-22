import { allSeasons, app, bareName, cap, db, esc, label, q, sect, wordLike, wordMatch } from "./core";
import { tournaments } from "./pages/home";
import { allSeries, seasonsIn, seriesHref } from "./pages/series";
import { tournament } from "./pages/tournament";
import { seasons } from "./pages/seasons";
import { club, clubs, team } from "./pages/clubs";
/* Search across seasons, clubs, teams and tournaments: the home page box and the finder opened from the masthead (or "/"). */

const RECENT_KEY = "uku-recent";
const loadRecent = () => { try { const r = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); return Array.isArray(r) ? r : []; } catch { return []; } };
/* Remember the last few clubs, teams and tournaments opened, offered when the finder is empty. Kept on this device only. */
export function noteRecent(parts) {
  const kind = { club: "Club", team: "Team", tournament: "Tournament", series: "Every year" }[parts[0]], h = app.querySelector<HTMLElement>("h1");
  if (!kind || !parts[1] || !h || app.querySelector<HTMLElement>(".empty-links")) return;
  const href = `#/${parts[0]}/${parts[1]}`;
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([{ href, name: h.textContent.trim(), kind }, ...loadRecent().filter((r) => r.href !== href)].slice(0, 6))); } catch {}
}

export const hit = (href, name, note) => `<a href="${esc(href)}"><span>${name}</span><small>${note}</small></a>`;
const hitGroup = (title, items) => (items.length ? `<div class="hits" role="group" aria-label="${title}"><h3>${title}</h3>${items.join("")}</div>` : "");
function searchHtml(text) {
  const c = wordLike("c.name", text), t = wordLike("t.name", text), tm = wordLike("tm.name", text);
  const seasons = allSeasons().filter((s) => /^\d{4}/.test(text) && s.startsWith(text)).reverse().slice(0, 3);
  const clubs = q(`SELECT c.id, c.name, c.club_type, (SELECT COUNT(*) FROM standings s JOIN teams x ON x.id = s.team_id WHERE x.club_id = c.id) n
      FROM clubs c WHERE ${c.sql} AND c.id IN (SELECT club_id FROM teams) ORDER BY n DESC, c.name LIMIT 6`, c.params);
  const teams = q(`SELECT tm.id, tm.name, tm.gender, tm.age_category, (SELECT COUNT(*) FROM standings s WHERE s.team_id = tm.id) n
      FROM teams tm WHERE ${tm.sql} ORDER BY n DESC, tm.name LIMIT 6`, tm.params);
  const ts = q(`SELECT t.id, t.name, t.season FROM tournaments t WHERE ${t.sql} ORDER BY t.year DESC, t.name LIMIT 8`, t.params);
  const words = text.split(/\s+/).filter(Boolean);
  const events = [...allSeries().values()].map((s) => ({ s, n: seasonsIn(s).length })).filter(({ s, n }) => n > 1 && words.every((w) => wordMatch(s.name, w))).sort((a, b) => b.n - a.n).slice(0, 4);
  return hitGroup("Seasons", seasons.map((s) => hit(`#/season/${s}`, esc(s), "Season")))
    + hitGroup("Clubs", clubs.map((r) => hit(`#/club/${r.id}`, esc(r.name), esc(cap(r.club_type || "club")))))
    + hitGroup("Teams", teams.map((r) => hit(`#/team/${r.id}`, esc(r.name), sect(r.gender, r.age_category))))
    + hitGroup("Every year’s winners", events.map(({ s, n }) => hit(seriesHref(s), esc(s.name), `${n} seasons`)))
    + hitGroup("Tournaments", ts.map((r) => hit(`#/tournament/${r.id}`, esc(bareName(r.name, r.season)), esc(r.season || ""))))
    || `<p class="no-hits">Nothing matches “${esc(text)}”. Try fewer words, or just the start of the name.</p>`;
}
/* Wire a search input to a results box. Arrow keys move through the results; Escape clears. `idle` is shown when nothing is typed. */
export function bindSearch(input: HTMLInputElement, box: HTMLElement, idle = () => "") {
  const show = () => {
    const t = input.value.trim();
    box.innerHTML = t.length < 2 ? idle() : searchHtml(t);
    box.hidden = !box.innerHTML;
  };
  input.addEventListener("input", show);
  input.addEventListener("focus", show);
  input.closest<HTMLElement>(".searchbox")!.addEventListener("keydown", (e) => {
    const links = [...box.querySelectorAll<HTMLElement>("a")], i = links.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" && links.length) { e.preventDefault(); links[Math.min(i + 1, links.length - 1)].focus(); }
    else if (e.key === "ArrowUp" && i >= 0) { e.preventDefault(); (links[i - 1] || input).focus(); }
    else if (e.key === "Enter" && e.target === input && links.length) { e.preventDefault(); links[0].click(); }
    else if (e.key === "Escape" && input.value) { e.preventDefault(); e.stopPropagation(); input.value = ""; show(); input.focus(); }
  });
  show();
}

/* The finder: a dialog built the first time it is opened. */
let finder: HTMLDialogElement | undefined;
function openFinder() {
  if (!db) return;
  if (!finder) {
    finder = document.createElement("dialog");
    finder.id = "finder"; finder.setAttribute("aria-label", "Search");
    finder.innerHTML = `<div class="searchbox"><div class="finder-bar"><input type="search" placeholder="Club, team or tournament" aria-label="Search clubs, teams, tournaments and seasons" autocomplete="off" enterkeyhint="go"><button type="button" class="finder-close">Close</button></div><div class="results"></div></div>`;
    document.body.appendChild(finder);
    finder.querySelector<HTMLElement>(".finder-close")!.addEventListener("click", () => finder!.close());
    finder.addEventListener("click", (e) => { if (e.target === finder || (e.target as HTMLElement).closest(".results a")) finder!.close(); });
    bindSearch(finder.querySelector<HTMLInputElement>("input")!, finder.querySelector<HTMLElement>(".results")!, () => hitGroup("Recently viewed", loadRecent().map((r) => hit(r.href, esc(r.name), esc(r.kind))))
      || '<p class="no-hits">Start typing a name. Teams count too, such as “Leeds 1”.</p>');
  }
  const input = finder.querySelector<HTMLInputElement>("input")!;
  input.value = "";
  if (!finder.open) finder.showModal();
  input.dispatchEvent(new Event("input")); input.focus();
}
document.querySelectorAll<HTMLElement>("[data-finder]").forEach((b) => b.addEventListener("click", openFinder));
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.<HTMLElement>("input, select, textarea, dialog")) return;
  e.preventDefault(); openFinder();
});
