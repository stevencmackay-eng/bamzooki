// Designs that used to break the physics or the scores.
import test from 'node:test';import assert from 'node:assert/strict';import R from '@dimforge/rapier3d-compat';
import { Contest, EVENTS, beats, describe, points, record } from '../public/contest.js';import { STARTERS, newPart, body } from '../public/designs.js';import * as E from '../public/edit.js';import { check } from '../heats.js';import { pack } from '../public/contest.js';
import { strength } from '../public/zook.js';
import { Fight, FLEW, describeFight, epitaph } from '../public/fight.js';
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

test('a Zook that stays off the ground is failed for it', () => {
  const lift = (c, i) => { const z = c.players[i].zook, was = z.touching.bind(z); z.touching = () => 0; z.tied = true; return was; }; // as if it flew
  for (const e of ['sprint', 'hurdles', 'push']) { const c = new Contest(R, e, [STARTERS.spindle()]); lift(c, 0); while (!c.over) c.step(); const [r] = c.results(); assert.equal(r.state, 'foul'); assert.equal(r.time, null); assert.ok(c.time > 5 && c.time < 5.05, `${e} ${c.time}`); assert.equal(describe(e, r), 'Bad faith tactics detected'); c.free(); }
  for (const e of ['sumo', 'tug']) { const c = new Contest(R, e, [STARTERS.blank(), STARTERS.blank()]); lift(c, 1); while (!c.over) c.step(); assert.deepEqual(c.results().map(r => r.state), ['won', 'foul']); c.free(); }
});

test('thrashing limbs cannot hold a Zook in the air, and walking is not mistaken for flying', () => {
  const flap = E.clean({ name: 'flap', speed: 4, parts: [body(0.2, 0.1, 0.6), ...Array.from({ length: 16 }, (_, i) => newPart({ id: i + 2, parent: 1, a: [i % 2 ? 0.2 : -0.2, 0.1, -0.6 + (i >> 1) * 0.15], b: [i % 2 ? 0.6 : -0.6, 0.2, -0.7 + (i >> 1) * 0.15], w: 0.3, d: 0.2, move: 'one', phase: (i >> 1) * 0.25 % 1, path: [[-0.8, 0], [0.6, 0], [-0.6, 0.4], [0, 0.6], [0.4, 0.3]] }))] });
  const c = new Contest(R, 'sprint', [flap]), z = c.players[0].zook, h = () => { let m = 0, y = 0; for (const { rb } of z.bodies) { m += rb.mass(); y += rb.mass() * rb.worldCom().y; } return y / m; }; let high = 0; while (!c.over && c.time < 8) { c.step(); high = Math.max(high, h()); } assert.ok(high < 3, `rose to ${high}`); c.free();
  for (const k of ['strider', 'scuttler', 'spindle']) for (const e of ['sprint', 'hurdles', 'push']) { const c = new Contest(R, e, [STARTERS[k]()]); let air = 0; while (!c.over) { c.step(); air = Math.max(air, c.players[0].zook.air); } assert.ok(air < 1, `${k} ${e} ${air}`); assert.notEqual(c.players[0].state, 'foul'); c.free(); }
});

test('the deathmatch has the same rule', () => {
  const f = new Fight(R, [STARTERS.scuttler(), STARTERS.strider(), STARTERS.spindle()], { delay: 0, random: () => 0.5 }), z = f.players[0].zook; z.touching = () => 0; z.tied = true;
  while (f.players[0].out === null && f.time < 7) f.step(); const [r] = f.results(); assert.equal(r.by, FLEW); assert.ok(r.time > 4.9 && r.time < 5.1); assert.equal(describeFight(r), 'Bad faith tactics detected'); assert.match(epitaph(['A'], 0, r.by), /Bad faith tactics detected/); assert.equal(f.players[1].out, null); f.free();
});

test('faster legs push less hard, and ordinary ones keep their full strength', () => {
  for (const k in STARTERS) { const d = STARTERS[k](); for (const p of d.parts) if (p.path && p.move !== 'none') assert.equal(strength(p, d.speed), 1, k); }
  const at = f => { const d = STARTERS.spindle(); d.speed = f; return E.clean(d); }, leg = at(2).parts.find(p => p.move !== 'none' && p.path), long = { ...leg, path: leg.path.map(([f, u]) => [f * 2, u * 2]) };
  assert.ok(strength(leg, 4) < 0.6); assert.ok(strength(leg, 4) < strength(leg, 3)); assert.ok(Math.abs(strength(long, 2) - strength(leg, 4)) < 1e-9, 'long steps are as fast as quick ones');
  // Pushing a block that is far too heavy to get moving, so that only force counts.
  const force = d => { const c = new Contest(R, 'push', [d]), b = c.players[0].block, s = b.collider(0); s.setMass(3000); s.setFriction(0); s.setFrictionCombineRule(R.CoefficientCombineRule.Min); while (!c.over) c.step(); const v = b.linvel().z; c.free(); return v; };
  const sum = f => [0.98, 1, 1.02].reduce((n, k) => n + force(at(f * k)), 0); assert.ok(sum(4) < sum(2) * 0.7);
});
