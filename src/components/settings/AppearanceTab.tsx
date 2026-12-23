'use client';

import { useState, useCallback } from 'react';
import {
  AnimationStyle,
  AnimationSpeed,
  spinHistoryApi,
} from '@/lib/api';
import {
  ANIMATION_STYLE_LABELS,
  ANIMATION_SPEED_LABELS,
} from '@/components/animations';
import { Check } from 'lucide-react';
import { THEME_CONFIG, AppTheme, useTheme } from '@/context/ThemeContext';
import { usePreferences } from '@/context/PreferencesContext';
import type { MediaType, TvSelectionMode, PreferenceContract } from '@decidarr/api-contracts';
import LoadingSpinner from '@/components/LoadingSpinner';
import { inputClass, labelClass } from './shared';

/** What the form shows for these preferences, with a default for whatever was never saved. */
function formValues(preferences: PreferenceContract, currentTheme: AppTheme) {
  return {
    theme: preferences.theme ?? currentTheme,
    defaultMediaType: preferences.defaultMediaType ?? 'movie',
    tvSelectionMode: preferences.tvSelectionMode ?? 'show',
    animationStyle: preferences.animationStyle ?? 'slots',
    animationSpeed: preferences.animationSpeed ?? 'normal',
    // Optional in the contract only for older mobile clients; this server always sends it.
    spinHistory: preferences.spinHistory ?? { enabled: true, retentionLimit: 50, storeFilterSnapshot: true },
  };
}

export default function AppearanceTab() {
  const { preferences } = usePreferences();

  // The form starts from the current values, so it waits for them.
  if (!preferences) {
    return (
      <div id="tab-panel-appearance" role="tabpanel" className="flex justify-center py-8">
        <LoadingSpinner />
      </div>
    );
  }
  return <AppearanceForm preferences={preferences} />;
}

function AppearanceForm({ preferences }: { preferences: PreferenceContract }) {
  const { theme: currentTheme } = useTheme();
  const { save } = usePreferences();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const initial = formValues(preferences, currentTheme);
  const [selectedTheme, setSelectedTheme] = useState<AppTheme>(initial.theme);
  const [defaultMediaType, setDefaultMediaType] = useState<MediaType>(initial.defaultMediaType);
  const [tvSelectionMode, setTvSelectionMode] = useState<TvSelectionMode>(initial.tvSelectionMode);
  const [animationStyle, setAnimationStyle] = useState<AnimationStyle>(initial.animationStyle);
  const [animationSpeed, setAnimationSpeed] = useState<AnimationSpeed>(initial.animationSpeed);

  const [spinHistoryEnabled, setSpinHistoryEnabled] = useState(initial.spinHistory.enabled);
  const [spinHistoryRetention, setSpinHistoryRetention] = useState(initial.spinHistory.retentionLimit);
  const [spinHistoryStoreSnapshots, setSpinHistoryStoreSnapshots] = useState(
    initial.spinHistory.storeFilterSnapshot
  );
  const [clearingHistory, setClearingHistory] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const handleSave = useCallback(async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const before = formValues(preferences, currentTheme);
      const chosen = {
        theme: selectedTheme,
        defaultMediaType,
        tvSelectionMode,
        animationStyle,
        animationSpeed,
      };
      // Only what was changed here is sent.
      const changes: Parameters<typeof save>[0] = Object.fromEntries(
        Object.entries(chosen).filter(([key, value]) => before[key as keyof typeof chosen] !== value)
      );
      if (
        spinHistoryEnabled !== before.spinHistory.enabled ||
        spinHistoryRetention !== before.spinHistory.retentionLimit ||
        spinHistoryStoreSnapshots !== before.spinHistory.storeFilterSnapshot
      ) {
        changes.spinHistory = {
          enabled: spinHistoryEnabled,
          retentionLimit: spinHistoryRetention,
          storeFilterSnapshot: spinHistoryStoreSnapshots,
        };
      }
      await save(changes);
      setSuccess('Preferences saved successfully');
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save preferences';
      setError(message);
    } finally {
      setSaving(false);
    }
  }, [
    selectedTheme,
    defaultMediaType,
    tvSelectionMode,
    animationStyle,
    animationSpeed,
    spinHistoryEnabled,
    spinHistoryRetention,
    spinHistoryStoreSnapshots,
    preferences,
    currentTheme,
    save,
  ]);

  const handleClearSpinHistory = useCallback(async () => {
    setClearingHistory(true);
    setError(null);

    try {
      await spinHistoryApi.clearAll();
      setShowClearConfirm(false);
      setSuccess('Spin history cleared');
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to clear history';
      setError(message);
    } finally {
      setClearingHistory(false);
    }
  }, []);

  return (
    <div id="tab-panel-appearance" role="tabpanel" className="space-y-6">
      {error && (
        <div className="bg-decidarr-error/10 border border-decidarr-error/40 rounded-lg p-3 text-decidarr-error text-sm">
          {error}
        </div>
      )}
      {success && (
        <div className="bg-decidarr-success/10 border border-decidarr-success/40 rounded-lg p-3 text-decidarr-success text-sm">
          {success}
        </div>
      )}

      <div>
        <p className={labelClass}>Theme</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(Object.entries(THEME_CONFIG) as [AppTheme, (typeof THEME_CONFIG)[AppTheme]][]).map(
            ([themeKey, config]) => (
              // data-theme on the card itself: each one is drawn with the theme it stands for.
              <button
                key={themeKey}
                type="button"
                data-theme={themeKey}
                onClick={() => setSelectedTheme(themeKey)}
                aria-pressed={selectedTheme === themeKey}
                className={`stage flex items-center gap-3 rounded-xl p-3 text-left border-2 transition-colors ${
                  selectedTheme === themeKey
                    ? 'border-decidarr-primary'
                    : 'border-decidarr-border hover:border-decidarr-primary/50'
                }`}
              >
                <span className="spin-swatch" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-sm text-decidarr-text">{config.label}</span>
                  <span className="block text-xs mt-0.5 text-decidarr-text-muted">{config.description}</span>
                </span>
                {selectedTheme === themeKey && (
                  <Check className="h-5 w-5 flex-shrink-0 text-decidarr-primary" aria-hidden="true" />
                )}
              </button>
            )
          )}
        </div>
      </div>

      <div>
        <label htmlFor="default-media-type" className={labelClass}>
          Default Media Type
        </label>
        <select
          id="default-media-type"
          value={defaultMediaType}
          onChange={(e) => setDefaultMediaType(e.target.value as MediaType)}
          className={inputClass}
        >
          <option value="movie">Movies</option>
          <option value="show">TV Shows</option>
        </select>
      </div>

      <div>
        <label htmlFor="tv-selection-mode" className={labelClass}>
          TV Selection Mode
        </label>
        <select
          id="tv-selection-mode"
          value={tvSelectionMode}
          onChange={(e) => setTvSelectionMode(e.target.value as 'show' | 'episode')}
          className={inputClass}
        >
          <option value="show">Pick a Show</option>
          <option value="episode">Pick an Episode</option>
        </select>
        <p className="text-decidarr-text-muted text-xs mt-1">
          &quot;Pick a Show&quot; selects a random TV series. &quot;Pick an Episode&quot; selects a
          specific random episode.
        </p>
      </div>

      <div className="border-t border-decidarr-border pt-6 space-y-4">
        <h3 className="text-sm font-semibold text-decidarr-text">Spin History</h3>

        <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
          <input
            type="checkbox"
            checked={spinHistoryEnabled}
            onChange={(e) => setSpinHistoryEnabled(e.target.checked)}
            className="w-4 h-4 accent-decidarr-primary"
          />
          <span className="text-decidarr-text text-sm">Record spin history</span>
        </label>

        <div>
          <label htmlFor="spin-history-retention" className={labelClass}>
            Retention Limit
          </label>
          <input
            id="spin-history-retention"
            type="number"
            min={1}
            max={500}
            value={spinHistoryRetention}
            onChange={(e) => setSpinHistoryRetention(Number(e.target.value))}
            disabled={!spinHistoryEnabled}
            className={inputClass}
          />
          <p className="text-decidarr-text-muted text-xs mt-1">
            Keep up to 500 recent spins (oldest removed automatically).
          </p>
        </div>

        <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
          <input
            type="checkbox"
            checked={spinHistoryStoreSnapshots}
            onChange={(e) => setSpinHistoryStoreSnapshots(e.target.checked)}
            disabled={!spinHistoryEnabled}
            className="w-4 h-4 accent-decidarr-primary"
          />
          <span className="text-decidarr-text text-sm">Store filter snapshots</span>
        </label>
        <p className="text-decidarr-text-muted text-xs -mt-2">
          Save filter settings with each spin so you can reapply them later.
        </p>

        {showClearConfirm ? (
          <div className="bg-decidarr-error/10 border border-decidarr-error/40 rounded-lg p-4 space-y-3">
            <p className="text-decidarr-error text-sm">Delete all spin history? This cannot be undone.</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleClearSpinHistory}
                disabled={clearingHistory}
                className="btn flex-1 bg-decidarr-error text-decidarr-dark hover:opacity-90"
              >
                {clearingHistory ? 'Clearing...' : 'Yes, clear all'}
              </button>
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                disabled={clearingHistory}
                className="btn btn-secondary flex-1"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowClearConfirm(true)}
            className="btn btn-secondary w-full text-decidarr-error"
          >
            Clear All Spin History
          </button>
        )}
      </div>

      <div>
        <label htmlFor="animation-style" className={labelClass}>
          Spin Animation
        </label>
        <select
          id="animation-style"
          value={animationStyle}
          onChange={(e) => setAnimationStyle(e.target.value as AnimationStyle)}
          className={inputClass}
        >
          {(Object.keys(ANIMATION_STYLE_LABELS) as AnimationStyle[]).map((key) => (
            <option key={key} value={key}>
              {ANIMATION_STYLE_LABELS[key]}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="animation-speed" className={labelClass}>
          Animation Speed
        </label>
        <select
          id="animation-speed"
          value={animationSpeed}
          onChange={(e) => setAnimationSpeed(e.target.value as AnimationSpeed)}
          className={inputClass}
        >
          {(Object.keys(ANIMATION_SPEED_LABELS) as AnimationSpeed[]).map((key) => (
            <option key={key} value={key}>
              {ANIMATION_SPEED_LABELS[key]}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        onClick={handleSave}
        disabled={saving}
        aria-busy={saving}
        className="btn btn-primary w-full"
      >
        {saving ? (
          <>
            <LoadingSpinner size="sm" />
            Saving...
          </>
        ) : (
          'Save Preferences'
        )}
      </button>
    </div>
  );
}
