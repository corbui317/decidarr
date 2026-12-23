import { vi, describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import LibrarySelector from '@/components/LibrarySelector';

vi.mock('@/lib/api', () => ({
  libraryApi: {
    getSections: vi.fn().mockResolvedValue({
      sections: [
        { id: 'lib-1', title: 'Movies', type: 'movie' },
        { id: 'lib-2', title: 'TV', type: 'show' },
      ],
    }),
    getItems: vi.fn().mockResolvedValue({ items: [] }),
  },
  isAuthError: vi.fn((err: unknown) => (err as Error).name === 'AuthError'),
}));

const logout = vi.fn();
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ logout }) }));

describe('LibrarySelector', () => {
  const onSelect = vi.fn();
  const onMediaTypeChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not nest interactive controls in library rows', async () => {
    render(
      <LibrarySelector
        selectedLibraries={['lib-1']}
        onSelect={onSelect}
        mediaType="movie"
        onMediaTypeChange={onMediaTypeChange}
      />
    );

    await screen.findByRole('button', { name: /Refresh Movies/i });

    const refreshButton = screen.getByRole('button', { name: /Refresh Movies/i });
    const rowGroup = refreshButton.closest('[role="group"]');
    expect(rowGroup).toBeTruthy();

    const buttonsInGroup = rowGroup?.querySelectorAll('button') ?? [];
    expect(buttonsInGroup.length).toBe(2);

    buttonsInGroup.forEach((button) => {
      expect(button.closest('button')).toBe(button);
    });
  });

  it('keeps a library row clickable while its items are still syncing', async () => {
    const { libraryApi } = await import('@/lib/api');
    (libraryApi.getItems as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));
    render(
      <LibrarySelector
        selectedLibraries={[]}
        onSelect={onSelect}
        mediaType="movie"
        onMediaTypeChange={onMediaTypeChange}
      />
    );

    const group = await screen.findByRole('group', { name: 'Movies' });
    const row = within(group).getByRole('button', { name: /Movies/ });
    fireEvent.click(row);
    expect(onSelect).toHaveBeenLastCalledWith(['lib-1']);
    expect((row as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  describe('when a library sync fails', () => {
    const getItems = async () => (await import('@/lib/api')).libraryApi.getItems as ReturnType<typeof vi.fn>;
    const refresh = () => fireEvent.click(screen.getByRole('button', { name: 'Refresh Movies' }));

    // An earlier test leaves syncs hanging, which clearing the mocks does not undo.
    beforeEach(async () => {
      (await getItems()).mockResolvedValue({ items: [] });
    });

    async function renderSelected() {
      const utils = render(
        <LibrarySelector selectedLibraries={['lib-1']} onSelect={onSelect} mediaType="movie" onMediaTypeChange={onMediaTypeChange} />
      );
      await screen.findByRole('button', { name: 'Refresh Movies' });
      return utils;
    }

    it('announces which library failed and why, and keeps it selected', async () => {
      (await getItems()).mockRejectedValueOnce(new Error('Plex is unreachable'));
      await renderSelected();

      refresh();

      expect(await screen.findByRole('alert')).toHaveTextContent('Could not sync Movies: Plex is unreachable');
      expect(onSelect).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Refresh Movies' })).toBeEnabled();
    });

    it('clears the message once the next sync succeeds', async () => {
      (await getItems()).mockRejectedValueOnce(new Error('Plex is unreachable'));
      await renderSelected();
      refresh();
      await screen.findByRole('alert');

      refresh();

      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    });

    it('clears the message when the library is deselected', async () => {
      (await getItems()).mockRejectedValueOnce(new Error('Plex is unreachable'));
      await renderSelected();
      refresh();
      await screen.findByRole('alert');

      fireEvent.click(within(screen.getByRole('group', { name: 'Movies' })).getByRole('button', { name: 'Movies' }));

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('offers to sign in again when Plex refused the token', async () => {
      const refused = Object.assign(new Error('Sign in with Plex again'), { name: 'AuthError' });
      (await getItems()).mockRejectedValueOnce(refused);
      await renderSelected();

      refresh();
      fireEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));

      expect(logout).toHaveBeenCalledTimes(1);
    });
  });
});
