import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

/**
 * Fits a single line of text to the width its container gives it, shrinking the
 * font from `max` down to `min` instead of letting it spill or clip. The span is
 * block/width:100% and overflow hidden, so `scrollWidth` vs `clientWidth` is the
 * fit; a ResizeObserver re-measures when the container or the text changes (a
 * config-driven house name, a longer dock label, a window resize).
 */
export function FitText({ children, className, max, min = 12, step = 1, style }: {
  children: ReactNode;
  className?: string;
  /** Largest font size in px. */
  max: number;
  /** Smallest font size in px; below this the text may overflow rather than become unreadable. */
  min?: number;
  step?: number;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fontSize, setFontSize] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = `${max}px`;
      let size = max;
      while (size > min && el.scrollWidth > el.clientWidth + 1) {
        size -= step;
        el.style.fontSize = `${size}px`;
      }
      setFontSize(size);
    };
    fit();
    // jsdom and a few test environments have no ResizeObserver; the initial fit
    // still runs, and a browser gets the observer. Without the guard the
    // layout effect throws in exactly those environments.
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children, max, min, step]);

  return (
    <span
      ref={ref}
      className={className}
      style={{
        ...style,
        display: 'block',
        width: '100%',
        minWidth: 0,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        fontSize,
      }}
    >
      {children}
    </span>
  );
}
