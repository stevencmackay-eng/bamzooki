// The view cube, after the one in AutoCAD. Click a face, edge, corner or compass letter to look from exactly there, or drag it to turn the view.
// It also follows the view when that is turned some other way. Zooks face +z, and their left is +x.
const H = 28; // half the cube's width in pixels
const FACES = [ // name, direction, the directions its right and top edges point, how it is turned into place, shade
  ['Front', [0, 0, 1], [1, 0, 0], [0, 1, 0], '', '#e4e6e9'], ['Back', [0, 0, -1], [-1, 0, 0], [0, 1, 0], 'rotateY(180deg)', '#d3d6da'],
  ['Left', [1, 0, 0], [0, 0, -1], [0, 1, 0], 'rotateY(90deg)', '#c6cad0'], ['Right', [-1, 0, 0], [0, 0, 1], [0, 1, 0], 'rotateY(-90deg)', '#c6cad0'],
  ['Top', [0, 1, 0], [1, 0, 0], [0, 0, -1], 'rotateX(90deg)', '#f6f7f8'], ['', [0, -1, 0], [1, 0, 0], [0, 0, 1], 'rotateX(-90deg)', '#b4b8bf'],
];
const COMPASS = { N: [0, 0, -1], E: [1, 0, 0], S: [0, 0, 1], W: [-1, 0, 0] };
// go(direction) looks from there. turn(across, down) turns the view by that many radians.
export function viewCube(host, go, turn) {
  const make = (tag, cls, into) => { const e = document.createElement(tag); e.className = cls; into.append(e); return e; };
  const box = make('div', 'turning', host), spots = new Map();
  const spot = (b, to) => { // the same edge or corner lights up on every face it touches
    const k = to.join(); if (!spots.has(k)) spots.set(k, []); spots.get(k).push(b); b.type = 'button'; b.onclick = () => go(to);
    b.onpointerenter = () => spots.get(k).forEach(s => s.classList.add('hot')); b.onpointerleave = () => spots.get(k).forEach(s => s.classList.remove('hot'));
  };
  const extra = b => { b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); };
  const ring = make('div', 'ring', box);
  for (const [k, to] of Object.entries(COMPASS)) { const b = make('button', k, ring); b.textContent = k; extra(b); spot(b, to); }
  for (const [name, dir, right, up, place, shade] of FACES) {
    const f = make('div', 'face', box); f.style.transform = `${place} translateZ(${H}px)`; f.style.backgroundColor = shade; if (!name) continue; // nothing to see from below the floor
    for (const y of [1, 0, -1]) for (const x of [-1, 0, 1]) {
      const b = make('button', x || y ? '' : 'mid', f), to = dir.map((v, i) => v + right[i] * x + up[i] * y);
      if (x || y) { extra(b); if (to[1] < 0) { b.disabled = true; continue; } } else { b.textContent = name; b.setAttribute('aria-label', `Look from the ${name.toLowerCase()}`); }
      spot(b, to);
    }
  }
  let from = null, dragged = false;
  host.addEventListener('pointerdown', e => { if (!e.isPrimary || e.button) return; from = [e.clientX, e.clientY]; dragged = false; });
  host.addEventListener('pointermove', e => {
    if (!from) return; const dx = e.clientX - from[0], dy = e.clientY - from[1];
    if (!dragged) { if (Math.hypot(dx, dy) < 4) return; dragged = true; host.setPointerCapture(e.pointerId); host.classList.add('held'); }
    from = [e.clientX, e.clientY]; turn(dx / (H * 1.5), dy / (H * 1.5)); // about as far as the cube's own surface would move under the pointer
  });
  const drop = () => { from = null; host.classList.remove('held'); };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) host.addEventListener(t, drop);
  host.addEventListener('pointerleave', () => { if (!dragged) drop(); });
  host.addEventListener('click', e => { if (dragged && e.detail) { e.stopPropagation(); e.preventDefault(); } dragged = false; }, true); // letting go after a drag is not a click
  let was = '';
  return camera => { // turns the cube to match the camera; the page's y axis points down, so that row and column change sign
    const e = camera.matrixWorldInverse.elements, m = [0, 1, 2].flatMap(c => [...[0, 1, 2].map(r => (e[c * 4 + r] * ((r === 1) !== (c === 1) ? -1 : 1)).toFixed(4)), 0]), now = m.join();
    if (now !== was) { was = now; box.style.transform = `matrix3d(${now},0,0,0,1)`; }
  };
}
