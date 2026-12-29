// The arena: scenery for each contest, the Zooks in it, and playing back a match. Practice runs use the same scenery.
// `kit` comes from the builder: { R, scene, camera, orbit, canvas, floor, shape(mesh, part), material(part, selected), adopt(design) }.
import * as THREE from 'three';
import { sub } from './zook.js';
import { Contest, EVENTS, MIDDLE, HURDLE, BLOCK, LANE, FPS, MARKS, describe, sumoRing, unpack, visible } from './contest.js';

export const COLOURS = ['#ff5a36', '#19a7a0', '#ffb300', '#5a2bb8', '#ff6fb1', '#2467e8', '#6aa800', '#8a5a34']; // one for each player
const $ = id => document.getElementById(id), up = new THREE.Vector3(0, 1, 0);

export function makeArena({ R, scene, camera, orbit, canvas, floor, shape, material, adopt = () => {} }) {
  const root = new THREE.Group(); scene.add(root);
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o }), cache = new Map();
  const flat = (c, opacity = 1, layer = 1) => { const k = [c, opacity, layer].join(); if (!cache.has(k)) cache.set(k, mat(c, { transparent: opacity < 1, opacity, polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer, side: THREE.DoubleSide })); return cache.get(k); };
  const wood = mat('#ff8a1f'), hurdle = mat('#ff5a36'), boxGeo = new THREE.BoxGeometry(1, 1, 1);
  let heats = [], showing = null, view = 'all', free = false; const at = { span: 6 };

  // ---------- scenery ----------
  const own = (geo, m, host = root) => { const o = new THREE.Mesh(geo, m); o.userData.own = true; o.receiveShadow = true; host.add(o); return o; };
  const ring = (r1, r2, m, y, from = 0, size = Math.PI * 2, host = root) => { const o = own(new THREE.RingGeometry(r1, r2, Math.max(8, Math.round(size * 20)), 1, from, size), m, host); o.rotation.x = -Math.PI / 2; o.position.y = y; return o; };
  const box = (w, h, l, x, y, z, m, host) => { const o = new THREE.Mesh(boxGeo, m); o.scale.set(w, h, l); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; host.add(o); return o; };
  function chequers(r, width) { // the line around the middle, two rows of squares
    const n = Math.round(r * 2 * Math.PI / (width / 2) / 2) * 2, step = Math.PI * 2 / n, half = width / 2; ring(r, r + width, flat('#ffffff', 1, 3), 0.008);
    const pos = []; for (let j = 0; j < 2; j++) for (let i = j; i < n; i += 2) { const p = (q, a) => [Math.cos(a) * q, 0, Math.sin(a) * q], a = i * step, b = a + step, lo = r + j * half, hi = lo + half; pos.push(...p(lo, a), ...p(lo, b), ...p(hi, b), ...p(lo, a), ...p(hi, b), ...p(hi, a)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); own(g, flat('#250e4e', 1, 4)).position.y = 0.01;
  }
  function actors(contest, host) { // a 3D group for every visible body, in the order recordings use
    const groups = new Map(visible(contest).map(rb => { const g = new THREE.Group(); host.add(g); return [rb, g]; }));
    for (const p of contest.players) {
      adopt(p.zook.design);
      for (const q of p.zook.design.parts) { const b = p.zook.partBody[q.id], m = new THREE.Mesh(); shape(m, q); m.userData.own = true; m.material = material(q, false); m.castShadow = true; m.position.fromArray(sub(q.a, b.origin)); groups.get(b.rb).add(m); }
      if (p.block) box(BLOCK.w, BLOCK.h, BLOCK.l, 0, 0, 0, wood, groups.get(p.block));
    }
    return [...groups].map(([rb, g]) => ({ rb, g }));
  }
  // Sets everything out. `who` lists which Zooks are in each heat; a practice run has one heat, whose lane starts at 0,0.
  function stage(event, designs, who = [designs.map((_, i) => i)], practice = false) {
    clear(); const { length, hurdles } = EVENTS[event], n = who.length;
    if (length) {
      const far = length + MIDDLE, wedge = Math.min(Math.PI * 2 / n, Math.PI / 3); root.position.set(0, 0, practice ? far : 0);
      ring(0, MIDDLE, flat('#b9f227'), 0.004); chequers(MIDDLE, 0.5); for (let r = MIDDLE + 2; r < far - 0.5; r += 2) ring(r - 0.015, r + 0.015, flat('#5a2bb8', 0.5, 2), 0.006);
      who.forEach(([i], k) => {
        const turn = k * Math.PI * 2 / n, a = turn + Math.PI / 2 - wedge / 2, c = COLOURS[i % 8], lane = new THREE.Group(); lane.rotation.y = turn; lane.position.set(-Math.sin(turn) * far, 0, -Math.cos(turn) * far); root.add(lane);
        ring(MIDDLE + 0.5, far, flat(c, 0.16), 0.004, a, wedge); ring(far - 0.09, far + 0.09, flat(c, 1, 3), 0.008, a, wedge);
        for (const side of [-1, 1]) { const o = own(new THREE.PlaneGeometry(0.08, length - 0.5), flat('#5a2bb8', 1, 3)), t = turn + side * wedge / 2, m = MIDDLE + 0.5 + (length - 0.5) / 2; o.rotation.set(-Math.PI / 2, t, 0, 'YXZ'); o.position.set(-Math.sin(t) * m, 0.007, -Math.cos(t) * m); }
        for (const z of hurdles || []) box(HURDLE.width, HURDLE.height, HURDLE.depth, 0, HURDLE.height / 2, z, hurdle, lane);
        const contest = new Contest(R, event, [designs[i]]); heats.push({ who: [i], contest, host: lane, turn, actors: actors(contest, lane) });
      });
      at.extent = far;
    } else if (EVENTS[event].block) { // lanes side by side, the first player on the left as seen from behind, with a line every metre
      const long = 12, wide = LANE; root.position.set(0, 0, practice ? 0 : -4);
      who.forEach(([i], k) => {
        const c = COLOURS[i % 8], host = new THREE.Group(); host.position.x = ((n - 1) / 2 - k) * wide; root.add(host);
        const strip = (w, l, x, z, m, y) => { const o = own(new THREE.PlaneGeometry(w, l), m, host); o.rotation.x = -Math.PI / 2; o.position.set(x, y, z); };
        strip(wide, long, 0, long / 2, flat(c, 0.16), 0.004); for (const s of [-1, 1]) strip(0.08, long, s * wide / 2, long / 2, flat('#5a2bb8', 1, 3), 0.007);
        for (let z = 1; z <= long; z++) strip(wide, z % 5 ? 0.025 : 0.08, 0, z, flat('#5a2bb8', z % 5 ? 0.5 : 1, 2), 0.006); strip(wide, 0.18, 0, EVENTS[event].block, flat(c, 1, 3), 0.008);
        const contest = new Contest(R, event, [designs[i]]); heats.push({ who: [i], contest, host, turn: 0, actors: actors(contest, host) });
      });
      at.extent = Math.max(4, n * wide / 2);
    } else if (EVENTS[event].pull) { // lanes side by side, each with a line either side of the middle
      root.position.set(0, 0, 0); const pull = EVENTS[event].pull, set = who.map(w => new Contest(R, event, w.map(i => designs[i]))), across = n > 2 && n % 2 === 0 ? 2 : 1, rows = Math.ceil(n / across);
      const long = Math.max(...set.map(c => Math.max(...c.players.map(p => Math.abs(p.zook.position().z))))) + pull + 1.5, wide = 3.6;
      who.forEach((w, k) => {
        const contest = set[k], host = new THREE.Group(); host.position.set(((across - 1) / 2 - k % across) * (long * 2 + 1), 0, ((rows - 1) / 2 - Math.floor(k / across)) * (wide + 0.6)); host.rotation.y = practice ? 0 : Math.PI / 2; root.add(host);
        const strip = (l, z, m, y) => { const o = own(new THREE.PlaneGeometry(wide, l), m, host); o.rotation.x = -Math.PI / 2; o.position.set(0, y, z); };
        w.forEach((i, j) => { const s = j ? -1 : 1, c = COLOURS[i % 8]; strip(long, s * long / 2, flat(c, 0.16), 0.004); strip(0.16, s * pull, flat(c, 1, 3), 0.008); }); strip(0.06, 0, flat('#5a2bb8', 1, 3), 0.008);
        const rope = own(ropeGeo.clone(), ropeMat, host), flag = own(flagGeo.clone(), flagMat, host); rope.castShadow = flag.castShadow = true;
        heats.push({ who: w, contest, host, radius: long, turn: 0, actors: actors(contest, host), rope, flag });
      });
      at.extent = Math.max(across * (long + 0.5), rows * (wide + 0.6) / 2 + 1); tie();
    } else {
      root.position.set(0, 0, 0); const rings = who.map(w => sumoRing(w.map(i => designs[i]))), gap = Math.max(...rings.map(r => r.radius)) * 2 + 1.6, across = n === 1 ? 1 : n === 3 ? 3 : 2, rows = Math.ceil(n / across);
      who.forEach((w, k) => {
        const host = new THREE.Group(), r = rings[k].radius; host.position.set(((across - 1) / 2 - k % across) * gap, 0, ((rows - 1) / 2 - Math.floor(k / across)) * gap); host.rotation.y = practice ? 0 : Math.PI / 2; root.add(host);
        ring(0, r, flat('#fff6d8'), 0.004, 0, Math.PI * 2, host); ring(r, r + 0.14, flat('#5a2bb8', 1, 2), 0.006, 0, Math.PI * 2, host);
        w.forEach((i, j) => ring(r + 0.14, r + 0.34, flat(COLOURS[i % 8], 1, 2), 0.006, j ? Math.PI : 0, Math.PI, host));
        const contest = new Contest(R, event, w.map(i => designs[i])); heats.push({ who: w, contest, host, radius: r, turn: 0, actors: actors(contest, host) });
      });
      at.extent = n === 1 ? rings[0].radius : Math.hypot(across, rows) * gap / 2.5;
    }
    floor.position.y = 0; root.updateMatrixWorld(true); return heats[0].contest;
  }
  function clear() { root.traverse(o => { if (o.userData.own) o.geometry.dispose(); }); root.clear(); for (const h of heats) h.contest.free(); heats = []; at.span = 6; }
  const ropeGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 8), flagGeo = new THREE.SphereGeometry(0.15, 16, 12), ropeMat = mat('#c79a5b'), flagMat = mat('#ff2a1a');
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), e3 = new THREE.Vector3();
  function tie() { // stretches each rope between the two Zooks, from wherever their bodies are drawn
    for (const h of heats) if (h.rope) {
      const [a, b] = h.contest.players.map((p, j) => { const { g } = h.actors.find(q => q.rb === p.zook.torso); return (j ? e2 : e1).set(...h.contest.rope.hooks[j]).applyQuaternion(g.quaternion).add(g.position); });
      h.flag.position.addVectors(a, b).multiplyScalar(0.5); h.rope.position.copy(h.flag.position); h.rope.scale.y = a.distanceTo(b); h.rope.quaternion.setFromUnitVectors(up, e3.subVectors(a, b).normalize());
    }
  }
  const follow = () => { for (const h of heats) for (const { g, rb } of h.actors) { g.position.copy(rb.translation()); g.quaternion.copy(rb.rotation()); } tie(); };

  // ---------- watching a match ----------
  const tags = $('tags'), board = $('board'), el = (tag, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
  async function show(m, me, clock) {
    const mine = {}; show.latest = mine; const data = await Promise.all(m.heats.map(h => unpack(Uint8Array.from(atob(h.data), c => c.charCodeAt(0)), h.bodies).catch(() => null)));
    if (show.latest !== mine) return; stage(m.event, m.designs, m.heats.map(h => h.who));
    heats.forEach((h, k) => { const d = data[k]; Object.assign(h, { marks: m.heats[k].marks, time: m.heats[k].time, data: d && m.heats[k].bodies === h.actors.length ? d : null }); if (h.data) h.last = h.data.length / 7 / h.actors.length - 1; });
    showing = { ...m, me, clock }; document.body.classList.add('show'); $('stage').hidden = tags.hidden = board.hidden = false; $('watch').hidden = m.names.length < 2 || me < 0;
    $('event').textContent = EVENTS[m.event].name; $('banner').textContent = EVENTS[m.event].rule;
    showing.tags = m.names.map((n, i) => { const t = el('div', n, 'tag'); t.style.borderColor = COLOURS[i % 8]; return t; }); tags.replaceChildren(...showing.tags);
    showing.rows = m.names.map((n, i) => { const r = el('p', '', i === me ? 'me' : ''), dot = el('i'); dot.style.background = COLOURS[i % 8]; r.append(dot, el('span', n), el('b')); return r; });
    Object.assign(orbit, { maxDistance: 70 }); scene.fog.near = 45; scene.fog.far = 75; at.reach = at.extent + 1.6; watch(EVENTS[m.event].pairs || me < 0 ? 'all' : view, true); order(m.names.map((_, i) => i));
  }
  const order = list => { const key = list.join(); if (showing.order !== key) { showing.order = key; board.replaceChildren(...list.map(i => showing.rows[i])); } };
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v = new THREE.Vector3(), spot = [];
  function play() {
    const s = showing, t = s.clock(), names = s.names, sumo = !!EVENTS[s.event].pairs; let reach = 0;
    for (const h of heats) {
      const D = h.data, w = h.actors.length; if (D) {
        const k = Math.min(Math.max(t, 0) * FPS, h.last), i = Math.min(Math.floor(k), Math.max(h.last - 1, 0)), f = k - i;
        h.actors.forEach(({ g }, j) => {
          const a = (i * w + j) * 7, b = (Math.min(i + 1, h.last) * w + j) * 7, mix = q => (D[a + q] + (D[b + q] - D[a + q]) * f) / 1000;
          g.position.set(mix(0), mix(1), mix(2)); qa.set(D[a + 3], D[a + 4], D[a + 5], D[a + 6]).normalize(); qb.set(D[b + 3], D[b + 4], D[b + 5], D[b + 6]).normalize(); g.quaternion.slerpQuaternions(qa, qb, f);
        });
      } else if (!h.still) { h.still = true; for (const { g, rb } of h.actors) { g.position.copy(rb.translation()); g.quaternion.copy(rb.rotation()); } }
      h.host.updateMatrixWorld(true); let first = 0;
      h.contest.players.forEach((p, j) => { const q = spot[h.who[j]] ??= new THREE.Vector3(); h.actors[first].g.getWorldPosition(q); reach = Math.max(reach, Math.hypot(q.x, q.z)); first += p.zook.bodies.filter(b => !b.socket).length + (p.block ? 1 : 0); });
    }
    tie(); const end = t > s.time + 0.4, c = $('count'), n = Math.ceil(-t); c.hidden = !(t < 0.8 && n <= 3); c.textContent = n > 0 ? n : 'Go!';
    if (end && !s.told) { s.told = true; $('banner').textContent = verdict(s); }
    // The table on the left: who is ahead right now, then the points.
    const gap = [], shut = [], lead = [];
    for (const h of heats) if (h.rope) { h.who.forEach((i, j) => { lead[i] = h.flag.position.z * (j ? -1 : 1); }); }
    for (const h of heats) h.who.forEach(i => { const r = s.results[i]; shut[i] = end || t >= h.time; gap[i] = shut[i] ? (EVENTS[s.event].block ? -r.dist : r.time && !sumo ? r.time - 1e6 : r.gap) : (h.marks[Math.min(Math.floor(Math.max(0, t) * MARKS), h.marks.length - 1)] ?? 0) / 100 * (EVENTS[s.event].block ? -1 : 1); });
    names.forEach((_, i) => { const text = shut[i] ? describe(s.event, s.results[i]) + (end && s.points[i] ? ` +${s.points[i]}` : '') : EVENTS[s.event].pull ? (lead[i] >= 0.05 ? `${lead[i].toFixed(1)} m ahead` : '') : sumo ? '' : EVENTS[s.event].block ? `${(-gap[i]).toFixed(1)} m` : `${gap[i].toFixed(1)} m to go`, b = s.rows[i].lastChild; if (b.textContent !== text) b.textContent = text; });
    order(sumo ? heats.flatMap(h => h.who) : names.map((_, i) => i).sort((a, b) => gap[a] - gap[b] || a - b));
    aim(sumo || EVENTS[s.event].block ? at.extent : reach); label(); return showing;
  }
  function verdict(s) {
    const top = Math.max(...s.points), won = s.names.filter((_, i) => s.points[i] === top && top > 0);
    if (!won.length) return 'Nothing between them. No points this time.';
    if (EVENTS[s.event].pairs) return won.length === 1 ? `${won[0]} wins the ${EVENTS[s.event].name.toLowerCase()}!` : `${EVENTS[s.event].name} wins for ${won.slice(0, -1).join(', ')} and ${won.at(-1)}.`;
    return won.length === 1 ? `${won[0]} wins the ${EVENTS[s.event].name.toLowerCase()}!` : `${won.slice(0, -1).join(', ')} and ${won.at(-1)} share first place.`;
  }
  function label() { // names above the Zooks, moved apart where they would cover each other
    const W = canvas.clientWidth, H = canvas.clientHeight, put = [];
    showing.tags.forEach((tag, i) => { v.copy(spot[i]); v.y += 0.85; v.project(camera); const w = tag.offsetWidth || 60; put.push({ tag, w, x: Math.max(6, Math.min(W - w - 6, (v.x + 1) / 2 * W - w / 2)), y: (1 - v.y) / 2 * H - 30, off: v.z > 1 }); });
    put.sort((a, b) => b.y - a.y).forEach((p, i) => { for (let again = true, n = 0; again && n < 9; n++) { again = false; for (const q of put.slice(0, i)) if (!q.off && Math.abs(p.y - q.y) < 32 && p.x < q.x + q.w + 4 && q.x < p.x + p.w + 4) { p.y = q.y - 32; again = true; } } p.tag.style.visibility = p.off ? 'hidden' : ''; p.tag.style.transform = `translate(${p.x}px, ${Math.max(104, Math.min(H - 40, p.y))}px)`; });
  }

  // ---------- the match camera ----------
  // It sees everyone from behind your own Zook and moves in as they get closer, or it stays with your Zook. Dragging takes it over.
  const to = new THREE.Vector3(), look = new THREE.Vector3(), way = new THREE.Vector3();
  orbit.addEventListener('start', () => { if (showing && !free) { free = true; press(); } });
  const press = () => { for (const b of $('watch').children) b.setAttribute('aria-pressed', !free && b.dataset.w === at.mode); };
  function watch(mode, quick = false) { if (!quick) view = mode; at.mode = mode; free = false; at.jump = quick; press(); }
  for (const b of $('watch').children) b.onclick = () => watch(b.dataset.w);
  function aim(reach) {
    const { me } = showing, h = heats.find(q => q.who.includes(me)), sumo = !!EVENTS[showing.event].pairs, lanes = !!EVENTS[showing.event].block, turn = h?.turn || 0; way.set(0, 0, 1).applyAxisAngle(up, turn);
    at.reach += (Math.max(reach + 1.6, sumo || lanes ? 0 : MIDDLE + 1.5) - at.reach) * 0.04; at.span = at.mode === 'me' ? 7 : at.reach;
    if (free) return; const v2 = Math.tan(camera.fov * Math.PI / 360), h2 = v2 * camera.aspect;
    if (at.mode === 'me' && h && !sumo) { look.copy(spot[me]).setY(0.4).addScaledVector(way, 1.2); to.copy(spot[me]).setY(2.6).addScaledVector(way, -4.4 * Math.max(1, 0.9 / camera.aspect)); }
    else {
      const r = at.mode === 'me' && h ? h.radius + 0.5 : at.reach, tilt = 0.72; if (at.mode === 'me' && h) look.copy(h.host.position); else look.set(0, 0, lanes ? spot.slice(0, showing.names.length).reduce((z, q) => z + q.z, 0) / showing.names.length + 0.5 : 0);
      const d = r * Math.cos(tilt) * 0.55 + Math.max(r / h2, r * Math.sin(tilt) * 1.25 / v2); to.copy(look).addScaledVector(way, -Math.cos(tilt) * d).setY(Math.sin(tilt) * d); look.addScaledVector(way, -r * 0.08);
    }
    const k = at.jump ? 1 : 0.07; at.jump = false; camera.position.lerp(to, k); orbit.target.lerp(look, k);
  }

  function endShow() {
    show.latest = null; if (!showing) return false; showing = null; clear(); $('stage').hidden = $('count').hidden = tags.hidden = board.hidden = $('watch').hidden = true;
    Object.assign(orbit, { maxDistance: 18 }); scene.fog.near = 11; scene.fog.far = 30; return true;
  }
  return { stage, clear, follow, show, play, endShow, at, get showing() { return showing; }, get heats() { return heats; } };
}
