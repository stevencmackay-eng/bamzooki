// The live deathmatch, seen from the server. The free server is far too slow to run it, so the quickest player's browser does.
// This only passes things on: controls to that browser, and its snapshots to everyone else. If it drops out, another takes over from the last snapshot.
import { RULES, fightPoints } from './public/fight.js';

export function checkFight(results, count) { // keeps only well-formed results, or null
  const num = (v, hi) => typeof v === 'number' && v >= 0 && v <= hi;
  if (!Array.isArray(results) || results.length !== count) return null;
  for (const r of results) if (!r || !(r.time === null || num(r.time, RULES.limit + 1)) || !num(r.health, RULES.health) || !(r.by === null || num(r.by, 255))) return null;
  return results.map(({ time, health, by }) => ({ time, health, by }));
}
export function fights({ stall = 6000, speed = 1 } = {}) {
  // present(): players connected now. entry(p): which Zook is theirs, or -1. say(p, message) sends JSON. open(m) shows the fight to everyone. hold(f) lets the server pass events in.
  const run = ({ present, entry, count, say, stopped, open, hold }) => new Promise(resolve => {
    const trials = new Map(), dropped = new Set(), began = Date.now(), message = { type: 'fight', trial: true }; let host = null, heard = 0, finished = false, timer = null;
    const auto = () => Array.from({ length: count }, (_, i) => !present().some(p => entry(p) === i)), at = p => entry(p);
    const end = v => { if (finished) return; finished = true; clearInterval(timer); if (host) say(host, { type: 'unhost' }); resolve(v); };
    function appoint() {
      if (host) { say(host, { type: 'unhost' }); dropped.add(host); }
      host = present().filter(p => !dropped.has(p)).sort((a, b) => (trials.get(a) ?? 1e6) - (trials.get(b) ?? 1e6))[0] || null; heard = Date.now();
      if (host) say(host, { type: 'host', auto: auto(), delay: 4 }); else if (present().length || Date.now() - began > 30e3) end(null);
    }
    function check() {
      if (finished) return; if (stopped()) return end(null); const t = Date.now(), all = present();
      if (t - began > 7 * 60e3) return end(null);
      if (!started) { if (t - began >= 4000 / speed && (all.every(p => trials.has(p)) || t - began > 10e3 / speed)) { started = true; open({ type: 'fight', trial: false }, true); appoint(); } return; }
      if (!host || t - heard > stall) appoint();
    }
    let started = false; timer = setInterval(check, Math.max(20, 250 / speed));
    hold({
      trial(p, ms) { if (typeof ms === 'number' && ms > 0) trials.set(p, ms); },
      data(p, d) {
        if (finished) return;
        if (d[0] === 1 && d.length === 3) { const i = at(p); if (host && p !== host && i >= 0 && host.ws?.readyState === 1) host.ws.send(Uint8Array.of(1, i, d[1], d[2])); }
        else if (d[0] === 2 && p === host && d.length < 8192) { heard = Date.now(); for (const q of present()) if (q !== host && q.ws.readyState === 1 && q.ws.bufferedAmount < 65536) q.ws.send(d); } // someone on a slow line misses a few rather than falling behind
      },
      done(p, results) { if (p !== host || finished) return; const r = checkFight(results, count); if (r) end({ results: r, points: fightPoints(r) }); },
      lost(p) { if (finished || !started) return; if (p === host) { host = null; appoint(); } else if (host && at(p) >= 0) say(host, { type: 'auto', i: at(p), on: true }); }, // a Zook whose player is gone fights on by itself
      back(p) { dropped.delete(p); if (host && at(p) >= 0) say(host, { type: 'auto', i: at(p), on: false }); },
    });
    open(message);
  });
  return { run };
}
