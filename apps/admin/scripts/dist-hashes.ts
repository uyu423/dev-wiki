// Proves that a change left the built wiki as it was. From the root of the repository:
//   node apps/admin/scripts/dist-hashes.ts write before.json     after `pnpm build`
//   node apps/admin/scripts/dist-hashes.ts compare before.json   after the change and another `pnpm build`
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const dist = path.join(root, 'dist');
const [command, name = 'before.json'] = process.argv.slice(2);
const record = path.join(root, 'tmp', name);

const hashes = Object.fromEntries(
  fs
    .readdirSync(dist, { recursive: true, encoding: 'utf8' })
    .filter((file) => fs.statSync(path.join(dist, file)).isFile())
    .sort()
    .map((file) => [file, createHash('sha256').update(fs.readFileSync(path.join(dist, file))).digest('hex')]),
);
const count = (files: string[], end: string): number => files.filter((file) => file.endsWith(end)).length;

if (command === 'write') {
  fs.mkdirSync(path.dirname(record), { recursive: true });
  fs.writeFileSync(record, JSON.stringify(hashes));
  console.log(`${Object.keys(hashes).length} files recorded, ${count(Object.keys(hashes), '.html')} of them HTML`);
} else if (command === 'compare') {
  const before = JSON.parse(fs.readFileSync(record, 'utf8')) as Record<string, string>;
  const all = [...new Set([...Object.keys(before), ...Object.keys(hashes)])];
  const changed = all.filter((file) => before[file] !== hashes[file]);
  console.log(`${all.length} files compared, ${count(all, '.html')} of them HTML: ${changed.length} differ, ${count(changed, '.html')} of them HTML`);
  for (const file of changed.slice(0, 40)) console.log(`  ${!(file in before) ? 'new' : !(file in hashes) ? 'gone' : 'changed'}  ${file}`);
  process.exit(changed.length ? 1 : 0);
} else {
  throw new Error('write or compare');
}
