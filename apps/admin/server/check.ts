// Starts the thread that writes and checks posts.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { CheckInput, CheckOutput } from './check-worker.ts';
import { ApiError } from './errors.ts';
import { Queue } from './limits.ts';

const TIME = 60_000;
const key = randomBytes(32).toString('hex');
// `.ts` while developing, `.js` in the build
const file = new URL(`./check-worker${import.meta.url.slice(import.meta.url.lastIndexOf('.'))}`, import.meta.url);
const queue = new Queue(5);

export const check = (input: Omit<CheckInput, 'key' | 'root'>): Promise<CheckOutput> =>
  queue.run(
    () =>
      new Promise((resolve, reject) => {
        // Made and removed out here, because a thread that is stopped cleans nothing up.
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-admin-'));
        // Without the environment: the secrets of the server are none of its business.
        const worker = new Worker(file, { workerData: { ...input, key, root }, env: { TMPDIR: os.tmpdir() }, resourceLimits: { maxOldGenerationSizeMb: 384 } });
        const timer = setTimeout(() => {
          void worker.terminate();
          reject(new ApiError('busy'));
        }, TIME);
        worker.once('message', resolve);
        worker.once('error', reject);
        worker.once('exit', () => {
          clearTimeout(timer);
          fs.rmSync(root, { recursive: true, force: true });
          // Has no effect after an answer
          reject(new Error('the check ended without an answer'));
        });
      }),
  );
