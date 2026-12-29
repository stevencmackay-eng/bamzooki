// Zook Arena: serves the game and runs online matches. Matches live in memory, so a restart ends them.
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomInt } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { clean } from './public/edit.js';
import { pictureStore } from './server-pictures.js';
import { STARTERS } from './public/designs.js';
import { ORDER } from './public/contest.js';

const here = path.dirname(fileURLToPath(import.meta.url)), PUBLIC = path.join(here, 'public'), NM = path.join(here, 'node_modules');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const LIBS = { '/lib/three/': path.join(NM, 'three'), '/lib/rapier/': path.join(NM, '@dimforge/rapier3d-compat') };

export function start({ port = 0, speed = 1 } = {}) { // speed > 1 shortens the waits, for tests
  // ---------- files ----------
  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'text/plain; charset=utf-8', extra = {}) => { res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', ...extra }); res.end(req.method === 'HEAD' ? undefined : body); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Not allowed');
    let url; try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(400, 'Bad address'); }
    if (url === '/health') return send(200, 'ok');
    if (url === '/status') return send(200, JSON.stringify({ matches: [...rooms.values()].filter(r => r.phase === 'build' || r.phase === 'contest').length, waiting: rooms.size }), 'application/json'); // check this before an update, which ends any match
    if (url === '/robots.txt') return send(200, 'User-agent: *\nDisallow: /\n');
    if (url.startsWith('/picture/')) { const b = pictures.read(url); return b ? send(200, b, 'image/jpeg', { 'cache-control': 'private, max-age=86400' }) : send(404, 'Not found'); }
    const lib = Object.keys(LIBS).find(k => url.startsWith(k)), base = lib ? LIBS[lib] : PUBLIC;
    const file = path.resolve(base, '.' + path.sep + (lib ? url.slice(lib.length) : url === '/' ? 'index.html' : url.slice(1))), type = TYPES[path.extname(file)];
    if (!file.startsWith(base + path.sep) || !type) return send(404, 'Not found');
    try { send(200, await readFile(file), type, { 'cache-control': lib ? 'public, max-age=604800' : 'no-cache' }); } catch { send(404, 'Not found'); }
  });

  // ---------- physics ----------
  let worker, jobs = new Map(), nextJob = 1;
  const boot = () => {
    worker = new Worker(new URL('./sim-worker.js', import.meta.url));
    worker.on('message', m => { const j = jobs.get(m.id); jobs.delete(m.id); j?.(m.show || null); });
    worker.on('error', e => { console.error('Physics worker failed', e); const old = jobs; jobs = new Map(); boot(); old.forEach(j => j(null)); });
  };
  boot();
  const simulate = (event, designs) => new Promise(done => { const id = nextJob++; jobs.set(id, done); worker.postMessage({ id, event, designs }); });

  // ---------- matches ----------
  const rooms = new Map(), pictures = pictureStore(rooms), MINUTES = [3, 5, 10, 15, 20, 30], IDLE = 45 * 60e3, wait = s => s * 1000 / speed;
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O, which are easy to misread
  const newCode = () => { let c; do c = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(c)); return c; };
  const say = (p, m) => { if (p.ws?.readyState === 1) p.ws.send(JSON.stringify({ ...m, now: Date.now() })); };
  const state = (room, you) => ({
    type: 'room', code: room.code, you, phase: room.phase, minutes: room.minutes, endsAt: room.endsAt, round: room.round, points: room.points,
    players: room.players.map(p => ({ name: p.name, here: !!p.ws, ready: p.ready })),
  });
  const update = room => room.players.forEach((p, i) => say(p, state(room, i)));
  const close = room => { clearTimeout(room.timer); rooms.delete(room.code); };

  function build(room) {
    Object.assign(room, { phase: 'build', endsAt: Date.now() + room.minutes * 60e3 / speed, points: [0, 0], round: 0, shows: [], show: null });
    for (const p of room.players) { p.ready = false; p.design = null; p.pictures = null; }
    clearTimeout(room.timer); room.timer = setTimeout(() => contests(room), room.endsAt - Date.now() + wait(1.5)); update(room); // the extra moment lets last changes arrive
  }
  async function contests(room) {
    if (room.phase !== 'build') return;
    clearTimeout(room.timer); room.phase = 'contest'; room.endsAt = null;
    const run = room.run = {}, designs = room.players.map(p => pictures.pack(p, p.design || STARTERS.blank())); update(room);
    const shows = ORDER.map(e => simulate(e, designs)); // later contests are worked out while the first one plays
    for (let i = 0; i < ORDER.length; i++) {
      const show = await shows[i]; if (rooms.get(room.code) !== room || room.run !== run) return;
      if (!show) { room.players.forEach(p => say(p, { type: 'error', text: 'That contest could not be run, so nobody scores.' })); continue; }
      room.round = i + 1;
      room.show = { type: 'show', round: i + 1, rounds: ORDER.length, designs, ...show, startsAt: Date.now() + wait(6) };
      room.players.forEach(p => say(p, room.show));
      await new Promise(r => { room.timer = setTimeout(r, wait(6 + show.time + 6)); });
      if (rooms.get(room.code) !== room || room.run !== run) return;
      if (show.winner >= 0) room.points[show.winner]++;
    }
    room.phase = 'over'; room.show = null; for (const p of room.players) p.ready = false; update(room);
  }

  const handlers = {
    create(ws, m) {
      if (rooms.size >= 200) return say({ ws }, { type: 'refused', text: 'Too many matches are running. Try again later.' });
      const room = { code: newCode(), phase: 'lobby', minutes: MINUTES.includes(m.minutes) ? m.minutes : 10, players: [], points: [0, 0], round: 0, touched: Date.now() };
      rooms.set(room.code, room); enter(ws, room, m);
    },
    join(ws, m) {
      const room = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room) return say({ ws }, { type: 'refused', text: 'There is no match with that code. It may have ended.' });
      const back = room.players.find(p => p.token === m.token);
      if (back) { if (back.ws && back.ws !== ws) { back.ws.seat = null; back.ws.close(4000, 'Opened somewhere else'); } sit(ws, room, back); say(back, { type: 'seat', code: room.code, token: back.token, design: pictures.pack(back, back.design, true) }); update(room); // the seat goes first, as it carries the Zook they were building
        if (room.show && room.phase === 'contest') say(back, room.show); return; }
      if (room.players.length >= 2) return say({ ws }, { type: 'refused', text: 'That match already has two players.' });
      enter(ws, room, m);
    },
    start(ws, m, room, p) { if (room.phase === 'lobby' && room.players[0] === p && room.players.length === 2 && room.players.every(q => q.ws)) build(room); },
    design(ws, m, room, p) { if (room.phase === 'build') { const d = clean(m.design); if (d) { p.design = d; pictures.prune(p); } } },
    picture(ws, m, room, p) { if (room.phase === 'build') pictures.add(p, m.key, m.data); },
    ready(ws, m, room, p) {
      if (room.phase === 'build') { p.ready = !!m.ready; update(room); if (room.players.every(q => q.ready)) { clearTimeout(room.timer); room.timer = setTimeout(() => room.players.every(q => q.ready) && contests(room), wait(1)); } }
      else if (room.phase === 'over') { p.ready = !!m.ready; if (room.players.length === 2 && room.players.every(q => q.ready && q.ws)) build(room); else update(room); }
    },
    leave(ws, m, room, p) { ws.seat = null; gone(room, p, true); },
    ping() {},
  };
  const nameOf = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
  function sit(ws, room, p) { p.ws = ws; ws.seat = { room, p }; }
  function enter(ws, room, m) {
    const p = { name: nameOf(m.name), token: randomBytes(12).toString('hex'), ready: false, design: null }; room.players.push(p); sit(ws, room, p);
    say(p, { type: 'seat', code: room.code, token: p.token, design: null }); update(room);
  }
  function gone(room, p, left) {
    p.ws = null;
    // In the lobby or after a match the seat opens up again. Mid-match the Zook carries on without its builder, who can come back.
    if (left && (room.phase === 'lobby' || room.phase === 'over')) { room.players = room.players.filter(q => q !== p); if (room.phase === 'over') { room.phase = 'lobby'; room.points = [0, 0]; } }
    if (!room.players.length || (left && room.players.every(q => !q.ws))) close(room); else update(room);
  }

  const wss = new WebSocketServer({ server, path: '/play', maxPayload: 256 * 1024 });
  wss.on('connection', (ws, req) => {
    // Only this site's own pages may open a match connection.
    try { if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return ws.close(4003, 'Wrong site'); } catch { return ws.close(4003, 'Wrong site'); }
    let budget = 40, refill = Date.now(); ws.alive = true; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => {});
    ws.on('message', data => {
      const t = Date.now(); budget = Math.min(40, budget + (t - refill) / 100); refill = t; if (--budget < 0) return ws.close(4008, 'Too many messages');
      let m; try { m = JSON.parse(data); } catch { return; }
      if (!m || !Object.hasOwn(handlers, m.type)) return;
      const s = ws.seat; if (m.type === 'create' || m.type === 'join') { if (!s) handlers[m.type](ws, m); return; }
      if (s) { s.room.touched = t; handlers[m.type](ws, m, s.room, s.p); }
    });
    ws.on('close', () => { const s = ws.seat; if (s && s.p.ws === ws) gone(s.room, s.p, false); });
  });
  const sweep = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
    for (const r of rooms.values()) if (Date.now() - r.touched > IDLE || (r.players.every(p => !p.ws) && Date.now() - r.touched > 10 * 60e3)) { r.players.forEach(p => p.ws?.close(4001, 'Match ended')); close(r); }
  }, 30e3);

  return new Promise(done => server.listen(port, '0.0.0.0', () => done({ port: server.address().port, rooms, stop: async () => { clearInterval(sweep); rooms.forEach(close); wss.clients.forEach(c => c.terminate()); wss.close(); server.close(); await worker.terminate(); } })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) start({ port: +process.env.PORT || 3000, speed: +process.env.SPEED || 1 }).then(s => console.log(`Zook Arena is running at http://localhost:${s.port}`));
