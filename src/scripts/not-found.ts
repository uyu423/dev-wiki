import { findAddress } from '../lib/old-address.ts';

interface Texts {
  title: string;
  text: string;
  searching: string;
  home: string;
  homeHref: string;
}
const data = JSON.parse(document.querySelector('#_missing')?.textContent ?? '{}') as {
  base: string;
  addresses: string;
  texts: Record<string, Texts>;
};

const local = location.pathname.slice(data.base.length);
const lang = local.split('/')[1] ?? '';
const texts = data.texts[lang] ?? data.texts.ko;
const heading = document.querySelector('h1');
const status = document.querySelector('main p');
const link = document.querySelector<HTMLAnchorElement>('main a');

if (texts && heading && status && link) {
  // Not on <html>: the page has loaded the fonts of its own language.
  if (data.texts[lang]) heading.parentElement?.setAttribute('lang', lang);
  heading.textContent = texts.title;
  link.textContent = texts.home;
  link.href = texts.homeHref;
  status.textContent = texts.searching;

  fetch(data.addresses)
    .then((response) => response.json() as Promise<string[]>)
    .then((addresses) => {
      const found = findAddress(location.pathname, data.base, addresses);
      if (found) location.replace(data.base + found + location.search + location.hash);
      else status.textContent = texts.text;
    })
    .catch(() => {
      status.textContent = texts.text;
    });
}
