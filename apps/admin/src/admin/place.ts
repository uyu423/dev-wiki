// Which screen an address means. The addresses are made by `placeTo` in context.ts.
import { LANGS, type Lang } from '../../../../src/i18n/langs.ts';
import type { EditTarget } from './Edit.tsx';

export type Place = { page: 'posts' } | { page: 'edit'; target: EditTarget } | { page: 'pull'; number: number | undefined; job: string | undefined };

/** Whatever is not an address of the admin means the list. */
export function placeOf(hash: string): Place {
  const [, name = '', rest = ''] = /^#?([a-z]*)\/?(.*)$/.exec(hash) ?? [];
  if (name === 'draft' && /^[\w-]+$/.test(rest)) return { page: 'edit', target: { kind: 'draft', id: rest } };
  if (name === 'pull' && /^\d{1,9}$/.test(rest)) return { page: 'pull', number: Number(rest), job: undefined };
  if (name === 'translating' && /^[\w-]+$/.test(rest)) return { page: 'pull', number: undefined, job: rest };
  const post = /^([a-z]{2})\/([^?]+)(?:\?(?:line=(\d{1,6})|(merge)))?$/.exec(rest);
  if (name === 'edit' && post && LANGS.includes(post[1] as Lang)) {
    try {
      return { page: 'edit', target: { kind: 'post', lang: post[1] as Lang, path: decodeURIComponent(post[2]!), line: post[3] ? Number(post[3]) : undefined, merge: !!post[4] } };
    } catch {
      // A broken address
    }
  }
  return { page: 'posts' };
}
