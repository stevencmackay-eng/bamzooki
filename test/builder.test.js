// Frames, pictures and limits.
import test from 'node:test';import assert from 'node:assert/strict';import R from '@dimforge/rapier3d-compat';
import * as E from '../public/edit.js';import { STARTERS, LIBRARY } from '../public/designs.js';import { Zook, makeWorld, FRAMES, hull, hulls } from '../public/zook.js';
import { jpegSize, keyFor, MAX_PICTURES } from '../public/pictures.js';import { jpeg } from './jpeg.js';
await R.init(); const copy = d => JSON.parse(JSON.stringify(d)), near = (a, b, e = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < e);

test('every frame walks, keeps its feet in place and stays symmetrical', () => {
  for (const s of ['strider', 'scuttler', 'spindle']) for (const f in FRAMES) {
    const was = STARTERS[s](), d = STARTERS[s](); E.setFrame(d, f); assert.deepEqual(E.clean(copy(d)), copy(d), f);
    for (const p of d.parts) { if (p.move === 'two') assert.deepEqual(p.b, E.get(was, p.id).b, `${s} ${f}`); const t = p.twin && E.get(d, p.twin); if (t) assert(near(t.a, [-p.a[0], p.a[1], p.a[2]]), `${s} ${f}`); }
    const r = E.root(d); for (const q of hull(r)) assert(Math.abs(q[0]) <= r.w + 1e-9 && Math.abs(q[1]) <= r.d + 1e-9 && Math.abs(q[2]) <= r.b[2] + 1e-9, f);
    const w = makeWorld(R), z = new Zook(R, w, d); for (let i = 0; i < 480; i++) { z.drive({ x: 0, z: 30 }); w.step(); } assert(z.position().z > 1.5 && z.upright() > 0.7, `${s} ${f} ${z.position().z}`); w.free();
  }
  const d = STARTERS.scuttler(), was = copy(d); for (const f of ['ant', 'wedge', 'bean']) E.setFrame(d, f); assert.equal(d.parts[0].frame, undefined); assert.equal(d.parts.length, was.parts.length);
  assert.equal(hulls({ ...d.parts[0], frame: 'ant' }).length, 3); assert.equal(E.clean({ ...was, parts: [{ ...was.parts[0], frame: 'constructor' }] }).parts[0].frame, undefined);
});
test('part limits', () => {
  const d = STARTERS.blank(), add = k => E.attach(d, E.root(d), [0.2, 0.1, 0], [1, 0, 0], LIBRARY[k].make);
  for (let i = 0; i < 12; i++) assert(add('leg')); assert.equal(add('leg'), null); assert.equal(E.moving(d.parts), 24);
  let made; do made = E.attach(d, E.root(d), [0, 0.2, 0], [0, 1, 0], LIBRARY.horn.make); while (made); assert.equal(d.parts.length, E.MAX_PARTS); assert(E.clean(copy(d)));
  assert.equal(E.setMove(d, d.parts.find(p => p.move === 'none' && p.parent), 'one'), false);
  const old = STARTERS.blank(); for (let i = 2; i <= 40; i++) old.parts.push({ ...old.parts[0], id: i, parent: 1, a: [0, 0, 0], b: [0.3, 0, 0], move: 'one' }); // an old Zook that is all flippers
  assert.equal(E.moving(E.clean(copy(old)).parts), 39);
});
test('pictures are checked, shared by pairs and packed', () => {
  assert.deepEqual(jpegSize(jpeg(300, 200)), [300, 200]);
  for (const bad of [jpeg(385, 10), jpeg(0, 10), 'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,AAAA', '/x.jpg', null, jpeg(9, 9) + '"']) assert.equal(jpegSize(bad), null);
  const d = STARTERS.scuttler(), data = jpeg(30, 20), k = keyFor(data), p = d.parts[1]; E.change(d, p, q => Object.assign(q, { image: k, fit: 'wrap', ratio: 1.5 })); assert.equal(E.get(d, p.twin).image, k);
  const full = E.pack(d, new Map([[k, data], ['unused1', 'x']])); assert.deepEqual(full.images, { [k]: data }); assert.deepEqual(E.clean(copy(full)), copy(full));
  assert.equal(E.clean({ ...copy(full), images: { [k]: jpeg(31, 20) } }).images, undefined);
  const many = STARTERS.scuttler(); many.parts.forEach((q, i) => { q.image = 'pic' + (100 + i); q.fit = 'top'; q.ratio = 1; }); assert.equal(E.pictureKeys(E.clean(many)).length, MAX_PICTURES);
});
