import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { highlightTree, tagHighlighter, tags } from '@lezer/highlight';
import { shikiLanguage } from '../../../../src/markdown/rehype-wiki.ts';
import { look, postSyntax } from '../../src/editor/highlight.ts';
import { findLanguage } from '../../src/editor/languages.ts';
import { slashCommand } from '../../src/editor/slash.ts';

const treeIn = (state: EditorState) => {
  const tree = ensureSyntaxTree(state, state.doc.length, 2000);
  assert.ok(tree, 'the parser did not finish');
  return tree;
};
const stateOf = (doc: string): EditorState => {
  const state = EditorState.create({ doc, extensions: [postSyntax] });
  treeIn(state);
  return state;
};
const treeOf = (doc: string) => treeIn(stateOf(doc));
/** The text of every node of a kind */
function nodes(doc: string, name: string): string[] {
  const found: string[] = [];
  treeOf(doc).iterate({ enter: (node) => void (node.name === name && found.push(doc.slice(node.from, node.to))) });
  return found;
}
const kinds = tagHighlighter([
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], class: 'keyword' },
  { tag: [tags.string, tags.special(tags.string)], class: 'string' },
  { tag: tags.number, class: 'number' },
  { tag: tags.comment, class: 'comment' },
  { tag: [tags.function(tags.variableName), tags.function(tags.definition(tags.variableName))], class: 'function' },
  { tag: tags.standard(tags.variableName), class: 'builtin' },
  { tag: tags.special(tags.variableName), class: 'variable' },
  { tag: tags.typeName, class: 'type' },
  { tag: tags.tagName, class: 'tag' },
  { tag: tags.definition(tags.propertyName), class: 'key' },
  { tag: tags.inserted, class: 'inserted' },
  { tag: tags.deleted, class: 'deleted' },
]);
/** `kind:text` of what is told apart in a fence, when its language is there */
async function code(name: string, source: string): Promise<string[]> {
  await findLanguage(name)?.load();
  const doc = `\`\`\`${name}\n${source}\n\`\`\`\n`;
  const from = doc.indexOf('\n') + 1;
  const found: string[] = [];
  highlightTree(treeOf(doc), kinds, (a, b, kind) => found.push(`${kind}:${doc.slice(a, b)}`), from, from + source.length);
  return found;
}

describe('the syntax of posts', () => {
  it('knows the five alerts, in any case and only at the start', () => {
    for (const kind of ['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']) {
      assert.deepEqual(nodes(`> [!${kind}]\n> 글`, `Alert${kind.toLowerCase()}`), [`[!${kind}]`]);
    }
    assert.deepEqual(nodes('> [!note]\n> 글', 'Alertnote'), ['[!note]']);
    assert.deepEqual(nodes('> 글 [!NOTE]', 'Alertnote'), []);
    assert.deepEqual(nodes('> [!OTHER]', 'Alertnote'), []);
  });
  it('colours an alert in a quote only', () => {
    const count = (doc: string): number => {
      const at = doc.indexOf('[!');
      let found = 0;
      highlightTree(treeOf(doc), look, () => found++, at, at + 7);
      return found;
    };
    assert.equal(count('> [!NOTE]\n> 글'), 1);
    assert.equal(count('[!NOTE]'), 0);
  });
  it('knows formulas in a line, by marks of the same length', () => {
    assert.deepEqual(nodes('값은 $a_1 * b$ 이고 $$c$$ 이다', 'InlineMath'), ['$a_1 * b$', '$$c$$']);
    assert.deepEqual(nodes('$a *b* c$', 'Emphasis'), []);
    assert.deepEqual(nodes('가격은 $5 이다', 'InlineMath'), []);
    assert.deepEqual(nodes('\\$5 와 \\$6', 'InlineMath'), []);
    assert.deepEqual(nodes('`$a$`', 'InlineMath'), []);
  });
  it('knows blocks of formulas, also in quotes and without an end', () => {
    assert.deepEqual(nodes('앞\n$$\na *b* c\n\nd\n$$\n뒤 *나*', 'BlockMath'), ['$$\na *b* c\n\nd\n$$']);
    assert.deepEqual(nodes('$$\na *b* c\n$$\n뒤 *나*', 'Emphasis'), ['*나*']);
    assert.deepEqual(nodes('> $$\n> a\n> $$\n> 글\n\n*뒤*', 'BlockMath'), ['$$\n> a\n> $$']);
    assert.deepEqual(nodes('> $$\n> a\n\n*뒤*', 'Emphasis'), ['*뒤*']);
    assert.deepEqual(nodes('$$\na', 'BlockMath'), ['$$\na']);
  });
  it('knows footnotes and their texts', () => {
    assert.deepEqual(nodes('글[^1] 과 [^긴-이름]\n\n[^1]: 설명 글', 'Footnote'), ['[^1]', '[^긴-이름]', '[^1]']);
    assert.deepEqual(nodes('[글자](https://x.dev) [a ^b]', 'Footnote'), []);
    assert.deepEqual(nodes('글[^1]\n\n[^1]: 설명\n[^2]: **둘**', 'URL'), []);
    assert.deepEqual(nodes('[^2]: **둘**', 'StrongEmphasis'), ['**둘**']);
    assert.deepEqual(nodes('[a]: https://x.dev', 'URL'), ['https://x.dev']);
  });
  it('reads a changed text as it reads a new one', () => {
    const doc = '# 가\n\n> [!TIP]\n> 글 $a$\n\n$$\nx\n$$\n\n```js\nlet a = 1\n```\n\n끝[^1]\n';
    const state = stateOf(doc);
    for (const [at, text] of [[doc.indexOf('x'), 'y '], [doc.indexOf('글'), '$b$ '], [doc.lastIndexOf('$$'), '가\n'], [0, '$$\n']] as const) {
      const next = state.update({ changes: { from: at, insert: text } }).state;
      assert.equal(String(treeIn(next)), String(treeOf(String(next.doc))), text);
    }
  });
});

describe('the languages of code', () => {
  const names: Record<string, string> = {
    bash: 'bash', sh: 'bash', java: 'java', kt: 'kotlin', kotlin: 'kotlin', Kotlin: 'kotlin', python: 'python', py: 'python', mermaid: 'mermaid', json: 'json',
    javascript: 'javascript', js: 'javascript', typescript: 'typescript', ts: 'typescript', yaml: 'yaml', yml: 'yaml', nginx: 'nginx', xml: 'xml', sql: 'sql',
    dockerfile: 'dockerfile', diff: 'diff', c: 'c', cpp: 'cpp', html: 'html', css: 'css',
  };
  it('are found by the names that the wiki uses, which the preview knows too', () => {
    for (const [name, id] of Object.entries(names)) {
      assert.equal(findLanguage(name)?.name, id, name);
      assert.notEqual(shikiLanguage(name), 'text', name);
    }
  });
  it('are not guessed from a part of a name', () => {
    for (const name of ['', 'text', 'plaintext', 'objective-c', 'javascripts', 'constructor']) assert.equal(findLanguage(name), undefined, name);
    assert.deepEqual(nodes('```text\nclass A\n```', 'CodeText'), ['class A']);
  });
  const samples: Record<string, [source: string, expected: string[]]> = {
    bash: ['git add . # 글', ['builtin:git', 'comment:# 글']],
    sh: ['echo "a" "$B" $C', ['builtin:echo', 'string:"a"', 'variable:$B', 'variable:$C']],
    java: ['class A { int b = 1; void go() {} }', ['keyword:class', 'number:1', 'function:go']],
    kt: ['fun go(a: Int) = Box("x") // 글', ['keyword:fun', 'function:go', 'type:Int', 'type:Box', 'string:"x"', 'comment:// 글']],
    kotlin: ['sealed interface Shape', ['keyword:sealed', 'keyword:interface', 'type:Shape']],
    python: ['def go(): return 1', ['keyword:def', 'function:go', 'number:1']],
    mermaid: ['flowchart LR\n  A[처음 값] --> B\n  %% 글', ['keyword:flowchart', 'string:처음 값', 'comment:%% 글']],
    json: ['{"a": "b", "c": 1}', ['key:"a"', 'string:"b"', 'number:1']],
    javascript: ['const a = "b"', ['keyword:const', 'string:"b"']],
    js: ['go(1)', ['function:go', 'number:1']],
    typescript: ['type A = string', ['keyword:type', 'type:A']],
    yaml: ['a: "b" # 글', ['key:a', 'string:"b"', 'comment:# 글']],
    nginx: ['server {\n  listen 80;\n} # 글', ['keyword:server', 'comment:# 글']],
    xml: ['<a b="c"/>', ['tag:a', 'string:"c"']],
    sql: ["SELECT 1 FROM a WHERE b = 'c'", ['keyword:SELECT', 'number:1', "string:'c'"]],
    dockerfile: ['FROM node:24\n# 글', ['keyword:FROM', 'comment:# 글']],
    diff: ['-a\n+b', ['deleted:-a', 'inserted:+b']],
  };
  for (const [name, [source, expected]] of Object.entries(samples)) {
    it(`tell the parts of ${name} apart`, async () => {
      const found = await code(name, source);
      for (const one of expected) assert.ok(found.includes(one), `${one} is not in ${found.join(' | ')}`);
    });
  }
  it('work in markdown in markdown', async () => {
    await findLanguage('js')!.load();
    const doc = '````markdown\n## 제목\n\n```js\nlet a\n```\n````\n';
    const nameOf = (text: string): string => treeOf(doc).resolveInner(doc.indexOf(text) + 1, -1).name;
    assert.equal(nameOf('제목'), 'ATXHeading2');
    assert.equal(nameOf('a\n`'), 'VariableDefinition');
  });
});

describe('the / menu beside code with a language', () => {
  const at = (text: string) => slashCommand(stateOf(text.replace('‹', '')), text.indexOf('‹'));
  it('stays closed while the language is on its way', () => {
    // No other test loads this one.
    assert.equal(findLanguage('css')!.support, undefined);
    assert.equal(at('```css\na /‹\n```'), undefined);
  });
  it('stays closed when the language is there', async () => {
    const bodies = {
      java: 'class A {\n  /‹\n}', kt: 'val a = 1\n/‹', bash: 'ls /‹', js: '/‹', python: '/‹', markdown: '글 /‹\n\n- 가', yaml: 'a: /‹', json: '/‹', xml: '<a>\n/‹\n</a>',
      sql: '/‹', nginx: '/‹', html: '<p>글 /‹</p>', text: '/‹', mermaid: 'graph\n/‹',
    };
    for (const [name, body] of Object.entries(bodies)) {
      await findLanguage(name)?.load();
      const open = `\`\`\`${name}\n${body}`;
      for (const source of [`${open}\n\`\`\`\n`, open, `- 가\n\n  ${`${open}\n\`\`\``.replaceAll('\n', '\n  ')}`]) assert.equal(at(source), undefined, source);
    }
  });
  it('opens before and after the code, in alerts and beside formulas', () => {
    const code = '```java\nclass A {}\n```';
    for (const source of [`/‹\n\n${code}`, `${code}\n\n/‹`, `${code}\n/‹`, '> [!NOTE]\n> /‹', '- /‹', '글[^1] /‹', '$a$ /‹']) assert.equal(at(source)?.query, '', source);
  });
});
