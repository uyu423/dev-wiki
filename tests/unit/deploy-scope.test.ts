import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

const SCRIPT = path.resolve('.github/scripts/deploy-scope.sh');

describe('deploy scope', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-scope-'));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
  const commit = (change: () => void): string => {
    change();
    git('add', '-A');
    git('commit', '-qm', 'x');
    return git('rev-parse', 'HEAD');
  };
  const write = (file: string, text = 'x') => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const needsApproval = (base: string, head: string): boolean => {
    const answer = execFileSync('bash', [SCRIPT, base, head], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
    assert.match(answer, /^(true|false)$/);
    return answer === 'true';
  };
  git('init', '-q');
  const first = commit(() => {
    write('src/content/posts/ko/dev/old.md');
    write('src/app.ts');
  });
  const from = (change: () => void): boolean => {
    git('checkout', '-q', '--detach', first);
    return needsApproval(first, commit(change));
  };

  it('lets posts and pictures out, also new, removed and with Korean names', () => {
    assert.equal(from(() => write('src/content/posts/ko/dev/한글 이름.md')), false);
    assert.equal(from(() => fs.rmSync(path.join(dir, 'src/content/posts/ko/dev/old.md'))), false);
    assert.equal(from(() => write('public/files/a.webp')), false);
    assert.equal(from(() => write('src/data/image-sizes.json', '{}')), false);
    assert.equal(needsApproval(first, first), false);
  });
  it('holds everything else back', () => {
    for (const file of ['src/app.ts', '.github/workflows/deploy.yml', '.github/scripts/deploy-scope.sh', 'package.json', 'apps/admin/src/a.ts', 'public/files/a.svg', 'public/files/a/b.webp', 'public/a.webp', 'src/content/posts/ko/a.ts', 'src/content/posts/a.md.js', 'x/src/content/posts/ko/a.md']) {
      assert.equal(from(() => write(file, 'new')), true, file);
    }
    assert.equal(from(() => fs.renameSync(path.join(dir, 'src/app.ts'), path.join(dir, 'src/content/posts/ko/app.md'))), true, 'moved from the code');
    assert.equal(from(() => (write('src/content/posts/ko/b.md'), write('src/app.ts', 'new'))), true, 'a post together with code');
  });
  it('holds links and programs back', () => {
    assert.equal(from(() => fs.symlinkSync('/proc/self/environ', path.join(dir, 'src/content/posts/ko/link.md'))), true);
    assert.equal(
      from(() => {
        write('src/content/posts/ko/run.md');
        fs.chmodSync(path.join(dir, 'src/content/posts/ko/run.md'), 0o755);
      }),
      true,
    );
  });
  it('still sees a change that waits for its approval behind a later post', () => {
    git('checkout', '-q', '--detach', first);
    commit(() => write('src/app.ts', 'waiting'));
    assert.equal(needsApproval(first, commit(() => write('src/content/posts/ko/later.md'))), true);
  });
  it('asks when there is nothing to compare with', () => {
    assert.equal(needsApproval('', first), true);
    git('checkout', '-q', '--orphan', 'other');
    assert.equal(needsApproval(first, commit(() => write('src/content/posts/ko/a.md'))), true);
  });
});
