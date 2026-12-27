'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useIsPhone } from '@/hooks/useIsPhone';

/** The most a machine is enlarged to fill a phone. */
const MAX_SCALE = 1.35;

/**
 * On a phone, enlarges its child (a machine drawn at a fixed size) until it nearly fills the width.
 * On desktop it leaves the child as it is.
 */
export default function FitToWidth({ children }: { children: React.ReactNode }) {
  const phone = useIsPhone();
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, height: 0 });

  useLayoutEffect(() => {
    const box = outer.current;
    const content = inner.current;
    if (!box || !content) return;
    const measure = () => {
      const natural = content.offsetWidth;
      const available = box.clientWidth;
      const scale = phone && natural > 0 ? Math.min(available / natural, MAX_SCALE) : 1;
      setFit({ scale, height: content.offsetHeight * scale });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(content);
    return () => observer.disconnect();
  }, [phone]);

  return (
    <div ref={outer} className="flex w-full justify-center" style={fit.scale !== 1 ? { height: fit.height } : undefined}>
      <div
        ref={inner}
        className="w-max shrink-0 self-start"
        style={fit.scale !== 1 ? { transform: `scale(${fit.scale})`, transformOrigin: 'top center' } : undefined}
      >
        {children}
      </div>
    </div>
  );
}
