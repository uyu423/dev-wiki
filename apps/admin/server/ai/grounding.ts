// Finds what a draft says and the notes do not. The writer does not notice it itself: it takes what it knows for what it
// was told. So each sentence and each block of code is asked about again, by number, and has to name its line of the notes.
import { analyze } from '../../../../scripts/authoring/markdown.ts';
import type { Model } from './client.ts';
import { AiError } from './errors.ts';
import { cleanLine, material, parseObject } from './material.ts';

/** A sentence, a row of a table or a block of code, and its place in the body */
export interface Claim {
  text: string;
  /** Offsets in the body */
  start: number;
  end: number;
  /** From 1 */
  line: number;
  isCode: boolean;
}

export interface Unsupported extends Omit<Claim, 'isCode'> {
  /** What exactly is not in the notes. Always a part of `text`. */
  part?: string;
}

export interface Grounding {
  /** False when the model could not be asked. `unsupported` then only has what code found. */
  isChecked: boolean;
  unsupported: Unsupported[];
}

/** Claims in one request. More take long, and the model loses count. */
const BATCH = 25;

export function claimsOf(body: string): Claim[] {
  const lines = body.split('\n');
  const claims: Claim[] = [];
  const blocks = analyze(body).code;
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const block = blocks.find((code) => code.line === i + 1);
    if (block) {
      const text = lines.slice(i, block.end).join('\n');
      claims.push({ text, start: offset, end: offset + text.length, line: i + 1, isCode: true });
      offset += text.length + 1;
      i = block.end - 1;
      continue;
    }
    const prefix = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/.exec(line)![0];
    const text = line.slice(prefix.length);
    // Headings, the mark of an alert, the line below the head of a table and links to other posts say nothing themselves.
    const isSilent = /^(?:#{1,6}\s|\[![A-Z]+\]\s*$|\|?[\s:|-]+$)/.test(text) || (prefix.trim() !== '' && /^\[[^\]]+\]\([^)]+\)(?::|\s*$)/.test(text));
    if (!isSilent) {
      // Dots in inline code end no sentence.
      const plain = text.replace(/`[^`]*`/g, (code) => '_'.repeat(code.length));
      const ends = text.startsWith('|') ? [] : [...plain.matchAll(/[.!?。]["'”’)\]*_]*(?=\s)/g)].map((match) => match.index + match[0].length);
      let from = 0;
      for (const to of [...ends, text.length]) {
        const sentence = text.slice(from, to);
        const start = offset + prefix.length + from + (sentence.length - sentence.trimStart().length);
        const said = sentence.trim();
        if (/[\p{L}\p{N}]/u.test(said)) claims.push({ text: said, start, end: start + said.length, line: i + 1, isCode: false });
        from = to;
      }
    }
    offset += line.length + 1;
  }
  return claims;
}

const names = (text: string): string[] => text.match(/[A-Za-z_]\w+/g) ?? [];
/** Needed to write any script, so they say nothing about the notes */
const SHELL = new Set(['sh', 'bash', 'bin', 'env', 'exec', 'export']);

/** Commands, settings and paths that the notes do not have. Found without the model, so this holds when it fails too. */
function unknownName({ text, isCode }: Claim, memo: string): string | undefined {
  const known = new Set(names(memo).map((name) => name.toLowerCase()));
  const code = isCode ? [text.split('\n').slice(1, -1).join('\n')] : [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]!);
  return code.flatMap(names).find((name) => !known.has(name.toLowerCase()) && !(isCode && SHELL.has(name)));
}

/** By number of the claim: the part that is not in the notes, `''` when everything is. Undefined when an answer is missing. */
function readResults(answer: string, claims: Claim[], memoLines: number): Map<number, string> | undefined {
  let results: unknown;
  try {
    results = parseObject(answer)['results'];
  } catch {
    return undefined;
  }
  const found = new Map<number, string>();
  for (const result of Array.isArray(results) ? (results as unknown[]) : []) {
    const [n, at, rest] = Array.isArray(result) ? (result as unknown[]) : [];
    if (!Number.isInteger(n) || !claims[Number(n) - 1] || !Array.isArray(at) || typeof rest !== 'string') continue;
    const missing = (cleanLine(rest, 2000) ?? '').replace(/^(?:없음|없다|none|-)\.?$/i, '');
    const hasLine = at.some((line) => Number.isInteger(line) && Number(line) >= 1 && Number(line) <= memoLines);
    found.set(Number(n), missing || (hasLine ? '' : claims[Number(n) - 1]!.text));
  }
  return found.size === claims.length ? found : undefined;
}

async function askAbout(claims: Claim[], memo: string[], model: Model, signal: AbortSignal | undefined): Promise<Map<number, string>> {
  const { text, rule } = material({
    memo: memo.map((line, i) => `${i + 1}. ${line}`).join('\n'),
    draft: claims.map((claim, i) => `[${i + 1}]${claim.isCode ? ' (코드)\n' : ' '}${claim.text}`).join('\n'),
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await model.ask({
      system: `메모로 쓴 초안을 검사한다. draft의 번호마다 그 내용이 memo에 적혀 있는지 본다. 초안을 쓴 사람은 메모에 없는 것을 아는 대로 보태는 일이 많다. 그것을 찾는 일이다.

- 메모를 다른 말로 옮기거나 여러 행을 합친 것은 근거가 있다. 메모의 숫자를 더하거나 뺀 수도 근거가 있다.
- 아래는 맞는 말이어도 메모에 없으면 근거가 없다.
  - 널리 알려진 기술 지식, 동작 원리, 기본값, 쓸 수 있는 위치와 방법
  - 이유, 목적, 의도, 배경, 느낌, 걸린 시간의 내역
  - 명령, 옵션, 파일 이름, 경로, 설정, 출력, 다음에 할 일
- 한 문장에서 일부만 메모에 있으면 나머지 부분을 적는다. "~이므로", "~하려고"처럼 덧붙인 말을 따로 본다.
- 코드는 메모에 없는 명령, 설정, 구조가 있는지 본다.

모든 번호에 답한다. JSON만 출력한다: {"results": [[번호, [근거가 되는 메모의 행 번호], "메모에 없는 부분을 draft에서 그대로 옮긴 것, 없으면 빈 문자열"]]}
예: {"results": [[1, [2], ""], [2, [1], "용량이 부족해서"], [3, [], "문장 전체"]]}
${rule}`,
      user: text,
      // Repeats at most everything, with a few marks for each number
      maxTokens: 500 + claims.reduce((sum, claim) => sum + 30 + claim.text.length, 0),
      temperature: attempt ? 0.3 : 0,
      signal,
    });
    const results = readResults(answer.text, claims, memo.length);
    if (results) return results;
  }
  throw new AiError('bad-answer');
}

export async function checkGrounding({ model, body, memo, signal }: { model: Model; body: string; memo: string; signal?: AbortSignal | undefined }): Promise<Grounding> {
  const claims = claimsOf(body);
  const lines = memo.split('\n').map((line) => line.trim()).filter(Boolean);
  const parts = new Map<Claim, string>();
  for (const claim of claims) {
    const name = unknownName(claim, memo);
    if (name) parts.set(claim, name);
  }
  let isChecked = true;
  try {
    const batches = Array.from({ length: Math.ceil(claims.length / BATCH) }, (_, i) => claims.slice(i * BATCH, (i + 1) * BATCH));
    const answers = await Promise.all(batches.map((batch) => askAbout(batch, lines, model, signal)));
    batches.forEach((batch, i) => {
      for (const [n, missing] of answers[i]!) if (missing) parts.set(batch[n - 1]!, missing);
    });
  } catch (error) {
    if (!(error instanceof AiError) || error.code === 'cancelled') throw error;
    isChecked = false;
  }
  const unsupported = claims.flatMap((claim): Unsupported[] => {
    const part = parts.get(claim);
    if (part === undefined) return [];
    const { isCode: _, ...place } = claim;
    // Only what really stands there is passed on.
    return [{ ...place, ...(part !== claim.text && claim.text.includes(part) && { part }) }];
  });
  return { isChecked, unsupported };
}
