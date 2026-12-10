import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { pick, type Lang, type SiteConfig } from '../config';
import { browserRegionHints, isNorthAmerica, shopLinksForRegion } from '../region/shop';
import imprint from '../legal/imprint.json';
import { privacyHtml } from '../legal/privacy';
import tools from '../tools.json';
import { ShopCarousel } from './ShopCarousel';

export interface AppFooterProps {
  site: SiteConfig;
  /** site-specific links shown first under "Useful information" */
  extraLinks?: { label: string; url: string }[];
}

/**
 * Common footer (G-03, G-04, G-05, G-20): useful links, region-dependent shop links, carousel, legal texts.
 * From lg upwards links and carousel share one row; the link column stays narrow (G-37).
 */
const noSubscribe = () => () => undefined;

export function AppFooter({ site, extraLinks = [] }: AppFooterProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  // prerendered HTML has the default links; the browser switches to its region after hydration (G-04)
  const northAmerica = useSyncExternalStore(
    noSubscribe,
    () => isNorthAmerica(browserRegionHints()),
    () => false,
  );
  const shops = shopLinksForRegion(northAmerica);
  return (
    <footer className="wled-footer border-top mt-5 pt-4 pb-5">
      <div className="container">
        <div className="row g-4 align-items-start">
          <div className="col-12 col-lg-4">
            <h2 className="h6 text-uppercase text-body-secondary">{t('footer.useful')}</h2>
            <ul className="list-unstyled wled-links mb-0">
              {extraLinks.map((l) => (
                <li key={l.url}>
                  <a href={l.url}>{l.label}</a>
                </li>
              ))}
              <li>
                <a href="https://kno.wled.ge">{t('footer.wiki')}</a>
              </li>
              {tools
                .filter((x) => x.id !== site.tool)
                .map((x) => (
                  <li key={x.id}>
                    <a href={x.url}>{pick(x.name, lang)}</a>
                  </li>
                ))}
              <li>
                {t('footer.shops')}:{' '}
                {shops.map((s, i) => (
                  <span key={s.url}>
                    {i > 0 && ' · '}
                    <a href={s.url}>{pick(s.name, lang)}</a>
                  </span>
                ))}
              </li>
            </ul>
          </div>
          <div className="col-12 col-lg-8">
            <ShopCarousel />
          </div>
        </div>
        <div className="mt-4 d-grid gap-2 wled-legal">
          <details>
            <summary>{t('footer.imprint')}</summary>
            {/* approved shared text (hard rule 3), static and trusted; ru/ua fall back to English */}
            <div className="small mt-2" dangerouslySetInnerHTML={{ __html: pick(imprint, lang) }} />
          </details>
          <details>
            <summary>{t('footer.privacy')}</summary>
            {/* approved shared text with the site's parts (hard rule 3), static and trusted */}
            <div className="small mt-2" dangerouslySetInnerHTML={{ __html: privacyHtml(site, lang) }} />
          </details>
        </div>
      </div>
    </footer>
  );
}
