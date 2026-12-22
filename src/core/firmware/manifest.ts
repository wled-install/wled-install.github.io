import type { BuildInfo } from './buildInfo';

/** ESP Web Tools manifest (https://esphome.github.io/esp-web-tools/), as used by the legacy templates. */
export interface EspWebToolsManifest {
  name: string;
  version: string;
  new_install_prompt_erase: boolean;
  new_install_improv_wait_time: number;
  builds: { chipFamily: string; parts: { path: string; offset: number }[] }[];
}

export interface ManifestOptions {
  /** URL of the package folder; part paths are resolved against it (must end with "/") */
  baseUrl: string;
  /** wait for Improv Wi-Fi setup after flashing (legacy: 10 s, "no improv" variant: 0) */
  improv?: boolean;
  /**
   * Erase the whole flash before writing (default, as always). ESP Web Tools has no "never erase":
   * new_install_prompt_erase=false erases without asking, true asks. The page answers that question itself (src/app/eraseQuestion.ts, INS-13).
   */
  erase?: boolean;
  /** shown in the ESP Web Tools dialog; default "WLED (<chip>[, <product>])" */
  name?: string;
}

export const IMPROV_WAIT_SECONDS = 10;

/**
 * Build the manifest from a package description. Part paths are absolute so the
 * manifest also works when handed to <esp-web-install-button> as a blob: URL (INS-78).
 */
export function buildManifest(info: BuildInfo, opts: ManifestOptions): EspWebToolsManifest {
  if (!opts.baseUrl.endsWith('/')) throw new Error('baseUrl muss mit "/" enden');
  // "https://…/" → absolute URLs (blob: manifests in the browser); "/fw/…/" → site-absolute paths (static manifests)
  const resolve = opts.baseUrl.startsWith('/') ? (f: string) => opts.baseUrl + f : (f: string) => new URL(f, opts.baseUrl).href;
  const parts = [...info.parts].sort((a, b) => a.offset - b.offset).map((p) => ({ path: resolve(p.file), offset: p.offset }));
  return {
    name: opts.name ?? `WLED (${info.chip}${info.product_name ? `, ${info.product_name}` : ''})`,
    version: info.version,
    new_install_prompt_erase: opts.erase === false,
    new_install_improv_wait_time: opts.improv === false ? 0 : IMPROV_WAIT_SECONDS,
    builds: [{ chipFamily: info.chip, parts }],
  };
}
