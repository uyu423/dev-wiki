// The markdown source of each post, at its address plus `.md`.
import { getCollection } from 'astro:content';
import type { APIRoute } from 'astro';
import { siteConfig } from '../../../site.config.ts';
import { absolute } from '../../lib/content.ts';
import { absoluteLinks, linkResolver } from '../../lib/markdown-export.ts';
import { parseEntryPath } from '../../lib/site-index.ts';
import { postPath } from '../../lib/urls.ts';

export async function getStaticPaths() {
  const entries = await getCollection('posts', ({ data }) => !data.draft);
  return entries.map((entry) => ({ params: parseEntryPath(entry.id), props: { entry } }));
}

type Props = Awaited<ReturnType<typeof getStaticPaths>>[number]['props'];

export const GET: APIRoute = ({ props }) => {
  const { entry } = props as Props;
  const { lang, path } = parseEntryPath(entry.id);
  const { title, description, createdAt, updatedAt } = entry.data;
  const url = absolute(postPath(lang, path));
  const resolve = linkResolver(url, siteConfig.origin, siteConfig.base);
  const head = [
    `# ${title}`,
    '',
    ...(description ? [`> ${description}`, ''] : []),
    `- Published: ${createdAt.toISOString()}`,
    `- Updated: ${updatedAt.toISOString()}`,
    `- Canonical: ${url}`,
  ].join('\n');
  return new Response(`${head}\n\n${absoluteLinks(entry.body ?? '', resolve).trim()}\n`, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
