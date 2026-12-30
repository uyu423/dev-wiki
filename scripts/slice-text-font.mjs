// Slices NanumSquare Neo, the Korean text font (390 KB for each weight), by unicode-range, so that a page
// loads only the parts it uses. The result is committed; run it again only for a new version of the font:
//   1. https://campaign.naver.com/nanumsquare_neo/download/NaverNanumSquareNeo.zip
//   2. pnpm fonts:text <path of NanumSquareNeo-Variable.ttf>
//
// The font is under the OFL with the Reserved Font Name "NanumSquareNeo". A subset is a modified version and
// must not carry that name, so the slices are called "WikiSans" (padded to the same length in the name table).
import fs from 'node:fs';
import subsetFont from 'subset-font';

const OUT = 'src/assets/fonts/wiki-sans/';
/** CSS weight -> weight on the axis of the variable font. The Regular of the family is too thin for text
    and its Bold is about 500, so both are taken from between the ready-made weights. */
const WEIGHTS = { 400: 450, 700: 750 };
const FROM = 'NanumSquare';
const TO = 'WikiSansTxt';
const from = process.argv[2];
if (!from) throw new Error('Usage: pnpm fonts:text <path of NanumSquareNeo-Variable.ttf>');

const expand = (ranges) =>
  ranges.split(',').flatMap((part) => {
    const [a, b = a] = part.trim().replace(/^U\+/i, '').split('-').map((x) => parseInt(x, 16));
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  });
const compact = (points) => {
  const out = [];
  for (const p of [...points].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && p === last[1] + 1) last[1] = p;
    else out.push([p, p]);
  }
  const hex = (n) => n.toString(16).toUpperCase();
  return out.map(([a, b]) => (a === b ? `U+${hex(a)}` : `U+${hex(a)}-${hex(b)}`)).join(',');
};

/** Code points in the cmap table (formats 4 and 12) of a TTF */
function codePoints(font) {
  const tables = font.readUInt16BE(4);
  let cmap = 0;
  for (let i = 0; i < tables; i++) if (font.toString('latin1', 12 + i * 16, 16 + i * 16) === 'cmap') cmap = font.readUInt32BE(20 + i * 16);
  const found = new Set();
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const at = cmap + font.readUInt32BE(cmap + 8 + i * 8);
    const format = font.readUInt16BE(at);
    if (format === 12) {
      for (let g = 0; g < font.readUInt32BE(at + 12); g++) {
        for (let c = font.readUInt32BE(at + 16 + g * 12); c <= font.readUInt32BE(at + 20 + g * 12); c++) found.add(c);
      }
    } else if (format === 4) {
      const size = font.readUInt16BE(at + 6);
      for (let s = 0; s < size; s += 2) {
        const end = font.readUInt16BE(at + 14 + s);
        const start = font.readUInt16BE(at + 16 + size + s);
        const delta = font.readUInt16BE(at + 16 + size * 2 + s);
        const rangeAt = at + 16 + size * 3 + s;
        const range = font.readUInt16BE(rangeAt);
        for (let c = start; c <= end && c < 0xffff; c++) {
          const glyph = range ? font.readUInt16BE(rangeAt + range + (c - start) * 2) : (c + delta) & 0xffff;
          if (glyph) found.add(c);
        }
      }
    }
  }
  return found;
}

const wide = (s) => [...s].map((c) => `\0${c}`).join('');
const rename = (buffer) =>
  Buffer.from(buffer.toString('latin1').replaceAll(FROM, TO).replaceAll(wide(FROM), wide(TO)), 'latin1');

// The slices of Google Fonts for Korean: syllables that are used together lie in the same file.
const plan = [...fs.readFileSync('node_modules/@fontsource/gothic-a1/400.css', 'utf8').matchAll(/unicode-range:\s*([^;]+);/g)].map((m) => expand(m[1]));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(`${OUT}files`, { recursive: true });
const source = fs.readFileSync(from);
for (const [weight, wght] of Object.entries(WEIGHTS)) {
  const left = codePoints(source);
  const slices = [];
  // The last ones of the plan are the most common: Latin first, so that no rare slice takes its characters.
  for (const points of plan.toReversed()) {
    const own = points.filter((c) => left.delete(c));
    if (own.length) slices.push(own);
  }
  const rest = [...left].filter((c) => c > 32);
  if (rest.length) slices.push(rest);

  let css = '';
  let total = 0;
  for (const [i, points] of slices.entries()) {
    const sfnt = await subsetFont(source, String.fromCodePoint(...points), { targetFormat: 'sfnt', variationAxes: { wght } });
    const woff2 = await subsetFont(rename(sfnt), undefined, { keepAllGlyphs: true, targetFormat: 'woff2' });
    const back = (await subsetFont(woff2, undefined, { keepAllGlyphs: true, targetFormat: 'sfnt' })).toString('latin1').replaceAll('\0', '');
    if (back.includes(FROM)) throw new Error('The reserved name is still in the font');
    const name = `wiki-sans-${i}-${weight}.woff2`;
    fs.writeFileSync(`${OUT}files/${name}`, woff2);
    total += woff2.length;
    css += `@font-face {font-family: "WikiSans";font-style: normal;font-display: swap;font-weight: ${weight};src: url(./files/${name}) format("woff2");unicode-range: ${compact(points)};}\n`;
  }
  fs.writeFileSync(`${OUT}${weight}.css`, css);
  console.log(weight, slices.length, 'files', total, 'bytes', slices.flat().length, 'characters');
}
