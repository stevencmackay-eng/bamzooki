// Pictures players put on their parts. Each is sent once, kept only while its match lasts, and served by address,
// so the designs that go to every player stay small.
import { bytesOf, isKey, jpegSize, keyFor, MAX_PICTURES } from './public/pictures.js';
import { pictureKeys } from './public/edit.js';

const ROOM = 60e6; // most characters of picture held at once, over all matches
export function pictureStore(rooms) {
  const players = function* () { for (const r of rooms.values()) yield* r.players; };
  const held = () => { let n = 0; for (const p of players()) for (const d of p.pictures?.values() || []) n += d.length; return n; };
  return {
    // A player sends a picture. Its key has to match its content, so nobody can swap someone else's.
    add(p, key, data) {
      if (!isKey(key) || !jpegSize(data) || keyFor(data) !== key) return;
      p.pictures ??= new Map(); if (p.pictures.has(key) || p.pictures.size >= MAX_PICTURES * 2 || held() + data.length > ROOM) return;
      p.pictures.set(key, data);
    },
    // Forgets the ones a player's design no longer uses.
    prune(p) { const used = new Set(p.design ? pictureKeys(p.design) : []); for (const k of p.pictures?.keys() || []) if (!used.has(k)) p.pictures.delete(k); },
    // The design with its pictures: as addresses for everyone in a match, or whole for the player who made it.
    pack(p, design, whole = false) {
      const images = Object.fromEntries((design ? pictureKeys(design) : []).filter(k => p.pictures?.has(k)).map(k => [k, whole ? p.pictures.get(k) : `/picture/${k}.jpg`]));
      return Object.keys(images).length ? { ...design, images } : design;
    },
    // The bytes behind an address, or null.
    read(url) { const k = /^\/picture\/([a-z0-9]+)\.jpg$/.exec(url)?.[1]; if (k) for (const p of players()) if (p.pictures?.has(k)) return bytesOf(p.pictures.get(k)); return null; },
  };
}
