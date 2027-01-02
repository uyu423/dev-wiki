// Brings posts and images into one commit on a branch of the admin, and opens its pull request.
import { randomBytes } from 'node:crypto';
import type { Conflict, ImageToSave, PostToSave, SaveRequest, SaveResult } from './api.ts';
import { check } from './check.ts';
import { REPOSITORY } from './config.ts';
import { blobSha, isCommit, REPO, type Content, type Snapshot } from './content.ts';
import { ApiError } from './errors.ts';
import { GitHubError, type GitHub } from './github.ts';
import { toWebp } from './images.ts';
import { Queue } from './limits.ts';
import { FILES, imageFile, isImageName, isPostPath, lookalike, postFile, postOf } from './paths.ts';
import { PREFIX, publicFiles, type Pull, type Pulls } from './pulls.ts';
import { isLang, LANGS, type Lang } from '../../../src/i18n/langs.ts';

const MAX_POSTS = 10;
const MAX_IMAGES = 10;
const MAX_BODY = 400_000;
/** These stay errors even if the owner saves with errors: a secret, or a file that the wiki cannot be built with. */
const ALWAYS = ['secret', 'internal', 'frontmatter', 'place', 'date', 'created-changed'];

// ---- What the browser sent ----

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export function need(isRight: boolean): asserts isRight {
  if (!isRight) throw new ApiError('bad_request');
}
/** One line without control characters */
export const isLine = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max && !/\p{Cc}/u.test(value);

function readPost(value: unknown): PostToSave {
  need(isObject(value));
  const { lang, path, title, description, tags, body } = value as Record<string, unknown>;
  need(typeof lang === 'string' && typeof path === 'string');
  if (!isLang(lang as string) || !isPostPath(path as string)) throw new ApiError('path_not_allowed');
  need(isLine(title, 300) && title.trim() !== '' && isLine(description, 1000) && description.trim() !== '');
  need(Array.isArray(tags) && tags.length <= 30 && tags.every((tag) => isLine(tag, 60)));
  need(typeof body === 'string' && body.length <= MAX_BODY && body.trim() !== '' && body.isWellFormed());
  // Tabs and line ends are the only control characters of a text.
  need(!/[^\P{Cc}\t\n\r]/u.test(body as string));
  return { lang: lang as Lang, path: path as string, title: title as string, description: description as string, tags: tags as string[], body: body as string };
}

function readImage(value: unknown): ImageToSave {
  need(isObject(value));
  const { name, data } = value as Record<string, unknown>;
  need(typeof name === 'string' && typeof data === 'string');
  if (!isImageName(name as string)) throw new ApiError('image_invalid', { reason: 'name' });
  need(/^[A-Za-z0-9+/]+={0,2}$/.test(data as string));
  return { name: name as string, data: data as string };
}

export function readSave(value: unknown): SaveRequest {
  need(isObject(value));
  const { base, pull, merged, posts, images = [], accepted = [], withErrors = false } = value as Record<string, unknown>;
  need(isCommit(base) && (merged === undefined || isCommit(merged)) && typeof withErrors === 'boolean');
  need(pull === undefined || (Number.isSafeInteger(pull) && (pull as number) > 0));
  need(Array.isArray(posts) && posts.length > 0 && posts.length <= MAX_POSTS);
  need(Array.isArray(images) && images.length <= MAX_IMAGES);
  need(Array.isArray(accepted) && accepted.length <= 100 && accepted.every((id) => typeof id === 'string'));
  const request: SaveRequest = {
    base: base as string,
    posts: (posts as unknown[]).map(readPost),
    images: (images as unknown[]).map(readImage),
    accepted: accepted as string[],
    withErrors: withErrors as boolean,
    ...(pull !== undefined && { pull: pull as number }),
    ...(merged !== undefined && { merged: merged as string }),
  };
  const names = [...request.posts.map(({ lang, path }) => postFile(lang, path)), ...request.images!.map(({ name }) => name)];
  need(new Set(names.map((name) => name.toLowerCase())).size === names.length);
  return request;
}

// ---- Saving ----

/** When GitHub gave no answer, looks whether it has done it all the same. */
async function settle<T>(work: () => Promise<T>, look: () => Promise<T | undefined>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof GitHubError) || !error.isUncertain) throw error;
    const found = await look().catch(() => undefined);
    if (found === undefined) throw error;
    return found;
  }
}

/** Letters that are safe in a branch name, and a part that is new each time */
const branchName = (path: string): string => {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');
  return `${PREFIX}${name || 'post'}-${randomBytes(4).toString('hex')}`;
};

interface Change {
  file: string;
  text?: string;
  image?: Buffer;
  sha: string;
}

export class Saver {
  readonly #content: Content;
  readonly #pulls: Pulls;
  /** One save after the other: the next one sees what the last one did. */
  readonly #queue = new Queue(5);

  constructor(content: Content, pulls: Pulls) {
    this.#content = content;
    this.#pulls = pulls;
  }

  /** `records` are lines for the message of the commit: which text the model wrote, see ai/record.ts. */
  async save(github: GitHub, request: SaveRequest, records: string[] = []): Promise<SaveResult> {
    const images = new Map<string, Buffer>();
    for (const { name, data } of request.images ?? []) images.set(name, await toWebp(name, Buffer.from(data, 'base64')));
    return this.#queue.run(() => this.#save(github, request, images, records));
  }

  async #save(github: GitHub, request: SaveRequest, images: Map<string, Buffer>, records: string[]): Promise<SaveResult> {
    const content = this.#content;
    const main = await content.at(github, await content.main(github));
    const pull = request.pull === undefined ? undefined : await this.#pulls.get(github, request.pull);
    if (pull && pull.state !== 'open') throw new ApiError('pull_closed');
    if (!pull) await this.#refuseSecond(github, request.posts, main.commit);

    // ---- What there is, and who has changed it since the texts were opened ----
    const head = pull ? await content.at(github, pull.head.sha) : main;
    const difference = pull ? await this.#pulls.difference(github, main.commit, head.commit) : { fork: main.commit, files: [] };
    if (this.#pulls.foreign(difference, head).length) throw new ApiError('not_publishable');
    const fork = await content.at(github, difference.fork);
    const isMerge = await this.#conflicts(github, request, { main, head, fork, mine: difference.files.map(({ file }) => file), isPull: !!pull });

    /** The files that the commit starts from: those of the main branch with those of the pull request over them, or the head alone */
    const files = new Map(isMerge ? main.files : head.files);
    if (isMerge) for (const { file } of difference.files) files.set(file, head.files.get(file)!);
    const start: Snapshot = { ...head, files };
    const before = isMerge ? main : fork;

    for (const { lang, path } of request.posts) {
      const file = postFile(lang, path);
      const entry = files.get(file);
      if (entry ? entry.mode !== '100644' : lookalike(file, files.keys()) !== undefined) throw new ApiError('path_not_allowed');
    }
    const changes: Change[] = [];
    const taken = new Map([...files.keys()].filter((file) => file.startsWith(FILES)).map((file) => [file.toLowerCase(), file]));
    for (const [name, data] of images) {
      const file = imageFile(name);
      const sha = blobSha(data);
      const existing = taken.get(file);
      if (existing !== undefined && files.get(existing)!.sha === sha && existing === file) continue;
      // Another post may show it. An image that came with this pull request may be replaced.
      if (existing !== undefined && (existing !== file || before.files.has(file))) throw new ApiError('image_exists', { image: name });
      changes.push({ file, image: data, sha });
      files.set(file, { sha, mode: '100644', size: data.length });
    }

    // ---- Dates and rules. Until here nothing has left the server, and a secret stops it here. ----
    const [posts, old] = await Promise.all([content.posts(github, start), content.posts(github, before)]);
    const result = await check({
      posts: [...posts],
      publicFiles: publicFiles(start),
      changed: difference.files.filter(({ file }) => postOf(file)).map(({ file }) => [file, old.get(file)]),
      newImages: [...difference.files.map(({ file }) => file).filter((file) => file.startsWith(FILES)), ...changes.map(({ file }) => file)],
      saves: request.posts,
      accepted: request.accepted ?? [],
      now: Date.now(),
    });
    const isSaved = (finding: { lang?: Lang; path: string }): boolean => !finding.lang || request.posts.some(({ lang, path }) => lang === finding.lang && path === finding.path);
    const stops = result.findings.some((finding) => finding.severity === 'error' && isSaved(finding) && (!request.withErrors || ALWAYS.includes(finding.rule)));
    if (stops || result.saved.length !== request.posts.length) throw new ApiError('check_failed', { findings: result.findings });
    for (const [file, text] of result.saved) {
      const sha = blobSha(Buffer.from(text));
      if (files.get(file)?.sha !== sha) changes.push({ file, text, sha });
    }
    if (!changes.length && !isMerge) throw new ApiError('nothing_changed');

    // ---- The commit. Nobody sees it before the branch points to it. ----
    for (const { image, sha } of changes) {
      if (!image) continue;
      const blob = await github.send<{ sha: string }>('POST', `${REPO}/git/blobs`, { content: image.toString('base64'), encoding: 'base64' });
      if (blob.sha !== sha) throw new GitHubError('github_rejected', 200);
    }
    const entry = (file: string, rest: { content: string } | { sha: string }): object => ({ path: file, mode: '100644', type: 'blob', ...rest });
    const tree = await github.send<{ sha: string }>('POST', `${REPO}/git/trees`, {
      base_tree: isMerge ? main.tree : head.tree,
      tree: [
        ...(isMerge ? difference.files.filter(({ file }) => !changes.some((change) => change.file === file)).map(({ file }) => entry(file, { sha: head.files.get(file)!.sha })) : []),
        ...changes.map(({ file, text, sha }) => entry(file, text === undefined ? { sha } : { content: text })),
      ],
    });
    const message = messageOf(request.posts, head);
    const commit = await github.send<{ sha: string }>('POST', `${REPO}/git/commits`, {
      message: [message, ...(records.length ? ['', ...records] : [])].join('\n'),
      tree: tree.sha,
      parents: isMerge ? [head.commit, main.commit] : [head.commit],
    });
    const { number, html_url: url } = pull ? await this.#push(github, pull, commit.sha) : await this.#open(github, request.posts, commit.sha, message);

    return {
      pull: number,
      url,
      commit: commit.sha,
      posts: result.saved.map(([file, source]) => ({ ...postOf(file)!, source })),
      images: [...images.keys()].map((name) => `/files/${name}.webp`),
      warnings: result.findings,
    };
  }

  /** Two pull requests for one post would end in a conflict. */
  async #refuseSecond(github: GitHub, posts: PostToSave[], main: string): Promise<void> {
    const wanted = new Set(posts.map(({ path }) => path));
    for (const other of await this.#pulls.open(github)) {
      const { files } = await this.#pulls.difference(github, main, other.head.sha);
      if (files.some(({ file }) => wanted.has(postOf(file)?.path ?? ''))) throw new ApiError('pull_exists', { pull: other.number });
    }
  }

  /** Throws when somebody else has changed one of the posts. True when the main branch has to be merged in. */
  async #conflicts(
    github: GitHub,
    { posts, base, merged }: SaveRequest,
    { main, head, fork, mine, isPull }: { main: Snapshot; head: Snapshot; fork: Snapshot; mine: string[]; isPull: boolean },
  ): Promise<boolean> {
    const [seen, seenMain] = await Promise.all([this.#known(github, base), merged === undefined ? undefined : this.#known(github, merged)]);
    const conflicts: Conflict[] = [];
    const add = async (file: string, where: Conflict['where'], snapshot: Snapshot): Promise<void> => {
      const theirs = await this.#content.text(github, snapshot, file);
      conflicts.push({ ...postOf(file)!, where, commit: snapshot.commit, ...(theirs !== undefined && { theirs }) });
    };
    const sha = (snapshot: Snapshot | undefined, file: string): string | undefined => snapshot?.files.get(file)?.sha;
    let isMerge = false;
    const saved = posts.map(({ lang, path }) => postFile(lang, path));
    for (const file of saved) if (sha(head, file) !== sha(seen, file)) await add(file, isPull ? 'pull' : 'main', head);
    if (isPull) {
      for (const file of new Set([...saved, ...mine])) {
        const now = sha(main, file);
        if (now === sha(fork, file) || now === sha(head, file)) continue;
        // Changed on both sides. Only who has seen the other text may write over it.
        if (saved.includes(file) && seenMain && sha(seenMain, file) === now) isMerge = true;
        else if (postOf(file)) await add(file, 'main', main);
        else throw new ApiError('image_exists', { image: file.slice(FILES.length).replace(/\.webp$/, '') });
      }
    }
    if (conflicts.length) throw new ApiError('conflict', { conflicts });
    return isMerge;
  }

  async #known(github: GitHub, commit: string): Promise<Snapshot> {
    try {
      return await this.#content.at(github, commit);
    } catch (error) {
      if (error instanceof GitHubError && (error.answer === 404 || error.answer === 422)) throw new ApiError('bad_request');
      throw error;
    }
  }

  /** Moves the branch on. GitHub refuses when somebody else was faster. */
  async #push(github: GitHub, pull: Pull, commit: string): Promise<Pull> {
    const ref = `heads/${pull.head.ref}`;
    const look = async (): Promise<Pull | undefined> => {
      const now = await github.get<{ object: { sha: string } }>(`${REPO}/git/ref/${ref}`);
      return now.object.sha === commit ? pull : undefined;
    };
    try {
      return await settle(() => github.send('PATCH', `${REPO}/git/refs/${ref}`, { sha: commit, force: false }).then(() => pull), look);
    } catch (error) {
      if (error instanceof GitHubError && (error.answer === 409 || error.answer === 422)) throw new ApiError('pull_changed');
      throw error;
    }
  }

  async #open(github: GitHub, posts: PostToSave[], commit: string, message: string): Promise<Pull> {
    const branch = branchName(posts[0]!.path);
    await settle(
      () => github.send<object>('POST', `${REPO}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit }),
      () => github.find<object>(`${REPO}/git/ref/heads/${branch}`),
    );
    try {
      return await settle(
        () => github.send<Pull>('POST', `${REPO}/pulls`, { title: message, head: branch, base: REPOSITORY.main, body: bodyOf(posts) }),
        async () => (await github.get<Pull[]>(`${REPO}/pulls?state=open&head=${REPOSITORY.owner}:${branch}`))[0],
      );
    } catch (error) {
      // A branch that no list shows would be forgotten. The text is still in the browser.
      if (error instanceof GitHubError && !error.isUncertain) await github.send('DELETE', `${REPO}/git/refs/heads/${branch}`).catch(() => undefined);
      throw error;
    }
  }
}

const placesOf = (posts: PostToSave[]): [path: string, langs: Lang[]][] =>
  [...new Set(posts.map(({ path }) => path))].map((path) => [path, LANGS.filter((lang) => posts.some((post) => post.path === path && post.lang === lang))]);

function messageOf(posts: PostToSave[], head: Snapshot): string {
  const isNew = posts.some(({ lang, path }) => !head.files.has(postFile(lang, path)));
  const places = placesOf(posts).map(([path, langs]) => `${path} (${langs.join(', ')})`);
  return `docs(post): ${isNew ? 'add' : 'update'} ${places[0]}${places.length > 1 ? ` and ${places.length - 1} more` : ''}`;
}

const bodyOf = (posts: PostToSave[]): string => ['글 편집기에서 저장했습니다.', '', ...placesOf(posts).map(([path, langs]) => `- \`${path}\`: ${langs.join(', ')}`), ''].join('\n');
