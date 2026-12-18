import { vi, describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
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
  isAuthError: vi.fn().mockReturnValue(false),
}));

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ logout: vi.fn() }) }));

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
});
