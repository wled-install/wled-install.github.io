import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { App, initialGuided } from '../../src/app/App';
import { matchingAbc } from '../../src/app/components/DetectBox';
import { searchText } from '../../src/app/components/Expert';
import { firmwares, genericForChip, sourceOf } from '../../src/app/data';
import { normalizeChipName, parseFlashSize } from '../../src/app/detect';
import de from '../../src/app/locales/de.json';
import en from '../../src/app/locales/en.json';
import { disclaimerHtml, legalTexts, site } from '../../src/app/site';
import { usbSupport } from '../../src/app/support';
import { buildManifest } from '../../src/core/firmware/manifest';
import { initI18n } from '../../src/shared';

beforeAll(() => {
  history.replaceState(null, '', '/?lang=de');
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  URL.createObjectURL ??= () => 'blob:test';
  URL.revokeObjectURL ??= () => undefined;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  initI18n(site.languages, { de, en });
});

describe('browser support (INS-17)', () => {
  it('Chrome/Edge with Web Serial is ok, Firefox gets a warning, no Web Serial blocks', () => {
    expect(usbSupport({ serial: {}, userAgent: 'Mozilla/5.0 Chrome/140' })).toBe('ok');
    expect(usbSupport({ serial: {}, userAgent: 'Mozilla/5.0 Firefox/150.0' })).toBe('firefox');
    expect(usbSupport({ userAgent: 'Mozilla/5.0 Firefox/150.0' })).toBe('none');
    expect(usbSupport({ userAgent: 'Mozilla/5.0 (iPhone) Safari/605' })).toBe('none');
  });
});

describe('board detection helpers (INS-04)', () => {
  it('maps esptool chip names and flash sizes', () => {
    expect(normalizeChipName('ESP32')).toBe('ESP32');
    expect(normalizeChipName('ESP32-S3')).toBe('ESP32-S3');
    expect(normalizeChipName('ESP8266')).toBe('ESP8266');
    expect(normalizeChipName('ESP32-H2')).toBe('ESP32-H2');
    expect(normalizeChipName('XYZ')).toBeNull();
    expect(parseFlashSize('16MB')).toBe(16);
    expect(parseFlashSize(undefined)).toBeNull();
  });
  it('offers only ABC! boards that fit chip and flash size, never decides alone', () => {
    expect(matchingAbc({ chip: 'ESP32', flashMb: 4 }).sort()).toEqual(['v43', 'v73']);
    expect(matchingAbc({ chip: 'ESP32', flashMb: 8 })).toEqual(['v57']);
    expect(matchingAbc({ chip: 'ESP32-S3', flashMb: 8 })).toEqual([]);
  });
});

describe('data', () => {
  it('generic ESP32 list excludes the featured ABC! boards but keeps V47 (reachable via chip, INS-03)', () => {
    const g = genericForChip('ESP32');
    expect(g.some((f) => f.board === 'v43' || f.board === 'v57' || f.board === 'v73')).toBe(false);
    expect(g.some((f) => f.board === 'v47')).toBe(true);
  });
  it('every firmware yields a manifest with absolute part URLs (INS-78)', () => {
    for (const f of firmwares) {
      const m = buildManifest(f.info, { baseUrl: `https://example.invalid/fw/${f.id}/` });
      expect(m.builds[0]!.parts.every((p) => p.path.startsWith('https://example.invalid/fw/'))).toBe(true);
    }
  });
  it('search finds variants by chip, size and board', () => {
    expect(firmwares.filter((f) => ['s3', '16', 'mb'].every((x) => searchText(f, 'de').includes(x))).length).toBeGreaterThan(0);
    expect(firmwares.filter((f) => searchText(f, 'de').includes('v57')).length).toBe(7);
  });
});

describe('deep links (INS-08)', () => {
  it('?board= and ?chip= preselect the guided selection', () => {
    expect(initialGuided('?board=V43')).toMatchObject({ step: 2, board: 'v43' });
    expect(initialGuided('?chip=esp32-s3')).toMatchObject({ step: 2, chip: 'ESP32-S3' });
    expect(initialGuided('?board=nope')).toMatchObject({ step: 1 });
  });
});

describe('install page', () => {
  it('ABC! board → recommended firmware with "settings included" (INS-03)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /ABC! WLED Controller V43/ }));
    const panel = screen.getByRole('region', { name: 'Über USB installieren' });
    expect(within(panel).getByText('Empfohlen')).toBeInTheDocument();
    expect(within(panel).getByText(/Einstellungen für dieses Board sind bereits enthalten/)).toBeInTheDocument();
    expect(within(panel).getByRole('heading', { name: /16\.1\.0/ })).toBeInTheDocument();
  });

  it('chip path: software → version → variant', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^ESP32-S3/ }));
    fireEvent.click(screen.getByRole('button', { name: /WLED \(offiziell\)/ }));
    fireEvent.click(screen.getByRole('button', { name: /^0\.15\.3/ }));
    expect(screen.getByRole('heading', { name: 'Variante wählen' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio').length).toBe(3);
  });

  it('without a stable version the version step says so and marks the recommended release (INS-82)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^ESP32-P4/ }));
    fireEvent.click(screen.getByRole('button', { name: /Troys Fork/ }));
    expect(screen.getByText('Für ESP32-P4 gibt es hier keine stabile Version.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^14\.5\.1\s.*Empfohlen/ })).toBeInTheDocument();
  });

  it('a line with a stable version keeps its badge and hint, without a board recommendation (INS-82)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^ESP32(?!-)/ }));
    expect(screen.getByRole('button', { name: /WLED \(offiziell\)/ })).toHaveTextContent('Für die meisten');
    fireEvent.click(screen.getByRole('button', { name: /WLED \(offiziell\)/ }));
    expect(screen.getByText(/Im Zweifel die oberste stabile Version/)).toBeInTheDocument();
    expect(screen.queryByText('Empfohlen')).toBeNull();
  });

  it('nightly builds need a confirmation before install and download (INS-12)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^ESP32-C3/ }));
    fireEvent.click(screen.getByRole('button', { name: /WLED \(offiziell\)/ }));
    fireEvent.click(screen.getByRole('button', { name: /^17\.0\.0-devV5/ }));
    const dl = screen.getByRole('button', { name: /Dateien herunterladen/ });
    expect(dl).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Ich habe verstanden/));
    expect(dl).toBeEnabled();
  });

  it('help opens with the tips list (INS-15)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Hilfe' }));
    expect(screen.getByRole('heading', { name: 'Hilfe bei Problemen' })).toBeInTheDocument();
    expect(screen.getByText('Kein Gerät in der Liste beim Verbinden')).toBeInTheDocument();
  });

  it('source warning names the source of the shown firmware from the catalog (docs/rechtstexte-pruefung.md 4.4)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /ABC! WLED Controller V43/ }));
    const warning = screen.getByTestId('source-warning');
    expect(warning).toHaveTextContent(
      /^Achtung: Diese Software wurde automatisch aus dem Open-Source-Projekt wled\/WLED \(v16\.1\.0\) gebaut/,
    );
    expect(within(warning).getByRole('link', { name: 'wled/WLED' })).toHaveAttribute('href', 'https://github.com/wled/WLED/tree/v16.1.0');
    expect(document.body.textContent).not.toContain('{{source}}');
    expect(document.body.textContent).not.toContain('Aircoookie');
  });

  it('German and English texts have the same keys', () => {
    const keys = (o: unknown, p = ''): string[] =>
      o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o).flatMap(([k, v]) => keys(v, `${p}${k}.`)) : [p];
    expect(keys(JSON.parse(readFileSync('src/app/locales/de.json', 'utf8')))).toEqual(
      keys(JSON.parse(readFileSync('src/app/locales/en.json', 'utf8'))),
    );
  });
});

describe('legal texts', () => {
  const fw = firmwares[0]!;
  it('links the exact tag or commit a firmware was built from, else the repository', () => {
    const at = (info: Partial<typeof fw.info>) =>
      sourceOf({ ...fw, info: { ...fw.info, repo: 'wled/WLED', tag: null, commit: null, ...info } });
    expect(at({ tag: 'v16.0.1' })).toEqual({ repo: 'wled/WLED', ref: 'v16.0.1', url: 'https://github.com/wled/WLED/tree/v16.0.1' });
    expect(at({ commit: '0123456789abcdef' })).toEqual({
      repo: 'wled/WLED',
      ref: '0123456',
      url: 'https://github.com/wled/WLED/tree/0123456789abcdef',
    });
    expect(at({})).toEqual({ repo: 'wled/WLED', ref: fw.release.version, url: 'https://github.com/wled/WLED' });
    expect(sourceOf({ ...fw, info: { ...fw.info, repo: null } }).repo).toBe(fw.line.repo);
  });

  it('every language has exactly one source placeholder', () => {
    for (const text of Object.values(legalTexts.sourceWarning)) expect(text.split('{{source}}')).toHaveLength(2);
  });

  it('opens the links of the disclaimer in a new tab without changing the approved text', () => {
    for (const lang of ['de', 'en'] as const) {
      const html = disclaimerHtml(lang);
      const links = html.match(/<a [^>]*>/g) ?? [];
      expect(links.length).toBeGreaterThan(0);
      for (const a of links) expect(a).toContain('target="_blank" rel="noopener"');
      expect(html.replaceAll('target="_blank" rel="noopener" ', '')).toBe(legalTexts.disclaimer[lang]);
    }
  });

  it('disclaimer keeps mandatory liability and names the WLED license (rechtstexte-pruefung.md 4.2)', () => {
    expect(legalTexts.disclaimer.de).toContain('Produkthaftungsgesetz');
    expect(legalTexts.disclaimer.en).toContain('To the extent permitted by applicable law');
    for (const text of Object.values(legalTexts.disclaimer)) expect(text).toContain('EUPL-1.2');
  });

  it('privacy policy names this site and the USB sentence (rechtstexte-pruefung.md 5.3)', () => {
    render(<App />);
    const html = document.querySelector('footer')!.innerHTML;
    expect(html).toContain('Diese Seite (wled-install.github.io)');
    expect(html).toContain('Web Serial');
  });

  it('no legal text refers to the repealed TMG any more', () => {
    expect(readFileSync('src/app/legal.json', 'utf8')).not.toMatch(/\bTMG\b/);
  });
});
