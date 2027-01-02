// Serves the finished build under /wiki-editor/: `pnpm preview`, or `pnpm preview --host=0.0.0.0 --port=4329`
// to open it from another computer of the same network.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { resolveFile, TYPES } from '../../../scripts/serve.ts';

const BASE = '/wiki-editor';
const DIST = path.resolve(import.meta.dirname, '../dist');

export interface Served {
  port: number;
  close: () => void;
}

/** `onSent` hears the size of each answer, for the measurements. */
export function serveEditor(host = '127.0.0.1', port = 0, onSent?: (pathname: string, bytes: number) => void): Promise<Served> {
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (pathname === BASE || pathname === '/') {
      response.writeHead(302, { Location: `${BASE}/` }).end();
      return;
    }
    let file: string | undefined;
    try {
      file = pathname.startsWith(`${BASE}/`) ? resolveFile(DIST, pathname.slice(BASE.length)) : undefined;
    } catch {
      // `%` that is no escape
    }
    if (!file) {
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    const content = fs.readFileSync(file);
    onSent?.(pathname, content.length);
    response
      .writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        // The names in assets/ change with their content, the others do not.
        'Cache-Control': pathname.includes('/assets/') ? 'max-age=31536000, immutable' : 'no-cache',
      })
      .end(content);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({ port: (server.address() as { port: number }).port, close: () => void server.close() }));
  });
}

if (import.meta.main) {
  const option = (name: string): string | undefined => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const host = option('host') ?? '127.0.0.1';
  const { port } = await serveEditor(host, Number(option('port') ?? 4329));
  console.log(`http://${host}:${port}${BASE}/`);
}
