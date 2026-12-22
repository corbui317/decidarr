import { vi, describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TautulliIntegration from '@/components/settings/integrations/TautulliIntegration';
import OverseerrIntegration from '@/components/settings/integrations/OverseerrIntegration';
import type { SettingsResponse } from '@/lib/api';

const api = vi.hoisted(() => ({ updateSettings: vi.fn(), tautulliTest: vi.fn(), overseerrTest: vi.fn() }));
vi.mock('@/lib/api', () => ({
  settingsApi: { updateSettings: api.updateSettings },
  tautulliApi: { test: api.tautulliTest, sync: vi.fn() },
  overseerrApi: { test: api.overseerrTest },
}));

const stored = { hasKey: true, keyMasked: 'abcd****wxyz' };
const none = { hasKey: false, keyMasked: null };

const panels = [
  { name: 'Tautulli', Panel: TautulliIntegration, key: 'tautulli', checkbox: /Enable Tautulli/, field: 'enabled' },
  { name: 'Overseerr', Panel: OverseerrIntegration, key: 'overseerr', checkbox: /Exclude fully available/, field: 'filterEnabled' },
] as const;

describe.each(panels)('$name settings', ({ name, Panel, key, checkbox, field }) => {
  const url = 'http://192.168.1.20:8181';
  const onError = vi.fn();
  const show = (integration: typeof stored | typeof none) =>
    render(
      <Panel
        settings={{ [key]: { url, [field]: false, ...integration } } as unknown as SettingsResponse}
        onError={onError}
        onSuccess={vi.fn()}
        onClearMessages={vi.fn()}
      />
    );
  const keyField = () => screen.getByLabelText(`${name} API Key`) as HTMLInputElement;
  const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
  const testButton = () => screen.getByRole('button', { name: 'Test Connection' }) as HTMLButtonElement;

  beforeEach(() => {
    vi.clearAllMocks();
    api.updateSettings.mockResolvedValue({});
  });

  it('saves a checkbox change with the key field blank, leaving the key out', async () => {
    show(stored);
    expect(screen.getByText(stored.keyMasked)).toBeTruthy();
    expect(testButton().disabled).toBe(true);
    expect(screen.getByText('Type the API key to test the connection.')).toBeTruthy();

    fireEvent.click(screen.getByLabelText(checkbox));
    fireEvent.click(save());

    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ [key]: { url, [field]: true } }));
  });

  it('asks for the key again when the URL changes', () => {
    show(stored);
    fireEvent.change(screen.getByLabelText(`${name} URL`), { target: { value: 'http://192.168.1.99:8181' } });
    expect(save().disabled).toBe(true);
    expect(screen.getByText('The URL changed, so enter the API key again to test or save.')).toBeTruthy();
  });

  it('takes the same address without its scheme as unchanged', () => {
    show(stored);
    fireEvent.change(screen.getByLabelText(`${name} URL`), { target: { value: '192.168.1.20:8181/' } });
    expect(save().disabled).toBe(false);
  });

  it('says why an emptied URL cannot be saved', () => {
    show(stored);
    fireEvent.change(screen.getByLabelText(`${name} URL`), { target: { value: '' } });
    expect(save().disabled).toBe(true);
    expect(screen.getByText(`Enter the ${name} URL to save.`)).toBeTruthy();
  });

  it('needs a key when none is stored', () => {
    show(none);
    expect(save().disabled).toBe(true);
    expect(screen.getByText('Enter the API key to test or save.')).toBeTruthy();
  });

  it('empties the key field after a save', async () => {
    show(stored);
    fireEvent.change(keyField(), { target: { value: 'typed-key' } });
    fireEvent.click(save());
    await waitFor(() => expect(keyField().value).toBe(''));
    expect(api.updateSettings).toHaveBeenCalledWith({ [key]: { url, apiKey: 'typed-key', [field]: false } });
  });
});
