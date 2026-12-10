import shop from '../shop.json';
import type { LocalizedText } from '../config';

export interface ShopLink {
  name: LocalizedText;
  url: string;
}

export interface RegionHints {
  /** navigator.language, e.g. "en-US" */
  language: string;
  /** Intl time zone, e.g. "America/Chicago" */
  timeZone: string;
}

/** Same rule as the legacy calculator (isNorthAmericaVisitor): language suffix or North American time zone. */
export function isNorthAmerica(h: RegionHints, rules = shop.northAmerica): boolean {
  const lang = h.language.toUpperCase();
  if (rules.languageSuffixes.some((s) => lang.endsWith(s))) return true;
  return rules.timeZones.includes(h.timeZone);
}

/** Shop links for the visitor (G-04). With northAmerica.enabled = false everyone gets the default links. */
export function shopLinks(h: RegionHints, data = shop): ShopLink[] {
  return shopLinksForRegion(isNorthAmerica(h, data.northAmerica), data);
}

export function shopLinksForRegion(northAmerica: boolean, data = shop): ShopLink[] {
  return data.northAmerica.enabled && northAmerica ? data.northAmerica.links : data.default;
}

export function browserRegionHints(): RegionHints {
  return {
    language: typeof navigator === 'undefined' ? '' : navigator.language || '',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
  };
}

export const carousel = shop.carousel;
