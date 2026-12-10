import { type Lang, pick, type SiteConfig } from '../shared';
import legal from './legal.json';

export const site: SiteConfig = {
  tool: 'install',
  title: { de: 'WLED Software Installation', en: 'WLED Software Installation' },
  languages: ['de', 'en'],
  legal: { webSerial: true },
  counter: true,
};

/** legacy colour sequence of the install page title; invalid CSS names corrected (G-35) */
export const titleColors = [
  'red',
  'orange',
  'darkblue',
  'lightpink',
  'blue',
  'violet',
  'orchid',
  'hotpink',
  'deeppink',
  'lightcoral',
  'darkmagenta',
  'mediumblue',
  'orange',
  'red',
  'dodgerblue',
  'mediumpurple',
  'darkolivegreen',
  'orangered',
  'brown',
  'darkgreen',
  'seagreen',
  'crimson',
  'magenta',
  'darksalmon',
] as const;

export const legalTexts = legal;

/**
 * Disclaimer as HTML for the page. Links open in a new tab so the settings on the page are not lost
 * (owner 2026-12-06); added here and not in legal.json, so the approved wording and its hash stay unchanged.
 */
export const disclaimerHtml = (lang: Lang): string =>
  pick(legalTexts.disclaimer, lang).replace(/<a (?![^>]*\starget=)/g, '<a target="_blank" rel="noopener" ');
