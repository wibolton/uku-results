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

const SITE_DIR = path.resolve(process.env.SITE_DIR || path.join(__dirname, "..", "dist"));
const BASELINE_DIR = process.env.BASELINE_DIR && path.resolve(process.env.BASELINE_DIR);
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".db": "application/octet-stream", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain", ".xml": "application/xml" };

function serve(dir) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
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
