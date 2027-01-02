// A server that answers like the real one, over HTTP, and misbehaves when it is told to.
import http from 'node:http';
import { createModel, type Model, type ModelOptions } from '../../server/ai/client.ts';

export interface Question {
  system: string;
  user: string;
  body: Record<string, unknown>;
  authorization: string | undefined;
}

export type Reply =
  | string
  | { status: number; body?: string }
  /** Headers, but never a letter */
  | 'never'
  /** A few letters, then nothing */
  | { stall: string }
  /** The connection ends in the middle */
  | { cut: string }
  | { finish: string; text: string }
  /** The stream as it is */
  | { raw: string };

export interface Fake {
  model: Model;
  url: string;
  questions: Question[];
  /** Requests that are open now, and the most at the same time */
  open: number;
  most: number;
  close(): Promise<void>;
}

export async function fakeModel(reply: (question: Question, n: number) => Reply | Promise<Reply>, options: Partial<ModelOptions> = {}): Promise<Fake> {
  const server = http.createServer(async (request, response) => {
    let text = '';
    request.setEncoding('utf8');
    for await (const part of request) text += String(part);
    const body = JSON.parse(text) as Record<string, unknown> & { messages: { content: string }[] };
    const question = { system: body.messages[0]!.content, user: body.messages[1]!.content, body, authorization: request.headers.authorization };
    fake.questions.push(question);
    fake.open++;
    fake.most = Math.max(fake.most, fake.open);
    response.on('close', () => fake.open--);
    const answer = await reply(question, fake.questions.length);
    if (typeof answer === 'object' && 'status' in answer) return response.writeHead(answer.status).end(answer.body ?? '');
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (data: unknown): boolean => response.write(`data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`);
    const say = (content: string): boolean => send({ choices: [{ delta: { content }, finish_reason: null }] });
    send({ choices: [{ delta: { role: 'assistant', content: null }, finish_reason: null }] });
    if (answer === 'never') return undefined;
    if (typeof answer === 'object' && 'raw' in answer) return response.end(answer.raw);
    if (typeof answer === 'object' && 'stall' in answer) return say(answer.stall);
    if (typeof answer === 'object' && 'cut' in answer) {
      say(answer.cut);
      return setTimeout(() => response.destroy(), 20);
    }
    const { text: words, finish } = typeof answer === 'string' ? { text: answer, finish: 'stop' } : answer;
    for (let i = 0; i < words.length; i += 40) say(words.slice(i, i + 40));
    send({ choices: [{ delta: {}, finish_reason: finish }] });
    send('[DONE]');
    return response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  const url = `http://127.0.0.1:${port}`;
  const fake: Fake = {
    model: createModel({ url, key: 'test-key', concurrent: 4, ...options }),
    url,
    questions: [],
    open: 0,
    most: 0,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  return fake;
}

/** What stands between the marks of a part: `partOf(question, 'section')` */
export const partOf = ({ user }: Question, name: string): string => new RegExp(`<${name}-(\\w+)>\\n([\\s\\S]*?)\\n</${name}-\\1>`).exec(user)?.[2] ?? '';

/** A translation that keeps everything: each Korean word becomes one of the other language. */
const WORD: Record<string, string> = { English: 'word', Japanese: 'かな', 'Simplified Chinese': '字', Spanish: 'palabra' };
export function translated(question: Question): string {
  const lang = /from Korean into (.+)\.$/m.exec(question.system)?.[1] ?? '';
  const turn = (text: string): string => text.replaceAll('요우데브위키', 'YOWU DEV WIKI').replace(/(\]\([^)]*\)|`[^`]*`)|[가-힣]+/g, (_, kept?: string) => kept ?? WORD[lang] ?? 'word');
  const section = partOf(question, 'section');
  return section ? turn(section) : JSON.stringify({ title: turn(partOf(question, 'title')), subtitle: turn(partOf(question, 'subtitle')) });
}
