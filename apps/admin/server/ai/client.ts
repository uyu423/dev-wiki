// The one way to the model: an OpenAI compatible server that other services use too, so it may be slow or stand still.
// Nothing here logs. Errors carry a code, never the text of a request or an answer.
import { AiError } from './errors.ts';

export interface ModelOptions {
  /** Address of the server, with or without `/v1` */
  url: string;
  key: string;
  model?: string;
  /** Requests at the same time. Others use the model too. */
  concurrent?: number;
  /** Requests that may wait for their turn. More are refused at once. */
  waiting?: number;
  /** From sending to the first letter, without the time in our own queue */
  firstTextMs?: number;
  /** From sending to the last letter */
  totalMs?: number;
}

export interface Ask {
  system: string;
  user: string;
  maxTokens: number;
  temperature?: number;
  signal?: AbortSignal | undefined;
  /** Every new piece of the answer, unchecked. To show as text, not to store. */
  onText?: ((piece: string) => void) | undefined;
}

export interface Answer {
  text: string;
  /** Milliseconds from sending to the first letter and to the end */
  firstMs: number;
  totalMs: number;
}

export interface Model {
  ask(ask: Ask): Promise<Answer>;
}

export const MODEL = 'glimmer15-stq3';
/** Tokens are shorter on average. An answer above this is not one that was asked for. */
const CHARS_PER_TOKEN = 12;
/** One line of the stream */
const MAX_LINE = 1_000_000;

/** Lets a few through at a time, in the order they came. */
class Gate {
  readonly #limit: number;
  readonly #waiting: number;
  readonly #queue: (() => void)[] = [];
  #running = 0;

  constructor(limit: number, waiting: number) {
    this.#limit = limit;
    this.#waiting = waiting;
  }

  async enter(signal: AbortSignal | undefined): Promise<void> {
    if (signal?.aborted) throw new AiError('cancelled');
    if (this.#running < this.#limit) {
      this.#running++;
      return;
    }
    if (this.#queue.length >= this.#waiting) throw new AiError('busy');
    await new Promise<void>((resolve, reject) => {
      const go = (): void => {
        signal?.removeEventListener('abort', giveUp);
        resolve();
      };
      const giveUp = (): void => {
        this.#queue.splice(this.#queue.indexOf(go), 1);
        reject(new AiError('cancelled'));
      };
      this.#queue.push(go);
      signal?.addEventListener('abort', giveUp, { once: true });
    });
  }

  /** The place goes to the next one without getting free in between. */
  leave(): void {
    const next = this.#queue.shift();
    if (next) next();
    else this.#running--;
  }
}

function endpoint(url: string): string {
  const parsed = URL.parse(url);
  if (!parsed || !/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) throw new AiError('config');
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/chat/completions`;
}

interface Chunk {
  error?: unknown;
  choices?: { delta?: { content?: unknown }; finish_reason?: unknown }[];
}

/** The `data:` lines of a stream of server-sent events */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const bytes of body) {
    rest += decoder.decode(bytes, { stream: true });
    if (rest.length > MAX_LINE) throw new AiError('bad-answer');
    const lines = rest.split(/\r?\n/);
    rest = lines.pop() ?? '';
    for (const line of lines) if (line.startsWith('data:')) yield line.slice(5).trim();
  }
  if (rest.startsWith('data:')) yield rest.slice(5).trim();
}

function parseChunk(data: string): Chunk | null {
  try {
    return JSON.parse(data) as Chunk | null;
  } catch {
    throw new AiError('bad-answer');
  }
}

export function createModel(options: ModelOptions): Model {
  const { key, model = MODEL, concurrent = 2, waiting = 64, firstTextMs = 60_000, totalMs = 300_000 } = options;
  const address = endpoint(options.url);
  if (!key) throw new AiError('config');
  const gate = new Gate(concurrent, waiting);

  async function send({ system, user, maxTokens, temperature = 0.3, signal, onText }: Ask): Promise<Answer> {
    const started = performance.now();
    const stop = new AbortController();
    /** Set when we ended the request ourselves, to tell it from a failure of the connection */
    let why: AiError | undefined;
    const end = (code: 'cancelled' | 'first-text-timeout' | 'timeout'): void => {
      why ??= new AiError(code);
      stop.abort();
    };
    const cancel = (): void => end('cancelled');
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    const first = setTimeout(() => end('first-text-timeout'), firstTextMs);
    const total = setTimeout(() => end('timeout'), totalMs);
    let isReached = false;
    try {
      const response = await fetch(address, {
        method: 'POST',
        // The key must not follow to another address.
        redirect: 'error',
        signal: stop.signal,
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify({
          model,
          stream: true,
          temperature,
          max_tokens: maxTokens,
          // Without this the model thinks for a long time first.
          reasoning_budget_tokens: 1,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      });
      isReached = true;
      const { status, body } = response;
      if (!response.ok || !body) {
        throw new AiError(status === 429 || status === 503 ? 'busy' : status >= 500 ? 'unreachable' : 'refused', undefined, status);
      }

      let text = '';
      let firstMs = 0;
      let finish: unknown;
      for await (const data of events(body)) {
        if (data === '[DONE]') break;
        const chunk = parseChunk(data);
        if (chunk?.error) throw new AiError('interrupted');
        const choice = chunk?.choices?.[0];
        const piece = choice?.delta?.content;
        if (typeof piece === 'string' && piece) {
          if (!text) {
            clearTimeout(first);
            firstMs = performance.now() - started;
          }
          text += piece;
          if (text.length > maxTokens * CHARS_PER_TOKEN) throw new AiError('too-long');
          onText?.(piece);
        }
        finish = choice?.finish_reason ?? finish;
      }
      if (finish === 'length') throw new AiError('too-long');
      // A connection that closes early looks like a normal end. Only the reason is missing.
      if (finish !== 'stop') throw new AiError('interrupted');
      if (!text.trim()) throw new AiError('empty');
      return { text, firstMs, totalMs: performance.now() - started };
    } catch (error) {
      if (why) throw why;
      if (error instanceof AiError) throw error;
      // The error of fetch names the address, so it is not passed on.
      throw new AiError(isReached ? 'interrupted' : 'unreachable');
    } finally {
      clearTimeout(first);
      clearTimeout(total);
      signal?.removeEventListener('abort', cancel);
      stop.abort(); // ends an answer that is not read to its end
    }
  }

  return {
    async ask(ask) {
      await gate.enter(ask.signal);
      try {
        return await send(ask);
      } finally {
        gate.leave();
      }
    },
  };
}

/** From `BASALT_URL` and `BASALT_API_KEY`. Undefined when neither is set: the admin then works without AI. */
export function modelFromEnv(env: NodeJS.ProcessEnv = process.env, options: Omit<ModelOptions, 'url' | 'key'> = {}): Model | undefined {
  const url = env['BASALT_URL']?.trim();
  const key = env['BASALT_API_KEY']?.trim();
  if (!url && !key) return undefined;
  if (!url || !key) throw new AiError('config', 'BASALT_URL과 BASALT_API_KEY를 함께 설정하세요');
  return createModel({ ...options, url, key });
}
