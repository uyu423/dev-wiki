// The help of the model while a post is written. Each question becomes a job: an answer can take minutes when others use
// the model, and it can be cancelled. What the model says goes to the screen, never into a post by itself.
import { isLang } from '../../../src/i18n/langs.ts';
import { refine, suggestPlace, suggestTitles, writeDraft, type Kind, type Model } from './ai/index.ts';
import type { DraftRequest, Job, PlaceRequest, RefineRequest, TitlesRequest } from './api.ts';
import type { Content } from './content.ts';
import type { GitHub } from './github.ts';
import type { Jobs } from './jobs.ts';
import { isLine, isObject, need } from './save.ts';
import type { Session } from './sessions.ts';

/** Longer texts get a message of the AI module. This only keeps nonsense away from it. */
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max && value.isWellFormed();
const isKind = (value: unknown): value is Kind => value === 'wiki' || value === 'blog';

export function readTitles(value: unknown): TitlesRequest {
  need(isObject(value));
  const { lang, body } = value;
  need(typeof lang === 'string' && isLang(lang) && isText(body, 400_000));
  return { lang, body };
}
export function readPlace(value: unknown): PlaceRequest {
  need(isObject(value));
  const { title, description } = value;
  need(isLine(title, 300) && isLine(description, 1000));
  return { title, description };
}
export function readDraft(value: unknown): DraftRequest {
  need(isObject(value));
  const { memo, kind } = value;
  need(isText(memo, 20_000) && isKind(kind));
  return { memo, kind };
}
export function readRefine(value: unknown): RefineRequest {
  need(isObject(value));
  const { text, wish = '', kind } = value;
  need(isText(text, 20_000) && isLine(wish, 300) && isKind(kind));
  return { text, wish, kind };
}

export class Assistant {
  readonly #content: Content;
  readonly #jobs: Jobs;

  constructor(content: Content, jobs: Jobs) {
    this.#content = content;
    this.#jobs = jobs;
  }

  titles(model: Model, owner: Session, request: TitlesRequest): Job {
    return this.#jobs.start(owner, { kind: 'titles' }, async (job) => job.update({ result: await suggestTitles({ model, ...request, signal: job.signal }) }));
  }

  place(model: Model, owner: Session, github: GitHub, request: PlaceRequest): Job {
    return this.#jobs.start(owner, { kind: 'place' }, async (job) => {
      const posts = (await this.#content.parsed(github)).map(({ lang, path, post }) => ({ lang, path, tags: post.tags }));
      job.update({ result: await suggestPlace({ model, ...request, posts, signal: job.signal }) });
    });
  }

  draft(model: Model, owner: Session, github: GitHub, request: DraftRequest): Job {
    return this.#jobs.start(owner, { kind: 'draft', step: 'writing', text: '' }, async (job) => {
      const posts = await this.#content.parsed(github);
      const result = await writeDraft({
        model, ...request, posts, signal: job.signal,
        onText: (piece) => job.grow({ text: job.view.text + piece }),
        onStep: (step) => job.update({ step }),
      });
      job.update({ result });
    });
  }

  refine(model: Model, owner: Session, { text, wish, kind }: RefineRequest): Job {
    return this.#jobs.start(owner, { kind: 'refine', text: '' }, async (job) => {
      const result = await refine({ model, text, kind, ...(wish?.trim() && { wish }), signal: job.signal, onText: (piece) => job.grow({ text: job.view.text + piece }) });
      job.update({ result });
    });
  }
}
