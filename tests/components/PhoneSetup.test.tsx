import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DEFAULT_FILTERS } from '@decidarr/api-contracts';
import SetupSummary from '@/components/SetupSummary';
import { readRememberedSetup, writeRememberedSetup } from '@/lib/remembered-setup';

function summary(props: Partial<React.ComponentProps<typeof SetupSummary>> = {}) {
  const onOpen = vi.fn();
  render(
    <SetupSummary
      libraryCount={1}
      mediaType="movie"
      filters={DEFAULT_FILTERS}
      poolCount={412}
      loading={false}
      onOpen={onOpen}
      {...props}
    />
  );
  return onOpen;
}

describe('SetupSummary', () => {
  it('sums up the media type, filters and pool in one line that opens the setup', () => {
    const onOpen = summary({ filters: { ...DEFAULT_FILTERS, genres: ['Drama'], unwatchedOnly: true } });
    const line = screen.getByRole('button');
    expect(line).toHaveTextContent('Movies · 2 filters · 412 titles');
    fireEvent.click(line);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('leaves out the filters when none are on, and says "1 title" for one', () => {
    summary({ mediaType: 'show', poolCount: 1 });
    expect(screen.getByRole('button')).toHaveTextContent('TV Shows · 1 title');
  });

  it('asks for a library when none is chosen', () => {
    summary({ libraryCount: 0, poolCount: null });
    expect(screen.getByRole('button')).toHaveTextContent('Choose a library');
  });

  it('says what is wrong when nothing can be picked', () => {
    summary({ poolCount: 0, problem: 'No items match your filters' });
    expect(screen.getByRole('button')).toHaveTextContent('No items match your filters');
  });
});

describe('remembered setup', () => {
  beforeEach(() => window.localStorage.clear());

  it('brings back the libraries, media type and filters', () => {
    const filters = { ...DEFAULT_FILTERS, genres: ['Comedy'] };
    writeRememberedSetup({ libraries: ['3', '5'], mediaType: 'show', filters });
    expect(readRememberedSetup()).toEqual({ libraries: ['3', '5'], mediaType: 'show', filters });
  });

  it('remembers nothing once no library is chosen, so the saved default applies again', () => {
    writeRememberedSetup({ libraries: ['3'], mediaType: 'show', filters: DEFAULT_FILTERS });
    writeRememberedSetup({ libraries: [], mediaType: 'show', filters: DEFAULT_FILTERS });
    expect(readRememberedSetup()).toBeNull();
  });

  it.each(['not json', '{"libraries":"x"}', 'null', '{"libraries":[]}'])('ignores unusable storage: %s', (raw) => {
    window.localStorage.setItem('decidarr:setup', raw);
    expect(readRememberedSetup()).toBeNull();
  });
});
