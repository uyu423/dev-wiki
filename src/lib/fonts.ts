// Text fonts, sliced by unicode-range: the Korean one from this repository (scripts/slice-text-font.mjs),
// the others from the @fontsource packages. The site serves all files itself.
// Each language gets its own stylesheet, so a page never learns about the fonts of another one.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Lang } from '../i18n/langs.ts';

interface Family {
  name: string;
  weights: number[];
}

const ARCHIVO: Family = { name: 'archivo', weights: [400, 500, 700] };
// The weights of the design. Zen Kaku Gothic New has thin strokes: 500 for text and 900 for emphasis.
export const FONTS: Record<Lang, Family[]> = {
  ko: [{ name: 'wiki-sans', weights: [400, 700] }],
  en: [ARCHIVO],
  es: [ARCHIVO],
  ja: [{ name: 'zen-kaku-gothic-new', weights: [400, 500, 700, 900] }],
  zh: [ARCHIVO, { name: 'noto-sans-sc', weights: [400, 500, 700] }],
};

const folder = (name: string): string =>
  name === 'wiki-sans' ? path.resolve('src/assets/fonts', name) : path.resolve('node_modules/@fontsource', name);

/** The @font-face rules of one weight, with the folder of their files. Used for the share pictures. */
export async function fontFaces(name: string, weight: number): Promise<{ css: string; folder: string }[]> {
  const css = await fs.readFile(path.join(folder(name), `${weight}.css`), 'utf8');
  return (css.match(/@font-face\s*{[^}]+}/g) ?? []).map((face) => ({ css: face, folder: folder(name) }));
}

async function faces(family: Family): Promise<string[][]> {
  return Promise.all(
    family.weights.map(async (weight) => {
      const css = await fs.readFile(path.join(folder(family.name), `${weight}.css`), 'utf8');
      return css.match(/@font-face\s*{[^}]+}/g) ?? [];
    }),
  );
}

export async function fontCss(lang: Lang, filesUrl: string): Promise<string> {
  const out: string[] = [];
  for (const family of FONTS[lang]) {
    const byWeight = await faces(family);
    // Same slice, all weights, next to each other: the long range lists repeat within reach of gzip.
    for (let i = 0; i < Math.max(...byWeight.map((f) => f.length)); i++) {
      for (const weight of byWeight) {
        const face = weight[i];
        if (face) out.push(face);
      }
    }
  }
  return out
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\/\s*/g, '')
    .replace(/url\(\.\/files\/([^)]+\.woff2)\)/g, `url(${filesUrl}/$1)`)
    .replace(/,\s*url\([^)]*\.woff\)\s*format\([^)]*\)/g, '')
    .replace(/\s*\n\s*/g, '')
    .replace(/([:;,]) /g, '$1')
    .replace(/}@/g, '}\n@');
}

/** File name -> absolute path of every font file that the stylesheets use */
export async function fontFiles(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const families of Object.values(FONTS)) {
    for (const family of families) {
      for (const face of (await faces(family)).flat()) {
        const name = /files\/([^)'"]+\.woff2)/.exec(face)?.[1];
        if (name) files.set(name, path.join(folder(family.name), 'files', name));
      }
    }
  }
  return files;
}
