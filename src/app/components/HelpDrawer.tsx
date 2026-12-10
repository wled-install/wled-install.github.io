import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Chip } from '../../core/firmware/espImage';

interface Tip {
  id: string;
  chips: 'all' | string[];
  title: string;
  items: string[];
}

/** Help list for installation problems and questions (INS-15); tips for the selected chip come first. */
export function HelpDrawer({ open, onClose, chip }: { open: boolean; onClose: () => void; chip: Chip | null }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const tips = t('app.tips', { returnObjects: true }) as Tip[];
  const relevant = (tip: Tip) => tip.chips !== 'all' && !!chip && tip.chips.includes(chip);
  const ordered = [...tips].sort((a, b) => Number(relevant(b)) - Number(relevant(a)));
  return (
    <dialog
      ref={dialog}
      className="wled-drawer"
      aria-labelledby="help-title"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      <div className="wled-drawer-in">
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h2 id="help-title" className="h4 mb-0">
            {t('app.helpTitle')}
          </h2>
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onClose}>
            {t('app.close')}
          </button>
        </div>
        <p className="small text-body-secondary">{chip ? t('app.helpChip', { chip }) : t('app.helpGeneric')}</p>
        {ordered.map((tip) => (
          <details key={tip.id} className={`card mb-2 ${relevant(tip) ? 'border-primary' : ''}`} open={relevant(tip) || undefined}>
            <summary className="card-header bg-transparent border-0 fw-semibold d-flex justify-content-between gap-2">
              {tip.title}
              {relevant(tip) && <span className="badge text-bg-primary">{t('app.important', { chip })}</span>}
            </summary>
            <div className="card-body pt-0 small">
              <ul className="mb-0 ps-3">
                {tip.items.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          </details>
        ))}
      </div>
    </dialog>
  );
}
