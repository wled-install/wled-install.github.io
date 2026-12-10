/**
 * Per-site configuration passed to the shared shell. Everything site-specific (title, legal
 * texts, languages) lives in src/app/site.ts; src/shared/ stays identical in all projects.
 */
export type Lang = 'de' | 'en' | 'ru' | 'ua';
export type LocalizedText = { de: string; en: string } & Partial<Record<Exclude<Lang, 'de' | 'en'>, string>>;
export type ToolId = 'install' | 'calculator' | 'compile' | 'faq' | 'wiring';

export interface SiteConfig {
  tool: ToolId;
  /** coloured page title, e.g. "WLED Software Installation" (G-35) */
  title: LocalizedText;
  languages: readonly Lang[];
  /**
   * Site-specific parts of the shared legal texts (src/shared/legal, hard rule 3). webSerial adds the
   * sentence on USB flashing and Wi-Fi setup; privacyAddendum is trusted static HTML (Compile);
   * storageChoices replaces "a language or appearance (light/dark)" in the storage sentence (approved wording only).
   */
  legal: { webSerial?: boolean; privacyAddendum?: LocalizedText; storageChoices?: LocalizedText };
  /** count one request per visit (G-23, see counter.ts); always off in dev, tests and automated browsers */
  counter: boolean;
}

/** Text in the current language, falling back to English, then German. */
export function pick(text: LocalizedText, lang: Lang): string {
  return text[lang] ?? text.en ?? text.de;
}
