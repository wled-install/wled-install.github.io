import { useTranslation } from 'react-i18next';
import type { Firmware } from '../../core/firmwareIndex';

const CHANNEL_CLASS = { stable: 'text-bg-success', nightly: 'text-bg-info', old: 'text-bg-secondary', exp: 'text-bg-warning' } as const;

export function ChannelBadge({ channel }: { channel: keyof typeof CHANNEL_CLASS }) {
  const { t } = useTranslation();
  return <span className={`badge ${CHANNEL_CLASS[channel]}`}>{t(`app.channel.${channel}`)}</span>;
}

/** Features from build-info.json (ethernet, audio, …) plus PSRAM. */
export function FeatureTags({ fw }: { fw: Firmware }) {
  const { t } = useTranslation();
  const tags = [...fw.info.features, ...(fw.info.psram ? ['psram'] : [])];
  return (
    <>
      {tags.map((f) => (
        <span key={f} className="badge rounded-pill text-bg-light border me-1 fw-normal">
          {t(`app.feature.${f}`, { defaultValue: f })}
        </span>
      ))}
    </>
  );
}
