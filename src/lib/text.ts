import type { Lang } from '../i18n/langs.ts';

/** Reading time from the markdown source: 450 CJK characters or 220 words a minute. */
export function readingMinutes(markdown: string): number {
  const plain = markdown.replace(/```mermaid[\s\S]*?```/g, '').replace(/https?:\S+/g, '');
  const cjk = plain.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g)?.length ?? 0;
  const words = plain.match(/[A-Za-z0-9À-ÿ_]+/g)?.length ?? 0;
  return Math.max(1, Math.round(cjk / 450 + words / 220));
}

/** Cuts at a word boundary. Japanese and Chinese have no spaces, so ask the segmenter. */
export function cutText(text: string, max: number, lang: Lang): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  let end = 0;
  if (lang === 'ja' || lang === 'zh') {
    for (const { index, segment } of new Intl.Segmenter(lang, { granularity: 'word' }).segment(clean)) {
      if (index + segment.length > max - 1) break;
      end = index + segment.length;
    }
  } else {
    end = clean.lastIndexOf(' ', max - 1);
  }
  if (end <= 0) end = max - 1;
  return `${clean.slice(0, end).replace(/[\s,.;:、。，]+$/, '')}…`;
}
