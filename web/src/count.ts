/* Visit counting. GoatCounter by itself counts only page loads and drops everything after "#",
   so index.html turns its automatic count off and the router reports each page here instead. */
declare global {
  interface Window { goatcounter?: { count?: (vars: { path: string; title: string }) => void } }
}

/* page is the "#/..." address without its filters, so one page stays one row. */
export function countPage(page: string) {
  const hit = { path: location.pathname + page, title: document.title };
  if (window.goatcounter?.count) window.goatcounter.count(hit);
  // count.js loads on its own schedule and may arrive after the first page has been drawn.
  else document.querySelector("script[data-goatcounter]")?.addEventListener("load", () => window.goatcounter?.count?.(hit), { once: true });
}
