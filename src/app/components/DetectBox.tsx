import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Chip } from '../../core/firmware/espImage';
import { featuredBoards, firmwares, OFFERED_CHIPS } from '../data';
import { detectBoard, type Detected } from '../detect';
import type { UsbSupport } from '../support';

export interface DetectBoxProps {
  support: UsbSupport;
  onBoard: (id: string) => void;
  onChip: (chip: Chip) => void;
  /** for tests and the demo: replaces the real Web Serial detection */
  detect?: () => Promise<Detected>;
}

/** ABC! boards that fit the detected chip and flash size (from their firmware packages). */
export function matchingAbc(d: Detected): string[] {
  return featuredBoards
    .filter(
      (b) => b.chip === d.chip && firmwares.some((f) => f.board === b.id && (d.flashMb == null || f.info.flash.size_mb === d.flashMb)),
    )
    .map((b) => b.id);
}

/** Optional detection; afterwards the user says whether it is an ABC! or a generic controller (INS-04). */
export function DetectBox({ support, onBoard, onChip, detect = detectBoard }: DetectBoxProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'busy' | Detected | { error: string }>('idle');
  if (support === 'none') return null;
  const run = async () => {
    setState('busy');
    try {
      setState(await detect());
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setState(/No port selected|NotFoundError/i.test(msg) ? 'idle' : { error: msg });
    }
  };
  if (typeof state === 'object' && 'chip' in state) {
    const d = state;
    if (!OFFERED_CHIPS.includes(d.chip)) {
      return <div className="alert alert-warning mt-3 small">{t('app.detect.unsupported', { chip: d.chip })}</div>;
    }
    const abc = matchingAbc(d);
    return (
      <div className="card mt-3">
        <div className="card-body d-grid gap-2">
          <div>
            <strong className="text-success">{t('app.detect.found', { chip: d.chip, size: d.flashMb ?? '?' })}</strong>
            <div className="small text-body-secondary">{abc.length ? t('app.detect.askAbc') : t('app.detect.noAbc')}</div>
          </div>
          <div className="d-flex flex-wrap gap-2">
            {abc.map((id) => (
              <button key={id} type="button" className="btn btn-outline-primary" onClick={() => onBoard(id)}>
                {featuredBoards.find((b) => b.id === id)?.name}
              </button>
            ))}
            <button type="button" className="btn btn-outline-primary" onClick={() => onChip(d.chip)}>
              {abc.length ? t('app.detect.other', { chip: d.chip }) : t('app.detect.generic', { chip: d.chip })}
            </button>
          </div>
          <div>
            <button type="button" className="btn btn-link btn-sm p-0" onClick={() => setState('idle')}>
              {t('app.detect.discard')}
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="d-flex flex-wrap gap-2 align-items-center border border-dashed rounded p-2 px-3 mt-3 small wled-detect">
      <span className="text-body-secondary">{t('app.detect.unsure')}</span>
      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={run} disabled={state === 'busy'}>
        {t('app.detect.button')}
      </button>
      {state === 'busy' && <span className="text-body-secondary">{t('app.detect.busy')}</span>}
      {typeof state === 'object' && 'error' in state && <span className="text-danger">{t('app.detect.failed', { msg: state.error })}</span>}
    </div>
  );
}
