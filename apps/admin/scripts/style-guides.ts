// Brings the style guides of the writing skills into the repository, from one fixed commit of their own repository.
//   pnpm style-guides <commit>                 from GitHub
//   pnpm style-guides <commit> --from <clone>  from a clone on this computer
// Do not edit the copies: the next run replaces them, and a test compares them with their digests.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { GUIDE_FILES, GUIDES_DIR, type GuideSource } from '../server/ai/guides.ts';

const REPOSITORY = 'uyu423/yowu-claude-marketplace';
const FOLDER = 'plugins/yowu-write-plugin';

const { values, positionals } = parseArgs({ options: { from: { type: 'string' } }, allowPositionals: true });
const [commit = ''] = positionals;
if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('Name the full commit: pnpm style-guides <40 characters> [--from <clone>]');

async function read(file: string): Promise<string> {
  const name = `${FOLDER}/${file}`;
  if (values.from) return execFileSync('git', ['-C', values.from, 'show', `${commit}:${name}`], { encoding: 'utf8' });
  const response = await fetch(`https://raw.githubusercontent.com/${REPOSITORY}/${commit}/${name}`);
  if (!response.ok) throw new Error(`${name}: GitHub answers ${response.status}`);
  return response.text();
}

// All of them first, so that a failure leaves the old ones complete.
const files = await Promise.all(Object.values(GUIDE_FILES).map(async (file) => [file, await read(file)] as const));
const source: GuideSource = { repository: `https://github.com/${REPOSITORY}`, folder: FOLDER, commit, sha256: {} };
fs.rmSync(GUIDES_DIR, { recursive: true, force: true });
for (const [file, text] of files) {
  const target = path.join(GUIDES_DIR, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  source.sha256[file] = createHash('sha256').update(text).digest('hex');
}
fs.writeFileSync(path.join(GUIDES_DIR, 'source.json'), `${JSON.stringify(source, null, 2)}\n`);
console.log(`${files.length} guides from ${commit.slice(0, 7)}`);
