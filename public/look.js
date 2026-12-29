// How parts look: their drawn shape, and pictures from the player's computer.
import * as THREE from 'three';
import { skin, axes, sub, rows } from './zook.js';
import { keyFor, jpegSize, MAX_CHARS, MAX_SIDE } from './pictures.js';

const N = 28, M = 18;
export function geometry(p) { // drawn around the attach point, from the same skin the physics uses
  const pos = [], uv = [], ax = axes(p), faces = [], R = rows(p, N) || Array.from({ length: M + 1 }, (_, j) => ({ v: j / M, points: Array.from({ length: N + 1 }, (_, i) => skin(p, i / N, j / M, ax)) }));
  for (const r of R) r.points.forEach((q, i) => { pos.push(...sub(q, p.a)); uv.push(i / N, r.v); });
  for (let j = 0; j < R.length - 1; j++) if (R[j].points !== R[j + 1].points) for (let i = 0; i < N; i++) { const q = j * (N + 1) + i; faces.push(q, q + N + 1, q + 1, q + 1, q + N + 1, q + N + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(faces); g.computeVertexNormals();
  const n = g.attributes.normal; // join the seam
  for (let j = 0; j < R.length; j++) { const a = j * (N + 1), b = a + N, v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
  return p.image ? pictured(g, p, ax) : g;
}
// Lays a picture on a part, the right way up as the Zook stands. All but "wrap" shine it straight on from two opposite sides,
// flipped on the far one so writing reads properly from both.
const FROM = { sides: [0, 2, 1, -1], front: [2, 0, 1, 1], top: [1, 0, 2, -1] }; // facing axis, across, up, and which way across runs
function pictured(g, p, ax) {
  if (p.fit === 'wrap') { // the picture's middle goes on top of a body, or the front of a leg
    const uv = g.attributes.uv, down = ax.along[1] < -0.5;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, down ? uv.getX(i) - 0.25 : 1.25 - uv.getX(i), down ? 1 - uv.getY(i) : uv.getY(i));
    return g;
  }
  const [face, across, up, way] = FROM[p.fit] || FROM.sides; g.computeBoundingBox();
  const lo = g.boundingBox.min.toArray(), hi = g.boundingBox.max.toArray(), out = g.toNonIndexed(), P = out.attributes.position, U = out.attributes.uv; g.dispose();
  const w = Math.max(hi[across] - lo[across], 1e-3), h = Math.max(hi[up] - lo[up], 1e-3), box = w / h, ratio = p.ratio || 1, su = Math.min(1, box / ratio), sv = Math.min(1, ratio / box); // fills the part and trims what sticks out
  const at = (i, k) => P.getComponent(i, k), mid = lo.map((v, k) => (v + hi[k]) / 2), sides = []; let turned = 0;
  for (let i = 0; i < P.count; i += 3) {
    const e = [1, 2].map(j => [0, 1, 2].map(k => at(i + j, k) - at(i, k))), n = [e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2], e[0][0] * e[1][1] - e[0][1] * e[1][0]];
    sides.push(n[face]); turned += n[0] * (at(i, 0) - mid[0]) + n[1] * (at(i, 1) - mid[1]) + n[2] * (at(i, 2) - mid[2]);
  }
  for (let i = 0; i < P.count; i++) {
    const near = sides[Math.floor(i / 3)] * turned >= 0 ? 1 : -1, x = (at(i, across) - lo[across]) / w - 0.5, y = (at(i, up) - lo[up]) / h - 0.5;
    U.setXY(i, 0.5 + x * way * near * su, 0.5 + y * sv);
  }
  return out;
}

const textures = new Map();
export function texture(src) { // plain until the picture has loaded
  if (textures.has(src)) return textures.get(src);
  const c = document.createElement('canvas'); c.width = c.height = 4; const g = c.getContext('2d'); g.fillStyle = '#d9cdf2'; g.fillRect(0, 0, 4, 4);
  const t = new THREE.Texture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
  const i = new Image(); i.onload = () => { t.dispose(); t.image = i; t.needsUpdate = true; }; i.src = src; textures.set(src, t); return t;
}

// Reads a picture file and makes it small enough to share. Returns { key, data, ratio }, or null if it isn't a picture.
export async function readPicture(file, under) {
  const url = URL.createObjectURL(file);
  try {
    const i = new Image(); await new Promise((ok, no) => { i.onload = ok; i.onerror = no; i.src = url; });
    const w = i.naturalWidth || 300, h = i.naturalHeight || 300;
    for (let side = MAX_SIDE; side >= 96; side = Math.round(side * 0.75)) {
      const k = Math.min(1, side / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      const g = c.getContext('2d'); g.fillStyle = under; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height); // see-through areas take the part's colour
      for (const q of [0.88, 0.75, 0.6]) { const data = c.toDataURL('image/jpeg', q); if (data.length <= MAX_CHARS) return jpegSize(data) ? { key: keyFor(data), data, ratio: Math.min(10, Math.max(0.1, w / h)) } : null; }
    }
  } catch {} finally { URL.revokeObjectURL(url); }
  return null;
}
