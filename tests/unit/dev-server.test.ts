import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { devHome } from '../../scripts/dev-home.ts';

it('knows the home address with a slash', () => {
  assert.equal(devHome('/dev-wiki/', '/dev-wiki'), '/dev-wiki');
  assert.equal(devHome('/dev-wiki/?a=1', '/dev-wiki'), '/dev-wiki?a=1');
  assert.equal(devHome('/dev-wiki/ko/', '/dev-wiki'), undefined);
  assert.equal(devHome('/', ''), undefined);
});

it('the dev server answers at the address that the links to the home page use', { timeout: 60_000 }, async () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-dev-'));
  // In a process of its own, and next to a dev server that may be open already
  const program = `
    import { dev } from 'astro';
    const server = await dev({ root: ${JSON.stringify(root)}, logLevel: 'silent', server: { port: 0, host: '127.0.0.1' } });
    const home = 'http://127.0.0.1:' + server.address.port + '/dev-wiki';
    const answers = [];
    for (const address of ['', '/', '/?a=1', '/en', '/nothing-here']) answers.push((await fetch(home + address)).status);
    console.log(JSON.stringify(answers));
    process.exit(0);`;
  try {
    const child = spawn(process.execPath, ['--input-type=module', '-e', program], {
      cwd: root,
      env: { ...process.env, SITE_URL: '', CACHE_DIR: cache, POSTS_DIR: path.join(root, 'tests/fixtures/posts') },
    });
    let out = '';
    let errors = '';
    child.stdout.on('data', (data) => (out += data));
    child.stderr.on('data', (data) => (errors += data));
    await new Promise((resolve) => child.on('close', resolve));
    assert.equal(out.trim().split('\n').at(-1), '[200,200,200,200,404]', errors);
  } finally {
    fs.rmSync(cache, { recursive: true, force: true });
  }
});
