// Finds Korean and English names while they are typed. A syllable that is not finished matches too:
// on the way to "제목" the input method shows "젬" for a moment.
const LEAD = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'];
const VOWEL = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅗㅏ', 'ㅗㅐ', 'ㅗㅣ', 'ㅛ', 'ㅜ', 'ㅜㅓ', 'ㅜㅔ', 'ㅜㅣ', 'ㅠ', 'ㅡ', 'ㅡㅣ', 'ㅣ'];
const TAIL = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
/** Typed alone, these come as one letter. */
const JOINED: Record<string, string> = { ㅘ: 'ㅗㅏ', ㅙ: 'ㅗㅐ', ㅚ: 'ㅗㅣ', ㅝ: 'ㅜㅓ', ㅞ: 'ㅜㅔ', ㅟ: 'ㅜㅣ', ㅢ: 'ㅡㅣ' };

/** Letters as they are typed, in lower case and without spaces: `제목 A` -> `ㅈㅔㅁㅗㄱa` */
export const letters = (text: string): string =>
  [...text.normalize('NFC').toLowerCase().replace(/\s+/g, '')]
    .map((character) => {
      const code = character.charCodeAt(0) - 0xac00;
      if (code < 0 || code > 11171) return JOINED[character] ?? character;
      return `${LEAD[Math.floor(code / 588)]}${VOWEL[Math.floor((code % 588) / 28)]}${TAIL[code % 28]}`;
    })
    .join('');

/** 0 for the best match, undefined for none */
function rank(query: string, names: string[]): number | undefined {
  let best: number | undefined;
  names.forEach((name, i) => {
    const at = name.indexOf(query);
    if (at < 0) return;
    const score = (at === 0 ? 0 : 100) + Math.min(i, 9) * 10 + (name.length === query.length ? 0 : 1);
    if (best === undefined || score < best) best = score;
  });
  return best;
}

/** The items with a matching name, the best first; all of them for an empty query. */
export function search<T>(query: string, items: readonly T[], names: (item: T) => string[], max = Infinity): T[] {
  const wanted = letters(query);
  if (!wanted) return items.slice(0, max);
  return items
    .flatMap((item, i) => {
      const score = rank(wanted, names(item).map(letters));
      return score === undefined ? [] : [{ item, i, score }];
    })
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .slice(0, max)
    .map(({ item }) => item);
}
