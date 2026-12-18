import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SerialQueue } from '../src/omnifocus/serialQueue.ts';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('runs jobs in submission order, never two at once', async () => {
  const queue = new SerialQueue();
  const events: string[] = [];
  let running = 0;
  let maxRunning = 0;
  const job = (label: string, ms: number) => async () => {
    running++;
    maxRunning = Math.max(maxRunning, running);
    events.push(`start ${label}`);
    await pause(ms);
    events.push(`end ${label}`);
    running--;
    return label;
  };

  const results = await Promise.all([queue.run(job('a', 30)), queue.run(job('b', 1)), queue.run(job('c', 10))]);

  assert.deepEqual(results, ['a', 'b', 'c']);
  assert.equal(maxRunning, 1);
  assert.deepEqual(events, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
});

test('keeps running jobs after one fails, and reports the failure to its caller', async () => {
  const queue = new SerialQueue();
  const failing = queue.run(async () => {
    throw new Error('boom');
  });
  const following = queue.run(async () => 'still running');

  await assert.rejects(failing, /boom/);
  assert.equal(await following, 'still running');
});
