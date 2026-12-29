// Pictures on parts. No page code here, because the server checks them too.
// A part holds a picture's key, how it fits and its shape (width over height). The design holds the pictures: { key: small JPEG as a data address }.
export const FITS = ['sides', 'front', 'top', 'wrap'];
export const MAX_PICTURES = 8, MAX_CHARS = 40000, MAX_SIDE = 384;
const HEAD = 'data:image/jpeg;base64,';
export const isKey = k => typeof k === 'string' && /^[a-z0-9]{4,16}$/.test(k);

export function keyFor(data) { // the same picture always gets the same key
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < data.length; i++) { const c = data.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b, 33) + c | 0; }
  return (a >>> 0).toString(36).padStart(7, '0') + (b >>> 0).toString(36).padStart(7, '0');
}
// [width, height] of a picture that is safe to show other players, or null. Reads the size from the JPEG itself,
// so a tiny file can't claim to be a huge picture.
export function jpegSize(data) {
  if (typeof data !== 'string' || data.length > MAX_CHARS || !data.startsWith(HEAD) || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.slice(HEAD.length))) return null;
  let s; try { s = atob(data.slice(HEAD.length)); } catch { return null; }
  const at = i => s.charCodeAt(i); if (at(0) !== 0xff || at(1) !== 0xd8) return null;
  for (let i = 2; i + 9 < s.length;) {
    if (at(i) !== 0xff) return null; const m = at(i + 1);
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { const h = at(i + 5) * 256 + at(i + 6), w = at(i + 7) * 256 + at(i + 8); return w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE ? [w, h] : null; }
    const l = at(i + 2) * 256 + at(i + 3); if (m === 0xda || l < 2) return null; i += 2 + l;
  }
  return null;
}
// Pictures by key, for everything on screen: data addresses for your own Zooks, web addresses for other players'.
export const art = new Map();
export const adopt = d => { for (const [k, src] of Object.entries(d?.images || {})) if (!art.get(k)?.startsWith('data:')) art.set(k, src); return d; };
export const bytesOf = data => Uint8Array.from(atob(data.slice(HEAD.length)), c => c.charCodeAt(0));
