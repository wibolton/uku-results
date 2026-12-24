/* The game behind the "Turnover" page: throw the disc to a receiver in the wind. Loaded only when someone plays. */
import { fly, type Point } from "./flight";

const LOW = 0.2, HIGH = 2.8;  // how high a hand can get to it (m)
/* The receiver and the defender: how far they reach (m), how fast they run (m/s) and how long they take to react (s).
   The defender reaches as far but is slower off the mark, so a throw into space beats them. */
type Player = { reach: number; speed: number; react: number };
const RECEIVER: Player = { reach: 1.2, speed: 6, react: 0.3 };
const DEFENDER: Player = { reach: 1.2, speed: 5.4, react: 0.65 };
const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/* The field's axes: x downfield, y to the thrower's left, z up. */
type Spot = { x: number; y: number };
type Round = Spot & { mark: Spot; wind: number; from: number };  // where the receiver and their defender stand; wind speed and the way the air moves (radians, 0 = downfield, positive = to the left)
export type Aim = { aim: number; power: number; tilt: number; forehand: boolean };

/* A throw in the field's axes: the flight is worked out along the aim, then turned to face it. */
export function throwIt({ aim, power, tilt, forehand }: Aim, round: Round): Point[] {
  const a = -aim * RAD, c = Math.cos(a), s = Math.sin(a), wx = round.wind * Math.cos(round.from), wy = round.wind * Math.sin(round.from);
  const long = (power - 10) / 14;  // a longer pull goes up more, with the nose tipped up: a huck that sails over their heads
  return fly({ speed: power, launchDeg: 4 + long * 14, noseDeg: 9 + long * 5, rollDeg: tilt, spin: power * 3.6, forehand, height: 1, windX: wx * c + wy * s, windY: -wx * s + wy * c })
    .map((p) => ({ time: p.time, x: p.x * c - p.y * s, y: p.x * s + p.y * c, z: p.z, n: [p.n[0] * c - p.n[1] * s, p.n[0] * s + p.n[1] * c, p.n[2]] }));
}
/* A throw back to the thrower's hand from `from`, with the same flight model. The tilt and the hand give it its curve; the aim
   and the speed are then corrected, a few tries running, until it arrives despite the curve and the wind. */
export function returnThrow(from: Spot, round: { wind: number; from: number }, tilt: number, forehand: boolean): Point[] {
  const dx = 0.5 - from.x, dy = -from.y, far = Math.hypot(dx, dy), straight = Math.atan2(dy, dx);
  const wx = round.wind * Math.cos(round.from), wy = round.wind * Math.sin(round.from);
  let turn = 0, speed = clamp(5.5 + far * 0.34, 7, 26), best: Point[] = [], error = Infinity;
  for (let i = 0; i < 12 && error > 0.8; i++) {
    const a = straight + turn, c = Math.cos(a), s = Math.sin(a), long = clamp((speed - 10) / 14, 0, 1);
    const path = fly({ speed, launchDeg: 4 + long * 10, noseDeg: 9 + long * 2, rollDeg: tilt, spin: speed * 3.6, forehand, height: 1.2, windX: wx * c + wy * s, windY: -wx * s + wy * c })
      .map((p): Point => ({ time: p.time, x: from.x + p.x * c - p.y * s, y: from.y + p.x * s + p.y * c, z: p.z, n: [p.n[0] * c - p.n[1] * s, p.n[0] * s + p.n[1] * c, p.n[2]] }));
    const gap = (p: Point) => Math.hypot(p.x - 0.5, p.y);
    let at = 0;
    for (let j = 1; j < path.length; j++) if (gap(path[j]) < gap(path[at])) at = j;
    const near = path[at];
    if (gap(near) < error) { error = gap(near); best = path.slice(0, at + 1); }
    const off = Math.atan2(near.y - from.y, near.x - from.x) - straight;
    turn -= Math.atan2(Math.sin(off), Math.cos(off)) * 0.8;
    speed = clamp(speed + (far - Math.hypot(near.x - from.x, near.y - from.y)) * 0.25, 7, 26);
  }
  if (error > 2 && (tilt || forehand)) return returnThrow(from, round, 0, false);  // too much wind for that shape: keep it simple
  return best;
}

/* The defender stands well off, to the side or on the thrower's side: the space is beyond the receiver. */
function markFor({ x, y }: Spot): Spot {
  const way = Math.PI + between(-1.9, 1.9), off = between(5.5, 7);
  return { x: x + off * Math.cos(way), y: y + off * Math.sin(way) };
}
const newRound = (): Round => {
  const at = { x: between(14, 32), y: between(-8, 8) };
  return { ...at, mark: markFor(at), wind: between(0, 9), from: between(-Math.PI, Math.PI) };
};

export function runner(from: Spot, to: Spot, time: number, { speed, react }: Player): Spot {
  const far = Math.hypot(to.x - from.x, to.y - from.y);
  const gone = far ? Math.min(far, speed * Math.max(0, time - react)) / far : 0;
  return { x: from.x + (to.x - from.x) * gone, y: from.y + (to.y - from.y) * gone };
}
/* The first point of the flight a player can get to (-1 if none), and where they run: there, or else after the disc. */
function meet(path: Point[], from: Spot, { reach, speed, react }: Player): { at: number; to: Spot } {
  const gap = (p: Point) => Math.hypot(p.x - from.x, p.y - from.y);
  const at = path.findIndex((p, i) => i > 0 && p.z >= LOW && p.z <= HIGH && gap(p) - speed * Math.max(0, p.time - react) <= reach);
  if (at < 0) { const end = path[path.length - 1]; return { at, to: { x: end.x, y: end.y } }; }
  const p = path[at], part = gap(p) > 0.4 ? (gap(p) - 0.4) / gap(p) : 0;  // stop with the disc just in front
  return { at, to: { x: from.x + (p.x - from.x) * part, y: from.y + (p.y - from.y) * part } };
}

/* Who gets there first, or how it missed (measured from where the receiver stood). */
export function judge(path: Point[], round: Spot & { mark: Spot }): { to: Spot; mark: Spot } & ({ caught: number } | { blocked: number; miss: string } | { miss: string }) {
  const us = meet(path, round, RECEIVER), them = meet(path, round.mark, DEFENDER), run = { to: us.to, mark: them.to };
  if (them.at >= 0 && (us.at < 0 || them.at <= us.at)) return { ...run, blocked: them.at, miss: "Blocked! Throw it into space, away from the red defender." };
  if (us.at >= 0) return { ...run, caught: us.at };
  const end = path[path.length - 1], long = end.x - round.x, left = end.y - round.y;
  const [off, way] = Math.abs(long) >= Math.abs(left) ? [long, long > 0 ? "long" : "short"] : [left, left > 0 ? "wide left" : "wide right"];
  return { ...run, miss: `Too far ${way}: ${Math.max(1, Math.round(Math.abs(off)))} m from where they started.` };
}

const windWords = ({ wind, from }: Round) => {
  if (wind < 0.5) return "No wind";
  const ways = ["a tailwind", "blowing left and downfield", "blowing left", "blowing left and back", "a headwind", "blowing right and back", "blowing right", "blowing right and downfield"];
  return `Wind ${wind.toFixed(0)} m/s, ${ways[(Math.round(from / (Math.PI / 4)) + 8) % 8]}`;
};

/* The ways the disc comes back: tilt (degrees, right edge down) and whether it is a forehand. */
const RETURNS: [number, boolean][] = [[-18, false], [18, false], [0, false], [-18, true], [18, true]];

export function startGame(box: HTMLElement) {
  const slider = (id: string, label: string, min: number, max: number, value: number, ends: [string, string]) =>
    `<label class="dg-slider" for="dg-${id}"><span>${label}</span><input type="range" id="dg-${id}" min="${min}" max="${max}" step="1" value="${value}"><small aria-hidden="true"><i>${ends[0]}</i><i>${ends[1]}</i></small></label>`;
  box.innerHTML = `<p class="dg-info" id="dg-info" aria-live="polite"></p>
    <p class="dg-result" role="status">Pull back and let go. Throw into space: the red defender is after it too.</p>
    <canvas class="dg-field" tabindex="0" role="application" aria-label="The pitch, seen from behind the thrower. Pull back down it, like a catapult, and let go to throw. Or use the left and right arrows to aim, up and down for power, and Enter to throw." ></canvas>
    <div class="dg-controls">
      <div class="seg" role="group" aria-label="Kind of throw"><button type="button" data-hand="" class="on" aria-pressed="true">Backhand</button><button type="button" data-hand="1" aria-pressed="false">Forehand</button></div>
      ${slider("tilt", "Tilt", -30, 30, 0, ["left edge down", "right edge down"])}
    </div>
    <p class="note">The disc flies as an UltraStar does in <a href="https://wibolton.github.io/flight-lab/#/complete">Flight Lab</a>: wind-tunnel lift, drag and spin.</p>`;

  const canvas = box.querySelector("canvas")!, g = canvas.getContext("2d")!;
  const result = box.querySelector<HTMLElement>(".dg-result")!, info = box.querySelector<HTMLElement>("#dg-info")!;
  const input = (id: string) => box.querySelector<HTMLInputElement>(`#dg-${id}`)!;
  let round = newRound(), streak = 0, forehand = false, flying = false;
  let chase: { to: Spot; mark: Spot } | null = null;  // where they are running to, once the disc is away
  let path: Point[] = [], shown = 0, holder: "receiver" | "defender" | null = null, drag: { x0: number; y0: number; x: number; y: number } | null = null;
  let aim = 0, power = 16, aiming = false;  // aiming: the trace of the throw being set up is shown

  /* ---------- drawing ---------- */
  let W = 0, H = 0, sky = 0.34;  // how far down the horizon is
  const CAM = { back: 6, up: 3.6 };  // up is set to suit the pitch's shape
  const view = (x: number, y: number, z: number): [number, number, number] => {  // screen x, screen y, pixels per metre
    const k = Math.min(Math.max(W, H * 0.9) * 0.85, H * 1.3) / Math.max(1, x + CAM.back);  // small enough that the thrower's hand is in shot
    return [W / 2 - y * k, H * sky + (CAM.up - z) * k, k];
  };
  const line = (points: [number, number, number][], colour: string, width: number, dash: number[] = []) => {
    g.beginPath(); g.setLineDash(dash);
    points.forEach(([x, y, z], i) => { const [sx, sy] = view(x, y, z); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy); });
    g.strokeStyle = colour; g.lineWidth = width; g.stroke(); g.setLineDash([]);
  };
  const ring = (x: number, y: number, z: number, r: number) => Array.from({ length: 25 }, (_, i) => [x + r * Math.cos((i / 12) * Math.PI), y + r * Math.sin((i / 12) * Math.PI), z] as [number, number, number]);
  const time = () => path[shown]?.time ?? 0;
  const jogged = (a: Spot, b: Spot) => {
    const f = clamp((performance.now() - jog!.start) / JOG, 0, 1);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };
  /* Over the last moment before getting a hand to it, they dive the rest of the way, so the disc ends up within an arm's length. */
  const lunge = (at: Spot, who: "receiver" | "defender"): Spot => {
    if (holder !== who) return at;
    const end = path[path.length - 1], far = Math.hypot(end.x - at.x, end.y - at.y);
    const part = far > 0.5 ? ((far - 0.5) / far) * clamp(1 - (end.time - time()) / 0.4, 0, 1) : 0;
    return { x: at.x + (end.x - at.x) * part, y: at.y + (end.y - at.y) * part };
  };
  const stands = (): Spot => fetch ?? (chase ? lunge(runner(round, chase.to, time(), RECEIVER), "receiver") : jog ? jogged(jog.from, round) : round);
  const guards = (): Spot => (chase ? lunge(runner(round.mark, chase.mark, time(), DEFENDER), "defender") : jog ? jogged(jog.mark, round.mark) : round.mark);
  function shadow(x: number, y: number, r: number) {
    const [sx, sy, k] = view(x, y, 0);
    g.fillStyle = "rgba(0,0,0,.35)"; g.beginPath(); g.ellipse(sx, sy, Math.max(4, r * k), Math.max(2, r * k * 0.35), 0, 0, 7); g.fill();
  }
  function player(who: "receiver" | "defender") {
    const ours = who === "receiver", { x, y } = ours ? stands() : guards(), { reach, react } = ours ? RECEIVER : DEFENDER;
    const colour = ours ? "#14205c" : "#d6322e", to = chase && (ours ? chase.to : chase.mark);
    shadow(x, y, 0.55);
    line(ring(x, y, 0, reach), ours ? "#c8f031" : "#ff8a80", 2, [6, 5]);
    const running = to && time() > react && Math.hypot(to.x - x, to.y - y) > 0.05;
    const fetching = !!returning && returning.z < 0.1;
    const stride = !!jog || (flying && running) || (ours && fetching) ? 0.45 * Math.sin(performance.now() / 70) : 0.3;
    const k = view(x, y, 0)[2], w = Math.max(3, 0.16 * k);
    const hand = !returning && holder === who && shown >= path.length - 1 ? path[path.length - 1] : null;
    // jumping for a high one, getting down for a low one
    const lift = hand ? (hand.z > 2 ? hand.z - 2 : hand.z < 0.9 ? hand.z - 0.9 : 0) : 0, feet = Math.max(0, lift);
    g.lineCap = "round";
    line([[x, y + stride, feet], [x, y, 0.9 + lift], [x, y - stride, feet]], colour, w);
    line([[x, y, 0.9 + lift], [x, y, 1.5 + lift]], colour, w * 1.5);
    line(hand ? [[x, y, 1.4 + lift], [hand.x, hand.y, hand.z]] : [[x, y + 0.55, 1.05], [x, y, 1.4], [x, y - 0.55, 1.05]], colour, w * 0.8);
    const [hx, hy] = view(x, y, 1.75 + lift);
    g.fillStyle = colour; g.beginPath(); g.arc(hx, hy, Math.max(3, 0.19 * k), 0, 7); g.fill();
    g.lineCap = "butt";
  }
  function disc(p: Point) {
    const [n0, n1, n2] = p.n, len = Math.hypot(n1, n0);
    const a = len > 1e-6 ? [-n1 / len, n0 / len, 0] : [0, 1, 0], b = [n1 * a[2] - n2 * a[1], n2 * a[0] - n0 * a[2], n0 * a[1] - n1 * a[0]];
    const r = Math.max(0.24, 9 / view(p.x, p.y, p.z)[2]);  // drawn larger than life, so it can be followed
    g.beginPath();
    ring(0, 0, 0, r).forEach(([c, s], i) => {
      const [sx, sy] = view(p.x + a[0] * c + b[0] * s, p.y + a[1] * c + b[1] * s, p.z + a[2] * c + b[2] * s);
      if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy);
    });
    g.fillStyle = "#c8f031"; g.fill(); g.strokeStyle = "#14205c"; g.lineWidth = 1.5; g.stroke();
  }
  function windArrow() {
    if (round.wind < 0.5) return;
    const len = 14 + round.wind * 4, dx = -Math.sin(round.from) * len, dy = -Math.cos(round.from) * len, x = 48, y = 46;
    g.strokeStyle = g.fillStyle = "#14205c"; g.lineWidth = 4;
    g.beginPath(); g.moveTo(x - dx / 2, y - dy / 2); g.lineTo(x + dx / 2, y + dy / 2); g.stroke();
    const t = Math.atan2(dy, dx);
    g.beginPath(); g.moveTo(x + dx / 2 + 8 * Math.cos(t), y + dy / 2 + 8 * Math.sin(t));
    for (const side of [2.5, -2.5]) g.lineTo(x + dx / 2 + 8 * Math.cos(t + side), y + dy / 2 + 8 * Math.sin(t + side));
    g.fill();
    g.font = "600 13px sans-serif"; g.textAlign = "center"; g.fillText(`${round.wind.toFixed(0)} m/s`, x, 84);
  }
  function sunnySky() {
    const blue = g.createLinearGradient(0, 0, 0, H * sky);
    blue.addColorStop(0, "#5aaeee"); blue.addColorStop(1, "#cdeafd");
    g.fillStyle = blue; g.fillRect(0, 0, W, H);
    const x = W - 42, y = 38;
    for (const [r, colour] of [[30, "rgba(255,226,90,.35)"], [20, "#ffd93b"]] as const) { g.fillStyle = colour; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    g.fillStyle = "rgba(255,255,255,.85)";
    for (const [cx, cy, r] of [[0.34, 0.4, 1], [0.66, 0.62, 0.75]]) for (const [dx, dy, size] of [[-18, 4, 11], [0, -3, 16], [19, 4, 12]]) {
      g.beginPath(); g.arc(W * cx + dx * r, H * sky * cy + dy * r, size * r, 0, 7); g.fill();
    }
  }
  function draw() {
    sunnySky();
    const horizon = H * sky + 2;
    g.fillStyle = "#3d7a52"; g.fillRect(0, horizon, W, H - horizon);
    for (let x = 0; x <= 60; x += 5) line([[x, -18, 0], [x, 18, 0]], "rgba(255,255,255,.28)", x % 10 ? 1 : 2);
    for (const y of [-18, 18]) line([[-2, y, 0], [60, y, 0]], "rgba(255,255,255,.6)", 2);
    const now = returning ?? path[shown];
    if (now) shadow(now.x, now.y, 0.35);  // where it is over the grass
    /* the furthest away is drawn first */
    const flight = () => {
      if (returning) { disc(returning); return; }
      if (!now) {  // waiting in the hand, tipped as the slider says
        const t = (+input("tilt").value * Math.PI) / 180;
        disc({ time: 0, x: 0.5, y: 0, z: 1, n: [0, -Math.sin(t), Math.cos(t)] }); return;
      }
      const flown = path.slice(0, shown + 1);
      line(flown.map((p) => [p.x, p.y, 0]), "rgba(0,0,0,.3)", 3);
      line(flown.map((p) => [p.x, p.y, p.z]), "rgba(255,255,255,.75)", 2);
      line([[now.x, now.y, 0], [now.x, now.y, now.z]], "rgba(255,255,255,.8)", 1.5, [3, 3]);  // how high it is
      disc(now);
    };
    ([[stands().x, () => player("receiver")], [guards().x, () => player("defender")], [now?.x ?? 0.5, flight]] as [number, () => void][])
      .sort((a, b) => b[0] - a[0]).forEach(([, paint]) => paint());
    const at = stands(), [tx, ty] = view(at.x, at.y, 2.3);
    g.font = "700 14px sans-serif"; g.textAlign = "center"; g.fillStyle = "#14205c"; g.fillText(`${Math.round(Math.hypot(at.x, at.y))} m`, tx, ty);
    if (aiming && !flying) { trace(); if (drag) band(drag.x - drag.x0, drag.y - drag.y0); }
    windArrow();
  }
  function band(dx: number, dy: number) {  // the pull, stretched back from the disc
    const [x, y] = view(0.5, 0, 1);
    g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 3; g.lineCap = "round";
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx, y + dy); g.stroke(); g.lineCap = "butt";
    g.beginPath(); g.arc(x + dx, y + dy, 7, 0, 7); g.fillStyle = "#14205c"; g.fill();
  }
  /* Where the disc would go, all the way to the grass. */
  function trace() {
    const way = throwIt({ aim, power, tilt: +input("tilt").value, forehand }, round);
    const part = way.map((p): [number, number, number] => [p.x, p.y, p.z]);
    line(part.map(([x, y]): [number, number, number] => [x, y, 0]), "rgba(0,0,0,.3)", 3);  // the same path on the grass
    const [ex, ey, ez] = part[part.length - 1];
    line([[ex, ey, 0], [ex, ey, ez]], "rgba(255,255,255,.8)", 1.5, [3, 3]);
    shadow(ex, ey, 0.35);
    g.lineCap = "round";
    line(part, "#14205c", 7, [1, 12]); line(part, "#c8f031", 4, [1, 12]);
    g.lineCap = "butt";
  }
  function size() {
    const r = canvas.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    W = r.width; H = r.height; canvas.width = W * d; canvas.height = H * d; g.setTransform(d, 0, 0, d, 0, 0);
    sky = H > W * 0.9 ? 0.26 : 0.34;
    CAM.up = 1 + ((0.8 - sky) * H) / view(0.5, 0, 0)[2];  // the disc waits near the bottom, by the thumb, with room to pull below it; a tall screen looks down more steeply
    draw();
  }
  new ResizeObserver(() => { if (canvas.isConnected) size(); }).observe(canvas);
  const describe = () => { info.textContent = `${windWords(round)}. Receiver ${Math.round(Math.hypot(round.x, round.y))} m away${Math.abs(round.y) < 1.5 ? ", straight ahead" : `, to the ${round.y > 0 ? "left" : "right"}`}.${streak ? ` Catches in a row: ${streak}.` : ""}`; };

  /* ---------- throwing ---------- */
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* After a throw there is a short pause to see how it finished (cut short by starting the next one). Then the receiver throws it back (fetching it first unless they caught it), the lines clear, the receiver
     sets off from where they are (kept in front of the thrower), the defender drops off again, and after a catch the wind changes. */
  let last: { caught: boolean } | null = null, pause = 0;
  let returning: Point | null = null;  // the disc on the grass, or on its way back to the thrower
  let fetch: Spot | null = null;  // where the receiver is, once they set off to pick it up
  let jog: { from: Spot; mark: Spot; start: number } | null = null;  // on the run back into position
  const JOG = 900;  // ms
  let lastReturn = 0;
  function ready() {
    clearTimeout(pause);
    if (!last) { draw(); return; }  // nothing to tidy away, but the hand or tilt may have changed
    const from = stands(), mark = guards(), to = { x: clamp(from.x, 10, 34), y: clamp(from.y, -11, 11) };
    Object.assign(round, to, { mark: markFor(to) }, last.caught ? { wind: between(0, 9), from: between(-Math.PI, Math.PI) } : {});
    last = null; returning = null; fetch = null; path = []; shown = 0; holder = null; chase = null;
    if (!still()) { jog = { from, mark, start: performance.now() }; requestAnimationFrame(jogOn); }
    describe(); draw();
  }
  function jogOn() {
    if (!jog || !canvas.isConnected) return;
    if (performance.now() - jog.start >= JOG) jog = null; else requestAnimationFrame(jogOn);
    draw();
  }
  /* The defender returns a block. Otherwise the receiver does, running to pick the disc up first if it was dropped. */
  function throwBack() {
    if (!last || still()) { ready(); return; }
    const thrown = path, down = path[path.length - 1], from = stands(), blocker = holder === "defender" ? guards() : null;
    const to = holder ? from : { x: down.x, y: down.y };
    const run = holder ? 0 : Math.min(2000, (Math.hypot(to.x - from.x, to.y - from.y) / RECEIVER.speed) * 1000 + 250);
    lastReturn = (lastReturn + 1 + Math.floor(between(0, RETURNS.length - 1))) % RETURNS.length;  // never the same kind twice running
    const home = returnThrow(blocker ?? to, round, ...RETURNS[lastReturn]), flightMs = (home[home.length - 1].time / 1.6) * 1000;  // played a bit faster than life
    const start = performance.now();
    const frame = (now: number) => {
      if (!canvas.isConnected || !last || path !== thrown) return;  // the next throw has been started
      const t = now - start;
      if (t < run) {  // to where it landed
        const f = clamp(t / run, 0, 1);
        fetch = { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f };
        returning = { time: 0, x: to.x, y: to.y, z: 0.03, n: [0, 0, 1] };
      } else {  // and back to the thrower
        if (t - run >= flightMs) { ready(); return; }
        if (!blocker) fetch = to;
        const at = ((t - run) / 1000) * 1.6;
        const p = home.find((q) => q.time >= at) ?? home[home.length - 1], end = home[home.length - 1];
        // the flight ends near the hand, not exactly in it: ease the difference in over the second half, so there is no jump
        const u = clamp(((t - run) / flightMs - 0.5) * 2, 0, 1), ease = u * u * (3 - 2 * u);
        returning = { ...p, x: p.x + (0.5 - end.x) * ease, y: p.y - end.y * ease, z: p.z + (1 - end.z) * ease };
      }
      draw(); requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  function land(outcome: ReturnType<typeof judge>) {
    const hit = "caught" in outcome;
    streak = hit ? streak + 1 : 0;
    result.textContent = "miss" in outcome ? outcome.miss : streak > 1 ? `Caught! That’s ${streak} in a row.` : "Caught!";
    flying = false; last = { caught: hit }; draw();
    pause = window.setTimeout(() => { if (canvas.isConnected) throwBack(); }, 1100);
  }
  function go() {
    if (flying) return;
    ready();
    jog = null;
    flying = true; aiming = false; drag = null; result.textContent = "";
    path = throwIt({ aim, power, tilt: +input("tilt").value, forehand }, round);
    const outcome = judge(path, round);
    chase = { to: outcome.to, mark: outcome.mark };
    holder = "caught" in outcome ? "receiver" : "blocked" in outcome ? "defender" : null;
    const end = "caught" in outcome ? outcome.caught : "blocked" in outcome ? outcome.blocked : null;
    if (end !== null) path = path.slice(0, end + 1);
    if (still()) { shown = path.length - 1; land(outcome); return; }
    const start = performance.now();
    const frame = (now: number) => {
      if (!canvas.isConnected) return;
      shown = 0;
      while (shown < path.length - 1 && path[shown + 1].time <= (now - start) / 1000) shown++;
      draw();
      if (shown < path.length - 1) requestAnimationFrame(frame); else land(outcome);
    };
    requestAnimationFrame(frame);
  }
  /* Show the trace again after a change to the hand or the tilt. */
  const adjusted = () => { if (flying) return; aiming = true; ready(); };
  input("tilt").addEventListener("input", adjusted);
  box.querySelectorAll<HTMLButtonElement>("[data-hand]").forEach((b) => b.addEventListener("click", () => {
    forehand = !!b.dataset.hand;
    box.querySelectorAll<HTMLButtonElement>("[data-hand]").forEach((x) => { const on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); });
    adjusted();
  }));
  /* Pull back like a catapult: the disc goes the opposite way, further for a longer pull. Let go to throw; push back up to think again. */
  const spot = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const pull = (e: PointerEvent) => {
    const p = spot(e), back = p.y - drag!.y0, across = drag!.x0 - p.x;
    Object.assign(drag!, p);
    aiming = back > 20;
    if (aiming) { aim = clamp((Math.atan2(across, back) / RAD) * 0.6, -45, 45); power = clamp(10 + ((Math.hypot(back, across) - 20) / (H * 0.55)) * 14, 10, 24); }
  };
  canvas.addEventListener("pointerdown", (e) => { if (flying) return; const p = spot(e); drag = { x0: p.x, y0: p.y, ...p }; aiming = false; canvas.setPointerCapture(e.pointerId); ready(); });
  canvas.addEventListener("pointermove", (e) => { if (!drag) return; pull(e); draw(); });
  canvas.addEventListener("pointerup", (e) => { if (!drag) return; pull(e); drag = null; if (aiming) go(); else draw(); });
  canvas.addEventListener("pointercancel", () => { drag = null; aiming = false; draw(); });
  canvas.addEventListener("keydown", (e) => {
    const change = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 0.5], ArrowDown: [0, -0.5] } as Record<string, number[]>)[e.key];
    if (!change && e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (flying) return;
    if (!change) { go(); return; }
    aim = clamp(aim + change[0], -45, 45); power = clamp(power + change[1], 10, 24);
    result.textContent = `Aim ${aim ? `${Math.abs(Math.round(aim))}° ${aim > 0 ? "right" : "left"}` : "straight"}, power ${Math.round(((power - 10) / 14) * 100)}%.`;
    adjusted();
  });

  describe(); size();
  box.scrollIntoView({ block: "start" });
}
