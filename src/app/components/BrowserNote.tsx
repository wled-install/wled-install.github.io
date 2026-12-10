import { useTranslation } from 'react-i18next';
import type { UsbSupport } from '../support';

/** Notice right at the install button (INS-17). */
export function BrowserNote({ support }: { support: UsbSupport }) {
  const { t } = useTranslation();
  if (support === 'ok') return null;
  const cls = support === 'none' ? 'alert-secondary' : 'alert-warning';
  return (
    <div className={`alert ${cls} small mb-0 py-2`} role="note">
      <strong>{t(support === 'none' ? 'app.browser.none' : 'app.browser.firefox')}</strong>{' '}
      {t(support === 'none' ? 'app.browser.noneText' : 'app.browser.firefoxText')}
    </div>
  );
}
