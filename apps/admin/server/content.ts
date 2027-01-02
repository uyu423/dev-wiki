// The files of the wiki at a commit. What a commit and a blob hold never changes, so each is asked for once.
import { createHash } from 'node:crypto';
import { LANGS, type Lang } from '../../../src/i18n/langs.ts';
import { parsePost, type PostFile } from '../../../scripts/authoring/repo.ts';
import type { ListedPost, PostBrief, PostList } from './api.ts';
import { REPOSITORY } from './config.ts';
import { GitHubError, type GitHub } from './github.ts';
import { Recent } from './limits.ts';
import { POSTS, postOf } from './paths.ts';

export const REPO = `/repos/${REPOSITORY.owner}/${REPOSITORY.name}`;
/** Posts in one question. All 376 need 7 questions. */
const BATCH = 60;
const PARALLEL = 4;

export interface Entry {
  sha: string;
  mode: string;
  size: number;
}
export interface Snapshot {
  commit: string;
  tree: string;
  /** Posts and public files by repository path */
  files: Map<string, Entry>;
  savedAt: string;
}

export const blobSha = (data: Buffer): string => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
export const isCommit = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);

export class Content {
  readonly #snapshots = new Recent<string, Snapshot>(40);
  readonly #blobs = new Recent<string, string>(3000);
  readonly #briefs = new Recent<string, PostBrief>(3000);
  #parsed: { commit: string; posts: PostFile[] } | undefined;

  async main(github: GitHub): Promise<string> {
    const { object } = await github.get<{ object: { sha: string } }>(`${REPO}/git/ref/heads/${REPOSITORY.main}`);
    return object.sha;
  }

  async at(github: GitHub, commit: string): Promise<Snapshot> {
    const known = this.#snapshots.get(commit);
    if (known) return known;
    const { tree, committer } = await github.get<{ tree: { sha: string }; committer: { date: string } }>(`${REPO}/git/commits/${commit}`);
    const answer = await github.get<{ truncated: boolean; tree: { path: string; mode: string; type: string; sha: string; size?: number }[] }>(
      `${REPO}/git/trees/${tree.sha}?recursive=1`,
    );
    // Half a list would make posts look deleted.
    if (answer.truncated) throw new GitHubError('github_rejected', 200);
    const files = new Map<string, Entry>();
    for (const { path, mode, type, sha, size = 0 } of answer.tree) {
      if (type === 'blob' && (path.startsWith(POSTS) || path.startsWith('public/'))) files.set(path, { sha, mode, size });
    }
    return this.#snapshots.set(commit, { commit, tree: tree.sha, files, savedAt: committer.date });
  }

  async #ask(github: GitHub, shas: string[]): Promise<void> {
    // Only hex digits from GitHub's own list get into the question.
    const parts = shas.map((sha, i) => `b${i}:object(oid:"${sha}"){...on Blob{text}}`);
    const { repository } = await github.query<{ repository: Record<string, { text: string | null } | null> | null }>(
      `{repository(owner:"${REPOSITORY.owner}",name:"${REPOSITORY.name}"){${parts.join(' ')}}}`,
    );
    for (const [i, sha] of shas.entries()) {
      let text = repository?.[`b${i}`]?.text ?? undefined;
      // Cut off, or not as it is in the file: take the bytes themselves.
      if (text === undefined || blobSha(Buffer.from(text)) !== sha) {
        const { content } = await github.get<{ content: string }>(`${REPO}/git/blobs/${sha}`);
        text = Buffer.from(content, 'base64').toString('utf8');
      }
      this.#blobs.set(sha, text);
    }
  }

  /** The texts of these blobs. Only those that are not known yet are asked for, many in one question. */
  async texts(github: GitHub, shas: Iterable<string>): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    const fresh: string[] = [];
    for (const sha of new Set(shas)) {
      const text = this.#blobs.get(sha);
      if (text !== undefined) found.set(sha, text);
      else if (isCommit(sha)) fresh.push(sha);
    }
    const batches: string[][] = [];
    for (let i = 0; i < fresh.length; i += BATCH) batches.push(fresh.slice(i, i + BATCH));
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let batch = batches.shift(); batch; batch = batches.shift()) await this.#ask(github, batch);
      }),
    );
    for (const sha of fresh) found.set(sha, this.#blobs.get(sha) ?? '');
    return found;
  }

  async text(github: GitHub, { files }: Snapshot, file: string): Promise<string | undefined> {
    const sha = files.get(file)?.sha;
    return sha === undefined ? undefined : (await this.texts(github, [sha])).get(sha);
  }

  /** The commits up to `head` that changed a file, the newest first */
  async history(github: GitHub, head: string, file: string): Promise<{ commit: string; message: string }[]> {
    const answer = await github.get<{ sha: string; commit: { message: string } }[]>(`${REPO}/commits?sha=${head}&path=${encodeURIComponent(file)}&per_page=30`);
    return answer.map(({ sha, commit }) => ({ commit: sha, message: commit.message }));
  }

  /** The published posts, read: what a model is told about the wiki */
  async parsed(github: GitHub): Promise<PostFile[]> {
    const snapshot = await this.at(github, await this.main(github));
    if (this.#parsed?.commit !== snapshot.commit) {
      const posts = [...(await this.posts(github, snapshot))].filter(([file]) => postOf(file));
      this.#parsed = { commit: snapshot.commit, posts: posts.map(([file, source]) => parsePost(file, file.slice(POSTS.length), source)) };
    }
    return this.#parsed.posts;
  }

  /** All posts of a commit with their text */
  async posts(github: GitHub, { files }: Snapshot): Promise<Map<string, string>> {
    const posts = [...files].filter(([file]) => file.startsWith(POSTS) && file.endsWith('.md'));
    const texts = await this.texts(github, posts.map(([, { sha }]) => sha));
    return new Map(posts.map(([file, { sha }]) => [file, texts.get(sha) ?? '']));
  }

  async list(github: GitHub): Promise<PostList> {
    const snapshot = await this.at(github, await this.main(github));
    const byPath = new Map<string, Partial<Record<Lang, PostBrief>>>();
    for (const [file, source] of await this.posts(github, snapshot)) {
      const place = postOf(file);
      if (!place) continue;
      const sha = snapshot.files.get(file)!.sha;
      const brief = this.#briefs.get(sha) ?? this.#briefs.set(sha, briefOf(file, source));
      byPath.set(place.path, { ...byPath.get(place.path), [place.lang]: brief });
    }
    const posts: ListedPost[] = [...byPath].map(([path, langs]) => ({ path, langs, missing: LANGS.filter((lang) => !langs[lang]) }));
    return { commit: snapshot.commit, posts };
  }
}

function briefOf(file: string, source: string): PostBrief {
  const { title, description, tags, createdAt, updatedAt, draft } = parsePost(file, file.slice(POSTS.length), source).post;
  return { title, description, tags, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(), draft: draft === true };
}
