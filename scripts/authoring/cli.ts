// What the authoring commands share: options, `--help`, and errors without a stack.
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { isLang, LANGS, type Lang } from '../../src/i18n/langs.ts';

export async function run<T extends ParseArgsOptionsConfig>(
  help: string,
  options: T,
  main: (values: Record<string, string | boolean | undefined>, positionals: string[]) => void | Promise<void>,
): Promise<void> {
  try {
    // `pnpm post:find -- x` hands the `--` on.
    const args = process.argv.slice(2);
    if (args[0] === '--') args.shift();
    const { values, positionals } = parseArgs({ args, options: { ...options, help: { type: 'boolean', short: 'h' } }, allowPositionals: true });
    if ((values as { help?: boolean }).help) console.log(help);
    else await main(values as Record<string, string | boolean | undefined>, positionals);
  } catch (error) {
    console.error(`error: ${(error as Error).message}`);
    console.error('See --help.');
    process.exitCode = 1;
  }
}

export function langOption(value: string | boolean | undefined): Lang | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !isLang(value)) throw new Error(`--lang must be one of ${LANGS.join(', ')}`);
  return value;
}

export const json = (value: unknown): void => console.log(JSON.stringify(value, null, 2));
