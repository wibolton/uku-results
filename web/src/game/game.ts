/* The game behind the "Turnover" page: throw the disc to a receiver in the wind. Loaded only when someone plays. */
import { fly, type Point } from "./flight";

const LOW = 0.2, HIGH = 2.8;  // how high a hand can get to it (m)
/* The receiver and the defenders: how far they reach (m), how fast they run (m/s) and how long they take to react (s).
   A defender reaches as far but starts slower off the mark, so a throw into space beats them. The level sets how fast they run and react. */
type Player = { reach: number; speed: number; react: number };
const RECEIVER: Player = { reach: 1.2, speed: 6, react: 0.3 };
const DEFENDER: Player = { reach: 1.2, speed: 5.4, react: 0.65 };
const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/* The field's axes: x downfield, y to the thrower's left, z up. */
type Spot = { x: number; y: number };
// where the receiver and the defenders stand, how fast the defenders run and react, and the wind: its speed and the way the air moves (radians, 0 = downfield, positive = to the left)
type Round = Spot & { marks: Spot[]; speed: number; react: number; wind: number; from: number };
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

/* It gets harder with every catch in a row, until it is all but impossible: the defenders start nearer, run faster (in the end up to
   a fifth faster than the receiver) and react sooner, and the wind gets up. A second one joins at 6 catches and a third at 22: each time they all
   start 7 m off again and close in to 4 m, the nearest they ever start. */
export function level(streak: number) {
  const n = streak;
  const off = n < 6 ? 8 - n * 0.5 : n < 22 ? Math.max(4, 7 - (n - 6) * 0.2) : Math.max(4, 7 - (n - 22) * 0.25);  // the nearest one starts (m)
  return {
    defenders: n >= 22 ? 3 : n >= 6 ? 2 : 1, off, speed: Math.min(RECEIVER.speed * 1.2, 4.8 + n * 0.07),  // never more than a fifth quicker than the receiver
    react: clamp(0.65 - (n - 22) * 0.025, 0.3, 0.65), gust: n ? Math.min(14, 3 + n * 0.25) : 0,  // still air to start with
  };
}
/* Defenders stand to the side or on the thrower's side, each in their own part of that arc: the space is beyond the receiver. */
function marksFor({ x, y }: Spot, { defenders, off }: ReturnType<typeof level>): Spot[] {
  return Array.from({ length: defenders }, (_, i) => {
    const way = Math.PI - 1.9 + (3.8 * (i + Math.random())) / defenders, far = between(off, off + 0.8);
    return { x: x + far * Math.cos(way), y: y + far * Math.sin(way) };
  });
}
const windFor = (gust: number) => ({ wind: between(gust * 0.4, gust), from: between(-Math.PI, Math.PI) });
const newRound = (): Round => {
  const at = { x: between(20, 38), y: between(-8, 8) }, now = level(0);
  return { ...at, marks: marksFor(at, now), speed: now.speed, react: now.react, ...windFor(now.gust) };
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
export function judge(path: Point[], round: Spot & { marks: Spot[]; speed: number; react: number }): { to: Spot; marks: Spot[] } & ({ caught: number } | { blocked: number; by: number; miss: string } | { miss: string }) {
  const us = meet(path, round, RECEIVER), them = round.marks.map((mark) => meet(path, mark, { ...DEFENDER, speed: round.speed, react: round.react }));
  const run = { to: us.to, marks: them.map((t) => t.to) };
  const by = them.reduce((first, t, i) => (t.at >= 0 && (first < 0 || t.at < them[first].at) ? i : first), -1);
  if (by >= 0 && (us.at < 0 || them[by].at <= us.at)) return { ...run, blocked: them[by].at, by, miss: `Blocked! Throw it into space, away from the red defender${them.length > 1 ? "s" : ""}.` };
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

/* The best run of catches, kept in this browser (where it allows that). */
const BEST = "turnover-best";
const stored = () => { try { return Math.max(0, Math.floor(Number(localStorage.getItem(BEST)) || 0)); } catch { return 0; } };

export function startGame(box: HTMLElement) {
  const slider = (id: string, label: string, min: number, max: number, value: number, ends: [string, string]) =>
    `<label class="dg-slider" for="dg-${id}"><span>${label}</span><input type="range" id="dg-${id}" min="${min}" max="${max}" step="1" value="${value}"><small aria-hidden="true"><i>${ends[0]}</i><i>${ends[1]}</i></small></label>`;
  box.innerHTML = `<p class="note dg-how">It gets harder with every catch in a row, and a miss sends you back to the start. The dashed line shows the throw with no wind, so allow for the wind yourself.</p>
    <p class="dg-info" id="dg-info" aria-live="polite"></p>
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
  let round = newRound(), streak = 0, best = stored(), forehand = false, flying = false;
  let chase: { to: Spot; marks: Spot[] } | null = null;  // where they are running to, once the disc is away
  let path: Point[] = [], shown = 0, holder: "receiver" | number | null = null, drag: { x0: number; y0: number; x: number; y: number } | null = null;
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
  const lunge = (at: Spot, who: "receiver" | number): Spot => {
    if (holder !== who) return at;
    const end = path[path.length - 1], far = Math.hypot(end.x - at.x, end.y - at.y);
    const part = far > 0.5 ? ((far - 0.5) / far) * clamp(1 - (end.time - time()) / 0.4, 0, 1) : 0;
    return { x: at.x + (end.x - at.x) * part, y: at.y + (end.y - at.y) * part };
  };
  const defender = (): Player => ({ ...DEFENDER, speed: round.speed, react: round.react });
  const stands = (): Spot => fetch ?? (chase ? lunge(runner(round, chase.to, time(), RECEIVER), "receiver") : jog ? jogged(jog.from, round) : round);
  const guards = (): Spot[] => round.marks.map((mark, i) => (chase ? lunge(runner(mark, chase.marks[i], time(), defender()), i) : jog ? jogged(jog.marks[i], mark) : mark));
  function shadow(x: number, y: number, r: number) {
    const [sx, sy, k] = view(x, y, 0);
    g.fillStyle = "rgba(0,0,0,.35)"; g.beginPath(); g.ellipse(sx, sy, Math.max(4, r * k), Math.max(2, r * k * 0.35), 0, 0, 7); g.fill();
  }
  function player(who: "receiver" | number, at: Spot, leaving = false) {
    const ours = who === "receiver", { x, y } = at, { reach, react } = ours ? RECEIVER : defender();
    const colour = ours ? "#14205c" : "#d6322e", to = !chase || leaving ? null : who === "receiver" ? chase.to : chase.marks[who];
    shadow(x, y, 0.55);
    if (!leaving) line(ring(x, y, 0, reach), ours ? "#c8f031" : "#ff8a80", 2, [6, 5]);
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
    const len = 14 + round.wind * 4, dx = -Math.sin(round.from) * len, dy = -Math.cos(round.from) * len, x = W / 2, y = 40;  // top centre, clear of the flag, with the speed beside it
    g.strokeStyle = g.fillStyle = "#14205c"; g.lineWidth = 4;
    g.beginPath(); g.moveTo(x - dx / 2, y - dy / 2); g.lineTo(x + dx / 2, y + dy / 2); g.stroke();
    const t = Math.atan2(dy, dx);
    g.beginPath(); g.moveTo(x + dx / 2 + 8 * Math.cos(t), y + dy / 2 + 8 * Math.sin(t));
    for (const side of [2.5, -2.5]) g.lineTo(x + dx / 2 + 8 * Math.cos(t + side), y + dy / 2 + 8 * Math.sin(t + side));
    g.fill();
    g.font = "600 13px sans-serif"; g.textAlign = "center"; g.fillText(`${round.wind.toFixed(0)} m/s`, x + 62, y + 5);
  }
  /* Which way the wind blows and how hard: a flag by the left edge of the pitch and pale lines drifting across it. */
  const SIDE = 19;  // the flag stands just off the pitch, beyond the left touchline (m from the middle)
  const flagAt = () => Math.max(12, (view(0, 0, 0)[2] * CAM.back * (SIDE + 3.2)) / Math.max(1, W / 2 - 8) - CAM.back);  // as near as keeps the cloth in shot
  function flag() {
    const at = flagAt(), y = SIDE, c = Math.cos(round.from), s = Math.sin(round.from);
    const lift = clamp(round.wind / 7, 0.12, 1), flat = Math.sqrt(1 - (lift < 1 ? (1 - lift) ** 2 : 0));  // hangs when light, stands out when strong
    const wave = still() ? 0 : performance.now() / 1000;
    const pole = () => line([[at, y, 0], [at, y, 5]], "#e9eef5", 3);
    shadow(at, y, 0.3);
    if (c < 0) pole();  // blowing towards the thrower, the cloth is in front of the pole; blowing away, behind it
    const edge = (top: number) => Array.from({ length: 7 }, (_, i): [number, number, number] => {
      const f = i / 6, along = f * 3.2 * flat, ripple = Math.sin(wave * (3 + round.wind) - f * 6) * 0.16 * f * lift;
      const x = at + c * along - s * ripple;
      // Only the wind across the pitch moves it left or right on screen: left alone, perspective would draw a flag blowing
      // away from the thrower towards the middle, whichever way it leant.
      return [x, (y + s * along + c * ripple) * (view(at, 0, 0)[2] / view(x, 0, 0)[2]), top - f * 3.2 * (1 - lift) * 0.8];
    });
    g.beginPath();
    [...edge(5), ...edge(3.6).reverse()].forEach(([a, b, z], i) => { const [sx, sy] = view(a, b, z); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy); });
    g.closePath(); g.fillStyle = "#ff9f1c"; g.fill(); g.strokeStyle = "#14205c"; g.lineWidth = 1; g.stroke();
    if (c >= 0) pole();
  }
  function windLines() {
    if (round.wind < 0.5) return;
    const c = Math.cos(round.from), s = Math.sin(round.from), gone = still() ? 0 : (performance.now() / 1000) * round.wind;
    const wrap = (v: number, lo: number, size: number) => lo + ((((v - lo) % size) + size) % size);
    const count = Math.round(5 + round.wind * 2), long = 0.4 + round.wind * 0.3;
    for (let i = 0; i < count; i++) {
      const x = wrap((i * 17.3) % 40 + c * gone, 0, 40), y = wrap((i * 11.7) % 32 + s * gone, -16, 32), z = 1.5 + (i % 4) * 0.8;
      line([[x, y, z], [x + c * long, y + s * long, z]], `rgba(255,255,255,${(0.15 + round.wind * 0.04).toFixed(2)})`, 2);
    }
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
    windLines();
    const ours = stands(), red = guards(), off = jog ? jog.leaving.map((l) => jogged(l.from, l.to)) : [];
    ([[flagAt(), flag], [ours.x, () => player("receiver", ours)], ...red.map((at, i) => [at.x, () => player(i, at)]),
      ...off.map((at) => [at.x, () => player(-1, at, true)]), [now?.x ?? 0.5, flight]] as [number, () => void][])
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
  /* Where the disc would go in still air, all the way to the grass: allowing for the wind is up to the thrower. */
  function trace() {
    const way = throwIt({ aim, power, tilt: +input("tilt").value, forehand }, { ...round, wind: 0 });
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
  const describe = () => { info.textContent = `${windWords(round)}. Receiver ${Math.round(Math.hypot(round.x, round.y))} m away${Math.abs(round.y) < 1.5 ? ", straight ahead" : `, to the ${round.y > 0 ? "left" : "right"}`}.${streak ? ` Catches in a row: ${streak}.` : ""}${best > streak ? ` Best: ${best}.` : ""}`; };

  /* ---------- throwing ---------- */
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* After a throw there is a short pause to see how it finished (cut short by starting the next one). Then the receiver throws it back (fetching it first unless they caught it), the lines clear, the receiver
     sets off from where they are (kept in front of the thrower) and the defenders drop off again, as near as the level says. The wind changes after a catch, and after a miss
     that ends a run; otherwise it stays, so a throw can be tried again. Extra defenders jog on from the side, or off it. */
  let last: { newWind: boolean } | null = null, pause = 0;
  let returning: Point | null = null;  // the disc on the grass, or on its way back to the thrower
  let fetch: Spot | null = null;  // where the receiver is, once they set off to pick it up
  let jog: { from: Spot; marks: Spot[]; leaving: { from: Spot; to: Spot }[]; start: number } | null = null;  // on the run back into position
  const JOG = 900;  // ms
  let lastReturn = 0;
  function ready() {
    clearTimeout(pause);
    if (!last) { draw(); return; }  // nothing to tidy away, but the hand or tilt may have changed
    const from = stands(), marks = guards(), to = { x: clamp(from.x, 15, 40), y: clamp(from.y, -11, 11) }, now = level(streak);
    const side = (at: Spot): Spot => ({ x: at.x, y: at.y < 0 ? -22 : 22 }), fresh = marksFor(to, now);
    Object.assign(round, to, { marks: fresh, speed: now.speed, react: now.react }, last.newWind ? windFor(now.gust) : {});
    last = null; returning = null; fetch = null; path = []; shown = 0; holder = null; chase = null;
    if (!still()) {
      jog = { from, marks: fresh.map((at, i) => marks[i] ?? side(at)), leaving: marks.slice(fresh.length).map((at) => ({ from: at, to: side(at) })), start: performance.now() };
      requestAnimationFrame(jogOn);
    }
    describe(); draw();
  }
  function jogOn() {
    if (!jog || !canvas.isConnected) return;
    if (performance.now() - jog.start >= JOG) jog = null; else requestAnimationFrame(jogOn);
    draw();
  }
  /* The defender who blocked it returns it. Otherwise the receiver does, running to pick the disc up first if it was dropped. */
  function throwBack() {
    if (!last || still()) { ready(); return; }
    const thrown = path, down = path[path.length - 1], from = stands(), blocker = typeof holder === "number" ? guards()[holder] : null;
    const to = holder !== null ? from : { x: down.x, y: down.y };
    const run = holder !== null ? 0 : Math.min(2000, (Math.hypot(to.x - from.x, to.y - from.y) / RECEIVER.speed) * 1000 + 250);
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
    const newWind = hit || streak > 0;
    streak = hit ? streak + 1 : 0;
    if (streak > best) { best = streak; try { localStorage.setItem(BEST, String(best)); } catch { /* not kept */ } }
    result.textContent = "miss" in outcome ? outcome.miss : streak > 1 ? `Caught! That’s ${streak} in a row.` : "Caught!";
    flying = false; last = { newWind }; draw();
    pause = window.setTimeout(() => { if (canvas.isConnected) throwBack(); }, 1100);
  }
  function go() {
    if (flying) return;
    ready();
    jog = null;
    flying = true; aiming = false; drag = null; result.textContent = "";
    path = throwIt({ aim, power, tilt: +input("tilt").value, forehand }, round);
    const outcome = judge(path, round);
    chase = { to: outcome.to, marks: outcome.marks };
    holder = "caught" in outcome ? "receiver" : "blocked" in outcome ? outcome.by : null;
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

  /* The wind keeps blowing between throws. */
  function breeze() {
    if (!canvas.isConnected) return;
    if (!flying && !jog && !returning) draw();
    requestAnimationFrame(breeze);
  }
  describe(); size();
  if (!still()) requestAnimationFrame(breeze);
  box.scrollIntoView({ block: "start" });
}
