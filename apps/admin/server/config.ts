// The settings of the server. What is missing or unsafe stops it before it listens.
import fs from 'node:fs';
import { isIPv4 } from 'node:net';

// Not settings: whoever can change the environment must not be able to open the admin for another account or repository.
export const OWNER_ID = 8033320;
export const REPOSITORY = { owner: 'uyu423', name: 'dev-wiki', main: 'main' } as const;

export interface Config {
  host: string;
  port: number;
  /** The address in the browser, without a slash at the end */
  origin: string;
  client: { id: string; secret: string };
  /** Undefined only while developing on 127.0.0.1 */
  access: { team: string; audience: string } | undefined;
  /** The language model. Without it everything but the AI works. */
  model?: { url: string; key: string };
}

export type Env = Record<string, string | undefined>;

export function readConfig(env: Env): Config {
  const problems: string[] = [];
  /** `NAME`, or the content of the file that `NAME_FILE` names */
  const read = (name: string): string => {
    const file = env[`${name}_FILE`];
    if (!file) return env[name]?.trim() ?? '';
    try {
      return fs.readFileSync(file, 'utf8').trim();
    } catch {
      problems.push(`${name}_FILE cannot be read`);
      return '';
    }
  };
  const need = (name: string, pattern: RegExp): string => {
    const value = read(name);
    // The value is never shown: it may be a secret in the wrong place.
    if (!pattern.test(value)) problems.push(`${name} is ${value ? 'not valid' : 'missing'}`);
    return value;
  };

  const host = env['HOST']?.trim() || '127.0.0.1';
  if (!isIPv4(host)) problems.push('HOST must be an IPv4 address');
  const port = Number(env['PORT']?.trim() || 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65535) problems.push('PORT is not valid');

  const isOpen = env['ACCESS_DISABLED'] === '1';
  const origin = need('ADMIN_ORIGIN', isOpen ? /^http:\/\/127\.0\.0\.1:\d+$/ : /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/);
  if (isOpen && host !== '127.0.0.1') problems.push('ACCESS_DISABLED is only for HOST=127.0.0.1');
  const client = { id: need('GITHUB_CLIENT_ID', /^[\w.-]{8,}$/), secret: need('GITHUB_CLIENT_SECRET', /^\S{16,}$/) };
  const access = isOpen
    ? undefined
    : { team: need('ACCESS_TEAM_DOMAIN', /^[a-z0-9-]+\.cloudflareaccess\.com$/), audience: need('ACCESS_AUD', /^[0-9a-f]{64}$/) };
  // Only from the environment. There is no file for this secret.
  const [url, key] = [env['BASALT_URL']?.trim() ?? '', env['BASALT_API_KEY']?.trim() ?? ''];
  const address = URL.parse(url);
  if (key && !url) problems.push('BASALT_URL is missing');
  if (url && !key) problems.push('BASALT_API_KEY is missing');
  if (url && (!address || !/^https?:$/.test(address.protocol) || address.username || address.password)) problems.push('BASALT_URL is not valid');
  if (!/^[\x21-\x7e]*$/.test(key)) problems.push('BASALT_API_KEY is not valid');
  if (problems.length) throw new Error(problems.join('; '));
  return { host, port, origin, client, access, ...(key && { model: { url, key } }) };
}
