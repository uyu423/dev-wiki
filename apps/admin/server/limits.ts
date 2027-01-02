import { ApiError } from './errors.ts';

/** At most `max` events in each window. One count for all: the admin has one user. */
export class RateLimit {
  readonly #max: number;
  readonly #window: number;
  #from = 0;
  #count = 0;

  constructor(max: number, seconds: number) {
    this.#max = max;
    this.#window = seconds * 1000;
  }

  take(now = Date.now()): void {
    if (now - this.#from >= this.#window) {
      this.#from = now;
      this.#count = 0;
    }
    if (++this.#count > this.#max) throw new ApiError('too_many_requests', { retryAfter: Math.ceil((this.#from + this.#window - now) / 1000) });
  }
}

/** Runs one piece of work after the other. Too many that wait are turned away. */
export class Queue {
  #last: Promise<unknown> = Promise.resolve();
  #waiting = 0;
  readonly #max: number;

  constructor(max: number) {
    this.#max = max;
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.#waiting >= this.#max) throw new ApiError('busy');
    this.#waiting++;
    const mine = this.#last.then(work, work);
    this.#last = mine.catch(() => undefined);
    try {
      return await mine;
    } finally {
      this.#waiting--;
    }
  }
}

/** A Map that forgets what was not used for the longest time */
export class Recent<K, V> {
  readonly #map = new Map<K, V>();
  readonly #max: number;

  constructor(max: number) {
    this.#max = max;
  }

  get(key: K): V | undefined {
    const value = this.#map.get(key);
    if (value !== undefined) this.set(key, value);
    return value;
  }

  set(key: K, value: V): V {
    this.#map.delete(key);
    this.#map.set(key, value);
    if (this.#map.size > this.#max) this.#map.delete(this.#map.keys().next().value!);
    return value;
  }
}
