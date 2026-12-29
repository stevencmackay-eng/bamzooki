// Starter Zooks and the parts you can add.
import { stepPath, newAct } from './zook.js';

const GREEN = '#9be015', PURPLE = '#5a2bb8', WHITE = '#ffffff';
const part = o => ({ kind: 'blob', w: 0.08, d: 0.08, square: 0, point: 0, twist: 0, colour: GREEN, colour2: '#4a1f9e', pattern: 'plain', move: 'none', phase: 0, path: stepPath(0.36, 0.16), ...o });
export const body = (w, h, l, o = {}) => part({ id: 1, parent: null, a: [0, 0, -l], b: [0, 0, l], w, d: h, pattern: 'stripes', ...o });

// Collects parts and gives each an id. Pairs know their twin on the other side.
function build(name, speed, root, make) {
  const parts = [root]; let id = 1;
  const put = o => { const p = part({ id: ++id, ...o }); parts.push(p); return p; };
  const both = (fn, shift = 0.5) => { // fn(side, phase shift) returns the parts it made
    const l = fn(1, 0), r = fn(-1, shift); l.forEach((p, i) => { p.twin = r[i].id; r[i].twin = p.id; });
  };
  make(put, both);
  return { name, speed, sharp: 1.4, parts };
}
const leg = (put, s, { hip, knee, foot, w = 0.08, phase, stride, lift, c1 = GREEN, c2 = PURPLE, parent = 1 }) => {
  const m = p => [p[0] * s, p[1], p[2]];
  const top = put({ parent, a: m(hip), b: m(knee), w: w * 1.1, d: w * 1.1, colour: c1 });
  return [top, put({ parent: top.id, a: m(knee), b: m(foot), w, d: w, colour: c2, move: 'two', phase: phase % 1, path: stepPath(stride, lift) })];
};
const eyes = (put, s, x, y, z, r = 0.1) => [put({ parent: 1, kind: 'eye', a: [x * s, y, z - r * 0.6], b: [x * s, y + r * 0.4, z + r * 1.3], w: r, d: r, colour: WHITE })];

export const STARTERS = {
  strider: () => build('Strider', 2.4, body(0.34, 0.27, 0.62), (put, both) => {
    for (const [z, ph] of [[0.42, 0], [-0.42, 0.5]]) both((s, k) => leg(put, s, { hip: [0.26, 0, z], knee: [0.36, -0.32, z + 0.3], foot: [0.47, -0.67, z], phase: ph + k, stride: 0.35, lift: 0.16 }));
    both(s => eyes(put, s, 0.15, 0.2, 0.42));
  }),
  scuttler: () => build('Scuttler', 2.1, body(0.36, 0.2, 0.78), (put, both) => {
    for (const [x, z, ph] of [[0.27, 0.52, 0], [0.33, 0, 0.5], [0.27, -0.52, 0]]) both((s, k) => leg(put, s, { hip: [x, 0, z], knee: [x + 0.17, -0.24, z + 0.24], foot: [x + 0.36, -0.52, z], w: 0.06, phase: ph + k, stride: 0.42, lift: 0.17 }));
    both(s => eyes(put, s, 0.16, 0.15, 0.55));
  }),
  spindle: () => build('Spindle', 2, body(0.3, 0.24, 0.42, { colour: '#ff8a1f', pattern: 'spots' }), (put, both) => {
    [0.3, 0.1, -0.1, -0.3].forEach((z, i) => both((s, k) => leg(put, s, { hip: [0.22, 0.05, z], knee: [0.62, 0.32, z * 2], foot: [0.92, -0.42, z * 3], w: 0.045, phase: i * 0.5 + k, stride: 0.34, lift: 0.15, c1: '#ff8a1f', c2: '#3b2417' })));
    both(s => eyes(put, s, 0.11, 0.17, 0.3, 0.08));
  }),
  blank: () => build('My Zook', 2, body(0.32, 0.28, 0.5), () => {}),
};

// Ready-made parts. Each returns parts for the left or right side (s) of the body at point p.
export const LIBRARY = {
  blob: { name: 'Blob', make: (p, out) => [part({ a: p, b: [p[0] + out[0] * 0.4, p[1] + out[1] * 0.4, p[2] + out[2] * 0.4], w: 0.09, d: 0.09 })] },
  leg: { name: 'Leg', make: (p, out) => { const s = out[0] < 0 ? -1 : 1, k = [p[0] + 0.12 * s, p[1] - 0.24, p[2] + 0.16]; return [part({ a: p, b: k, w: 0.09, d: 0.09 }), part({ a: k, b: [p[0] + 0.26 * s, p[1] - 0.52, p[2]], w: 0.08, d: 0.08, colour: PURPLE, move: 'two', path: stepPath(0.32, 0.13) })]; } },
  spider: { name: 'Spider leg', make: (p, out) => { const s = out[0] < 0 ? -1 : 1, k = [p[0] + 0.38 * s, p[1] + 0.28, p[2]]; return [part({ a: p, b: k, w: 0.05, d: 0.05 }), part({ a: k, b: [p[0] + 0.68 * s, p[1] - 0.5, p[2]], w: 0.045, d: 0.045, colour: PURPLE, move: 'two' })]; } },
  flipper: { name: 'Flipper', make: (p, out) => { const s = out[0] < 0 ? -1 : 1; return [part({ a: p, b: [p[0] + 0.42 * s, p[1] - 0.34, p[2]], w: 0.05, d: 0.13, twist: 0, colour: PURPLE, move: 'one' })]; } },
  horn: { name: 'Horn', make: (p, out) => [part({ a: p, b: [p[0] + out[0] * 0.12, p[1] + 0.3, p[2] + 0.12], w: 0.09, d: 0.09, point: 1, colour: '#fff3d6' })] },
  ram: { name: 'Ram', make: p => [part({ a: p, b: [p[0], p[1], p[2] + 0.42], w: 0.1, d: 0.1, point: 0.85, colour: '#ff5a36', act: newAct({ to: [0, 0, 0.45] }) })] },
  spring: { name: 'Spring', make: p => [part({ a: p, b: [p[0], p[1] - 0.16, p[2]], w: 0.13, d: 0.13, square: 0.6, colour: '#ffd21f', act: newAct({ to: [0, -0.5, 0], power: 0.8 }) })] },
  hammer: { name: 'Hammer', make: p => { const top = [p[0], p[1] + 0.5, p[2] - 0.15]; return [part({ a: p, b: top, w: 0.05, d: 0.05, colour: '#8a5a34', act: newAct({ kind: 'swing', axis: 0, angle: 1.9 }) }), part({ a: [top[0], top[1], top[2] - 0.16], b: [top[0], top[1], top[2] + 0.2], w: 0.12, d: 0.12, square: 0.8, colour: '#8d8a99' })]; } },
  eye: { name: 'Eye', make: (p, out) => [part({ kind: 'eye', a: [p[0], p[1] - 0.02, p[2] - 0.06], b: [p[0], p[1] + 0.04, p[2] + 0.13], w: 0.1, d: 0.1, colour: WHITE })] },
};
export const newPart = part;
