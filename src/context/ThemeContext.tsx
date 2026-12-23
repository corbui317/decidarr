'use client';

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  ReactNode,
} from 'react';
import { usePreferences } from './PreferencesContext';
import type { AppTheme } from '@decidarr/api-contracts';

export type { AppTheme };

interface ThemeContextType {
  theme: AppTheme;
}

const ThemeContext = createContext<ThemeContextType | null>(null);

const STORAGE_KEY = 'decidarr-theme';

function applyTheme(theme: AppTheme) {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
    // Browser chrome and the standalone status bar follow the header colour of the active theme.
    const headerColor = getComputedStyle(document.documentElement)
      .getPropertyValue('--decidarr-secondary')
      .trim();
    if (headerColor) {
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', headerColor);
    }
  }
}

function getStoredTheme(): AppTheme {
  if (typeof window === 'undefined') return 'dark';
  return (localStorage.getItem(STORAGE_KEY) as AppTheme) || 'dark';
}

interface ThemeProviderProps {
  children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const [theme, setThemeState] = useState<AppTheme>(getStoredTheme);

  // Apply theme to <html> on mount and whenever it changes
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const { preferences } = usePreferences();
  const preferred = preferences?.theme;
  useEffect(() => {
    if (!preferred) return;
    setThemeState(preferred);
    localStorage.setItem(STORAGE_KEY, preferred);
  }, [preferred]);

  const value = useMemo(() => ({ theme }), [theme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return context;
}

export const THEME_CONFIG: Record<
  AppTheme,
  { label: string; description: string }
> = {
  dark: {
    label: 'Dark',
    description: 'A screening room with one gold light',
  },
  light: {
    label: 'Light',
    description: 'A bright matinee with deep gold',
  },
  vegas: {
    label: 'Vegas Casino',
    description: 'Red carpet and marquee bulbs',
  },
  macao: {
    label: 'Macao',
    description: 'Crimson lacquer and gold lattice',
  },
  poker: {
    label: 'Underground Poker',
    description: 'Green felt under one lamp',
  },
};
