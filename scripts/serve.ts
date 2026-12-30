// Serves a build the way GitHub Pages does: /x answers with x.html, anything unknown with 404.html.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parseSiteUrl } from '../site.config.ts';

export const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};
const isFile = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

/** The file for a path inside the site, or undefined. Case matters, as on GitHub Pages. */
export function resolveFile(dir: string, pathname: string): string | undefined {
  const file = path.join(dir, decodeURIComponent(pathname));
  if (!file.startsWith(path.resolve(dir))) return undefined;
  if (pathname.endsWith('/')) return isFile(path.join(file, 'index.html')) ? path.join(file, 'index.html') : undefined;
  return [file, `${file}.html`].find(isFile);
}

export function serve(dir: string, base: string, port = 0): Promise<{ url: string; close: () => void }> {
  const root = path.resolve(dir);
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (pathname === base && base) {
      response.writeHead(301, { Location: `${base}/` }).end();
      return;
    }
    const found = pathname.startsWith(`${base}/`) ? resolveFile(root, pathname.slice(base.length)) : undefined;
    const file = found ?? path.join(root, '404.html');
    response.writeHead(found ? 200 : 404, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const actual = typeof address === 'object' && address ? address.port : port;
      resolve({ url: `http://127.0.0.1:${actual}${base}`, close: () => server.close() });
    });
  });
}

if (import.meta.main) {
  const { base } = parseSiteUrl(process.env.SITE_URL);
  const { url } = await serve(process.env.OUT_DIR || 'dist', base, Number(process.env.PORT) || 4321);
  console.log(`${url}/`);
}
