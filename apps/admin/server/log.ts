// One JSON line for each event. The fields are a fixed list, so that no token, cookie, address or text can get in.
export interface LogEntry {
  event: 'start' | 'stop' | 'request' | 'login' | 'logout' | 'refused-login' | 'access-refused' | 'github' | 'error';
  method?: string | undefined;
  /** The pattern of the route, never the address itself */
  route?: string | undefined;
  status?: number | undefined;
  ms?: number | undefined;
  code?: string | undefined;
  id?: string | undefined;
  error?: string | undefined;
}
export type Log = (entry: LogEntry) => void;

export const consoleLog: Log = (entry) => void process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), ...entry })}\n`);

/** Name and places of an unexpected error. Its message is left out: it may quote what was being worked on. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const places = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 6).map((line) => line.trim());
  const code = (error as NodeJS.ErrnoException).code;
  return [error.name, ...(typeof code === 'string' ? [code] : []), ...places].join(' | ');
}
