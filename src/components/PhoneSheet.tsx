'use client';

import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useIsPhone } from '@/hooks/useIsPhone';

interface PhoneSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

/**
 * On a phone: a sheet that rises from the bottom while `open`, and is hidden (but kept mounted,
 * so its state stays) otherwise. On desktop: no sheet at all, the children are part of the page.
 */
export default function PhoneSheet({ open, onClose, title, children }: PhoneSheetProps) {
  const phone = useIsPhone();
  const showing = open && phone;
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!showing) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      root.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
      if (opener?.isConnected) opener.focus();
    };
  }, [showing, onClose]);

  return (
    <div
      className={
        open
          ? 'fixed inset-0 z-[60] flex items-end bg-black/70 lg:static lg:z-auto lg:block lg:bg-transparent'
          : 'hidden lg:block'
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role={showing ? 'dialog' : undefined}
        aria-modal={showing ? true : undefined}
        aria-labelledby={showing ? titleId : undefined}
        className="max-h-[88dvh] w-full space-y-4 overflow-y-auto overscroll-contain rounded-t-2xl border-t border-decidarr-border bg-decidarr-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] lg:max-h-none lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0"
      >
        <div className="flex items-center justify-between lg:hidden">
          <h2 id={titleId} className="font-display text-lg font-bold">
            {title}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={`Close ${title.toLowerCase()}`}
            className="btn btn-ghost w-11 !px-0"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
