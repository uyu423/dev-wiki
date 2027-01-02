// Starts the server: `pnpm server` while developing, `node server/main.js` in the container.
import fs from 'node:fs';
import path from 'node:path';
import { createModel, guidesFor } from './ai/index.ts';
import { App } from './app.ts';
import { readConfig } from './config.ts';
import { consoleLog, describeError } from './log.ts';

const fail = (message: string): never => {
  console.error(`error: ${message}`);
  process.exit(1);
};
process.on('uncaughtException', (error) => {
  consoleLog({ event: 'error', error: describeError(error) });
  process.exit(1);
});
process.on('unhandledRejection', (error) => consoleLog({ event: 'error', error: describeError(error) }));

const config = ((): ReturnType<typeof readConfig> => {
  try {
    return readConfig(process.env);
  } catch (error) {
    // The message names settings, never their values.
    return fail((error as Error).message);
  }
})();
const model = config.model && createModel(config.model);
// Nothing that starts later needs them.
for (const name of ['GITHUB_CLIENT_SECRET', 'GITHUB_CLIENT_SECRET_FILE', 'BASALT_API_KEY']) delete process.env[name];

// Beside this file's folder, in the repository as well as in the container
const dist = path.resolve(import.meta.dirname, '../dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) fail('dist/index.html is missing. Fix: run `pnpm build` first');
try {
  // Read now and kept: a file that is missing shows here, not in the middle of a draft.
  if (model) for (const kind of ['wiki', 'blog'] as const) guidesFor(kind);
} catch {
  fail('the guides for writing are missing. Fix: run `pnpm build:server`, which puts them beside the server');
}
const app = new App({ config, dist, ...(model && { model }) });
await app.listen();
consoleLog({ event: 'start' });

let isStopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (isStopping) return;
    isStopping = true;
    setTimeout(() => process.exit(0), 8000).unref();
    void app.close().then(() => {
      consoleLog({ event: 'stop' });
      process.exit(0);
    });
  });
}
