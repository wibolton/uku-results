/* Hidden extras: a disc thrown from the logo slash, and a bear on the Warwick page. Nothing here reads or changes results. */

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/* A disc seen at a slight angle. It takes its colour from `color`. */
export const DISC = `<svg class="disc" viewBox="0 0 64 32" aria-hidden="true"><ellipse cx="32" cy="18" rx="30" ry="11" fill="currentColor" opacity=".55"/><ellipse cx="32" cy="14" rx="30" ry="11" fill="currentColor"/><ellipse cx="32" cy="14" rx="19" ry="6.5" fill="none" stroke="#14205c" stroke-opacity=".45" stroke-width="1.5"/></svg>`;

const add = (parent: Element, cls: string, html: string) => {
  const el = document.createElement("div");
  el.className = cls; el.innerHTML = html;
  parent.appendChild(el);
  return el;
};

/* One throw at a time, from the slash to off the right-hand edge. It flies as a disc does (game/flight.ts), seen from above,
   and no two releases are the same: speed, tilt and backhand or forehand all vary. */
let flying = false;
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
async function throwDisc(from: HTMLElement) {
  if (flying) return;
  flying = true;
  const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const done = (el?: Element) => { el?.remove(); flying = false; };
  if (still()) {
    const word = add(document.body, "huck", "Huck!");
    word.setAttribute("role", "status");
    word.style.left = `${r.left}px`; word.style.top = `${r.bottom}px`;
    setTimeout(() => done(word), 1500);
    return;
  }
  const { fly } = await import("./game/flight").catch((e) => { done(); throw e; });
  const speed = between(17, 24);
  const path = fly({ speed, launchDeg: between(5, 10), noseDeg: between(8, 11), rollDeg: between(-28, 28), spin: speed * 3.6, forehand: Math.random() < 0.35, height: 1, windX: 0, windY: 0 });
  const shadow = add(document.body, "thrown-shadow", "");  // added first, so the disc passes over it
  const disc = add(document.body, "thrown", DISC);
  disc.setAttribute("aria-hidden", "true");
  shadow.setAttribute("aria-hidden", "true");
  const end = path[path.length - 1], along = (document.documentElement.clientWidth - x + 80) / end.x;  // pixels per metre to reach the edge
  const across = Math.max(along, 14);  // the curve stays visible on a narrow screen
  const curve = (p: (typeof path)[number]) => -p.y * across - (p.z - 1) * across * 0.3;
  const flip = y + Math.min(...path.map(curve)) < 10 ? -1 : 1;  // the slash is near the top: a throw that would leave that way is mirrored
  const step = Math.max(1, Math.floor(path.length / 50));
  const points = path.filter((_, i) => i % step === 0 || i === path.length - 1);
  const top = (p: (typeof path)[number]) => y - 12 + Math.max(10 - y, curve(p) * flip);
  const frames = points.map((p) => {
    const bank = Math.max(-35, Math.min(35, (Math.atan2(p.n[1], p.n[2]) * 180) / Math.PI));
    return { offset: p.time / end.time, transform: `translate(${x - 24 + p.x * along}px, ${top(p)}px) rotate(${-bank * flip}deg)` };
  });
  // the shadow falls further below the disc, smaller and fainter, the higher it flies
  const shade = points.map((p) => ({
    offset: p.time / end.time,
    opacity: Math.max(0.12, 0.4 - p.z * 0.07),
    transform: `translate(${x - 24 + p.x * along + p.z * 8}px, ${top(p) + 14 + p.z * 22}px) scale(${Math.max(0.55, 1 - p.z * 0.11)})`,
  }));
  const duration = (end.time / 1.2) * 1000;  // a touch slower than it was, still a bit quicker than life
  shadow.animate(shade, { duration, fill: "both" }).finished.then(() => shadow.remove(), () => shadow.remove());
  disc.animate(frames, { duration, fill: "both" }).finished.then(() => done(disc), () => done(disc));
  disc.firstElementChild!.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(.9)" }, { transform: "scaleX(1)" }], { duration: 170, iterations: Math.ceil(duration / 170) });
}
const slash = document.querySelector<HTMLElement>(".slash");
slash?.addEventListener("click", () => throwDisc(slash));  // not on mouse over: the logo is passed too often

/* Wedding confetti: petals, dots and hearts that flutter down the screen, one shower at a time. */
const CONFETTI = ["#f4a9be", "#e8718f", "#f7d9c4", "#e2b94b", "#c9b6e4", "#ffffff"];
let showering = false;
export function confetti() {
  if (showering || still()) return;  // with reduced motion there is none
  showering = true;
  const end = (el: Element) => { el.remove(); showering = false; };
  const sky = add(document.body, "confetti", "");
  sky.setAttribute("aria-hidden", "true");
  const height = innerHeight + 40;
  const falls = Array.from({ length: 110 }, (_, i) => {
    const bit = add(sky, ["petal", "dot", "heart"][i % 3], i % 3 === 2 ? "♥" : "");
    bit.style.color = CONFETTI[i % CONFETTI.length];
    const x = between(0, 100), sway = between(20, 60) * (Math.random() < 0.5 ? -1 : 1), spin = between(-540, 540);
    const at = (f: number, side: number) => ({ offset: f, transform: `translate(${side}px, ${f * height - 20}px) rotate(${spin * f}deg) rotateX(${f * 900}deg)` });
    bit.style.left = `${x}%`;
    return bit.animate([at(0, 0), at(0.25, sway), at(0.5, 0), at(0.75, -sway), at(1, 0)],
      { duration: between(2200, 3800), delay: between(0, 700), fill: "both" }).finished;
  });
  Promise.all(falls).then(() => end(sky), () => end(sky));
}

/* The bear: drawn here, in the site's own colours. */
const BEAR = `<svg class="bear" viewBox="0 0 100 92" aria-hidden="true">
<g fill="#9a6a43"><circle cx="24" cy="20" r="14"/><circle cx="76" cy="20" r="14"/><ellipse cx="50" cy="52" rx="38" ry="36"/><rect x="18" y="64" width="64" height="28" rx="14"/></g>
<g fill="#d9b48c"><circle cx="24" cy="20" r="6.5"/><circle cx="76" cy="20" r="6.5"/><ellipse cx="50" cy="65" rx="19" ry="15"/></g>
<g fill="#111936"><circle cx="35" cy="46" r="4.5"/><circle cx="65" cy="46" r="4.5"/><ellipse cx="50" cy="58" rx="7" ry="5"/></g>
<path d="M50 62v6M42 70q8 7 16 0" fill="none" stroke="#111936" stroke-width="2.5" stroke-linecap="round"/></svg>`;
const PAW = `<svg class="paw" viewBox="0 0 30 22" aria-hidden="true"><g fill="#9a6a43"><ellipse cx="15" cy="15" rx="13" ry="7"/><circle cx="6" cy="7" r="4"/><circle cx="15" cy="5" r="4"/><circle cx="24" cy="7" r="4"/></g></svg>`;

/* On the Warwick page the title is a button: pointing at it with a mouse, or tapping it, brings the bear up from the bottom of the header to catch a disc. */
export function wakeBear(head: HTMLElement) {
  const peek = (b: HTMLElement) => {
    if (head.querySelector(".den")) return;
    const den = add(head, "den", `<div class="den-bear">${BEAR}<span class="paws">${PAW}${PAW}</span></div><div class="den-disc">${DISC}</div>`);
    den.setAttribute("aria-hidden", "true");
    const box = head.getBoundingClientRect();
    den.style.left = `${Math.max(8, Math.min(b.getBoundingClientRect().right - box.left + 24, box.width - den.offsetWidth - 8))}px`;
    setTimeout(() => den.remove(), 3200);  // as long as the CSS animations in style.css
  };
  secret(head.querySelector<HTMLElement>("h1")!, peek);
}

/* Turns a heading into a quiet button: a mouse over it, or a tap or key press, plays `run`. */
function secret(heading: HTMLElement, run: (b: HTMLElement) => void) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "title-btn";
  b.append(...heading.childNodes); heading.append(b);
  b.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") run(b); });
  b.addEventListener("click", () => run(b));  // touch and keyboard
}
