# UK Ultimate Results

Unofficial static site of UK Ultimate tournament results. Not run by or endorsed by UK Ultimate.

- `web/public/` is the whole site: plain HTML/CSS/JS, with a SQLite snapshot (`data/uku-web.db`) queried in the browser via sql.js.
- Pushing to `main` deploys `web/public` to GitHub Pages (`.github/workflows/pages.yml`).
- Local preview: `cd web/public && python3 -m http.server 8000`.
- The data snapshot and pre-rendered pages are built in the private pipeline repo (`web/build_data.py`, `web/build_pages.py`); only the output is committed here. Tests: see the pipeline repo (`web/tests`).
