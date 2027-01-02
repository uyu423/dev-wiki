import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { LANGS } from '../../src/i18n/langs.ts';
import { FALLBACKS, fallbackCss, fontCss, fontFiles, preloadFiles } from '../../src/lib/fonts.ts';

const base = fs.readFileSync('src/styles/base.css', 'utf8');
const stack = (lang: string): string => base.split('\n').find((line) => line.startsWith('html') && line.includes(`:lang(${lang})`) && line.includes('--font:')) ?? '';

describe('fonts', () => {
  it('has a stand-in of the same size for the time before the web font, and uses it', async () => {
    for (const lang of LANGS) {
      const css = await fontCss(lang, '/files');
      for (const { name, latin } of FALLBACKS[lang]) {
        assert.ok(stack(lang).includes(`"${name}"`), `${name} is in the stack of ${lang}`);
        const faces = css.split('\n').filter((face) => face.includes(`font-family:"${name}"`));
        assert.deepEqual(faces.map((face) => /font-weight:(\d+)/.exec(face)?.[1]), latin ? ['400', '700', '400', '700'] : ['400', '700']);
        // Latin text has its own size after the rules for the other script, because the later rule wins
        assert.deepEqual(faces.map((face) => face.includes('unicode-range:U+0-24F')), faces.map((_, i) => i > 1));
        for (const face of faces) {
          assert.match(face, /src:local\("[^"]+"\)/);
          assert.match(face, /size-adjust:[\d.]+%;ascent-override:[\d.]+%;descent-override:[\d.]+%/);
          assert.doesNotMatch(face, /url\(/);
        }
      }
    }
    for (const font of ['Malgun Gothic', 'AppleSDGothicNeo-Regular', 'Noto Sans CJK KR']) assert.ok(fallbackCss('ko').includes(`local("${font}")`), font);
  });
  it('prefers the Chinese font of the system to the web font', () => {
    const at = (name: string) => stack('zh').indexOf(`"${name}"`);
    for (const name of ['PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Noto Sans CJK SC Local']) {
      assert.ok(at(name) > 0 && at(name) < at('Noto Sans SC'), name);
    }
  });
  it('preloads few files, all of the page language', async () => {
    const files = await fontFiles();
    for (const lang of LANGS) {
      const css = await fontCss(lang, '/files');
      for (const kind of ['home', 'post'] as const) {
        const names = await preloadFiles(lang, kind);
        assert.ok(names.length >= 2 && names.length <= 6, `${lang} ${kind}: ${names.length}`);
        for (const name of names) assert.ok(files.has(name) && css.includes(name), name);
      }
    }
    assert.ok(!(await preloadFiles('zh', 'post')).some((name) => name.startsWith('noto-sans-sc')), 'the system may have a Chinese font');
  });
});
