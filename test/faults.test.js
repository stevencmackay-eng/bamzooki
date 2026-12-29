// Designs that used to break the physics or the scores.
import test from 'node:test';import assert from 'node:assert/strict';import R from '@dimforge/rapier3d-compat';
import { Contest, EVENTS, beats, points, record } from '../public/contest.js';import { STARTERS, newPart, body } from '../public/designs.js';import * as E from '../public/edit.js';import { check } from '../heats.js';import { pack } from '../public/contest.js';
await R.init();
const limb = (path, v = [0, -0.3, 0]) => E.clean({ name: 'x', speed: 2, parts: [body(0.3, 0.2, 0.4), newPart({ id: 2, parent: 1, a: [0, 0, 0.2], b: [v[0], v[1], 0.2 + v[2]], move: 'one', path })] });
const folded = limb([[0, 0], [0, 0.6], [0, 0]]), round = limb(Array.from({ length: 8 }, (_, k) => [0.3 * Math.cos(k * Math.PI / 4), 0.3 + 0.3 * Math.sin(k * Math.PI / 4)]));
const breakIt = (c, i) => { const real = c.players[i].zook.torso; real.setTranslation({ x: NaN, y: 0, z: 0 }, true); };

test('limbs told to go all the way round do not spin without end or finish at once', () => {
  for (const d of [folded, round]) for (const e of ['sprint', 'hurdles', 'push', 'sumo', 'tug']) {
    const c = new Contest(R, e, EVENTS[e].pairs ? [d, STARTERS.strider()] : [d]); let most = 0;
    while (!c.over && c.time < 4) { c.step(); for (const p of c.players) for (const b of p.zook.bodies) { const w = b.rb.angvel(); most = Math.max(most, Math.hypot(w.x, w.y, w.z)); } }
    assert.ok(c.players.every(p => !p.zook.broken()), e); assert.ok(most < 300, `${e}: ${most}`); assert.ok(e === 'sumo' || e === 'tug' || !c.players[0].time, e); c.free();
  }
});

test('a Zook that breaks the physics loses on the spot, in either place', () => {
  for (const e of ['sumo', 'tug']) for (const i of [0, 1]) { const c = new Contest(R, e, [STARTERS.strider(), STARTERS.strider()]); for (let n = 0; n < 60; n++) c.step(); breakIt(c, i); c.step(); assert.ok(c.done); assert.deepEqual(c.results().map(r => r.state), i ? ['won', 'broke'] : ['broke', 'won']); c.free(); }
  for (const e of ['sprint', 'hurdles', 'push']) { const c = new Contest(R, e, [STARTERS.strider()]); for (let n = 0; n < 60; n++) c.step(); breakIt(c, 0); c.step(); const [r] = c.results(); assert.equal(r.state, 'broke'); assert.equal(r.time, null); assert.ok(Number.isFinite(r.gap));
    const other = { state: 'late', gap: 9, time: null, dist: 0 }; assert.ok(beats(e, other, r) && !beats(e, r, other)); assert.deepEqual(points(e, [r, other, r]), [0, 2, 0]); c.free(); }
});

test('block push: furthest in ten seconds', async () => {
  const run = k => { const { frames, ...h } = record(R, 'push', [STARTERS[k]()]); return { h, frames }; }, a = run('spindle'), b = run('blank');
  assert.ok(Math.abs(a.h.time - 10) < 0.02); assert.ok(a.h.results[0].dist > 4); assert.equal(b.h.results[0].dist, 0); assert.deepEqual(points('push', [a.h.results[0], b.h.results[0]]), [1, 0]);
  const ok = await check('push', 1, a.h, Buffer.from(await pack({ ...a.h, frames: a.frames }))); assert.deepEqual(ok.results, a.h.results);
});

test('a hundred still parts in one place cost little', () => {
  const slab = E.clean({ name: 'slab', speed: 2, parts: [body(1, 0.2, 1), ...Array.from({ length: 99 }, (_, i) => newPart({ id: i + 2, parent: 1, a: [0, 0, -1], b: [0, 0, 1], w: 1, d: 0.2 }))] });
  const c = new Contest(R, 'sumo', [slab, slab]); assert.ok(c.world.colliders.len() < 40); c.free();
});

test('codes with looped, repeated or loose parts are refused', () => {
  const p = (id, parent) => ({ id, parent, a: [0, 0, 0], b: [0.3, 0, 0] }), base = p(1, null);
  for (const parts of [[base, p(2, 3), p(3, 2)], [base, p(2, 2)], [base, p(2, 1), p(2, 1)], [base, p(1, 1)], [base, p(2, 9)], [p(1, 2), p(2, 1)], [base, p(2, null)]]) assert.equal(E.clean({ parts }), null, JSON.stringify(parts));
});
