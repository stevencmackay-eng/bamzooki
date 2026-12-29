// Runs contests away from the main thread, so messages keep flowing while the physics is worked out.
import { parentPort } from 'node:worker_threads';
import R from '@dimforge/rapier3d-compat';
import { record } from './public/contest.js';
const ready = R.init();
parentPort.on('message', async ({ id, event, designs }) => {
  await ready;
  try {
    const r = record(R, event, designs);
    parentPort.postMessage({ id, show: { ...r, frames: Buffer.from(r.frames.buffer).toString('base64') } });
  } catch (e) { parentPort.postMessage({ id, error: String(e) }); }
});
