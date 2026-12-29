import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import RAPIER from 'rapier';
import { STEP, axes, lowest, add, sub, len, rig, hull, FRAMES } from './zook.js';
import { STARTERS, LIBRARY } from './designs.js';
import * as E from './edit.js';
import { art, adopt, MAX_PICTURES } from './pictures.js';
import { geometry, readPicture, texture } from './look.js';
import { viewCube } from './cube.js';
import * as store from './store.js';
import { Contest, EVENTS, ORDER, LANE, HURDLE, BLOCK, FPS, laneX, describe } from './contest.js';
import { matches } from './match.js';

const $ = id => document.getElementById(id);
await RAPIER.init();

// ---------- state ----------
let design, picked = 1, tab = 'shape', testing = false, showing = null, match = null, event = 'sprint', placing = null, point = 0, saveId = null;
let also = new Set(), several = false; // other selected parts, and whether plain clicks add to them
let past = [], future = [], before = null;
const sel = () => E.get(design, picked) || E.root(design), linked = () => $('linked').checked;
const group = () => [sel(), ...design.parts.filter(p => also.has(p.id) && p.id !== picked)];
const freeze = () => JSON.stringify(design), packed = () => E.pack(design, art); // the design in hand holds only picture keys; packed adds the pictures

// ---------- scene ----------
const canvas = $('c'), scene = new THREE.Scene();
scene.background = new THREE.Color('#f4efe4'); scene.fog = new THREE.Fog('#f4efe4', 11, 30);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 80), orbit = new OrbitControls(camera, canvas);
Object.assign(orbit, { enablePan: false, enableDamping: true, minDistance: 1, maxDistance: 18, maxPolarAngle: 1.62 });
scene.add(new THREE.HemisphereLight('#ffffff', '#b8a98c', 1.7));
const sun = new THREE.DirectionalLight('#fff4dc', 2.4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 24 }); scene.add(sun, sun.target);

const paint = (size, draw) => {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
};
const tiles = paint(256, g => { g.fillStyle = '#fffdf7'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#ddd2bd'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128); });
tiles.repeat.set(60, 60);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.85 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

const PATTERNS = {
  plain: () => {},
  stripes: g => { for (let i = 0; i < 6; i++) { g.beginPath(); for (let x = 0; x <= 256; x += 8) g.lineTo(x, i * 43 + 10 + 9 * Math.sin(x * Math.PI / 32)); for (let x = 256; x >= 0; x -= 8) g.lineTo(x, i * 43 + 24 + 9 * Math.sin(x * Math.PI / 32 + 0.6)); g.fill(); } },
  spots: g => { for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(i * 43 + (j % 2) * 21, j * 43 + 21, 11, 13, 0, 0, 7); g.fill(); } },
  checks: g => { for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) if ((i + j) % 2) g.fillRect(i * 32, j * 32, 32, 32); },
};
const mats = new Map(), glow = new THREE.Color('#ff5a36');
function material(p, on) {
  const src = art.get(p.image), pic = src && texture(src), key = pic ? pic.uuid + on : [p.colour, p.pattern === 'plain' ? '' : p.colour2, p.pattern, on].join();
  if (!mats.has(key)) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.38, side: THREE.DoubleSide });
    if (pic) m.map = pic; else if (p.pattern === 'plain') m.color.set(p.colour); else m.map = paint(256, g => { g.fillStyle = p.colour; g.fillRect(0, 0, 256, 256); g.fillStyle = p.colour2; PATTERNS[p.pattern](g); });
    m.userData.pic = !!pic; if (on) { m.emissive = glow; m.emissiveIntensity = pic ? 0.1 : 0.32; }
    if (mats.size > 120) { for (const o of mats.values()) { if (!o.userData.pic) o.map?.dispose(); o.dispose(); } mats.clear(); }
    mats.set(key, m);
  }
  return mats.get(key);
}
const shapeKey = p => [...sub(p.b, p.a), p.w, p.d, p.square, p.point, p.twist, p.kind, p.frame, p.image && [p.fit, p.ratio]].join();
const ballGeo = new THREE.SphereGeometry(1, 28, 20), black = new THREE.MeshStandardMaterial({ color: '#1a0b38', roughness: 0.1 });

const model = new THREE.Group(); scene.add(model);
const meshes = new Map(); // part id -> mesh, for the Zook being built
function shape(m, p) { // gives a mesh the look of a part
  m.geometry.dispose(); m.geometry = geometry(p); m.clear();
  if (p.kind === 'eye') { const o = new THREE.Mesh(ballGeo, black), r = Math.min(p.w, p.d) * 0.5; o.scale.setScalar(r); o.position.fromArray(add(sub(p.b, p.a), axes(p).along, -r * 0.65)); m.add(o); }
}
function draw() { // brings the 3D parts in line with the design
  const busy = testing || !!showing, seen = new Set(); model.visible = !busy;
  for (const p of design.parts) {
    seen.add(p.id); let m = meshes.get(p.id);
    if (!m) { m = new THREE.Mesh(); m.castShadow = true; m.userData.id = p.id; meshes.set(p.id, m); model.add(m); }
    const key = shapeKey(p); if (m.userData.key !== key) { shape(m, p); m.userData.key = key; }
    m.material = material(p, p.id === picked || also.has(p.id)); m.position.fromArray(p.a);
  }
  for (const [id, m] of meshes) if (!seen.has(id)) { m.removeFromParent(); m.geometry.dispose(); meshes.delete(id); }
  if (!busy) floor.position.y = lowest(design.parts);
  handles();
}

// ---------- drag handles ----------
const grips = new THREE.Group(); scene.add(grips);
const gripMat = c => new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true });
const HOT = gripMat('#ff3b12'), PALE = gripMat('#ffffff'), INK = gripMat('#250e4e'), LIME = gripMat('#7dbb00');
const loop = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ff3b12', depthTest: false, transparent: true })); loop.renderOrder = 8; loop.frustumCulled = false; scene.add(loop);
const marker = new THREE.Mesh(ballGeo, INK); marker.renderOrder = 11; scene.add(marker);
const pathPoint = (p, i) => [p.b[0], p.b[1] + p.path[i][1], p.b[2] + p.path[i][0]];
const showPath = () => tab === 'motion' && sel().move !== 'none' && !!rig(sel(), Object.fromEntries(design.parts.map(p => [p.id, p])));
function handles() {
  grips.clear(); const p = sel(), on = showPath(); loop.visible = marker.visible = on && !testing && !showing; if (testing || showing) return;
  const grip = (kind, at, mat, i = 0, size = 1) => {
    const rim = new THREE.Mesh(ballGeo, INK), g = new THREE.Mesh(ballGeo, mat); rim.renderOrder = 9; g.renderOrder = 10; rim.scale.setScalar(1.3); g.add(rim);
    const o = new THREE.Group(); rim.removeFromParent(); o.add(rim, g); o.position.fromArray(at); o.userData = { kind, i, size }; grips.add(o);
  };
  if (on) {
    loop.geometry.dispose(); loop.geometry = new THREE.BufferGeometry().setFromPoints(p.path.map((_, i) => new THREE.Vector3(...pathPoint(p, i))));
    point = Math.min(point, p.path.length - 1); p.path.forEach((_, i) => grip('path', pathPoint(p, i), i === point ? HOT : PALE, i, 0.75));
  } else if (p.parent != null && !placing) { grip('base', p.a, PALE); grip('tip', p.b, HOT); }
}
const ray = new THREE.Raycaster();
function aim(e) { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera); }
const hitPart = (ids = null) => ray.intersectObjects([...meshes.values()].filter(m => !ids || ids.includes(m.userData.id)), false)[0];
function nearGrip(e) { // the closest handle within a finger's width on screen
  const r = canvas.getBoundingClientRect(); let best = null, d = e.pointerType === 'touch' ? 30 : 16;
  for (const g of grips.children) { const v = g.position.clone().project(camera), q = Math.hypot((v.x + 1) / 2 * r.width - e.clientX + r.left, (1 - v.y) / 2 * r.height - e.clientY + r.top); if (q < d) { d = q; best = g; } }
  return best?.userData;
}
let drag = null, down = null;
canvas.addEventListener('pointerdown', e => {
  down = [e.clientX, e.clientY]; if (testing || showing || placing || !e.isPrimary) return;
  if (e.ctrlKey || e.metaKey || e.shiftKey) return; const g = nearGrip(e); if (!g) return;
  const p = sel(), from = g.kind === 'path' ? pathPoint(p, g.i) : g.kind === 'tip' ? p.b : p.a;
  const n = camera.getWorldDirection(new THREE.Vector3()); if (g.kind === 'path' && Math.abs(n.x) > 0.25) n.set(1, 0, 0);
  drag = { ...g, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(...from)) }; if (g.kind === 'path') point = g.i;
  orbit.enabled = false; canvas.setPointerCapture(e.pointerId); begin(); e.stopImmediatePropagation(); handles(); panel();
}, true);
canvas.addEventListener('pointermove', e => {
  if (!drag) { if (e.pointerType !== 'touch') canvas.style.cursor = !testing && !showing && !placing && nearGrip(e) ? 'grab' : ''; return; }
  aim(e); const v = ray.ray.intersectPlane(drag.plane, new THREE.Vector3()), p = sel(); if (!v) return;
  const lim = c => Math.max(-3, Math.min(3, c)), to = [lim(v.x), lim(v.y), lim(v.z)];
  if (drag.kind === 'tip') { if (len(sub(to, p.a)) > 0.08) E.change(design, p, q => { q.b = to; }, linked()); }
  else if (drag.kind === 'base') { const h = hitPart([p.parent]); if (h) {
      const was = [...p.a]; E.moveBase(design, p, add(h.point.toArray(), ray.ray.direction.toArray(), 0.03), linked());
      const by = sub(p.a, was); for (const q of E.tops(design, group(), linked())) if (q !== p && !(linked() && q.twin === p.id)) E.moveBase(design, q, add(q.a, by), linked()); // the rest of the selection comes along
    }
  }
  else E.change(design, p, q => { q.path[drag.i] = [Math.max(-1, Math.min(1, to[2] - p.b[2])), Math.max(-1, Math.min(1, to[1] - p.b[1]))]; }, linked());
  draw(); panel(true);
});
const drop = () => { if (drag) { drag = null; orbit.enabled = true; commit(); } };
canvas.addEventListener('pointercancel', drop);
canvas.addEventListener('pointerup', e => {
  if (drag) return drop();
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
  if (testing || showing) return; aim(e); const h = hitPart();
  if (placing) { if (h) put(h.object.userData.id, h.point.toArray(), h.face.normal.clone().multiplyScalar(h.face.normal.dot(ray.ray.direction) > 0 ? -1 : 1).toArray()); return; }
  if (h) pick(h.object.userData.id, several || e.ctrlKey || e.metaKey || e.shiftKey);
});
function put(id, at, out) {
  begin(); const made = E.attach(design, E.get(design, id), at, out, LIBRARY[placing].make, linked());
  also.clear(); if (made) picked = made.id; else tell(E.FULL);
  placing = null; commit(); refresh();
}

// ---------- undo ----------
function unpack(d) { if (d) { adopt(d); delete d.images; } return d; }
const keepDraft = () => { if (!match?.inMatch()) store.draft.set(packed()); }; // a match never overwrites your own work
const begin = () => { before ??= freeze(); };
function commit() {
  const now = freeze(); if (before && before !== now) { past.push(before); if (past.length > 100) past.shift(); future = []; }
  before = null; keepDraft(); buttons();
}
function travel(from, to) { if (!from.length || testing || showing) return; to.push(freeze()); design = JSON.parse(from.pop()); $('name').value = design.name; keepDraft(); refresh(); }
const edit = fn => { begin(); fn(); commit(); refresh(); };

// ---------- frame pictures ----------
const framePics = {};
function framePicture(k) { // a small shaded drawing of a frame, seen from the front and above
  if (framePics[k]) return framePics[k]; const c = framePics[k] = document.createElement('canvas'); c.width = 144; c.height = 88; c.setAttribute('aria-hidden', 'true');
  const f = FRAMES[k], geo = geometry({ ...STARTERS.blank().parts[0], frame: k, square: f.square, point: f.point }), P = geo.attributes.position, I = geo.index, g = c.getContext('2d'), eye = [0.72, 0.5, 0.48], tris = [];
  const mid = [0, 0, 0.5], right = [0.555, 0, -0.832], up = [-0.416, 0.866, -0.277], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let i = 0; i < I.count; i += 3) {
    const v = [0, 1, 2].map(j => { const n = I.getX(i + j); return sub([P.getX(n), P.getY(n), P.getZ(n)], mid); }), a = sub(v[1], v[0]), b = sub(v[2], v[0]);
    let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const l = len(n); if (l < 1e-9) continue; if (dot(n, eye) < 0) n = n.map(q => -q);
    tris.push([dot(add(add(v[0], v[1]), v[2]), eye), v.map(q => [72 + dot(q, right) * 88, 44 - dot(q, up) * 88]), 0.45 + 0.55 * Math.max(0, dot(n, [0.36, 0.86, 0.36]) / l)]);
  }
  tris.sort((a, b) => a[0] - b[0]); g.lineWidth = 1;
  for (const [, q, s] of tris) { g.fillStyle = g.strokeStyle = `rgb(${255 * s},${190 * s | 0},${120 * s | 0})`; g.beginPath(); q.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fill(); g.stroke(); }
  geo.dispose(); return c;
}

// ---------- side panel ----------
const press = (el, on) => el.setAttribute('aria-pressed', on);
const partName = p => { if (p.parent == null) return 'Body'; const side = p.b[0] > 0.02 ? 'left' : p.b[0] < -0.02 ? 'right' : 'middle'; return `${p.kind === 'eye' ? 'Eye' : p.move === 'two' ? 'Lower leg' : p.move === 'one' ? 'Flipper' : E.kids(design, p).some(c => c.move === 'two') ? 'Upper leg' : 'Part'} ${p.id - 1}, ${side}`; };
function pick(id, more = false) { // with `more`, adds a part to the selection or takes it out
  if (!more) { also.clear(); picked = id; }
  else if (id === picked) { if (also.size) { picked = [...also].pop(); also.delete(picked); } }
  else if (also.has(id)) also.delete(id);
  else { if (sel().parent != null) also.add(picked); picked = id; }
  point = 0; refresh();
}
const live = new Set(); // sliders on show, refreshed while something is dragged
function slider(host, name, min, max, step, read, set, show = v => v.toFixed(2)) {
  const l = document.createElement('label'), id = host.id + '-' + name.replace(/\W+/g, '-').toLowerCase(); l.className = 's';
  l.innerHTML = `<span>${name}</span><output></output><input type="range" id="${id}" min="${min}" max="${max}" step="${step}">`;
  const i = l.querySelector('input'), o = l.querySelector('output'), sync = () => { i.value = read(); o.textContent = show(read()); };
  i.oninput = () => { begin(); set(+i.value); o.textContent = show(+i.value); draw(); }; i.onchange = () => { commit(); panel(true); }; sync(); live.add(sync); host.append(l);
}
const cm = v => Math.round(v * 100) + ' cm', pc = v => Math.round(v * 100) + '%';
function panel(quick = false) {
  if (quick) { live.forEach(f => f()); return; }
  live.clear(); const p = sel(), isRoot = p.parent == null, ch = fn => E.change(design, p, fn, linked());
  $('which').replaceChildren(...design.parts.map(q => new Option(partName(q), q.id, false, q.id === p.id)));
  for (const b of $('tabs').children) press(b, b.dataset.t === tab);
  for (const t of ['shape', 'motion', 'colour']) $(t).hidden = tab !== t;
  $('edit').hidden = testing; $('testing').hidden = !testing;

  const S = $('shape'); S.replaceChildren();
  if (isRoot) {
    S.innerHTML = '<h2>Frame</h2>'; const g = document.createElement('div'); g.className = 'frames'; S.append(g);
    for (const [k, f] of Object.entries(FRAMES)) {
      const b = document.createElement('button'), pic = framePicture(k); b.id = 'frame-' + k; b.append(pic, f.name); press(b, (p.frame || 'bean') === k); g.append(b);
      b.onclick = () => { if ((sel().frame || 'bean') !== k) edit(() => E.setFrame(design, k)); $('frame-' + k)?.focus(); };
    }
  }
  const long = () => len(sub(p.b, p.a)), stretch = v => ch(q => { const m = add(q.a, sub(q.b, q.a), 0.5), u = axes(q).along; if (isRoot) { q.a = add(m, u, -v / 2); q.b = add(m, u, v / 2); } else q.b = add(q.a, u, v); });
  slider(S, 'Width', 0.04, isRoot ? 1.6 : 1, 0.01, () => p.w * 2, v => ch(q => { q.w = v / 2; }), cm);
  slider(S, isRoot ? 'Height' : 'Thickness', 0.04, isRoot ? 1.6 : 1, 0.01, () => p.d * 2, v => ch(q => { q.d = v / 2; }), cm);
  slider(S, 'Length', 0.08, isRoot ? 2.4 : 1.6, 0.01, long, stretch, cm);
  slider(S, 'Squareness', 0, 1, 0.01, () => p.square, v => ch(q => { q.square = v; }), pc);
  slider(S, 'Pointiness', 0, 1, 0.01, () => p.point, v => ch(q => { q.point = v; }), pc);
  if (!isRoot) slider(S, 'Twist', -90, 90, 1, () => p.twist * 180 / Math.PI, v => ch(q => { q.twist = v * Math.PI / 180; }), v => Math.round(v) + '°');

  const W = $('whole'); W.innerHTML = '<h2>Whole Zook</h2>';
  slider(W, 'Cycle speed', 0.3, 4, 0.05, () => design.speed, v => { design.speed = v; }, v => v.toFixed(2) + ' steps/s');
  slider(W, 'Turn sharpness', 0, 2, 0.05, () => design.sharp, v => { design.sharp = v; });
  const L = $('limb'); L.innerHTML = '<h2>This part</h2>';
  if (isRoot) L.insertAdjacentHTML('beforeend', '<p class="note">The body has no movement of its own. Pick a leg to change how it steps.</p>');
  else {
    {
      const row = document.createElement('div'); row.className = 'g3'; L.append(row);
      for (const [k, t] of [['none', 'Stays still'], ['one', 'One part'], ['two', 'Two part']]) {
        const b = document.createElement('button'); b.textContent = t; b.id = 'move-' + k; press(b, p.move === k); b.disabled = k === 'two' && E.get(design, p.parent).parent == null; b.onclick = () => edit(() => { if (!E.setMove(design, p, k, linked())) tell(E.FULL); }); row.append(b);
      }
      L.insertAdjacentHTML('beforeend', `<p class="note">${p.move === 'two' ? 'This part and the one above it bend together, like a leg.' : p.move === 'one' ? 'This part pivots where it is attached, like a flipper.' : 'Two part needs a part between this one and the body.'}</p>`);
    }
    if (p.move !== 'none') {
      const span = k => { const v = p.path.map(q => q[k]); return Math.max(...v) - Math.min(...v); };
      const scale = (k, v) => ch(q => { const s = span(k); if (s > 0.004) q.path = q.path.map(c => k ? [c[0], c[1] * v / s] : [c[0] * v / s, c[1]]); });
      slider(L, 'Movement cycle', 0, 1, 0.01, () => p.phase, v => { p.phase = v; });
      slider(L, 'Step length', 0.02, 1, 0.01, () => span(0), v => scale(0, v), cm);
      slider(L, 'Step height', 0.02, 0.6, 0.01, () => span(1), v => scale(1, v), cm);
      {
        L.insertAdjacentHTML('beforeend', '<p class="note">Drag the points on the red loop to change the step. A stretch with more points is slower.</p><div class="g2"><button id="addpt">Add point</button><button id="delpt">Remove point</button></div>');
        $('addpt').disabled = p.path.length >= 24; $('delpt').disabled = p.path.length <= 3;
        $('addpt').onclick = () => edit(() => { const n = (point + 1) % p.path.length, a = p.path[point], b = p.path[n]; ch(q => { q.path.splice(point + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }); point++; });
        $('delpt').onclick = () => edit(() => ch(q => { q.path.splice(point, 1); }));
      }
    }
  }
  for (const b of $('swatches').children) press(b, !p.image && b.dataset.c === p.colour);
  for (const b of $('patterns').children) press(b, !p.image && b.dataset.p === p.pattern);
  $('fitted').hidden = !p.image; $('upload').textContent = p.image ? 'Change picture' : 'Upload a picture';
  for (const b of $('fits').children) press(b, b.dataset.f === p.fit);
  $('c1').value = p.colour; $('c2').value = p.colour2;
  const many = also.size; $('copy').disabled = $('del').disabled = !E.tops(design, group()).length; $('mirror').disabled = !lone().length;
  $('chosen').textContent = many ? `${many + 1} parts selected` : 'Selected part'; press($('several'), several);
  $('groupnote').hidden = !many; $('groupnote').textContent = tab === 'colour' ? 'Colours and pictures change every selected part.' : `Copy, Mirror, Delete, colours and the white dot work on all of them. The sliders below change only ${partName(p)}.`;
  for (const b of $('library').children) press(b, b.dataset.k === placing);
  buttons();
}
function buttons() { $('undo').disabled = !past.length; $('redo').disabled = !future.length; }
function refresh() { if (!E.get(design, picked)) picked = E.root(design).id; for (const id of also) if (!E.get(design, id) || id === picked) also.delete(id); draw(); panel(); canvas.classList.toggle('placing', !!placing); }

$('library').innerHTML = Object.entries(LIBRARY).map(([k, v]) => `<button data-k="${k}">${v.name}</button>`).join('');
for (const b of $('library').children) b.onclick = () => { placing = placing === b.dataset.k ? null : b.dataset.k; refresh(); };
$('swatches').innerHTML = ['#9be015', '#5a2bb8', '#ff5a36', '#ff8a1f', '#ffd21f', '#ff6fb1', '#ffffff', '#19a7a0', '#2467e8', '#7ad3ff', '#8a5a34', '#3b2417', '#8d8a99', '#1a1a22'].map(c => `<button data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('');
$('patterns').innerHTML = Object.keys(PATTERNS).map(k => `<button data-p="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('');
const bare = { image: undefined, fit: undefined, ratio: undefined }; // choosing a colour or pattern takes a picture off
const dyeAll = o => { for (const p of group()) E.change(design, p, q => Object.assign(q, o), linked()); }, dye = o => edit(() => dyeAll({ ...o, ...bare }));
for (const b of $('swatches').children) b.onclick = () => dye({ colour: b.dataset.c });
for (const b of $('patterns').children) b.onclick = () => dye({ pattern: b.dataset.p });
for (const [id, k] of [['c1', 'colour'], ['c2', 'colour2']]) { $(id).oninput = e => { begin(); dyeAll({ [k]: e.target.value, ...bare }); draw(); }; $(id).onchange = () => { commit(); panel(); }; }
$('all').onclick = () => edit(() => { const { colour, colour2, pattern, image, fit, ratio } = sel(); for (const q of design.parts) if (q.kind !== 'eye') Object.assign(q, { colour, colour2, pattern, image, fit, ratio }); });
$('upload').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0], ids = group().map(p => p.id), at = design; $('file').value = ''; if (!file) return;
  const pic = await readPicture(file, sel().colour); if (!pic) return tell('That file could not be read as a picture. Try a JPG or PNG.', true);
  if (design !== at || testing || showing) return; // a different Zook was opened while the picture loaded
  art.set(pic.key, pic.data);
  edit(() => { const was = freeze(); for (const id of ids) { const p = E.get(design, id); if (p) E.change(design, p, q => Object.assign(q, { image: pic.key, ratio: pic.ratio, fit: q.fit || 'sides' }), linked()); }
    if (E.pictureKeys(design).length > MAX_PICTURES) { design = JSON.parse(was); tell(`A Zook can have up to ${MAX_PICTURES} different pictures.`, true); } });
};
$('fits').innerHTML = Object.entries({ sides: 'Both sides', front: 'Front', top: 'Top', wrap: 'Wrap round' }).map(([k, t]) => `<button data-f="${k}">${t}</button>`).join('');
for (const b of $('fits').children) b.onclick = () => edit(() => { for (const p of group()) if (p.image) E.change(design, p, q => { q.fit = b.dataset.f; }, linked()); });
$('unpicture').onclick = () => dye({});
for (const b of $('tabs').children) b.onclick = () => { tab = b.dataset.t; refresh(); };
$('which').onchange = e => pick(+e.target.value, several);
$('several').onclick = () => { several = !several; refresh(); };
const choose = made => { if (!made || made.includes(null)) return tell(E.FULL); if (made.length) { picked = made[0].id; also = new Set(made.slice(1).map(p => p.id)); } };
const lone = () => E.tops(design, group()).filter(p => !p.twin);
const doCopy = () => (news = null, E.tops(design, group()).length) && edit(() => choose(E.copyAll(design, group())));
const doMirror = () => { const from = lone(); if (from.length) edit(() => choose(!E.canMirror(design, from) ? null : from.map(p => E.mirror(design, p)))); };
const doDelete = () => { const from = E.tops(design, group(), false); if (from.length) edit(() => { const up = from[0].parent; for (const p of from) if (E.get(design, p.id)) E.remove(design, p, linked()); picked = up; also.clear(); }); };
$('copy').onclick = doCopy; $('mirror').onclick = doMirror; $('del').onclick = doDelete;
$('undo').onclick = () => travel(past, future); $('redo').onclick = () => travel(future, past);
$('name').oninput = e => { begin(); design.name = e.target.value; }; $('name').onchange = () => { if (!design.name.trim()) design.name = $('name').value = 'My Zook'; commit(); };
addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox' || showing || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey;
  if (cmd && k === 'z') { e.preventDefault(); e.shiftKey ? travel(future, past) : travel(past, future); }
  else if (cmd && k === 'y') { e.preventDefault(); travel(future, past); }
  else if (cmd && k === 'c' && !testing && also.size + (sel().parent != null)) { e.preventDefault(); tell('Press Ctrl+V to add the copy.'); }
  else if (cmd && k === 'v' && !testing) { e.preventDefault(); doCopy(); }
  else if (cmd && k === 'a' && !testing) { e.preventDefault(); const all = design.parts.filter(p => p.parent != null); if (all.length) { picked = all[0].id; also = new Set(all.slice(1).map(p => p.id)); refresh(); } }
  else if (cmd || e.altKey) return;
  else if (k === 't') setTesting(!testing);
  else if (k === ' ' && testing && e.target.tagName !== 'BUTTON') { e.preventDefault(); hover(!hovering); }
  else if (testing) return;
  else if (k === 'escape') { placing = null; several = false; also.clear(); refresh(); }
  else if (k === 'enter' && placing && e.target.tagName !== 'BUTTON') { const p = sel(), m = add(p.a, sub(p.b, p.a), 0.5); put(p.id, add(m, [1, 0, 0], p.w), [1, 0, 0]); }
  else if (k === 'delete' || k === 'backspace') { e.preventDefault(); doDelete(); } else if (k === 'c') doCopy(); else if (k === 'm') doMirror();
});

// ---------- cameras ----------
const look = new THREE.Vector3(), START = [2.2, 1.1, 2.4]; let swing = null; // swing: the camera on its way to a view
function middle() { look.set(0, (floor.position.y + 0.2) / 2, 0); orbit.target.copy(look); }
function view() { swing = null; middle(); camera.position.set(...START).multiplyScalar(camera.aspect < 0.9 ? 1.25 : 1).add(look); orbit.update(); }
// Swings the camera round to look from exactly one direction, near enough to fill the view with the Zook.
function snap(dir) {
  const pts = design.parts.flatMap(p => hull(p, 8, 5)), lo = [0, 1, 2].map(i => Math.min(...pts.map(q => q[i]))), hi = [0, 1, 2].map(i => Math.max(...pts.map(q => q[i])));
  orbit.enableDamping = false; orbit.update(); orbit.enableDamping = true; // stops any spin left over from a drag
  const to = new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), size = Math.hypot(...sub(hi, lo)) / 2, d = new THREE.Vector3(...dir), half = Math.tan(camera.fov * Math.PI / 360) * Math.min(1, camera.aspect);
  if (!d.x && !d.z) d.z = 1e-5; // from the top, with the front at the bottom of the screen
  const a = new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target)), b = new THREE.Spherical().setFromVector3(d.normalize());
  b.radius = Math.min(orbit.maxDistance, Math.max(1.6, size / Math.sin(Math.atan(half)) * 1.05)); if (a.phi < 0.01) a.theta = b.theta; b.theta = a.theta + Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta));
  swing = { a, b, from: orbit.target.clone(), to, start: performance.now(), time: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 320 };
}
function swingOn(now) {
  const k = Math.min(1, Math.max(0, now - swing.start) / swing.time), e = k * k * (3 - 2 * k), m = (p, q) => p + (q - p) * e, { a, b } = swing;
  orbit.target.lerpVectors(swing.from, swing.to, e); look.copy(orbit.target); camera.position.setFromSpherical(new THREE.Spherical(m(a.radius, b.radius), m(a.phi, b.phi), m(a.theta, b.theta))).add(look); if (k === 1) swing = null;
}
canvas.addEventListener('pointerdown', () => { swing = null; }, true); canvas.addEventListener('wheel', () => { swing = null; }, { passive: true });
$('cams').innerHTML = '<button id="reset">Reset view</button>'; $('reset').onclick = view; const cube = viewCube($('cube'), snap);

// ---------- arena ----------
// Nobody steers. Each Zook faces its task and heads for it by itself; the design decides how well it goes.
const arena = new THREE.Group(); scene.add(arena);
const violet = new THREE.MeshStandardMaterial({ color: '#5a2bb8', roughness: 0.7 }), wood = new THREE.MeshStandardMaterial({ color: '#ff8a1f', roughness: 0.6 }), hurdleMat = new THREE.MeshStandardMaterial({ color: '#ff5a36', roughness: 0.6 });
const flags = paint(256, g => { g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#250e4e'; g.fillRect(0, 128, 128, 128); g.fillRect(128, 0, 128, 128); });
flags.repeat.set(8, 1); const chequer = new THREE.MeshStandardMaterial({ map: flags, roughness: 0.7 });
const boxGeo = new THREE.BoxGeometry(1, 1, 1), flat = new THREE.PlaneGeometry(1, 1);
let contest = null, actors = []; // actors: the 3D groups that follow each physics body, in recording order
function stageUp(ev, designs) { designs.forEach(adopt); // sets out the lanes and Zooks; the contest itself may be live or a recording
  stageDown(); contest = new Contest(RAPIER, ev, designs); const n = designs.length, { length, hurdles } = EVENTS[ev], end = length || 20;
  const strip = (w, l, x, z, mat) => { const m = new THREE.Mesh(flat, mat); m.rotation.x = -Math.PI / 2; m.scale.set(w, l, 1); m.position.set(x, 0.006, z); m.receiveShadow = true; arena.add(m); };
  const box = (w, h, l, x, y, z, mat) => { const m = new THREE.Mesh(boxGeo, mat); m.scale.set(w, h, l); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; arena.add(m); return m; };
  for (let i = 0; i <= n; i++) strip(0.1, end, (i - n / 2) * LANE, end / 2, violet); strip(n * LANE + 0.1, 0.1, 0, 0, violet);
  if (length) { strip(n * LANE + 0.1, 0.5, 0, end + 0.25, chequer); for (const s of [-1, 1]) box(0.12, 1.7, 0.12, s * (n * LANE / 2 + 0.1), 0.85, end + 0.25, violet); box(n * LANE + 0.32, 0.34, 0.06, 0, 1.7, end + 0.25, chequer); }
  else for (let z = 2; z <= end; z += 2) strip(n * LANE, 0.03, 0, z, violet);
  for (let i = 0; i < n; i++) for (const z of hurdles || []) box(LANE - 0.4, HURDLE.height, HURDLE.depth, laneX(i, n), HURDLE.height / 2, z, hurdleMat);
  contest.players.forEach((p, i) => {
    const groups = new Map(p.zook.bodies.map(b => { const g = new THREE.Group(); arena.add(g); actors.push({ g, rb: b.rb }); return [b, g]; }));
    for (const q of designs[i].parts) { const b = p.zook.partBody[q.id], m = new THREE.Mesh(); shape(m, q); m.userData.own = true; m.material = material(q, false); m.castShadow = true; m.position.fromArray(sub(q.a, b.origin)); groups.get(b).add(m); }
    p.first = actors.length - p.zook.bodies.length;
    if (p.block) { const g = new THREE.Group(); arena.add(g); const m = box(BLOCK.w, BLOCK.h, BLOCK.l, 0, 0, 0, wood); g.add(m); actors.push({ g, rb: p.block }); }
  });
  floor.position.y = 0;
}
function stageDown() { if (!contest) return; arena.traverse(o => { if (o.userData.own) o.geometry.dispose(); }); arena.clear(); actors = []; contest.free(); contest = null; }

// ---------- practice runs ----------
let hovering = false, runs = [];
function spawn() { hovering = false; press($('hover'), false); stageUp(event, [design]); }
function log(r) { runs.unshift({ name: design.name, text: `${EVENTS[event].name} ${describe(event, r)}`, good: !!r.time || (event === 'push' && r.state !== 'fell') }); runs.length = Math.min(runs.length, 6); showRuns(); }
function showRuns() { $('runs').replaceChildren(...runs.map(r => { const p = document.createElement('p'), n = document.createElement('span'), t = document.createElement(r.good ? 'b' : 'span'); n.textContent = r.name; t.textContent = r.text; p.append(n, t); return p; })); if (!runs.length) $('runs').innerHTML = '<p class="note">No runs yet.</p>'; }
function chooseEvent(e) { event = e; for (const b of $('events').children) press(b, b.dataset.e === e); if (testing) spawn(); }
$('events').innerHTML = ORDER.map(e => `<button data-e="${e}">${EVENTS[e].name}</button>`).join('');
for (const b of $('events').children) b.onclick = () => chooseEvent(b.dataset.e);
const followCam = () => { look.set(0, 0.4, 0); orbit.target.copy(look); camera.position.set(3.8, 2.3, -2.6); };
function setTesting(on) {
  if (on === testing) return; placing = null; testing = on; $('go').textContent = on ? 'Back to building' : 'Test'; $('hud').hidden = !on; $('cams').hidden = $('hist').hidden = on;
  if (on) { chooseEvent(event); showRuns(); followCam(); } else { stageDown(); draw(); view(); }
  refresh();
}
function hover(on) { if (on === hovering) return; if (!on) return spawn(); hovering = true; contest.players[0].zook.setHover(RAPIER, true); press($('hover'), true); }
$('go').onclick = () => setTesting(!testing); $('hover').onclick = () => hover(!hovering); $('again').onclick = spawn;
function tick() {
  if (hovering) { contest.players[0].zook.drive(null); contest.world.step(); return; }
  const was = contest.done; contest.step(); if (contest.done && !was) log(contest.results()[0]);
}

// ---------- watching a match ----------
function show(m, names, clock) {
  if (testing) setTesting(false); const raw = atob(m.frames), bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  stageUp(m.event, m.designs); showing = { ...m, names, clock, data: new Int16Array(bytes.buffer), last: Math.floor(bytes.length / 14 / m.bodies) - 1 };
  $('stage').hidden = false; $('event').textContent = EVENTS[m.event].name; $('banner').textContent = EVENTS[m.event].rule; $('say').hidden = $('cams').hidden = $('hist').hidden = true; document.body.classList.add('show');
  look.set(0, 0.4, 1); orbit.target.copy(look); camera.position.set(0.6, 4.4, -6.2).multiplyScalar(camera.aspect < 0.9 ? 2.1 : 1); draw();
  showing.tags = names.map((n, i) => { const t = $('tag' + i), b = document.createElement('b'); t.textContent = n; t.append(b); t.hidden = false; return b; });
}
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
function playback() {
  const s = showing, t = s.clock(), k = Math.min(Math.max(t, 0) * FPS, s.last), i = Math.min(Math.floor(k), Math.max(s.last - 1, 0)), f = k - i, D = s.data;
  actors.forEach(({ g }, j) => {
    const a = (i * s.bodies + j) * 7, b = (Math.min(i + 1, s.last) * s.bodies + j) * 7, mix = q => (D[a + q] + (D[b + q] - D[a + q]) * f) / 1000;
    g.position.set(mix(0), mix(1), mix(2)); qa.set(D[a + 3], D[a + 4], D[a + 5], D[a + 6]).normalize(); qb.set(D[b + 3], D[b + 4], D[b + 5], D[b + 6]).normalize(); g.quaternion.slerpQuaternions(qa, qb, f);
  });
  const end = t > s.time + 0.4, c = $('count'), n = Math.ceil(-t); c.hidden = !(t < 0.8 && n <= 3); c.textContent = n > 0 ? n : 'Go!';
  if (end && !s.told) { s.told = true; $('banner').textContent = s.winner < 0 ? 'Nothing between them. No point this time.' : `${s.names[s.winner]} wins the ${EVENTS[s.event].name.toLowerCase()}!`; }
  s.tags.forEach((b, p) => {
    const r = s.results[p], over = end || (r.time && t >= r.time), mark = s.marks[Math.max(0, Math.min(Math.floor(k) - 1, s.marks.length / 2 - 1)) * 2 + p] || 0; b.textContent = over ? describe(s.event, r) : `${(mark / 100).toFixed(1)} m`;
    const at = actors[contest.players[p].first].g.position.clone(); at.y += 0.9; at.project(camera); const v = $('view'), tag = b.parentNode, w = tag.offsetWidth / 2;
    tag.style.transform = `translate(${Math.max(8, Math.min(v.clientWidth - w * 2 - 8, (at.x + 1) / 2 * v.clientWidth - w))}px, ${Math.max(104, Math.min(v.clientHeight - 60, (1 - at.y) / 2 * v.clientHeight - 30))}px)`;
  });
  const z = contest.players.map(p => actors[p.first].g.position.z); return new THREE.Vector3(0, 0.4, (Math.max(...z) * 2 + Math.min(...z)) / 3);
}
function endShow() {
  if (!showing && !document.body.classList.contains('show')) return; showing = null; stageDown(); $('stage').hidden = $('count').hidden = $('tag0').hidden = $('tag1').hidden = true; $('say').hidden = $('cams').hidden = $('hist').hidden = false; document.body.classList.remove('show'); refresh(); view();
}

// ---------- saving and opening ----------
function use(d, id = null) { unpack(d); if (testing) setTesting(false); past.push(freeze()); future = []; design = d; saveId = id; picked = E.root(d).id; also.clear(); several = false; tab = 'shape'; $('name').value = d.name; keepDraft(); refresh(); view(); if ($('box').open) $('box').close(); }
$('save').onclick = () => { saveId ??= store.newId(); const ok = store.save(saveId, packed()); tell(ok ? `Saved ${design.name} in this browser.` : 'Could not save. Copy its code from My Zooks to keep it.', !ok); };
function shelf() {
  const rows = store.list();
  $('list').replaceChildren(...rows.map(r => {
    const row = document.createElement('div'), n = document.createElement('span'), o = document.createElement('button'), x = document.createElement('button'); row.className = 'saved';
    n.textContent = r.design.name; o.textContent = 'Open'; x.textContent = 'Delete'; o.onclick = () => use(r.design, r.id);
    x.onclick = () => { if (x.textContent === 'Delete') { x.textContent = 'Sure?'; return; } store.drop(r.id); if (saveId === r.id) saveId = null; shelf(); };
    row.append(n, o, x); return row;
  }));
  if (!rows.length) $('list').innerHTML = '<p class="note">Nothing saved yet. Press Save to keep the Zook you are building.</p>';
}
$('open').onclick = () => { $('code').value = JSON.stringify(packed()); $('box').showModal(); shelf(); };
$('close').onclick = () => $('box').close(); $('new').onclick = () => use(STARTERS.blank());
$('starters').innerHTML = Object.entries(STARTERS).filter(([k]) => k !== 'blank').map(([k, f]) => { const d = f(); return `<button data-s="${k}">${d.name}<small>${d.parts.filter(p => p.move === 'two').length} legs</small></button>`; }).join('');
for (const b of $('starters').children) b.onclick = () => use(STARTERS[b.dataset.s]());
$('copycode').onclick = async () => { $('code').value = JSON.stringify(packed()); try { await navigator.clipboard.writeText($('code').value); $('copycode').textContent = 'Copied'; } catch { $('code').select(); $('copycode').textContent = 'Press Ctrl+C'; } setTimeout(() => { $('copycode').textContent = 'Copy code'; }, 1600); };
$('loadcode').onclick = () => { let d = null; try { d = E.clean(JSON.parse($('code').value)); } catch {} if (d) use(d); else { $('loadcode').textContent = 'Not a Zook code'; setTimeout(() => { $('loadcode').textContent = 'Load code'; }, 1800); } };

// ---------- messages and the loop ----------
let said = '', news = null;
const say = (t, bad = false) => { if (t !== said) { said = t; $('say').textContent = t; $('say').className = bad ? 'bad' : ''; } };
const tell = (t, bad = false) => { news = { t, bad, until: performance.now() + 3500 }; };
function hint(now) {
  if (news && now < news.until) return say(news.t, news.bad);
  if (testing) {
    const p = contest.players[0], r = p.state;
    if (hovering) return say('Hovering, so you can watch the legs.'); if (!p.zook.limbs.length) return say('Nothing on this Zook moves yet. Go back and add a leg.', true);
    if (r === 'done') return say(`${design.name} finished in ${p.time.toFixed(2)} seconds!`); if (r === 'fell') return say('Toppled! Go back and change its legs or its balance.', true);
    if (r === 'late') return event === 'push' ? say(`${design.name} pushed the block ${p.best.toFixed(2)} metres.`) : say('Out of time. Go back and give it a better step.', true);
    return say(event === 'push' ? `${design.name} is off to push the block.` : `${design.name} is heading for the finish line.`);
  }
  if (placing) return say(`Click your Zook where the ${LIBRARY[placing].name.toLowerCase()} should go.`);
  if (design.parts.length === 1) return say('This is the start of your Zook. Pick a part to add to it.');
  if (showPath()) return say('Drag the points to change the step. Side view is easiest.');
  if (several) return say('Click parts to add them or take them out.');
  if (also.size) return say(`${also.size + 1} parts selected. Copy adds them all at once.`);
  say(sel().parent == null ? 'Click a part to change it. Ctrl-click to select several.' : 'Drag the red dot to stretch it, or the white dot to move it.');
}
new ResizeObserver(() => { const w = $('view').clientWidth, h = $('view').clientHeight; if (!w || !h) return; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }).observe($('view'));
let then = performance.now(), owed = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = (now - then) / 1000; then = now;
  if (testing || showing) {
    let at;
    if (showing) at = playback();
    else {
      owed = Math.min(owed + dt, 0.05); while (owed >= STEP) { tick(); owed -= STEP; }
      for (const { g, rb } of actors) { g.position.copy(rb.translation()); g.quaternion.copy(rb.rotation()); }
      const p = contest.players[0], q = p.zook.position(); at = new THREE.Vector3(q.x, 0.4, q.z);
      $('time').textContent = (p.time ?? contest.time).toFixed(1); $('dist').textContent = `${Math.max(0, p.best).toFixed(1)}${EVENTS[event].length ? ` of ${EVENTS[event].length}` : ''} m`;
    }
    const to = at.sub(look).multiplyScalar(0.08); look.add(to); camera.position.add(to); orbit.target.copy(look);
  } else if (swing) swingOn(now);
  if (!testing && !showing && loop.visible) { // a dot that runs round the loop at walking pace
    const p = sel(), n = p.path.length, k = ((now / 1000 * design.speed * 0.5 + p.phase) % 1) * n, i = Math.floor(k), a = pathPoint(p, i), b = pathPoint(p, (i + 1) % n);
    marker.position.fromArray(add(a, sub(b, a), k - i));
  }
  orbit.update(); if (!testing && !showing) cube(camera); const px = 2 * Math.tan(camera.fov * Math.PI / 360) / canvas.clientHeight;
  for (const g of grips.children) g.scale.setScalar(g.position.distanceTo(camera.position) * px * 8 * g.userData.size);
  marker.scale.setScalar(marker.position.distanceTo(camera.position) * px * 4);
  sun.position.set(look.x + 4, floor.position.y + 9, look.z + 3); sun.target.position.copy(look); if (!showing) hint(now); renderer.render(scene, camera);
}

// ---------- start ----------
design = unpack(store.draft.get()) || STARTERS.scuttler(); $('name').value = design.name; refresh(); view(); window.ready = true; requestAnimationFrame(frame);
const matchControls = on => { $('inmatch').hidden = $('clock').hidden = !on; $('files').hidden = $('shelfrow').hidden = $('save').hidden = on; };
const fresh = d => { unpack(d); if (testing) setTesting(false); design = d; past = []; future = []; before = null; saveId = null; runs = []; picked = E.root(d).id; also.clear(); several = false; tab = 'shape'; $('name').value = d.name; refresh(); view(); };
let entry = null; // the Zook built in the last match
match = matches({
  startBuild(d) { endShow(); if ($('box').open) $('box').close(); matchControls(true); fresh(E.clean(d) || STARTERS.blank()); },
  stopBuild() { if (testing) setTesting(false); entry = packed(); placing = null; matchControls(false); $('stage').hidden = false; $('say').hidden = $('cams').hidden = $('hist').hidden = true; document.body.classList.add('show'); refresh(); },
  show, endShow, design: packed, keep: () => !!entry && store.save(store.newId(), entry),
  idle(quiet) { endShow(); if (!$('clock').hidden || entry) { matchControls(false); if (!quiet || entry) fresh(store.draft.get() || STARTERS.scuttler()); entry = null; } },
});
window.lab = { get contest() { return contest; }, get showing() { return showing; }, get design() { return design; }, camera, use, STARTERS };
