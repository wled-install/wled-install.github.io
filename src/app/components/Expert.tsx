import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { pick, type Lang } from '../../shared';
import type { Chip } from '../../core/firmware/espImage';
import type { Firmware } from '../../core/firmwareIndex';
import { boardById, catalog, firmwares, fmtDate, OFFERED_CHIPS, releasesOf, variantName } from '../data';
import type { UsbSupport } from '../support';
import { ChannelBadge, FeatureTags } from './bits';
import { InstallPanel } from './InstallPanel';

const FEATURES = ['ethernet', 'audioreactive', 'psram', 'dmx'] as const;
type Channel = 'stable' | 'nightly' | 'old' | 'exp';

export function searchText(f: Firmware, lang: Lang): string {
  return [
    pick(f.line.name, lang),
    f.release.version,
    f.info.chip,
    f.info.chip.replace('ESP32-', ''),
    `${f.info.flash.size_mb} MB`,
    variantName(f),
    pick(f.label, lang),
    f.info.release_name,
    ...f.info.features,
    f.info.psram ? 'psram' : '',
    f.board ? (boardById.get(f.board)?.name ?? '') : '',
  ]
    .join(' ')
    .toLowerCase();
}

/** Expert list (INS-05): everything in one list with search and filters; ABC! recommendations on top. */
export function Expert({ support, onHelp }: { support: UsbSupport; onHelp: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const [q, setQ] = useState('');
  const [chip, setChip] = useState<Chip | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [feat, setFeat] = useState<Set<string>>(new Set());
  const [abcOnly, setAbcOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const list = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return firmwares.filter(
      (f) =>
        (!chip || f.info.chip === chip) &&
        (!line || f.line.id === line) &&
        (!channel || f.release.channel === channel) &&
        (!abcOnly || !!f.board) &&
        [...feat].every((x) => (x === 'psram' ? f.info.psram : f.info.features.includes(x))) &&
        terms.every((term) => searchText(f, lang).includes(term)),
    );
  }, [q, chip, line, channel, feat, abcOnly, lang]);

  const chipBtn = (active: boolean, label: string, onClick: () => void) => (
    <button
      key={label}
      type="button"
      className={`btn btn-sm rounded-pill ${active ? 'btn-primary' : 'btn-outline-secondary'}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
    </button>
  );
  const recs = !line && !channel ? list.filter((f) => f.recommended) : [];
  const rest = list.filter((f) => !recs.includes(f));
  const sel = firmwares.find((f) => f.id === selected);
  const row = (f: Firmware) => (
    <div key={f.id} className="d-flex gap-2 align-items-center border rounded p-2 mb-2">
      <div className="flex-grow-1 min-w-0">
        <span className="fw-semibold">{variantName(f)}</span>{' '}
        {f.recommended && <span className="badge text-bg-primary">{t('app.recommended')}</span>}
        <div className="small text-body-secondary">
          {pick(f.line.name, lang)} {f.release.version} · {pick(f.label, lang)}
        </div>
        <FeatureTags fw={f} />
      </div>
      <button
        type="button"
        className={`btn btn-sm ${selected === f.id ? 'btn-primary' : 'btn-outline-primary'}`}
        aria-pressed={selected === f.id}
        onClick={() => setSelected(f.id)}
      >
        {t('app.expert.install')}
      </button>
    </div>
  );

  return (
    <div className="row g-3">
      <div className="col-12 col-lg-7">
        <p className="text-body-secondary">{t('app.expert.intro')}</p>
        <div className="card card-body d-grid gap-2">
          <input
            className="form-control"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('app.expert.search')}
            aria-label={t('app.expert.search')}
          />
          <div className="d-flex flex-wrap gap-1 align-items-center">
            <span className="small text-body-secondary me-1">{t('app.expert.chip')}</span>
            {OFFERED_CHIPS.map((c) => chipBtn(chip === c, c, () => setChip(chip === c ? null : c)))}
          </div>
          <div className="d-flex flex-wrap gap-1 align-items-center">
            <span className="small text-body-secondary me-1">{t('app.expert.software')}</span>
            {catalog.lines.map((l) => chipBtn(line === l.id, pick(l.name, lang), () => setLine(line === l.id ? null : l.id)))}
          </div>
          <div className="d-flex flex-wrap gap-1 align-items-center">
            <span className="small text-body-secondary me-1">{t('app.expert.kind')}</span>
            {(['stable', 'nightly', 'old', 'exp'] as const).map((c) =>
              chipBtn(channel === c, t(`app.channel.${c}`), () => setChannel(channel === c ? null : c)),
            )}
            {chipBtn(abcOnly, t('app.expert.abcOnly'), () => setAbcOnly(!abcOnly))}
          </div>
          <div className="d-flex flex-wrap gap-1 align-items-center">
            <span className="small text-body-secondary me-1">{t('app.expert.feature')}</span>
            {FEATURES.map((x) =>
              chipBtn(feat.has(x), t(`app.feature.${x}`), () => {
                const n = new Set(feat);
                if (n.has(x)) n.delete(x);
                else n.add(x);
                setFeat(n);
              }),
            )}
          </div>
          <div className="small text-body-secondary" aria-live="polite">
            {t('app.expert.count', { n: list.length, total: firmwares.length })}
          </div>
        </div>
        {recs.length > 0 && (
          <section className="mt-3">
            <h2 className="h6">{t('app.expert.recGroup')}</h2>
            {recs.map(row)}
          </section>
        )}
        {releasesOf(rest).map((r) => (
          <section className="mt-3" key={r.id}>
            <h2 className="h6 d-flex flex-wrap gap-2 align-items-center">
              {pick(catalog.lines.find((l) => l.id === r.line)!.name, lang)} {r.version} <ChannelBadge channel={r.channel} />
              {r.date && <span className="small text-body-secondary fw-normal">{fmtDate(r.date, lang)}</span>}
            </h2>
            {rest.filter((f) => f.release.id === r.id).map(row)}
          </section>
        ))}
        {list.length === 0 && (
          <p className="text-body-secondary mt-3">
            {t('app.expert.none')}{' '}
            <button
              type="button"
              className="btn btn-link p-0 align-baseline"
              onClick={() => {
                setQ('');
                setChip(null);
                setLine(null);
                setChannel(null);
                setFeat(new Set());
                setAbcOnly(false);
              }}
            >
              {t('app.expert.reset')}
            </button>
          </p>
        )}
      </div>
      <div className="col-12 col-lg-5">
        <div className="wled-sticky">{sel ? <InstallPanel fw={sel} support={support} onHelp={onHelp} /> : null}</div>
      </div>
    </div>
  );
}
