import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { pick, type Lang } from '../../shared';
import { buildManifest } from '../../core/firmware/manifest';
import type { Firmware } from '../../core/firmwareIndex';
import { fmtDate, sourceOf, variantName } from '../data';
import { legalTexts } from '../site';
import { downloadZip } from '../download';
import { skipEraseQuestion } from '../eraseQuestion';
import type { UsbSupport } from '../support';
import { BrowserNote } from './BrowserNote';
import { ChannelBadge, FeatureTags } from './bits';

export interface InstallPanelProps {
  fw: Firmware;
  support: UsbSupport;
  onHelp: () => void;
  highlight?: boolean;
}

/** Details of the selected firmware with install and download (INS-06, INS-10..12, INS-20, INS-71, INS-78). */
export function InstallPanel({ fw, support, onHelp, highlight }: InstallPanelProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const [improv, setImprov] = useState(true);
  const [erase, setErase] = useState(true);
  // risk confirmation belongs to one firmware; choosing another one requires a new confirmation
  const [confirmedFor, setConfirmedFor] = useState<string | null>(null);
  const confirmed = confirmedFor === fw.id;
  const [busy, setBusy] = useState(false);
  const risky = fw.release.channel === 'nightly' || fw.release.channel === 'exp';

  // manifest generated in the browser and handed to ESP Web Tools as blob: URL (INS-78)
  const manifestUrl = useMemo(() => {
    const base = new URL(`${import.meta.env.BASE_URL}fw/${fw.id}/`, location.href).href;
    const blob = new Blob([JSON.stringify(buildManifest(fw.info, { baseUrl: base, improv, erase }))], { type: 'application/json' });
    return URL.createObjectURL(blob);
  }, [fw, improv, erase]);
  useEffect(() => () => URL.revokeObjectURL(manifestUrl), [manifestUrl]);

  const canInstall = support !== 'none' && (!risky || confirmed);
  const [warnBefore, warnAfter] = pick(legalTexts.sourceWarning, lang).split('{{source}}');
  return (
    <section className={`card${highlight || fw.recommended ? ' border-primary' : ''}`} aria-label={t('app.install')}>
      <div className="card-body d-grid gap-3">
        <div className="d-flex flex-wrap gap-2 align-items-center">
          {fw.recommended && <span className="badge text-bg-primary">{t('app.recommended')}</span>}
          <ChannelBadge channel={fw.release.channel} />
          <span className="text-body-secondary small">{fw.line.kind === 'standard' ? 'Standard' : t('app.fork')}</span>
        </div>
        <div>
          <h2 className="h4 mb-1">
            {pick(fw.line.name, lang)} {fw.release.version}
          </h2>
          <div className="text-body-secondary">
            {variantName(fw)} <FeatureTags fw={fw} />
          </div>
          <div className="small mt-1">{pick(fw.label, lang)}</div>
        </div>
        {fw.recommended && <div className="text-success small">✓ {t('app.settingsIncluded')}</div>}
        <dl className="row small mb-0">
          {(fw.info.built_at ?? fw.release.date) && (
            <>
              <dt className="col-4 col-sm-3 text-body-secondary fw-normal">{t('app.built')}</dt>
              <dd className="col-8 col-sm-9 mb-1">
                {fmtDate(fw.info.built_at ?? fw.release.date, lang)}
                {fw.release.channel === 'nightly' && ` · ${t('app.everyNight')}`}
              </dd>
            </>
          )}
          <dt className="col-4 col-sm-3 text-body-secondary fw-normal">{t('app.source')}</dt>
          <dd className="col-8 col-sm-9 mb-1">
            <SourceLink fw={fw} />
          </dd>
          <dt className="col-4 col-sm-3 text-body-secondary fw-normal">{t('app.chip')}</dt>
          <dd className="col-8 col-sm-9 mb-0">
            {fw.info.chip}, {t('app.flash', { size: fw.info.flash.size_mb })}
          </dd>
        </dl>
        <p className="small text-body-secondary mb-0" data-testid="source-warning">
          {warnBefore}
          <SourceLink fw={fw} />
          {warnAfter}
        </p>
        <BrowserNote support={support} />
        <div className="form-check">
          <input className="form-check-input" type="checkbox" id="improv" checked={improv} onChange={(e) => setImprov(e.target.checked)} />
          <label className="form-check-label small" htmlFor="improv">
            {t('app.wifiAfter')}
          </label>
        </div>
        <div className="form-check">
          <input
            className="form-check-input"
            type="checkbox"
            id="erase"
            aria-describedby="erase-hint"
            checked={erase}
            onChange={(e) => setErase(e.target.checked)}
          />
          <label className="form-check-label small" htmlFor="erase">
            {t('app.erase')}
          </label>
          <div className="small text-body-secondary" id="erase-hint" aria-live="polite">
            {t(erase ? 'app.eraseOn' : 'app.eraseOff')}
          </div>
        </div>
        {risky && (
          <div className={`border rounded p-3 ${confirmed ? '' : 'border-warning bg-warning-subtle'}`} data-testid="risk-box">
            <div className="form-check mb-0">
              <input
                className={`form-check-input ${confirmed ? '' : 'border-secondary'}`}
                type="checkbox"
                id="risk"
                required
                aria-describedby="risk-hint"
                checked={confirmed}
                onChange={(e) => setConfirmedFor(e.target.checked ? fw.id : null)}
              />
              <label className="form-check-label fw-bold" htmlFor="risk">
                {t('app.riskConfirm')}
              </label>
              <div className="small mt-1" id="risk-hint">
                {t('app.riskRequired')}
              </div>
            </div>
          </div>
        )}
        <div className="d-flex flex-wrap gap-2">
          <InstallButton manifest={manifestUrl} disabled={!canInstall} label={t('app.install')} />
          <button
            type="button"
            className="btn btn-outline-secondary"
            disabled={busy || (risky && !confirmed)}
            onClick={async () => {
              setBusy(true);
              try {
                await downloadZip(fw);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? t('app.downloading') : t('app.download')}
          </button>
        </div>
        <div>
          <button type="button" className="btn btn-link p-0 small" onClick={onHelp}>
            {t('app.problems')}
          </button>
        </div>
        <details>
          <summary className="small text-body-secondary">{t('app.whatIsFlashed', { count: fw.info.parts.length })}</summary>
          <div className="table-responsive mt-2">
            <table className="table table-sm small mb-1">
              <thead>
                <tr>
                  <th>{t('app.part')}</th>
                  <th>{t('app.address')}</th>
                  <th>{t('app.size')}</th>
                </tr>
              </thead>
              <tbody>
                {fw.info.parts.map((p) => (
                  <tr key={p.role}>
                    <td>{t(`app.role.${p.role}`)}</td>
                    <td className="font-monospace">0x{p.offset.toString(16)}</td>
                    <td className="font-monospace">{p.size.toLocaleString(lang)} B</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small text-body-secondary mb-0">{t('app.partsNote')}</p>
        </details>
      </div>
    </section>
  );
}

function SourceLink({ fw }: { fw: Firmware }) {
  const s = sourceOf(fw);
  return (
    <>
      <a href={s.url}>{s.repo}</a> ({s.ref})
    </>
  );
}

/** <esp-web-install-button>, loaded on demand so ESP Web Tools does not slow down the first page load. */
function InstallButton({ manifest, disabled, label }: { manifest: string; disabled: boolean; label: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (disabled) return;
    let alive = true;
    skipEraseQuestion();
    void import('esp-web-tools/dist/install-button.js').then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [disabled]);
  if (disabled || !ready) {
    return (
      <button type="button" className="btn btn-primary" disabled={disabled} aria-busy={!disabled}>
        {label}
      </button>
    );
  }
  return (
    <esp-web-install-button manifest={manifest}>
      <button type="button" slot="activate" className="btn btn-primary">
        {label}
      </button>
      <span slot="unsupported" />
      <span slot="not-allowed" />
    </esp-web-install-button>
  );
}
