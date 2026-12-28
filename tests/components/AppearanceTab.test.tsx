import { vi, describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppearanceTab from '@/components/settings/AppearanceTab';

// Mock the API
vi.mock('@/lib/api', () => ({
  spinHistoryApi: {
    clearAll: vi.fn().mockResolvedValue({ success: true }),
  },
  settingsApi: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
  },
}));

const save = vi.fn().mockResolvedValue(undefined);
const preferences = {
  theme: 'dark',
  defaultMediaType: 'movie',
  tvSelectionMode: 'show',
  animationStyle: 'slots',
  spinHistory: { enabled: true, retentionLimit: 50, storeFilterSnapshot: true },
};
vi.mock('@/context/PreferencesContext', () => ({
  usePreferences: () => ({ preferences, save }),
}));

// Mock ThemeContext
vi.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'dark' }),
  THEME_CONFIG: {
    dark: {
      label: 'Dark',
      description: 'Sleek dark interface',
    },
    light: {
      label: 'Light',
      description: 'Clean light interface',
    },
  },
  AppTheme: {},
}));

describe('AppearanceTab - Independent State', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the current preferences and saves them', async () => {
    const user = userEvent.setup();

    // Tab shows the current preferences
    render(<AppearanceTab />);

    // Should show the form after loading
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Save Preferences/i })).toBeInTheDocument();
    });

    // Change theme from dark to light
    const lightTheme = screen.getByText('Light');
    await user.click(lightTheme.closest('button')!);

    // Save changes
    const saveButton = screen.getByRole('button', { name: /Save Preferences/i });
    await user.click(saveButton);

    // Should save through the preferences module
    await waitFor(() => {
      expect(save).toHaveBeenCalled();
    });

    // Should show success message
    await waitFor(() => {
      expect(screen.getByText(/Preferences saved successfully/i)).toBeInTheDocument();
    });
  });

  it('offers the machine but no animation speed', () => {
    render(<AppearanceTab />);
    expect(screen.getByLabelText('Spin Animation')).toBeInTheDocument();
    expect(screen.queryByLabelText('Animation Speed')).not.toBeInTheDocument();
  });

  it('saves independently without affecting other tabs', async () => {
    const user = userEvent.setup();
    const { settingsApi } = await import('@/lib/api');

    render(<AppearanceTab />);

    // Wait for form to render
    await waitFor(() => {
      expect(screen.getByLabelText(/Default Media Type/i)).toBeInTheDocument();
    });

    // Change a preference value
    const defaultMediaTypeSelect = screen.getByLabelText(/Default Media Type/i);
    await user.selectOptions(defaultMediaTypeSelect, 'show');

    // Save
    const saveButton = screen.getByRole('button', { name: /Save Preferences/i });
    await user.click(saveButton);

    // Should only update user preferences, not touch admin settings
    await waitFor(() => {
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          defaultMediaType: 'show',
        })
      );
    });

    // Should NOT call settings API (that's for admin/integrations)
    expect(settingsApi?.updateSettings).not.toHaveBeenCalled();
  });
});
