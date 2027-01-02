import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Folders, levelOf, pathIn } from '../../src/post/folders.ts';
import { pathHint } from '../../src/post/hints.ts';
import type { Meta } from '../../src/post/post-file.ts';
import type { KnownPost } from '../../src/wiki-data.ts';

const post = (path: string, lang: KnownPost['lang'] = 'ko'): KnownPost => ({ path, lang, title: path });
const posts = [
  post('tips/a'), post('dev/intro'), post('dev/Etc/a'), post('dev/MongoDB/a'), post('dev/MongoDB/b'), post('dev/MongoDB/b', 'en'),
  post('dev/Git/a'), post('dev/Java/Spring/a'), post('dev/Java/b'), post('study/digging-deep-into-jvm/a'), post('about'),
];
const folders = new Folders(posts);
const names = (value: string, isTyped = true) => levelOf(folders, value, isTyped).choices.map(({ path }) => path);

describe('folders', () => {
  it('has the order of the wiki', () => {
    assert.deepEqual(folders.children('').map(({ name }) => name), ['dev', 'tips', 'study']);
    assert.deepEqual(folders.children('dev').map(({ name }) => name), ['Git', 'Java', 'MongoDB', 'Etc']);
    assert.deepEqual(folders.children('dev/Git'), []);
  });
  it('counts posts below it, a translated one once, and the folders in it', () => {
    const facts = (parent: string) => folders.children(parent).map(({ name, posts, folders }) => [name, posts, folders]);
    assert.deepEqual(facts(''), [['dev', 7, 4], ['tips', 1, 0], ['study', 1, 1]]);
    assert.deepEqual(facts('dev').slice(1, 3), [['Java', 2, 1], ['MongoDB', 2, 0]]);
  });
  it('knows the spelling of a folder', () => {
    assert.equal(folders.spell('dev/git'), 'dev/Git');
    assert.equal(folders.spell('DEV/git/new/Deep'), 'dev/Git/new/Deep');
    assert.equal(folders.spell('New'), 'New');
    assert.ok(folders.has('dev/Git') && !folders.has('dev/git') && !folders.has('dev/New'));
  });
});

describe('level of a path', () => {
  it('narrows the folders by what is typed', () => {
    assert.deepEqual(names('dev/Mon'), ['dev/MongoDB']);
    assert.deepEqual(names('dev/mon'), ['dev/MongoDB']);
    assert.deepEqual(names('dev/'), ['dev/Git', 'dev/Java', 'dev/MongoDB', 'dev/Etc']);
    assert.deepEqual(names('tips/Mon'), [], 'only inside the folder');
  });
  it('finds a folder by its name and by the name that readers see, also further below', () => {
    for (const query of ['digging', '밑바닥', '밑바다', 'jvm 밑', 'Digging deep']) assert.deepEqual(names(query), ['study/digging-deep-into-jvm'], query);
    assert.deepEqual(names('Spring'), ['dev/Java/Spring']);
    assert.deepEqual(names('dev/기타'), ['dev/Etc']);
  });
  it('tells a search from a file name', () => {
    assert.equal(levelOf(folders, 'dev/Mon', true).fileName, '');
    assert.equal(levelOf(folders, 'dev/git-rebase', true).fileName, 'git-rebase');
    const chosen = levelOf(folders, 'dev/Mon', false);
    assert.deepEqual([chosen.fileName, chosen.choices.length], ['Mon', 4]);
    assert.equal(pathIn('dev/Git', 'a'), 'dev/Git/a');
    assert.equal(pathIn('', 'a'), 'a');
  });
  it('knows a new folder, and the existing one behind another spelling', () => {
    const level = (value: string) => levelOf(folders, value, true);
    assert.deepEqual([level('dev/New/a').isNew, level('dev/New/a').choices], [true, []]);
    assert.deepEqual([level('dev/java/').path, level('dev/java/').isNew], ['dev/Java', false]);
    assert.deepEqual([level('').isNew, level('a').path], [false, '']);
  });
});

describe('hint of the path', () => {
  const meta = { lang: 'ko', title: '', description: '', tags: [] } as unknown as Meta;
  const hint = (path: string) => pathHint({ ...meta, path }, posts);
  it('says that a folder is new, before the file name is there too', () => {
    assert.deepEqual(hint('dev/New/a'), { text: '새 폴더입니다: dev/New', isWarning: false });
    assert.match(hint('dev/New/').text, /^새 폴더입니다: dev\/New\. 파일 이름/);
    assert.doesNotMatch(hint('dev/Git/').text, /새 폴더/);
    assert.doesNotMatch(pathHint({ ...meta, path: 'dev/Git/a' }, []).text, /새 폴더/, 'the folders are not loaded yet');
  });
  it('asks for the folder that exists, also above a new one', () => {
    for (const [path, folder] of [['dev/git/', 'dev/Git'], ['dev/git/a', 'dev/Git'], ['Dev/a', 'dev'], ['dev/git/new/a', 'dev/Git/new']] as const) {
      assert.equal(hint(path).isWarning, true, path);
      assert.ok(hint(path).text.endsWith(`: ${folder}`), hint(path).text);
    }
  });
  it('knows a post with the same path', () => assert.equal(hint('dev/Git/a').text, '이미 있는 글입니다'));
});
