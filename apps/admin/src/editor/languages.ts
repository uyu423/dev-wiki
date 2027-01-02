// The languages inside code fences. A post loads only those that it uses.
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { LanguageDescription, LanguageSupport, StreamLanguage, type StreamParser } from '@codemirror/language';
import { styleTags, tags } from '@lezer/highlight';

const stream = <State>(parser: StreamParser<State>): LanguageSupport => new LanguageSupport(StreamLanguage.define(parser));
const PLAIN = { token: (input: { skipToEnd: () => void }) => (input.skipToEnd(), null) };

/** The mode for Kotlin calls every declared name `def` and every other name `variable`. The text around tells more. */
function kotlinNames<State>(parser: StreamParser<State>): StreamParser<State> {
  return {
    ...parser,
    tokenTable: { meta: tags.annotation },
    token(input, state) {
      const token = parser.token(input, state);
      if (token !== 'def' && token !== 'variable') return token;
      const before = input.string.slice(0, input.start);
      if (/\bfun\s+(?:<[^>]*>\s*)?(?:[\w<>?]+\.)?$/.test(before)) return 'variableName.function';
      if (/^[A-Z]/.test(input.current())) return 'typeName';
      return token === 'variable' && input.peek() === '(' ? 'variableName.function' : 'variableName';
    },
  };
}

const clike = () => import('@codemirror/legacy-modes/mode/clike');

const language = (name: string, alias: string[], load: () => Promise<LanguageSupport>): LanguageDescription =>
  LanguageDescription.of({
    name,
    alias,
    // Without a connection the code stays plain. Another try would come with every key.
    load: () => load().catch(() => stream(PLAIN)),
  });

// The names are those of Shiki, which colours the preview.
const LANGUAGES = [
  language('bash', ['sh', 'shell', 'zsh'], async () => {
    const { shell } = await import('@codemirror/legacy-modes/mode/shell');
    return stream({
      ...shell,
      // `def` is `$NAME`. A token table cannot give another meaning to the names that CodeMirror knows.
      token(input, state) {
        const token = shell.token(input, state);
        return token === 'def' ? 'variableName.special' : token;
      },
    });
  }),
  language('java', [], async () => {
    const { javaLanguage } = await import('@codemirror/lang-java');
    const method = tags.function(tags.definition(tags.variableName));
    return new LanguageSupport(javaLanguage.configure({ props: [styleTags({ 'MethodDeclaration/Definition': method })] }));
  }),
  language('kotlin', ['kt', 'kts'], async () => stream(kotlinNames((await clike()).kotlin))),
  language('python', ['py'], async () => (await import('@codemirror/lang-python')).python()),
  language('mermaid', ['mmd'], async () => stream((await import('./mermaid.ts')).mermaid)),
  language('json', [], async () => {
    const { jsonLanguage } = await import('@codemirror/lang-json');
    // As the keys of YAML
    return new LanguageSupport(jsonLanguage.configure({ props: [styleTags({ PropertyName: tags.definition(tags.propertyName) })] }));
  }),
  language('yaml', ['yml'], async () => (await import('@codemirror/lang-yaml')).yaml()),
  language('nginx', [], async () => stream((await import('@codemirror/legacy-modes/mode/nginx')).nginx)),
  language('xml', [], async () => (await import('@codemirror/lang-xml')).xml()),
  language('sql', [], async () => (await import('@codemirror/lang-sql')).sql()),
  language('dockerfile', ['docker'], async () => stream((await import('@codemirror/legacy-modes/mode/dockerfile')).dockerFile)),
  language('diff', [], async () => stream((await import('@codemirror/legacy-modes/mode/diff')).diff)),
  // In the same file as Kotlin
  language('c', [], async () => stream((await clike()).c)),
  language('cpp', ['c++'], async () => stream((await clike()).cpp)),
  // Already there: the markdown language reads the HTML in posts with them.
  language('javascript', ['js', 'mjs', 'cjs', 'jsx'], async () => javascript({ jsx: true })),
  language('typescript', ['ts', 'mts', 'cts'], async () => javascript({ typescript: true })),
  language('tsx', [], async () => javascript({ typescript: true, jsx: true })),
  language('html', [], async () => html()),
  language('css', [], async () => css()),
];

const BY_NAME = new Map(LANGUAGES.flatMap((entry) => [entry.name, ...entry.alias].map((name) => [name, entry] as const)));

/** By the whole name. CodeMirror's own search would take `c` out of `objective-c`. */
export const findLanguage = (name: string): LanguageDescription | undefined => BY_NAME.get(name.toLowerCase());
