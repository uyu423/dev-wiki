// The built screens. The list of files is made once at the start, so no address can lead to anything else.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Not those of scripts/serve.ts: that file is a program of its own, which has no place in the bundle of this one.
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
};

export interface StaticFile {
  file: string;
  size: number;
  headers: Record<string, string>;
  /** Sent without a session */
  isOpen: boolean;
}

/**
 * The frame of the preview has no origin, so the browser sends no session cookie with what it loads: two scripts and
 * the images of the wiki. They are built from the public repository and say nothing about the owner's work.
 */
const OPEN = /^\/(?:preview-(?:frame|mermaid)\.js|wiki\/.+)$/;

/**
 * The worker that turns markdown into HTML has the policy of its own file, not that of the page. Its highlighter for
 * code is WebAssembly. Besides that it may do less than the page: it has no document, and asks for nothing.
 */
const WORKER = /^\/assets\/worker-[\w-]+\.js$/;
export const WORKER_POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'";

export function listFiles(dist: string): Map<string, StaticFile> {
  const files = new Map<string, StaticFile>();
  if (!fs.existsSync(dist)) return files;
  for (const name of fs.readdirSync(dist, { recursive: true, encoding: 'utf8' })) {
    const file = path.join(dist, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) continue;
    const address = `/${name.split(path.sep).join('/')}`;
    const isOpen = OPEN.test(address);
    files.set(address, {
      file,
      size: stat.size,
      isOpen,
      headers: {
        ...(WORKER.test(address) && { 'Content-Security-Policy': WORKER_POLICY }),
        'Content-Type': TYPES[path.extname(name)] ?? 'application/octet-stream',
        // `private`: a cache in between must not hand files out without the check of the session.
        // The names in assets/ change with their content, the others do not.
        'Cache-Control': address.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'private, no-cache',
        ETag: `"${createHash('sha256').update(fs.readFileSync(file)).digest('base64url').slice(0, 27)}"`,
        'Cross-Origin-Resource-Policy': isOpen ? 'cross-origin' : 'same-origin',
      },
    });
  }
  return files;
}
