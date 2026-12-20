import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useState } from 'react';
import SettingsModal from '@/components/SettingsModal';

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ isAdmin: false }) }));
vi.mock('@/components/settings/AppearanceTab', () => ({ default: () => <div>appearance</div> }));
vi.mock('@/components/settings/GeneralTab', () => ({ default: () => null }));
vi.mock('@/components/settings/IntegrationsTab', () => ({ default: () => null }));
vi.mock('@/components/settings/AdminTab', () => ({ default: () => null }));

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open settings
      </button>
      <SettingsModal isOpen={open} onClose={() => setOpen(false)} />
    </>
  );
}

describe('SettingsModal focus', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('returns focus to the button that opened it when Escape closes it', async () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open settings' });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('dialog')).toBeTruthy();
    // The dialog moves focus to its Close button shortly after opening.
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close settings' }));

    fireEvent.keyDown(document, { key: 'Escape' });

    // Focus returns right away; the dialog itself stays mounted for its short exit animation.
    expect(document.activeElement).toBe(opener);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
