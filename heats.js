// Gets the heats of a match worked out. Render's free server is slow, so players' browsers do the physics:
// each heat goes to one browser, not its own builder's where possible, and everyone watches the recording that comes back.
// If a browser is too slow the heat goes to another one, and in the end the server does it itself.
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';
import { Worker } from 'node:worker_threads';
import { EVENTS, FPS } from './public/contest.js';
const inflate = promisify(inflateRaw), STATES = ['done', 'fell', 'stuck', 'late', 'won', 'lost', 'draw', 'broke', 'foul'];

export async function check(event, count, heat, data) { // keeps only a well-formed recording, or throws
  const { limit } = EVENTS[event], num = (v, lo, hi) => { if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw new Error('Bad heat'); return v; };
  const bodies = num(heat.bodies, 1, 1000), row = bodies * 14; if (!Number.isInteger(bodies) || !Array.isArray(heat.results) || heat.results.length !== count) throw new Error('Bad heat');
  const results = heat.results.map(r => { if (!STATES.includes(r.state)) throw new Error('Bad heat'); return { state: r.state, gap: num(r.gap, 0, 400), time: r.time === null ? null : num(r.time, 0.001, limit + 1), ...(EVENTS[event].block && { dist: num(r.dist, 0, 400) }) }; });
  if (!Array.isArray(heat.marks) || heat.marks.length > (limit + 3) * 10) throw new Error('Bad heat');
  const size = (await inflate(data, { maxOutputLength: Math.ceil(row * (limit + 3) * FPS) })).length; if (!size || size % row) throw new Error('Bad heat');
  return { event, bodies, results, marks: heat.marks.map(v => num(v, -40000, 40000)), time: num(heat.time, 0, limit + 1), data: Buffer.from(data).toString('base64') };
}

export function heats({ patience = 20e3, local = true } = {}) { // patience: how long a browser gets
  const jobs = new Map(); let worker, busy = null, stopped = false; const queue = [];
  const finish = (job, heat) => { if (!jobs.delete(job.id)) return false; clearTimeout(job.timer); job.done(heat); return true; };
  const boot = () => {
    worker = new Worker(new URL('./sim-worker.js', import.meta.url));
    worker.on('message', m => { const job = busy; busy = null; if (job) finish(job, m.heat || null); next(); });
    worker.on('error', e => { console.error('Physics worker failed', e); const job = busy; busy = null; if (stopped) return; boot(); if (job) finish(job, null); next(); });
  };
  const next = () => { while (!busy && queue.length) { const job = queue.shift(); if (!jobs.has(job.id)) continue; busy = job; worker.postMessage({ id: job.id, event: job.event, designs: job.designs, start: job.start }); } };
  if (local) boot();
  function hand(job) {
    const free = job.helpers().filter(h => !job.asked.has(h.key)); let h;
    // A browser that isn't running one of these Zooks comes first, then the one with least to do.
    const load = k => [...jobs.values()].filter(j => j.with === k).length;
    if (job.asked.size < 2) h = free.sort((a, b) => job.owners.includes(a.key) - job.owners.includes(b.key) || load(a.key) - load(b.key))[0];
    if (!h) { if (!local) return finish(job, null); queue.push(job); return next(); }
    job.asked.add(h.key); job.with = h.key; h.send({ type: 'work', id: job.id, event: job.event, designs: job.designs, start: job.start });
    // The wait allows for the other heats this browser already has.
    job.timer = setTimeout(() => hand(job), patience * (1 + load(h.key) / 4));
  }
  return {
    // start: how far through their step the Zooks begin. owners: keys of the Zooks' builders. helpers(): the browsers connected now, as [{ key, send }].
    run: (event, designs, owners = [], helpers = () => [], start = 0) => new Promise(done => {
      const job = { id: randomBytes(12).toString('hex'), event, designs: designs.map(({ images, ...d }) => d), start, owners, helpers, asked: new Set(), done }; jobs.set(job.id, job); hand(job);
    }),
    async take(id, body) { // a recording sent in by a browser; false if it isn't wanted
      const job = jobs.get(id); if (!job || body.length < 6) return false;
      const n = body.readUInt32BE(0), heat = await check(job.event, job.designs.length, JSON.parse(body.subarray(4, 4 + n)), body.subarray(4 + n));
      return finish(job, heat);
    },
    wants: id => jobs.has(id),
    stop: () => { stopped = true; for (const j of jobs.values()) clearTimeout(j.timer); jobs.clear(); return worker?.terminate(); },
  };
}
