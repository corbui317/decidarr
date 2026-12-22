// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsScreen from '../../../apps/mobile/app/(tabs)/settings';

const api = vi.hoisted(() => ({ getSections: vi.fn(), updatePreferences: vi.fn() }));
const alert = vi.hoisted(() => vi.fn());
const app = vi.hoisted(() => ({ auth: {} as Record<string, unknown>, sync: {} as Record<string, unknown> }));

// Just enough of React Native to read and press the screen in a browser-like DOM.
vi.mock('react-native', async () => {
  const { createElement: h } = await import('react');
  const box = ({ children }: { children?: ReactNode }) => h('div', null, children);
  return {
    View: box,
    ScrollView: box,
    Text: ({ children }: { children?: ReactNode }) => h('span', null, children),
    ActivityIndicator: () => null,
    Pressable: (props: {
      children?: ReactNode;
      onPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
      accessibilityState?: { checked?: boolean };
    }) =>
      h(
        'button',
        {
          onClick: props.onPress,
          disabled: props.disabled,
          'aria-label': props.accessibilityLabel,
          'aria-pressed': props.accessibilityState?.checked,
        },
        props.children
      ),
    StyleSheet: { create: <T>(styles: T) => styles },
    Alert: { alert },
  };
});
vi.mock('expo-router', () => ({ Redirect: () => null }));
vi.mock('@/api/client', () => ({ coreApi: api }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => app.auth }));
vi.mock('@/sync/SyncProvider', () => ({ useSync: () => app.sync }));
vi.mock('@/components/OfflineBanner', () => ({ OfflineBanner: () => null }));
vi.mock('@/db/database', () => ({ getCachedPreferences: async () => ({ selectedLibraries: ['1'] }) }));

const sections = [
  { id: '1', title: 'Films', type: 'movie' },
  { id: '2', title: 'Series', type: 'show' },
];
const fail = (status: number, message: string) => Promise.reject(Object.assign(new Error(message), { status }));

const show = () => createElement(SettingsScreen);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const checked = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
const save = () => press('Save library selection');

describe('mobile Settings libraries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getSections.mockResolvedValue({ sections });
    api.updatePreferences.mockResolvedValue({});
    app.auth = { user: { username: 'friend' }, isOnline: true, logout: vi.fn() };
    app.sync = { state: 'ready_online', lastSyncAt: null, pendingCount: 0, syncNow: vi.fn(async () => {}) };
  });
  afterEach(cleanup);

  it('says "Saved" only once the server has saved', async () => {
    let finish = () => {};
    api.updatePreferences.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    render(show());
    await screen.findByRole('button', { name: 'Films' });

    save();
    expect(alert).not.toHaveBeenCalled();
    finish();

    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith('Saved', expect.any(String)));
  });

  it('shows a failed save and keeps the selection, also after a later sync', async () => {
    api.updatePreferences.mockImplementation(() => fail(500, 'Server is down'));
    const view = render(show());
    await screen.findByRole('button', { name: 'Series' });

    press('Series');
    save();

    await screen.findByText(/Server is down/);
    expect(alert).not.toHaveBeenCalled();
    app.sync = { ...app.sync, lastSyncAt: '2026-12-22T12:00:00.000Z' };
    view.rerender(show());
    await vi.waitFor(() => expect(api.getSections).toHaveBeenCalledTimes(2));
    expect(checked('Series')).toBe('true');
  });

  it('keeps a saved selection on screen while the cache still holds the old one', async () => {
    const view = render(show());
    await screen.findByRole('button', { name: 'Series' });

    press('Series');
    save();
    await vi.waitFor(() => expect(alert).toHaveBeenCalled());
    // The sync after the save failed, and a later event reloads the screen.
    app.auth = { ...app.auth, isOnline: false };
    view.rerender(show());
    app.auth = { ...app.auth, isOnline: true };
    view.rerender(show());
    await vi.waitFor(() => expect(api.getSections).toHaveBeenCalledTimes(2));

    expect(checked('Series')).toBe('true');
  });

  it('shows a failed load with a way to retry', async () => {
    api.getSections.mockImplementationOnce(() => fail(502, 'Plex is unreachable'));
    render(show());

    await screen.findByText(/Plex is unreachable/);
    press('Retry loading libraries');

    await screen.findByRole('button', { name: 'Films' });
    expect(screen.queryByText(/Plex is unreachable/)).toBeNull();
  });

  it('stays quiet when the person signs out: no load, no "Sign in again"', async () => {
    const view = render(show());
    await screen.findByRole('button', { name: 'Films' });
    api.getSections.mockImplementation(() => fail(401, 'Unauthorized'));

    app.auth = { ...app.auth, user: null };
    view.rerender(show());
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(api.getSections).toHaveBeenCalledTimes(1);
    expect(alert).not.toHaveBeenCalled();
  });

  it.each(['load', 'save'])('leads to sign-in when the server answers a %s with 401', async (which) => {
    (which === 'load' ? api.getSections : api.updatePreferences).mockImplementation(() => fail(401, 'Unauthorized'));
    render(show());
    if (which === 'save') {
      await screen.findByRole('button', { name: 'Films' });
      save();
    }

    await vi.waitFor(() => expect(app.auth.logout).toHaveBeenCalledWith(false));
  });
});
