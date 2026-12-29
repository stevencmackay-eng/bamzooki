// Runs a deathmatch in real time, away from the page so that drawing never holds it up. In a match one player's browser does this for everyone.
import R from '/lib/rapier/rapier.es.js';
import { Fight } from './fight.js';
import { STEP } from './zook.js';
const ready = R.init(); let fight = null, timer = null, then = 0, owed = 0, n = 0;
const stop = () => { clearInterval(timer); timer = null; fight?.free(); fight = null; };
function tick() {
  const now = performance.now(); owed = Math.min(owed + (now - then) / 1000, 0.1); then = now; // a computer that can't keep up runs in slow motion
  const until = now + 24;
  while (owed >= STEP && performance.now() < until) { fight.step(); owed -= STEP; if (++n % 2 === 0) { const b = fight.snapshot(); postMessage(b, [b]); } if (fight.done) { postMessage({ done: fight.results() }); return stop(); } }
}
onmessage = async ({ data: m }) => {
  await ready;
  if (m.type === 'trial') { // how long this computer takes over a second of this fight
    const f = new Fight(R, m.designs, { delay: 0, auto: m.designs.map(() => true) }); for (let i = 0; i < 30; i++) f.step(); const t = performance.now(); let k = 0; while (k < 120 && performance.now() - t < 1500) { f.step(); k++; } f.free();
    postMessage({ trial: Math.round((performance.now() - t) / k * 120) });
  } else if (m.type === 'run') { stop(); fight = new Fight(R, m.designs, { resume: m.resume, auto: m.auto, delay: m.delay, ...(m.limit && { limit: m.limit }) }); then = performance.now(); owed = n = 0; timer = setInterval(tick, 4); }
  else if (m.type === 'input') fight?.input(m.i, m.keys, m.clicks);
  else if (m.type === 'auto') { if (fight?.players[m.i]) fight.players[m.i].auto = m.on; }
  else if (m.type === 'stop') stop();
};
