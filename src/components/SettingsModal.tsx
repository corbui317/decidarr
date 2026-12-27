'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { EASE_OUT } from '@/lib/motion';
import { useAuth } from '@/context/AuthContext';
import GeneralTab from './settings/GeneralTab';
import IntegrationsTab from './settings/IntegrationsTab';
import AppearanceTab from './settings/AppearanceTab';
import AdminTab from './settings/AdminTab';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Tab = 'general' | 'integrations' | 'appearance' | 'admin';

export default function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  const { isAdmin, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<Tab>('appearance');
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  const switchTab = useCallback((tab: Tab) => {
    setActiveTab(tab);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    // Whatever had focus when the dialog opened (the Settings button) gets it back on close.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = setTimeout(() => closeButtonRef.current?.focus(), 50);
    return () => {
      clearTimeout(timer);
      if (opener?.isConnected) opener.focus();
    };
  }, [isOpen]);

  // The page behind the dialog must not scroll (or rubber-band) while it is open.
  useEffect(() => {
    if (!isOpen) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !modalRef.current) return;

    const modal = modalRef.current;
    const focusableSelector =
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;

      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (el) => el.offsetParent !== null
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, activeTab]);

  const tabs: { id: Tab; label: string; adminOnly?: boolean }[] = [
    { id: 'appearance', label: 'Appearance' },
    { id: 'general', label: 'General', adminOnly: true },
    { id: 'integrations', label: 'Integrations', adminOnly: true },
    { id: 'admin', label: 'Users', adminOnly: true },
  ];

  const visibleTabs = tabs.filter((tab) => !tab.adminOnly || isAdmin);

  return (
    <AnimatePresence>
      {isOpen && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: 0.2, ease: EASE_OUT } }}
        exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
        className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 pr-[max(1rem,env(safe-area-inset-right,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] overscroll-contain">
        <motion.div
          ref={modalRef}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1, transition: { duration: 0.2, ease: EASE_OUT } }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12, ease: EASE_OUT } }}
          className="bg-decidarr-surface border border-decidarr-border rounded-2xl max-w-2xl w-full h-[min(40rem,90dvh)] flex flex-col shadow-2xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-title"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-decidarr-border">
            <h2 id="settings-title" className="font-display text-xl sm:text-2xl font-bold text-decidarr-text">
              Settings
            </h2>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="text-decidarr-text-muted hover:text-decidarr-text transition-colors focus:outline-none focus:ring-2 focus:ring-decidarr-primary rounded-lg p-2 min-w-[44px] min-h-[44px] flex items-center justify-center"
            >
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>

          <div className="flex overflow-x-auto overscroll-x-contain border-b border-decidarr-border px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Settings sections">
            {visibleTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-controls={`tab-panel-${tab.id}`}
                onClick={() => switchTab(tab.id)}
                className={`shrink-0 min-h-[44px] px-4 py-3 text-sm font-medium transition-colors border-b-2 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-decidarr-primary ${
                  activeTab === tab.id
                    ? 'border-decidarr-primary text-decidarr-primary'
                    : 'border-transparent text-decidarr-text-muted hover:text-decidarr-text'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain p-6">
            {activeTab === 'appearance' && <AppearanceTab />}
            {activeTab === 'general' && <GeneralTab />}
            {activeTab === 'integrations' && <IntegrationsTab />}
            {activeTab === 'admin' && <AdminTab />}
          </div>

          {/* On phones the header has no Logout, to leave room for the machine's controls. */}
          <div className="border-t border-decidarr-border p-4 lg:hidden">
            <button type="button" onClick={() => void logout?.()} className="btn btn-secondary w-full">
              Log out
            </button>
          </div>
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
}
