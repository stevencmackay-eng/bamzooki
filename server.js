// Zook Arena: serves the game and runs online matches. Matches live in memory, so a restart ends them.
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { clean } from './public/edit.js';
import { pictureStore } from './server-pictures.js';
import { STARTERS } from './public/designs.js';
import { EVENTS, MAX_PLAYERS, cleanPlan, pairUp, points, roundsFor } from './public/contest.js';
import { heats } from './heats.js';
import { fights } from './fights.js';

const here = path.dirname(fileURLToPath(import.meta.url)), PUBLIC = path.join(here, 'public'), NM = path.join(here, 'node_modules');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp' };
const LIBS = { '/lib/three/': path.join(NM, 'three'), '/lib/rapier/': path.join(NM, '@dimforge/rapier3d-compat') };

export function start({ port = 0, speed = 1, patience } = {}) { // speed > 1 shortens the waits, for tests
  // ---------- files ----------
  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'text/plain; charset=utf-8', extra = {}) => { res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', ...extra }); res.end(req.method === 'HEAD' ? undefined : body); };
    if (req.method === 'POST' && req.url.startsWith('/work/')) return work(req, send);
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
  const lab = heats({ patience }), final = fights({ stall: patience, speed });
  async function work(req, send) { // a heat worked out by a player's browser
    const id = req.url.slice(6); if (!lab.wants(id)) { req.resume(); return send(410, 'Not needed'); }
    try {
      const parts = []; let size = 0; for await (const c of req) { if ((size += c.length) > 4e6) { send(413, 'Too big'); return req.destroy(); } parts.push(c); }
      send(await lab.take(id, Buffer.concat(parts)) ? 200 : 410, 'ok');
    } catch { if (!req.destroyed) send(400, 'Bad heat'); }
  }

  // ---------- matches ----------
  const rooms = new Map(), pictures = pictureStore(rooms), MINUTES = [3, 5, 10, 15, 20, 30], IDLE = 45 * 60e3, wait = s => s * 1000 / speed;
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O, which are easy to misread
  const newCode = () => { let c; do c = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(c)); return c; };
  const say = (p, m) => { if (p.ws?.readyState === 1) p.ws.send(JSON.stringify({ ...m, now: Date.now() })); };
  const here = room => room.players.filter(p => p.ws), hostOf = room => here(room)[0];
  // `players` are the people in the match now. `entries` are the Zooks in the last contests, which stay put when someone leaves.
  const state = (room, you) => ({
    type: 'room', code: room.code, you: room.players.indexOf(you), host: room.players.indexOf(hostOf(room)), phase: room.phase, minutes: room.minutes, plan: room.plan, endsAt: room.endsAt, round: room.round,
    players: room.players.map(p => ({ name: p.name, here: !!p.ws, ready: p.ready })),
    entry: room.entries.indexOf(you.entry), entries: room.entries.map(e => ({ name: e.name, points: e.points })), log: room.phase === 'over' ? room.log : [],
  });
  const update = room => room.players.forEach(p => say(p, state(room, p)));
  const close = room => { clearTimeout(room.timer); rooms.delete(room.code); };
  const announce = (room, m) => { const text = JSON.stringify({ ...m, now: Date.now() }); for (const p of here(room)) if (p.ws.readyState === 1) p.ws.send(text); }; // the same for everyone, so it is only written out once

  const playable = room => roundsFor(room.plan, here(room).length).length > 0; // false if only contests for pairs are chosen and the number of players is odd
  function build(room) {
    room.players = here(room); // anyone who has gone gives up their place
    Object.assign(room, { phase: 'build', endsAt: Date.now() + room.minutes * 60e3 / speed, round: 0, entries: [], log: [], show: null });
    for (const p of room.players) { p.ready = false; p.design = p.entry = p.pictures = null; }
    clearTimeout(room.timer); room.timer = setTimeout(() => contests(room), room.endsAt - Date.now() + wait(1.5)); update(room); // the extra moment lets last changes arrive
  }
  async function contests(room) {
    if (room.phase !== 'build') return;
    clearTimeout(room.timer); room.phase = 'contest'; room.endsAt = null;
    const run = room.run = {}, stopped = () => rooms.get(room.code) !== room || room.run !== run;
    const E = room.entries = room.players.map(p => p.entry = { name: p.name, key: p.token, points: 0, design: pictures.pack(p, p.design || STARTERS.blank()) }); update(room);
    const helpers = () => stopped() ? [] : here(room).map(p => ({ key: p.token, send: m => say(p, m) }));
    // One contest is made of heats: every Zook by itself in a race, or pairs in sumo and tug of war.
    const hold = async ({ event, nth, of }, who) => {
      const start = nth === 1 ? 0 : randomInt(1, 1000) / 1000; // the same for everyone, so no Zook gets a better start
      const done = await Promise.all(who.map(w => lab.run(event, w.map(i => E[i].design), w.map(i => E[i].key), helpers, start))); if (done.includes(null)) return null;
      const results = []; done.forEach((h, k) => h.results.forEach((r, j) => { results[who[k][j]] = r; }));
      return { event, nth, of, results, points: points(event, results), time: Math.max(...done.map(h => h.time)), heats: done.map(({ bodies, data, marks, time }, k) => ({ who: who[k], bodies, data, marks, time })) };
    };
    const rounds = roundsFor(room.plan, E.length), all = E.map((_, i) => [i]); let met = [];
    // Each contest is worked out while the one before it plays. Sumo and tug of war pair Zooks by the points they will have by then.
    const prepare = (r, totals) => {
      if (!r || EVENTS[r.event].live) return null; if (!EVENTS[r.event].pairs) return hold(r, all);
      const who = pairUp(totals, met); if (who.some(([a, b]) => met.some(m => m.includes(a) && m.includes(b)))) met = []; // everyone has met, so start over
      met.push(...who); return hold(r, who);
    };
    let coming = prepare(rounds[0], E.map(() => 0));
    for (const [i, r] of rounds.entries()) {
      const names = E.map(e => e.name), designs = E.map(e => e.design), about = { round: i + 1, rounds: rounds.length, nth: r.nth, of: r.of };
      if (EVENTS[r.event].live) { // the deathmatch: one player's browser runs it for everyone
        room.round = i + 1;
        const fight = await final.run({ present: () => here(room), entry: p => E.indexOf(p.entry), count: E.length, say, stopped, open: (m, quiet) => { room.show = { ...m, ...about, names, designs }; if (!quiet) announce(room, room.show); }, hold: f => { room.fight = f; } });
        room.fight = null; if (stopped()) return;
        if (!fight) { announce(room, { type: 'error', text: 'The deathmatch could not be run, so nobody scores.' }); continue; }
        fight.points.forEach((n, k) => { E[k].points += n; }); room.log.push({ event: 'fight', ...fight }); announce(room, { type: 'fought', ...fight });
        await new Promise(r => { room.timer = setTimeout(r, wait(4)); }); if (stopped()) return; continue;
      }
      const show = await coming; if (stopped()) return; coming = prepare(rounds[i + 1], E.map((e, k) => e.points + (show?.points[k] || 0)));
      if (!show) { announce(room, { type: 'error', text: 'That contest could not be run, so nobody scores.' }); continue; }
      room.round = i + 1; room.show = { type: 'show', ...about, names, designs, ...show, startsAt: Date.now() + wait(6) };
      announce(room, room.show);
      await new Promise(r => { room.timer = setTimeout(r, wait(6 + show.time + 7)); });
      if (stopped()) return;
      show.points.forEach((n, k) => { E[k].points += n; }); room.log.push({ event: show.event, results: show.results, points: show.points });
    }
    room.phase = 'over'; room.show = null; room.players = room.players.filter(p => !p.left); for (const p of room.players) p.ready = false; update(room);
  }

  const handlers = {
    create(ws, m) {
      if (rooms.size >= 200) return say({ ws }, { type: 'refused', text: 'Too many matches are running. Try again later.' });
      const room = { code: newCode(), phase: 'lobby', minutes: MINUTES.includes(m.minutes) ? m.minutes : 10, plan: cleanPlan(m.plan), players: [], entries: [], log: [], round: 0, touched: Date.now() };
      rooms.set(room.code, room); enter(ws, room, m);
    },
    join(ws, m) {
      const room = rooms.get(String(m.code || '').toUpperCase().trim()), no = text => say({ ws }, { type: 'refused', text });
      if (!room) return no('There is no match with that code. It may have ended.');
      const back = room.players.find(p => p.token === m.token);
      if (back) { if (back.ws && back.ws !== ws) { back.ws.seat = null; back.ws.close(4000, 'Opened somewhere else'); } back.left = false; sit(ws, room, back); say(back, { type: 'seat', code: room.code, token: back.token, design: pictures.pack(back, back.design, true) }); update(room); // the seat goes first, as it carries the Zook they were building
        if (room.show && room.phase === 'contest') { say(back, room.show); room.fight?.back(back); } return; }
      if (room.phase === 'build' || room.phase === 'contest') return no('That match has already started. You can join when it finishes.');
      if (room.players.length >= MAX_PLAYERS) { const gone = room.players.findIndex(p => !p.ws); if (gone < 0) return no(`That match already has ${MAX_PLAYERS} players.`); room.players.splice(gone, 1); }
      enter(ws, room, m);
    },
    start(ws, m, room, p) { if ((room.phase === 'lobby' || (room.phase === 'over' && p.ready)) && hostOf(room) === p && here(room).length >= 2 && playable(room)) build(room); }, // after a match, the host can start again without waiting for everyone
    plan(ws, m, room, p) { if ((room.phase === 'lobby' || room.phase === 'over') && hostOf(room) === p) { room.plan = cleanPlan(m.plan); update(room); } },
    design(ws, m, room, p) { if (room.phase === 'build') { const d = clean(m.design); if (d) { p.design = d; pictures.prune(p); } } },
    picture(ws, m, room, p) { if (room.phase === 'build') pictures.add(p, m.key, m.data); },
    ready(ws, m, room, p) {
      if (room.phase === 'build') { p.ready = !!m.ready; update(room); early(room); }
      else if (room.phase === 'over') { p.ready = !!m.ready; if (here(room).length >= 2 && here(room).every(q => q.ready) && playable(room)) build(room); else update(room); }
    },
    leave(ws, m, room, p) { ws.seat = null; gone(room, p, true); },
    trial(ws, m, room, p) { room.fight?.trial(p, m.ms); },
    fought(ws, m, room, p) { room.fight?.done(p, m.results); },
    ping() {},
  };
  // The contests begin early once everyone is finished. Someone who left for good isn't waited for, but someone who lost their connection is.
  const finished = room => room.phase === 'build' && room.players.every(q => q.ready || q.left);
  function early(room) { if (finished(room)) { clearTimeout(room.timer); room.timer = setTimeout(() => finished(room) ? contests(room) : (room.timer = setTimeout(() => contests(room), Math.max(0, room.endsAt - Date.now()) + wait(1.5))), wait(1)); } }
  const nameOf = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
  function sit(ws, room, p) { p.ws = ws; ws.seat = { room, p }; }
  function enter(ws, room, m) {
    const p = { name: nameOf(m.name), token: randomBytes(12).toString('hex'), ready: false, design: null, entry: null, left: false }; room.players.push(p); sit(ws, room, p);
    say(p, { type: 'seat', code: room.code, token: p.token, design: null }); update(room);
  }
  function gone(room, p, left) {
    p.ws = null; room.fight?.lost(p);
    // In the lobby or after a match the seat opens up again. Mid-match the Zook carries on without its builder, who can come back.
    if (left && (room.phase === 'lobby' || room.phase === 'over')) room.players = room.players.filter(q => q !== p); else p.left = left;
    if (!room.players.length || (left && room.players.every(q => !q.ws))) return close(room);
    update(room); if (left) early(room);
  }

  const wss = new WebSocketServer({ server, path: '/play', maxPayload: 256 * 1024 });
  wss.on('connection', (ws, req) => {
    // Only this site's own pages may open a match connection.
    try { if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return ws.close(4003, 'Wrong site'); } catch { return ws.close(4003, 'Wrong site'); }
    let budget = 40, refill = Date.now(), live = 90, filled = refill; ws.alive = true; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => {});
    ws.on('message', (data, binary) => {
      const t = Date.now();
      if (binary) { // the deathmatch: controls and snapshots, with an allowance of their own
        live = Math.min(90, live + (t - filled) * 0.06); filled = t; const s = ws.seat; if (live < 1 || !s) return; live--; s.room.touched = t; s.room.fight?.data(s.p, data); return;
      }
      budget = Math.min(40, budget + (t - refill) / 100); refill = t; if (--budget < 0) return ws.close(4008, 'Too many messages');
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

  return new Promise(done => server.listen(port, '0.0.0.0', () => done({ port: server.address().port, rooms, stop: async () => { clearInterval(sweep); rooms.forEach(close); wss.clients.forEach(c => c.terminate()); wss.close(); server.close(); await lab.stop(); } })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) start({ port: +process.env.PORT || 3000, speed: +process.env.SPEED || 1 }).then(s => console.log(`Zook Arena is running at http://localhost:${s.port}`));
