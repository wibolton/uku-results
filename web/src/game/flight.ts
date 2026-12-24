/* How an UltraStar flies: the "complete model" from Flight Lab (https://wibolton.github.io/flight-lab/#/complete),
   cut down to the one disc. A rigid spinning disc with wind-tunnel lift, drag and pitching moment (Potts and Crowther 2002,
   as tabulated by Hummel 2003) and Hummel's damping and spin-down, integrated with RK4.
   Axes: x downrange, y to the thrower's left, z up. SI units. */

type V = [number, number, number];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => { const m = Math.hypot(...a); return m > 0 ? mul(a, 1 / m) : [0, 0, 0]; };

type Table = [deg: number, value: number][];
const CL: Table = [[-10, -0.225], [-3, 0], [0, 0.15], [5, 0.45], [10, 0.725], [15, 0.975], [20, 1.2], [25, 1.45], [30, 1.675]];
const CD: Table = [[-10, 0.15], [-3, 0.08], [0, 0.1], [5, 0.15], [10, 0.26], [15, 0.39], [20, 0.57], [25, 0.75], [30, 0.92]];
const CM: Table = [[-10, -0.038], [-5, -0.022], [-3, -0.014], [0, -0.006], [3, -0.006], [6, -0.002], [9, 0], [12, 0.01], [15, 0.022], [20, 0.044], [23, 0.06], [26, 0.084], [30, 0.11]];
/* Straight lines between the points, held at the end values outside them. */
function lookup(table: Table, deg: number) {
  if (deg <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i];
    if (deg <= x1) { const [x0, y0] = table[i - 1]; return y0 + ((y1 - y0) * (deg - x0)) / (x1 - x0); }
  }
  return table[table.length - 1][1];
}

const DISC = { mass: 0.175, diameter: 0.269, area: 0.057, spinInertia: 0.00235, tiltInertia: 0.00122 };
const DAMP = { roll: -0.0125, pitch: -0.0144, spin: -0.0000341 };
const AIR = 1.23, G = 9.7935;

export type Throw = {
  speed: number; launchDeg: number; noseDeg: number; rollDeg: number;  // roll: positive = right edge down
  spin: number; forehand: boolean; height: number;
  windX: number; windY: number;  // the air's own velocity
};

/* State: position (0-2), velocity (3-5), orientation quaternion w x y z (6-9), angular velocity in the disc's axes (10-12). */
type S = number[];
function rotate(s: S, v: V): V {
  const u: V = [s[7], s[8], s[9]], t = cross(u, v), tt = cross(u, t);
  return add(v, mul(add(mul(t, s[6]), tt), 2));
}
function unrotate(s: S, v: V): V {
  return rotate([0, 0, 0, 0, 0, 0, s[6], -s[7], -s[8], -s[9]], v);
}
function derivative(t: Throw, s: S): S {
  const relative: V = [s[3] - t.windX, s[4] - t.windY, s[5]];
  const speed = Math.hypot(...relative);
  const n = rotate(s, [0, 0, 1]), w: V = [s[10], s[11], s[12]], omega = rotate(s, w);
  const vHat = unit(relative), inPlane = sub(relative, mul(n, dot(relative, n)));
  const forward = unit(inPlane), right = cross(forward, n);
  const alpha = speed > 0.01 ? (Math.atan2(-dot(relative, n), Math.hypot(...inPlane)) * 180) / Math.PI : 0;
  const qA = 0.5 * AIR * speed * speed * DISC.area, qAd = qA * DISC.diameter;
  const force = add(add(mul(unit(cross(right, vHat)), qA * lookup(CL, alpha)), mul(vHat, -qA * lookup(CD, alpha))), [0, 0, -DISC.mass * G]);
  const moment = add(add(mul(forward, qAd * DAMP.roll * dot(omega, forward)), mul(right, qAd * (lookup(CM, alpha) + DAMP.pitch * dot(omega, right)))), mul(n, DAMP.spin * dot(omega, n)));
  const m = unrotate(s, moment);
  const { spinInertia: ia, tiltInertia: id, mass } = DISC;
  const [qw, qx, qy, qz] = [s[6], s[7], s[8], s[9]], [x, y, z] = w;
  return [s[3], s[4], s[5], force[0] / mass, force[1] / mass, force[2] / mass,
    (-qx * x - qy * y - qz * z) / 2, (qw * x + qy * z - qz * y) / 2, (qw * y - qx * z + qz * x) / 2, (qw * z + qx * y - qy * x) / 2,
    (m[0] - (ia - id) * y * z) / id, (m[1] + (ia - id) * z * x) / id, m[2] / ia];
}
const step = (s: S, d: S, h: number) => s.map((v, i) => v + d[i] * h);
function rk4(t: Throw, s: S, h: number) {
  const k1 = derivative(t, s), k2 = derivative(t, step(s, k1, h / 2)), k3 = derivative(t, step(s, k2, h / 2)), k4 = derivative(t, step(s, k3, h));
  const next = s.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  const q = Math.hypot(next[6], next[7], next[8], next[9]);
  for (let i = 6; i < 10; i++) next[i] /= q;
  return next;
}
function release(t: Throw): S {
  const rad = Math.PI / 180, launch = t.launchDeg * rad, th = t.noseDeg * rad, ph = t.rollDeg * rad;
  const e1: V = [Math.cos(th), -Math.sin(th) * Math.sin(ph), Math.sin(th) * Math.cos(ph)];
  const n: V = [-Math.sin(th), -Math.cos(th) * Math.sin(ph), Math.cos(th) * Math.cos(ph)];
  const e2 = cross(n, e1);
  // the quaternion of the rotation whose columns are e1, e2, n (its trace stays positive for the angles thrown here)
  const s = 2 * Math.sqrt(1 + e1[0] + e2[1] + n[2]);
  const q = [s / 4, (e2[2] - n[1]) / s, (n[0] - e1[2]) / s, (e1[1] - e2[0]) / s];
  const state = [0, 0, t.height, t.speed * Math.cos(launch), 0, t.speed * Math.sin(launch), ...q, 0, 0, 0];
  const spin = unrotate(state, mul(n, (t.forehand ? 1 : -1) * t.spin));
  state.splice(10, 3, ...spin);
  return state;
}

/* One point of the path: where the disc is, when, and its top face's direction. */
export type Point = { time: number; x: number; y: number; z: number; n: V };

/* The whole flight, from release until it first touches the ground. */
export function fly(t: Throw, dt = 0.01): Point[] {
  let s = release(t), time = 0;
  const at = (): Point => ({ time, x: s[0], y: s[1], z: s[2], n: rotate(s, [0, 0, 1]) });
  const path = [at()];
  while (time < 15) {
    const next = rk4(t, s, dt);
    if (next[2] <= 0 && next[5] <= 0) {
      const f = Math.min(1, Math.max(0, s[2] / Math.max(1e-9, s[2] - next[2])));
      s = step(s, next.map((v, i) => v - s[i]), f); s[2] = 0; time += f * dt;
      path.push(at());
      break;
    }
    s = next; time += dt; path.push(at());
  }
  return path;
}
