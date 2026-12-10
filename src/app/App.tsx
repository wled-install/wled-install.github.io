import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppFooter, AppHeader, HelpIcon, type Lang, pick, RainbowTitle } from '../shared';
import type { Chip } from '../core/firmware/espImage';
import { Expert } from './components/Expert';
import { Guided, GUIDED_START, type GuidedState } from './components/Guided';
import { HelpDrawer } from './components/HelpDrawer';
import { Versions } from './components/Versions';
import { boardById, featuredBoards, OFFERED_CHIPS } from './data';
import { disclaimerHtml, site, titleColors } from './site';
import { usbSupport } from './support';

const TABS = ['guided', 'versions', 'expert'] as const;
type Tab = (typeof TABS)[number];
const tabFromHash = (): Tab => {
  const h = location.hash.slice(1);
  return (TABS as readonly string[]).includes(h) ? (h as Tab) : 'guided';
};

/** Deep links for shop pages and the FAQ (INS-08): ?board=v43 or ?chip=ESP32-S3 */
export function initialGuided(search: string): GuidedState {
  const p = new URLSearchParams(search);
  const board = p.get('board')?.toLowerCase();
  if (board && featuredBoards.some((b) => b.id === board)) return { ...GUIDED_START, step: 2, board };
  const chip = OFFERED_CHIPS.find((c) => c.toLowerCase() === p.get('chip')?.toLowerCase());
  if (chip) return { ...GUIDED_START, step: 2, chip };
  return GUIDED_START;
}

export function App() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [guided, setGuided] = useState<GuidedState>(() => initialGuided(location.search));
  const [help, setHelp] = useState(false);
  const support = useMemo(() => usbSupport(), []);

  useEffect(() => {
    const on = () => setTab(tabFromHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const go = (next: Tab) => {
    setTab(next);
    history.replaceState(null, '', next === 'guided' ? location.pathname + location.search : `#${next}`);
  };
  const helpChip: Chip | null = guided.board ? (boardById.get(guided.board)?.chip ?? null) : guided.chip;
  const openHelp = () => setHelp(true);

  return (
    <>
      <AppHeader
        site={site}
        actions={
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={openHelp}>
            <HelpIcon />
            {t('app.help')}
          </button>
        }
      />
      <main id="main" className="container pb-4">
        <RainbowTitle text={pick(site.title, lang)} colors={titleColors} />
        <div className="nav nav-underline border-bottom mb-3 mt-2 flex-nowrap overflow-auto" role="tablist" aria-label="Ansicht">
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-controls="tabpanel"
              aria-selected={tab === id}
              className={`nav-link text-start${tab === id ? ' active' : ''}`}
              onClick={() => go(id)}
            >
              <span className="d-block fw-semibold">{t(`app.tabs.${id}`)}</span>
              <span className="d-none d-sm-block small text-body-secondary">{t(`app.tabs.${id}Sub`)}</span>
            </button>
          ))}
        </div>
        <div id="tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === 'guided' && <Guided state={guided} setState={setGuided} support={support} onHelp={openHelp} />}
          {tab === 'versions' && <Versions support={support} onHelp={openHelp} />}
          {tab === 'expert' && <Expert support={support} onHelp={openHelp} />}
        </div>
        <details className="mt-5 small">
          <summary className="text-body-secondary">{t('app.disclaimerTitle')}</summary>
          {/* the source warning sits in every install panel with the source of that firmware (docs/rechtstexte-pruefung.md 4.4) */}
          <p className="mt-2" dangerouslySetInnerHTML={{ __html: disclaimerHtml(lang) }} />
        </details>
      </main>
      <AppFooter
        site={site}
        extraLinks={[
          { label: t('app.compileLink'), url: 'https://wled-compile.github.io/' },
          { label: t('app.license'), url: `${import.meta.env.BASE_URL}WLED_Software_Lizenzen.pdf` },
        ]}
      />
      <HelpDrawer open={help} onClose={() => setHelp(false)} chip={helpChip} />
    </>
  );
}
