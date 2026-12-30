// Share pictures, 1200x630, drawn at build time. The text is turned into outlines with the fonts of
// the site, so the result does not depend on the fonts of the machine that builds.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
// @ts-expect-error -- the index.d.ts of the package does not declare a module
import fontverter from 'fontverter';
import * as hb from 'harfbuzzjs';
import sharp from 'sharp';
import type { Lang } from '../i18n/langs.ts';
import { FONTS, fontFaces } from './fonts.ts';

export interface Picture {
  lang: Lang;
  title: string;
  /** Category path, e.g. `Dev / Git`. Empty for the pictures of the site itself. */
  place: string;
  /** Top category, which gives the colour */
  category: string;
  siteName: string;
  host: string;
}

/** Raise when the drawing or a font changes, so that cached pictures are drawn again. */
const VERSION = 4;
const SPACE_EM = 0.27;
const WIDTH = 1200;
const HEIGHT = 630;
const MARGIN = 80;
const TEXT_WIDTH = WIDTH - 2 * MARGIN;

// ---- Colours: the same hue and chroma per category as in the stylesheet ----

/** oklch -> #rrggbb, https://bottosson.github.io/posts/oklab */
export function oklch(l: number, c: number, h: number): string {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const [x, y, z] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map(
    (v) => v ** 3,
  ) as [number, number, number];
  const hex = (v: number): string => {
    const s = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, s)) * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${hex(4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z)}${hex(-1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z)}${hex(-0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z)}`;
}

let hues: Promise<Map<string, [number, number]>> | undefined;
const categoryHues = () =>
  (hues ??= fs.readFile(path.resolve('src/styles/tokens.css'), 'utf8').then(
    (css) =>
      new Map(
        [...css.matchAll(/\[data-cat=([\w-]+)\]\{--h:([\d.]+);--k:([\d.]+)\}/g)].map(
          ([, name = '', h, k]) => [name, [Number(h), Number(k)]] as [string, [number, number]],
        ),
      ),
  ));

// ---- Fonts: the same slices as on the site, loaded when a character needs one ----

interface Slice {
  file: string;
  ranges: [number, number][];
}

const slices = new Map<string, Promise<Slice[]>>();
const fonts = new Map<string, Promise<hb.Font>>();

function familySlices(name: string, weight: number): Promise<Slice[]> {
  const key = `${name} ${weight}`;
  let found = slices.get(key);
  if (!found) {
    found = fontFaces(name, weight).then((faces) =>
      faces.flatMap((face) => {
        const file = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(face.css)?.[1];
        const list = /unicode-range:\s*([^;}]+)/.exec(face.css)?.[1];
        if (!file || !list) return [];
        const ranges = list.split(',').map((part) => {
          const [from = '', to = from] = part.trim().slice(2).split('-');
          // `U+4??` stands for a whole block
          return [parseInt(from.replaceAll('?', '0'), 16), parseInt(to.replaceAll('?', 'f'), 16)] as [number, number];
        });
        return [{ file: path.join(face.folder, 'files', file), ranges }];
      }),
    );
    slices.set(key, found);
  }
  return found;
}

function loadFont(file: string): Promise<hb.Font> {
  let font = fonts.get(file);
  if (!font) {
    font = fs
      .readFile(file)
      .then((data) => fontverter.convert(data, 'sfnt') as Promise<Uint8Array>)
      .then((data) => new hb.Font(new hb.Face(new hb.Blob(data))));
    fonts.set(file, font);
  }
  return font;
}

/** The fonts of the language first, then all others for characters from another script. */
function familiesFor(lang: Lang, bold: boolean): [string, number][] {
  const order = [...FONTS[lang], ...Object.values(FONTS).flat()];
  const unique = new Map(order.map((family) => [family.name, family]));
  return [...unique.values()].map(({ name, weights }) => [name, bold ? Math.max(...weights) : weights[0]!]);
}

async function fontFor(code: number, lang: Lang, bold: boolean): Promise<string | undefined> {
  for (const [name, weight] of familiesFor(lang, bold)) {
    for (const slice of await familySlices(name, weight)) {
      if (slice.ranges.some(([from, to]) => code >= from && code <= to)) {
        if ((await loadFont(slice.file)).nominalGlyph(code) !== undefined) return slice.file;
      }
    }
  }
  return undefined;
}

// ---- Text ----

interface Line {
  /** SVG paths in pixels, starting at x = 0 on the baseline */
  body: string;
  width: number;
}

async function shape(text: string, lang: Lang, size: number, bold: boolean): Promise<Line> {
  // A run without a file is a space. The slice that has the letters often has no space glyph.
  const runs: { file: string; text: string }[] = [];
  for (const char of text) {
    const isSpace = /\s/.test(char) && char !== '\u3000';
    const file = isSpace ? '' : await fontFor(char.codePointAt(0)!, lang, bold);
    // No font of the site has this character, an emoji for example: leave it out.
    if (file === undefined) continue;
    const last = runs.at(-1);
    if (last?.file === file) last.text += char;
    else runs.push({ file, text: char });
  }

  let x = 0;
  let body = '';
  for (const run of runs) {
    if (!run.file) {
      x += run.text.length * SPACE_EM * size;
      continue;
    }
    const font = await loadFont(run.file);
    const scale = size / font.face.upem;
    const buffer = new hb.Buffer();
    buffer.addText(run.text);
    buffer.guessSegmentProperties();
    buffer.setLanguage(lang);
    hb.shape(font, buffer);
    for (const glyph of buffer.getGlyphInfosAndPositions()) {
      const d = font.glyphToPath(glyph.codepoint);
      if (d) {
        const dx = x + (glyph.xOffset ?? 0) * scale;
        const dy = -(glyph.yOffset ?? 0) * scale;
        body += `<path transform="translate(${dx.toFixed(1)} ${dy.toFixed(1)}) scale(${scale.toFixed(5)} ${(-scale).toFixed(5)})" d="${d}"/>`;
      }
      x += (glyph.xAdvance ?? 0) * scale;
    }
  }
  return { body, width: x };
}

/** Words with the space after them. Japanese and Chinese have no spaces, the segmenter knows their words. */
function words(text: string, lang: Lang): string[] {
  if (lang !== 'ja' && lang !== 'zh') return text.match(/\S+\s*/g) ?? [];
  const out: string[] = [];
  for (const { segment, isWordLike } of new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)) {
    // Punctuation never starts a line.
    if (!isWordLike && out.length > 0 && !/^[(\[{「『（《【]/.test(segment)) out[out.length - 1] += segment;
    else if (out.length > 0 && /[(\[{「『（《【]$/.test(out.at(-1)!)) out[out.length - 1] += segment;
    else out.push(segment);
  }
  return out;
}

async function wrap(text: string, lang: Lang, size: number): Promise<string[]> {
  const width = async (value: string) => (await shape(value.trimEnd(), lang, size, true)).width;
  const lines: string[] = [];
  let line = '';
  for (let word of words(text, lang)) {
    if ((await width(line + word)) <= TEXT_WIDTH) {
      line += word;
      continue;
    }
    if (line) lines.push(line.trimEnd());
    // A word that is wider than a line, a class name for example, is cut anywhere.
    while ((await width(word)) > TEXT_WIDTH) {
      let head = [...word];
      while (head.length > 1 && (await width(head.join(''))) > TEXT_WIDTH) head = head.slice(0, -1);
      lines.push(head.join(''));
      word = word.slice(head.join('').length);
    }
    line = word;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

/** The largest size at which the title fits; the longest titles are cut. */
export async function fitTitle(title: string, lang: Lang): Promise<{ size: number; lines: string[] }> {
  for (const [size, max] of [[76, 3], [66, 3], [58, 4], [50, 4]] as const) {
    const lines = await wrap(title, lang, size);
    if (lines.length <= max) return { size, lines };
  }
  const lines = (await wrap(title, lang, 50)).slice(0, 4);
  let last = `${lines[3]}…`;
  while ((await shape(last, lang, 50, true)).width > TEXT_WIDTH) last = `${[...last].slice(0, -2).join('')}…`;
  return { size: 50, lines: [...lines.slice(0, 3), last] };
}

// ---- The picture ----

async function svg({ lang, title, place, category, siteName, host }: Picture): Promise<string> {
  const [h, k] = (await categoryHues()).get(category) ?? [95, 0];
  const tint = oklch(0.938, 0.04 * k, h);
  const mark = oklch(0.89, 0.066 * k, h);
  const plate = oklch(0.36, 0.045 * k, h);
  const ink = oklch(0.27, 0.008, 95);
  const paper = oklch(0.992, 0.001, 95);

  const text = async (value: string, x: number, y: number, size: number, color: string, bold = false, end = false) => {
    const line = await shape(value, lang, size, bold);
    return `<g transform="translate(${(end ? x - line.width : x).toFixed(1)} ${y})" fill="${color}">${line.body}</g>`;
  };

  const logo = (await fs.readFile(path.resolve('public/logo-mark.svg'), 'utf8')).replace(/<\?xml[^>]*>/, '');
  const viewBox = /viewBox="([^"]+)"/.exec(logo)?.[1];
  const inner = logo.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

  const { size, lines } = await fitTitle(title, lang);
  const leading = size * 1.3;
  // The block of the title sits in the middle of the band.
  const top = (place ? 160 : 100) + Math.max(0, (place ? 330 : 390) - lines.length * leading) / 2;

  const parts = [
    `<rect width="${WIDTH}" height="${HEIGHT}" fill="${paper}"/>`,
    `<rect width="${WIDTH}" height="500" fill="${tint}"/>`,
    `<rect y="500" width="${WIDTH}" height="6" fill="${mark}"/>`,
    place ? `<rect x="${MARGIN}" y="62" width="14" height="34" fill="${plate}"/>${await text(place, MARGIN + 30, 90, 30, plate)}` : '',
    ...(await Promise.all(lines.map((line, i) => text(line, MARGIN, Math.round(top + i * leading + size), size, ink, true)))),
    `<svg x="${MARGIN}" y="536" width="60" height="60"${viewBox ? ` viewBox="${viewBox}"` : ''}>${inner}</svg>`,
    await text(siteName, MARGIN + 80, 578, 32, ink, true),
    await text(host, WIDTH - MARGIN, 576, 26, oklch(0.48, 0.01, 95), false, true),
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${parts.join('')}</svg>`;
}

/** PNG of one picture. Kept in `cacheDir` under a name made of everything that shows in it. */
export async function drawPicture(picture: Picture, cacheDir: string): Promise<Buffer> {
  const colours = (await categoryHues()).get(picture.category);
  const key = createHash('sha256').update(JSON.stringify([VERSION, picture, colours])).digest('hex').slice(0, 24);
  const file = path.join(cacheDir, `${key}.png`);
  try {
    return await fs.readFile(file);
  } catch {
    const png = await sharp(Buffer.from(await svg(picture)))
      .png({ palette: true, compressionLevel: 9 })
      .toBuffer();
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(file, png);
    return png;
  }
}
