// The deathmatch and the left-click actions.
import test from 'node:test';import assert from 'node:assert/strict';import WebSocket from 'ws';import R from '@dimforge/rapier3d-compat';
import * as E from '../public/edit.js';import { STARTERS, LIBRARY } from '../public/designs.js';import { Zook, makeWorld, MAX_ACTS } from '../public/zook.js';import { record } from '../public/contest.js';
import { Fight, KEYS, HOLE, TILES, fightPoints, read, tileAt } from '../public/fight.js';import { checkFight } from '../fights.js';import { start } from '../server.js';
await R.init(); const copy = d => JSON.parse(JSON.stringify(d)), dice = (s = 7) => () => (s = s * 16807 % 2147483647) / 2147483647;
const armed = (k, l) => { const d = STARTERS[k](), r = E.root(d), [at, out] = { ram: [[0, 0, r.b[2]], [0, 0, 1]], spring: [[0, -r.d, 0], [0, -1, 0]], hammer: [[0, r.d, 0.2], [0, 1, 0]] }[l]; E.attach(d, r, at, out, LIBRARY[l].make); return d; };
const alone = d => { const w = makeWorld(R), z = new Zook(R, w, d, 0, 0, { actions: true }); return { z, w, run(s, go = 0, turn = 0, each = () => {}) { for (let i = 0; i < s * 120; i++) { z.steer(go, turn); w.step(); each(); } } }; };

test('actions are mirrored, limited, and survive saving', () => {
  const d = STARTERS.scuttler(), up = d.parts.find(p => p.move === 'none' && p.parent && p.kind === 'blob'), low = d.parts.find(p => p.parent === up.id);
  assert(E.setAct(d, up, { kind: 'swing', axis: 1, angle: 1, to: [0.2, 0, 0.1] })); const t = E.get(d, up.twin).act; assert.equal(t.angle, -1); assert.deepEqual(t.to, [-0.2, 0, 0.1]); assert.equal(E.actor(d, low), up);
  assert.deepEqual(copy(E.clean(copy(d))), copy(d)); while (E.copy(d, up)); assert(E.acting(d.parts) <= MAX_ACTS); assert(!E.setAct(d, E.root(d), {}));
  const bad = copy(d); bad.parts[1].act = { kind: 'constructor', to: [9, 9, 9], axis: 7, angle: 'x', power: 1e9, delay: -4 }; const a = E.clean(bad).parts[1].act; assert.equal(a.kind, 'punch'); assert(Math.hypot(...a.to) < 0.81 && a.axis === 2 && a.power === 1 && a.delay === 0);
  assert.equal(E.clean(copy(STARTERS.strider())).parts.some(p => p.act), false); // Zooks from before actions existed stay as they were
});
test('an action changes nothing in the other contests', () => { const d = armed('strider', 'ram'), plain = copy(d); for (const p of plain.parts) delete p.act; assert.deepEqual(record(R, 'sprint', [d]).frames, record(R, 'sprint', [plain]).frames); });
test('steering, a jump, a punch and a lunge', () => {
  for (const k of ['scuttler', 'spindle', 'strider']) {
    let q = alone(STARTERS[k]()); q.run(4, 1); assert(q.z.position().z > 2.5, k + ' forward'); q = alone(STARTERS[k]()); q.run(4, -1); assert(q.z.position().z < -1, k + ' back');
    q = alone(STARTERS[k]()); q.run(1.2, 0, 1); assert(q.z.forward().x > 0.5, k + ' left'); assert(q.z.upright() > 0.8);
  }
  let q = alone(armed('scuttler', 'spring')), top = 0; q.run(1); const y = q.z.position().y; assert(q.z.strike()); assert(!q.z.strike()); q.run(1.5, 0, 0, () => { top = Math.max(top, q.z.position().y - y); }); assert(top > 0.5 && top < 3, 'jump ' + top); assert(q.z.upright() > 0.8);
  q = alone(armed('scuttler', 'ram')); let out = 0; q.run(1); q.z.strike(); q.run(1.5, 0, 0, () => { out = Math.max(out, q.z.measure(q.z.acts[0].link)); }); assert(Math.abs(out - 0.45) < 0.05, 'punch ' + out); assert(Math.abs(q.z.measure(q.z.acts[0].link)) < 0.02);
  q = alone(STARTERS.scuttler()); q.run(1); const was = q.z.position().z; q.z.strike(); q.run(0.6); assert(q.z.position().z > was + 0.1);
});
test('a whole deathmatch, and another browser taking it over', () => {
  const designs = [armed('scuttler', 'ram'), armed('spindle', 'hammer'), armed('strider', 'spring'), STARTERS.blank()], f = new Fight(R, designs, { auto: [1, 1, 1, 1], delay: 0, random: dice() });
  let s; while (f.time < 20 && !f.over) f.step(); s = read(f.snapshot()); assert.equal(s.players.length, 4); f.players.forEach((p, i) => { if (!p.gone) assert(Math.abs(p.zook.position().x - s.players[i].pos[0]) < 0.01); });
  const g = new Fight(R, designs, { auto: [1, 1, 1, 1], resume: s, random: dice(3) }); assert.deepEqual(g.players.map(p => Math.ceil(p.health)), s.players.map(p => p.health)); assert.deepEqual(g.tiles.map(t => t.state), s.tiles);
  while (!g.done) g.step(); assert(g.time <= 155); const r = checkFight(g.results(), 4); assert(r); assert(r.filter(x => x.time === null).length <= 2); f.free(); g.free();
});
test('ground gives way without cutting anyone off, and holes are deadly', () => {
  const f = new Fight(R, [STARTERS.blank(), STARTERS.blank()], { delay: 0, random: dice(5) }); f.rockIn = 1e9; let fewest = 99;
  while (!f.over && f.time < 149) { f.step(); const left = TILES.flatMap((_, i) => f.tiles[i].state ? [] : [i]), seen = new Set([left[0]]); for (const i of seen) for (const n of TILES[i].near) if (left.includes(n)) seen.add(n); assert.equal(seen.size, left.length); fewest = Math.min(fewest, left.length); }
  const r = f.results(); assert(r.some(x => x.by === HOLE)); f.free();
});
test('players are heard, and scores', () => {
  const f = new Fight(R, [STARTERS.scuttler(), STARTERS.scuttler()], { delay: 0 }), at = f.players[0].zook.position(); f.input(0, KEYS.go, 0); for (let i = 0; i < 240; i++) f.step(); const to = f.players[0].zook.position(); assert(Math.hypot(at.x - to.x, at.z - to.z) > 1); f.input(0, 0, 1); f.step(); f.step(); assert(f.players[0].zook.ready > 0); f.free();
  assert.equal(TILES.length, 37); assert.equal(tileAt(60, 0), -1); assert.deepEqual(fightPoints([{ time: null, health: 40 }, { time: null, health: 9 }, { time: 30, health: 0 }, { time: 30, health: 0 }]), [6, 4, 0, 0]);
  for (const bad of [null, [], [{ time: -1, health: 1, by: null }], [{ time: 1, health: 'x', by: null }], [{ time: 1, health: 0, by: '<b>' }]]) assert.equal(checkFight(bad, 1), null);
});
test('the server hands the fight on when the browser running it leaves', async () => {
  const s = await start({ speed: 100, patience: 100 }); try {
    const join = m => new Promise(ok => { const ws = new WebSocket(`ws://localhost:${s.port}/play`), me = { ws, got: [], bin: [], send: x => ws.send(JSON.stringify(x)), until: async f => { for (let i = 0; i < 3000; i++) { const h = me.got.find(f); if (h) return h; await new Promise(r => setTimeout(r, 10)); } throw new Error('waited too long for ' + f); } }; ws.on('message', (d, b) => b ? me.bin.push(d) : me.got.push(JSON.parse(d))); ws.on('open', () => { me.send(m); ok(me); }); });
    const a = await join({ type: 'create', name: 'A', minutes: 3 }), { code } = await a.until(m => m.type === 'seat'), b = await join({ type: 'join', code, name: 'B' }); await b.until(m => m.type === 'seat'); a.send({ type: 'start' });
    await b.until(m => m.type === 'fight'); a.send({ type: 'trial', ms: 50 }); b.send({ type: 'trial', ms: 90 }); await a.until(m => m.type === 'host');
    const snap = Buffer.alloc(60, 2), beat = setInterval(() => a.ws.readyState === 1 && a.ws.send(snap), 20); b.ws.send(Uint8Array.of(1, 5, 9)); await new Promise(r => setTimeout(r, 80));
    assert.deepEqual([...a.bin[0]], [1, 1, 5, 9]); assert(b.bin.length > 1 && b.bin[0].equals(snap)); b.send({ type: 'fought', results: [{ time: null, health: 1, by: null }, { time: 1, health: 0, by: 0 }] });
    a.ws.close(); clearInterval(beat); assert.deepEqual((await b.until(m => m.type === 'host')).auto, [true, false]); b.send({ type: 'fought', results: [{ time: 12, health: 0, by: 1 }, { time: null, health: 30, by: null }] });
    assert.deepEqual((await b.until(m => m.type === 'fought')).points, [0, 2]); const over = await b.until(m => m.type === 'room' && m.phase === 'over'); assert.equal(over.log.at(-1).event, 'fight');
  } finally { await s.stop(); } });
test('a Zook that breaks the physics is out, and nobody else is harmed', () => {
  const f = new Fight(R, [STARTERS.scuttler(), STARTERS.spindle(), STARTERS.strider()], { auto: [1, 1, 1], delay: 0 }); f.rockIn = 1e9; for (let i = 0; i < 120; i++) f.step();
  f.players[1].zook.bodies.at(-1).rb.setTranslation({ x: NaN, y: NaN, z: NaN }, true); for (let i = 0; i < 480; i++) f.step();
  assert(f.players[1].gone && f.players[1].out !== null); for (const i of [0, 2]) { const t = f.players[i].zook.position(); assert(Number.isFinite(t.x + t.y + t.z)); assert.equal(f.players[i].out, null); } read(f.snapshot()); f.free();
});
