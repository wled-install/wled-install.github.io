// Small inline icons for the header (G-40). Decorative: every icon sits next to a visible text,
// so they are hidden from assistive technology. Symbols from Bootstrap Icons (MIT license,
// https://icons.getbootstrap.com), flags drawn here.
import type { Lang } from '../config';
import type { ThemeChoice } from '../theme/theme';

const ICON = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true, focusable: false } as const;

/** question mark in a circle (help) */
export function HelpIcon() {
  return (
    <svg {...ICON} className="wled-icon">
      <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16" />
      <path d="M5.255 5.786a.237.237 0 0 0 .241.247h.825c.138 0 .248-.113.266-.25.09-.656.54-1.134 1.342-1.134.686 0 1.314.343 1.314 1.168 0 .635-.374.927-.965 1.371-.673.489-1.206 1.06-1.168 1.987l.003.217a.25.25 0 0 0 .25.246h.811a.25.25 0 0 0 .25-.25v-.105c0-.718.273-.927 1.01-1.486.609-.463 1.244-.977 1.244-2.056 0-1.511-1.276-2.241-2.673-2.241-1.267 0-2.655.59-2.75 2.286m1.557 5.763c0 .533.425.927 1.01.927.609 0 1.028-.394 1.028-.927 0-.552-.42-.94-1.029-.94-.584 0-1.009.388-1.009.94" />
    </svg>
  );
}

const THEME_PATHS: Record<ThemeChoice, string> = {
  // circle-half: follows the system
  system: 'M8 15A7 7 0 1 0 8 1zm0 1A8 8 0 1 1 8 0a8 8 0 0 1 0 16',
  // sun
  light:
    'M8 11a3 3 0 1 1 0-6 3 3 0 0 1 0 6m0 1a4 4 0 1 0 0-8 4 4 0 0 0 0 8M8 0a.5.5 0 0 1 .5.5v2a.5.5 0 0 1-1 0v-2A.5.5 0 0 1 8 0m0 13a.5.5 0 0 1 .5.5v2a.5.5 0 0 1-1 0v-2A.5.5 0 0 1 8 13m8-5a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1 0-1h2a.5.5 0 0 1 .5.5M3 8a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1 0-1h2A.5.5 0 0 1 3 8m10.657-5.657a.5.5 0 0 1 0 .707l-1.414 1.415a.5.5 0 1 1-.707-.708l1.414-1.414a.5.5 0 0 1 .707 0m-9.193 9.193a.5.5 0 0 1 0 .707L3.05 13.657a.5.5 0 0 1-.707-.707l1.414-1.414a.5.5 0 0 1 .707 0m9.193 2.121a.5.5 0 0 1-.707 0l-1.414-1.414a.5.5 0 0 1 .707-.707l1.414 1.414a.5.5 0 0 1 0 .707M4.464 4.465a.5.5 0 0 1-.707 0L2.343 3.05a.5.5 0 1 1 .707-.707l1.414 1.414a.5.5 0 0 1 0 .708',
  // moon
  dark: 'M6 .278a.77.77 0 0 1 .08.858 7.2 7.2 0 0 0-.878 3.46c0 4.021 3.278 7.277 7.318 7.277q.792-.001 1.533-.16a.79.79 0 0 1 .81.316.73.73 0 0 1-.031.893A8.35 8.35 0 0 1 8.344 16C3.734 16 0 12.286 0 7.71 0 4.266 2.114 1.312 5.124.06A.75.75 0 0 1 6 .278M4.858 1.311A7.27 7.27 0 0 0 1.025 7.71c0 4.02 3.279 7.276 7.319 7.276a7.32 7.32 0 0 0 5.205-2.162q-.506.063-1.029.063c-4.61 0-8.343-3.714-8.343-8.29 0-1.167.242-2.278.681-3.286',
};

/** symbol of the chosen theme: half circle (system), sun (light), moon (dark) */
export function ThemeIcon({ theme }: { theme: ThemeChoice }) {
  return (
    <svg {...ICON} className="wled-icon" data-theme-icon={theme}>
      <path d={THEME_PATHS[theme]} />
    </svg>
  );
}

const STRIPES: Partial<Record<Lang, string[]>> = {
  de: ['#000', '#dd0000', '#ffce00'],
  ru: ['#fff', '#0039a6', '#d52b1e'],
  ua: ['#0057b7', '#ffd700'],
};

/** flag of the language; English shows the Union Jack */
export function FlagIcon({ lang }: { lang: Lang }) {
  const props = { width: 21, height: 14, 'aria-hidden': true, focusable: false, className: 'wled-flag', 'data-flag': lang } as const;
  const stripes = STRIPES[lang];
  if (stripes) {
    const h = 14 / stripes.length;
    return (
      <svg {...props} viewBox="0 0 21 14">
        {stripes.map((c, i) => (
          <rect key={c} y={i * h} width="21" height={h} fill={c} />
        ))}
      </svg>
    );
  }
  return (
    <svg {...props} viewBox="0 0 60 30" preserveAspectRatio="none">
      <clipPath id="wled-flag-gb-t">
        <path d="M30 15h30v15zv15H0zH0V0zV0h30z" />
      </clipPath>
      <path d="M0 0v30h60V0z" fill="#012169" />
      <path d="M0 0l60 30m0-30L0 30" stroke="#fff" strokeWidth="6" />
      <path d="M0 0l60 30m0-30L0 30" clipPath="url(#wled-flag-gb-t)" stroke="#c8102e" strokeWidth="4" />
      <path d="M30 0v30M0 15h60" stroke="#fff" strokeWidth="10" />
      <path d="M30 0v30M0 15h60" stroke="#c8102e" strokeWidth="6" />
    </svg>
  );
}
