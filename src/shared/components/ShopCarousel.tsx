import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { carousel } from '../region/shop';

const INTERVAL_MS = 5000; // legacy sites: 3000, too short together with the cross-fade

/**
 * Product carousel advertising the own shop (G-05), without Bootstrap's JS.
 * All slides are stacked in a box of fixed proportions and cross-fade, so the page never jumps.
 * Pauses on hover/focus, has a pause button and does not auto-advance with prefers-reduced-motion.
 */
const noSubscribe = () => () => undefined;

export function ShopCarousel() {
  const { t } = useTranslation();
  const items = carousel.items;
  const [index, setIndex] = useState(0);
  // prerendered HTML starts playing; the browser applies prefers-reduced-motion after hydration
  const reducedMotion = useSyncExternalStore(
    noSubscribe,
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false,
  );
  const [userPaused, setUserPaused] = useState<boolean | null>(null);
  const paused = userPaused ?? reducedMotion;
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (paused || hover || focused || items.length < 2) return;
    const next = (index + 1) % items.length;
    const timer = window.setInterval(() => {
      // a picture that is still loading would fade in as an empty box: stay and look again next time
      if (viewport.current?.querySelectorAll('img')[next]?.complete) setIndex(next);
    }, INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [index, paused, hover, focused, items.length]);

  const aspectRatio = items[0] && `${items[0].width} / ${items[0].height}`;
  const go = (i: number) => setIndex((i + items.length) % items.length);
  const base = import.meta.env.BASE_URL;
  return (
    <section
      className="wled-carousel"
      aria-roledescription="carousel"
      aria-label={t('carousel.label')}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={(e) => setFocused(e.target.matches(':focus-visible'))} // keyboard only: a mouse click must not stop it for good
      onBlur={(e) => setFocused(e.currentTarget.contains(e.relatedTarget))}
    >
      <div className="wled-carousel-viewport" ref={viewport} style={{ aspectRatio }}>
        {items.map((item, i) => (
          <a
            key={item.image}
            href={carousel.link}
            target="_blank"
            rel="noopener"
            className={`wled-carousel-slide${i === index ? ' active' : ''}`}
            aria-roledescription="slide"
            aria-label={t('carousel.slide', { n: i + 1, total: items.length })}
          >
            <img src={base + item.image} alt={item.alt} width={item.width} height={item.height} loading={i === 0 ? 'eager' : 'lazy'} />
          </a>
        ))}
      </div>
      <div className="d-flex justify-content-center align-items-center gap-2 mt-2">
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => go(index - 1)} aria-label={t('carousel.prev')}>
          ‹
        </button>
        {items.map((item, i) => (
          <button
            key={item.image}
            type="button"
            className={`wled-dot${i === index ? ' active' : ''}`}
            onClick={() => go(i)}
            aria-label={t('carousel.slide', { n: i + 1, total: items.length })}
            aria-current={i === index ? 'true' : undefined}
          />
        ))}
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => go(index + 1)} aria-label={t('carousel.next')}>
          ›
        </button>
        <button type="button" className="btn btn-sm btn-link" onClick={() => setUserPaused(!paused)}>
          {paused ? t('carousel.play') : t('carousel.pause')}
        </button>
      </div>
    </section>
  );
}
