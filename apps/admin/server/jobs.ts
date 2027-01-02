// Work that goes on after its request was answered. In memory, and only for the session that began it.
import { randomBytes } from 'node:crypto';
import { AiError } from './ai/index.ts';
import type { Job, JobError, JobState, TranslationJob } from './api.ts';
import { ApiError } from './errors.ts';
import type { Session } from './sessions.ts';

const MINUTE = 60_000;
/** At the same time. The model takes two requests at once, so more would only wait. */
const MAX_RUNNING = 6;
/** Kept, whatever their state. The oldest that is finished makes room. */
const MAX_KEPT = 30;
/** So long a finished one can still be asked for */
const KEPT = 60 * MINUTE;
/** An answer without news. Proxies give up after a minute or more. */
const PATIENCE = 20_000;
/** Between two pieces of a text that is being written */
const PACE = 700;

/** What a kind of work shows of itself, without what all jobs have */
type ViewOf<J> = J extends Job ? Omit<J, 'id' | 'version' | 'state' | 'seconds' | 'error'> : never;
export type View = ViewOf<Job>;
type Of<K extends View['kind']> = Extract<View, { kind: K }>;

export const describeJobError = (error: unknown): JobError | undefined => {
  if (error instanceof AiError) return { code: error.code, message: error.message };
  if (error instanceof ApiError) return { code: error.code, ...(error.details.findings && { findings: error.details.findings }) };
  return undefined;
};

/** One job, as the work itself sees it */
export class Running<V extends View> {
  readonly id = randomBytes(16).toString('hex');
  readonly owner: Session;
  view: V;
  state: JobState = 'run';
  version = 1;
  error: JobError | undefined;
  readonly since = Date.now();
  changedAt = Date.now();
  #stop = new AbortController();
  #waiting = new Set<() => void>();
  #pace: NodeJS.Timeout | undefined;

  constructor(owner: Session, view: V) {
    this.owner = owner;
    this.view = view;
  }

  get signal(): AbortSignal {
    return this.#stop.signal;
  }

  update(change: Partial<V>): void {
    Object.assign(this.view, change);
    this.touch();
  }

  /** For a text that grows with every word: news now and then is enough. */
  grow(change: Partial<V>): void {
    Object.assign(this.view, change);
    this.#pace ??= setTimeout(() => this.touch(), PACE);
  }

  touch(): void {
    clearTimeout(this.#pace);
    this.#pace = undefined;
    this.version++;
    this.changedAt = Date.now();
    for (const tell of [...this.#waiting]) tell();
  }

  end(state: JobState, error?: JobError): void {
    // What was cancelled stays so, whatever the work still says.
    if (this.state === 'cancelled') return;
    this.state = state;
    this.error = error;
    this.touch();
  }

  again(): void {
    this.state = 'run';
    this.error = undefined;
    this.touch();
  }

  cancel(): void {
    if (this.state !== 'run' && this.state !== 'wait') return;
    this.end('cancelled');
    this.#stop.abort();
  }

  /** Resolves with the next change, or when nobody listens any more. */
  news(gone: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.#waiting.delete(done);
        gone.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, PATIENCE);
      this.#waiting.add(done);
      gone.addEventListener('abort', done);
      if (gone.aborted) done();
    });
  }

  show(): Job {
    const { id, version, state, error } = this;
    const seconds = Math.round(((state === 'run' ? Date.now() : this.changedAt) - this.since) / 1000);
    return { id, version, state, seconds, ...(error && { error }), ...this.view } as Job;
  }
}

export class Jobs {
  readonly #jobs = new Map<string, Running<View>>();
  readonly #failed: (error: unknown) => void;

  /** `failed` hears of errors that no screen can explain. */
  constructor(failed: (error: unknown) => void) {
    this.#failed = failed;
  }

  #count(): number {
    return [...this.#jobs.values()].filter(({ state }) => state === 'run').length;
  }

  #tidy(now = Date.now()): void {
    for (const [id, { state, changedAt }] of this.#jobs) if (state !== 'run' && state !== 'wait' && now - changedAt > KEPT) this.#jobs.delete(id);
    while (this.#jobs.size >= MAX_KEPT) {
      const oldest = [...this.#jobs.values()].find(({ state }) => state !== 'run');
      if (!oldest) break;
      oldest.cancel();
      this.#jobs.delete(oldest.id);
    }
  }

  start<K extends View['kind']>(owner: Session, view: Of<K> & { kind: K }, work: (job: Running<Of<K>>) => Promise<void>): Job {
    this.#tidy();
    if (this.#count() >= MAX_RUNNING) throw new ApiError('busy');
    const job = new Running<Of<K>>(owner, view);
    this.#jobs.set(job.id, job as unknown as Running<View>);
    this.run(job, work);
    return job.show();
  }

  /** Begins the work, or goes on with it after a choice. */
  run<V extends View>(job: Running<V>, work: (job: Running<V>) => Promise<void>): void {
    if (job.state !== 'run') {
      if (this.#count() >= MAX_RUNNING) throw new ApiError('busy');
      job.again();
    }
    void work(job).then(
      () => job.state === 'run' && job.end('done'),
      (error: unknown) => {
        const known = describeJobError(error);
        if (!known) this.#failed(error);
        job.end('failed', known ?? { code: 'internal' });
      },
    );
  }

  /** A job of somebody else is no job at all. */
  get(owner: Session, id: string): Running<View> {
    const job = this.#jobs.get(id);
    if (!job || job.owner !== owner) throw new ApiError('not_found');
    return job;
  }

  translation(owner: Session, id: string): Running<ViewOf<TranslationJob>> {
    const job = this.get(owner, id);
    if (job.view.kind !== 'translation') throw new ApiError('bad_request');
    return job as unknown as Running<ViewOf<TranslationJob>>;
  }

  async poll(owner: Session, id: string, after: number, gone: AbortSignal): Promise<Job> {
    const job = this.get(owner, id);
    if (job.version <= after && job.state === 'run') await job.news(gone);
    return job.show();
  }

  /** Without the texts, which only the page of one translation shows */
  translations(owner: Session): TranslationJob[] {
    this.#tidy();
    return [...this.#jobs.values()]
      .filter((job) => job.owner === owner && job.view.kind === 'translation')
      .map((job) => {
        const shown = job.show() as TranslationJob;
        return { ...shown, parts: shown.parts.map(({ text: _, proposed: __, ...part }) => part) };
      });
  }

  /** Nobody can see them any more, and the access to GitHub is gone. */
  endSession(owner: Session): void {
    for (const [id, job] of this.#jobs) {
      if (job.owner !== owner) continue;
      job.cancel();
      this.#jobs.delete(id);
    }
  }
}
