import { useTranslation } from 'react-i18next';
import { pick, type Lang } from '../../shared';
import type { Chip } from '../../core/firmware/espImage';
import {
  boardById,
  byId,
  featuredBoards,
  fmtDate,
  forBoard,
  genericForChip,
  linesOf,
  OFFERED_CHIPS,
  releasesOf,
  variantName,
} from '../data';
import { hasStable } from '../../core/firmwareIndex';
import type { UsbSupport } from '../support';
import { ChannelBadge, FeatureTags } from './bits';
import { DetectBox } from './DetectBox';
import { InstallPanel } from './InstallPanel';

export interface GuidedState {
  step: 1 | 2 | 3 | 4;
  board: string | null;
  chip: Chip | null;
  line: string | null;
  release: string | null;
  fw: string | null;
}
export const GUIDED_START: GuidedState = { step: 1, board: null, chip: null, line: null, release: null, fw: null };

export interface GuidedProps {
  state: GuidedState;
  setState: (s: GuidedState) => void;
  support: UsbSupport;
  onHelp: () => void;
}

/** Hardware-first selection (INS-02): board → software → version → variant; ABC! boards jump to their recommendation. */
export function Guided({ state: s, setState, support, onHelp }: GuidedProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const set = (patch: Partial<GuidedState>) => setState({ ...s, ...patch });
  const chooseBoard = (id: string) => setState({ ...GUIDED_START, step: 2, board: id });
  const chooseChip = (chip: Chip) => setState({ ...GUIDED_START, step: 2, chip });

  const board = s.board ? boardById.get(s.board) : undefined;
  const steps: [string, string | null][] = [
    [t('app.steps.board'), board ? board.name.replace('ABC! WLED Controller ', 'ABC! ') : s.chip],
    [
      t('app.steps.software'),
      s.line ? (linesOf(genericForChip(s.chip ?? 'ESP32')).find((l) => l.id === s.line)?.name[lang === 'de' ? 'de' : 'en'] ?? null) : null,
    ],
    [
      t('app.steps.version'),
      s.release ? (releasesOf(genericForChip(s.chip ?? 'ESP32')).find((r) => r.id === s.release)?.version ?? null) : null,
    ],
    [t('app.steps.variant'), s.fw ? (byId(s.fw) ? variantName(byId(s.fw)!) : null) : null],
  ];
  const shown = s.board ? steps.slice(0, 1) : steps;

  return (
    <div>
      <p className="text-body-secondary">{t('app.intro')}</p>
      <nav aria-label={t('app.steps.board')} className="d-flex flex-wrap gap-2 mb-3">
        {shown.map(([label, value], i) => {
          const n = (i + 1) as GuidedState['step'];
          const reachable = !!value || s.step >= n;
          return (
            <button
              key={label}
              type="button"
              className={`btn btn-sm rounded-pill ${s.step === n ? 'btn-primary' : 'btn-outline-secondary'}`}
              disabled={!reachable}
              aria-current={s.step === n ? 'step' : undefined}
              onClick={() => (n === 1 ? setState({ ...s, step: 1 }) : set({ step: n }))}
            >
              {value ? '✓' : n} {label}
              {value ? `: ${value}` : ''}
            </button>
          );
        })}
      </nav>

      {s.step === 1 && (
        <>
          <h2 className="h6 text-uppercase text-body-secondary mt-3">{t('app.abc')}</h2>
          <div className="row g-2">
            {featuredBoards.map((b) => (
              <div className="col-12 col-md-4" key={b.id}>
                <button
                  type="button"
                  className="card w-100 text-start h-100 wled-pick"
                  aria-pressed={s.board === b.id}
                  onClick={() => chooseBoard(b.id)}
                >
                  <span className="card-body d-flex gap-3 align-items-center">
                    <span className="wled-thumb" aria-hidden="true">
                      <BoardThumb id={b.id} image={b.image} />
                    </span>
                    <span>
                      <span className="d-block fw-semibold">{b.name}</span>
                      {b.spec && <span className="d-block small text-body-secondary">{pick(b.spec, lang)}</span>}
                    </span>
                  </span>
                </button>
              </div>
            ))}
          </div>
          <p className="small text-body-secondary mt-2 mb-0">{t('app.abcNote')}</p>
          <h2 className="h6 text-uppercase text-body-secondary mt-4">{t('app.otherChip')}</h2>
          <div className="row g-2">
            {OFFERED_CHIPS.map((chip) => (
              <div className="col-6 col-md-4 col-lg-2" key={chip}>
                <button
                  type="button"
                  className="card w-100 text-start h-100 wled-pick"
                  aria-pressed={s.chip === chip}
                  onClick={() => chooseChip(chip)}
                >
                  <span className="card-body d-grid gap-1">
                    <span className="fw-semibold">{chip}</span>
                    <span className="small text-body-secondary">{t(`app.chipHint.${chip}`)}</span>
                    <span className="small text-body-secondary">
                      {t('app.versionCount', { count: releasesOf(genericForChip(chip)).length })}
                    </span>
                  </span>
                </button>
              </div>
            ))}
          </div>
          <DetectBox support={support} onBoard={chooseBoard} onChip={chooseChip} />
        </>
      )}

      {s.step >= 2 && board && (
        <BoardView
          boardId={board.id}
          fwId={s.fw}
          onSelect={(id) => set({ fw: id })}
          onGeneric={chooseChip}
          support={support}
          onHelp={onHelp}
        />
      )}

      {s.step === 2 && !board && s.chip && (
        <>
          <h2 className="h5 mb-3">{t('app.whichSoftware', { chip: s.chip })}</h2>
          <div className="row g-2">
            {linesOf(genericForChip(s.chip)).map((l) => {
              // "for most users" only holds where the line offers a stable version for this chip (INS-82)
              const stable = hasStable(genericForChip(s.chip!).filter((f) => f.line.id === l.id));
              return (
                <div className="col-12 col-md-6" key={l.id}>
                  <button
                    type="button"
                    className="card w-100 text-start h-100 wled-pick"
                    aria-pressed={s.line === l.id}
                    onClick={() => set({ step: 3, line: l.id, release: null, fw: null })}
                  >
                    <span className="card-body d-grid gap-1">
                      <span className="d-flex flex-wrap gap-2 align-items-center">
                        <span className="fw-semibold">{pick(l.name, lang)}</span>
                        <span
                          className={`badge ${l.kind !== 'standard' ? 'text-bg-secondary' : stable ? 'text-bg-primary' : 'text-bg-warning'}`}
                        >
                          {l.kind !== 'standard' ? t('app.fork') : stable ? t('app.forMost') : t('app.devOnly')}
                        </span>
                      </span>
                      <span className="small text-body-secondary">
                        {l.kind === 'standard' && !stable ? t('app.devOnlyText', { chip: s.chip }) : pick(l.description, lang)}
                      </span>
                      <span className="small text-body-secondary">
                        {releasesOf(genericForChip(s.chip!).filter((f) => f.line.id === l.id))
                          .map((r) => r.version)
                          .join(' · ')}
                      </span>
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {s.step === 3 && !board && s.chip && s.line && (
        <VersionStep chip={s.chip} line={s.line} selected={s.release} onPick={(id) => set({ step: 4, release: id, fw: null })} />
      )}

      {s.step === 4 && !board && s.chip && s.release && (
        <VariantStep chip={s.chip} release={s.release} fwId={s.fw} onSelect={(id) => set({ fw: id })} support={support} onHelp={onHelp} />
      )}
    </div>
  );
}

/** Product images that really exist (scripts/import-board-images.py); missing ones are never requested. */
const BOARD_IMAGES = import.meta.glob<string>('../../assets/boards/*.webp', { eager: true, import: 'default', query: '?url' });
const boardImage = (image: string | null) => (image ? BOARD_IMAGES[`../../assets/boards/${image}.webp`] : undefined);

/** Product image if present, otherwise the model name (images are added by the owner later). */
function BoardThumb({ id, image }: { id: string; image: string | null }) {
  const src = boardImage(image);
  if (!src) return <>{id.toUpperCase()}</>;
  return <img src={src} alt="" width={56} height={40} />;
}

function VersionStep({
  chip,
  line,
  selected,
  onPick,
}: {
  chip: Chip;
  line: string;
  selected: string | null;
  onPick: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const list = genericForChip(chip).filter((f) => f.line.id === line);
  const rels = releasesOf(list);
  const stable = hasStable(list);
  const lineName = list[0] ? pick(list[0].line.name, lang) : line;
  return (
    <>
      <h2 className="h5 mb-1">{t('app.whichVersion', { line: lineName })}</h2>
      <p className="text-body-secondary">{t(stable ? 'app.whichVersionHint' : 'app.whichVersionNoStable', { chip })}</p>
      {rels.map((r, i) => {
        const header =
          i === 0 || rels[i - 1]!.channel !== r.channel ? (
            <h3 className="h6 text-uppercase text-body-secondary mt-3" key={`h-${r.channel}`}>
              {t(`app.channel.${r.channel}`)}{' '}
              <span className="text-transform-none fw-normal small">· {t(`app.channelHelp.${r.channel}`)}</span>
            </h3>
          ) : null;
        const n = list.filter((f) => f.release.id === r.id).length;
        // without a stable version the hint above cannot point to one: mark the recommended release instead
        const recommended = !stable && list.some((f) => f.release.id === r.id && f.recommended);
        return (
          <div key={r.id}>
            {header}
            <button
              type="button"
              className="card w-100 text-start mb-2 wled-pick"
              aria-pressed={selected === r.id}
              onClick={() => onPick(r.id)}
            >
              <span className="card-body d-flex justify-content-between align-items-center gap-2">
                <span>
                  <span className="fw-semibold fs-6">{r.version}</span>{' '}
                  <span className="small text-body-secondary">
                    {r.date ? ` · ${fmtDate(r.date, lang)}` : ''}
                    {r.note ? ` · ${pick(r.note, lang)}` : ''}
                  </span>
                  <span className="d-block small text-body-secondary">{t('app.variantsFor', { count: n, chip })}</span>
                </span>
                <span className="d-flex flex-wrap gap-2 justify-content-end">
                  {recommended && <span className="badge text-bg-primary">{t('app.recommended')}</span>}
                  <ChannelBadge channel={r.channel} />
                </span>
              </span>
            </button>
          </div>
        );
      })}
    </>
  );
}

function VariantList({
  list,
  fwId,
  onSelect,
  name,
}: {
  list: ReturnType<typeof genericForChip>;
  fwId: string | null;
  onSelect: (id: string) => void;
  name: string;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  return (
    <div className="list-group">
      {list.map((f) => (
        <label key={f.id} className="list-group-item d-flex gap-2 align-items-start">
          <input className="form-check-input mt-1" type="radio" name={name} checked={fwId === f.id} onChange={() => onSelect(f.id)} />
          <span>
            <span className="fw-semibold">{variantName(f)}</span>{' '}
            {f.recommended && <span className="badge text-bg-primary">{t('app.recommended')}</span>}
            <span className="d-block small">
              {f.info.features.length || f.info.psram ? (
                <FeatureTags fw={f} />
              ) : (
                <span className="text-body-secondary">{t('app.basic')}</span>
              )}
            </span>
            <span className="d-block small text-body-secondary">{pick(f.label, lang)}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

function VariantStep({
  chip,
  release,
  fwId,
  onSelect,
  support,
  onHelp,
}: {
  chip: Chip;
  release: string;
  fwId: string | null;
  onSelect: (id: string) => void;
  support: UsbSupport;
  onHelp: () => void;
}) {
  const { t } = useTranslation();
  const list = genericForChip(chip).filter((f) => f.release.id === release);
  const current = list.find((f) => f.id === fwId) ?? list[0];
  if (!current) return null;
  return (
    <div className="row g-3">
      <div className="col-12 col-lg-6">
        <h2 className="h5">{t('app.chooseVariant')}</h2>
        {list.length === 1 && <p className="text-body-secondary small">{t('app.onlyOneVariant')}</p>}
        <VariantList list={list} fwId={current.id} onSelect={onSelect} name="variant" />
        <details className="mt-2">
          <summary className="small text-body-secondary">{t('app.whichVariant')}</summary>
          <p className="small text-body-secondary">{t('app.whichVariantText')}</p>
        </details>
      </div>
      <div className="col-12 col-lg-6">
        <InstallPanel fw={current} support={support} onHelp={onHelp} highlight />
      </div>
    </div>
  );
}

function BoardView({
  boardId,
  fwId,
  onSelect,
  onGeneric,
  support,
  onHelp,
}: {
  boardId: string;
  fwId: string | null;
  onSelect: (id: string) => void;
  onGeneric: (c: Chip) => void;
  support: UsbSupport;
  onHelp: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const b = boardById.get(boardId)!;
  const list = [...forBoard(boardId)].sort((x, y) => Number(y.recommended) - Number(x.recommended));
  const current = list.find((f) => f.id === fwId) ?? list.find((f) => f.recommended) ?? list[0];
  if (!current) return null;
  return (
    <div className="row g-3">
      <div className="col-12 col-lg-6">
        <InstallPanel fw={current} support={support} onHelp={onHelp} />
      </div>
      <div className="col-12 col-lg-6">
        <h2 className="h5">{t('app.otherVersionsFor', { board: b.name })}</h2>
        <div className="list-group">
          {list.map((f) => (
            <label key={f.id} className="list-group-item d-flex gap-2 align-items-start">
              <input
                className="form-check-input mt-1"
                type="radio"
                name="boardfw"
                checked={current.id === f.id}
                onChange={() => onSelect(f.id)}
              />
              <span className="flex-grow-1">
                <span className="fw-semibold">
                  {pick(f.line.name, lang)} {f.release.version}
                </span>{' '}
                {f.recommended && <span className="badge text-bg-primary me-1">{t('app.recommended')}</span>}
                <FeatureTags fw={f} />
                <span className="d-block small text-body-secondary">{pick(f.label, lang)}</span>
              </span>
              <ChannelBadge channel={f.release.channel} />
            </label>
          ))}
        </div>
        <p className="small text-body-secondary mt-2">
          {t('app.genericInstead')}{' '}
          <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={() => onGeneric(b.chip)}>
            {t('app.genericChoose', { chip: b.chip })}
          </button>
        </p>
      </div>
    </div>
  );
}
