# UK Ultimate Results

Unofficial static site of UK Ultimate tournament results. Not run by or endorsed by UK Ultimate.

A [Vite](https://vite.dev) + TypeScript app. A SQLite snapshot (`web/public/data/uku-web.db`) is queried in the browser with [sql.js](https://sql.js.org); there is no server.

- Pushing to `main` builds the site and deploys `dist/` to GitHub Pages (`.github/workflows/pages.yml`).
- The data snapshot is built outside this repo, by a private pipeline; only the resulting DB is committed.

## Develop
```
npm install
npm run dev        # dev server with hot reload
npm run build      # production build into dist/
npm run preview    # serve dist/ locally
npm run typecheck  # tsc --noEmit
```

## Code layout
```
web/index.html      entry page (Vite rewrites the script/style tags at build time)
web/public/         copied as-is: data/uku-web.db, favicon, robots.txt, sitemap.xml
web/src/main.ts     entry: imports the stylesheet and the router
web/src/core.ts     DB access (q/one), formatting helpers, links, URL/query helpers
web/src/filters.ts  filter bar, row filters, sorting, SQL views
web/src/search.ts   search boxes and the "/" finder
web/src/shared.ts   building blocks used by several pages
web/src/charts.ts   SVG/HTML chart helpers
web/src/names.ts    clubs' other names and the names used on original schedules
web/src/seeding.ts  seed-to-finish chart
web/src/count.ts    visit counting
web/src/eggs.ts     hidden extras
web/src/game/       the throwing game on the "not found" page
web/src/pages/*.ts  one module per page
web/src/router.ts   routing, database loading and startup
web/src/style.css, web/src/fonts/
```

Modules use plain ES imports. Types are checked by `tsc` but `noImplicitAny` is still off; turning it on is the next step for tightening them.

## Tests
```
npm test           # builds, then runs the browser smoke tests against dist/
BASELINE_DIR=<other copy of the site> npm test   # also require identical page text
```
Browser smoke tests (playwright-core driving your installed Chrome; `BROWSER=msedge` for Edge) cover every route, console errors, search, bracket drawing and toggling, sorting, filters, Back and keyboard behaviour, and page width on phone, tablet and desktop.

## Updating the data
Only `web/public/data/uku-web.db` is regenerated, by the private pipeline. Everything else here is edited directly. That includes `games.home_seed` / `away_seed`, the seed each side carried into a game, and the `pool_teams` table (finishing place, start and end seed per pool).

The `@fontsource` packages are only there to refresh the woff2 files in `web/src/fonts/`.
