// Translates a post of a pull request and adds all languages to it in one commit, because every push starts the checks.
// A language that failed, or that a person has to look at, holds the commit back until somebody has decided.
import { DEFAULT_LANG, LANGS } from '../../../src/i18n/langs.ts';
import { parsePost, type PostFile } from '../../../scripts/authoring/repo.ts';
import { acceptProposals, findRecord, translateAll, type Existing, type Model, type Outcome, type PostText, type Target, type Translation } from './ai/index.ts';
import type { ChooseRequest, Job, TranslationJob, TranslationPart, TranslationsRequest } from './api.ts';
import { isCommit, type Content, type Snapshot } from './content.ts';
import { ApiError } from './errors.ts';
import type { GitHub } from './github.ts';
import { describeJobError, type Jobs, type Running } from './jobs.ts';
import { isPostPath, POSTS, postFile, postOf } from './paths.ts';
import type { Pulls } from './pulls.ts';
import { isObject, need, type Saver } from './save.ts';
import type { Session } from './sessions.ts';

const TARGETS = LANGS.filter((lang) => lang !== DEFAULT_LANG) as Target[];
const isTarget = (value: unknown): value is Target => TARGETS.includes(value as Target);

export function readTranslations(value: unknown): TranslationsRequest {
  need(isObject(value));
  const { pull, path, langs, withErrors = false } = value;
  need((pull === undefined || (typeof pull === 'number' && Number.isSafeInteger(pull) && pull > 0)) && typeof path === 'string' && typeof withErrors === 'boolean');
  need(Array.isArray(langs) && langs.length > 0 && langs.every(isTarget) && new Set(langs).size === langs.length);
  if (!isPostPath(path)) throw new ApiError('path_not_allowed');
  return { path, langs, withErrors, ...(pull !== undefined && { pull }) };
}

export function readChoice(value: unknown): ChooseRequest {
  need(isObject(value));
  const { lang, choice, at, accepted = [] } = value;
  if (choice === 'save') {
    need(Array.isArray(accepted) && accepted.length <= 100 && accepted.every((id) => typeof id === 'string'));
    return { choice, accepted };
  }
  need(isTarget(lang));
  if (choice === 'retry' || choice === 'drop') return { lang, choice };
  need(choice === 'take' && (at === 'all' || (Array.isArray(at) && at.length <= 1000 && at.every((i) => Number.isSafeInteger(i) && i >= 0))));
  return { lang, choice, at: at as number[] | 'all' };
}

type Mine = Running<Omit<TranslationJob, 'id' | 'version' | 'state' | 'seconds' | 'error'>>;
/** What stays between two choices of the person */
interface State {
  request: TranslationsRequest;
  github: GitHub;
  /** The commit whose texts were translated */
  base: string;
  korean: PostFile;
  /** Of the file of the Korean post */
  sha: string;
  finished: Map<Target, Translation>;
  accepted: string[];
}

const textOf = ({ post, body }: PostFile): PostText => ({ title: post.title, description: post.description, body });
const read = (file: string, source: string): PostFile => parsePost(file, file.slice(POSTS.length), source);

export class Translator {
  readonly #content: Content;
  readonly #pulls: Pulls;
  readonly #saver: Saver;
  readonly #jobs: Jobs;
  readonly #states = new WeakMap<Mine, State>();

  constructor(content: Content, pulls: Pulls, saver: Saver, jobs: Jobs) {
    this.#content = content;
    this.#pulls = pulls;
    this.#saver = saver;
    this.#jobs = jobs;
  }

  async start(model: Model, owner: Session, github: GitHub, request: TranslationsRequest): Promise<Job> {
    const { pull: number, path, langs } = request;
    const pull = number === undefined ? undefined : await this.#pulls.get(github, number);
    if (pull && pull.state !== 'open') throw new ApiError('pull_closed');
    const snapshot = await this.#content.at(github, pull ? pull.head.sha : await this.#content.main(github));
    // Said now, and not when all is translated and cannot be saved.
    if (!pull) await this.#pulls.refuseSecond(github, [path], snapshot.commit);
    const file = postFile(DEFAULT_LANG, path);
    const source = await this.#content.text(github, snapshot, file);
    if (source === undefined) throw new ApiError('not_found');
    // Looked for after the last `await`, so that two clicks cannot both find nothing.
    const other = this.#jobs.translations(owner).find((job) => job.path === path && (job.state === 'run' || job.state === 'wait'));
    if (other) throw new ApiError('job_exists', { job: other.id });
    const state: State = { request, github, base: snapshot.commit, korean: read(file, source), sha: snapshot.files.get(file)!.sha, finished: new Map(), accepted: [] };
    const parts = langs.map((lang): TranslationPart => ({ lang, state: 'run', done: 0, total: 0, notes: [] }));
    return this.#jobs.start(owner, { kind: 'translation', path, parts, ...(number !== undefined && { pull: number }) }, async (job) => {
      this.#states.set(job, state);
      await this.#translate(model, job, state, langs);
    });
  }

  async choose(model: Model, owner: Session, id: string, request: ChooseRequest): Promise<Job> {
    const job = this.#jobs.translation(owner, id);
    const state = this.#states.get(job);
    if (job.state !== 'wait' || !state) throw new ApiError('bad_request');
    if (request.choice === 'save') {
      state.accepted = [...new Set([...state.accepted, ...(request.accepted ?? [])])];
      this.#jobs.run(job, () => this.#finish(job, state));
      return job.show();
    }
    const { lang } = request;
    const part = job.view.parts.find((other) => other.lang === lang);
    if (!part) throw new ApiError('bad_request');
    if (request.choice === 'retry') {
      this.#jobs.run(job, () => this.#translate(model, job, state, [lang]));
      return job.show();
    }
    if (request.choice === 'drop') {
      state.finished.delete(lang);
      job.view.parts = job.view.parts.filter((other) => other !== part);
    } else {
      const translation = state.finished.get(lang);
      if (part.state !== 'review' || !translation) throw new ApiError('bad_request');
      const { proposal } = translation;
      const chosen = proposal ? (request.at === 'all' ? proposal : translation) : acceptProposals(translation, state.request.path, request.at === 'all' ? translation.parts.map((_, i) => i) : request.at);
      state.finished.set(lang, chosen);
      this.#show(job, { ...part, state: 'done', text: { title: chosen.title, description: chosen.description, body: chosen.body } });
      delete job.view.parts.find((other) => other.lang === lang)!.proposed;
    }
    this.#jobs.run(job, () => this.#finish(job, state));
    return job.show();
  }

  #show(job: Mine, part: TranslationPart): void {
    job.update({ parts: job.view.parts.map((old) => (old.lang === part.lang ? part : old)) });
  }

  /** The translation that is there, and what is known of how it came about */
  async #existing(github: GitHub, snapshot: Snapshot, lang: Target, path: string): Promise<Existing | undefined> {
    const file = postFile(lang, path);
    const source = await this.#content.text(github, snapshot, file);
    if (source === undefined) return undefined;
    const existing = textOf(read(file, source));
    const history = await this.#content.history(github, snapshot.commit, file);
    const record = findRecord(history.map(({ message }) => message), lang, path);
    const last = history[0]?.commit;
    if (record || !isCommit(last)) return { ...existing, record };
    const korean = postFile(DEFAULT_LANG, path);
    const earlier = await this.#content.text(github, await this.#content.at(github, last), korean);
    return { ...existing, ...(earlier !== undefined && { earlier: textOf(read(korean, earlier)) }) };
  }

  async #translate(model: Model, job: Mine, state: State, langs: Target[]): Promise<void> {
    const { github, korean, base, request } = state;
    job.update({ parts: job.view.parts.map((part) => (langs.includes(part.lang) ? { lang: part.lang, state: 'run', done: 0, total: 0, notes: [] } : part)) });
    const snapshot = await this.#content.at(github, base);
    const wanted = await Promise.all(langs.map(async (lang) => ({ lang, existing: await this.#existing(github, snapshot, lang, request.path) })));
    await translateAll(
      {
        model,
        path: request.path,
        source: textOf(korean),
        posts: [...snapshot.files.keys()].flatMap((file) => postOf(file) ?? []),
        signal: job.signal,
        onProgress: ({ lang, state: now, done, total }) => {
          // The outcome follows with its text.
          if (now === 'running') this.#show(job, { lang, state: 'run', done, total, notes: [] });
        },
      },
      wanted,
      (outcome) => {
        if (outcome.state === 'done' || outcome.state === 'review') state.finished.set(outcome.lang, outcome);
        else state.finished.delete(outcome.lang);
        const { done, total } = job.view.parts.find(({ lang }) => lang === outcome.lang) ?? { done: 0, total: 0 };
        this.#show(job, { ...partOf(outcome), done, total });
      },
    );
    await this.#finish(job, state);
  }

  async #finish(job: Mine, state: State): Promise<void> {
    if (job.signal.aborted) return;
    const { parts } = job.view;
    if (parts.some((part) => part.state !== 'done')) return job.end('wait');
    if (!parts.length) return job.end('done');
    const { github, request, korean, base, accepted } = state;
    const all = parts.map(({ lang }) => state.finished.get(lang)!);
    try {
      const posts = all.map(({ lang, title, description, body }) => ({ lang, path: request.path, title, description, tags: korean.post.tags, body }));
      const records = all.flatMap(({ record }) => record ?? []);
      const { commit, pull } = await this.#saver.save(github, { base, posts, accepted, withErrors: request.withErrors ?? false, ...(request.pull !== undefined && { pull: request.pull }) }, records);
      const now = (await this.#content.at(github, commit)).files.get(postFile(DEFAULT_LANG, request.path))?.sha;
      job.update({ commit, pull, ...(now !== state.sha && { isOutdated: true }) });
    } catch (error) {
      // Everything was there already.
      if (error instanceof ApiError && error.code === 'nothing_changed') return job.end('done');
      const known = describeJobError(error);
      if (!known) throw error;
      // The translations are still here: the commit alone can be tried again.
      return job.end('wait', known);
    }
  }
}

function partOf(outcome: Outcome): TranslationPart {
  const part = { lang: outcome.lang, done: 0, total: 0, notes: [] };
  if (outcome.state === 'failed') return { ...part, state: 'failed', message: outcome.error.message };
  if (outcome.state === 'rejected') return { ...part, state: 'rejected', problems: outcome.problems.slice(0, 20).map(({ heading, message }) => ({ heading, message })) };
  const { title, description, body, notes, proposal } = outcome;
  return {
    ...part,
    state: outcome.state,
    notes,
    text: { title, description, body },
    ...(outcome.state === 'review' && {
      proposed: proposal
        ? [{ source: '', text: body, proposal: proposal.body }]
        : outcome.parts.flatMap(({ state, source, text, proposal: better }, at) => (state === 'conflict' ? [{ at, source, text, ...(better !== undefined && { proposal: better }) }] : [])),
    }),
  };
}
