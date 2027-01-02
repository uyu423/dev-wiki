import { rehypeHeadingIds, unified } from '@astrojs/markdown-remark';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import { remarkAlert } from 'remark-github-blockquote-alert';
import remarkMath from 'remark-math';
import { rehypeWiki, type WikiOptions } from './rehype-wiki.ts';
import { remarkCodeMeta } from './remark-code-meta.ts';
import { remarkGitHub } from './remark-github.ts';

export const wikiMarkdown = (options: WikiOptions) =>
  unified({
    smartypants: false,
    remarkPlugins: [remarkMath, remarkGitHub, remarkAlert, remarkCodeMeta],
    remarkRehype: { clobberPrefix: '' },
    rehypePlugins: [rehypeRaw, rehypeHeadingIds, [rehypeKatex, { output: 'mathml' }], [rehypeWiki, options]],
  });
