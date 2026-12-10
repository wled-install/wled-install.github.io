import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { pick, type Lang } from '../../shared';
import { CHANNEL_ORDER } from '../../core/firmwareIndex';
import type { Chip } from '../../core/firmware/espImage';
import {
  boardById,
  catalog,
  featuredBoards,
  firmwares,
  fmtDate,
  forBoard,
  genericForChip,
  linesOf,
  OFFERED_CHIPS,
  releasesOf,
  variantName,
} from '../data';
import type { UsbSupport } from '../support';
import { ChannelBadge, FeatureTags } from './bits';
import { InstallPanel } from './InstallPanel';

type Sel = 'all' | string;
const featuredIds = new Set(featuredBoards.map((b) => b.id));

/** "All versions" tab (INS-51): coverage of versions × chips, per board a software × channel table. */
export function Versions({ support, onHelp }: { support: UsbSupport; onHelp: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const [sel, setSel] = useState<Sel>('all');
  const [rel, setRel] = useState<string | null>(null);
  const [fwId, setFwId] = useState<string | null>(null);
  const choose = (s: Sel) => {
    setSel(s);
    setRel(null);
    setFwId(null);
  };
  const isBoard = boardById.has(sel);
  const list = sel === 'all' ? firmwares : isBoard ? forBoard(sel) : genericForChip(sel as Chip);

  return (
    <div>
      <p className="text-body-secondary">{t('app.versions.intro')}</p>
      <div className="d-flex flex-wrap gap-2 mb-3" role="group" aria-label={t('app.steps.board')}>
        <button
          type="button"
          className={`btn btn-sm rounded-pill ${sel === 'all' ? 'btn-dark' : 'btn-outline-secondary'}`}
          aria-pressed={sel === 'all'}
          onClick={() => choose('all')}
        >
          {t('app.versions.all')}
        </button>
        {featuredBoards.map((b) => (
          <button
            key={b.id}
            type="button"
            className={`btn btn-sm rounded-pill ${sel === b.id ? 'btn-dark' : 'btn-outline-secondary'}`}
            aria-pressed={sel === b.id}
            onClick={() => choose(b.id)}
          >
            {b.name.replace('ABC! WLED Controller ', 'ABC! ')}
          </button>
        ))}
        {OFFERED_CHIPS.map((c) => (
          <button
            key={c}
            type="button"
            className={`btn btn-sm rounded-pill ${sel === c ? 'btn-dark' : 'btn-outline-secondary'}`}
            aria-pressed={sel === c}
            onClick={() => choose(c)}
          >
            {c}
          </button>
        ))}
      </div>

      {sel === 'all' ? (
        <>
          <h2 className="h6 text-uppercase text-body-secondary">{t('app.versions.coverage')}</h2>
          <div className="table-responsive border rounded" tabIndex={0} role="region" aria-label={t('app.versions.coverage')}>
            <table className="table table-sm align-middle mb-0 wled-coverage">
              <thead>
                <tr>
                  <th scope="col">{t('app.versions.version')}</th>
                  <th scope="col">{t('app.versions.kind')}</th>
                  {OFFERED_CHIPS.map((c) => (
                    <th scope="col" key={c} className="text-center">
                      {c.replace('ESP32-', '')}
                    </th>
                  ))}
                  <th scope="col">ABC!</th>
                </tr>
              </thead>
              <tbody>
                {[...catalog.releases]
                  .sort(
                    (a, b) =>
                      catalog.lines.findIndex((l) => l.id === a.line) - catalog.lines.findIndex((l) => l.id === b.line) ||
                      CHANNEL_ORDER[a.channel] - CHANNEL_ORDER[b.channel] ||
                      (b.date ?? '').localeCompare(a.date ?? ''),
                  )
                  .map((r) => {
                    const vs = firmwares.filter((f) => f.release.id === r.id);
                    const line = catalog.lines.find((l) => l.id === r.line)!;
                    const abc = [...new Set(vs.filter((f) => f.board).map((f) => f.board!))];
                    return (
                      <tr key={r.id}>
                        <th scope="row" className="fw-normal">
                          <strong>{pick(line.name, lang)}</strong> {r.version}
                        </th>
                        <td>
                          <ChannelBadge channel={r.channel} />
                        </td>
                        {OFFERED_CHIPS.map((c) => {
                          const n = vs.filter((f) => f.info.chip === c && !(f.board && featuredIds.has(f.board))).length;
                          return (
                            <td key={c} className="text-center">
                              {n ? (
                                <span className="wled-dotc" role="img" aria-label={`${c}: ${n}`} />
                              ) : (
                                <span className="text-body-tertiary">–</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="small">
                          {abc
                            .map((b) => boardById.get(b)?.name.replace(/^ABC! (WLED (Controller|Shield) )?(mini )?(ESP32-)?/, ''))
                            .join(', ') || '–'}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          <p className="small text-body-secondary mt-2">{t('app.versions.coverageNote')}</p>
        </>
      ) : (
        <div className="row g-3">
          <div className="col-12 col-lg-7">
            <div className="table-responsive border rounded" tabIndex={0} role="region" aria-label={t('app.versions.software')}>
              <table className="table table-sm mb-0">
                <thead>
                  <tr>
                    <th scope="col">{t('app.versions.software')}</th>
                    {(['stable', 'nightly', 'old', 'exp'] as const)
                      .filter((c) => list.some((f) => f.release.channel === c))
                      .map((c) => (
                        <th scope="col" key={c}>
                          {t(`app.channel.${c}`)}
                        </th>
                      ))}
                  </tr>
                </thead>
                <tbody>
                  {linesOf(list).map((l) => (
                    <tr key={l.id}>
                      <th scope="row" className="fw-normal">
                        <strong>{pick(l.name, lang)}</strong>
                        <div className="small text-body-secondary">{l.kind === 'standard' ? 'Standard' : t('app.fork')}</div>
                      </th>
                      {(['stable', 'nightly', 'old', 'exp'] as const)
                        .filter((c) => list.some((f) => f.release.channel === c))
                        .map((c) => (
                          <td key={c}>
                            {releasesOf(list.filter((f) => f.line.id === l.id && f.release.channel === c)).map((r) => {
                              const rec = list.some((f) => f.release.id === r.id && f.recommended);
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  className={`btn btn-sm me-1 mb-1 text-start ${rel === r.id ? 'btn-primary' : 'btn-outline-secondary'}`}
                                  aria-pressed={rel === r.id}
                                  onClick={() => {
                                    setRel(r.id);
                                    setFwId(null);
                                  }}
                                >
                                  {r.version}
                                  {rec ? ' ★' : ''}
                                  {r.date && <span className="d-block small opacity-75">{fmtDate(r.date, lang)}</span>}
                                </button>
                              );
                            }) || null}
                          </td>
                        ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="small text-body-secondary mt-2">{t('app.versions.recNote')}</p>
            {rel && (
              <div className="mt-3">
                <h2 className="h6">{t('app.versions.variantsOf', { name: releasesOf(list).find((r) => r.id === rel)?.version })}</h2>
                <div className="list-group">
                  {list
                    .filter((f) => f.release.id === rel)
                    .map((f, i, arr) => (
                      <label key={f.id} className="list-group-item d-flex gap-2">
                        <input
                          className="form-check-input mt-1"
                          type="radio"
                          name="vfw"
                          checked={(fwId ?? arr[0]!.id) === f.id}
                          onChange={() => setFwId(f.id)}
                        />
                        <span>
                          <span className="fw-semibold">{variantName(f)}</span>{' '}
                          {f.recommended && <span className="badge text-bg-primary">{t('app.recommended')}</span>}
                          <span className="d-block small">
                            <FeatureTags fw={f} />
                          </span>
                          <span className="d-block small text-body-secondary">{i === -1 ? '' : pick(f.label, lang)}</span>
                        </span>
                      </label>
                    ))}
                </div>
              </div>
            )}
          </div>
          <div className="col-12 col-lg-5">
            {(() => {
              const vs = list.filter((f) => f.release.id === rel);
              const fw = vs.find((f) => f.id === fwId) ?? vs[0];
              return fw ? (
                <InstallPanel fw={fw} support={support} onHelp={onHelp} />
              ) : (
                <div className="card card-body text-body-secondary">{t('app.versions.pick')}</div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
