// Online matches: the connection to the server and the screens around it.
// `game` is the builder: { startBuild(design), stopBuild(), show(show, my place in it, clock), endShow(), design(), keep(), idle() }.
import { EVENTS, LEVELS, MAX_PLAYERS, MAX_ROUNDS, cleanPlan, roundsFor, describe } from './contest.js';
import { trim } from './edit.js';
import * as store from './store.js';
const $ = id => document.getElementById(id);
const seats = { get: c => { try { return sessionStorage.getItem('seat-' + c); } catch { return null; } }, set: (c, t) => { try { sessionStorage.setItem('seat-' + c, t); } catch {} }, drop: c => { try { sessionStorage.removeItem('seat-' + c); } catch {} } };
const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };

export function matches(game) {
  let ws = null, room = null, code = null, skew = -Infinity, phase = null, left = false, tries = 0, sent = '', mine = null, dirty = null, heater = null, pics = new Set(); // pics: pictures the server already has
  const now = () => Date.now() + (Number.isFinite(skew) ? skew : 0); // the server's clock, so everyone sees the same countdown
  const send = m => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  const open = d => { if (!d.open) d.showModal(); }, shut = (...ds) => ds.forEach(d => d.open && d.close());
  const problem = t => { $('oops').textContent = t; $('oops').hidden = !t; };

  function connect(first) {
    left = false; $('make').disabled = $('join').disabled = true; problem('');
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/play`); ws.binaryType = 'arraybuffer';
    const me = ws, slow = setTimeout(() => problem('Waking the server up. This can take a minute.'), 3000);
    ws.onopen = () => { clearTimeout(slow); problem(''); tries = 0; send(first); };
    ws.onmessage = e => { if (typeof e.data !== 'string') return live(e.data); const m = JSON.parse(e.data); if (m.now) skew = Math.max(skew, m.now - Date.now()); on[m.type]?.(m); };
    ws.onclose = e => {
      clearTimeout(slow); if (ws !== me) return; ws = null; $('make').disabled = $('join').disabled = false; if (left) return;
      if (e.code === 4000 || e.code === 4001 || !code || tries >= 20) { const lost = !!code; home(e.code === 4000 ? 'You opened this match in another tab.' : lost ? 'The match has ended.' : 'Could not reach the server. Try again in a minute.'); return; }
      tries++; $('link').hidden = false; setTimeout(() => { if (!ws && !left && code) connect({ type: 'join', code, token: seats.get(code), name: store.name.get() }); }, Math.min(1000 * tries, 5000));
    };
  }
  let hosting = false, designs = [];
  const raw = b => { if (ws?.readyState === 1) ws.send(b); };
  const live = b => { const d = new Uint8Array(b); if (d[0] === 1) { if (hosting) game.fight.input(d[1], d[2], d[3]); } else if (!hosting) game.fight.push(b); };
  const on = {
    seat(m) { plan = null; sent = ''; pics = new Set(); code = m.code; mine = m.design; seats.set(code, m.token); history.replaceState(null, '', '#' + code); $('link').hidden = true; $('make').disabled = $('join').disabled = false; },
    refused(m) { if (code) seats.drop(code); home(m.text); },
    error(m) { $('banner').textContent = m.text; },
    room(m) {
      const was = phase; room = m; phase = m.phase; const rivals = m.players.filter((_, i) => i !== m.you);
      shut($('home')); if (phase !== 'lobby') shut($('lobby')); if (phase !== 'over') shut($('over'));
      if (phase === 'lobby') lobby();
      if (phase === 'build') {
        if (was !== 'build') { sent = ''; pics = new Set(); game.startBuild(was === null && mine); mine = null; }
        $('versus').textContent = rivals.length === 1 ? `against ${rivals[0].name}${!rivals[0].here ? ' (offline)' : rivals[0].ready ? ' (finished)' : ''}` : `${rivals.filter(p => p.ready).length} of ${rivals.length} rivals finished`;
        $('ready').textContent = m.players[m.you].ready ? 'Keep building' : 'I’m finished'; $('ready').setAttribute('aria-pressed', m.players[m.you].ready);
      }
      if (phase === 'contest' && was !== 'contest') { game.stopBuild(); $('event').textContent = 'Time’s up!'; $('banner').textContent = 'The Zooks are walking to the start line.'; }
      if (phase === 'over') over();
    },
    // The deathmatch. The server picks one player's browser to run it, which sends the rest what it sees.
    fight(m) { hosting = false; game.fight.open(m, room.entry, { delay: 0.13, send: (keys, clicks) => hosting ? game.fight.input(room.entry, keys, clicks) : raw(Uint8Array.of(1, keys, clicks)) }); if (m.trial) game.fight.trial(m.designs, ms => send({ type: 'trial', ms })); designs = m.designs; },
    host(m) { hosting = true; let n = 0; game.fight.host({ designs, auto: m.auto, delay: m.delay }, { snapshot: b => { if (n++ % 4 === 0) raw(b.slice(0)); }, done: results => send({ type: 'fought', results }) }); },
    unhost() { hosting = false; game.fight.halt(); },
    auto(m) { game.fight.auto(m.i, m.on); },
    fought(m) { hosting = false; game.fight.result(m); },
    show(m) { game.show(m, room.entry, () => (now() - m.startsAt) / 1000); },
    work(m) { heater ??= new Worker('heat-worker.js', { type: 'module' }); heater.onerror = () => { heater = null; }; heater.postMessage(m); }, // a heat for this browser to work out; if it fails the server asks someone else
  };

  function home(text = '') {
    left = true; if (ws) { const w = ws; ws = null; w.close(); } if (phase && phase !== 'lobby') game.idle(); phase = room = code = null; $('link').hidden = true;
    history.replaceState(null, '', location.pathname); shut($('lobby'), $('over')); invited(''); open($('home')); problem(text); $('make').disabled = $('join').disabled = false;
  }
  function invited(c) { $('code-in').value = c; $('home').classList.toggle('invited', !!c); $('intro').textContent = c ? 'You’ve been invited to a match. Say who you are, then join.' : 'Build a creature against the clock, then watch it compete. Your Zook runs the contests by itself, so how you built it is what counts. If there is a deathmatch, you steer.'; }
  function lobby() {
    if (phase === 'lobby') game.idle(true); open($('lobby')); const link = `${location.origin}/#${room.code}`, host = room.you === room.host, n = room.players.length, near = room.players.filter(p => p.here).length;
    $('share').value = link; $('bigcode').textContent = room.code; $('rules').textContent = `You get ${room.minutes} minutes to build a Zook, then it takes on the contests below.`; setup($('setup-lobby'));
    $('people').replaceChildren(...room.players.map((p, i) => el('p', p.name + (i === room.you ? ' (you)' : i === room.host ? ' (host)' : '') + (p.here ? '' : ', offline')))); if (near < 2) $('people').append(el('p', 'Waiting for someone to join…', 'note')); $('howmany').textContent = `${n} of ${MAX_PLAYERS}`;
    $('begin').hidden = !host; $('begin').disabled = near < 2 || !!blocked(); $('begin').textContent = near < 2 ? 'Start building' : `Start building with ${near} players`; $('hold').hidden = host; $('sharing').hidden = near >= MAX_PLAYERS;
  }
  // ---------- the match setup ----------
  // The host ticks contests and sets how many rounds of each. Everyone else sees the same list change as they do it.
  let plan = null, owner = false, later = null; const rows = {}, kept = {}; // plan: what the host has chosen, which runs a moment ahead of the server. kept: rounds to go back to when a contest is ticked again
  const nearby = () => room.players.filter(p => p.here).length, rounds = n => `${n} round${n === 1 ? '' : 's'}`;
  const blocked = () => LEVELS.every(e => !plan[e]) ? 'Pick at least one contest to start.' : nearby() >= 2 && !roundsFor(plan, nearby()).length ? `Sumo and tug of war need an even number of players, and there are ${nearby()}. Pick another contest too.` : '';
  const tell = () => { clearTimeout(later); later = null; if (plan && owner) send({ type: 'plan', plan }); };
  function choose(e, n) { if (!owner || plan[e] === n) return; if (n) kept[e] = n; plan = { ...plan, [e]: n }; store.plan.set(plan); later ??= setTimeout(tell, 150); phase === 'over' ? over() : lobby(); } // at most a few messages a second while the slider moves
  for (const e of LEVELS) {
    const row = el('div', '', 'level'), pic = el('img'), label = el('label', '', 'tick'), box = el('input'), many = el('div', '', 'many'), slide = el('input'), out = el('output'); pic.src = `levels/${e}.webp`; pic.alt = ''; pic.width = 104; pic.height = 78;
    box.type = 'checkbox'; box.id = `level-${e}`; label.append(box, el('span', EVENTS[e].name)); Object.assign(slide, { type: 'range', min: 1, max: MAX_ROUNDS, step: 1 }); slide.setAttribute('aria-label', `Rounds of ${EVENTS[e].name.toLowerCase()}`);
    box.onchange = () => choose(e, box.checked ? kept[e] || 1 : 0); slide.oninput = () => choose(e, +slide.value); many.append(slide, out); row.append(pic, label, many); row.title = EVENTS[e].rule; $('levels').append(row); rows[e] = { row, box, slide, out };
  }
  function setup(place) {
    const mine = room.you === room.host, n = nearby(); if (!plan || !mine || !owner) plan = cleanPlan(room.plan); owner = mine;
    if ($('setup').parentNode !== place) place.append($('setup')); $('setup').classList.toggle('guest', !mine);
    for (const e of LEVELS) {
      const { row, box, slide, out } = rows[e], k = plan[e], odd = !!k && !!EVENTS[e].pairs && n > 1 && n % 2 === 1; if (k) kept[e] = k; row.classList.toggle('off', !k); box.checked = !!k; box.disabled = !mine; slide.disabled = !mine || !k; slide.value = k || kept[e] || 1;
      out.textContent = !k ? 'Off' : odd && !mine ? `${rounds(k)}, skipped` : rounds(k); out.classList.toggle('why', odd);
    }
    const total = roundsFor(plan, n > 1 ? n : 2).length, skip = n > 1 && n % 2 === 1 && LEVELS.some(e => EVENTS[e].pairs && plan[e]); $('setuptotal').textContent = `${rounds(total)} in all`; $('setup-over').firstElementChild.textContent = `Contests in the next match (${rounds(total)})`;
    $('setupnote').textContent = `${mine ? 'Tick the contests you want and slide to set the rounds. Everyone here sees your choices.' : `${room.players[room.host]?.name || 'The host'} picks these.`}${skip ? ` Sumo and tug of war are one on one, so they are skipped while there are ${n} players.` : ''}`;
    $('blocked').textContent = blocked(); $('blocked').hidden = !mine || !blocked();
  }
  function over() {
    const { entries: E, entry: me, log } = room, order = E.map((_, i) => i).sort((a, b) => E[b].points - E[a].points || a - b), top = order.filter(i => E[i].points === E[order[0]].points); game.endShow(); open($('over')); setup($('setup-over'));
    $('verdict').textContent = top.length > 1 ? (E.length === 2 ? 'It’s a draw!' : `${top.map(i => i === me ? 'You' : E[i].name).join(', ')} share first place!`) : top[0] === me ? 'You win!' : `${E[top[0]].name} wins!`;
    const table = el('table', ''), head = el('tr', ''), wrap = el('thead', ''), body = el('tbody', ''); const kinds = LEVELS.map(e => log.filter(r => r.event === e)).filter(l => l.length); head.append(el('th', ''), el('th', 'Points'), ...kinds.map(l => el('th', EVENTS[l[0].event].name))); wrap.append(head); table.append(wrap, body);
    for (const i of order) {
      const row = el('tr', '', i === me ? 'me' : ''); row.append(el('th', E[i].name), el('td', E[i].points, 'total'));
      for (const l of kinds) { // one column for each contest, with its rounds under each other
        const c = el('td', '', EVENTS[l[0].event].live ? 'long' : ''); for (const r of l) { const most = Math.max(...r.points), d = el('div', describe(r.event, r.results[i]), r.points[i] && r.points[i] === most ? 'won' : ''); d.append(el('small', `+${r.points[i]}`)); c.append(d); } row.append(c);
      }
      body.append(row);
    }
    $('table').replaceChildren(table);
    const p = room.players[room.you], near = room.players.filter(q => q.here), set = near.filter(q => q.ready).length;
    const no = near.length > 1 && blocked(); $('rematch').disabled = near.length < 2 || !!no; $('rematch').textContent = near.length < 2 ? 'Everyone else has left' : no ? 'No contests to play' : p.ready ? `Waiting for the others (${set} of ${near.length} ready)` : set ? `Play again (${set} of ${near.length} ready)` : 'Play again'; $('rematch').setAttribute('aria-pressed', p.ready);
    $('startnow').hidden = !(room.you === room.host && p.ready && near.length > 2); $('startnow').textContent = `Start now with all ${near.length} players`;
  }

  $('player').value = store.name.get(); $('player').oninput = () => store.name.set($('player').value);
  $('make').onclick = () => connect({ type: 'create', name: $('player').value, minutes: +$('minutes').value, plan: cleanPlan(store.plan.get()) });
  const join = () => { const c = $('code-in').value.toUpperCase().replace(/[^A-Z]/g, ''); if (c.length !== 5) return problem('A match code has five letters.'); code = null; connect({ type: 'join', code: c, name: $('player').value, token: seats.get(c) }); };
  $('join').onclick = join; $('code-in').onkeydown = e => { if (e.key === 'Enter') join(); };
  $('solo').onclick = () => { shut($('home')); history.replaceState(null, '', location.pathname); };
  $('online').onclick = () => { invited(''); problem(''); open($('home')); };
  $('copylink').onclick = async () => { try { await navigator.clipboard.writeText($('share').value); $('copylink').textContent = 'Copied'; } catch { $('share').select(); $('copylink').textContent = 'Press Ctrl+C'; } setTimeout(() => { $('copylink').textContent = 'Copy link'; }, 1800); };
  const begin = () => { if (later) tell(); send({ type: 'start' }); };
  $('begin').onclick = begin;
  $('ready').onclick = () => { push(); send({ type: 'ready', ready: !room.players[room.you].ready }); };
  $('startnow').onclick = begin;
  $('rematch').onclick = () => { if (later) tell(); send({ type: 'ready', ready: !room.players[room.you].ready }); };
  $('keep').onclick = () => { $('keep').textContent = game.keep() ? 'Saved in My Zooks' : 'Could not save'; setTimeout(() => { $('keep').textContent = 'Keep my Zook'; }, 1800); };
  const leave = () => { send({ type: 'leave' }); if (code) seats.drop(code); home(); };
  $('leave1').onclick = $('leave2').onclick = leave;
  $('quit').onclick = () => { if ($('quit').dataset.sure) { delete $('quit').dataset.sure; $('quit').textContent = 'Leave match'; leave(); } else { $('quit').dataset.sure = 1; $('quit').textContent = 'Leave? Press again'; setTimeout(() => { delete $('quit').dataset.sure; $('quit').textContent = 'Leave match'; }, 2500); } };
  for (const d of [$('lobby'), $('over')]) d.addEventListener('cancel', e => e.preventDefault());

  function push() { // pictures go first, once each, so the design itself stays small
    if (ws?.readyState !== 1) return; const { images = {}, ...design } = game.design(), d = JSON.stringify(trim(design)); if (d === sent) return;
    for (const [key, data] of Object.entries(images)) if (!pics.has(key)) send({ type: 'picture', key, data });
    pics = new Set(Object.keys(images)); sent = d; send({ type: 'design', design: JSON.parse(d) });
  }
  setInterval(() => {
    if (phase !== 'build' || !room) return; const s = Math.max(0, Math.ceil((room.endsAt - now()) / 1000));
    $('left').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; $('clock').classList.toggle('late', s <= 30); dirty = (dirty || 0) + 1; if (dirty % 4 === 0) push(); // sends changes once a second, so a dropped connection loses nothing
  }, 250);
  setInterval(() => send({ type: 'ping' }), 60e3); // also stops a free host going to sleep mid-match

  const from = () => location.hash.slice(1).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
  const c = from(); if (c.length === 5 && seats.get(c)) { code = null; connect({ type: 'join', code: c, token: seats.get(c), name: store.name.get() }); } else { invited(c.length === 5 ? c : ''); open($('home')); }
  addEventListener('hashchange', () => { const h = from(); if (h.length === 5 && !room) { invited(h); open($('home')); } });
  return { inMatch: () => phase === 'build' || phase === 'contest', get phase() { return phase; } };
}
