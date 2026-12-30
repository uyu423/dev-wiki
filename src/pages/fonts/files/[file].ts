import fs from 'node:fs/promises';
import type { APIRoute, GetStaticPaths } from 'astro';
import { fontFiles } from '../../../lib/fonts.ts';

export const getStaticPaths: GetStaticPaths = async () =>
  [...(await fontFiles())].map(([file, source]) => ({ params: { file }, props: { source } }));

export const GET: APIRoute<{ source: string }> = async ({ props }) =>
  new Response(new Uint8Array(await fs.readFile(props.source)), { headers: { 'Content-Type': 'font/woff2' } });
