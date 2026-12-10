import { DARK_VARIANT } from './rainbowColors';

/**
 * Coloured page title, the recognition mark of all WLED tools (G-35).
 * Each site keeps its own legacy colour sequence (one colour per non-space character).
 * In dark mode, colours that would be unreadable on a dark background get a lighter variant.
 */

export interface RainbowTitleProps {
  text: string;
  /** one CSS colour per non-space character of `text` */
  colors: readonly string[];
  as?: 'h1' | 'p';
}

export function RainbowTitle({ text, colors, as: Tag = 'h1' }: RainbowTitleProps) {
  let i = 0;
  return (
    <Tag className="wled-rainbow">
      {/* readable text for screen readers; aria-label is not allowed on <p> (axe aria-prohibited-attr) */}
      <span className="visually-hidden">{text}</span>
      {[...text].map((ch, k) => {
        if (ch === ' ')
          return (
            <span key={k} aria-hidden="true">
              {' '}
            </span>
          );
        const c = colors[i++ % colors.length] ?? 'currentColor';
        return (
          <span key={k} aria-hidden="true" style={{ '--c': c, '--c-dark': DARK_VARIANT[c] ?? c } as React.CSSProperties}>
            {ch}
          </span>
        );
      })}
    </Tag>
  );
}
