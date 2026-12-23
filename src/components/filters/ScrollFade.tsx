'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface ScrollFadeProps {
  children: ReactNode;
}

const FADE = 'linear-gradient(to bottom, black calc(100% - 1.5rem), transparent)';

/**
 * A chip list capped at three rows (row-aligned, so no chip is cut mid-glyph).
 * When there is more below, the bottom edge fades out and a thin scrollbar stays visible.
 */
export default function ScrollFade({ children }: ScrollFadeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 1);
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [update, children]);

  return (
    <div
      ref={ref}
      onScroll={update}
      className="flex flex-wrap content-start gap-2 max-h-[6.25rem] overflow-y-auto pr-1 [scrollbar-width:thin] [scrollbar-color:var(--decidarr-border)_transparent]"
      style={moreBelow ? { maskImage: FADE, WebkitMaskImage: FADE } : undefined}
    >
      {children}
    </div>
  );
}
