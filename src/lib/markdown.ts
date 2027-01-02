// The markdown conversion of @dev-wiki/markdown with what belongs to the wiki: its languages, texts and addresses.
// The editor in apps/admin uses this too, so that its preview cannot differ from the site. Nothing of Node here.
import { wikiMarkdown } from '@dev-wiki/markdown/processor';
import type { WikiOptions } from '@dev-wiki/markdown/rehype-wiki';
import { DEFAULT_LANG, isLang } from '../i18n/langs.ts';
import { UI } from '../i18n/ui.ts';
import { isExternal, withBase } from './urls.ts';

export interface SiteMarkdownOptions extends Pick<WikiOptions, 'files' | 'imageSizes'> {
  /** `https://host` of the site: links to other hosts open in a new window */
  origin: string;
  base: string;
}

export const siteMarkdown = ({ origin, base, files, imageSizes }: SiteMarkdownOptions) =>
  wikiMarkdown({
    files,
    imageSizes,
    labelsOf: (folder) => UI[isLang(folder) ? folder : DEFAULT_LANG],
    addressOf: (address) => withBase(address, base),
    isExternal: (address) => isExternal(address, origin),
  });
