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

/** A font of the system that stands in while the web font loads, set to the same width and height */
interface Fallback {
  /** Name in the font stacks of base.css */
  name: string;
  /** Full and PostScript names for `local()` */
  regular: string[];
  bold: string[];
  /** `size-adjust` in percent: width of the web font / width of this font */
  adjust: [regular: number, bold: number];
  /** The same for Latin text, where it differs from that of the other script */
  latin?: [regular: number, bold: number];
}

// Widths are the average advance of a character in the posts, in em. WikiSans: Hangul 0.948.
// Archivo: 0.4333, bold 0.4667. Zen Kaku Gothic New: 1, like every Japanese font.
const LATIN: Fallback[] = [
  // From the published widths of Helvetica, which Arial and Liberation Sans share: 0.4398, bold 0.4756
  { name: 'Fallback Arial', regular: ['Arial', 'ArialMT', 'Liberation Sans'], bold: ['Arial Bold', 'Arial-BoldMT', 'Liberation Sans Bold'], adjust: [98.5, 98.1] },
  // Android. An estimate, not measured: 0.439, bold 0.453
  { name: 'Fallback Roboto', regular: ['Roboto', 'Roboto-Regular'], bold: ['Roboto Bold', 'Roboto-Bold'], adjust: [98.7, 103] },
  // Linux. Measured: 0.5017, bold 0.5681
  { name: 'Fallback DejaVu', regular: ['DejaVu Sans', 'DejaVuSans'], bold: ['DejaVu Sans Bold', 'DejaVuSans-Bold'], adjust: [86.4, 82.2] },
];
export const FALLBACKS: Record<Lang, Fallback[]> = {
  // Estimates, not measured: Hangul is 0.92 em wide in Malgun Gothic, 0.865 em in Apple SD Gothic Neo.
  // Noto is measured with the text of the posts: Hangul 0.92, Latin 0.4328, bold 0.46; WikiSans has 0.4818 and 0.498.
  ko: [
    { name: 'Fallback Malgun', regular: ['Malgun Gothic', 'MalgunGothic', '맑은 고딕'], bold: ['Malgun Gothic Bold', 'MalgunGothicBold', '맑은 고딕 Bold'], adjust: [103, 103] },
    { name: 'Fallback Apple', regular: ['Apple SD Gothic Neo Regular', 'AppleSDGothicNeo-Regular'], bold: ['Apple SD Gothic Neo Bold', 'AppleSDGothicNeo-Bold'], adjust: [109.6, 109.6] },
    { name: 'Fallback Noto', regular: ['Noto Sans CJK KR', 'Noto Sans CJK KR Regular', 'NotoSansCJKkr-Regular'], bold: ['Noto Sans CJK KR Bold', 'NotoSansCJKkr-Bold'], adjust: [103, 103], latin: [111.3, 108.3] },
  ],
  en: LATIN,
  es: LATIN,
  zh: LATIN,
  // Only the height differs: kana and kanji fill the em in all of them.
  ja: [
    {
      name: 'Fallback Japanese',
      regular: ['Hiragino Sans W4', 'HiraginoSans-W4', 'Hiragino Kaku Gothic ProN W3', 'HiraKakuProN-W3', 'Yu Gothic Medium', 'YuGothic-Medium', 'Noto Sans CJK JP', 'Noto Sans CJK JP Regular', 'NotoSansCJKjp-Regular'],
      bold: ['Hiragino Sans W7', 'HiraginoSans-W7', 'Hiragino Kaku Gothic ProN W6', 'HiraKakuProN-W6', 'Yu Gothic Bold', 'YuGothic-Bold', 'Noto Sans CJK JP Bold', 'NotoSansCJKjp-Bold'],
      adjust: [100, 100],
    },
  ],
};
/** Ascent and descent of the first web font of a language, in percent */
const HEIGHT: Record<Lang, [number, number]> = { ko: [85, 25.5], en: [87.8, 21], es: [87.8, 21], zh: [87.8, 21], ja: [116, 28.8] };

const local = (names: string[]): string => names.map((name) => `local("${name}")`).join(',');

/** The @font-face rules of the stand-ins. A font that the system does not have costs nothing. */
export function fallbackCss(lang: Lang): string {
  const [ascent, descent] = HEIGHT[lang];
  const faceOf = (name: string, weight: number, names: string[], size: number, range = ''): string => {
    // These are percent of the size after `size-adjust`.
    const of = (value: number): string => `${+((value * 100) / size).toFixed(1)}%`;
    return `@font-face{font-family:"${name}";font-weight:${weight};src:${local(names)};size-adjust:${size}%;ascent-override:${of(ascent)};descent-override:${of(descent)};line-gap-override:0%${range}}`;
  };
  const rules = FALLBACKS[lang].flatMap(({ name, regular, bold, adjust, latin }) => [
    faceOf(name, 400, regular, adjust[0]),
    faceOf(name, 700, bold, adjust[1]),
    // The later rule wins where ranges overlap
    ...(latin ? [faceOf(name, 400, regular, latin[0], ';unicode-range:U+0-24F'), faceOf(name, 700, bold, latin[1], ';unicode-range:U+0-24F')] : []),
  ]);
  // Android has this font, but a page can only reach it by `local()`. It has one weight; the browser makes the bold.
  if (lang === 'zh') rules.push(`@font-face{font-family:"Noto Sans CJK SC Local";src:${local(['Noto Sans CJK SC', 'Noto Sans CJK SC Regular', 'NotoSansCJKsc-Regular'])}}`);
  return rules.join('\n');
}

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
  const css = out
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\/\s*/g, '')
    .replace(/url\(\.\/files\/([^)]+\.woff2)\)/g, `url(${filesUrl}/$1)`)
    .replace(/,\s*url\([^)]*\.woff\)\s*format\([^)]*\)/g, '')
    .replace(/\s*\n\s*/g, '')
    .replace(/([:;,]) /g, '$1')
    .replace(/}@/g, '}\n@');
  return `${fallbackCss(lang)}\n${css}`;
}

/** Characters that stand on the first screen of every page. Chinese ones are left out: most readers have a font for them. */
const ALWAYS: Record<Lang, string> = { ko: 'a가의', en: 'a', es: 'a', zh: 'a', ja: 'aの' };

const hasCharacter = (face: string, code: number): boolean =>
  (/unicode-range:\s*([^;}]+)/.exec(face)?.[1] ?? '').split(',').some((part) => {
    const [from = '', to = from] = part.trim().slice(2).split('-');
    return parseInt(from.replaceAll('?', '0'), 16) <= code && code <= parseInt(to.replaceAll('?', 'f'), 16);
  });

/** Names of the font files that the first screen of a page uses for certain. */
export async function preloadFiles(lang: Lang, kind: 'home' | 'post'): Promise<string[]> {
  const family = FONTS[lang][0]!;
  // 500 is the weight of the dates below the title of a post, and of its text in Japanese.
  const weights = family.weights.filter((w) => w === 400 || w === 700 || (w === 500 && kind === 'post'));
  const css = await faces({ ...family, weights });
  const found = css.flatMap((list) =>
    [...ALWAYS[lang]].map((c) => /files\/([^)'"]+\.woff2)/.exec(list.find((face) => hasCharacter(face, c.codePointAt(0)!)) ?? '')?.[1]),
  );
  return [...new Set(found.filter((file) => file !== undefined))];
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
