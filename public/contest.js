// The contests. The server uses this to run a match and the builder uses it for test runs, so both behave the same.
// Nobody steers: each Zook has its own lane and heads for its task by itself.
import { Zook, makeWorld, STEP, WORLD_GROUPS } from './zook.js';

export const EVENTS = {
  sprint: { name: 'Sprint', rule: 'First over the line at 10 metres wins.', limit: 30, length: 10 },
  hurdles: { name: 'Hurdles', rule: 'Climb over three hurdles. First over the line wins.', limit: 40, length: 10, hurdles: [2.5, 5, 7.5] },
  push: { name: 'Block push', rule: 'Push the heavy block as far as you can in 20 seconds.', limit: 20, block: 1.2 },
};
export const ORDER = ['sprint', 'hurdles', 'push'];
export const LANE = 4; // metres between lane middles
export const HURDLE = { height: 0.13, depth: 0.12 };
export const BLOCK = { w: 1.5, h: 0.7, l: 0.7, mass: 14, grip: 0.45 };
export const laneX = (i, n) => (i - (n - 1) / 2) * -LANE; // first player on the left as seen from behind

const nose = d => Math.max(...d.parts.flatMap(p => [p.a[2], p.b[2]]));

export class Contest {
  constructor(R, event, designs) {
    this.event = event; this.rules = EVENTS[event]; this.time = 0; this.done = false;
    const world = this.world = makeWorld(R), n = designs.length;
    const box = (rb, w, h, l, grip, mass) => { const c = R.ColliderDesc.cuboid(w / 2, h / 2, l / 2).setFriction(grip).setCollisionGroups(WORLD_GROUPS); if (mass) c.setMass(mass); world.createCollider(c, rb); };
    this.players = designs.map((design, i) => {
      const x = laneX(i, n), zook = new Zook(R, world, design, x, -nose(design)), startZ = zook.position().z;
      for (const z of this.rules.hurdles || []) box(world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(x, HURDLE.height / 2, z)), LANE - 0.4, HURDLE.height, HURDLE.depth, 0.9);
      let block = null, blockZ = 0;
      if (this.rules.block) {
        blockZ = this.rules.block + BLOCK.l / 2;
        block = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, BLOCK.h / 2, blockZ).setCanSleep(false)); box(block, BLOCK.w, BLOCK.h, BLOCK.l, BLOCK.grip, BLOCK.mass);
      }
      return { x, zook, startZ, block, blockZ, score: 0, best: 0, state: 'run', time: null };
    });
  }
  step() {
    const { length, limit } = this.rules;
    for (const p of this.players) p.zook.drive(p.state === 'run' ? { x: p.x, z: (length || 20) + 6 } : null);
    this.world.step(); this.time += STEP;
    for (const p of this.players) {
      if (p.state !== 'run') continue;
      const far = p.block ? p.block.translation().z - p.blockZ : p.zook.position().z - p.startZ;
      p.best = Math.max(p.best, far);
      if (length && p.best >= length) { p.best = length; p.state = 'done'; p.time = this.time; }
      else if (p.zook.fallen > 1.5) p.state = 'fell';
      else if (this.time >= limit) p.state = 'late';
    }
    this.done = this.players.every(p => p.state !== 'run');
  }
  results() { return this.players.map(p => ({ state: p.state, best: Math.round(Math.max(0, p.best) * 100) / 100, time: p.time && Math.round(p.time * 100) / 100 })); }
  free() { this.world.free(); }
}

// Which of two results won: 0, 1, or -1 for a draw.
export function winner(event, [a, b]) {
  if (EVENTS[event].length && (a.time || b.time)) return a.time === b.time ? -1 : !b.time || (a.time && a.time < b.time) ? 0 : 1;
  return Math.abs(a.best - b.best) < 0.05 ? -1 : a.best > b.best ? 0 : 1;
}
export const describe = (event, r) => r.time ? `${r.time.toFixed(2)} s` : event === 'push' ? `${r.best.toFixed(2)} m` : `${r.best.toFixed(1)} m${r.state === 'fell' ? ', fell' : ''}`;

// ---------- recordings ----------
// The server runs a contest once and both players watch the same recording.
// Every frame holds x y z and a rotation for each Zook body, then each block, as 16-bit numbers.
export const FPS = 30;
export function record(R, event, designs) {
  const c = new Contest(R, event, designs), frames = [], every = Math.round(1 / STEP / FPS);
  const bodies = c.players.flatMap(p => [...p.zook.bodies.map(b => b.rb), ...(p.block ? [p.block] : [])]);
  const snap = () => { for (const rb of bodies) { const t = rb.translation(), q = rb.rotation(); for (const v of [t.x, t.y, t.z]) frames.push(Math.max(-32767, Math.min(32767, Math.round(v * 1000)))); for (const v of [q.x, q.y, q.z, q.w]) frames.push(Math.round(v * 32767)); } };
  snap(); const marks = []; let n = 0;
  while (!c.done) { c.step(); if (++n % every === 0) { snap(); marks.push(...c.players.map(p => Math.round(Math.max(0, p.best) * 100))); } }
  const results = c.results(), time = c.time; c.free();
  return { event, bodies: bodies.length, frames: Int16Array.from(frames), marks, results, time, winner: designs.length === 2 ? winner(event, results) : -1 };
}
