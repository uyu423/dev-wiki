interface Layer {
  route: string;
  handle: (request: { url?: string }, response: unknown, next: () => void) => void;
}
/** The part of Vite's dev server that is used here. Vite itself is a dependency of Astro only. */
interface DevServer {
  middlewares: { stack: { unshift: (layer: Layer) => unknown } };
}

/** The address that the dev server knows for a home address, or undefined for every other one. */
export function devHome(url: string, base: string): string | undefined {
  const [pathname = '', query] = url.split('?', 2);
  if (!base || pathname !== `${base}/`) return undefined;
  return query === undefined ? base : `${base}?${query}`;
}

/**
 * GitHub Pages serves the home page at `/dev-wiki/`, and the links to it are written like that.
 * `astro dev` with `trailingSlash: 'never'` answers 404 there. This plugin has no effect on the build.
 */
export const devHomeAddress = (base: string) => ({
  name: 'dev-home-address',
  // Astro puts the handler that refuses the slash in front of all others, so this one has to come later.
  enforce: 'post' as const,
  configureServer: (server: DevServer) => () => {
    server.middlewares.stack.unshift({
      route: '',
      handle: (request, _response, next) => {
        const home = devHome(request.url ?? '', base);
        if (home) request.url = home;
        next();
      },
    });
  },
});
