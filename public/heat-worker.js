// Works out one heat of a match in a player's browser, so the small free server doesn't have to.
import R from '/lib/rapier/rapier.es.js';
import { record, pack } from './contest.js';
const ready = R.init();
onmessage = async ({ data: { id, event, designs, start } }) => {
  await ready; const { frames, ...heat } = record(R, event, designs, start), data = await pack({ ...heat, frames });
  const head = new TextEncoder().encode(JSON.stringify(heat)), size = new Uint8Array(4); new DataView(size.buffer).setUint32(0, head.length);
  await fetch('/work/' + id, { method: 'POST', body: new Blob([size, head, data]) });
};
