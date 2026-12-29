// Zook physics for any design. No page code here, so it can be tested without a browser.
// A design is a tree of parts in one shared space: +z forward, +y up, +x left, metres.
//   part = { id, parent, kind: 'blob' | 'eye', a: [x,y,z] attach point, b: [x,y,z] tip,
//            w, d: half width and half depth, square 0-1, point 0-1, twist (radians), colour, pattern,
//            move: 'none' | 'one' | 'two', phase 0-1, path: [[forward, up], ...] relative to the tip }
// The body is the part with no parent; its a and b are the ends of its long axis.
// 'one' pivots the part where it is attached. 'two' also bends the part it hangs from, like hip and knee.
// Nothing moves the body directly: motors bend the joints and friction at the feet does the rest.

export const STEP = 1 / 120;
const WORLD = 1;
export const WORLD_GROUPS = (WORLD << 16) | 0xffff;
const zookGroups = team => { const me = 2 << team; return (me << 16) | (0xffff & ~me); }; // a Zook's own parts pass through each other, but not through another team's

// Motor strength. Softer legs sag; much stiffer ones make four-legged Zooks topple.
export const TUNING = { stiffness: 60000, damping: 500, spiderStiffness: 200000, spiderDamping: 900, swivelStiffness: 3000, swivelDamping: 100, socketMass: 1.5, socketInertia: 0.2, grip: 1.4, density: 42, steadiness: 8, iterations: 16, maxTurn: 25 };

export const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
export const sub = (p, q) => add(p, q, -1);
export const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
export const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
export const len = p => Math.hypot(...p);
export const unit = p => { const l = len(p) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };
const xyz = p => ({ x: p[0], y: p[1], z: p[2] });
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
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
export function hull(p, around = 12, up = 7) {
  const out = [], ax = axes(p);
  for (let j = 0; j <= up; j++) for (let i = 0; i < (j % up ? around : 1); i++) out.push(skin(p, i / around, j / up, ax));
  return out;
}
export const lowest = parts => Math.min(...parts.flatMap(p => hull(p).map(q => q[1])));

// Where a foot path is at time t. Every point gets the same time, so more points means slower there.
export function pathAt(path, t) {
  const n = path.length, k = (((t % 1) + 1) % 1) * n, i = Math.floor(k) % n, f = k - Math.floor(k), p = path[i], q = path[(i + 1) % n];
  return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
}
export const stepPath = (stride, lift) => [[.5, 0], [.25, 0], [0, 0], [-.25, 0], [-.5, 0], [-.28, 1], [.28, 1]].map(([f, u]) => [f * stride, u * lift]);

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

export class Zook {
  // heading turns the whole Zook about its origin (radians, 0 faces +z). Zooks in one world need different teams to bump into each other.
  constructor(R, world, design, x = 0, z = 0, { heading = 0, team = 0 } = {}) {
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
    this.bodies = []; this.partBody = {};
    const make = origin => { const o = place(origin), rb = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...o).setRotation(facing).setCanSleep(false).setAngularDamping(0.4)); const b = { rb, origin, pts: [] }; this.bodies.push(b); return b; };
    const connect = (p, q, at, axis) => {
      const j = world.createImpulseJoint(R.JointData.revolute(xyz(sub(at, p.origin)), xyz(sub(at, q.origin)), xyz(axis)), p.rb, q.rb, true);
      j.configureMotorModel(R.MotorModel.AccelerationBased); return j;
    };
    const mid = add(root.a, sub(root.b, root.a), 0.5);
    const visit = p => {
      const j = joint[p.id]; let b;
      if (p === root) b = make(mid);
      else if (!j) b = this.partBody[p.parent];
      else if (j.role === 'knee') { b = make(p.a); j.r.knee = connect(this.partBody[p.parent], b, p.a, j.r.n); }
      else {
        const socket = make(p.a), on = this.partBody[p.parent]; b = make(p.a); socket.socket = true; // nothing to see, so recordings skip it
        const i = T.socketInertia; socket.rb.setAdditionalMassProperties(T.socketMass, xyz([0, 0, 0]), xyz([i, i, i]), { x: 0, y: 0, z: 0, w: 1 }, true);
        j.r.swivel = connect(on, socket, p.a, [0, 1, 0]); j.r.hip = connect(socket, b, p.a, j.r.n);
      }
      this.partBody[p.id] = b;
      const pts = hull(p).flatMap(q => sub(q, b.origin)); b.pts.push(...pts);
      const size = len(sub(p.b, p.a)) / 2;
      const shape = R.ColliderDesc.convexHull(new Float32Array(pts));
      const foot = j && (j.role === 'knee' || !j.r.two), mass = clamp(4.19 * size * p.w * p.d * T.density, p === root ? 4 : j ? 0.6 : 0.05, 30);
      if (shape) world.createCollider(shape.setMass(mass).setFriction(foot || this.sticky?.has(p.parent) ? T.grip : 0.5).setCollisionGroups(groups), b.rb);
      if (foot || this.sticky?.has(p.parent)) (this.sticky ??= new Set()).add(p.id);
      for (const c of parts) if (c.parent === p.id) visit(c);
    };
    visit(root); this.root = this.partBody[root.id]; this.torso = this.root.rb; this.torso.setAngularDamping(T.steadiness);
    this.mid = mid;
  }
  remove() { for (const b of this.bodies) this.world.removeRigidBody(b.rb); }
  position() { return this.torso.translation(); }
  // How far the rearmost point of the whole body has got along z.
  tail() {
    let m = Infinity;
    for (const b of this.bodies) {
      if (b.socket) continue; const o = b.rb.translation().z, P = b.pts, r = b.reach ??= Math.sqrt(P.reduce((q, _, i) => i % 3 ? q : Math.max(q, P[i] ** 2 + P[i + 1] ** 2 + P[i + 2] ** 2), 0));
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
  // Foot offset from its designed place, before steering turns the hip.
  offset(r, t = this.cycle + (r.part.phase || 0)) {
    const [f, u] = pathAt(r.part.path, t), side = Math.sign(Math.round(r.hf[0] * 50 + r.H[0] * 50));
    const k = clamp(1 - this.turn * side * (this.design.sharp ?? 1.4), -1, 1) * this.walk;
    return [0, u * this.walk, f * k];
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
    for (const { rb } of this.bodies) { // nothing on a Zook moves faster than this, even if a joint jams
      const v = rb.linvel(), q = Math.hypot(v.x, v.y, v.z); if (q > 9) rb.setLinvel({ x: v.x * 9 / q, y: v.y * 9 / q, z: v.z * 9 / q }, true);
    }
    this.cycle = (this.cycle + this.design.speed * STEP) % 1;
    const T = TUNING;
    for (const r of this.limbs) {
      const front = clamp((r.H[2] - this.mid[2]) * 4, -1, 1); // front legs aim into the turn, back legs out of it
      // Joints can only turn so fast, so an awkward design stumbles instead of being flung into the air.
      const now = r.now ??= [0, 0, 0], [s, h, k] = solve(r, this.offset(r), this.turn * 0.5 * front).map((v, i) => now[i] += clamp(wrap(v - now[i]), -T.maxTurn * STEP, T.maxTurn * STEP));
      const kp = r.swivels ? T.spiderStiffness : T.stiffness, kd = r.swivels ? T.spiderDamping : T.damping; // sideways legs carry more leverage
      r.swivel.configureMotorPosition(s, r.swivels ? kp : T.swivelStiffness, r.swivels ? kd : T.swivelDamping);
      r.hip.configureMotorPosition(h, kp, kd); r.knee?.configureMotorPosition(k, kp, kd);
    }
    this.fallen = this.upright() < 0.35 && !this.hover ? this.fallen + STEP : 0;
  }
}

export function makeWorld(R) {
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP; world.integrationParameters.numSolverIterations = TUNING.iterations;
  world.createCollider(R.ColliderDesc.cuboid(60, 0.5, 60).setTranslation(0, -0.5, 0).setFriction(1).setCollisionGroups(WORLD_GROUPS));
  return world;
}
