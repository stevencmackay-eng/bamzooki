import test from 'node:test';import assert from 'node:assert/strict';import WebSocket from 'ws';import http from 'node:http';
import { start } from '../server.js';import { STARTERS } from '../public/designs.js';import { jpeg } from './jpeg.js';import { keyFor } from '../public/pictures.js';import { winner } from '../public/contest.js';
const player = port => { const ws = new WebSocket(`ws://localhost:${port}/play`), got = [], waits = [];
  ws.on('message', d => { const m = JSON.parse(d); got.push(m); for (const w of [...waits]) if (w.f(m)) { waits.splice(waits.indexOf(w), 1); w.ok(m); } });
  return { ws, got, open: new Promise(r => ws.on('open', r)), send: m => ws.send(JSON.stringify(m)), next: (f, from = 0) => { const h = got.slice(from).find(f); return h ? Promise.resolve(h) : new Promise((ok, no) => { waits.push({ f, ok }); setTimeout(() => no(new Error('waited too long for ' + f)), 25e3); }); } }; };
const phase = (p, n = 2) => m => m.type === 'room' && m.phase === p && m.players.length === n;

test('a whole match, with a player dropping out and coming back', async () => {
  const s = await start({ speed: 25 }); try {
    const a = player(s.port), b = player(s.port), c = player(s.port); await Promise.all([a.open, b.open, c.open]);
    a.send({ type: 'create', name: '  Ann   <b>', minutes: 5 }); const seat = await a.next(m => m.type === 'seat');
    c.send({ type: 'join', code: 'ZZZZZ' }); assert.match((await c.next(m => m.type === 'refused')).text, /no match/);
    b.send({ type: 'join', code: seat.code.toLowerCase(), name: 'Bo' }); const seatB = await b.next(m => m.type === 'seat'); await a.next(phase('lobby'));
    c.send({ type: 'join', code: seat.code }); await c.next(m => m.type === 'refused' && /two players/.test(m.text));
    b.send({ type: 'start' }); a.send({ type: 'start' }); await b.next(phase('build'));
    a.send({ type: 'design', design: STARTERS.scuttler() }); b.send({ type: 'design', design: { parts: 'junk' } }); b.send({ type: 'design', design: STARTERS.spindle() });
    await new Promise(r => setTimeout(r, 100)); b.ws.close();
    const b2 = player(s.port); await b2.open; b2.send({ type: 'join', code: seat.code, token: seatB.token });
    const back = await b2.next(m => m.type === 'seat'); assert.equal(back.design.name, 'Spindle'); assert.equal(b2.got[0].type, 'seat');
    a.send({ type: 'ready', ready: true }); b2.send({ type: 'ready', ready: true });
    const over = await a.next(phase('over')), shows = a.got.filter(m => m.type === 'show'), same = b2.got.filter(m => m.type === 'show');
    assert.equal(shows.length, 3); assert.deepEqual(shows.map(x => x.frames), same.map(x => x.frames));
    assert.deepEqual(over.points, [2, 1]); // Scuttler wins the races, Spindle the block push
    a.send({ type: 'ready', ready: true }); b2.send({ type: 'ready', ready: true });
    const again = await b2.next(m => phase('build')(m) && m.points.join() === '0,0', b2.got.findIndex(phase('over'))); assert.ok(again);
  } finally { await s.stop(); } });

test('time runs out for a player who sends nothing', async () => {
  const s = await start({ speed: 200 }); try {
    const a = player(s.port), b = player(s.port); await Promise.all([a.open, b.open]);
    a.send({ type: 'create', minutes: 3 }); const { code } = await a.next(m => m.type === 'seat'); b.send({ type: 'join', code }); await a.next(phase('lobby')); a.send({ type: 'start' }); await a.next(phase('build'));
    a.send({ type: 'design', design: STARTERS.strider() }); const over = await b.next(phase('over')); assert.deepEqual(over.points, [3, 0]);
    b.send({ type: 'leave' }); await a.next(phase('lobby', 1), a.got.length - 1); } finally { await s.stop(); } });

test('pictures reach everyone in the match, and go when it ends', async () => {
  const s = await start({ speed: 25 }); const get = p => new Promise(r => http.get({ port: s.port, path: p }, x => { const b = []; x.on('data', d => b.push(d)); x.on('end', () => r([x.statusCode, x.headers['content-type'], Buffer.concat(b)])); }));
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
    const bad = new WebSocket(`ws://localhost:${s.port}/play`, { headers: { origin: 'https://evil.example' } }); assert.equal(await new Promise(r => bad.on('close', r)), 4003);
  } finally { await s.stop(); } });

test('winners', () => { const r = (time, best) => ({ time, best });
  assert.equal(winner('sprint', [r(5, 10), r(6, 10)]), 0); assert.equal(winner('sprint', [r(null, 9), r(20, 10)]), 1); assert.equal(winner('sprint', [r(null, 3), r(null, 3.01)]), -1); assert.equal(winner('push', [r(null, 1), r(null, 2)]), 1); });
