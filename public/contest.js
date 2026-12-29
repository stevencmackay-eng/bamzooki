// The contests. Matches and practice runs both use this file, so a Zook behaves the same in each.
// Nobody steers. In sprint and hurdles every Zook has its own lane, and the lanes are laid out like spokes that meet in the middle.
// In the block push the lanes are side by side. Each lane is worked out by itself, along +z from its start line at 0, and only put
// in its place when it is drawn.
// Sumo puts two Zooks in one ring, where they can push each other.
import { Zook, FOUL, FLIGHT, makeWorld, hull, cross, STEP, WORLD_GROUPS } from './zook.js';
import { describeFight } from './fight.js';

export const MAX_PLAYERS = 8;
export const EVENTS = {
  sprint: { name: 'Sprint', rule: 'First to get its whole body into the middle wins.', limit: 30, length: 10 },
  hurdles: { name: 'Hurdles', rule: 'Climb three hurdles. First to get its whole body into the middle wins.', limit: 40, length: 10, hurdles: [2.5, 5, 7.5] },
  push: { name: 'Block push', rule: 'Push the heavy block as far as you can in 10 seconds.', limit: 10, block: 0.1 },
  sumo: { name: 'Sumo', rule: 'Push the other Zook out of the ring. After 30 seconds, the Zook nearest the centre wins.', limit: 30, pairs: true },
  tug: { name: 'Tug of war', rule: 'Pull the red flag over the line on your side. After 30 seconds, the side it is on wins.', limit: 30, pairs: true, pull: 3 },
  fight: { name: 'Deathmatch', rule: 'Last Zook standing wins.', live: true }, // steered by the players, see fight.js. Always the last of a match, so it isn't in ORDER
};
export const ORDER = ['sprint', 'hurdles', 'push', 'sumo', 'tug'];
export const LEVELS = [...ORDER, 'fight'], MAX_ROUNDS = 5; // every contest a match can have, in the order they are played
export const PLAN = Object.fromEntries(LEVELS.map(e => [e, 1])); // rounds of each contest. The host sets this in the lobby, and 0 leaves a contest out
export const cleanPlan = v => Object.fromEntries(LEVELS.map(e => { const n = v && Object.hasOwn(v, e) ? v[e] : PLAN[e]; return [e, Number.isInteger(n) && n >= 0 && n <= MAX_ROUNDS ? n : PLAN[e]]; }));
// The rounds a match will have, as [{ event, nth, of }]. Contests for pairs are left out when somebody would have no opponent.
export const roundsFor = (plan, players) => LEVELS.filter(e => !EVENTS[e].pairs || players % 2 === 0).flatMap(event => Array.from({ length: plan[event] }, (_, i) => ({ event, nth: i + 1, of: plan[event] })));
export const titleOf = ({ event, nth, of }) => EVENTS[event].name + (of > 1 ? `, round ${nth} of ${of}` : '');
export const MIDDLE = 3.5; // radius of the finishing circle
export const LANE = 2.8; // metres between the lanes of the block push
export const HURDLE = { width: 3.6, height: 0.13, depth: 0.12 };
export const BLOCK = { w: 1.5, h: 0.7, l: 0.7, mass: 14, grip: 0.45 };
const NOWHERE = 400, STUCK = 8, SETTLE = 0.7; // seconds without getting anywhere before a run ends, and seconds shown after it ends

const front = d => Math.max(...d.parts.flatMap(p => hull(p).map(q => q[2])));
const middle = d => { const r = d.parts.find(p => p.parent == null); return (r.a[2] + r.b[2]) / 2; };
// Both Zooks start the same distance from the centre, with a gap between their noses. Long Zooks get a bigger ring.
export function sumoRing(designs) { const gap = Math.max(...designs.map(d => front(d) - middle(d))) + 0.3; return { gap, radius: Math.max(2.5, gap + 1) }; }

// Tug of war: two Zooks back to back, with a rope between the back ends of their bodies. The hooks start the same distance
// from the centre, far enough apart that nothing trailing behind one Zook touches the other.
const hook = d => { const r = d.parts.find(p => p.parent == null), end = r.a[2] < r.b[2] ? r.a : r.b; return [0, 1, 2].map(i => end[i] - (r.a[i] + r.b[i]) / 2); };
export function tugRope(designs) { const hooks = designs.map(hook), rear = d => Math.min(...d.parts.flatMap(p => hull(p).map(q => q[2]))) - middle(d); return { hooks, half: Math.max(...designs.map((d, i) => hooks[i][2] - rear(d))) + 0.5 }; }

// One heat: a single Zook in a race, or two in sumo and tug of war.
export class Contest {
  // start: how far through their step the Zooks begin, from 0 to 1. Without it, every round of a contest would go exactly the same way.
  constructor(R, event, designs, start = 0) {
    this.event = event; this.rules = EVENTS[event]; this.time = 0; this.over = this.done = false;
    const world = this.world = makeWorld(R);
    const box = (rb, w, h, l, grip, mass) => { const c = R.ColliderDesc.cuboid(w / 2, h / 2, l / 2).setFriction(grip).setCollisionGroups(WORLD_GROUPS); if (mass) c.setMass(mass); world.createCollider(c, rb); };
    const player = (zook, more) => ({ zook, block: null, best: -Infinity, moved: 0, state: 'run', time: null, ...more });
    if (this.rules.pull) { // the first Zook pulls towards +z, the second towards -z
      const { hooks, half } = this.rope = tugRope(designs);
      this.players = designs.map((d, i) => { const z = half - hooks[i][2] - middle(d); return player(new Zook(R, world, d, 0, i ? -z : z, { heading: i ? Math.PI : 0, team: i })); });
      const [a, b] = this.players.map(p => p.zook.torso), v = p => ({ x: p[0], y: p[1], z: p[2] });
      const from = this.ends(); world.createImpulseJoint(R.JointData.rope(Math.hypot(...from[0].map((c, i) => c - from[1][i])), v(hooks[0]), v(hooks[1])), a, b, true); for (const p of this.players) p.zook.tied = true;
    } else if (this.rules.pairs) {
      this.ring = sumoRing(designs); const { gap } = this.ring;
      this.players = designs.map((d, i) => player(new Zook(R, world, d, 0, i ? gap + middle(d) : -gap - middle(d), { heading: i ? Math.PI : 0, team: i })));
    } else {
      const [d] = designs;
      for (const z of this.rules.hurdles || []) box(world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, HURDLE.height / 2, z)), HURDLE.width, HURDLE.height, HURDLE.depth, 0.9);
      let block = null;
      if (this.rules.block) { block = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, BLOCK.h / 2, this.rules.block + BLOCK.l / 2).setCanSleep(false)); box(block, BLOCK.w, BLOCK.h, BLOCK.l, BLOCK.grip, BLOCK.mass); }
      this.players = [player(new Zook(R, world, d, 0, -front(d)), { block })];
    }
    for (const p of this.players) p.zook.cycle = start;
  }
  ends() { // where the rope is tied, in the world
    return this.players.map((p, i) => { const q = p.zook.torso.rotation(), t = p.zook.position(), h = this.rope.hooks[i], u = [q.x, q.y, q.z], c = cross(u, h), c2 = cross(u, c); return [t.x, t.y, t.z].map((v, k) => v + h[k] + 2 * (q.w * c[k] + c2[k])); });
  }
  step() {
    if (this.failed()) return;
    const { players, over } = this, spots = this.rules.pairs && players.map(p => p.zook.position());
    players.forEach((p, i) => p.zook.drive(over ? null : this.rope ? { x: 0, z: i ? -60 : 60 } : spots ? spots[1 - i] : { x: 0, z: (this.rules.length || 30) + 6 }));
    this.world.step(); this.time += STEP; if (this.failed()) return; for (const p of players) p.zook.settle(); if (this.flew()) return;
    if (this.rules.pairs) for (const p of players) p.wild = Math.max(...p.zook.bodies.map(({ rb }) => { const w = rb.angvel(); return Math.hypot(w.x, w.y, w.z); }));
    if (!over) { if (this.rope) this.tug(); else if (spots) this.wrestle(); else if (this.rules.block) this.push(players[0]); else this.race(players[0]); if (this.over) this.ended = this.time; }
    else if (this.time >= this.ended + SETTLE) this.done = true;
  }
  push(p) { // the block starts just in front of the Zook, so all ten seconds are for pushing
    p.best = Math.max(p.best, blockTail(p.block) - this.rules.block, 0);
    p.state = p.zook.fallen > 1.5 ? 'fell' : this.time >= this.rules.limit ? 'done' : 'run'; this.over = p.state !== 'run';
  }
  // A Zook the physics has failed for is out on the spot, before it can spoil its rival or its result.
  failed() {
    const out = this.players.map(p => p.zook.broken() || (!!p.block && !Number.isFinite(p.block.translation().z))); if (!out.includes(true)) return false;
    // Touching or tied Zooks can fail in the same instant. Then the one that was spinning faster just before is to blame.
    const [a, b] = this.players; if (out.length === 2 && out[0] && out[1] && a.wild !== b.wild) out[a.wild > b.wild ? 1 : 0] = false;
    if (!this.over) this.players.forEach((p, i) => { p.state = out[i] ? 'broke' : 'won'; p.time = out[i] ? null : this.time; if (out[i]) p.best = -Infinity; });
    if (!this.over) this.ended = this.time; this.over = this.done = true; return true;
  }
  flew() { // a Zook that flies is out, and loses to any that doesn't
    if (this.over) return false; const out = this.players.map(p => p.zook.air > FLIGHT); if (!out.includes(true)) return false;
    this.players.forEach((p, i) => { p.state = out[i] ? 'foul' : 'won'; p.time = out[i] ? null : this.time; }); this.over = true; this.ended = this.time; return true;
  }
  race(p) {
    const { length, limit } = this.rules, far = p.zook.tail();
    if (far > (p.mark ?? -Infinity) + 0.2) { p.mark = far; p.moved = this.time; }
    p.best = Math.max(p.best, far);
    if (p.best >= length) { p.best = length; p.state = 'done'; p.time = this.time; }
    else if (p.zook.fallen > 1.5) p.state = 'fell';
    else if (this.time - p.moved > STUCK) p.state = 'stuck';
    else if (this.time >= limit) p.state = 'late';
    this.over = p.state !== 'run';
  }
  wrestle() {
    const [a, b] = this.players, from = this.players.map(p => { const q = p.zook.position(); return Math.hypot(q.x, q.z); }), out = from.map(r => r > this.ring.radius);
    a.best = -from[0]; b.best = -from[1];
    if (!out[0] && !out[1] && this.time < this.rules.limit) return;
    this.over = true; const lead = out[0] !== out[1] ? (out[1] ? 0 : 1) : Math.abs(from[0] - from[1]) < 0.05 ? -1 : from[0] < from[1] ? 0 : 1;
    this.players.forEach((p, i) => { p.state = lead < 0 ? 'draw' : lead === i ? 'won' : 'lost'; p.time = out[0] || out[1] ? this.time : null; });
  }
  tug() {
    const [a, b] = this.ends(), at = (a[2] + b[2]) / 2, { pull, limit } = this.rules, [p, q] = this.players; p.best = at; q.best = -at;
    if (Math.abs(at) < pull && this.time < limit) return;
    this.over = true; const lead = Math.abs(at) < 0.05 ? -1 : at > 0 ? 0 : 1;
    this.players.forEach((p, i) => { p.state = lead < 0 ? 'draw' : lead === i ? 'won' : 'lost'; p.time = Math.abs(at) >= pull ? this.time : null; });
  }
  // gap: metres the last bit of the Zook still had to go. dist: metres the block was pushed.
  results() { return this.players.map(p => ({ state: p.state, gap: this.rules.length ? BAD(p) ? NOWHERE : round(Math.min(NOWHERE, Math.max(0, this.rules.length - p.best))) : 0, time: p.time && round(p.time), ...(this.rules.block && { dist: BAD(p) ? 0 : round(p.best) }) })); }
  free() { this.world.free(); }
}
const BAD = r => r.state === 'broke' || r.state === 'foul'; // out, behind everyone who isn't
const round = v => Math.round(v * 100) / 100;
function blockTail(rb) { // the block's rearmost corner
  const q = rb.rotation(), x = Math.abs(2 * (q.x * q.z - q.w * q.y)), y = Math.abs(2 * (q.y * q.z + q.w * q.x)), z = Math.abs(1 - 2 * (q.x * q.x + q.y * q.y));
  return rb.translation().z - (x * BLOCK.w + y * BLOCK.h + z * BLOCK.l) / 2;
}

// ---------- scores ----------
export function beats(event, a, b) {
  if (EVENTS[event].pairs) return a.state === 'won'; if (BAD(a) || BAD(b)) return !BAD(a);
  if (EVENTS[event].block) return a.dist > b.dist;
  return a.time || b.time ? !!a.time && (!b.time || a.time < b.time) : b.gap - a.gap > 0.05;
}
// Races give a point for every Zook you beat. A sumo or tug of war win is worth half the number of players, so that it counts in a big match too.
export const points = (event, results) => results.map((a, i) => EVENTS[event].pairs ? (a.state === 'won' ? results.length / 2 : 0) : results.filter((b, j) => j !== i && beats(event, a, b)).length);
// Pairs Zooks that are close on points: first against second, third against fourth, and so on. `met` holds pairs to avoid, so nobody
// meets the same rival twice when there is another way.
export function pairUp(totals, met = []) {
  const had = (a, b) => met.some(m => m.includes(a) && m.includes(b));
  const pick = left => { if (!left.length) return []; const [a, ...rest] = left; for (const b of rest) if (!had(a, b)) { const more = pick(rest.filter(c => c !== b)); if (more) return [[a, b], ...more]; } return null; };
  const order = totals.map((_, i) => i).sort((a, b) => totals[b] - totals[a] || a - b); return pick(order) || pairUp(totals);
}
export function describe(event, r) {
  if (EVENTS[event].live) return describeFight(r);
  if (r.state === 'broke') return 'Came apart'; if (r.state === 'foul') return FOUL;
  if (EVENTS[event].pull) return r.state === 'won' ? (r.time ? `Won in ${r.time.toFixed(1)} s` : 'Won on distance') : r.state === 'lost' ? (r.time ? 'Pulled over' : 'Lost on distance') : 'Draw';
  if (EVENTS[event].pairs) return r.state === 'won' ? (r.time ? `Won in ${r.time.toFixed(1)} s` : 'Won on position') : r.state === 'lost' ? (r.time ? 'Out of the ring' : 'Lost on position') : 'Draw';
  if (EVENTS[event].block) return `${r.dist.toFixed(2)} m${r.state === 'fell' ? ', fell' : ''}`;
  return r.time ? `${r.time.toFixed(2)} s` : `${r.gap.toFixed(1)} m short${r.state === 'fell' ? ', fell' : ''}`;
}

// ---------- recordings ----------
// A heat is worked out once and everyone watches the same recording. Each frame holds x y z and a rotation
// for every visible body of each Zook, then the block, as 16-bit numbers. Packed, it stores the change since the frame before.
export const FPS = 30, MARKS = 10; // frames a second, and distance readings a second
export const visible = c => c.players.flatMap(p => [...p.zook.bodies.filter(b => !b.socket).map(b => b.rb), ...(p.block ? [p.block] : [])]);
export function record(R, event, designs, start = 0) {
  const c = new Contest(R, event, designs, start), frames = [], marks = [], every = Math.round(1 / STEP / FPS), rare = Math.round(1 / STEP / MARKS), bodies = visible(c);
  const whole = v => Math.max(-32767, Math.min(32767, Math.round(v))) || 0;
  const snap = () => { for (const rb of bodies) { const t = rb.translation(), q = rb.rotation(); if (!Number.isFinite(t.x + t.y + t.z + q.x + q.y + q.z + q.w)) { frames.push(...frames.slice(-7 * bodies.length).slice(0, 7)); continue; } frames.push(whole(t.x * 1000), whole(t.y * 1000), whole(t.z * 1000), whole(q.x * 32767), whole(q.y * 32767), whole(q.z * 32767), whole(q.w * 32767)); } };
  const mark = () => { if (c.rope || c.rules.block) marks.push(whole(c.players[0].best * 100)); if (c.rules.length) marks.push(whole((c.rules.length - Math.max(c.players[0].best, -300)) * 100)); };
  snap(); let n = 0;
  while (!c.done) { c.step(); n++; if (n % every === 0) snap(); if (n % rare === 0) mark(); }
  const results = c.results(), time = round(c.ended); c.free();
  return { event, bodies: bodies.length, frames: Int16Array.from(frames), marks, results, time };
}
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export async function pack({ frames, bodies }) {
  const w = bodies * 7, n = frames.length, out = new Uint8Array(n * 2), rows = n / w; let at = 0;
  for (let c = 0; c < w; c++) for (let r = 0; r < rows; r++) { const d = frames[r * w + c] - (r ? frames[(r - 1) * w + c] : 0); out[at] = d & 255; out[n + at++] = (d >> 8) & 255; } // low bytes, then high bytes
  return through(out, new CompressionStream('deflate-raw'));
}
export async function unpack(bytes, bodies) {
  const raw = await through(bytes, new DecompressionStream('deflate-raw')), n = raw.length / 2, w = bodies * 7, rows = n / w, out = new Int16Array(n); let at = 0;
  if (!Number.isInteger(rows) || !rows) throw new Error('Broken recording');
  for (let c = 0; c < w; c++) for (let r = 0; r < rows; r++) { out[r * w + c] = (raw[at] | raw[n + at] << 8) + (r ? out[(r - 1) * w + c] : 0); at++; }
  return out;
}
