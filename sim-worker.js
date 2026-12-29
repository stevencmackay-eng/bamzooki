// Works out contests away from the main thread, for when no player's browser can.
import { parentPort } from 'node:worker_threads';
import R from '@dimforge/rapier3d-compat';
import { record, pack } from './public/contest.js';
const ready = R.init();
parentPort.on('message', async ({ id, event, designs, start }) => {
  try {
    await ready; const { frames, ...heat } = record(R, event, designs, start);
    parentPort.postMessage({ id, heat: { ...heat, data: Buffer.from(await pack({ ...heat, frames })).toString('base64') } });
  } catch (e) { parentPort.postMessage({ id, error: String(e) }); }
});
