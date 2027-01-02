// Follows work that goes on in the server.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Job } from '../../server/api.ts';
import { api, fromJob, isAway, Problem, problemOf } from './api.ts';
import { useSeconds } from './context.ts';

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
/** After a lost connection or a busy server. The work goes on meanwhile. */
const PAUSE = 3000;

/** Calls back with every change until the job stands still. Throws a Problem when the server does not know it any more. */
export async function follow(job: Job, signal: AbortSignal, changed: (job: Job) => void, isLost: (isLost: boolean) => void = () => undefined): Promise<Job> {
  let now = job;
  while (now.state === 'run' && !signal.aborted) {
    try {
      const next = await api.job(now.id, now.version, signal);
      isLost(false);
      const isNews = next.version !== now.version || next.state !== now.state;
      now = next;
      if (isNews && !signal.aborted) changed(now);
    } catch (error) {
      if (signal.aborted) break;
      const problem = problemOf(error);
      if (!isAway(problem) && problem.code !== 'too_many_requests') throw problem;
      isLost(true);
      await wait(PAUSE, signal);
    }
  }
  return now;
}

/** One job that is already there, such as a translation */
export function useJob(id: string | undefined): { job: Job | undefined; problem: Problem | undefined; isLost: boolean; take: (job: Job) => void } {
  const [job, setJob] = useState<Job>();
  const [problem, setProblem] = useState<Problem>();
  const [isLost, setLost] = useState(false);
  /** Grows when a choice has set the job going again */
  const [round, setRound] = useState(0);
  useEffect(() => {
    setJob((old) => (old?.id === id ? old : undefined));
    setProblem(undefined);
    if (!id) return;
    const gone = new AbortController();
    void (async () => {
      const first = await api.job(id, 0, gone.signal);
      setJob(first);
      await follow(first, gone.signal, setJob, setLost);
    })().catch((error: unknown) => {
      if (!gone.signal.aborted) setProblem(problemOf(error));
    });
    return () => gone.abort();
  }, [id, round]);
  const take = useCallback((next: Job) => {
    setJob(next);
    setRound((n) => n + 1);
  }, []);
  return { job, problem, isLost, take };
}

export type Kind = Exclude<Job['kind'], 'translation'>;
export interface Question<K extends Kind> {
  step: 'idle' | 'wait' | 'done' | 'failed' | 'cancelled';
  job: Extract<Job, { kind: K }> | undefined;
  problem: Problem | undefined;
  seconds: number;
  /** Seconds after which it counts as slow. Grows when the person waits on. */
  slow: number;
  ask: (begin: () => Promise<Job>) => void;
  again: () => void;
  waitOn: () => void;
  cancel: () => void;
  reset: () => void;
}

/** One question to the model at a time. A new one, or leaving the screen, ends the one before. */
export function useQuestion<K extends Kind>(patience: number, heard: (step: 'done' | 'failed') => void): Question<K> {
  type Mine = Extract<Job, { kind: K }>;
  const [step, setStep] = useState<Question<K>['step']>('idle');
  const [job, setJob] = useState<Mine>();
  const [problem, setProblem] = useState<Problem>();
  const [since, setSince] = useState(0);
  const [slow, setSlow] = useState(patience);
  const run = useRef<{ stop: AbortController; id?: string }>(undefined);
  const last = useRef<() => Promise<Job>>(undefined);
  const tell = useRef(heard);
  tell.current = heard;
  useSeconds(step === 'wait');

  const stop = useCallback((): void => {
    const now = run.current;
    run.current = undefined;
    now?.stop.abort();
    // The server would finish it for nobody.
    if (now?.id) void api.cancel(now.id).catch(() => undefined);
  }, []);
  useEffect(() => stop, [stop]);

  const ask = useCallback(
    (begin: () => Promise<Job>): void => {
      stop();
      last.current = begin;
      const mine: { stop: AbortController; id?: string } = { stop: new AbortController() };
      run.current = mine;
      setStep('wait');
      setJob(undefined);
      setProblem(undefined);
      setSince(Date.now());
      setSlow(patience);
      void (async () => {
        const first = await begin();
        if (mine.stop.signal.aborted) {
          void api.cancel(first.id).catch(() => undefined);
          return;
        }
        mine.id = first.id;
        setJob(first as Mine);
        const end = await follow(first, mine.stop.signal, (next) => setJob(next as Mine));
        if (run.current !== mine) return;
        run.current = undefined;
        if (end.state !== 'done') throw end.error ? fromJob(end.error) : new Problem('internal');
        setJob(end as Mine);
        setStep('done');
        tell.current('done');
      })().catch((error: unknown) => {
        if (mine.stop.signal.aborted) return;
        run.current = undefined;
        setProblem(problemOf(error));
        setStep('failed');
        tell.current('failed');
      });
    },
    [stop, patience],
  );
  const seconds = step === 'wait' ? (Date.now() - since) / 1000 : 0;
  return {
    step, job, problem, seconds, slow, ask,
    again: () => last.current && ask(last.current),
    waitOn: () => setSlow(seconds + patience),
    cancel: () => {
      stop();
      setStep('cancelled');
    },
    reset: () => {
      stop();
      setStep('idle');
    },
  };
}
