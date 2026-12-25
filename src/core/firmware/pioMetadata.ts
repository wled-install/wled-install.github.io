/**
 * Interpretation of `pio project metadata -e <env> --json-output`.
 * Tolerant of fork differences seen in WLED, WLED-MM and the P4 fork (docs/05-firmware-paket.md):
 * package-manager noise before the JSON, quoted and unquoted defines, missing IDF/repo flags.
 */

export interface PioFlashImage {
  offset: number;
  path: string;
}

export interface PioEnvMetadata {
  env: string;
  /** "espressif32" style platform guess is NOT made here; the caller knows from flash images / header */
  defines: Map<string, string | true>;
  flashImages: PioFlashImage[];
  /** folder names of the WLED usermods linked into the build (WLED 16: `custom_usermods`), from the include paths */
  usermods: string[];
  /** path of firmware.elf; firmware.bin lies next to it */
  progPath: string | null;
}

/** Cut the JSON object out of stdout that may start with git/pip messages. */
export function extractJson(stdout: string): unknown {
  const start = stdout.indexOf('{"');
  if (start === -1) throw new Error('Keine JSON-Ausgabe von "pio project metadata" gefunden');
  return JSON.parse(stdout.slice(start));
}

/** "NAME=value", "NAME=\"value\"" or "NAME" → [name, value | true] */
export function parseDefine(d: string): [string, string | true] {
  const eq = d.indexOf('=');
  if (eq === -1) return [d, true];
  let v = d.slice(eq + 1);
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) v = v.slice(1, -1);
  v = v.replace(/\\"/g, '"');
  return [d.slice(0, eq), v];
}

function parseOffset(o: unknown): number {
  if (typeof o === 'number') return o;
  if (typeof o === 'string' && /^(0x[0-9a-f]+|\d+)$/i.test(o.trim())) return Number(o.trim());
  throw new Error(`Ungültige Flash-Adresse in den Metadaten: ${String(o)}`);
}

/** "includes" is an object of path lists (build, compatlib, toolchain) */
function includePaths(o: unknown): string[] {
  if (typeof o === 'string') return [o];
  return o && typeof o === 'object' ? Object.values(o).flatMap(includePaths) : [];
}

export function parseEnvMetadata(stdout: string, env: string): PioEnvMetadata {
  const root = extractJson(stdout) as Record<string, unknown>;
  const e = root[env] as Record<string, unknown> | undefined;
  if (!e) throw new Error(`Env "${env}" fehlt in der Ausgabe von "pio project metadata"`);
  const defines = new Map<string, string | true>();
  for (const d of (e.defines as string[] | undefined) ?? []) {
    const [k, v] = parseDefine(d);
    defines.set(k, v);
  }
  const extra = (e.extra as { flash_images?: { offset: unknown; path: unknown }[] } | undefined) ?? {};
  const flashImages = (extra.flash_images ?? []).map((i) => ({ offset: parseOffset(i.offset), path: String(i.path) }));
  const usermods = new Set<string>();
  for (const p of includePaths(e.includes)) {
    const name = /[\\/]usermods[\\/]([^\\/]+)/.exec(p)?.[1];
    if (name) usermods.add(name);
  }
  return { env, defines, flashImages, usermods: [...usermods].sort(), progPath: typeof e.prog_path === 'string' ? e.prog_path : null };
}

/**
 * Known build flags → feature ids. Only listed flags count; nothing is inferred
 * from names (INS-70). Extend this list when a new feature should show up in the UI.
 */
export const FEATURE_FLAGS: Readonly<Record<string, string>> = {
  WLED_USE_ETHERNET: 'ethernet',
  UM_AUDIOREACTIVE_ENABLE: 'audioreactive',
  USERMOD_AUDIOREACTIVE: 'audioreactive',
  WLED_ENABLE_DMX: 'dmx',
  USERMOD_MULTI_RELAY: 'multi_relay',
  // not listed on purpose: WLED_ENABLE_DMX_INPUT (on in every WLED 16 build, distinguishes nothing),
  // BOARD_HAS_PSRAM (has its own field "psram" in build-info.json)
};

/**
 * Usermods without a flag of their own since WLED 16. audioreactive is not listed on purpose: it is part of nearly
 * every build, UM_AUDIOREACTIVE_ENABLE tells whether it is set up.
 */
export const FEATURE_USERMODS: Readonly<Record<string, string>> = { multi_relay: 'multi_relay' };

export function featuresOf({ defines, usermods }: Pick<PioEnvMetadata, 'defines' | 'usermods'>): string[] {
  const out = new Set<string>();
  for (const name of usermods) if (FEATURE_USERMODS[name]) out.add(FEATURE_USERMODS[name]);
  for (const [flag, feature] of Object.entries(FEATURE_FLAGS)) if (defines.has(flag)) out.add(feature);
  return [...out].sort();
}

/** String define or null (missing or valueless). */
export function defineText(defines: Map<string, string | true>, name: string): string | null {
  const v = defines.get(name);
  return typeof v === 'string' && v.length > 0 ? v : null;
}
