// Converts markdown away from the main thread, so that typing never waits for it.
import './prism-off.ts';
import imageSizes from '../../../../src/data/image-sizes.json';
import type { Lang } from '../../../../src/i18n/langs.ts';
import { createRenderer } from './render.ts';

export type ToWorker =
  | { type: 'setup'; origin: string; base: string; lines: boolean; sizes: Record<string, readonly [number, number]> }
  | { type: 'size'; address: string; size: readonly [number, number] }
  | { type: 'render'; id: number; markdown: string; lang: Lang };
export type FromWorker = { id: number; html: string; ms: number } | { id: number; error: string };

const sizes = new Map<string, readonly [number, number]>();
let renderer: ReturnType<typeof createRenderer> | undefined;

addEventListener('message', async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'size') sizes.set(data.address, data.size);
  else if (data.type === 'setup') {
    for (const [address, size] of Object.entries(data.sizes)) sizes.set(address, size);
    const { origin, base, lines } = data;
    renderer = createRenderer({ origin, base, lines, imageSizes, sizeOf: (address) => sizes.get(address) });
  } else {
    const { id, markdown, lang } = data;
    const start = performance.now();
    try {
      if (!renderer) throw new Error('not set up');
      const html = await (await renderer)(markdown, lang);
      postMessage({ id, html, ms: performance.now() - start } satisfies FromWorker);
    } catch (error) {
      // The one text that the conversion refuses, in Astro as well as here
      const isAddress = String(error).includes('URI malformed');
      const message = isAddress ? '이미지 주소의 %를 %25로 쓰세요. 이대로는 위키를 빌드하지 못합니다.' : `글을 변환하지 못했습니다. ${String(error)}`;
      postMessage({ id, error: message } satisfies FromWorker);
    }
  }
});
