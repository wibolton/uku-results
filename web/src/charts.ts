/* Small SVG/HTML chart helpers for the results site. No dependencies.
   Every chart: thin marks, 2px surface gaps, one tooltip (hover + keyboard focus), "no data" drawn as a gap not a zero.
   Each helper returns an HTML string; call chartsInit() once to wire the shared tooltip. */
"use strict";

export const CC = {
  ink: "#0e1626", muted: "#6a6f7b", rule: "#d6d1c3", paper: "#f3f0e8", navy: "#0a1224", lime: "#c8f03a",
  gold: "#e0b030", silver: "#a9b0ba", bronze: "#c98a54",
  // validated categorical trio (open / women / mixed) on the paper surface
  open: "#1f4e9c", women: "#c2410c", mixed: "#2a8a6b", other: "#6a6f7b",
  win: "#1d7a4b", loss: "#b3402f",
};
/** Options shared by the chart helpers; each helper reads only the ones that apply to it. */
export interface ChartOpts {
  aria?: string; sw?: number; h?: number; w?: number; barH?: number; barPx?: number; tall?: boolean;
  min?: number; max?: number; xmin?: number; ref?: any; legend?: any; medals?: any;
  fmtV?: (n: number) => string; axisFmt?: (n: number) => string; highlightMax?: boolean; labelMax?: boolean;
}
const chEsc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
export const tipAttr = (lines) => `data-tip="${chEsc(lines.filter((x) => x != null && x !== "").join("\n"))}" tabindex="0"`;
const niceMax = (v) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
const chFmt = (n) => Number(n).toLocaleString("en-GB");
export const genderColour = (g) => (g === "women" ? CC.women : g === "mixed" ? CC.mixed : g === "open" || g === "men" ? CC.open : CC.other);
const genderName = (g) => (g === "women" ? "Women" : g === "mixed" ? "Mixed" : g === "open" || g === "men" ? "Open / Men" : "Other");

/* ---- shared tooltip: text goes in via textContent, never innerHTML ---- */
export function chartsInit() {
  if (document.getElementById("chart-tip")) return;
  const tip = document.createElement("div");
  tip.id = "chart-tip"; tip.hidden = true; tip.setAttribute("role", "tooltip");
  document.body.appendChild(tip);
  const show = (el, x, y) => {
    const lines = (el.getAttribute("data-tip") || "").split("\n");
    tip.textContent = "";
    lines.forEach((l, i) => { const d = document.createElement(i === 0 ? "b" : "span"); d.textContent = l; tip.appendChild(d); });
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = Math.max(6, Math.min(x + 14, innerWidth - r.width - 6)) + "px";
    tip.style.top = Math.max(6, y - r.height - 12 < 6 ? y + 18 : y - r.height - 12) + "px";
  };
  document.addEventListener("pointermove", (e) => { const el = (e.target as Element).closest?.("[data-tip]"); if (el) show(el, e.clientX, e.clientY); else tip.hidden = true; });
  document.addEventListener("focusin", (e) => { const el = (e.target as Element).closest?.("[data-tip]"); if (el) { const b = el.getBoundingClientRect(); show(el, b.left + b.width / 2, b.top); } });
  document.addEventListener("focusout", () => { tip.hidden = true; });
  document.addEventListener("scroll", () => { tip.hidden = true; }, true);
}

export const legendHtml = (items) => `<div class="legend">${items.map(([name, col]) => `<span><i style="background:${col}"></i>${chEsc(name)}</span>`).join("")}</div>`;
export const tableToggle = (html, label = "Show table") => `<details class="tbl"><summary>${chEsc(label)}</summary>${html}</details>`;

/* ---- columns: one value per slot (win %, games per season ...). item = {label, value|null, tip:[...], hi, medals:{g,s,b}} ---- */
function columnChart(items, o: ChartOpts = {}) {
  const sw = o.sw || 30, h = o.h || 150, base = 14, left = 40, right = 12;
  const showMedals = o.medals && items.some((i) => i.medals && (i.medals.g || i.medals.s || i.medals.b));
  const rows = showMedals ? [["g", "1st", CC.gold], ["s", "2nd", CC.silver], ["b", "3rd", CC.bronze]].filter(([k]) => items.some((i) => i.medals?.[k])) : [];
  const labelH = 22, medalH = rows.length * 20;
  const W = left + items.length * sw + right, H = base + h + labelH + medalH + 6;
  const vals = items.map((i) => i.value).filter((v) => v != null);
  const max = o.max || niceMax(Math.max(...vals, 1));
  const y = (v) => base + h - (v / max) * h;
  const every = Math.max(1, Math.ceil(46 / sw));
  const bw = Math.min(24, sw - 6), r = 4;
  const fmtV = o.fmtV || chFmt;
  let g = "";
  [0, 0.5, 1].forEach((f) => { const v = max * f; g += `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" stroke="${CC.rule}" stroke-width="1"/><text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${chEsc(o.axisFmt ? o.axisFmt(v) : chFmt(Math.round(v)))}</text>`; });
  if (o.ref) g += `<line x1="${left}" x2="${W - right}" y1="${y(o.ref.value)}" y2="${y(o.ref.value)}" stroke="${CC.muted}" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${W - right}" y="${y(o.ref.value) - 4}" text-anchor="end">${chEsc(o.ref.label)}</text>`;
  const top = vals.length ? Math.max(...vals) : null;
  items.forEach((it, i) => {
    const x0 = left + i * sw, cx = x0 + sw / 2, bx = cx - bw / 2;
    const tip = tipAttr(it.tip || [it.label, it.value == null ? "No data" : fmtV(it.value)]);
    if (it.value == null) {
      g += `<line x1="${cx - 5}" x2="${cx + 5}" y1="${base + h - 1}" y2="${base + h - 1}" stroke="${CC.rule}" stroke-width="2" stroke-linecap="round"/>`;
    } else {
      const bh = Math.max(it.value > 0 ? 2 : 0, base + h - y(it.value)), by = base + h - bh, rr = Math.min(r, bh);
      const fill = it.hi || it.value === top && o.highlightMax ? CC.lime : CC.navy;
      g += `<path d="M${bx},${base + h}V${by + rr}Q${bx},${by} ${bx + rr},${by}H${bx + bw - rr}Q${bx + bw},${by} ${bx + bw},${by + rr}V${base + h}Z" fill="${fill}"${it.faint ? ' fill-opacity=".35"' : ""}${fill === CC.lime ? ` stroke="${CC.navy}" stroke-width="1.5"` : ""}/>`;
      if (o.labelMax && it.value === top) g += `<text x="${cx}" y="${by - 4}" text-anchor="middle" class="ink">${chEsc(fmtV(it.value))}</text>`;
    }
    if (i % every === 0) g += `<text x="${cx}" y="${base + h + 15}" text-anchor="middle">${chEsc(it.short || it.label)}</text>`;
    rows.forEach(([k, , col], ri) => { const n = it.medals?.[k] || 0; if (n) g += `<circle cx="${cx}" cy="${base + h + labelH + ri * 20 + 8}" r="8" fill="${col}" stroke="${CC.paper}" stroke-width="2"/><text x="${cx}" y="${base + h + labelH + ri * 20 + 12}" text-anchor="middle" class="on-medal">${n}</text>`; });
    g += `<rect x="${x0}" y="0" width="${sw}" height="${H}" fill="transparent" class="hit" ${tip}/>`;
  });
  rows.forEach(([, lab], ri) => { g += `<text x="${left - 6}" y="${base + h + labelH + ri * 20 + 12}" text-anchor="end">${lab}</text>`; });
  return `<div class="chart-wrap"><svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${chEsc(o.aria || "Chart")}">${g}</svg></div>`;
}

/* ---- margin: one column per game, up = won by n, down = lost by n, a grey tick for a draw. item = {value, short, tip:[...]} ---- */
export function marginChart(items, o: ChartOpts = {}) {
  const sw = o.sw || 34, h = o.h || 90, top = 14, left = 40, right = 12, labelH = 22;
  const mid = top + h, W = left + items.length * sw + right, H = top + h * 2 + labelH + 6;
  const max = o.max || Math.max(3, ...items.map((i) => Math.abs(i.value)));
  const bw = Math.min(22, sw - 8), y = (v) => mid - (v / max) * h;
  let g = [max, 0, -max].map((v) => `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" stroke="${v ? CC.rule : CC.muted}" stroke-width="1"/><text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${v > 0 ? "+" : v < 0 ? "\u2212" : ""}${Math.abs(v)}</text>`).join("");
  items.forEach((it, i) => {
    const x0 = left + i * sw, cx = x0 + sw / 2, bx = cx - bw / 2, v = it.value;
    if (v === 0) g += `<rect x="${cx - 6}" y="${mid - 2}" width="12" height="4" rx="1" fill="${CC.silver}"/>`;
    else { const bh = Math.max(3, Math.abs(v / max) * h); g += `<rect x="${bx}" y="${v > 0 ? mid - bh : mid}" width="${bw}" height="${bh}" rx="2" fill="${v > 0 ? CC.win : CC.loss}"/>`; }
    if (it.short) g += `<text x="${cx}" y="${top + h * 2 + 15}" text-anchor="middle">${chEsc(it.short)}</text>`;
    g += `<rect x="${x0}" y="0" width="${sw}" height="${H}" fill="transparent" class="hit" ${tipAttr(it.tip || [])}/>`;
  });
  return `<div class="chart-wrap"><svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${chEsc(o.aria || "Margin chart")}">${g}</svg></div>`;
}

/* ---- line: one value per slot, broken where there's no data ---- */
function lineChart(items, o: ChartOpts = {}) {
  const sw = o.sw || 30, h = o.h || 140, base = 14, left = 40, right = 40;
  const W = left + items.length * sw + right, H = base + h + 26;
  const vals = items.map((i) => i.value).filter((v) => v != null);
  const lo = o.min ?? 0, max = o.max || niceMax(Math.max(...vals, 1));
  const y = (v) => base + h - ((v - lo) / (max - lo)) * h;
  const every = Math.max(1, Math.ceil(46 / sw));
  let g = "";
  [0, 0.5, 1].forEach((f) => { const v = lo + (max - lo) * f; g += `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" stroke="${CC.rule}"/><text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${chEsc(chFmt(Math.round(v * 10) / 10))}</text>`; });
  let seg: any[] = [];
  const flush = () => { if (seg.length > 1) g += `<polyline points="${seg.join(" ")}" fill="none" stroke="${CC.navy}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`; seg = []; };
  items.forEach((it, i) => { const cx = left + i * sw + sw / 2; if (it.value == null) flush(); else seg.push(`${cx},${y(it.value)}`); });
  flush();
  let lastI = -1;
  items.forEach((it, i) => {
    const cx = left + i * sw + sw / 2;
    if (it.value != null) { lastI = i; g += `<circle cx="${cx}" cy="${y(it.value)}" r="4" fill="${CC.navy}" stroke="${CC.paper}" stroke-width="2"/>`; }
    if (i % every === 0) g += `<text x="${cx}" y="${base + h + 16}" text-anchor="middle">${chEsc(it.short || it.label)}</text>`;
    g += `<rect x="${left + i * sw}" y="0" width="${sw}" height="${H}" fill="transparent" class="hit" ${tipAttr(it.tip || [it.label, it.value == null ? "No data" : String(it.value)])}/>`;
  });
  if (lastI >= 0) g += `<text x="${left + lastI * sw + sw / 2 + 8}" y="${y(items[lastI].value) + 4}" class="ink">${chEsc(items[lastI].value.toFixed(1))}</text>`;
  return `<div class="chart-wrap"><svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${chEsc(o.aria || "Line chart")}">${g}</svg></div>`;
}

/* ---- two series on one chart: a = columns on the left axis, b = line on the right axis. items = [{short, label, a|null, b|null, tip}] ---- */
export function dualSeriesChart(items, o: ChartOpts = {}) {
  const sw = o.sw || 34, h = o.h || 130, base = 14, left = 44, right = 44, labelH = 22;
  const W = left + items.length * sw + right, H = base + h + labelH + 6;
  const maxA = niceMax(Math.max(...items.map((i) => i.a || 0), 1)), maxB = niceMax(Math.max(...items.map((i) => i.b || 0), 1));
  const yA = (v) => base + h - (v / maxA) * h, yB = (v) => base + h - (v / maxB) * h;
  const every = Math.max(1, Math.ceil(46 / sw)), bw = Math.min(24, sw - 6);
  let g = "", ax = "", axR = "";  // ax / axR: the two scales, in fixed gutters beside the scrolling plot
  [0, 0.5, 1].forEach((f) => {
    g += `<line x1="${left}" x2="${W - right}" y1="${yA(maxA * f)}" y2="${yA(maxA * f)}" stroke="${CC.rule}"/>`;
    ax += `<text x="${left - 6}" y="${yA(maxA * f) + 4}" text-anchor="end">${chEsc(chFmt(Math.round(maxA * f)))}</text>`;
    axR += `<text x="6" y="${yB(maxB * f) + 4}" text-anchor="start" class="ink">${chEsc(chFmt(Math.round(maxB * f)))}</text>`;
  });
  items.forEach((it, i) => {
    const cx = left + i * sw + sw / 2;
    if (it.a != null && it.a > 0) { const bh = Math.max(2, base + h - yA(it.a)), rr = Math.min(3, bh); g += `<rect x="${cx - bw / 2}" y="${base + h - bh}" width="${bw}" height="${bh}" rx="${rr}" fill="#c9c3b0"/>`; }
    if (i % every === 0) g += `<text x="${cx}" y="${base + h + 16}" text-anchor="middle">${chEsc(it.short || it.label)}</text>`;
    g += `<rect x="${left + i * sw}" y="0" width="${sw}" height="${H}" fill="transparent" class="hit" ${tipAttr(it.tip || [it.label])}/>`;
  });
  let seg: any[] = [];
  const flush = () => { if (seg.length > 1) g += `<polyline points="${seg.join(" ")}" fill="none" stroke="${CC.navy}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`; seg = []; };
  items.forEach((it, i) => { const cx = left + i * sw + sw / 2; if (it.b == null) flush(); else seg.push(`${cx},${yB(it.b)}`); });
  flush();
  items.forEach((it, i) => { if (it.b != null) g += `<circle cx="${left + i * sw + sw / 2}" cy="${yB(it.b)}" r="3.5" fill="${CC.navy}" stroke="${CC.paper}" stroke-width="2"/>`; });
  const pw = W - left - right;
  return `<div class="chart-sticky"><svg class="chart chart-axis" width="${left}" height="${H}" viewBox="0 0 ${left} ${H}" aria-hidden="true">${ax}</svg><div class="chart-wrap"><svg class="chart" width="${pw}" height="${H}" viewBox="${left} 0 ${pw} ${H}" role="img" aria-label="${chEsc(o.aria || "Chart")}">${g}</svg></div><svg class="chart chart-axis" width="${right}" height="${H}" viewBox="0 0 ${right} ${H}" aria-hidden="true">${axR}</svg></div>`;
}

/* ---- win % line (0–100) with events-entered bars underneath and medal dots: items = [{short, label, value|null, events, medals, tip}] ---- */
export function winLineChart(items, o: ChartOpts = {}) {
  const sw = o.sw || 34, h = o.h || 120, barH = o.barH || 44, base = 14, left = 40, right = 30, gap = 10, labelH = 22;
  const medalRows = [["g", "1st", CC.gold], ["s", "2nd", CC.silver], ["b", "3rd", CC.bronze]].filter(([k]) => items.some((i) => i.medals?.[k]));
  const W = left + items.length * sw + right;
  const barTop = base + h + gap, barBase = barTop + barH;
  const H = barBase + labelH + medalRows.length * 20 + 6;
  const y = (v) => base + h - (v / 100) * h;
  const maxE = niceMax(Math.max(...items.map((i) => i.events || 0), 1));
  const bw = Math.min(24, sw - 6), every = Math.max(1, Math.ceil(46 / sw));
  let g = "", ax = "", axR = "";  // ax: % and medal labels (left gutter); axR: event counts (right gutter); both stay put while the plot scrolls
  [0, 50, 100].forEach((v) => { g += `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" stroke="${CC.rule}"/>`; ax += `<text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`; });
  g += `<line x1="${left}" x2="${W - right}" y1="${barBase}" y2="${barBase}" stroke="${CC.rule}"/>`;
  axR += `<text x="${W - right + 6}" y="${barBase + 4}">0</text><text x="${W - right + 6}" y="${barTop + 4}">${maxE}</text>`;
  if (o.ref) g += `<line x1="${left}" x2="${W - right}" y1="${y(o.ref.value)}" y2="${y(o.ref.value)}" stroke="${CC.muted}" stroke-width="1.5" stroke-dasharray="6 4"/>`;
  let seg: any[] = [];
  const flush = () => { if (seg.length > 1) g += `<polyline points="${seg.join(" ")}" fill="none" stroke="${CC.navy}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`; seg = []; };
  items.forEach((it, i) => { const cx = left + i * sw + sw / 2; if (it.value == null) flush(); else seg.push(`${cx},${y(it.value)}`); });
  flush();
  items.forEach((it, i) => {
    const cx = left + i * sw + sw / 2, bx = cx - bw / 2;
    if (it.value != null) g += `<circle cx="${cx}" cy="${y(it.value)}" r="4" fill="${CC.navy}" stroke="${CC.paper}" stroke-width="2"/>`;
    if (it.events > 0) { const bh = Math.max(2, (it.events / maxE) * barH); g += `<rect x="${bx}" y="${barBase - bh}" width="${bw}" height="${bh}" rx="2" fill="${CC.muted}" fill-opacity=".45"/>`; }
    if (i % every === 0) g += `<text x="${cx}" y="${barBase + 15}" text-anchor="middle">${chEsc(it.short || it.label)}</text>`;
    medalRows.forEach(([k], ri) => { const n = it.medals?.[k] || 0; if (n) g += `<circle cx="${cx}" cy="${barBase + labelH + ri * 20 + 8}" r="8" fill="${CC[k === "g" ? "gold" : k === "s" ? "silver" : "bronze"]}" stroke="${CC.paper}" stroke-width="2"/><text x="${cx}" y="${barBase + labelH + ri * 20 + 12}" text-anchor="middle" class="on-medal">${n}</text>`; });
    g += `<rect x="${left + i * sw}" y="0" width="${sw}" height="${H}" fill="transparent" class="hit" ${tipAttr(it.tip || [it.label])}/>`;
  });
  medalRows.forEach(([, lab], ri) => { ax += `<text x="${left - 6}" y="${barBase + labelH + ri * 20 + 12}" text-anchor="end">${lab}</text>`; });
  const label = chEsc(o.aria || "Chart");
  return `<div class="chart-sticky"><svg class="chart chart-axis" width="${left}" height="${H}" viewBox="0 0 ${left} ${H}" aria-hidden="true">${ax}</svg><div class="chart-wrap"><svg class="chart" width="${W - left - right}" height="${H}" viewBox="${left} 0 ${W - left - right} ${H}" role="img" aria-label="${label}">${g}</svg></div><svg class="chart chart-axis" width="${right}" height="${H}" viewBox="${W - right} 0 ${right} ${H}" aria-hidden="true">${axR}</svg></div>`;
}

/* ---- stacked columns: items = [{label, parts:{key:n}, tip}] ---- */
function stackedColumns(items, keys, colours, o: ChartOpts = {}) {
  const sw = o.sw || 30, h = o.h || 150, base = 14, left = 40, right = 12;
  const W = left + items.length * sw + right, H = base + h + 26;
  const totals = items.map((i) => keys.reduce((a, k) => a + (i.parts[k] || 0), 0));
  const max = niceMax(Math.max(...totals, 1));
  const y = (v) => base + h - (v / max) * h;
  const every = Math.max(1, Math.ceil(46 / sw)), bw = Math.min(24, sw - 6);
  let g = "";
  [0, 0.5, 1].forEach((f) => { g += `<line x1="${left}" x2="${W - right}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="${CC.rule}"/><text x="${left - 6}" y="${y(max * f) + 4}" text-anchor="end">${chEsc(chFmt(Math.round(max * f)))}</text>`; });
  items.forEach((it, i) => {
    const cx = left + i * sw + sw / 2, bx = cx - bw / 2;
    let acc = 0;
    keys.forEach((k, ki) => { const v = it.parts[k] || 0; if (!v) return; const y1 = y(acc + v), y0 = y(acc), hh = Math.max(1, y0 - y1 - 2); acc += v; g += `<rect x="${bx}" y="${y0 - hh - 1}" width="${bw}" height="${hh}" fill="${colours[ki]}" rx="2"/>`; });
    if (i % every === 0) g += `<text x="${cx}" y="${base + h + 16}" text-anchor="middle">${chEsc(it.short || it.label)}</text>`;
    g += `<rect x="${left + i * sw}" y="0" width="${sw}" height="${H}" fill="transparent" class="hit" ${tipAttr([it.label, ...keys.filter((k) => it.parts[k]).map((k) => `${k}: ${it.parts[k]}`)])}/>`;
  });
  return `<div class="chart-wrap"><svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${chEsc(o.aria || "Stacked column chart")}">${g}</svg></div>` + legendHtml(keys.map((k, i) => [k, colours[i]]));
}

/* ---- finishing positions over time: one dot per tournament (rank 1 at the top), x = season ----
   entries = [{season, rank, group, tip:[...], href}], seasons = chronological list covering the range */
export function placementChart(entries, seasons, o: ChartOpts = {}) {
  const sw = o.sw || 34, h = 190, base = 16, left = 40, right = 12;  // left: fixed rank-label gutter, kept on screen while the plot scrolls
  const idx = Object.fromEntries(seasons.map((s, i) => [s, i]));
  const ranked = entries.filter((e) => e.rank != null && idx[e.season] != null);
  if (!ranked.length) return "";
  const maxRank = Math.max(8, ...ranked.map((e) => e.rank));
  const W = left + seasons.length * sw + right, H = base + h + 26;
  const ys = (r) => base + ((Math.sqrt(r) - 1) / (Math.sqrt(maxRank) - 1)) * h;
  const every = Math.max(1, Math.ceil(46 / sw));
  let g = "", ax = "", axR = "";  // ax: rank labels (left gutter); axR: podium label (right gutter)
  const tx = W - right + 6;
  [1, 3, 5, 10, 20, 40, 80].filter((t) => t <= maxRank).forEach((t) => { g += `<line x1="${left}" x2="${W - right}" y1="${ys(t)}" y2="${ys(t)}" stroke="${CC.rule}"/>`; ax += `<text x="${left - 6}" y="${ys(t) + 4}" text-anchor="end">${t}</text>`; });
  seasons.forEach((s, i) => { if (i % every === 0) g += `<text x="${left + i * sw + sw / 2}" y="${base + h + 18}" text-anchor="middle">${chEsc(s.length === 7 ? s.slice(2) : s)}</text>`; });
  const seen: Record<string, any> = {};
  ranked.sort((a, b) => b.rank - a.rank).forEach((e) => {
    const i = idx[e.season], k = seen[e.season] = (seen[e.season] || 0) + 1;
    const cx = left + i * sw + sw / 2 + (((k - 1) % 4) - 1.5) * 6, cy = ys(e.rank), col = e.colour || CC.navy, ring = e.rank === 1 ? "#f2c94c" : e.rank === 2 ? "#d5d9de" : e.rank === 3 ? "#d9a577" : CC.paper;  // podium dots keep their gender fill and get a medal ring
    const dot = `<circle cx="${cx}" cy="${cy}" r="${e.rank <= 3 ? 6 : 4.5}" fill="${col}" stroke="${ring}" stroke-width="${e.rank <= 3 ? 3 : 2}"/>`;
    const hit = `<circle cx="${cx}" cy="${cy}" r="12" fill="transparent" class="hit" ${tipAttr(e.tip)}/>`;
    g += e.href ? `<a href="${chEsc(e.href)}">${dot}${hit}</a>` : dot + hit;
  });
  const groups = o.legend || [];
  const plotW = W - left - right;
  return `<div class="chart-sticky"><svg class="chart chart-axis" width="${left}" height="${H}" viewBox="0 0 ${left} ${H}" aria-hidden="true">${ax}</svg><div class="chart-wrap"><svg class="chart" width="${plotW}" height="${H}" viewBox="${left} 0 ${plotW} ${H}" role="img" aria-label="${chEsc(o.aria || "Finishing positions by season")}">${g}</svg></div><svg class="chart chart-axis" width="${right}" height="${H}" viewBox="${W - right} 0 ${right} ${H}" aria-hidden="true">${axR}</svg></div>` + (groups.length > 1 ? legendHtml(groups) : "") + `<p class="note">Each dot is one tournament. Higher is better; the scale is compressed so lower finishes stay on the chart.</p>`;
}

/* ---- thin segmented rows: [{label (html), parts:[{n, colour, name}], total?, text, tip}] ---- */
export function segmentRows(rows, o: ChartOpts = {}) {
  const max = Math.max(...rows.map((r) => r.parts.reduce((a, p) => a + p.n, 0)), 1);
  const barPx = o.barPx || 320, tall = !!o.tall;
  return `<div class="seg-rows${tall ? " tall" : ""}">${rows.map((r) => {
    const tot = r.parts.reduce((a, p) => a + p.n, 0);
    return `<div class="seg-row${r.action ? " has-act" : ""}"><span class="seg-l">${r.label}</span><div class="seg-track"><div class="seg-bar" style="width:${(tot / max) * 100}%" ${tipAttr(r.tip)}>${r.parts.filter((p) => p.n > 0).map((p) => {
      const px = (p.n / max) * barPx;
      return `<i style="flex:${p.n};background:${p.colour}">${tall && px >= 22 ? `<em>${p.n}</em>` : ""}</i>`;
    }).join("")}</div></div><span class="seg-v">${chEsc(r.text ?? "")}</span>${r.action ? `<span class="seg-a">${r.action}</span>` : ""}</div>`;
  }).join("")}</div>`;
}

/* ---- lollipop rows: [{label (html), value 0..1, text, tip}] ---- */
export function lollipopRows(rows) {
  return `<div class="lolli">${rows.map((r) => `<div class="lolli-row"><span class="seg-l">${r.label}</span><div class="lolli-track" ${tipAttr(r.tip)}><b style="width:${r.value * 100}%"></b><i style="left:${r.value * 100}%"></i></div><span class="seg-v">${chEsc(r.text)}</span></div>`).join("")}</div>`;
}

/* ---- bubble scatter: points = [{x, y(0..1), r, href, tip, colour}] ---- */
function scatterChart(points, o: ChartOpts = {}) {
  const W = o.w || 760, H = o.h || 320, L = 48, R = 16, T = 12, B = 40;
  const pts = points.filter((p) => p.x > 0);
  if (!pts.length) return "";
  const xmin = Math.log10(Math.max(1, o.xmin || 5)), xmax = Math.log10(niceMax(Math.max(...pts.map((p) => p.x))) * 1);
  const sx = (v) => L + ((Math.log10(v) - xmin) / (xmax - xmin)) * (W - L - R);
  const sy = (v) => T + (1 - v) * (H - T - B);
  let g = "";
  [0, 0.25, 0.5, 0.75, 1].forEach((v) => { g += `<line x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}" stroke="${CC.rule}"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end">${Math.round(v * 100)}%</text>`; });
  g += `<line x1="${L}" x2="${W - R}" y1="${sy(0.5)}" y2="${sy(0.5)}" stroke="${CC.muted}" stroke-width="1.5" stroke-dasharray="6 4"/>`;
  for (let e = Math.ceil(xmin); e <= xmax; e++) [1, 2, 5].forEach((m) => { const v = m * 10 ** e; if (Math.log10(v) <= xmax && Math.log10(v) >= xmin) g += `<line x1="${sx(v)}" x2="${sx(v)}" y1="${T}" y2="${H - B}" stroke="${CC.rule}" stroke-opacity="${m === 1 ? 1 : .4}"/>${m !== 2 ? `<text x="${sx(v)}" y="${H - B + 16}" text-anchor="middle">${chFmt(v)}</text>` : ""}`; });
  g += `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">Games played (log scale)</text>`;
  pts.sort((a, b) => b.r - a.r).forEach((p) => {
    const cx = sx(p.x), cy = sy(p.y), dot = `<circle cx="${cx}" cy="${cy}" r="${p.r}" fill="${p.colour || CC.navy}" fill-opacity=".72" stroke="${CC.paper}" stroke-width="1.5"/><circle cx="${cx}" cy="${cy}" r="${Math.max(p.r, 12)}" fill="transparent" class="hit" ${tipAttr(p.tip)}/>`;
    g += p.href ? `<a href="${chEsc(p.href)}">${dot}</a>` : dot;
  });
  return `<div class="chart-wrap"><svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${chEsc(o.aria || "Scatter plot")}" style="min-width:${W}px">${g}</svg></div>`;
}
