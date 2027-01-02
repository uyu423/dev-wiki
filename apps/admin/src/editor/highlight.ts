// What the editor can tell apart in a post, and how it looks. The colours are in app.css (`--syn-*`).
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, indentService, syntaxHighlighting, syntaxTree, type LanguageSupport } from '@codemirror/language';
import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view';
import { styleTags, Tag, tags } from '@lezer/highlight';
import type { MarkdownConfig } from '@lezer/markdown';
import { findLanguage } from './languages.ts';

const ALERTS = ['note', 'tip', 'important', 'warning', 'caution'] as const;
const alertNode = (kind: string): string => `Alert${kind}`;
const alertTags = Object.fromEntries(ALERTS.map((kind) => [kind, Tag.define()])) as Record<(typeof ALERTS)[number], Tag>;
const own = { code: Tag.define(), image: Tag.define(), footnote: Tag.define(), math: Tag.define(), fence: Tag.define(), blockMark: Tag.define() };

const DOLLAR = 36;
const BRACKET = 91;
const MATH_FENCE = /^(\${2,})[^$]*$/;

/** What the wiki adds to GitHub's markdown, and finer names for some marks */
const wikiSyntax: MarkdownConfig = {
  defineNodes: ['InlineMath', { name: 'BlockMath', block: true }, 'Footnote', ...ALERTS.map(alertNode)],
  props: [
    styleTags({
      InlineCode: own.code,
      CodeInfo: own.fence,
      'InlineMath BlockMath': own.math,
      'Footnote LinkLabel': own.footnote,
      'Image/LinkMark': own.image,
      'ListMark TaskMarker QuoteMark': own.blockMark,
      ...Object.fromEntries(ALERTS.map((kind) => [`Blockquote/Paragraph/${alertNode(kind)}`, alertTags[kind]])),
    }),
  ],
  parseInline: [
    {
      // As long as the marks on both sides are equal, like inline code
      name: 'InlineMath',
      after: 'Escape',
      parse(cx, next, pos) {
        if (next !== DOLLAR) return -1;
        const rest = cx.slice(pos, cx.end);
        const mark = /^\$+/.exec(rest)![0];
        for (const { 0: run, index } of rest.slice(mark.length).matchAll(/\$+/g)) {
          if (run === mark) return cx.addElement(cx.elt('InlineMath', pos, pos + mark.length + index + run.length));
        }
        return pos + mark.length;
      },
    },
    {
      name: 'Footnote',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== BRACKET) return -1;
        const text = cx.slice(pos, Math.min(cx.end, pos + 100));
        const note = /^\[\^[^\]\s]+\]/.exec(text);
        if (note) return cx.addElement(cx.elt('Footnote', pos, pos + note[0].length));
        const alert = pos === cx.offset ? /^\[!(note|tip|important|warning|caution)\]/i.exec(text) : null;
        return alert ? cx.addElement(cx.elt(alertNode(alert[1]!.toLowerCase()), pos, pos + alert[0].length)) : -1;
      },
    },
  ],
  parseBlock: [
    {
      // `[^1]: word` would be a link with the address `word`.
      name: 'FootnoteText',
      before: 'FencedCode',
      parse(cx, line) {
        const text = line.text.slice(line.pos);
        if (line.next !== BRACKET || !/^\[\^[^\]\s]+\]:/.test(text)) return false;
        const from = cx.lineStart + line.pos;
        cx.addElement(cx.elt('Paragraph', from, from + text.length, cx.parser.parseInline(text, from)));
        cx.nextLine();
        return true;
      },
    },
    {
      name: 'BlockMath',
      before: 'FencedCode',
      parse(cx, line) {
        const mark = line.next === DOLLAR ? MATH_FENCE.exec(line.text.slice(line.pos))?.[1] : undefined;
        if (!mark) return false;
        const from = cx.lineStart + line.pos;
        const { depth } = cx;
        // The types leave `depth` of a line out: how many of the quotes and lists around go on in it.
        const goesOn = (): boolean => (line as unknown as { depth: number }).depth >= depth;
        const marks = [];
        while (cx.nextLine() && goesOn()) {
          marks.push(...line.markers);
          const end = /^(\${2,})\s*$/.exec(line.text.slice(line.pos))?.[1];
          if (end && end.length >= mark.length) {
            cx.nextLine();
            break;
          }
        }
        cx.addElement(cx.elt('BlockMath', from, cx.prevLineEnd(), marks));
        return true;
      },
      endLeaf: (_, line) => line.next === DOLLAR && MATH_FENCE.test(line.text.slice(line.pos)),
    },
  ],
};

export const postMarkdown: LanguageSupport = markdown({
  base: markdownLanguage,
  extensions: wikiSyntax,
  completeHTMLTags: false,
  codeLanguages: (name) => (/^(?:markdown|md)$/i.test(name) ? postMarkdown.language : (findLanguage(name) ?? null)),
});

// Later rules win over earlier ones where a piece of text has two.
export const look = HighlightStyle.define([
  // ---- Markdown. The text itself keeps the colour of text. ----
  { tag: tags.heading, fontWeight: '700' }, // of a table
  // No other size: rows of another height would not fit the numbers. A border does not count for the height.
  { tag: tags.heading1, color: 'var(--syn-blue)', fontWeight: '700', borderBottom: '3px double var(--syn-blue)' },
  { tag: tags.heading2, color: 'var(--syn-blue)', fontWeight: '700', borderBottom: '2px solid var(--syn-blue)' },
  { tag: tags.heading3, color: 'var(--syn-blue)', fontWeight: '700', borderBottom: '1px solid var(--syn-blue)' },
  { tag: [tags.heading4, tags.heading5, tags.heading6], color: 'var(--syn-blue)', fontWeight: '700' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: own.code, backgroundColor: 'var(--code-inline)' },
  { tag: [tags.link, own.footnote], color: 'var(--syn-purple)' },
  // ---- Code and HTML, close to the themes of the preview ----
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.deleted], color: 'var(--syn-red)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.number, tags.bool, tags.null, tags.atom, tags.escape, tags.character], color: 'var(--syn-blue)' },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.function(tags.definition(tags.variableName)), tags.standard(tags.variableName), tags.macroName],
    color: 'var(--syn-purple)',
  },
  { tag: [tags.typeName, tags.className, tags.annotation, tags.special(tags.variableName)], color: 'var(--syn-orange)' },
  { tag: [tags.tagName, tags.attributeName, tags.definition(tags.propertyName), tags.inserted], color: 'var(--syn-green)' },
  // ---- Marks ----
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.comment, tags.documentMeta], color: 'var(--syn-grey)' },
  { tag: tags.url, color: 'var(--syn-grey)', textDecoration: 'underline', textDecorationColor: 'var(--link-line)' },
  { tag: own.image, color: 'var(--syn-purple)', fontWeight: '700' },
  { tag: own.blockMark, color: 'var(--syn-orange)', fontWeight: '700' },
  { tag: [own.fence, own.math], color: 'var(--syn-green)' },
  ...ALERTS.map((kind) => ({ tag: alertTags[kind], color: `var(--${kind})`, fontWeight: '700' })),
]);

const codeLine = Decoration.line({ class: 'cm-code-line' });

/** The ground behind code blocks, over the whole width as in the preview */
const codeLines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = this.build(update.view);
    }
    build({ state, visibleRanges }: EditorView): DecorationSet {
      const builder = new RangeSetBuilder<Decoration>();
      let last = -1;
      for (const { from, to } of visibleRanges) {
        syntaxTree(state).iterate({
          from,
          to,
          enter(node) {
            if (node.name !== 'FencedCode' && node.name !== 'CodeBlock') return node.type.isTop || /^(?:Blockquote|BulletList|OrderedList|ListItem)$/.test(node.name);
            const end = Math.min(node.to, to);
            for (let line = state.doc.lineAt(Math.max(node.from, from)); ; line = state.doc.line(line.number + 1)) {
              if (line.from > last) builder.add(line.from, line.from, codeLine);
              last = Math.max(last, line.from);
              if (line.to >= end) break;
            }
            return false;
          },
        });
      }
      return builder.finish();
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export const postSyntax: Extension = [
  postMarkdown,
  syntaxHighlighting(look),
  codeLines,
  // A new line starts below the last one, as before the code had languages. Each would bring its own idea of indentation.
  indentService.of(() => null),
];
