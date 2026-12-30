// Secrets and internal addresses. A finding names the rule only: the value is never repeated,
// because the logs of a public repository are public too.

export interface Leak {
  line: number;
  rule: 'secret' | 'internal' | 'private-ip';
  what: string;
}

// A value that stands for another one, as in documentation
const PLACEHOLDER = /^[$%<{[(*./~\\]|\.\.\.|…|\*{3}|x{4}|example|sample|dummy|your|change[-_]?me|replace|placeholder|redacted|secret|passw(or)?d|^test|1234|abcd/i;

const TOKENS: [string, RegExp][] = [
  ['a private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/],
  ['an AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/],
  ['a GitLab token', /\bglpat-[A-Za-z0-9_-]{20,}/],
  ['a Slack token', /\bxox[abprs]-\d{6,}-[A-Za-z0-9-]{8,}/],
  ['a Slack webhook', /hooks\.slack\.com\/services\/T[A-Z0-9]{6,}\/B[A-Z0-9]{6,}\/[A-Za-z0-9]{18,}/],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['an API key of an AI service', /\bsk-(?:ant-|proj-)?(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{32,}/],
  ['a Stripe key', /\b[sr]k_live_[0-9A-Za-z]{20,}/],
  ['an npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['a Telegram bot token', /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/],
  ['a signed token (JWT)', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}/],
];

const URL_LOGIN = /\b[a-z][a-z0-9+.-]*:\/\/([^/\s:@"'`<>]*):([^/\s@"'`<>]+)@/gi;
const ASSIGNED =
  /(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|secret[_-]?key|private[_-]?key|비밀번호|암호)["'`]?\s*(?:[:=]|=>)\s*(["'`]?)([^\s"'`,;<>]+)/gi;

/** Words, names, paths and calls are code about a secret. A secret mixes letters and digits. */
function looksRandom(value: string, quoted: boolean): boolean {
  if (value.length < 8 || PLACEHOLDER.test(value)) return false;
  if (/^[A-Z0-9_]+$/.test(value) || /^https?:/.test(value) || /[()[\]{}]/.test(value)) return false;
  // `config.auth.token2` is a name.
  if (!quoted && /^[A-Za-z_]\w*(?:\??\.[A-Za-z_]\w*)+$/.test(value)) return false;
  return /[A-Za-z]/.test(value) && /\d/.test(value) && new Set(value).size >= 6;
}

const COMPANY = /navercorp|yanolja\.in/i;
// `cluster.local` and `host.docker.internal` are the same everywhere.
const INTERNAL_HOST = /:\/\/(?:[^/\s@"'`]*@)?((?:[a-z0-9-]+\.)+(?:internal|corp|intra|intranet|lan))(?![\w.-])/gi;
const PRIVATE_IP = /\b(?:https?|ssh|mongodb(?:\+srv)?|redis|jdbc:\w+|postgres(?:ql)?|mysql):\/\/(?:[^/\s@"'`]*@)?(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}/i;

export function findLeaks(source: string): Leak[] {
  const leaks: Leak[] = [];
  source.split('\n').forEach((text, i) => {
    const line = i + 1;
    const add = (rule: Leak['rule'], what: string) => leaks.push({ line, rule, what });
    const token = TOKENS.find(([, pattern]) => {
      const found = pattern.exec(text)?.[0];
      // Documentation keys say so themselves, like AKIAIOSFODNN7EXAMPLE.
      return found !== undefined && !/EXAMPLE|x{6}|\.\.\./i.test(found);
    });
    if (token) add('secret', token[0]);
    else if ([...text.matchAll(URL_LOGIN)].some(([, user = '', pass = '']) => pass !== user && pass.length >= 6 && !PLACEHOLDER.test(pass) && !/^(pass|pw)$/i.test(pass))) {
      add('secret', 'a password inside an address');
    } else if ([...text.matchAll(ASSIGNED)].some(([, quote = '', value = '']) => looksRandom(value, quote !== ''))) {
      add('secret', 'a password, key or token value');
    }
    if (COMPANY.test(text)) add('internal', 'a company address');
    else if ([...text.matchAll(INTERNAL_HOST)].some(([, host = '']) => !/(^|\.)(example|host\.docker)\./i.test(host))) {
      add('internal', 'an internal host name');
    } else if (PRIVATE_IP.test(text)) add('private-ip', 'an address of a private network');
  });
  return leaks;
}
