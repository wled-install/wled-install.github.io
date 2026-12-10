/**
 * Base path of a site (G-39). Production pages live at the root of `<name>.github.io` ("/");
 * previews in the test account (wled-develop) are project pages under "/<repo>/". The deploy
 * workflow takes the value from `actions/configure-pages` (output `base_path`) and passes it as
 * BASE_PATH to the build; locally BASE_PATH may be set by hand (e.g. for npm run e2e:base).
 *
 * Used by vite.config.ts (Node), so no browser APIs here.
 */
export function basePath(value: string | undefined): string {
  const v = (value ?? '').trim().replace(/^\/+|\/+$/g, '');
  return v ? `/${v}/` : '/';
}

/** A preview (not the production root) must not be indexed by search engines. */
export const isPreview = (base: string): boolean => base !== '/';

/** Tag for <head> of preview builds. */
export const NOINDEX_META = '<meta name="robots" content="noindex, nofollow" />';

/** Vite plugin: adds NOINDEX_META to index.html of preview builds (sites with a plain index.html). */
export function previewNoindex(base: string): import('vite').Plugin {
  return {
    name: 'wled-preview-noindex',
    transformIndexHtml: (html) => (isPreview(base) ? html.replace('</head>', `  ${NOINDEX_META}\n  </head>`) : html),
  };
}
