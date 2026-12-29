// Zook physics for any design. No page code here, so it can be tested without a browser.
// A design is a tree of parts in one shared space: +z forward, +y up, +x left, metres.
//   part = { id, parent, kind: 'blob' | 'eye', a: [x,y,z] attach point, b: [x,y,z] tip,
//            w, d: half width and half depth, square 0-1, point 0-1, twist (radians), colour, pattern,
//            image, fit, ratio (a picture on the part, see pictures.js), frame (the body only, see FRAMES),
//            move: 'none' | 'one' | 'two', phase 0-1, path: [[forward, up], ...] relative to the tip }
// The body is the part with no parent; its a and b are the ends of its long axis.
// 'one' pivots the part where it is attached. 'two' also bends the part it hangs from, like hip and knee.
// act (optional) is what a part and everything beyond it does on a left click in the deathmatch, see ACTS.
// Nothing moves the body directly: motors bend the joints and friction at the feet does the rest.

export const STEP = 1 / 120;
const WORLD = 1;
export const WORLD_GROUPS = (WORLD << 16) | 0xffff;
const zookGroups = team => { const me = 2 << team; return (me << 16) | (0xffff & ~me); }; // a Zook's own parts pass through each other, but not through another team's

// Motor strength. Softer legs sag; much stiffer ones make four-legged Zooks topple.
export const TUNING = { stiffness: 60000, damping: 500, spiderStiffness: 200000, spiderDamping: 900, swivelStiffness: 3000, swivelDamping: 100, socketMass: 1.5, socketInertia: 0.2, grip: 1.4, density: 42, steadiness: 8, iterations: 16, maxTurn: 25, furthest: 2.96, topSpin: 80, jump: 4.5, pace: 2.2, weakest: 0.42, solids: 16, limbSolids: 4 };

export const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
export const sub = (p, q) => add(p, q, -1);
export const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
export const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
export const len = p => Math.hypot(...p);
export const unit = p => { const l = len(p) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };
const xyz = p => ({ x: p[0], y: p[1], z: p[2] });
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// The part's own directions: along (attach to tip), side and front.
export function axes(p) {
  const along = unit(sub(p.b, p.a));
  const ref = Math.abs(along[0]) > 0.95 ? [0, 0, 1] : [1, 0, 0];
  const front = unit(cross(ref, along)), side = cross(along, front);
  const c = Math.cos(p.twist || 0), s = Math.sin(p.twist || 0);
  return { along, side: add(side.map(v => v * c), front, s), front: add(front.map(v => v * c), side, -s) };
}
// A point on the skin. u goes 0-1 around, v goes 0 (attach end) to 1 (tip).
const pow = (v, e) => Math.sign(v) * Math.abs(v) ** e;
export function skin(p, u, v, ax = axes(p)) {
  const e = 1 - 0.8 * (p.square || 0), t = (v - 0.5) * Math.PI, r = Math.cos(t) ** e;
  const y = pow(Math.sin(t), e), taper = 1 - (p.point || 0) * 0.85 * (y + 1) / 2;
  const x = pow(Math.cos(u * 2 * Math.PI), e) * r * taper * p.w, z = pow(Math.sin(u * 2 * Math.PI), e) * r * taper * p.d;
  const mid = add(p.a, sub(p.b, p.a), 0.5 + y / 2);
  return add(add(mid, ax.side, x), ax.front, z);
}

// ---------- body frames ----------
// The bean is the plain rounded shape above. Every other frame is a row of cross-sections from tail (y = -1) to nose (y = 1).
// at(y) gives [half width, middle height, reach up, reach down], as shares of the part's w and d.
// ys are the sections to draw. crisp frames have hard edges there. pieces are the runs of ys that are each solid with no hollows,
// because physics shapes can't have dents. square and point are where those sliders start.
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
const mix = (a, b, t) => a + (b - a) * clamp(t, 0, 1), even = v => [v, 0, v, v];
const arc = (y, mid, r) => Math.sqrt(Math.max(0, 1 - ((y - mid) / r) ** 2));
const ANT = [[-0.56, 0.44, 1], [0.12, 0.28, 0.62], [0.68, 0.32, 0.78]], WAISTS = [-0.13, 0.38];
export const FRAMES = {
  bean: { name: 'Bean', square: 0, point: 0 },
  crate: { name: 'Crate', square: 0.9, point: 0, crisp: true, ys: [-1, 1], at: () => even(1) },
  barrel: { name: 'Barrel', square: 0, point: 0, crisp: true, ys: [-1, 1], at: () => even(1) },
  wedge: { name: 'Wedge', square: 0.9, point: 0, crisp: true, ys: [-1, -0.3, 1], at: y => { const top = mix(1, -0.75, (y + 0.3) / 1.3); return [1, (top - 1) / 2, (top + 1) / 2, (top + 1) / 2]; } },
  beetle: { name: 'Beetle', square: 0, point: 0, ys: range(-Math.PI / 2, Math.PI / 2, 14).map(Math.sin), at: y => { const q = arc(y, 0, 1); return [q, -0.6, 1.6 * q, 0.4 * Math.sqrt(q)]; } },
  dart: { name: 'Dart', square: 0.5, point: 0, crisp: true, ys: [-1, 1], at: y => { const t = (y + 1) / 2; return [mix(1, 0.06, t), 0, mix(1, 0.25, t), mix(1, 0.25, t)]; } },
  ant: { name: 'Ant', square: 0, point: 0, ys: range(-1, 1, 32).concat(WAISTS).sort((a, b) => a - b), cuts: WAISTS, at: y => even(Math.max(Math.abs(y) < 0.7 ? 0.24 : 0, ...ANT.map(([m, r, s]) => s * arc(y, m, r)))) },
  bone: { name: 'Bone', square: 0.6, point: 0, crisp: true, ys: [-1, -0.6, -0.4, 0.4, 0.6, 1], cuts: [-0.4, 0.4], at: y => { const t = (Math.abs(y) - 0.4) / 0.2; return [mix(0.36, 1, t), 0, mix(0.6, 1, t), mix(0.6, 1, t)]; } },
};
const frameOf = p => FRAMES[p.frame]?.at ? FRAMES[p.frame] : null;
// The cross-section at y in metres: half width, middle height, reach up, reach down.
export function section(p, y) {
  const f = frameOf(p), e = 1 - 0.8 * (p.square || 0), taper = 1 - (p.point || 0) * 0.85 * (y + 1) / 2;
  const [w, c, up, down] = f ? f.at(y) : even(Math.max(0, 1 - Math.abs(y) ** (2 / e)) ** (e / 2));
  return [w * p.w * taper, c * p.d * taper, up * p.d * taper, down * p.d * taper];
}
export function ring(p, y, around, ax = axes(p)) {
  const e = 1 - 0.8 * (p.square || 0), [w, c, up, down] = section(p, y), mid = add(p.a, sub(p.b, p.a), 0.5 + y / 2);
  return range(0, 1, around).map(u => { const h = -pow(Math.sin(u * 2 * Math.PI), e); return add(add(mid, ax.side, pow(Math.cos(u * 2 * Math.PI), e) * w), ax.front, -(c + h * (h > 0 ? up : down))); });
}
// Rows of points to draw a framed body with, as { v, points }. Hard edges get their row twice so the shading doesn't smear.
export function rows(p, around) {
  const f = frameOf(p), ax = axes(p); if (!f) return null;
  const cap = y => { const [, c] = section(p, y), at = add(add(p.a, sub(p.b, p.a), 0.5 + y / 2), ax.front, -c); return { v: (y + 1) / 2, points: Array(around + 1).fill(at) }; };
  const all = f.ys.flatMap(y => { const r = { v: (y + 1) / 2, points: ring(p, y, around, ax) }; return f.crisp ? [r, r] : [r]; });
  return [cap(f.ys[0]), ...all, cap(f.ys.at(-1))];
}
// Points on the skin, in groups that are each solid with no hollows.
export function hulls(p, around = 12, up = 7) {
  const f = frameOf(p), ax = axes(p);
  if (!f) { const out = []; for (let j = 0; j <= up; j++) for (let i = 0; i < (j % up ? around : 1); i++) out.push(skin(p, i / around, j / up, ax)); return [out]; }
  const ends = [-1, ...(f.cuts || []), 1], few = f.ys.length > 20 ? f.ys.filter((y, i) => i % 2 === 0 || f.cuts.includes(y)) : f.ys;
  return ends.slice(1).map((hi, i) => few.filter(y => y >= ends[i] && y <= hi).flatMap(y => ring(p, y, around, ax).slice(1)));
}
export const hull = (p, around, up) => hulls(p, around, up).flat();
// Where a point sits in a body, whatever its frame: y along it, and nx, nh as shares of the way out to the skin.
export function locate(p, q) {
  const ax = axes(p), d = sub(q, add(p.a, sub(p.b, p.a), 0.5)), y = clamp(dot(d, ax.along) / (len(sub(p.b, p.a)) / 2), -0.95, 0.95);
  const [w, c, up, down] = section(p, y), h = -dot(d, ax.front) - c, e = 1 - 0.8 * (p.square || 0);
  const nx = dot(d, ax.side) / Math.max(w, 1e-3), nh = h / Math.max(h > 0 ? up : down, 1e-3);
  return { y, nx, nh, k: (Math.abs(nx) ** (2 / e) + Math.abs(nh) ** (2 / e)) ** (e / 2) };
}
// The point at the same place in p, k of the way out to its skin.
export function place(p, { y, nx, nh }, k) {
  const ax = axes(p), [w, c, up, down] = section(p, y), e = 1 - 0.8 * (p.square || 0), was = (Math.abs(nx) ** (2 / e) + Math.abs(nh) ** (2 / e)) ** (e / 2), s = was > 1e-6 ? k / was : 0;
  return add(add(add(p.a, sub(p.b, p.a), 0.5 + y / 2), ax.side, nx * s * w), ax.front, -(c + nh * s * (nh > 0 ? up : down)));
}
export const lowest = parts => Math.min(...parts.flatMap(p => hull(p).map(q => q[1])));

// Where a foot path is at time t. Every point gets the same time, so more points means slower there.
export function pathAt(path, t) {
  const n = path.length, k = (((t % 1) + 1) % 1) * n, i = Math.floor(k) % n, f = k - Math.floor(k), p = path[i], q = path[(i + 1) % n];
  return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
}
export const stepPath = (stride, lift) => [[.5, 0], [.25, 0], [0, 0], [-.25, 0], [-.5, 0], [-.28, 1], [.28, 1]].map(([f, u]) => [f * stride, u * lift]);

// ---------- left-click actions ----------
// act = { kind, to: [x,y,z] how far a punch goes, axis: 0-2 and angle: what a swing or spin turns about and how far, power 0-1, delay (seconds) }
// Only the deathmatch uses them. Everywhere else the parts are stuck on as usual, so an action changes nothing there.
export const ACTS = { punch: 'Punch', swing: 'Swing', spin: 'Spin' };
export const MAX_ACTS = 8, MAX_REACH = 0.8, SPIN_TIME = 0.9;
export const newAct = (o = {}) => ({ kind: 'punch', to: [0, 0, 0.35], axis: 0, angle: 1.4, power: 0.6, delay: 0, ...o });
const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
// A lower leg moves with the part above it, so an action on it belongs to that part.
export const actPart = (p, byId) => p.move === 'two' && byId[p.parent]?.parent != null ? byId[p.parent] : p;
// Where a point of an acting part ends up at k (0 resting, 1 fully out).
export function acted(p, q, k = 1) {
  const { act } = p; if (act.kind === 'punch') return add(q, act.to, k);
  const a = (act.kind === 'spin' ? Math.sign(act.angle || 1) * Math.PI * 2 : act.angle) * k, n = AXES[act.axis], v = sub(q, p.a), c = Math.cos(a), s = Math.sin(a);
  return add(p.a, add(add(v.map(x => x * c), cross(n, v), s), n, dot(n, v) * (1 - c)));
}
// Seconds between clicks. Strong and far-reaching actions take longer to be ready again.
export const cooldown = parts => Math.max(1.1, ...parts.filter(p => p.act && p.parent != null).map(({ act: a }) => 0.6 + a.power * 1.3 + (a.kind === 'punch' ? len(a.to) * 0.8 : a.kind === 'swing' ? Math.abs(a.angle) * 0.2 : 0.9) + a.delay));

// Works out which joints a moving part needs, or null if it can't move.
export function rig(part, byId) {
  const parent = byId[part.parent];
  if (!parent || part.move === 'none') return null;
  const two = part.move === 'two' && parent.parent != null;
  const H = two ? parent.a : part.a, K = two ? part.a : null, F = part.b, hf = sub(F, H);
  const reach = Math.hypot(hf[0], hf[2]);
  // Usual leg: swings in the plane that holds "forward" and the line from hip to foot.
  let n = cross([0, 0, 1], hf), swivels = false;
  n = len(n) < 0.05 ? [1, 0, 0] : unit(n); if (n[0] < 0) n = n.map(v => -v);
  if (two) {
    const line = unit(hf), k = sub(K, H), bend = add(k, line, -dot(k, line));
    // Spider leg: the knee sticks out sideways, so the hip turns to step and the knee lifts.
    if (reach > 0.12 && Math.abs(dot(bend, n)) > len(bend) * 0.7 && len(bend) > 0.03) swivels = true;
  } else if (reach > 0.08) swivels = true;
  if (swivels) n = unit(cross([0, 1, 0], [hf[0], 0, hf[2]]));
  // In the plane: u and v are its directions, with turning from u to v positive about n.
  const u = swivels ? unit([hf[0], 0, hf[2]]) : unit(cross([0, 1, 0], n)), v = cross(n, u);
  const flat = p => [dot(p, u), dot(p, v)];
  const f2 = flat(hf), out = dot(hf, n);
  const r = { part, parent, two, H, K, F, n, u, v, swivels, f2, out, hf };
  if (two) {
    const k2 = flat(sub(K, H)), s2 = [f2[0] - k2[0], f2[1] - k2[1]];
    r.l1 = Math.hypot(...k2); r.l2 = Math.hypot(...s2);
    if (r.l1 < 0.04 || r.l2 < 0.04) return rig({ ...part, move: 'one' }, byId);
    r.a1 = Math.atan2(k2[1], k2[0]); r.a2 = Math.atan2(s2[1], s2[0]);
    const c = f2[0] * k2[1] - f2[1] * k2[0];
    // Nearly straight legs: bend the knee forward, or upward on spider legs.
    r.bend = Math.abs(c) > 0.004 ? Math.sign(c) : swivels ? 1 : Math.sign(f2[0] * dot([0, 0, 1], v) - f2[1] * dot([0, 0, 1], u)) || 1;
  }
  return r;
}
// Joint angles (swivel, hip, knee) that take the foot to `offset` from its designed place. aim turns the hip.
export function solve(r, offset, aim = 0) {
  if (!r.swivels) { // plane swings; the swivel only steers
    const t = [r.f2[0] + dot(offset, r.u), r.f2[1] + dot(offset, r.v)];
    return bend(r, t, aim);
  }
  const c = Math.cos(aim), s = Math.sin(aim), o = [offset[0] * c + offset[2] * s, offset[1], offset[2] * c - offset[0] * s];
  const t = add(r.hf, o), flatR = Math.sqrt(Math.max(t[0] ** 2 + t[2] ** 2 - r.out ** 2, 0.0004));
  const turn = wrap(Math.atan2(t[0], t[2]) - Math.atan2(r.hf[0], r.hf[2]));
  return bend(r, [flatR, r.v[1] * t[1]], clamp(turn, -1.2, 1.2));
}
function bend(r, t, swivel) {
  const at = Math.atan2(t[1], t[0]);
  if (!r.two) return [swivel, wrap(at - Math.atan2(r.f2[1], r.f2[0])), 0];
  const { l1, l2 } = r, d = clamp(Math.hypot(...t), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.004);
  const lead = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)), k = at + r.bend * lead;
  const s = Math.atan2(d * Math.sin(at) - l1 * Math.sin(k), d * Math.cos(at) - l1 * Math.cos(k)), hip = wrap(k - r.a1);
  return [swivel, hip, wrap(s - r.a2 - hip)];
}

// A body with a great many solids stuck to it would make a contest take minutes to work out. Past `most`, the ones that sit closest
// together are joined into one solid, which looks the same from outside when they overlap. Returns the joined ones; the solids they
// replace are marked gone, all but the first, whose place they take (`from`).
function crowded(list, most) {
  if (list.length <= most) return [];
  const box = s => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; s.pts.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }); return { ...s, from: s, all: [s], lo, hi }; };
  const size = (a, b) => [0, 1, 2].reduce((v, i) => v * (Math.max(a.hi[i], b.hi[i]) - Math.min(a.lo[i], b.lo[i])), 1), left = list.map(box);
  while (left.length > most) {
    let best = null, cost = Infinity;
    for (let i = 0; i < left.length; i++) for (let j = i + 1; j < left.length; j++) { const a = left[i], b = left[j], c = size(a, b) - Math.max(size(a, a), size(b, b)) + (a.grip === b.grip ? 0 : 1e3); if (c < cost) { cost = c; best = [i, j]; } }
    const [b] = left.splice(best[1], 1), a = left[best[0]];
    a.all.push(...b.all); a.mass += b.mass; a.grip = Math.max(a.grip, b.grip); a.lo = a.lo.map((v, i) => Math.min(v, b.lo[i])); a.hi = a.hi.map((v, i) => Math.max(v, b.hi[i]));
  }
  return left.filter(s => s.all.length > 1).map(s => { for (const q of s.all) if (q !== s.from) q.gone = true; return { b: s.b, part: s.part, from: s.from, mass: s.mass, grip: s.grip, pts: s.all.flatMap(q => q.pts) }; });
}

// ---------- muscle ----------
// hans's rule: faster legs push less hard. Every limb has the same muscle, to spend on speed or on force. Up to an ordinary walking
// pace it has its full strength, and past that it loses strength as the foot is told to move faster. The physics can't cap a motor, so
// the foot grips less instead: a leg can't push or pull harder than its foot holds on. The power of 1.5 comes from measuring: a
// Spindle at twice its usual speed then pushes about half as hard, and races as well as before.
export const footSpeed = (part, speed) => part.path.reduce((n, p, i, all) => { const q = all[(i + 1) % all.length]; return n + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0) * speed; // metres a second
export const strength = (part, speed) => clamp((TUNING.pace / Math.max(footSpeed(part, speed), 0.01)) ** 1.5, TUNING.weakest, 1);
const gripFor = k => Math.max(0, (TUNING.grip + 1) * k - 1); // against ground of grip 1, k times the usual hold: the physics takes the middle of the two

const reachOf = P => Math.sqrt(P.reduce((q, _, i) => i % 3 ? q : Math.max(q, P[i] ** 2 + P[i + 1] ** 2 + P[i + 2] ** 2), 0));
export const FOUL = 'Bad faith tactics detected', FLIGHT = 5; // hans's rule: more than this many seconds off the ground, and a Zook is out

export class Zook {
  // heading turns the whole Zook about its origin (radians, 0 faces +z). Zooks in one world need different teams to bump into each other.
  constructor(R, world, design, x = 0, z = 0, { heading = 0, team = 0, actions = false } = {}) {
    this.air = this.down = 0; this.drift = null; this.skins = []; this.tied = false; this.team = team; this.go = null; this.acts = []; this.joints = []; this.ready = 0; this.lunge = 0; this.limp = false;
    this.world = world; this.design = design; this.cycle = 0; this.turn = 0; this.walk = 1; this.hover = false; this.fallen = 0;
    const T = TUNING, { parts } = design, byId = this.byId = Object.fromEntries(parts.map(p => [p.id, p]));
    const root = parts.find(p => p.parent == null);
    this.base = -lowest(parts) + 0.03;
    const hs = Math.sin(heading), hc = Math.cos(heading), facing = { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, groups = zookGroups(team);
    const place = p => [p[0] * hc + p[2] * hs + x, p[1] + this.base, p[2] * hc - p[0] * hs + z];
    // Which parts bend, and at which joint.
    this.limbs = []; const joint = {};
    for (const p of parts) {
      const r = rig(p, byId); if (!r) continue;
      if (joint[p.id] || (r.two && joint[r.parent.id])) continue; // already driven by another limb
      r.anchorPart = r.two ? byId[r.parent.parent] : r.parent;
      const top = r.two ? r.parent : p; joint[top.id] = { r, role: 'hip' }; if (r.two) joint[p.id] = { r, role: 'knee' };
      this.limbs.push(r);
    }
    // One rigid body per joint; parts with no joint are stuck to their parent.
    this.bodies = []; this.partBody = {}; this.colliders = [];
    const make = origin => { const o = place(origin), rb = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...o).setRotation(facing).setCanSleep(false).setAngularDamping(0.4)); const b = { rb, origin, pts: [] }; this.bodies.push(b); return b; };
    const connect = (p, q, at, axis) => {
      const j = world.createImpulseJoint(R.JointData.revolute(xyz(sub(at, p.origin)), xyz(sub(at, q.origin)), xyz(axis)), p.rb, q.rb, true);
      j.configureMotorModel(R.MotorModel.AccelerationBased); this.joints.push({ p, q, at, axis, slide: false }); return j;
    };
    const slide = (p, q, at, axis) => { const j = world.createImpulseJoint(R.JointData.prismatic(xyz(sub(at, p.origin)), xyz(sub(at, q.origin)), xyz(axis)), p.rb, q.rb, true); this.joints.push({ p, q, at, axis, slide: true }); return j; };
    // The joint an action moves on. Every part beyond it comes along.
    const mount = (p, on) => {
      const { act } = p, b = make(p.a), punch = act.kind === 'punch', far = len(act.to), axis = punch ? unit(act.to) : AXES[act.axis], j = punch ? slide(on, b, p.a, axis) : connect(on, b, p.a, axis);
      if (punch) j.setLimits(0, far); else if (act.kind === 'swing') j.setLimits(Math.min(0, act.angle), Math.max(0, act.angle));
      const beyond = q => [q, ...parts.filter(c => c.parent === q.id).flatMap(beyond)], lever = Math.max(0.15, ...beyond(p).map(q => len(sub(q.b, p.a))));
      this.acts.push({ act, j, link: this.joints.at(-1), body: b, far: punch ? far : act.angle, lever, phase: 'rest', t: 0 }); return b;
    };
    const mid = add(root.a, sub(root.b, root.a), 0.5);
    this.power = new Map(); const made = []; // the solids to build, in order
    const visit = p => {
      const j = joint[p.id], acts = actions && p.act && p !== root && j?.role !== 'knee' && this.acts.length < MAX_ACTS; let b;
      const on = acts ? mount(p, this.partBody[p.parent]) : this.partBody[p.parent];
      if (p === root) b = make(mid);
      else if (!j) b = on;
      else if (j.role === 'knee') { b = make(p.a); j.r.knee = connect(this.partBody[p.parent], b, p.a, j.r.n); }
      else {
        const socket = make(p.a); b = make(p.a); socket.socket = true; // nothing to see, so recordings skip it
        if (acts) { on.socket = true; on.rb.setAdditionalMassProperties(1.5, xyz([0, 0, 0]), xyz([0.2, 0.2, 0.2]), { x: 0, y: 0, z: 0, w: 1 }, true); }
        const i = T.socketInertia; socket.rb.setAdditionalMassProperties(T.socketMass, xyz([0, 0, 0]), xyz([i, i, i]), { x: 0, y: 0, z: 0, w: 1 }, true);
        j.r.swivel = connect(on, socket, p.a, [0, 1, 0]); j.r.hip = connect(socket, b, p.a, j.r.n);
      }
      this.partBody[p.id] = b;
      const solids = hulls(p), size = len(sub(p.b, p.a)) / 2;
      const power = this.power.set(p.id, j ? strength(j.r.part, design.speed) : this.power.get(p.parent) ?? 1).get(p.id); // see muscle
      const foot = j && (j.role === 'knee' || !j.r.two), mass = clamp(4.19 * size * p.w * p.d * T.density, p === root ? 4 : acts && !j ? 1.5 : j ? 0.6 : 0.05, 30); this.mass = (this.mass || 0) + mass;
      for (const solid of solids) {
        const pts = solid.flatMap(q => sub(q, b.origin)); b.pts.push(...pts);
        made.push({ b, part: p, pts, mass: mass / solids.length, grip: foot || (acts && !j) || this.sticky?.has(p.parent) ? gripFor(power) : Math.min(0.5, gripFor(power)) });
      }
      if (foot || (acts && !j) || this.sticky?.has(p.parent)) (this.sticky ??= new Set()).add(p.id);
      for (const c of parts) if (c.parent === p.id) visit(c);
    };
    visit(root); this.root = this.partBody[root.id];
    for (const s of this.bodies.flatMap(b => crowded(made.filter(s => s.b === b), b === this.root ? T.solids : T.limbSolids))) made.splice(made.indexOf(s.from), 1, s); // see crowded()
    for (const s of made) {
      const shape = !s.gone && R.ColliderDesc.convexHull(new Float32Array(s.pts)); if (!shape) continue; shape.setMass(s.mass).setFriction(s.grip).setCollisionGroups(groups);
      if (actions) shape.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(120);
      const c = world.createCollider(shape, s.b.rb); this.skins.push(c); if (actions) this.colliders.push({ handle: c.handle, part: s.part, body: s.b });
    }
    this.torso = this.root.rb; this.torso.setAngularDamping(T.steadiness);
    this.mid = mid; this.R = R; if (actions) { this.wait = cooldown(parts); for (const a of this.acts) this.hold(a, 0); for (const a of this.acts) a.on = this.under(a.body); }
  }
  under(b) { const out = new Set([b]); for (const l of this.joints) if (out.has(l.p)) out.add(l.q); return out; } // a body and all that hang from it
  remove() { for (const b of this.bodies) this.world.removeRigidBody(b.rb); }
  position() { return this.torso.translation(); }
  // True once the physics has failed for this Zook and a part of it is nowhere. It is out of any contest from then on.
  broken() { return this.bodies.some(({ rb }) => { const t = rb.translation(), q = rb.rotation(); return !Number.isFinite(t.x + t.y + t.z + q.x + q.y + q.z + q.w); }); }
  // What the Zook rests on: 2 for the ground or anything else in the arena, 1 for only another Zook, 0 for nothing.
  touching() {
    for (const b of this.bodies) {
      if (b.socket) continue; const y = b.rb.translation().y, P = b.pts, r = b.reach ??= reachOf(P); if (y - r > 0.02) continue;
      const q = b.rb.rotation(), yx = 2 * (q.x * q.y + q.w * q.z), yy = 1 - 2 * (q.x * q.x + q.z * q.z), yz = 2 * (q.y * q.z - q.w * q.x);
      for (let i = 0; i < P.length; i += 3) if (y + yx * P[i] + yy * P[i + 1] + yz * P[i + 2] < 0.02) return 2;
    }
    let hit = 0; // its own parts never collide with each other, so every contact is with something else
    for (const c of this.skins) { this.world.contactPairsWith(c, o => { const kind = (o.collisionGroups() >>> 16) & WORLD ? 2 : 1; if (hit < kind) this.world.contactPair(c, o, m => { if (m.numSolverContacts() > 0) hit = kind; }); }); if (hit === 2) return 2; }
    return hit;
  }
  // Call this after every step of the world. It counts how long the Zook has been off the ground, and keeps it honest while it is:
  // with nothing to push against, only gravity can change how the Zook as a whole moves. Thrashing limbs used to leak a little push
  // on every step, which was enough to fly.
  settle() {
    if (this.hover) { this.air = this.down = 0; this.drift = null; return; }
    const on = this.touching(), was = this.drift; this.drift = null;
    // A tap on the ground doesn't restart the count: that takes a tenth of a second of standing. On top of a rival, the count waits.
    if (on === 2) { this.down += STEP; if (this.down > 0.1) this.air = this.down = 0; } else if (!on) this.air += STEP;
    if (on) return;
    // How the whole Zook was moving, then how it may move: on from where it was, or for a jump, no faster than legs could throw it.
    const M = this.bodies.map(({ rb }) => rb.mass()), all = M.reduce((n, m) => n + m, 0), V = this.bodies.map(({ rb }) => { const v = rb.linvel(); return [v.x, v.y, v.z]; });
    const mean = list => [0, 1, 2].map(k => list.reduce((n, v, i) => n + v[k] * M[i], 0) / all), now = mean(V), to = was && !this.tied ? [was[0], was[1] - 9.81 * STEP, was[2]] : now.map((v, k) => clamp(v, -9, k === 1 ? TUNING.jump : 9));
    if (!Number.isFinite(now[0] + now[1] + now[2])) return;
    const own = V.map(v => { const d = sub(v, now), l = len(d); return l > 9 ? d.map(c => c * 9 / l) : d; }), left = mean(own); // limbs, as they move about the middle
    this.bodies.forEach(({ rb }, i) => rb.setLinvel(xyz(add(to, sub(own[i], left))), true)); this.drift = to;
  }
  // How far the rearmost point of the whole body has got along z.
  tail() {
    let m = Infinity;
    for (const b of this.bodies) {
      if (b.socket) continue; const o = b.rb.translation().z, P = b.pts, r = b.reach ??= reachOf(P);
      if (o - r >= m) continue;
      const q = b.rb.rotation(), zx = 2 * (q.x * q.z - q.w * q.y), zy = 2 * (q.y * q.z + q.w * q.x), zz = 1 - 2 * (q.x * q.x + q.y * q.y);
      for (let i = 0; i < P.length; i += 3) { const z = o + zx * P[i] + zy * P[i + 1] + zz * P[i + 2]; if (z < m) m = z; }
    }
    return m;
  }
  forward() { const q = this.torso.rotation(); return { x: 2 * (q.x * q.z + q.w * q.y), z: 1 - 2 * (q.x * q.x + q.y * q.y) }; }
  upright() { const q = this.torso.rotation(); return 1 - 2 * (q.x * q.x + q.z * q.z); }
  setHover(R, on) {
    this.hover = on; this.hoverY = this.position().y; this.hoverTo = this.base + this.mid[1] + 0.6;
    this.torso.setBodyType(on ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Dynamic, true);
  }
  // ---------- steering by hand, and actions ----------
  // go: 1 forward to -1 back. turn: 1 left to -1 right. The legs do the walking. Few leg designs can back up or turn on the spot by themselves,
  // so while a Zook has its feet down it gets a push for those two. `down` says whether there is ground under it.
  steer(go, turn, down = true) {
    this.go = clamp(go, -1, 1); turn = clamp(turn, -1, 1); this.walk = Math.min(1, Math.abs(this.go) + Math.abs(turn));
    const f = this.forward(), now = Math.atan2(f.x, f.z), y = this.torso.angvel().y, up = this.upright();
    if (turn || this.aim == null) this.aim = now + turn * 0.35; const off = wrap(this.aim - now); // lets go of the turn: keeps the way it faces
    this.turn = clamp(turn ? turn * (this.go ? 0.55 : 1) : off * 1.3, -1, 1);
    if (down && !this.limp && this.limbs.length && up > 0.5 && this.position().y < this.base + this.mid[1] + 0.25) {
      const size = Math.sqrt(15 / Math.max(this.mass, 8)), want = turn ? turn * 2.3 * size : this.go ? clamp(off * 3, -1.5, 1.5) : 0;
      this.torso.applyTorqueImpulse({ x: 0, y: clamp(want - y, -2, 2) * this.mass * STEP * 4, z: 0 }, true);
      const v = this.torso.linvel(), n = Math.hypot(f.x, f.z) || 1, along = (v.x * f.x + v.z * f.z) / n;
      if (this.go < 0) { const push = clamp(this.go * 0.9 * size - along, -1, 1) * this.mass * STEP * 9; this.torso.applyImpulse({ x: f.x / n * push, y: 0, z: f.z / n * push }, true); }
    }
    this.actuate();
  }
  // How far a joint has moved: metres along it, or radians round it.
  measure({ p, q, at, axis, slide }) {
    const a = p.rb.rotation(), b = q.rb.rotation();
    if (slide) { const o = add(v3(p.rb.translation()), turned(a, sub(at, p.origin))), e = add(v3(q.rb.translation()), turned(b, sub(at, q.origin))); return dot(sub(e, o), turned(a, axis)); }
    const x = a.w * b.x - a.x * b.w - a.y * b.z + a.z * b.y, y = a.w * b.y + a.x * b.z - a.y * b.w - a.z * b.x, z = a.w * b.z - a.x * b.y + a.y * b.x - a.z * b.w, w = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
    return wrap(2 * Math.atan2(x * axis[0] + y * axis[1] + z * axis[2], w));
  }
  hold(a, to) { a.j.configureMotorModel(this.R.MotorModel.AccelerationBased); a.j.configureMotorPosition(to, TUNING.stiffness, TUNING.damping); }
  // Sets off every action at once. The strength is shared between them, so more actions don't make a stronger Zook.
  strike() {
    if (this.ready > 0 || this.limp) return false; this.ready = this.wait;
    for (const a of this.acts) Object.assign(a, { phase: 'wait', t: a.act.delay });
    if (!this.acts.length) { // a Zook with no action throws itself forward a little
      this.lunge = 0.45; const f = this.forward(), n = Math.hypot(f.x, f.z) || 1;
      this.drift = null; for (const { rb } of this.bodies) { const v = rb.linvel(); rb.setLinvel({ x: v.x + f.x / n * 2.6, y: v.y + 1.1, z: v.z + f.z / n * 2.6 }, true); }
    }
    return true;
  }
  work() {
    this.ready = Math.max(0, this.ready - STEP); this.lunge = Math.max(0, this.lunge - STEP);
    const FB = this.R.MotorModel.ForceBased;
    for (const a of this.acts) {
      if (a.phase === 'rest') continue; a.t -= STEP; if (a.t > 0 && a.phase !== 'back') continue;
      const { act, j, far, lever } = a, F = (500 + 2300 * act.power) / Math.sqrt(this.acts.length);
      if (a.phase === 'wait') {
        a.phase = 'out'; j.configureMotorModel(FB);
        if (act.kind === 'punch') { a.t = 0.32; j.configureMotorPosition(far * 1.6, F / far, F / 9); }
        else if (act.kind === 'swing') { a.t = 0.42; j.configureMotorPosition(far * 1.3, F * lever * 0.6 / Math.abs(far), F * lever * 0.6 / 16); }
        else { a.t = SPIN_TIME; const w = (7 + 11 * act.power) * Math.sign(far || 1); j.configureMotorVelocity(w, F * lever * 0.5 / Math.abs(w)); }
      } else if (a.phase === 'out') { a.phase = 'back'; a.from = this.measure(a.link); a.t = 0.4; }
      if (a.phase === 'back') { this.hold(a, a.from * Math.max(0, a.t) / 0.4); if (a.t <= 0) { a.phase = 'rest'; this.hold(a, 0); } }
    }
  }
  striking(body) { return this.acts.some(a => a.phase === 'out' && a.on.has(body)); }
  // Knocked out: every joint goes slack.
  slacken() { this.limp = true; for (const r of this.limbs) for (const j of [r.swivel, r.hip, r.knee]) j?.configureMotorPosition(0, 0, 2); for (const a of this.acts) a.j.configureMotorPosition(0, 0, 2); }
  // Moves the whole Zook, as it is, to stand level at a spot, facing the same way or `heading`.
  put(x, z, heading = null, ground = 0) {
    const p = v3(this.torso.translation()), q = this.torso.rotation(), f = this.forward(), h = heading ?? Math.atan2(f.x, f.z), to = { x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) };
    const d = times(to, { x: -q.x, y: -q.y, z: -q.z, w: q.w }), at = [x, ground + this.base + this.mid[1] + 0.12, z], none = { x: 0, y: 0, z: 0 };
    for (const { rb } of this.bodies) { const o = add(at, turned(d, sub(v3(rb.translation()), p))); rb.setTranslation(xyz(o), true); rb.setRotation(times(d, rb.rotation()), true); rb.setLinvel(none, true); rb.setAngvel(none, true); }
    this.fallen = 0; this.air = this.down = 0; this.drift = null;
  }
  // Foot offset from its designed place, before steering turns the hip.
  offset(r, t = this.cycle + (r.part.phase || 0)) {
    const [f, u] = pathAt(r.part.path, t), side = Math.sign(Math.round(r.hf[0] * 50 + r.H[0] * 50));
    const k = this.go === null ? clamp(1 - this.turn * side * (this.design.sharp ?? 1.4), -1, 1) * this.walk : clamp(this.go - this.turn * side * Math.max(0.8, this.design.sharp ?? 1.4), -1, 1);
    return [0, u * this.walk * (this.go !== null && k < 0 ? 1.4 : 1), f * k];
  }
  drive(target) {
    if (target && !this.hover) {
      const p = this.position(), f = this.forward(), dx = target.x - p.x, dz = target.z - p.z;
      const bearing = Math.atan2(f.z * dx - f.x * dz, f.x * dx + f.z * dz); // positive = target on the left
      this.turn = clamp(bearing * 1.3, -1, 1); this.walk = 1;
    } else { this.turn = 0; this.walk = this.hover ? 1 : 0; }
    if (this.hover) {
      const p = this.position(), f = this.forward(), a = Math.atan2(f.x, f.z);
      this.hoverY += (this.hoverTo - this.hoverY) * 0.02;
      this.torso.setNextKinematicTranslation({ x: p.x, y: this.hoverY, z: p.z });
      this.torso.setNextKinematicRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
    }
    this.actuate();
  }
  actuate() {
    for (const b of this.bodies) { // nothing on a Zook moves faster than this, even if a joint jams
      const { rb } = b, v = b.vel = rb.linvel(), q = Math.hypot(v.x, v.y, v.z); if (q > 9 && !this.drift) rb.setLinvel({ x: v.x * 9 / q, y: v.y * 9 / q, z: v.z * 9 / q }, true);
      const w = rb.angvel(), k = Math.hypot(w.x, w.y, w.z), m = TUNING.topSpin / k; if (k > TUNING.topSpin) rb.setAngvel({ x: w.x * m, y: w.y * m, z: w.z * m }, true);
    }
    if (this.wait) this.work(); if (this.limp) return;
    this.cycle = (this.cycle + this.design.speed * STEP) % 1;
    const T = TUNING;
    for (const r of this.limbs) {
      const front = clamp((r.H[2] - this.mid[2]) * 4, -1, 1); // front legs aim into the turn, back legs out of it
      // No joint is ever asked to turn past `furthest` (170 degrees) either way. The physics can't tell one side of half a turn from the
      // other, and would spin the limb without end. A path that goes all the way round swings back instead.
      // Joints can only turn so fast, so an awkward design stumbles instead of being flung into the air.
      const now = r.now ??= [0, 0, 0], [s, h, k] = solve(r, this.offset(r), this.turn * 0.5 * front * (this.go ?? 1)).map((v, i) => now[i] += clamp(clamp(v, -T.furthest, T.furthest) - now[i], -T.maxTurn * STEP, T.maxTurn * STEP));
      const kp = r.swivels ? T.spiderStiffness : T.stiffness, kd = r.swivels ? T.spiderDamping : T.damping; // sideways legs carry more leverage
      r.swivel.configureMotorPosition(s, r.swivels ? kp : T.swivelStiffness, r.swivels ? kd : T.swivelDamping);
      r.hip.configureMotorPosition(h, kp, kd); r.knee?.configureMotorPosition(k, kp, kd);
    }
    this.fallen = this.upright() < 0.35 && !this.hover ? this.fallen + STEP : 0;
  }
}

const v3 = p => [p.x, p.y, p.z];
const turned = (q, p) => { const u = [q.x, q.y, q.z], t = cross(u, p).map(v => v * 2); return add(add(p, t, q.w), cross(u, t)); };
const times = (a, b) => ({ x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z });

export function makeWorld(R, ground = true) {
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP; world.integrationParameters.numSolverIterations = TUNING.iterations;
  if (ground) world.createCollider(R.ColliderDesc.cuboid(60, 0.5, 60).setTranslation(0, -0.5, 0).setFriction(1).setCollisionGroups(WORLD_GROUPS));
  return world;
}
