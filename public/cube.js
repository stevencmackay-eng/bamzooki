// The view cube, as in CAD programs. Click a face to look from exactly there, or an edge or corner to look from in between.
// Zooks face +z, and their left is +x.
const FACES = [ // name, direction, the directions its right and top edges point, how it is turned into place
  ['Front', [0, 0, 1], [1, 0, 0], [0, 1, 0], ''], ['Back', [0, 0, -1], [-1, 0, 0], [0, 1, 0], 'rotateY(180deg)'],
  ['Left', [1, 0, 0], [0, 0, -1], [0, 1, 0], 'rotateY(90deg)'], ['Right', [-1, 0, 0], [0, 0, 1], [0, 1, 0], 'rotateY(-90deg)'],
  ['Top', [0, 1, 0], [1, 0, 0], [0, 0, -1], 'rotateX(90deg)'], ['', [0, -1, 0], [1, 0, 0], [0, 0, 1], 'rotateX(-90deg)'],
];
export function viewCube(host, go) {
  const box = document.createElement('div'), mids = []; host.append(box);
  for (const [name, dir, right, up, turn] of FACES) {
    const f = document.createElement('div'); f.className = 'face'; f.style.transform = `${turn} translateZ(32px)`; box.append(f); if (!name) continue; // nothing to see from below the floor
    for (const y of [1, 0, -1]) for (const x of [-1, 0, 1]) {
      const b = document.createElement('button'), to = dir.map((v, i) => v + right[i] * x + up[i] * y); f.append(b); b.type = 'button';
      if (x || y) { b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); if (to[1] < 0) { b.disabled = true; b.style.opacity = 0; } } else { b.className = 'mid'; b.textContent = name; b.setAttribute('aria-label', `Look from the ${name.toLowerCase()}`); mids.push([b, dir]); }
      b.onclick = () => go(to);
    }
  }
  let was = '';
  return camera => { // turns the cube to match the camera; the page's y axis points down, so that row and column change sign
    const e = camera.matrixWorldInverse.elements, m = [0, 1, 2].flatMap(c => [...[0, 1, 2].map(r => (e[c * 4 + r] * ((r === 1) !== (c === 1) ? -1 : 1)).toFixed(4)), 0]), now = m.join();
    if (now === was) return; was = now; box.style.transform = `matrix3d(${now},0,0,0,1)`;
    for (const [b, d] of mids) b.classList.toggle('on', d[0] * e[2] + d[1] * e[6] + d[2] * e[10] > 0.9999);
  };
}
