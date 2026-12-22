# UK Ultimate Results

Unofficial static site of UK Ultimate tournament results. Not run by or endorsed by UK Ultimate.

- `web/public/` is the whole site: plain HTML/CSS/JS, with a SQLite snapshot (`data/uku-web.db`) queried in the browser via sql.js.
- Pushing to `main` deploys `web/public` to GitHub Pages (`.github/workflows/pages.yml`).
- Local preview: `cd web/public && python3 -m http.server 8000`.
- The data snapshot is built outside this repo (`build_data.py`); only the resulting DB is committed.

## Code layout
`web/public/js/` is plain scripts sharing globals (no bundler), loaded in order by `index.html`: `core`, `filters`, `shared`, `pages/*`, `router` (last). `charts.js` has the chart helpers.

## Tests
```
npm install
npm test
BASELINE_DIR=<other copy of the site>/web/public npm test   # also require identical page text
```
Browser smoke tests (playwright-core driving your installed Chrome; `BROWSER=msedge` for Edge) cover every route, console errors, search, bracket drawing and sorting.

## Updating the data
Only `web/public/data/uku-web.db` is regenerated, by a private pipeline outside this repo. Everything else here is edited directly.

To refresh the vendored sql.js: `npm install sql.js` and copy `node_modules/sql.js/dist/sql-wasm.{js,wasm}` into `web/public/vendor/`.
