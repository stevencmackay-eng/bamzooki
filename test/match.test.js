import test from 'node:test';import assert from 'node:assert/strict';import WebSocket from 'ws';import http from 'node:http';import R from '@dimforge/rapier3d-compat';
import { start } from '../server.js';import { STARTERS } from '../public/designs.js';import { Contest, beats, cleanPlan, pack, pairUp, points, record, roundsFor, sumoRing, unpack } from '../public/contest.js';import { jpeg } from './jpeg.js';import { keyFor } from '../public/pictures.js';
import { Zook, makeWorld, hull } from '../public/zook.js';
await R.init();
const player = (port, helps = false) => { const ws = new WebSocket(`ws://localhost:${port}/play`), got = [], waits = [];
  const me = { ws, got, helped: 0, open: new Promise(r => ws.on('open', r)), send: m => ws.send(JSON.stringify(m)), next: (f, from = 0) => { const h = got.slice(from).find(f); return h ? Promise.resolve(h) : new Promise((ok, no) => { const t = setTimeout(() => no(new Error('waited too long for ' + f)), 60e3); waits.push({ f, ok: m => { clearTimeout(t); ok(m); } }); }); } };
  ws.on('message', async d => { const m = JSON.parse(d);
    if (m.type === 'work') { if (!helps) return; const { frames, ...h } = record(R, m.event, m.designs, m.start), head = Buffer.from(JSON.stringify(h)), size = Buffer.alloc(4); size.writeUInt32BE(head.length); const r = await fetch(`http://localhost:${port}/work/${m.id}`, { method: 'POST', body: Buffer.concat([size, head, await pack({ ...h, frames })]) }); if (r.status === 200) me.helped++; return; }
    if (m.type === 'host' && helps) me.send({ type: 'fought', results: m.auto.map((_, i) => i ? { time: i, health: 0, by: 0 } : { time: null, health: 50, by: null }) });
    got.push(m); for (const w of [...waits]) if (w.f(m)) { waits.splice(waits.indexOf(w), 1); w.ok(m); } });
  return me; };
const phase = (p, n = 2) => m => m.type === 'room' && m.phase === p && m.players.length === n;
const gather = async (port, names, helps) => { const all = names.map(() => player(port, helps)); await Promise.all(all.map(p => p.open)); all[0].send({ type: 'create', name: names[0], minutes: 5 }); const { code } = await all[0].next(m => m.type === 'seat'); for (let i = 1; i < all.length; i++) { all[i].send({ type: 'join', code, name: names[i] }); await all[i].next(m => m.type === 'seat'); } return { all, code }; };

test('a two-player match, with a player dropping out and coming back', async () => {
  const s = await start({ speed: 25, patience: 200 }); try {
    const { all: [a, b], code } = await gather(s.port, ['  Ann   <b>', 'Bo']), seatB = b.got.find(m => m.type === 'seat'), c = player(s.port); await c.open;
    assert.equal((await b.next(phase('lobby'))).players[0].name, 'Ann <b>');
    c.send({ type: 'join', code: 'ZZZZZ' }); assert.match((await c.next(m => m.type === 'refused')).text, /no match/);
    b.send({ type: 'start' }); a.send({ type: 'start' }); await b.next(phase('build'));
    c.send({ type: 'join', code }); await c.next(m => m.type === 'refused' && /already started/.test(m.text));
    a.send({ type: 'design', design: STARTERS.scuttler() }); b.send({ type: 'design', design: { parts: 'junk' } }); b.send({ type: 'design', design: STARTERS.spindle() });
    await new Promise(r => setTimeout(r, 100)); b.ws.close();
    const b2 = player(s.port); await b2.open; b2.send({ type: 'join', code, token: seatB.token });
    const back = await b2.next(m => m.type === 'seat'); assert.equal(back.design.name, 'Spindle'); assert.equal(b2.got[0].type, 'seat');
    a.send({ type: 'ready', ready: true }); b2.send({ type: 'ready', ready: true });
    const over = await a.next(phase('over')), shows = a.got.filter(m => m.type === 'show'), same = b2.got.filter(m => m.type === 'show');
    assert.deepEqual(shows.map(x => x.event), ['sprint', 'hurdles', 'push', 'sumo', 'tug']); assert.deepEqual(shows.map(x => x.heats), same.map(x => x.heats));
    assert.deepEqual(over.entries.map(e => e.points), [2, 3]); // Scuttler wins the races, Spindle everything about strength
    a.send({ type: 'ready', ready: true }); b2.send({ type: 'ready', ready: true });
    assert.ok(await b2.next(m => phase('build')(m) && !m.entries.length, b2.got.findIndex(phase('over'))));
  } finally { await s.stop(); } });

test('eight players, with their browsers working out the heats', async () => {
  const s = await start({ speed: 40, patience: 60e3 }); try {
    const { all, code } = await gather(s.port, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], true), extra = player(s.port); await extra.open;
    extra.send({ type: 'join', code }); assert.match((await extra.next(m => m.type === 'refused')).text, /8 players/);
    all[0].send({ type: 'start' }); await all[7].next(phase('build', 8)); const kinds = ['strider', 'scuttler', 'spindle', 'blank'];
    all.forEach((p, i) => { p.send({ type: 'design', design: STARTERS[kinds[i % 4]]() }); p.send({ type: 'ready', ready: true }); });
    const over = await all[3].next(phase('over', 8)), shows = all[3].got.filter(m => m.type === 'show');
    assert.equal(shows.length, 5); assert.equal(all.reduce((n, p) => n + p.helped, 0), 32); assert.ok(all.every(p => p.helped >= 3));
    const sprint = shows[0]; assert.deepEqual(sprint.points, [4, 6, 2, 0, 4, 6, 2, 0]); assert.equal(sprint.results[0].time, sprint.results[4].time); // the same Zook does the same in any lane
    const sumo = shows[3]; assert.deepEqual(sumo.heats.flatMap(h => h.who).sort(), [0, 1, 2, 3, 4, 5, 6, 7]); assert.ok(sumo.points.every(p => p === 0 || p === 4));
    assert.deepEqual(over.entries.map(e => e.points), over.entries.map((_, i) => over.log.reduce((n, x) => n + x.points[i], 0))); assert.deepEqual(over.log.at(-1).points, [14, 0, 2, 4, 6, 8, 10, 12]);
    // The host can start the next match without waiting, and people who left are not in it.
    all[1].send({ type: 'leave' }); all[2].ws.close(); await all[0].next(m => phase('over', 7)(m) && m.players.filter(p => p.here).length === 6); all[0].send({ type: 'ready', ready: true }); all[0].send({ type: 'start' }); await all[7].next(phase('build', 6));
  } finally { await s.stop(); } });

test('three players have no pair contests, and time runs out for one who sends nothing', async () => {
  const s = await start({ speed: 200, patience: 50 }); try {
    const { all: [a, b, c] } = await gather(s.port, ['A', 'B', 'C']); a.send({ type: 'start' }); await a.next(phase('build', 3));
    a.send({ type: 'design', design: STARTERS.strider() }); const over = await b.next(phase('over', 3)); assert.deepEqual(over.log.map(l => l.event), ['sprint', 'hurdles', 'push']); assert.deepEqual(over.entries.map(e => e.points), [6, 0, 0]);
    a.send({ type: 'leave' }); await b.next(m => phase('over')(m) && m.you === m.host, b.got.length - 1); } finally { await s.stop(); } });

test('pictures reach everyone in the match, and go when it ends', async () => {
  const s = await start({ speed: 25, patience: 200 }); const get = p => new Promise(r => http.get({ port: s.port, path: p }, x => { const b = []; x.on('data', d => b.push(d)); x.on('end', () => r([x.statusCode, x.headers['content-type'], Buffer.concat(b)])); }));
  try {
    const a = player(s.port), b = player(s.port); await Promise.all([a.open, b.open]);
    a.send({ type: 'create', minutes: 3 }); const seat = await a.next(m => m.type === 'seat'); b.send({ type: 'join', code: seat.code }); await a.next(phase('lobby')); a.send({ type: 'start' }); await a.next(phase('build'));
    const data = jpeg(300, 200), key = keyFor(data), huge = jpeg(9000, 9000), d = STARTERS.scuttler(); Object.assign(d.parts[0], { image: key, fit: 'top', ratio: 1.5, frame: 'wedge' });
    a.send({ type: 'picture', key: 'wrongkey', data }); a.send({ type: 'picture', key: keyFor(huge), data: huge }); a.send({ type: 'picture', key, data }); a.send({ type: 'design', design: d });
    await new Promise(r => setTimeout(r, 100)); a.ws.close(); const a2 = player(s.port); await a2.open; a2.send({ type: 'join', code: seat.code, token: seat.token });
    assert.deepEqual((await a2.next(m => m.type === 'seat')).design.images, { [key]: data });
    assert.deepEqual(await get(`/picture/${key}.jpg`), [200, 'image/jpeg', Buffer.from(data.split(',')[1], 'base64')]); assert.equal((await get('/picture/wrongkey.jpg'))[0], 404); assert.equal((await get(`/picture/${keyFor(huge)}.jpg`))[0], 404);
    a2.send({ type: 'ready', ready: true }); b.send({ type: 'ready', ready: true }); const show = await b.next(m => m.type === 'show'), seen = show.designs[0];
    assert.deepEqual(seen.images, { [key]: `/picture/${key}.jpg` }); assert.equal(seen.parts[0].frame, 'wedge'); assert.equal(seen.parts[0].fit, 'top');
    a2.send({ type: 'leave' }); b.send({ type: 'leave' }); await new Promise(r => setTimeout(r, 100)); assert.equal((await get(`/picture/${key}.jpg`))[0], 404);
  } finally { await s.stop(); } });

test('files, and nothing outside the public folder', async () => {
  const s = await start(); const get = p => new Promise(r => http.get({ port: s.port, path: p }, x => { x.resume(); r(x.statusCode); }));
  try { for (const p of ['/', '/main.js', '/health', '/lib/three/build/three.module.min.js', '/lib/rapier/rapier.es.js']) assert.equal(await get(p), 200, p);
    for (const p of ['/../server.js', '/..%2fserver.js', '/%2e%2e/package.json', '/lib/three/../../ws/index.js', '/lib/three/..%2f..%2fws/index.js', '/nope.js', '/%']) assert.ok(await get(p) >= 400, p);
    assert.equal((await fetch(`http://localhost:${s.port}/work/nope`, { method: 'POST', body: 'x' })).status, 410);
    const bad = new WebSocket(`ws://localhost:${s.port}/play`, { headers: { origin: 'https://evil.example' } }); assert.equal(await new Promise(r => bad.on('close', r)), 4003);
  } finally { await s.stop(); } });

test('heats sent in by browsers are checked', async () => {
  const { check } = await import('../heats.js'), { frames, ...h } = record(R, 'sprint', [STARTERS.strider()]), data = Buffer.from(await pack({ ...h, frames }));
  const ok = await check('sprint', 1, h, data); assert.deepEqual(await unpack(Buffer.from(ok.data, 'base64'), h.bodies), frames);
  for (const x of [{ results: [] }, { results: [{ state: '<b>', gap: 0, time: 1 }] }, { results: [{ state: 'done', gap: 0, time: -1 }] }, { bodies: 3.5 }, { bodies: h.bodies + 1 }, { marks: ['x'] }, { time: 1e9 }]) await assert.rejects(check('sprint', 1, { ...h, ...x }, data), JSON.stringify(x));
  await assert.rejects(check('sprint', 1, h, Buffer.from('junk')));
});

test('scores', () => { const r = (time, gap = 0) => ({ time, gap });
  assert.deepEqual(points('sprint', [r(5), r(6), r(null, 3), r(null, 3.02)]), [3, 2, 0, 0]); assert.ok(beats('hurdles', r(null, 1), r(null, 2))); assert.ok(!beats('sprint', r(5), r(5)));
  assert.deepEqual(points('sumo', [{ state: 'won' }, { state: 'lost' }, { state: 'draw' }, { state: 'draw' }]), [2, 0, 0, 0]); assert.deepEqual(pairUp([1, 5, 3, 5]), [[1, 3], [2, 0]]);
  assert.deepEqual(pairUp([4, 3, 2, 1], [[0, 1], [2, 3]]), [[0, 2], [1, 3]]); assert.deepEqual(pairUp([1, 0], [[0, 1]]), [[0, 1]]); assert.equal(roundsFor(cleanPlan(), 8).length, 6); assert.equal(roundsFor(cleanPlan(), 7).length, 4);
  assert.deepEqual(cleanPlan({ sprint: 3, hurdles: 0, push: -1, sumo: 99, tug: '2', x: 4 }), { sprint: 3, hurdles: 0, push: 1, sumo: 1, tug: 1, fight: 1 }); });

test('the host chooses the contests and rounds, and everyone sees them', async () => {
  const s = await start({ speed: 40, patience: 60e3 }); try {
    const { all: [a, b, c] } = await gather(s.port, ['A', 'B', 'C'], true), none = { sprint: 0, hurdles: 0, push: 0, sumo: 0, tug: 0, fight: 0 }, has = k => m => m.type === 'room' && JSON.stringify(m.plan) === JSON.stringify({ ...none, ...k });
    b.send({ type: 'plan', plan: none }); a.send({ type: 'plan', plan: { ...none, tug: 2 } }); await b.next(has({ tug: 2 })); await c.next(has({ tug: 2 })); assert.ok(!b.got.some(has({}))); // only the host's choice counts
    a.send({ type: 'start' }); a.send({ type: 'plan', plan: none }); await b.next(has({})); a.send({ type: 'start' }); // three players can't have a tug of war, and no contests is no match
    a.send({ type: 'plan', plan: { ...none, sprint: 3, tug: 1, fight: 2 } }); await b.next(has({ sprint: 3, tug: 1, fight: 2 })); assert.ok(a.got.every(m => m.phase !== 'build'));
    c.send({ type: 'leave' }); await a.next(m => phase('lobby', 2)(m) && has({ sprint: 3, tug: 1, fight: 2 })(m)); a.send({ type: 'start' }); await b.next(phase('build'));
    a.send({ type: 'plan', plan: none }); // too late to change this match
    a.send({ type: 'design', design: STARTERS.scuttler() }); b.send({ type: 'design', design: STARTERS.spindle() }); for (const p of [a, b]) p.send({ type: 'ready', ready: true });
    const over = await b.next(phase('over')); assert.deepEqual(over.log.map(l => l.event), ['sprint', 'sprint', 'sprint', 'tug', 'fight', 'fight']);
    const shows = b.got.filter(m => m.type === 'show'); assert.deepEqual(shows.map(m => [m.round, m.rounds, m.nth, m.of]), [[1, 6, 1, 3], [2, 6, 2, 3], [3, 6, 3, 3], [4, 6, 1, 1]]);
    assert.ok(shows[0].heats[0].data !== shows[1].heats[0].data, 'a repeat round is not a copy of the first');
    assert.deepEqual(over.entries.map(e => e.points), over.entries.map((_, i) => over.log.reduce((n, x) => n + x.points[i], 0)));
    a.send({ type: 'plan', plan: { ...none, hurdles: 1 } }); await b.next(has({ hurdles: 1 })); // the next match can be different
  } finally { await s.stop(); } });

test('the whole body has to cross the line', () => {
  const run = d => { const c = new Contest(R, 'sprint', [d]); while (!c.over) c.step(); const p = c.players[0], out = { ...c.results()[0], tail: p.zook.tail() }; c.free(); return out; };
  const plain = STARTERS.scuttler(), long = STARTERS.scuttler(), nose = long.parts.find(p => p.parent == null).b, tip = [0, nose[1], nose[2] + 1.2];
  long.parts.push({ ...long.parts[0], id: 99, parent: 1, a: [...nose], b: tip, w: 0.02, d: 0.02, move: 'none' });
  const a = run(plain), b = run(long); assert.equal(a.state, 'done'); assert.ok(a.tail >= 10); assert.ok(!b.time || b.time > a.time, 'a long antenna must not help');
  // tail() agrees with every point of every part, whichever way the Zook faces
  const w = makeWorld(R), z = new Zook(R, w, plain, 0, 0, { heading: Math.PI }); assert.ok(Math.abs(z.tail() + Math.max(...plain.parts.flatMap(p => hull(p).map(q => q[2])))) < 1e-4); w.free();
});

test('sumo: Zooks bump into each other and a bigger ring fits longer ones', () => {
  const c = new Contest(R, 'sumo', [STARTERS.spindle(), STARTERS.blank()]); let near = 9; while (!c.over) { c.step(); const [a, b] = c.players.map(p => p.zook.position()); near = Math.min(near, Math.hypot(a.x - b.x, a.z - b.z)); }
  assert.deepEqual(c.results().map(r => r.state), ['won', 'lost']); assert.ok(near > 0.5, 'they passed through each other'); c.free();
  const long = STARTERS.blank(); long.parts[0].a[2] = -2; long.parts[0].b[2] = 2; assert.ok(sumoRing([long, STARTERS.blank()]).radius > 3);
});

test('tug of war: the rope holds and the stronger Zook drags the other over the line', () => {
  for (const flip of [false, true]) {
    const two = [STARTERS.spindle(), STARTERS.blank()]; if (flip) two.reverse(); const c = new Contest(R, 'tug', two), apart = () => { const [a, b] = c.ends(); return Math.hypot(...a.map((v, i) => v - b[i])); }, long = apart(); let most = 0;
    assert.ok(Math.abs(c.ends()[0][2] + c.ends()[1][2]) < 1e-4, 'the flag starts in the middle'); while (!c.over) { c.step(); most = Math.max(most, apart()); }
    assert.deepEqual(c.results().map(r => r.state), flip ? ['lost', 'won'] : ['won', 'lost']); assert.ok(most < long + 0.15, 'the rope stretched'); c.free();
  }
});
