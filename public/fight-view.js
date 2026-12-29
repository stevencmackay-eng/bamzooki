// The deathmatch on screen: the ground, the Zooks as the latest snapshots place them, the camera behind your own, and the controls.
// `kit` comes from the builder, as in arena.js.
import * as THREE from 'three';
import { sub, add, MAX_REACH } from './zook.js';
import { TILES, WALLS, WALL, SIDE, KEYS, MARK, RULES, read, skeleton, places, epitaph, describeFight } from './fight.js';
import { COLOURS } from './arena.js';
import { titleOf } from './contest.js';

const $ = id => document.getElementById(id), el = (tag, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
const CODES = { KeyW: 'go', ArrowUp: 'go', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };

export function makeFight({ R, scene, camera, orbit, canvas, floor, shape, material, adopt }) {
  const root = new THREE.Group(); root.visible = false; scene.add(root);
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });
  const TINTS = ['#cfe88a', '#bfe06a', '#d9efa0'], hexGeo = new THREE.CylinderGeometry(SIDE * 0.992, SIDE * 0.95, 1, 6).rotateY(Math.PI / 6).translate(0, -0.5, 0), boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const wallMat = mat('#5a2bb8'), side = mat('#51309a'), markMat = new THREE.MeshBasicMaterial({ color: '#ff3b12', transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), rimMat = markMat.clone(); rimMat.opacity = 0.95;
  const deep = new THREE.Mesh(new THREE.CircleGeometry(24, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#1a0b38', fog: false })); deep.position.y = -9; root.add(deep);
  const crackGeo = (() => { const pts = [], turn = i => i * 1.047 + 0.3; for (let i = 0; i < 6; i++) { let a = turn(i), x = 0, z = 0; for (let r = 1; r <= 5; r++) { a += Math.sin(i * 7 + r * 5) * 0.35; const nx = Math.cos(a) * r * 0.43, nz = Math.sin(a) * r * 0.43; pts.push(x, 0.015, z, nx, 0.015, nz); if (r === 3) pts.push(nx, 0.015, nz, nx + Math.cos(a + 1) * 0.6, 0.015, nz + Math.sin(a + 1) * 0.6); x = nx; z = nz; } } return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); })(), crackMat = new THREE.LineBasicMaterial({ color: '#250e4e' });
  const rockGeo = (() => { const g = new THREE.IcosahedronGeometry(1, 1), P = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const k = 0.94 + 0.1 * Math.sin(v.x * 9 + v.y * 7 + v.z * 5); P.setXYZ(i, v.x * k, v.y * k, v.z * k); } g.computeVertexNormals(); return g; })(), rockMat = mat('#8a7a6a', { flatShading: true });
  const tiles = TILES.map((t, i) => {
    const g = new THREE.Group(), m = new THREE.Mesh(hexGeo, [side, mat(TINTS[(t.q - t.r + 30) % 3]), side]), cracks = new THREE.LineSegments(crackGeo, crackMat); m.receiveShadow = true; cracks.visible = false; g.position.set(t.x, 0, t.z); g.add(m, cracks);
    for (const w of WALLS) if (w.tile === i) { const b = new THREE.Mesh(boxGeo, wallMat); b.scale.set(SIDE, WALL.h, WALL.d); b.position.set(w.x - t.x, WALL.h / 2, w.z - t.z); b.rotation.y = w.turn; b.castShadow = b.receiveShadow = true; g.add(b); }
    root.add(g); return { g, cracks, top: m.material[1], base: new THREE.Color(TINTS[(t.q - t.r + 30) % 3]), fell: null };
  });
  const rocks = new Map(), HOT = new THREE.Color('#ff5a36');
  let now = null; // the fight on screen: { m, me, zooks, snaps, ... }

  // ---------- opening and closing ----------
  // source: { delay: seconds shown behind the newest snapshot, send(keys, clicks) }
  function open(m, me, source) {
    close(); root.visible = true; floor.visible = false; const zooks = m.designs.map((d, i) => {
      adopt(d); const z = skeleton(R, d), host = new THREE.Group(), groups = new Map(z.bodies.map(b => { const g = new THREE.Group(); host.add(g); return [b, g]; })); root.add(host);
      for (const p of d.parts) { const b = z.partBody[p.id], o = new THREE.Mesh(); shape(o, p); o.material = material(p, false); o.castShadow = true; o.position.fromArray(sub(p.a, b.origin)); groups.get(b).add(o); }
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLOURS[i % 8], transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); root.add(ring);
      const at = places(m.designs.length)[i], links = z.joints.map(j => ({ p: groups.get(j.p), q: groups.get(j.q), axis: new THREE.Vector3(...j.axis), from: new THREE.Vector3(...sub(j.at, j.p.origin)), to: new THREE.Vector3(...sub(j.at, j.q.origin)), slide: j.slide }));
      return { host, ring, torso: groups.get(z.root), links, spot: new THREE.Vector3(at.x, 0.6, at.z), heading: at.heading, rest: { pos: [at.x, z.base + z.mid[1], at.z], rot: [0, Math.sin(at.heading / 2), 0, Math.cos(at.heading / 2)], joints: links.map(() => 0) }, health: RULES.health };
    });
    now = { m, me, source, zooks, snaps: [], lead: null, keys: 0, clicks: 0, sent: 0, view: null, zoom: 1, out: new Set(), feed: 0, over: false, free: false };
    for (const t of tiles) { t.fell = null; t.g.visible = true; t.g.position.y = 0; t.cracks.visible = false; t.top.color.copy(t.base); }
    $('stage').hidden = $('tags').hidden = $('board').hidden = false; $('vital').hidden = me < 0; $('watch').hidden = true; $('stage').classList.add('brawl'); $('event').textContent = titleOf({ ...m, event: 'fight' }); $('banner').textContent = 'Last Zook standing wins. Watch for falling rocks and cracked ground.';
    now.tags = m.names.map((n, i) => { const t = el('div', n, 'tag'), bar = el('i', '', 'life'); t.style.borderColor = bar.style.background = COLOURS[i % 8]; t.append(bar); return t; }); $('tags').replaceChildren(...now.tags);
    now.rows = m.names.map((n, i) => { const r = el('p', '', i === me ? 'me' : ''), dot = el('i'); dot.style.background = COLOURS[i % 8]; r.append(dot, el('span', n), el('b', '100')); return r; }); $('board').replaceChildren(...now.rows);
    Object.assign(orbit, { maxDistance: 70 }); orbit.enabled = me < 0; scene.fog.near = 45; scene.fog.far = 90; pose(null); if (me >= 0) chase(1); else overview();
  }
  function close() {
    if (!now) return false;
    for (const z of now.zooks) { z.host.traverse(o => o.geometry?.dispose()); z.host.removeFromParent(); z.ring.geometry.dispose(); z.ring.material.dispose(); z.ring.removeFromParent(); }
    for (const k of rocks.values()) k.g.removeFromParent(); rocks.clear(); now = null; root.visible = false; floor.visible = true; orbit.enabled = true; Object.assign(orbit, { maxDistance: 18 }); scene.fog.near = 11; scene.fog.far = 30;
    $('stage').hidden = $('tags').hidden = $('board').hidden = $('vital').hidden = $('count').hidden = true; $('stage').classList.remove('small', 'brawl'); return true;
  }
  // ---------- snapshots ----------
  function push(buffer) {
    if (!now) return; let s; try { s = read(buffer); } catch { return; } if (s.players.length !== now.zooks.length || s.players.some((p, i) => !p.gone && p.joints.length !== now.zooks[i].links.length)) return;
    const { snaps } = now, last = snaps.at(-1), t = performance.now() / 1000; if (last && s.time <= last.time) { if (s.time > last.time - 0.5) return; snaps.length = 0; now.lead = null; } // a new host picks up a moment earlier
    snaps.push(s); if (snaps.length > 40) snaps.shift(); const lead = s.time - t; now.lead = now.lead === null || Math.abs(lead - now.lead) > 0.4 ? lead : now.lead + (lead - now.lead) * 0.08; if (snaps.length > 1) news(last || s, s);
  }
  function news(a, s) {
    s.players.forEach((p, i) => {
      const z = now.zooks[i], lost = z.health - p.health; z.bruise = (z.bruise || 0) + Math.max(0, lost); z.health = p.health;
      if (p.out !== null && !now.out.has(i)) { now.out.add(i); now.feed = performance.now() + 3500; $('stage').classList.add('small'); $('event').textContent = i === now.me ? 'You’re out!' : ''; $('banner').textContent = epitaph(now.m.names, i, p.by); $('stage').hidden = false; if (i === now.me) { now.free = true; orbit.enabled = true; } }
    });
    if (s.over && !now.over) {
      now.over = true; const left = s.players.flatMap((p, i) => p.out === null ? [i] : []), top = left.length ? left.filter(i => s.players[i].health === Math.max(...left.map(j => s.players[j].health))) : []; now.feed = Infinity; $('stage').hidden = false; $('stage').classList.remove('small');
      $('event').textContent = top.length === 1 ? (top[0] === now.me ? 'You win the deathmatch!' : `${now.m.names[top[0]]} wins the deathmatch!`) : 'Nobody is left standing!'; if (top.length > 1) $('event').textContent = 'A draw at the top!';
      $('banner').textContent = left.length > 1 ? 'Time ran out, so the most health wins.' : 'The last Zook standing.'; if (!left.length) $('banner').textContent = 'The last ones went out together.';
    }
  }
  function result(m) { if (now) m.points.forEach((n, i) => { now.rows[i].lastChild.textContent = `${describeFight(m.results[i])} +${n}`; }); }

  // ---------- drawing ----------
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), turn = new THREE.Quaternion(), v = new THREE.Vector3(), w = new THREE.Vector3(), way = a => Math.atan2(Math.sin(a), Math.cos(a));
  function pose(a, b = a, f = 0) {
    now.zooks.forEach((z, i) => {
      const p = a ? a.players[i] : z.rest, q = b ? b.players[i] : z.rest; z.host.visible = !p.gone; z.ring.visible = !p.gone && !(p.out ?? null); if (p.gone) return; const jump = q.gone || Math.hypot(...sub(p.pos, q.pos)) > 1.5, k = jump ? 0 : f, to = jump ? p : q;
      z.torso.position.fromArray(add(p.pos, sub(to.pos, p.pos), k)); qa.fromArray(p.rot).normalize(); qb.fromArray(to.rot).normalize(); z.torso.quaternion.slerpQuaternions(qa, qb, k); z.spot.copy(z.torso.position); if (a) z.heading = p.heading + way(to.heading - p.heading) * k;
      z.links.forEach((l, j) => {
        let x = p.joints[j]; const y = to.joints[j]; x = l.slide ? (x + (y - x) * k) * MAX_REACH : x * Math.PI + way((y - x) * Math.PI) * k;
        l.q.quaternion.copy(l.p.quaternion); if (!l.slide) l.q.quaternion.multiply(turn.setFromAxisAngle(l.axis, x)); v.copy(l.from); if (l.slide) v.addScaledVector(l.axis, x);
        l.q.position.copy(l.p.position).add(v.applyQuaternion(l.p.quaternion)).sub(w.copy(l.to).applyQuaternion(l.q.quaternion));
      });
      z.ring.position.set(z.spot.x, 0.02, z.spot.z);
    });
  }
  function ground(s, t, dt) {
    tiles.forEach((o, i) => {
      const state = s.tiles[i];
      if (state === 1) { const late = 1 - s.warn[i] / 3.5; o.cracks.visible = true; o.top.color.copy(o.base).lerp(HOT, 0.35 + 0.45 * Math.abs(Math.sin(t * (3 + late * 6)))); o.g.position.y = Math.sin(t * 45 + i) * 0.012 * (0.4 + late); }
      if (state === 2) { o.fell ??= { v: 0 }; o.fell.v += 12 * dt; o.g.position.y -= o.fell.v * dt; o.g.visible = o.g.position.y > -9; }
    });
    const seen = new Set(); for (const k of s.rocks) {
      seen.add(k.id); let o = rocks.get(k.id);
      if (!o) { const g = new THREE.Group(), rock = new THREE.Mesh(rockGeo, rockMat), disc = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), markMat), rim = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 40).rotateX(-Math.PI / 2), rimMat); rock.castShadow = true; g.add(rock, disc, rim); root.add(g); rocks.set(k.id, o = { g, rock, disc, rim, last: new THREE.Vector3(...k.pos) }); }
      const near = k.t > 0, size = k.r * 1.9; o.disc.visible = o.rim.visible = near; if (near) { o.disc.position.set(k.pos[0], 0.03, k.pos[2]); o.rim.position.copy(o.disc.position); o.rim.scale.setScalar(size); o.disc.scale.setScalar(size * Math.max(0.05, 1 - k.t / MARK)); }
      o.rock.visible = k.falling; o.rock.scale.setScalar(k.r); v.fromArray(k.pos); o.rock.position.lerp(v, o.shown ? 0.5 : 1); o.shown = k.falling; w.subVectors(v, o.last); o.last.copy(v); const roll = Math.hypot(w.x, w.z); if (roll > 1e-4) o.rock.quaternion.premultiply(turn.setFromAxisAngle(new THREE.Vector3(w.z / roll, 0, -w.x / roll), roll / k.r));
    }
    for (const [id, o] of rocks) if (!seen.has(id)) { o.g.removeFromParent(); rocks.delete(id); }
  }
  function chase(k) { // behind your own Zook, a little above it
    const z = now.zooks[now.me], far = 5.4 * now.zoom * Math.max(1, 0.9 / camera.aspect); now.view = now.view === null ? z.heading : now.view + way(z.heading - now.view) * Math.min(1, k * 0.6);
    const s = Math.sin(now.view), c = Math.cos(now.view), y = Math.max(-1, z.spot.y); v.set(z.spot.x - s * far, y + far * 0.56, z.spot.z - c * far); w.set(z.spot.x + s * 2.1, y * 0.5 + 0.35, z.spot.z + c * 2.1); camera.position.lerp(v, k); orbit.target.lerp(w, k);
  }
  function overview() { camera.position.set(0, 21, -21); orbit.target.set(0, 0, 0); }
  function label() {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    now.tags.forEach((tag, i) => {
      const z = now.zooks[i], out = now.out.has(i); v.copy(z.spot); v.y += 0.95; v.project(camera); const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H; tag.hidden = out || i === now.me && !now.free || v.z > 1 || x < 0 || x > W || y < ($('stage').hidden ? 40 : 130); const wide = z.wide ||= tag.offsetWidth;
      tag.style.transform = `translate(${Math.round(x - wide / 2)}px, ${Math.round(y - 30)}px)`; tag.lastChild.style.width = z.health + '%';
      if (z.bruise >= 1 && performance.now() > (z.said || 0)) { z.said = performance.now() + 250; const n = el('div', '−' + Math.round(z.bruise), 'hurt'); z.bruise = 0; n.style.left = Math.round(x + 14) + 'px'; n.style.top = Math.round(Math.max(60, y)) + 'px'; if (v.z < 1) { $('tags').append(n); setTimeout(() => n.remove(), 900); } }
      const b = now.rows[i].lastChild; if (!now.told) { const text = out ? 'Out' : String(z.health); if (b.textContent !== text) b.textContent = text; now.rows[i].classList.toggle('gone', out); }
    });
  }
  function frame(dt) {
    if (!now) return; const { snaps } = now, t = performance.now() / 1000; dt = Math.min(dt, 0.1);
    if (now.source.send && (performance.now() - now.sent > 250)) tell();
    if (snaps.length) {
      const at = t + now.lead - now.source.delay; while (snaps.length > 2 && snaps[1].time <= at) snaps.shift();
      const a = snaps[0], b = snaps[1] || a, f = b === a ? 0 : Math.min(1, Math.max(0, (at - a.time) / (b.time - a.time))), s = snaps.at(-1); pose(a, b, f); ground(b, t, dt);
      const c = $('count'), n = Math.ceil(-at); c.hidden = !(at < 0.8 && n <= 3); c.textContent = n > 0 ? n : 'Go!'; if (at > 2.5 && !now.feed) { now.feed = 1; }
      if (now.feed && performance.now() > now.feed) { $('stage').hidden = true; now.feed = Infinity; }
      if (now.me >= 0) { const p = s.players[now.me]; $('health').style.width = p.health + '%'; $('charge').style.width = (1 - p.ready) * 100 + '%'; $('vital').classList.toggle('set', p.ready === 0 && p.out === null); $('vital').hidden = p.out !== null; }
      const left = Math.max(0, Math.ceil(now.limit - s.time)); $('fighttime').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    }
    if (now.free && now.me >= 0) { if (!now.moved) { now.moved = true; now.lift = t; } if (t - now.lift < 1.6) { camera.position.lerp(v.set(camera.position.x * 0.98, 20, camera.position.z * 0.98), 0.03); orbit.target.lerp(w.set(0, 0, 0), 0.04); } }
    else if (now.me >= 0) chase(1 - Math.exp(-dt * 7)); label();
  }
  // ---------- controls ----------
  const playing = () => now && now.me >= 0 && !now.free && !document.querySelector('dialog[open]');
  function tell() { now.sent = performance.now(); now.source.send?.(now.keys, now.clicks); }
  const key = down => e => {
    const k = CODES[e.code]; if (!playing() || e.ctrlKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range') return;
    if (e.code === 'Space') { e.preventDefault(); if (down && !e.repeat) act(); return; }
    if (!k) return; e.preventDefault(); const keys = down ? now.keys | KEYS[k] : now.keys & ~KEYS[k]; if (keys !== now.keys) { now.keys = keys; tell(); }
  };
  function act() { now.clicks = (now.clicks + 1) % 256; tell(); }
  addEventListener('keydown', key(true)); addEventListener('keyup', key(false)); addEventListener('blur', () => { if (now?.keys) { now.keys = 0; tell(); } });
  canvas.addEventListener('pointerdown', e => { if (playing() && e.button === 0) { canvas.focus({ preventScroll: true }); act(); } });
  canvas.addEventListener('wheel', e => { if (playing()) now.zoom = Math.min(2.2, Math.max(0.6, now.zoom * (1 + e.deltaY * 0.001))); }, { passive: true });

  // ---------- running it here ----------
  let worker = null;
  const lab = () => { if (!worker) { worker = new Worker('fight-worker.js', { type: 'module' }); worker.onmessage = ({ data }) => { if (data instanceof ArrayBuffer) { hooks.snapshot?.(data); push(data); } else if (data.trial) hooks.trial?.(data.trial); else if (data.done) hooks.done?.(data.done); }; worker.onerror = () => { worker = null; }; } return worker; };
  let hooks = {};
  const api = {
    open(m, me, source) { open(m, me, source); now.limit = m.limit || RULES.limit; }, close, push, frame, result(m) { result(m); if (now) now.told = true; },
    // how: { snapshot(buffer), done(results) }, told as the fight goes on
    host({ designs, auto, delay }, how) { hooks = how; now.source.delay = 0.04; const snap = now.snaps.at(-1); if (snap) { now.lead = null; } lab().postMessage({ type: 'run', designs, auto, delay, resume: snap || null }); },
    input(i, keys, clicks) { worker?.postMessage({ type: 'input', i, keys, clicks }); }, auto(i, on) { worker?.postMessage({ type: 'auto', i, on }); },
    trial(designs, done) { hooks = { trial: done }; lab().postMessage({ type: 'trial', designs }); },
    halt() { hooks = {}; worker?.postMessage({ type: 'stop' }); }, get showing() { return now; },
  };
  return api;
}
