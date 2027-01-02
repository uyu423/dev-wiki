// The rules for writing, as files: the form from docs/WRITING.md, the style from the writing skills. No rule is written
// here, so a change of a rule needs no change of this code.
import fs from 'node:fs';
import path from 'node:path';

export type Kind = 'wiki' | 'blog';

/** Copies of `yowu-write-plugin`, see scripts/style-guides.ts */
export const GUIDES_DIR = path.join(import.meta.dirname, 'guides');
/** vite.server.config.ts puts a copy of both beside the built server, which has no repository around it. */
const COPY = path.join(import.meta.dirname, 'WRITING.md');
export const WRITING = fs.existsSync(COPY) ? COPY : path.resolve(import.meta.dirname, '../../../../docs/WRITING.md');

export const GUIDE_FILES = {
  wiki: 'skills/yowu-write-wiki/SKILL.md',
  essay: 'skills/yowu-write-essay/SKILL.md',
  tech: 'skills/yowu-write-tech/SKILL.md',
  sentence: 'references/korean-sentence.md',
  expression: 'references/expression-check.md',
} as const;

export interface GuideSource {
  repository: string;
  folder: string;
  commit: string;
  sha256: Record<string, string>;
}

const withoutFrontmatter = (text: string): string => text.replace(/^---\n[\s\S]*?\n---\n/, '').trim();

const read = new Map<string, string>();
function file(name: string): string {
  const text = read.get(name) ?? withoutFrontmatter(fs.readFileSync(name, 'utf8'));
  read.set(name, text);
  return text;
}

/** All rules for a kind of post, for the instructions of the model */
export function guidesFor(kind: Kind): string {
  const style = kind === 'wiki' ? (['wiki'] as const) : (['essay', 'tech'] as const);
  const parts: [string, string][] = [
    ['글 작성 규칙 (형식은 이 문서가 우선한다)', WRITING],
    ...[...style, 'sentence' as const, 'expression' as const].map((name): [string, string] => [`문체: ${name}`, path.join(GUIDES_DIR, GUIDE_FILES[name])]),
  ];
  return parts.map(([name, at]) => `<guide name="${name}">\n${file(at)}\n</guide>`).join('\n\n');
}
