// The deathmatch: every Zook at once, each steered by its player, on ground that falls away. No page code here.
// One browser runs a Fight and sends out snapshots. Everyone else only draws them, so this file also packs and unpacks those.
import { Zook, FOUL, FLIGHT, makeWorld, STEP, WORLD_GROUPS, MAX_REACH, wrap } from './zook.js';

export const RULES = { limit: 150, health: 100, flipped: 12, linger: 3.5 };
export const KEYS = { go: 1, back: 2, left: 4, right: 8 };
export const HOLE = 100, ROCK = 101, FLIP = 102, FLEW = 103; // what else can knock a Zook out, next to the players 0-7. HOLE + 10 + i is "pushed down a hole by i".
export const SIDE = 2.6, RINGS = 3, WARN = 3.5, MARK = 1.6; // tile size, tiles from the middle to the edge, seconds of warning for ground and for rocks
const DEEP = 1, IN = SIDE * Math.sqrt(3) / 2, DROP = 9;
const ROUND = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
export const TILES = [];
for (let q = -RINGS; q <= RINGS; q++) for (let r = Math.max(-RINGS, -q - RINGS); r <= Math.min(RINGS, -q + RINGS); r++) TILES.push({ q, r, x: SIDE * 1.5 * q, z: IN * 2 * (r + q / 2), ring: Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) });
for (const t of TILES) t.near = ROUND.map(([q, r]) => TILES.findIndex(o => o.q === t.q + q && o.r === t.r + r));
// The low wall round the outside, as the edges of tiles with nothing beyond them.
export const WALLS = TILES.flatMap((t, i) => t.near.flatMap((n, k) => { if (n >= 0) return []; const [q, r] = ROUND[k], dx = SIDE * 1.5 * q, dz = IN * 2 * (r + q / 2), l = Math.hypot(dx, dz); return [{ tile: i, x: t.x + dx / l * (IN - 0.1), z: t.z + dz / l * (IN - 0.1), turn: Math.atan2(dx, dz) }]; }));
export const WALL = { h: 0.45, d: 0.2 };
export function tileAt(x, z) { let best = -1, d = SIDE; TILES.forEach((t, i) => { const e = Math.hypot(t.x - x, t.z - z); if (e < d) { d = e; best = i; } }); return best; }
export const places = n => Array.from({ length: n }, (_, i) => { const a = i * Math.PI * 2 / n; return { x: Math.sin(a) * 9, z: Math.cos(a) * 9, heading: wrap(a + Math.PI) }; });
export const skeleton = (R, design) => { const world = makeWorld(R, false), z = new Zook(R, world, design, 0, 0, { actions: true }); world.free(); return z; }; // its bodies and joints, for drawing; it can't move
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export class Fight {
  // resume: the last snapshot of a fight that another browser was running. auto: which Zooks steer themselves.
  constructor(R, designs, { resume = null, auto = [], delay = 3, random = Math.random, limit = RULES.limit } = {}) {
    this.R = R; this.random = random; this.limit = limit; this.time = resume ? resume.time : -delay; this.over = this.done = false; this.ended = resume?.over ? resume.time : null; this.over = !!resume?.over;
    const world = this.world = makeWorld(R, false); world.integrationParameters.numSolverIterations = 8; // half the usual, so that eight Zooks at once run in time
    this.events = new R.EventQueue(true); this.things = new Map(); this.rocks = []; this.rockIn = 5; this.rockId = resume ? Math.max(0, ...resume.rocks.map(r => r.id)) : 0; this.crumbleIn = 12;
    this.tiles = TILES.map((t, i) => ({ state: resume?.tiles[i] ?? 0, t: WARN, solids: [] })); this.lay();
    this.players = designs.map((d, i) => {
      const at = places(designs.length)[i], was = resume?.players[i], zook = new Zook(R, world, d, at.x, at.z, { heading: at.heading, team: i, actions: true });
      for (const c of zook.colliders) this.things.set(c.handle, { i, part: c.part, body: c.body });
      const p = { zook, health: was?.health ?? RULES.health, out: was?.out ?? null, by: was?.by ?? null, keys: 0, clicks: null, want: 0, auto: !!auto[i], last: null, hits: new Map(), gone: false, bot: { wait: 1 + random() * 2 } };
      if (was) { if (p.out !== null) this.take(p); else zook.put(was.pos[0], was.pos[2], was.heading); }
      return p;
    });
  }
  // ---------- ground ----------
  lay() {
    const { R, world } = this, pts = []; for (let a = 0; a < 6; a++) for (const y of [-DEEP, 0]) pts.push(SIDE * Math.cos(a * Math.PI / 3), y, SIDE * Math.sin(a * Math.PI / 3));
    const add = (i, desc) => this.tiles[i].solids.push(world.createCollider(desc.setFriction(1).setCollisionGroups(WORLD_GROUPS)));
    TILES.forEach((t, i) => { if (this.tiles[i].state < 2) add(i, R.ColliderDesc.convexHull(new Float32Array(pts)).setTranslation(t.x, 0, t.z)); });
    for (const w of WALLS) if (this.tiles[w.tile].state < 2) add(w.tile, R.ColliderDesc.cuboid(SIDE / 2, WALL.h / 2, WALL.d / 2).setTranslation(w.x, WALL.h / 2, w.z).setRotation({ x: 0, y: Math.sin(w.turn / 2), z: 0, w: Math.cos(w.turn / 2) }));
  }
  ground(x, z) { const i = tileAt(x, z); return i >= 0 && this.tiles[i].state < 2; }
  crumble() {
    for (const t of this.tiles) if (t.state === 1 && (t.t -= STEP) <= 0) { t.state = 2; for (const c of t.solids) this.world.removeCollider(c, true); t.solids = []; }
    if (this.over || (this.crumbleIn -= STEP) > 0) return;
    const late = this.time / this.limit; this.crumbleIn = 9 - 5.5 * Math.min(1, late * 1.3);
    for (let n = late > 0.45 ? 2 : 1; n > 0; n--) this.crack(late);
  }
  // Picks ground to give way. What is left always hangs together, so nobody is cut off, and the middle goes last.
  crack(late) {
    const left = this.tiles.flatMap((t, i) => t.state ? [] : [i]); if (left.length <= 4) return;
    const whole = skip => { const ok = new Set(left.filter(i => i !== skip)), seen = new Set([ok.values().next().value]); for (const i of seen) for (const n of TILES[i].near) if (ok.has(n)) seen.add(n); return seen.size === ok.size; };
    const picks = left.filter(i => TILES[i].ring && (left.length > 12 || TILES[i].ring > 1 || !left.some(j => TILES[j].ring > 1)) && whole(i)), weigh = i => late > 0.45 ? TILES[i].ring ** 3 : 1;
    let k = this.random() * picks.reduce((n, i) => n + weigh(i), 0); for (const i of picks) if ((k -= weigh(i)) <= 0) { this.tiles[i].state = 1; this.tiles[i].t = WARN; return; }
  }
  // ---------- rocks ----------
  rain() {
    if (!this.over && this.time > 0 && (this.rockIn -= STEP) <= 0 && this.rocks.length < 7) {
      this.rockIn = 1.4 + this.random() * 2.4; const live = this.players.filter(p => p.out === null), p = live[Math.floor(this.random() * live.length)]; let x, z;
      if (p && this.random() < 0.6) { const q = p.zook.position(), v = p.zook.torso.linvel(); x = q.x + v.x + (this.random() - 0.5) * 2; z = q.z + v.z + (this.random() - 0.5) * 2; } // near someone, so standing still is a bad idea
      else { const t = TILES[Math.floor(this.random() * TILES.length)]; x = t.x; z = t.z; }
      if (this.ground(x, z)) this.rocks.push({ id: this.rockId = (this.rockId + 1) % 256, x, z, r: 0.4 + this.random() * 0.3, t: MARK, rb: null, by: null, hit: new Map() });
    }
    const { R, world } = this;
    for (const k of this.rocks) {
      k.t -= STEP;
      if (!k.rb && k.t <= 0.75) { // it falls for the last part of the warning
        k.rb = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(k.x, DROP + k.r, k.z).setLinvel(0, -(DROP / 0.75 - 9.81 * 0.375), 0).setAngvel({ x: this.random() * 4 - 2, y: 0, z: this.random() * 4 - 2 }).setAngularDamping(1.2).setLinearDamping(0.1).setCanSleep(false));
        const c = world.createCollider(R.ColliderDesc.ball(k.r).setMass(75 * k.r ** 2).setFriction(0.9).setRestitution(0.15).setCollisionGroups(WORLD_GROUPS).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(60), k.rb); this.things.set(k.handle = c.handle, { rock: k });
      }
      if (k.rb) { k.vel = k.rb.linvel(); if (k.t < -7 || k.rb.translation().y < -9) { this.things.delete(k.handle); world.removeRigidBody(k.rb); k.dead = true; } }
    }
    this.rocks = this.rocks.filter(k => !k.dead);
  }
  // ---------- damage ----------
  // How hard one thing drove into another: the push of the contact, counted for whoever was moving in. Actions count in full, a plain shove much less.
  contact(e) {
    const a = this.things.get(e.collider1()), b = this.things.get(e.collider2()); if (!a || !b || this.over || this.time < 0) return;
    const push = e.totalForceMagnitude() * STEP;
    if (a.rock || b.rock) {
      const { rock } = a.rock ? a : b, z = a.rock ? b : a; if (z.rock) return; const p = this.players[z.i], v = rock.vel, w = z.body.vel || v;
      if (p.zook.striking(z.body)) rock.by = z.i; // a rock you hit away is yours
      const speed = Math.hypot(v.x - w.x, v.y - w.y, v.z - w.z), mine = Math.hypot(v.x, v.y, v.z); if (mine < 2.5 || (rock.by === z.i) || rock.hit.get(z.i) > this.time - 1) return;
      rock.hit.set(z.i, this.time); this.hurt(p, clamp(speed * rock.r * 3, 4, 20), rock.by ?? ROCK); return;
    }
    this.blow(a, b, push); this.blow(b, a, push);
  }
  blow(from, to, push) {
    const p = this.players[from.i], q = this.players[to.i], v = from.body.vel, w = to.body.vel; if (!v || !w || p.out !== null || q.out !== null) return;
    const o = from.body.rb.translation(), t = to.body.rb.translation(), d = [t.x - o.x, t.y - o.y, t.z - o.z], l = Math.hypot(...d) || 1, act = p.zook.striking(from.body);
    const fast = act ? Math.hypot(v.x - w.x, v.y - w.y, v.z - w.z) : (v.x * d[0] + v.y * d[1] + v.z * d[2]) / l; if (fast < (act ? 0.6 : 0.8)) return;
    const worth = push * (act ? 0.34 + 0.24 * (from.part.point || 0) : p.zook.lunge ? 0.11 : 0.02);
    // One blow lasts many steps, so it is added up and capped.
    const key = from.i, h = q.hits.get(key), now = this.time, blow = h && now - h.t < 0.5 ? h : { t: now, sum: 0 }, room = (act ? 20 : p.zook.lunge ? 6 : 2) - blow.sum, n = Math.min(worth, room); q.hits.set(key, blow);
    if (n > 0) { blow.sum += n; this.hurt(q, n, from.i); }
  }
  hurt(p, n, by) { if (p.out !== null || this.over || this.time < 0) return; if (by < 8) p.last = { by, t: this.time }; p.health -= n; if (p.health <= 0) this.knock(p, by); }
  knock(p, by) { p.health = 0; p.out = Math.max(0, this.time); p.by = by; p.zook.slacken(); }
  take(p) { if (p.gone) return; p.gone = true; for (const c of p.zook.colliders) this.things.delete(c.handle); p.zook.remove(); }

  // ---------- one step ----------
  input(i, keys, clicks) { const p = this.players[i]; if (!p) return; p.keys = keys; if (p.clicks !== null && clicks !== p.clicks) p.want = 0.5; p.clicks = clicks; }
  step() {
    const live = this.time >= 0; if (live) { this.crumble(); this.rain(); }
    this.players.forEach((p, i) => {
      if (p.gone) return; const z = p.zook;
      if (p.out !== null) { z.steer(0, 0, false); if (this.time > p.out + 2.5) this.take(p); return; }
      const q = z.position(); if (z.broken()) { // the physics has come apart: out at once, before it can spoil anyone else's
        this.knock(p, FLIP); return this.take(p); }
      let go = 0, turn = 0; if (live) { if (p.auto) [go, turn] = this.think(p, i); else { go = !!(p.keys & KEYS.go) - !!(p.keys & KEYS.back); turn = !!(p.keys & KEYS.left) - !!(p.keys & KEYS.right); } }
      p.want -= STEP; if (live && p.want > 0 && z.strike()) p.want = 0;
      z.steer(go, turn, this.ground(q.x, q.z));
      if (q.y < -1.6 && !this.over) { const l = p.last && this.time - p.last.t < 5 ? p.last.by : null; return this.knock(p, l === null ? HOLE : HOLE + 10 + l); }
      if (z.fallen > 2.2 && this.ground(q.x, q.z) && q.y > -0.3) { this.hurt(p, RULES.flipped, p.last && this.time - p.last.t < 5 ? p.last.by : FLIP); if (p.out === null) z.put(q.x, q.z); } // set back on its feet, for a price
    });
    this.world.step(this.events); this.events.drainContactForceEvents(e => this.contact(e)); this.time += STEP;
    // A Zook whose physics comes apart is out at once, before it can spoil anyone else's.
    for (const p of this.players) if (!p.gone && p.zook.bodies.some(b => { const t = b.rb.translation(); return !(Math.abs(t.x + t.y + t.z) < 1e4); })) { if (p.out === null) this.knock(p, FLIP); this.take(p); }
    for (const p of this.players) if (p.out === null) { p.zook.settle(); if (live && !this.over && p.zook.air > FLIGHT) this.knock(p, FLEW); }
    const up = this.players.filter(p => p.out === null).length;
    if (!this.over && live && (up < Math.min(2, this.players.length) || this.time >= this.limit)) { this.over = true; this.ended = this.time; }
    if (this.over && this.time > this.ended + RULES.linger) this.done = true;
  }
  results() { return this.players.map(p => ({ time: p.out === null ? null : Math.round(p.out * 100) / 100, health: Math.ceil(p.health), by: p.by })); }
  free() { this.events.free(); this.world.free(); }

  // ---------- Zooks that steer themselves: practice rivals, and players who have dropped out ----------
  think(p, i) {
    const z = p.zook, at = z.position(), f = z.forward(), b = p.bot, here = tileAt(at.x, at.z); let foe = null, d = Infinity;
    this.players.forEach((o, j) => { if (j === i || o.out !== null) return; const q = o.zook.position(), e = Math.hypot(q.x - at.x, q.z - at.z); if (e < d) { d = e; foe = q; } });
    const ok = n => n >= 0 && this.tiles[n].state === 0; let to = foe || { x: 0, z: 0 };
    const danger = this.rocks.find(k => k.t > 0 && Math.hypot(k.x - at.x, k.z - at.z) < 1.6);
    if (!ok(here)) { const n = (TILES[here]?.near || []).filter(ok), pick = n.length ? n : this.tiles.flatMap((t, k) => t.state ? [] : [k]); if (pick.length) to = pick.map(k => TILES[k]).sort((s, t) => Math.hypot(s.x - at.x, s.z - at.z) - Math.hypot(t.x - at.x, t.z - at.z))[0]; }
    else {
      const end = tileAt(to.x, to.z), clear = [0.25, 0.5, 0.75, 1].every(k => ok(tileAt(at.x + (to.x - at.x) * k, at.z + (to.z - at.z) * k)));
      if (!clear) { const from = new Map([[here, null]]); for (const [n] of from) { if (n === end) break; for (const m of TILES[n].near) if (!from.has(m) && (ok(m) || m === end)) from.set(m, n); }
        let n = from.has(end) ? end : here; while (from.get(n) !== null && from.get(n) !== here) n = from.get(n); to = ok(n) ? TILES[n] : TILES[here]; }
    }
    const dx = to.x - at.x, dz = to.z - at.z, off = Math.atan2(f.z * dx - f.x * dz, f.x * dx + f.z * dz); b.wait -= STEP;
    if (danger && Math.hypot(danger.x - at.x, danger.z - at.z) < 1.6) return [Math.abs(off) < 1.6 ? 1 : -1, 0];
    if (foe && d < 2.1 && Math.abs(off) < 0.6 && b.wait <= 0) { p.want = 0.2; b.wait = z.wait + 0.3 + this.random() * 1.2; }
    return [Math.abs(off) > 1 ? 0 : d < 1.1 && foe ? 0.4 : 1, clamp(off * 1.6, -1, 1)];
  }

  // ---------- snapshots ----------
  snapshot() {
    const size = 7 + TILES.length + this.rocks.length * 10 + this.players.reduce((n, p) => n + 21 + p.zook.joints.length, 0), D = new DataView(new ArrayBuffer(size)); let o = 0;
    const u8 = v => D.setUint8(o++, clamp(Math.round(v), 0, 255)), i8 = v => D.setInt8(o++, clamp(Math.round(v), -127, 127)), i16 = v => { D.setInt16(o, clamp(Math.round(v) || 0, -32767, 32767), true); o += 2; };
    u8(2); u8(this.players.length); i16(this.time * 100); u8(this.over ? 1 : 0); u8(this.done ? 1 : 0); u8(this.rocks.length);
    for (const t of this.tiles) u8(t.state === 1 ? 1 + Math.round(t.t / WARN * 100) : t.state === 2 ? 255 : 0);
    for (const k of this.rocks) { const t = k.rb?.translation(); u8(k.id); u8(k.rb ? 1 : 0); u8(k.r * 100); u8(clamp(k.t, 0, 2) * 100); i16((t ? t.x : k.x) * 1000); i16((t ? t.y : 0) * 1000); i16((t ? t.z : k.z) * 1000); }
    for (const p of this.players) {
      const z = p.zook, gone = p.gone, t = gone ? { x: 0, y: -30, z: 0 } : z.torso.translation(), q = gone ? { x: 0, y: 0, z: 0, w: 1 } : z.torso.rotation();
      u8(Math.ceil(p.health)); u8((p.out !== null) | gone << 1 | (z.lunge > 0 || z.acts.some(a => a.phase === 'out')) << 2 | p.auto << 3); u8(p.by ?? 255); i16((p.out ?? 0) * 100); u8(z.wait ? z.ready / z.wait * 200 : 0); u8(z.joints.length);
      for (const v of [t.x, t.y, t.z]) i16(v * 1000); for (const v of [q.x, q.y, q.z, q.w]) i16(v * 32767);
      for (const j of z.joints) i8(gone ? 0 : z.measure(j) * 127 / (j.slide ? MAX_REACH : Math.PI));
    }
    return D.buffer;
  }
}
export function read(buffer) { // throws if it isn't a snapshot
  const D = new DataView(buffer); let o = 0; const u8 = () => D.getUint8(o++), i8 = () => D.getInt8(o++), i16 = () => { const v = D.getInt16(o, true); o += 2; return v; };
  if (u8() !== 2) throw new Error('Not a snapshot'); const n = u8(), s = { time: i16() / 100, over: !!u8(), done: !!u8() }, rocks = u8();
  s.tiles = []; s.warn = []; for (let i = 0; i < TILES.length; i++) { const v = u8(); s.tiles.push(v === 255 ? 2 : v ? 1 : 0); s.warn.push(v && v < 255 ? (v - 1) / 100 * WARN : 0); }
  s.rocks = Array.from({ length: rocks }, () => ({ id: u8(), falling: !!u8(), r: u8() / 100, t: u8() / 100, pos: [i16() / 1000, i16() / 1000, i16() / 1000] }));
  s.players = Array.from({ length: n }, () => {
    const health = u8(), flags = u8(), by = u8(), out = i16() / 100, ready = u8() / 200, joints = u8(), pos = [i16() / 1000, i16() / 1000, i16() / 1000], rot = [i16() / 32767, i16() / 32767, i16() / 32767, i16() / 32767], [x, y, z, w] = rot;
    return { health, out: flags & 1 ? out : null, gone: !!(flags & 2), striking: !!(flags & 4), auto: !!(flags & 8), by: flags & 1 ? by : null, ready, pos, rot, heading: Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)), joints: Array.from({ length: joints }, () => i8() / 127) };
  });
  return s;
}

// ---------- scores ----------
// Outlasting a Zook is worth two points, as this is the final. If time runs out, the one with more health left is ahead.
const lasted = r => r.time === null ? 1000 + r.health : r.time;
export const fightPoints = results => results.map((a, i) => 2 * results.filter((b, j) => j !== i && lasted(a) - lasted(b) > 0.05).length);
export function describeFight(r) { return r.by === FLEW ? FOUL : r.time === null ? `Still standing, ${r.health} health` : `${r.by === HOLE || r.by >= HOLE + 10 ? 'Fell' : 'Out'} at ${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`; }
export function epitaph(names, i, by) {
  const n = names[i]; if (by === FLEW) return `${n} is out: ${FOUL}`; if (by === HOLE) return `${n} fell down a hole`; if (by === ROCK) return `${n} was flattened by a rock`; if (by === FLIP) return `${n} toppled over once too often`;
  if (by >= HOLE + 10) return `${names[by - HOLE - 10]} sent ${n} down a hole`; return `${names[by] ?? 'Someone'} knocked out ${n}`;
}
