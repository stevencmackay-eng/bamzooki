// Zooks saved in this browser. The code box in My Zooks moves one to another computer.
import { clean } from './edit.js';
const KEY = 'zooks', DRAFT = 'zook-draft';
const read = (k, or) => { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
export const draft = { get: () => clean(read(DRAFT, null)), set: d => write(DRAFT, d) };
export const name = { get: () => String(read('zook-player', '')), set: n => write('zook-player', n) };
export const plan = { get: () => read('zook-plan', null), set: p => write('zook-plan', p) }; // the match setup this player last used as host
export const newId = () => 'z' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const save = (id, design) => write(KEY, { ...read(KEY, {}), [id]: { design, saved: Date.now() } });
export const list = () => Object.entries(read(KEY, {})).map(([id, r]) => ({ id, design: clean(r?.design), saved: +r?.saved || 0 })).filter(r => r.design).sort((a, b) => b.saved - a.saved);
export const drop = id => { const rows = read(KEY, {}); delete rows[id]; write(KEY, rows); };
