// Browser smoke tests for the static site. Run from the repo root:  npm test
//
//   SITE_DIR=<dir>      built site to test (default: dist; `npm test` builds it first)
//   BASELINE_DIR=<dir>  also render every route there and require identical page text,
//                       e.g. BASELINE_DIR=<other built or static copy of the site> npm test
//   BROWSER=<channel|path>  chrome (default), msedge, or a path to an executable
//
// Uses playwright-core with an already-installed Chrome/Edge, so there is no browser download.
"use strict";
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const initSqlJs = require("sql.js");

const SITE_DIR = path.resolve(process.env.SITE_DIR || path.join(__dirname, "..", "dist"));
const BASELINE_DIR = process.env.BASELINE_DIR && path.resolve(process.env.BASELINE_DIR);
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".db": "application/octet-stream", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain", ".xml": "application/xml" };

function serve(dir, files = {}) {  // files: path -> contents served in place of what is on disk
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (files[rel]) { res.writeHead(200, { "Content-Type": MIME[path.extname(rel)] }); return res.end(files[rel]); }
    const file = path.join(dir, rel === "/" ? "index.html" : rel);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

let browser, main, base;
before(async () => {
  main = await serve(SITE_DIR);
  if (BASELINE_DIR) base = await serve(BASELINE_DIR);
  const b = process.env.BROWSER || "chrome";
  browser = await chromium.launch(/[\\/]/.test(b) ? { executablePath: b } : { channel: b });
});
after(async () => { await browser?.close(); main?.server.close(); base?.server.close(); });

/** One row from the site's own data file, for picking real ids to visit. */
let data;
async function openData(sql) {
  data ||= new (await initSqlJs()).Database(fs.readFileSync(path.join(SITE_DIR, "data", "uku-web.db")));
  const st = data.prepare(sql); st.step();
  const row = st.getAsObject(); st.free();
  return row;
}

/** Open a fresh page that records console errors, page errors and failed requests. */
async function open(url) {
  const page = await (await browser.newContext()).newPage();
  page.problems = [];
  page.on("pageerror", (e) => page.problems.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") page.problems.push("console: " + m.text()); });
  page.on("response", (r) => { if (r.status() >= 400 && !/gc\.zgo\.at|goatcounter/.test(r.url())) page.problems.push(`${r.status()} ${r.url()}`); });
  await page.route(/gc\.zgo\.at|goatcounter/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));  // analytics: keep tests offline and uncounted
  await page.goto(url);
  await page.waitForSelector("#app h1, #app .empty", { timeout: 20000 });
  return page;
}

/** Navigate by hash and wait until the router has rendered something other than the previous page. */
async function go(page, hash) {
  const before = await page.locator("#app").innerHTML();
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction((prev) => { const a = document.getElementById("app"); return a.innerHTML !== prev && !a.querySelector(".loading"); }, before, { timeout: 15000 }).catch(() => {});
  await page.waitForSelector("#app h1, #app .empty", { timeout: 10000 });
}
const text = (page) => page.locator("#app").innerText();
const href = (page, sel) => page.locator(`#app ${sel}`).first().getAttribute("href");

/** Walk every page type, returning {route: pageText}. Discovers real ids from the live links. */
async function crawl(url) {
  const page = await open(url);
  const out = { problems: page.problems };
  const grab = async (name, hash) => { await go(page, hash); out[name] = { hash, h1: await page.locator("#app h1").first().innerText(), text: await text(page) }; };
  await grab("home", "#/");
  await grab("tournaments", "#/tournaments");
  const t = await href(page, 'a[href^="#/tournament/"]');
  await grab("tournament", t);
  await grab("seasons", "#/seasons");
  await grab("season", "#/season/2024-25");
  await grab("clubs", "#/clubs");
  const c = await href(page, 'a[href^="#/club/"]');
  await grab("club", c);
  const tm = await href(page, 'a[href^="#/team/"]');
  await grab("team", tm);
  const h = await href(page, 'a[href^="#/h2h/"]');
  if (h) await grab("h2h", h);
  await grab("stats", "#/stats");
  await grab("about", "#/about");
  out.page = page;
  return out;
}

test("every page renders without errors", async () => {
  const r = await crawl(main.url);
  assert.deepEqual(r.problems, [], "console/page errors or failed requests");
  for (const k of ["home", "tournaments", "tournament", "seasons", "season", "clubs", "club", "team", "h2h", "stats", "about"]) {
    assert.ok(r[k], `${k} page was not reached`);
    assert.ok(r[k].h1.length > 0, `${k} has no heading`);
    assert.ok(r[k].text.length > 200, `${k} looks empty (${r[k].text.length} chars)`);
    assert.ok(!/undefined|NaN|\[object/.test(r[k].text), `${k} shows undefined/NaN/[object]`);
  }
  await r.page.close();
});

test("home shows plausible totals", async () => {
  const page = await open(main.url);
  const t = await text(page);
  const num = (label) => +(t.match(new RegExp(`([\\d,]+)\\s*\\n?\\s*${label}`, "i"))?.[1] || "0").replace(/,/g, "");
  assert.ok(num("Tournaments") > 500, "tournaments count");
  assert.ok(num("Games") > 20000, "games count");
  assert.ok(num("Clubs") > 500, "clubs count");
  assert.deepEqual(page.problems, []);
});

test("search on the home page returns clubs", async () => {
  const page = await open(main.url);
  await page.fill('input[type="search"]', "bristol");
  await page.waitForSelector('#app a[href^="#/club/"]', { timeout: 5000 });
  assert.ok(await page.locator('#app a[href^="#/club/"]').count() > 0);
  assert.deepEqual(page.problems, []);
});

test("a tournament page draws a bracket and standings", async () => {
  const page = await open(main.url);
  // find a tournament that has a knockout bracket
  const hrefs = await (async () => { await go(page, "#/tournaments"); return page.locator('#app a[href^="#/tournament/"]').evaluateAll((a) => a.slice(0, 40).map((x) => x.getAttribute("href"))); })();
  let found = false;
  for (const h of hrefs) { await go(page, h); if (await page.locator(".kb svg").count()) { found = true; break; } }
  assert.ok(found, "no bracket drawn on the first 40 tournaments");
  assert.ok(await page.locator("table").count() > 0, "no table on the tournament page");
  // the Bracket/List toggle uses inline onclick handlers, which need setKbView to be a global
  const kb = page.locator(".kb").first();
  await kb.locator(".kb-tools button", { hasText: "List" }).click();
  assert.equal(await kb.getAttribute("data-view"), "list");
  await kb.locator(".kb-tools button", { hasText: "Bracket" }).click();
  assert.equal(await kb.getAttribute("data-view"), "bracket");
  assert.deepEqual(page.problems, []);
});

test("a play-off for 2nd place doesn't hide the final", async () => {
  // events whose games include 1st v 3rd, then 2nd v 3rd: the final was followed by a play-off for 2nd
  const { ids } = await openData(`SELECT group_concat(DISTINCT f.tournament_id) ids FROM games f JOIN games p ON p.tournament_id = f.tournament_id
    JOIN standings a ON a.tournament_id = f.tournament_id AND a.rank = 1 JOIN standings b ON b.tournament_id = f.tournament_id AND b.rank = 2 JOIN standings c ON c.tournament_id = f.tournament_id AND c.rank = 3
    WHERE f.game_code = '1v2' AND p.game_code LIKE '%2v3]' AND f.stage = 'bracket' AND p.stage = 'bracket'
      AND a.team_id IN (f.home_team_id, f.away_team_id) AND c.team_id IN (f.home_team_id, f.away_team_id)
      AND b.team_id IN (p.home_team_id, p.away_team_id) AND c.team_id IN (p.home_team_id, p.away_team_id)`);
  if (!ids) return;  // none in this data
  const page = await open(main.url);
  for (const id of String(ids).split(",").slice(0, 5)) {
    await go(page, `#/tournament/${id}`);
    const heads = await page.locator(".bk-round").allTextContents();
    assert.deepEqual(heads.slice(-2), ["Final", "Play-offs"], `event ${id}`);
    assert.equal(await page.locator(".bk-champ").count(), 1, `no champion box on event ${id}`);
  }
  assert.deepEqual(page.problems, []);
});

test("a tournament page links every source of its results", async () => {
  const has = await openData("SELECT COUNT(*) n FROM sqlite_master WHERE name = 'sources'");
  if (!has.n) return;  // data file from before the sources table
  const { id, n } = await openData("SELECT tournament_id id, COUNT(*) n FROM sources GROUP BY tournament_id ORDER BY n DESC, id LIMIT 1");
  const page = await open(main.url + `#/tournament/${id}`);
  assert.ok(n > 1);
  assert.equal(await page.locator('.meta a[target="_blank"]').count(), n);
  assert.deepEqual(page.problems, []);
});

test("a final followed by several play-offs is still drawn as the final", async () => {
  // triple elimination: 1v2 is played, then games for 2nd and 3rd follow (event 780 is one)
  const { id } = await openData(`SELECT f.tournament_id id FROM games f JOIN games p ON p.tournament_id = f.tournament_id AND p.game_code = '3v4' AND p.id > f.id
    JOIN games q ON q.tournament_id = f.tournament_id AND q.game_code = '2v3' AND q.id > p.id WHERE f.game_code = '1v2' AND f.stage = 'bracket' AND f.tournament_id = 780`);
  if (!id) return;  // not in this data
  const page = await open(main.url + `#/tournament/${id}`);
  const heads = await page.locator(".bk-round").allTextContents();
  assert.deepEqual(heads, ["Quarter-finals", "Semi-finals", "Final", "Play-offs", "Play-offs"]);
  assert.equal(await page.locator(".bk-champ").count(), 1);
  assert.ok(await page.locator(".bk-line.lost").count(), "no dotted line out of the final");
  assert.deepEqual(page.problems, []);
});

test("bracket teams are numbered by the position they play from", async () => {
  // event 780: Manchester (1) beats Newcastle (4), then meets Durham as 1 v 2
  const { id } = await openData("SELECT id FROM tournaments WHERE id = 780");
  if (!id) return;  // not in this data
  const page = await open(main.url + `#/tournament/${id}`);
  const final = await page.locator(".bk-game:has(.bk-box.final) .bk-seed").allTextContents();
  assert.deepEqual(final, ["1", "2"]);
  assert.deepEqual(page.problems, []);
});

test("a rematch in a knockout stage is listed both times", async () => {
  // the same two teams meeting twice under one game code are two games, not a duplicate
  const g = await openData(`SELECT tournament_id id FROM games WHERE stage = 'bracket' AND home_team_id IS NOT NULL AND away_team_id IS NOT NULL
    GROUP BY tournament_id, game_code, home_team_id, away_team_id HAVING COUNT(*) > 1 LIMIT 1`);
  if (!g.id) return;  // none in this data
  const { n } = await openData(`SELECT COUNT(*) n FROM games WHERE tournament_id = ${g.id} AND stage = 'bracket'`);
  const page = await open(main.url + `#/tournament/${g.id}`);
  assert.equal(await page.locator("#s-bracket .games tbody tr").count(), n);
  assert.deepEqual(page.problems, []);
});

test("tables sort when a header is clicked", async () => {
  const page = await open(main.url);
  await go(page, "#/season/2024-25");
  const th = page.locator("#app table thead th.sortable:visible").first();
  await th.waitFor();  // sorting is attached after render
  const table = th.locator("xpath=ancestor::table");
  const names = () => table.locator("tbody tr :is(td,th):first-child").allInnerTexts();
  await th.click();
  await page.waitForFunction(() => document.querySelector("#app table thead th[data-dir]"));
  const one = await names(), dirOne = await th.getAttribute("data-dir");
  await th.click();
  await page.waitForFunction((d) => document.querySelector("#app table thead th[data-dir]").dataset.dir !== d, dirOne);
  const two = await names();
  assert.notDeepEqual(two, one, "order did not change between ascending and descending");
  assert.deepEqual(page.problems, []);
});

test("every column of the season club table sorts", async () => {
  const page = await open(main.url);
  await go(page, "#/season/2024-25");
  const heads = page.locator("#s-table table.rows thead th a");
  const n = await heads.count();
  assert.ok(n >= 10, `expected a sortable header per column, found ${n}`);
  for (let i = 0; i < n; i++) {
    const a = heads.nth(i);
    const label = (await a.innerText()).trim();
    if (label === "#") continue;  // the rank column goes back to the default order
    await a.click();
    await page.waitForFunction((t) => document.querySelector("#s-table table.rows thead th.sorted")?.textContent.trim() === t, label, { timeout: 5000 });
    const th = page.locator("#s-table table.rows thead th.sorted");
    assert.ok(await th.getAttribute("aria-sort"), `${label} has no aria-sort after a click`);
  }
  // Club name sorts A to Z on the first click.
  await page.locator("#s-table table.rows thead th a", { hasText: /^Club$/ }).click();
  await page.waitForFunction(() => document.querySelector("#s-table table.rows thead th.sorted")?.textContent.trim() === "Club");
  const names = await page.locator("#s-table table.rows tbody tr td.main").allInnerTexts();
  const sorted = [...names].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: "base" }));
  assert.deepEqual(names.slice(0, 5), sorted.slice(0, 5));
  assert.deepEqual(page.problems, []);
});

test("one Division filter replaces competition + team age, and old links still work", async () => {
  const page = await open(main.url);
  await go(page, "#/tournaments");
  const labels = (await page.locator("#app .filters label").allInnerTexts()).map((l) => l.toLowerCase());
  assert.ok(labels.includes("division"), "no Division filter");
  assert.ok(!labels.includes("competition") && !labels.includes("team age"), "old filters still shown");
  const count = async () => Number((await page.locator("#app .sub").first().innerText()).replace(/,/g, "").match(/\d+/)[0]);
  const all = await count();
  await go(page, "#/tournaments?div=U14,U17,U20");
  const junior = await count();
  assert.ok(junior > 0 && junior < all);
  await go(page, "#/tournaments?category=junior");  // legacy link
  assert.equal(await count(), junior);
  await go(page, "#/tournaments?age=U20");
  assert.ok((await count()) < junior);
  assert.deepEqual(page.problems, []);
});

test("on a phone the filters fold behind a button", async () => {
  const page = await open(main.url);
  await page.setViewportSize({ width: 390, height: 800 });
  await go(page, "#/tournaments?pitch=outdoor");
  const toggle = page.locator("#app .filter-toggle");
  assert.ok(await toggle.isVisible());
  assert.match(await toggle.innerText(), /filters\s*1/i);
  assert.ok(!(await page.locator("#app .filter-fields").isVisible()), "filters should start folded");
  assert.ok(await page.locator('#app .filters input[type="search"]').isVisible(), "search should stay visible");
  await toggle.click();
  assert.ok(await page.locator("#app .filter-fields").isVisible());
  await page.locator('#app [data-seg="pitch"][data-v="indoor"]').click();  // re-render keeps it open
  await page.waitForSelector("#app .filters.open");
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.evaluate(() => document.querySelector("#app .filters").classList.remove("open"));
  assert.ok(!(await page.locator("#app .filter-toggle").isVisible()), "no toggle on desktop");
  assert.ok(await page.locator("#app .filter-fields").isVisible(), "filters always shown on desktop");
  assert.deepEqual(page.problems, []);
});

test("search opens from any page and remembers what was viewed", async () => {
  const page = await open(main.url);
  await go(page, "#/tournaments");
  const first = page.locator('#app a[href^="#/tournament/"]').first();
  const seen = await first.getAttribute("href");
  await go(page, seen);
  await page.keyboard.press("/");
  await page.waitForSelector("#finder[open]");
  assert.equal(await page.locator("#finder .results a").first().getAttribute("href"), seen, "recently viewed page is offered");
  await page.fill("#finder input", "mixed nationals 2024");  // words in any order
  const hit = page.locator('#finder .results a[href^="#/tournament/"]').first();
  assert.match(await hit.innerText(), /mixed.*nationals/i);
  const href = await hit.getAttribute("href");
  await page.keyboard.press("Enter");
  await page.waitForFunction((h) => location.hash === h, href);
  assert.ok(!(await page.locator("#finder").isVisible()), "closes after choosing");
  assert.deepEqual(page.problems, []);
});

test("an event page lists every winner and never promotes a lower division", async () => {
  const page = await open(main.url);
  await page.locator(".top nav a", { hasText: "Tournaments" }).click();  // the menu leads to the events
  await page.waitForSelector("#app .series-t");
  const menuOn = () => page.locator('.top nav a[aria-current="page"]').innerText();
  assert.equal(await menuOn(), "Tournaments");
  await page.locator("#app .pagehead .seg a", { hasText: "By season" }).click();
  await page.waitForSelector("#app .tourn");
  assert.equal(await menuOn(), "Tournaments");
  await page.locator("#app .pagehead .seg a", { hasText: "By event" }).click();
  await page.waitForSelector("#app .series-t");
  assert.ok(await page.locator("#app .series-t tbody tr").count() > 50);
  await go(page, "#/series/uni-open-indoor-nationals");
  const rows = await page.locator("#app .winners tbody tr").allInnerTexts();
  assert.ok(rows.length >= 10, "one row per season");
  // a season is either missing its top division (and says so) or links to a tournament that is not a lower division
  const names = await page.locator("#app .winners tbody .main a").evaluateAll((a) => a.map((x) => x.getAttribute("aria-label")));
  assert.ok(names.length && names.every((n) => !/(Div|Tier) [2-9]/.test(n)), names.join("; "));
  assert.equal(rows.filter((r) => /No winner recorded/.test(r)).length, rows.length - names.length - (await page.locator("#app .winners tbody tr.gap").count()));
  // each club's wins, finals, top threes and seasons entered can only grow in that order, and the wins add up
  const recs = await page.locator("#app .records tbody tr").evaluateAll((trs) => trs.map((r) => [...r.cells].slice(1).map((c) => +c.textContent || 0)));
  assert.ok(recs.length > 10 && recs.every(([w, f, t, e]) => w <= f && f <= t && t <= e && e <= rows.length), JSON.stringify(recs));
  assert.equal(recs.reduce((n, r) => n + r[0], 0), names.length);
  await page.locator("#app .winners tbody .main a").first().click();
  await page.waitForSelector("#app .past");
  assert.equal(await page.locator("#app .past-all").getAttribute("href"), "#/series/uni-open-indoor-nationals");
  await page.keyboard.press("/");
  await page.fill("#finder input", "indoor nationals uni");
  assert.ok(await page.locator('#finder .results a[href^="#/series/"]').count() > 0, "events are searchable");
  await page.keyboard.press("Escape");
  await go(page, "#/series/no-such-event");
  assert.match(await page.locator("#app").innerText(), /not found/i);
  assert.deepEqual(page.problems, []);
});

test("events are linked by series id, with every event of a season listed", async (t) => {
  if (!(await openData("SELECT COUNT(*) n FROM sqlite_master WHERE name = 'series'")).n) return t.skip("this data file has no series ids");
  const page = await open(main.url);
  // a series with two events of one division in one season lists both
  const two = await openData("SELECT series_id id, season, COUNT(*) n FROM tournaments WHERE tier IS NULL AND name LIKE '%, Jan)%' GROUP BY 1, 2 LIMIT 1");
  const all = (await openData(`SELECT COUNT(*) n FROM tournaments WHERE tier IS NULL AND series_id = '${two.id}' AND season = '${two.season}'`)).n;
  await go(page, `#/series/${two.id}`);
  assert.equal(await page.locator("#app .winners tbody tr", { hasText: two.season }).count(), all);
  assert.ok(await page.locator("#app .winners tbody tr", { hasText: "Jan" }).count() > 0, "events in one season are told apart");
  // the name can say anything: the id decides
  const odd = await openData("SELECT id, series_id sid FROM tournaments WHERE name LIKE 'UKU Open Nationals%' LIMIT 1");
  if (odd.id) {
    await go(page, `#/tournament/${odd.id}`);
    assert.equal(await page.locator("#app .past-all").getAttribute("href"), `#/series/${odd.sid}`);
  }
  // an address made from the old name-based slug leads to the series the tournament is in now
  await go(page, "#/series/club-mixed-indoor-qualifier-cranford-jan");
  await page.waitForFunction(() => location.hash === "#/series/club-mixed-indoor-qualifier-cranford");
  await page.waitForSelector("#app .winners");
  assert.deepEqual(page.problems, []);
});

test("filter chips are one choice at a time", async () => {
  const page = await open(main.url);
  await go(page, "#/tournaments?gender=open");
  const chip = (v) => page.locator(`#app [data-seg="gender"][data-v="${v}"]`);
  await chip("women").click();
  await page.waitForSelector('#app [data-seg="gender"][data-v="women"][aria-pressed="true"]');  // the page has redrawn
  assert.equal(await chip("open").getAttribute("aria-pressed"), "false");
  await chip("women").click();
  await page.waitForSelector('#app [data-seg="gender"][data-v=""][aria-pressed="true"]');
  assert.doesNotMatch(new URL(page.url()).hash, /gender=/);
  assert.deepEqual(page.problems, []);
});

test("the season slider works from the keyboard and keeps its place", async () => {
  const page = await open(main.url);
  const { club } = await openData("SELECT t.club_id club FROM games g JOIN teams t ON t.id = g.home_team_id GROUP BY 1 ORDER BY COUNT(*) DESC LIMIT 1");
  for (const h of ["#/tournaments", "#/stats", `#/club/${club}`]) {
    await go(page, h);
    const range = page.locator('#app [data-range="season_from"]');
    if (await range.isHidden()) await page.locator("#app .filter-toggle").click();  // folded on Stats
    await range.focus();
    for (const n of [1, 2]) {
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction((i) => { const e = document.activeElement; return e.dataset.range === "season_from" && +e.value === i && /season_from=/.test(location.hash); }, n);
    }
  }
  assert.deepEqual(page.problems, []);
});

test("Back returns to a season with the same groups open", async () => {
  const page = await open(main.url);
  await go(page, "#/season/2024-25");
  const group = page.locator("#app .season-group").last();
  assert.equal(await group.getAttribute("open"), null, "starts folded");
  await group.locator("summary").click();
  await page.waitForFunction(() => history.state?.folds);
  await group.locator("tbody .main a").first().click();
  await page.waitForFunction(() => /#\/tournament\//.test(location.hash) && !document.querySelector("#app .season-group"));
  await page.goBack();
  await page.waitForSelector("#app .season-group");
  assert.notEqual(await group.getAttribute("open"), null, "group is still open");
  assert.deepEqual(page.problems, []);
});

test("rivalries are built when opened, ranked down the columns", async () => {
  const page = await open(main.url);
  await go(page, "#/stats");
  assert.equal(await page.locator("#app .duel").count(), 0, "not built until opened");
  await page.locator("#app [data-tab]", { hasText: "Rivalries" }).click();
  await page.waitForSelector("#app .duel");
  const ranks = () => page.locator("#app .du-k").allInnerTexts();
  assert.deepEqual(await ranks(), Array.from({ length: 20 }, (_, i) => String(i + 1)));
  await page.locator('#app .tab-panel:not([hidden]) .pager-nav [data-dir="1"]').click();
  assert.equal((await ranks())[0], "21");
  assert.deepEqual(page.problems, []);
});

test("dynasties are on the stats page, not fun stats", async () => {
  const page = await open(main.url + "#/stats");
  await page.getByRole("tab", { name: "Dynasties" }).click();
  assert.ok(await page.locator(".tab-panel:not([hidden]) tbody tr").count() > 0, "no dynasties listed on stats");
  assert.match(await page.locator(".tab-panel:not([hidden]) tbody .main a").first().getAttribute("href"), /^#\/club\//);
  await page.locator('#app .unit button[data-v="team"]').click();
  await page.getByRole("tab", { name: "Dynasties" }).click();
  assert.match(await page.locator(".tab-panel:not([hidden]) tbody .main a").first().getAttribute("href"), /^#\/team\//, "teams switch");
  await page.goto(main.url + "#/fun");
  await page.waitForSelector("#app h1");
  assert.equal(await page.getByRole("tab", { name: "Dynasties" }).count(), 0);
  assert.deepEqual(page.problems, []);
});

test("fun stats: figures match the data and a chain of wins reaches the champions", async () => {
  const page = await open(main.url + "#/stats");
  assert.ok(await page.locator("#app .filter-fields").isHidden(), "Stats filters start folded");
  await page.locator('#app a[href="#/fun"]').click();
  await page.waitForSelector("#f-chain");
  const top = await openData(`SELECT COUNT(*) w FROM games g
    JOIN teams m ON m.id = CASE WHEN g.home_score > g.away_score THEN g.home_team_id ELSE g.away_team_id END
    WHERE ABS(g.home_score - g.away_score) = 1 AND MAX(g.home_score, g.away_score) > 1 AND g.home_team_id != g.away_team_id
    AND g.home_team_id IS NOT NULL AND g.away_team_id IS NOT NULL GROUP BY m.id ORDER BY w DESC LIMIT 1`);
  const show = (name) => page.getByRole("tab", { name }).click();
  await show("One-point wins");
  assert.equal(await page.locator("#f-close tbody tr").first().locator("td.num").first().innerText(), String(top.w));
  assert.match(await page.locator("#f-close .pager-nav span").innerText(), /^1 to 20 of /);
  await show("Seconds beat firsts");  // however the two sides are named
  const firsts = await page.locator("#f-seconds tbody").textContent();
  for (const pair of ["Hooves Reserves beat Hooves", "Reading Juniors B beat Reading Juniors A", "Black Sheep 2 beat Black Sheep Open"]) assert.ok(firsts.includes(pair), pair);
  for (const [name, id] of [["Seconds beat firsts", "#f-seconds"], ["Unbeaten champions", "#f-unbeaten"]]) {
    await show(name);
    assert.ok(await page.locator(`${id} tbody tr:visible`).count(), id);
  }
  await page.fill("#chain-find", "warwick 1");
  const options = await page.locator(".chain-pick .hits button").allInnerTexts();
  assert.ok(options.some((o) => /Women/.test(o)) && options.some((o) => /Mixed/.test(o)), options.join());
  assert.ok(options.every((o) => /Warwick/.test(o.split("\n")[1] || "")), "each match names its club: " + options.join());
  await page.locator(".chain-pick .hits button", { hasText: "Women" }).first().click();
  assert.match(await page.locator("#chain-tag").innerText(), /Warwick University/);
  const steps = page.locator("#chain-out .chain li");
  assert.ok(await steps.count() >= 2);  // the chosen team, any in between, then the champions
  assert.match(await steps.first().innerText(), /^Warwick 1\s+beat\s/);
  assert.match(await steps.last().innerText(), /national champions/);
  assert.equal(await page.locator("#chain-out .chain li.champ").count(), 1);
  assert.match(await page.evaluate(() => location.hash), /^#\/fun\?team=\d+$/);
  assert.match(await page.locator("#chain-tag").innerText(), /Women/);
  assert.match(await page.locator("#f-unbeaten tbody .main a").first().getAttribute("href"), /^#\/team\//);
  const bar = page.locator("#app .fun-lists > .filters");
  await page.locator("#f-unbeaten .pager-nav").scrollIntoViewIfNeeded();
  assert.ok((await bar.boundingBox()).y < 100, "filters stay under the header");
  await page.fill("#chain-find", "");
  assert.equal(await page.locator("#chain-out .chain li").count(), 0);
  assert.equal(await page.evaluate(() => location.hash), "#/fun");
  await page.fill("#chain-find", "warwick 1");
  await page.locator(".chain-pick .hits button", { hasText: "Women" }).first().click();
  // juniors are listed too, and chase their own age group's champions
  await page.fill("#chain-find", "airbadgers");
  await page.locator(".chain-pick .hits button", { hasText: "Women · U17" }).first().click();
  assert.match(await page.locator("#chain-out").innerText(), /U17 Women’s national champions/);
  await page.fill("#chain-find", "warwick 1");
  await page.locator(".chain-pick .hits button", { hasText: "Women" }).first().click();
  // a row opens to what its figure counts
  for (const [name, id] of [["Unbeaten champions", "#f-unbeaten"], ["One-point wins", "#f-close"], ["Always the bridesmaid", "#f-nearly"]]) {
    await show(name);
    const row = page.locator(`${id} tbody tr`).first();
    assert.ok(await row.locator(".drill ul").isHidden());
    await row.locator(".drill summary").click();
    await row.locator(".drill li").first().waitFor();  // filled when first opened
    assert.equal(await row.locator(".drill li").count(), Number(await row.locator("td.num").first().innerText()), id);
  }
  const bridesmaid = page.getByRole("tab", { name: "Always the bridesmaid" });
  await show("One-point wins");
  await bridesmaid.click();
  assert.equal(await page.locator(".confetti").count(), 0, "opening the list is not enough");
  await bridesmaid.click();
  assert.ok(await page.locator(".confetti > div").count() > 50);
  await page.waitForSelector(".confetti", { state: "detached" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await bridesmaid.click();
  assert.equal(await page.locator(".confetti").count(), 0, "none with reduced motion");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await show("One-point wins");
  const all = await page.locator("#f-close tbody").innerText();
  assert.ok(await page.locator("#app .filter-fields").isHidden());
  assert.equal(await page.locator('#app [data-k="type"] option[value="Nationals"]').count(), 1, "no event type filter");
  await page.locator("#app .filter-toggle").click();
  await page.locator('#app .filters [data-seg="gender"][data-v="women"]').click();
  await page.waitForFunction((was) => document.querySelector("#f-close tbody")?.innerText !== was, all);
  assert.doesNotMatch(await page.locator("#f-close tbody").innerText(), /\b(Open|Men|Mixed)\b/);
  assert.equal(await page.getByRole("tab", { name: "One-point wins" }).getAttribute("aria-selected"), "true");  // the tab survives too
  assert.match(await page.evaluate(() => location.hash), /team=\d+/);  // the chosen team survives a filter change
  assert.equal(await page.locator("#chain-find").inputValue(), "Warwick 1");
  assert.deepEqual(page.problems, []);
});

test("unknown addresses say so and offer a way out", async () => {
  const page = await open(main.url);
  for (const h of ["#/nope", "#/tournament/99999999", "#/club/99999999", "#/season/1066-67"]) {
    await go(page, h);
    assert.match(await page.locator("#app").innerText(), /not found/i, h);
    assert.ok(await page.locator("#app .empty-links a").count(), h);
  }
  assert.deepEqual(page.problems, []);
});

test("odd hand-typed addresses don't break the page", async () => {
  const page = await open(main.url);
  for (const h of ["#/%", "#/club/%E0%A4%A", "#/constructor", "#/__proto__"]) {
    await go(page, "#/about");
    await go(page, h);
    assert.match(await text(page), /not found/i, h);
  }
  for (const h of ["#/clubs?sort=constructor", "#/season/2024-25?sort=toString", "#/clubs?min=1e999", "#/tournaments?q=+", "#/clubs?q=+"]) {
    await go(page, "#/about");
    await go(page, h);
    assert.doesNotMatch(await text(page), /something went wrong/i, h);
  }
  const fresh = await open(main.url + "#/%");  // as the first address, too
  assert.match(await text(fresh), /not found/i);
  assert.deepEqual([...page.problems, ...fresh.problems], []);
});

test("the Turnover disc opens a throwing game that judges each throw", async () => {
  const page = await open(main.url);
  await go(page, "#/nope");
  await page.evaluate(() => localStorage.setItem("turnover-best", "7"));
  assert.equal(await page.locator("canvas.dg-field").count(), 0, "nothing is loaded until asked");
  await page.getByRole("button", { name: /Throw it/ }).click();
  await page.locator("canvas.dg-field").waitFor();
  assert.match(await page.locator(".dg-info").innerText(), /Receiver \d+ m away.*Best: 7\./s);
  assert.match(await page.locator(".dg-how").innerText(), /harder/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("canvas.dg-field").press("ArrowUp");
  assert.match(await page.locator(".dg-result").innerText(), /^Aim straight, power \d+%/);
  await page.locator("canvas.dg-field").press("Enter");
  assert.match(await page.locator(".dg-result").innerText(), /Caught|Blocked|long|short|wide/i);
  const box = await page.locator("canvas.dg-field").boundingBox();  // pulling back on the pitch throws too
  await page.locator(".dg-result").evaluate((e) => (e.textContent = ""));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.9, { steps: 4 });
  await page.mouse.up();
  assert.notEqual(await page.locator(".dg-result").innerText(), "");
  await go(page, "#/about");
  assert.deepEqual(page.problems, []);
});

test("pages fit the screen from phone to desktop", async () => {
  const page = await open(main.url);
  const g = await openData("SELECT home_team_id a, away_team_id b FROM games WHERE home_score IS NOT NULL AND away_score IS NOT NULL AND home_team_id != away_team_id LIMIT 1");
  const ids = { t: (await openData("SELECT id FROM tournaments ORDER BY n_games DESC LIMIT 1")).id, r: g };
  for (const width of [375, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const h of ["#/", "#/tournaments", "#/series", "#/series/uni-open-indoor-nationals", "#/seasons", "#/season/2018-19", "#/season/2024-25", "#/clubs", "#/stats", "#/about", "#/fun", "#/privacy", `#/tournament/${ids.t}`, `#/team/${ids.r.a}`, `#/h2h/${ids.r.a}/${ids.r.b}`]) {
      await go(page, h);
      const over = await page.evaluate(() => { document.querySelectorAll("#app details").forEach((d) => { d.open = true; }); return document.documentElement.scrollWidth - document.documentElement.clientWidth; });
      assert.ok(over <= 0, `${h} is ${over}px too wide at ${width}px`);
    }
  }
  assert.deepEqual(page.problems, []);
});

test("standings split into columns are one list: one filter, one sort, one header on phones", async () => {
  const page = await open(main.url);
  const { id, n } = await openData("SELECT s.tournament_id id, COUNT(*) n FROM standings s WHERE NOT EXISTS (SELECT 1 FROM games g WHERE g.tournament_id = s.tournament_id) GROUP BY 1 ORDER BY n DESC LIMIT 1");
  await go(page, `#/tournament/${id}`);
  const cols = page.locator("#app .stand-cols table");
  assert.ok(await cols.count() > 1, "standings are split");
  const boxes = page.locator("#app .rowfilter input");
  assert.equal(await boxes.count(), 1);
  assert.equal(await page.locator("#app .stand-cols .rowfilter").count(), 0, "the box is above the columns, not between them");
  for (const width of [430, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    assert.equal(await page.locator("#app .stand-cols thead:visible").count(), width < 640 ? 1 : await cols.count(), `headers at ${width}px`);
  }
  // the filter reaches the last column
  const last = (await cols.last().locator("tbody tr .main a").last().innerText()).trim();
  await boxes.fill(last);
  assert.ok(await page.locator("#app .stand-cols tbody tr:visible", { hasText: last }).count() > 0);
  assert.ok(await page.locator("#app .stand-cols tbody tr:visible").count() < n);
  await boxes.fill("");
  assert.equal(await page.locator("#app .stand-cols tbody tr:visible").count(), n);
  // sorting by name orders the whole list, not one column at a time
  await cols.first().locator("th", { hasText: "Team" }).click();
  const names = await page.locator("#app .stand-cols tbody tr .main a").allInnerTexts();
  assert.equal(names.length, n);
  assert.deepEqual(names, [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), undefined, { numeric: true })));
  assert.deepEqual(page.problems, []);
});

test("head to head names each side once in its header, linked to the team", async () => {
  const page = await open(main.url);
  const g = await openData("SELECT home_team_id a, away_team_id b FROM games WHERE home_score IS NOT NULL AND away_score IS NOT NULL AND home_team_id != away_team_id LIMIT 1");
  await page.setViewportSize({ width: 430, height: 800 });
  await go(page, `#/h2h/${g.a}/${g.b}`);
  assert.equal(await page.locator('#app h1 a[href^="#/team/"]').count(), 2);
  const name = (await page.locator("#app h1 .t-a a").innerText()).trim();
  for (const sel of [".crumbs", ".meta", ".opp-pick label"]) assert.ok(!(await page.locator(`#app .head ${sel}`).innerText()).includes(name), `${sel} repeats ${name}`);
  assert.ok((await page.locator("#app .h2h-side > span").first().boundingBox()).width <= 1, "the scoreboard does not show the name again on a phone");
  assert.equal(await page.locator("#app .meta a", { hasText: "Swap sides" }).getAttribute("href"), `#/h2h/${g.b}/${g.a}`);
  assert.ok(await page.locator("#app #h2h-opp").isVisible());
  assert.deepEqual(page.problems, []);
});

test("a long margins chart scrolls under a y axis that stays put", async () => {
  const page = await open(main.url);
  const g = await openData("SELECT MIN(home_team_id, away_team_id) a, MAX(home_team_id, away_team_id) b FROM games WHERE home_score IS NOT NULL AND away_score IS NOT NULL AND home_team_id != away_team_id GROUP BY 1, 2 ORDER BY COUNT(*) DESC LIMIT 1");
  await page.setViewportSize({ width: 375, height: 800 });
  await go(page, `#/h2h/${g.a}/${g.b}`);
  const wrap = page.locator("#app .chart-sticky > .chart-wrap"), axis = page.locator("#app .chart-sticky > .chart-axis").first();
  assert.ok(await wrap.evaluate((w) => w.scrollWidth > w.clientWidth), "the chart should be wider than the phone");
  const at = () => axis.evaluate((a) => [a.getBoundingClientRect().left, a.textContent]);
  await wrap.evaluate((w) => { w.scrollLeft = 0; });
  const before = await at();
  await wrap.evaluate((w) => { w.scrollLeft = w.scrollWidth; });
  assert.deepEqual(await at(), before);
  assert.match(before[1], /^\+\d+0\u2212\d+$/);
  assert.deepEqual(page.problems, []);
});

test("seasons with nothing recorded are shown as gaps, one row per run", async (t) => {
  const page = await open(main.url);
  await go(page, "#/series");
  // the first series with a hole in its seasons
  const links = await page.locator("#app .series-t tbody .main a").evaluateAll((a) => a.map((x) => x.getAttribute("href")));
  let rows;
  for (const h of links.slice(0, 80)) {
    await go(page, h);
    if (await page.locator("#app .winners tr.gap").count()) { rows = await page.locator("#app .winners tbody tr").allInnerTexts(); break; }
  }
  if (!rows) return t.skip("no series with a gap");
  // read newest first, every season from the latest to the earliest is accounted for exactly once
  const years = rows.map((r) => r.match(/(\d{4})-\d\d(?: to (\d{4})-\d\d)?/)).map((m) => ({ from: +m[1], to: +(m[2] || m[1]) }));
  for (let i = 1; i < years.length; i++) assert.ok([years[i - 1].from, years[i - 1].from - 1].includes(years[i].to), rows.join("; "));
  assert.ok(rows.some((r) => /no results here/i.test(r)));
  assert.ok(!/gap/.test((await page.locator("#app .winners tbody tr").first().getAttribute("class")) || ""), "no gap before the latest season");
  assert.ok(!/gap/.test((await page.locator("#app .winners tbody tr").last().getAttribute("class")) || ""), "no gap after the earliest");
  // sorted by anything but season, the gap rows step aside
  await page.locator("#app .winners th", { hasText: "Winner" }).click();
  assert.equal(await page.locator("#app .winners tr.gap:visible").count(), 0);
  assert.deepEqual(page.problems, []);
});

/** The site's data with made-up other names added to real clubs, so the checks hold whatever names the real data has. */
async function withNames() {
  const SQL = await initSqlJs(), d = new SQL.Database(fs.readFileSync(path.join(SITE_DIR, "data", "uku-web.db")));
  const all = (sql, p = []) => { const st = d.prepare(sql); st.bind(p); const out = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out; };
  d.run(`CREATE TABLE IF NOT EXISTS club_names (club_id INTEGER, name TEXT, kind TEXT);
         CREATE TABLE IF NOT EXISTS entry_names (tournament_id INTEGER, team_id INTEGER, name TEXT, club_name TEXT);
         DELETE FROM club_names; DELETE FROM entry_names;`);
  const [uni] = all("SELECT c.id, c.name FROM clubs c JOIN teams t ON t.club_id = c.id JOIN standings s ON s.team_id = t.id WHERE c.club_type = 'university' GROUP BY c.id ORDER BY COUNT(*) DESC LIMIT 1");
  const [entry, other] = all("SELECT s.tournament_id tid, s.team_id team, t.name FROM standings s JOIN teams t ON t.id = s.team_id JOIN tournaments e ON e.id = s.tournament_id WHERE t.club_id = ? AND t.name LIKE '% 1' AND e.n_games > 0 GROUP BY t.id ORDER BY COUNT(*) DESC LIMIT 2", [uni.id]);
  const add = (...r) => d.run("INSERT INTO club_names (club_id, name, kind) VALUES (?,?,?)", r);
  add(uni.id, "Zorblax", "nickname"); add(uni.id, "Quibble Owls", "nickname"); add(uni.id, "Old Vexford Poly", "former");
  d.run("INSERT INTO entry_names VALUES (?,?,?,?), (?,?,?,?)", [entry.tid, entry.team, "Zorblax 1", "Zorblax", other.tid, other.team, "Wibblers", null]);
  return { bytes: Buffer.from(d.export()), uni, entry, other };
}

test("a club is known by one name and found by its others", async () => {
  const n = await withNames(), site = await serve(SITE_DIR, { "/data/uku-web.db": n.bytes });
  try {
    const page = await open(site.url), hits = page.locator("#app .results a");
    const search = async (t) => { await go(page, "#/about"); await go(page, "#/"); await page.fill('#app input[type="search"]', t); await hits.first().waitFor(); };
    // the club comes first and says why it matched; a team is found by the nickname and its number
    await search("zorblax");
    assert.equal(await hits.first().getAttribute("href"), `#/club/${n.uni.id}`);
    assert.match(await hits.first().innerText(), /Also known as Zorblax/);
    assert.doesNotMatch(await hits.first().innerText(), /Quibble|Vexford/, "only the name that matched");
    await search("zorblax 1");
    assert.ok(await page.locator(`#app .results a[href="#/team/${n.entry.team}"]`).count(), "nickname and number find the team");
    await search(n.uni.name);
    assert.doesNotMatch(await hits.first().innerText(), /known as/, "its own name needs no explanation");
    // a spelling seen only on a sheet finds the team
    await search("wibblers");
    assert.equal(await hits.first().getAttribute("href"), `#/team/${n.other.team}`);
    assert.match(await hits.first().innerText(), /Listed as Wibblers/);

    await go(page, `#/club/${n.uni.id}`);
    assert.equal(await page.locator("#app h1").innerText(), n.uni.name);
    assert.match(await page.locator("#app .aka").innerText(), /Also known as Zorblax and Quibble Owls\s*Formerly Old Vexford Poly/);

    // a team's page says whose names they are, all of them
    await go(page, `#/team/${n.entry.team}`);
    assert.ok((await page.locator("#app .aka").innerText()).includes(`${n.uni.name} is also known as Zorblax and Quibble Owls`));

    await go(page, "#/clubs?q=quibble");
    assert.equal(await page.locator("#app tbody tr").count(), 1);
    assert.match(await page.locator("#app tbody tr").innerText(), /Also known as Quibble Owls/);

    // the standings say what the team was entered as, but only for a club's other name, and nowhere else on the page
    await go(page, `#/tournament/${n.entry.tid}`);
    assert.match(await page.locator("#app .standings tr", { has: page.locator(`a[href="#/team/${n.entry.team}"]`) }).innerText(), /Entered as Zorblax 1/);
    assert.equal((await text(page)).match(/Zorblax/g).length, 1);
    assert.equal(await page.locator("#app .roll").count() <= 1, true, "past winners are listed once");
    await go(page, `#/tournament/${n.other.tid}`);
    assert.doesNotMatch(await text(page), /Wibblers/);
    // the team page ends with a closed list of every such name and where it was used
    await go(page, `#/team/${n.other.team}`);
    const names = page.locator("#app > :last-child.sheet-names");
    assert.equal(await names.locator("dl").isVisible(), false);
    await names.locator("summary").first().click();
    assert.match(await names.innerText(), /Names on original schedules[^]*Wibblers/);
    assert.equal(await names.locator("dd a").first().getAttribute("href"), `#/tournament/${n.other.tid}`);

    for (const width of [375, 430, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const h of [`#/club/${n.uni.id}`, `#/team/${n.other.team}`, `#/tournament/${n.entry.tid}`, "#/clubs?q=quibble"]) {
        await go(page, h);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${h} is too wide at ${width}`);
      }
    }
    assert.deepEqual(page.problems, []);
    await page.close();
  } finally { site.server.close(); }
});

test("a club's record leaves out games between its own teams", async () => {
  const c = await openData(`SELECT h.club_id id, COUNT(*) inside FROM games g JOIN teams h ON h.id = g.home_team_id JOIN teams a ON a.id = g.away_team_id
    WHERE h.club_id = a.club_id AND h.id != a.id AND g.home_score IS NOT NULL AND g.away_score IS NOT NULL GROUP BY h.club_id ORDER BY inside DESC LIMIT 1`);
  const outside = await openData(`SELECT COUNT(*) n, c.name FROM games g JOIN teams h ON h.id = g.home_team_id JOIN teams a ON a.id = g.away_team_id JOIN clubs c ON c.id = ${c.id}
    WHERE (h.club_id = ${c.id}) != (a.club_id = ${c.id}) AND g.home_score IS NOT NULL AND g.away_score IS NOT NULL`);
  const page = await open(main.url + `#/club/${c.id}`), games = async (sel) => +(await page.locator(sel).first().innerText()).replace(/\D/g, "");
  assert.equal(await games("#app .figures.strip div:has(> span:text-is('Games')) b"), outside.n);
  await go(page, `#/clubs?q=${encodeURIComponent(outside.name)}`);
  assert.equal(await games(`#app tr:has(a[href="#/club/${c.id}"]) td:nth-child(5)`), outside.n);
  assert.deepEqual(page.problems, []);
});

test("a folded season shows all its national champions, by level, surface and division", async () => {
  const page = await open(main.url + "#/season/2018-19"), champs = page.locator("#app .champions");
  assert.deepEqual((await champs.locator(".level").allInnerTexts()).map((t) => t.trim()), ["Club", "University", "U20", "U17", "U14"]);
  // every top-division national of the season is there once, and nothing else
  const top = "tournament_type = 'Nationals' AND region IS NULL AND COALESCE(tier, 'Div 1') = 'Div 1'";
  const links = () => champs.locator("a").evaluateAll((as) => as.map((a) => +a.hash.split("/").pop()).sort((x, y) => x - y));
  const expected = async (season) => JSON.parse((await openData(`SELECT json_group_array(id) ids FROM (SELECT id FROM tournaments WHERE season = '${season}' AND ${top} ORDER BY id)`)).ids);
  assert.deepEqual(await links(), await expected("2018-19"));
  assert.equal((await page.locator("#app .jump button").first().innerText()).trim(), "Champions");
  // a winner sits under its own division and beside its own surface
  const e = await openData("SELECT id FROM tournaments WHERE name = 'Club Mixed Beach Nationals 2018-19'");
  const at = await champs.locator(`a[href="#/tournament/${e.id}"]`).evaluate((a) => {
    const td = a.closest("td"), table = td.closest("table");
    return [td.closest("tbody").querySelector(".level").innerText.trim(), td.parentElement.cells[0].innerText.trim(), table.tHead.rows[0].cells[td.cellIndex].innerText.trim()];
  });
  assert.deepEqual(at, ["Club", "Beach", "Mixed"]);
  assert.ok((await champs.boundingBox()).y < (await page.locator("#s-events").boundingBox()).y);
  for (const s of ["2001-02", "2002-03", "2013-14", "2024-25", "2025-26"]) {  // SNOUT, a regional "Nationals", schools' championships, masters
    await go(page, `#/season/${s}`);
    assert.deepEqual(await links(), await expected(s), s);
  }
  assert.deepEqual(page.problems, []);
});

test("national champions leave gaps empty rather than filling them with a lower division", async () => {
  const page = await open(main.url + "#/season/2007-08"), champs = page.locator("#app .champions");
  assert.ok(await champs.locator("td .none").count() > 0, "events with no record show a dash");
  await go(page, "#/season/2018-19?tier=Div%202");
  assert.equal(await champs.count(), 0);
  await go(page, "#/season/2018-19?gender=women");
  assert.deepEqual((await champs.locator("thead th").allInnerTexts()).map((t) => t.trim()), ["Women's", "Women's"]);
  assert.deepEqual(page.problems, []);
});

test("finishes are repeated under the header only when a filter changes them", async () => {
  const c = await openData("SELECT t.club_id id FROM standings s JOIN teams t ON t.id = s.team_id JOIN tournaments e ON e.id = s.tournament_id WHERE s.rank = 1 AND e.pitch_type = 'indoor' GROUP BY t.club_id ORDER BY COUNT(*) DESC LIMIT 1");
  const page = await open(main.url + `#/club/${c.id}`);
  assert.doesNotMatch(await page.locator("#app .figures.strip").innerText(), /First places/);
  await go(page, `#/club/${c.id}?pitch=indoor`);
  assert.match(await page.locator("#app .figures.strip").innerText(), /First places/);
  assert.deepEqual(page.problems, []);
});

test("each page is counted once, by its own address", async () => {
  const page = await (await browser.newContext()).newPage();
  // Stand-in for count.js that records what it is asked to count, arriving late as the real one can.
  await page.route(/gc\.zgo\.at|goatcounter/, async (r) => {
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.fulfill({ status: 200, contentType: "text/javascript", body: "window.hits = []; window.goatcounter = { count: (v) => window.hits.push(v.path) };" });
  });
  await page.goto(main.url + "#/clubs");
  await page.waitForFunction(() => window.hits?.length === 1, null, { timeout: 20000 });
  await go(page, "#/clubs?sort=name");  // a filter or sort is the same page
  await go(page, "#/seasons");
  await go(page, "#/");
  assert.deepEqual(await page.evaluate(() => window.hits), ["/#/clubs", "/#/seasons", "/#/"]);
  assert.match(fs.readFileSync(path.join(SITE_DIR, "index.html"), "utf8"), /"no_onload": true/, "count.js must not also count by itself");
});

test("privacy and terms open from the footer", async () => {
  const page = await open(main.url);
  await page.locator('footer a[href="#/privacy"]').click();
  await page.locator("#app h1", { hasText: "Privacy and terms" }).waitFor();
  assert.deepEqual(await page.locator("#app h2").allInnerTexts(), ["Privacy", "Terms"]);
  assert.equal(await page.title(), "Privacy and terms · UK Ultimate Results");
  assert.deepEqual(page.problems, []);
});

test("every script and stylesheet in index.html loads", async () => {
  const html = fs.readFileSync(path.join(SITE_DIR, "index.html"), "utf8");
  const refs = [...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css|svg))(?:\?[^"]*)?"/g)].map((m) => m[1]).filter((u) => !/^(https?:)?\/\//.test(u));
  assert.ok(refs.length >= 3);
  for (const r of refs) assert.ok(fs.existsSync(path.join(SITE_DIR, r)), `index.html references missing file ${r}`);
});

test("identical output to the baseline site", { skip: !BASELINE_DIR && "set BASELINE_DIR to compare against another copy of the site" }, async () => {
  const [a, b] = [await crawl(main.url), await crawl(base.url)];
  assert.deepEqual(a.problems, []);
  for (const k of Object.keys(b)) {
    if (k === "problems" || k === "page") continue;
    assert.ok(a[k], `${k} missing in the new site`);
    assert.equal(a[k].text, b[k].text, `${k} page text differs from baseline`);
  }
  await a.page.close(); await b.page.close();
});

test("the logo slash throws a disc without leaving the page", async () => {
  const page = await open(main.url + "#/about");
  await page.locator(".slash").hover();
  assert.equal(await page.locator(".thrown").count(), 0, "pointing at it is not enough");
  await page.locator(".slash").click();
  await page.waitForSelector(".thrown");
  assert.equal(await page.locator(".thrown-shadow").count(), 1);
  assert.equal(await page.evaluate(() => location.hash), "#/about");
  await page.waitForSelector(".thrown", { state: "detached" });
  await page.waitForSelector(".thrown-shadow", { state: "detached" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator(".slash").press("Enter");
  assert.equal(await page.locator(".huck").innerText(), "Huck!");
  assert.equal(await page.locator(".thrown").count(), 0);
  await page.locator(".brand").click();
  await page.waitForFunction(() => location.hash === "#/");
  assert.deepEqual(page.problems, []);
});

test("the Warwick title wakes a bear, and only there", async () => {
  const w = await openData("SELECT id FROM clubs WHERE name = 'Warwick University'");
  const page = await open(main.url + `#/club/${w.id}`);
  assert.equal(await page.locator("#app h1").innerText(), "Warwick University");
  await page.locator("#app h1 button").hover();
  await page.waitForSelector("#app .den .bear");
  await page.waitForSelector("#app .den", { state: "detached" });
  await page.locator("#app h1 button").press("Enter");
  await page.waitForSelector("#app .den .bear");
  const other = await openData("SELECT id FROM clubs WHERE name = 'Sheffield University'");
  await go(page, `#/club/${other.id}`);
  assert.equal(await page.locator("#app h1 button").count(), 0);
  assert.deepEqual(page.problems, []);
});

test("a seeded event draws seed to finish, with movement only in that view", async () => {
  const has = await openData("SELECT COUNT(*) n FROM pragma_table_info('standings') WHERE name = 'seed'");
  if (!has.n) return;  // data file from before seedings
  const { id, n } = await openData("SELECT tournament_id id, COUNT(seed) n FROM standings GROUP BY tournament_id HAVING n >= 8 AND n = COUNT(*) ORDER BY id DESC LIMIT 1");
  const page = await open(main.url + `#/tournament/${id}`);
  assert.equal(await page.locator(".standings .mv").count(), 0);
  await page.locator(".st .seg button", { hasText: "Seeding" }).click();
  assert.equal(await page.locator(".sd svg g").count(), n);
  assert.equal(await page.locator(".sd li .mv").count(), n);
  await page.locator(".sd li a").first().hover();  // a timeout here means the row moves out from under the pointer
  if (await page.locator(".bk-svg").count()) {
    assert.ok(await page.locator(".bk-svg.dim").count(), "bracket not traced");
    await page.locator(".bk-svg .bk-team").first().hover();
    assert.equal(await page.locator(".sd li.lit").count(), 1, "chart row not picked out from the bracket");
    assert.equal(await page.locator(".standings tr.lit").count(), 1, "table row not picked out from the bracket");
  }
  await go(page, "#/fun");
  await page.locator('.fun-lists [data-tab]', { hasText: "Beat the seeding" }).click();
  assert.ok(await page.locator("#f-climbs tbody tr").count() > 0);
  await page.locator('.fun-lists [data-tab]', { hasText: "Most underrated" }).click();
  assert.match(await page.locator("#f-under tbody tr").first().locator("td.num").first().innerText(), /^\+\d+\.\d$/);
  assert.deepEqual(page.problems, []);
});
