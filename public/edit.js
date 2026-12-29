// Changes to a design, with no page code. Every function edits the design it is given.
import { add, sub, dot, len, unit, axes, FRAMES, locate, place, ACTS, MAX_ACTS, MAX_REACH, newAct, actPart } from './zook.js';
import { newPart } from './designs.js';
import { FITS, MAX_PICTURES, isKey, jpegSize, keyFor } from './pictures.js';

// Still parts cost next to nothing. Moving ones each need joints that the server has to work out, so they have their own limit.
export const MAX_PARTS = 100, MAX_MOVING = 24, OLD_MAX = 40; // Zooks up to the old size could have any number moving, and still can
export const FULL = `A Zook can have up to ${MAX_PARTS} parts. ${MAX_MOVING} of them can move and ${MAX_ACTS} can have an action.`;
export const moving = parts => parts.filter(p => p.move !== 'none').length;
const fits = (d, extra) => acting(d.parts) + acting(extra) <= MAX_ACTS && d.parts.length + extra.length <= MAX_PARTS && (!moving(extra) || moving(d.parts) + moving(extra) <= MAX_MOVING);
export const get = (d, id) => d.parts.find(p => p.id === id);
export const root = d => d.parts.find(p => p.parent == null);
export const kids = (d, p) => d.parts.filter(c => c.parent === p.id);
export const tree = (d, p) => [p, ...kids(d, p).flatMap(c => tree(d, c))];
const nextId = d => Math.max(...d.parts.map(p => p.id)) + 1;
const shift = (d, p, by) => { for (const q of tree(d, p)) { q.a = add(q.a, by); q.b = add(q.b, by); } };
const flip = p => [-p[0], p[1], p[2]];

// Changes one part and carries whatever is attached to it along.
function carry(d, p, change) {
  const place = () => { const x = axes(p), m = add(p.a, sub(p.b, p.a), 0.5), h = Math.max(len(sub(p.b, p.a)) / 2, 0.01); return [m, [x.side, p.w], [x.along, h], [x.front, p.d]]; };
  const [m, ...ax] = place(), held = kids(d, p).map(c => [c, ax.map(([v, s]) => dot(sub(c.a, m), v) / s)]);
  change(p);
  const [m2, ...ax2] = place();
  for (const [c, k] of held) shift(d, c, sub(ax2.reduce((q, [v, s], i) => add(q, v, k[i] * s), m2), c.a));
}
const SAME = ['w', 'd', 'square', 'point', 'colour', 'colour2', 'pattern', 'move', 'kind', 'image', 'fit', 'ratio'];
const mirroredAct = a => a && { ...a, to: flip(a.to), angle: a.axis ? -a.angle : a.angle };
const mirrored = p => ({ ...Object.fromEntries(SAME.map(k => [k, p[k]])), a: flip(p.a), b: flip(p.b), twist: -p.twist, path: p.path.map(q => [...q]), act: mirroredAct(p.act) });
function match(d, p) {
  for (const q of tree(d, p)) { const t = q.twin && get(d, q.twin); if (t) carry(d, t, x => { Object.assign(x, mirrored(q)); if (!x.act) delete x.act; }); }
}
export function change(d, p, fn, linked = true) { carry(d, p, fn); if (linked) match(d, p); }
export function moveBase(d, p, to, linked = true) { shift(d, p, sub(to, p.a)); if (linked) match(d, p); }

function duplicate(d, p, make) {
  const ids = new Map(); let id = nextId(d);
  const all = tree(d, p); all.forEach(q => ids.set(q.id, id++));
  return all.map(q => { const c = { ...q, ...make(q), id: ids.get(q.id), parent: ids.get(q.parent) ?? q.parent }; delete c.twin; c.path = c.path.map(x => [...x]); if (c.act) c.act = { ...c.act, to: [...c.act.to] }; else delete c.act; return c; });
}
const pair = (xs, ys) => xs.forEach((x, i) => { x.twin = ys[i].id; ys[i].twin = x.id; });
const half = p => ({ phase: (p.phase + 0.5) % 1 });

export function mirror(d, p) {
  if (p.parent == null || p.twin || !fits(d, tree(d, p))) return null;
  const from = tree(d, p); from.forEach(q => { const t = q.twin && get(d, q.twin); if (t) delete t.twin; delete q.twin; });
  const made = duplicate(d, p, q => ({ ...mirrored(q), ...half(q) }));
  const up = get(d, p.parent); if (up.twin) made[0].parent = up.twin;
  d.parts.push(...made); pair(from, made); return made[0];
}
export function copy(d, p, shiftBy = null) {
  const twin = p.twin && get(d, p.twin), all = tree(d, p);
  if (p.parent == null || !fits(d, twin ? [...all, ...all] : all)) return null;
  const up = get(d, p.parent), h = up.parent == null ? len(sub(up.b, up.a)) / 2 : 0.3;
  // A leg near one end is copied to the other end if that spot is free; otherwise the copy goes next to it.
  const free = z => !kids(d, up).some(q => q.kind === p.kind && q.a[0] * p.a[0] >= 0 && Math.abs(q.a[2] - z) < 0.12);
  const by = shiftBy ?? (up.parent == null && Math.abs(p.a[2]) > 0.1 && free(-p.a[2]) ? -2 * p.a[2] : p.a[2] - 0.3 > -h * 0.95 ? -0.3 : 0.3);
  const made = duplicate(d, p, half); d.parts.push(...made);
  shift(d, made[0], [0, 0, by]);
  if (up.parent == null) shift(d, made[0], sub(onSkin(up, made[0].a), made[0].a));
  if (twin) mirror(d, made[0]);
  return made[0];
}
// The parts to act on when several are selected: not the body, nothing that hangs from another selected part,
// and one of each matching pair where the change reaches both sides anyway.
export function tops(d, list, pairs = true) {
  const on = new Set(list.filter(p => p.parent != null).map(p => p.id)), out = [];
  for (const p of list) {
    if (!on.has(p.id) || out.includes(p) || (pairs && out.some(q => q.twin === p.id))) continue;
    let up = get(d, p.parent); while (up && !on.has(up.id)) up = get(d, up.parent);
    if (!up) out.push(p);
  }
  return out;
}
// Copies several parts together and keeps their arrangement. Returns the copies, or null if there is no room for all of them.
export function copyAll(d, list) {
  const from = tops(d, list); if (!from.length) return [];
  if (!fits(d, from.flatMap(p => p.twin ? [...tree(d, p), ...tree(d, p)] : tree(d, p)))) return null;
  if (from.length === 1) return [copy(d, from[0])];
  const zs = from.map(p => p.a[2]), lo = Math.min(...zs), hi = Math.max(...zs), r = root(d), end = len(sub(r.b, r.a)) / 2 * 0.95;
  const clear = hi - lo + 0.25, by = [-clear, clear, -0.15, 0.15].find(b => lo + b > -end && hi + b < end) ?? -0.15;
  return from.map(p => copy(d, p, by));
}
// Pulls a point back inside the body if it is floating off it.
function onSkin(p, q) {
  if (p.frame) { const at = locate(p, q); return place(p, at, Math.min(at.k, 0.85)); }
  const x = axes(p), m = add(p.a, sub(p.b, p.a), 0.5), h = len(sub(p.b, p.a)) / 2, d = sub(q, m);
  const k = Math.hypot(dot(d, x.side) / p.w, dot(d, x.along) / h, dot(d, x.front) / p.d);
  return k > 0.85 ? add(m, d, 0.85 / k) : q;
}
// Lets a part move, or keeps it as it was if too many already do.
export function setMove(d, p, move, linked = true) {
  const more = p.move === 'none' && move !== 'none' ? linked && p.twin && get(d, p.twin)?.move === 'none' ? 2 : 1 : 0;
  if (more && moving(d.parts) + more > MAX_MOVING) return false;
  change(d, p, q => { q.move = move; }, linked);
  const top = actPart(p, Object.fromEntries(d.parts.map(q => [q.id, q]))); if (top !== p && p.act) { const act = p.act; setAct(d, p, null, linked); if (!top.act) setAct(d, top, act, linked); } // a lower leg's action goes to the part above it
  return true;
}
// Gives a part an action, changes it (act holds just the changes), or takes it away (null). False if the Zook has too many.
export const acting = parts => parts.filter(p => p.act).length;
export function setAct(d, p, act, linked = true) {
  if (p.parent == null) return false;
  const more = act && !p.act ? linked && p.twin && !get(d, p.twin)?.act ? 2 : 1 : 0; if (more && acting(d.parts) + more > MAX_ACTS) return false;
  change(d, p, q => { if (act) q.act = { ...newAct(), ...q.act, ...act }; else delete q.act; }, linked); return true;
}
// The nearest part, from this one up towards the body, that carries it along when it acts.
export function actor(d, p) { for (let q = p; q && q.parent != null; q = get(d, q.parent)) if (q.act) return q; return null; }
// Whether several parts can all be mirrored.
export const canMirror = (d, list) => fits(d, list.flatMap(p => tree(d, p)));
// Swaps the body's frame. Legs keep their feet where they were and only their roots move; anything still is carried along.
export function setFrame(d, name) {
  const r = root(d), f = FRAMES[name], held = kids(d, r).map(c => [c, locate(r, c.a)]); if (!f) return;
  if (f.at) r.frame = name; else delete r.frame; r.square = f.square; r.point = f.point;
  for (const [c, at] of held) {
    const to = place(r, at, Math.min(at.k, 1)), still = c.move === 'none' && !kids(d, c).length;
    if (still || len(sub(c.b, to)) < 0.08) shift(d, c, sub(to, c.a)); else c.a = to;
  }
}

// ---------- pictures ----------
export const pictureKeys = d => [...new Set(d.parts.map(p => p.image).filter(Boolean))];
// A design with the pictures it uses packed in, ready to save or share. `art` maps keys to pictures.
export function pack(d, art) {
  const images = Object.fromEntries(pictureKeys(d).filter(k => art.has(k)).map(k => [k, art.get(k)])), { images: _, ...rest } = d;
  return Object.keys(images).length ? { ...rest, images } : rest;
}
// Shorter numbers, for sending: a big Zook dragged about by hand is mostly digits nobody can see.
export const trim = d => JSON.parse(JSON.stringify(d, (k, v) => typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v));

export function remove(d, p, linked = true) {
  if (p.parent == null) return;
  const gone = new Set([p, linked && p.twin && get(d, p.twin)].filter(Boolean).flatMap(q => tree(d, q)).map(q => q.id));
  d.parts = d.parts.filter(q => !gone.has(q.id));
  for (const q of d.parts) if (gone.has(q.twin)) delete q.twin;
}
// Adds a ready-made part to `on` at a point on its skin; `out` points away from the skin.
export function attach(d, on, at, out, make, inPairs = true) {
  const made = make(add(at, unit(out), -0.03), unit(out)); let id = nextId(d);
  if (!fits(d, made)) return null;
  made.forEach((p, i) => { p.id = id++; p.parent = i ? made[i - 1].id : on.id; });
  d.parts.push(...made);
  if (inPairs && Math.abs(at[0]) > 0.04) mirror(d, made[0]);
  return made[made.length > 1 ? 1 : 0];
}

// Rebuilds a design from saved or pasted data, keeping only what makes sense. Returns null if it can't.
export function clean(raw) {
  try {
    const num = (v, lo, hi, or) => Number.isFinite(+v) && v !== null ? Math.min(Math.max(+v, lo), hi) : or;
    const hex = (v, or) => /^#[0-9a-f]{6}$/i.test(v) ? v : or, one = (v, all) => all.includes(v) ? v : all[0];
    const pt = v => { if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) throw 0; return v.map(c => num(c, -4, 4, 0)); };
    const parts = raw.parts.slice(0, MAX_PARTS).map(p => {
      const o = newPart({ id: num(p.id, 1, 1e6, 0) | 0, parent: p.parent == null ? null : +p.parent, a: pt(p.a), b: pt(p.b) });
      if (len(sub(o.b, o.a)) < 0.03) throw 0;
      Object.assign(o, { kind: one(p.kind, ['blob', 'eye']), move: one(p.move, ['none', 'one', 'two']), pattern: one(p.pattern, ['plain', 'stripes', 'spots', 'checks']), colour: hex(p.colour, o.colour), colour2: hex(p.colour2, o.colour2),
        w: num(p.w, 0.02, 1, 0.08), d: num(p.d, 0.02, 1, 0.08), square: num(p.square, 0, 1, 0), point: num(p.point, 0, 1, 0), twist: num(p.twist, -1.6, 1.6, 0), phase: num(p.phase, 0, 1, 0) });
      if (Array.isArray(p.path) && p.path.length >= 3 && p.path.length <= 24) o.path = p.path.map(q => [num(q[0], -1, 1, 0), num(q[1], -1, 1, 0)]);
      if (isKey(p.image)) Object.assign(o, { image: p.image, fit: one(p.fit, FITS), ratio: num(p.ratio, 0.1, 10, 1) });
      if (o.parent == null && Object.hasOwn(FRAMES, p.frame) && FRAMES[p.frame].at) o.frame = p.frame;
      if (p.act && typeof p.act === 'object' && o.parent != null) {
        const a = p.act, to = Array.isArray(a.to) && a.to.length === 3 && a.to.every(Number.isFinite) ? a.to.map(v => num(v, -MAX_REACH, MAX_REACH, 0)) : [0, 0, 0.35], l = len(to);
        o.act = { kind: one(a.kind, Object.keys(ACTS)), to: l < 0.05 ? [0, 0, 0.35] : l > MAX_REACH ? to.map(v => v * MAX_REACH / l) : to, axis: num(a.axis, 0, 2, 0) | 0, angle: num(a.angle, -2.8, 2.8, 1.4), power: num(a.power, 0, 1, 0.6), delay: num(a.delay, 0, 0.6, 0) };
        if (Math.abs(o.act.angle) < 0.1) o.act.angle = 0.1;
      }
      if (p.twin) o.twin = +p.twin; return o;
    });
    const by = new Map(parts.map(p => [p.id, p]));
    if (by.size !== parts.length || parts.filter(p => p.parent == null).length !== 1) return null;
    for (const p of parts) {
      let q = p, n = 0; while (q.parent != null) { q = by.get(q.parent); if (!q || ++n > MAX_PARTS) return null; }
      if (p.twin && (p.twin === p.id || by.get(p.twin)?.twin !== p.id)) delete p.twin;
    }
    if (parts.length > OLD_MAX) { let n = 0; for (const p of parts) if (p.move !== 'none' && ++n > MAX_MOVING) p.move = 'none'; }
    { let n = 0; for (const p of parts) if (p.act && ++n > MAX_ACTS) delete p.act; }
    const images = {}, keys = pictureKeys({ parts });
    for (const p of parts) if (keys.indexOf(p.image) >= MAX_PICTURES) { delete p.image; delete p.fit; delete p.ratio; }
    for (const k of keys.slice(0, MAX_PICTURES)) if (raw.images && Object.hasOwn(raw.images, k) && jpegSize(raw.images[k]) && keyFor(raw.images[k]) === k) images[k] = raw.images[k];
    return { name: String(raw.name || 'My Zook').slice(0, 30), speed: num(raw.speed, 0.3, 4, 2), sharp: num(raw.sharp, 0, 2, 1.4), parts, ...(Object.keys(images).length && { images }) };
  } catch { return null; }
}
