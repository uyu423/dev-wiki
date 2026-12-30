// Which addresses `links:check` may request. Pure functions.
import { BlockList, isIP } from 'node:net';

const reserved4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  reserved4.addSubnet(net, prefix, 'ipv4');
}

// Of IPv6 only global unicast is public. This leaves out loopback, link and unique local,
// multicast, and the forms that carry an IPv4 address (mapped, NAT64).
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const reserved6 = new BlockList();
for (const [net, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  reserved6.addSubnet(net, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !reserved4.check(address, 'ipv4');
  if (family === 6) return global6.check(address, 'ipv6') && !reserved6.check(address, 'ipv6');
  return false;
}

/** The host of a URL without the brackets of IPv6 and the dot of a full name. */
export const hostOf = (url: URL): string => url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');

const EXAMPLE_HOST = /(?:^|\.)(?:example\.(?:com|net|org|co\.kr)|example|test|invalid|localhost|local|localdomain|internal|intranet|lan|corp|home\.arpa)$/i;
const PLACEHOLDER_HOST = /(?:^|[.-])(?:your[-_]?(?:domain|host|server|site|company|org|name)[\w-]*|my[-_]?(?:domain|host|server|site|company)|domain\.(?:com|tld)|host(?:name)?|x{3,})(?:$|[.-])/i;

export type Target = { url: URL } | { skip: string };

/**
 * The address to request for a link: without fragment, `//host` as https. Undefined for what is
 * not an outside link, `skip` with the reason for what is never requested.
 */
export function target(link: string): Target | undefined {
  const text = link.trim();
  if (!/^(?:https?:)?\/\//i.test(text)) return undefined;
  const authority = /^(?:https?:)?\/\/([^/?#]*)/i.exec(text)?.[1] ?? '';
  if (/[<>{}$*|\s]|%(?:3c|7b|24)/i.test(authority)) return { skip: 'placeholder' };
  // A bare `https://example.com의`: the autolink takes the Korean particle into the host.
  if (/(?:^|\.)example\.(?:com|net|org)[^\x00-\x7f]+(?::\d+)?$/i.test(authority)) return { skip: 'example or local host' };
  let url: URL;
  try {
    url = new URL(text.startsWith('//') ? `https:${text}` : text);
  } catch {
    return { skip: 'not a valid address' };
  }
  url.hash = '';
  const host = hostOf(url).toLowerCase();
  // Links to the wiki itself are what `post:check` checks.
  if (host === 'wiki.yowu.dev') return undefined;
  if (url.username || url.password) return { skip: 'address with credentials' };
  if (isIP(host)) return isPublicAddress(host) ? { url } : { skip: 'private address' };
  if (!host.includes('.') || EXAMPLE_HOST.test(host)) return { skip: 'example or local host' };
  if (PLACEHOLDER_HOST.test(host)) return { skip: 'placeholder' };
  return { url };
}
