import { libraryStudiosResponseSchema, type LibraryStudiosResponse } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';

const POPULAR_STUDIOS: LibraryStudiosResponse['studios'] = {
  streaming: [
    'Netflix', 'HBO', 'Amazon', 'Disney+', 'Hulu', 'Apple TV+',
    'Paramount+', 'Peacock', 'Max', 'Showtime', 'FX', 'AMC',
  ],
  anime: [
    'Toei Animation', 'MAPPA', 'Wit Studio', 'Bones', 'Madhouse',
    'Studio Ghibli', 'Ufotable', 'A-1 Pictures', 'Kyoto Animation',
    'Production I.G', 'Sunrise', 'Cloverworks', 'Trigger', 'Pierrot', 'OLM',
  ],
  traditional: [
    'Warner Bros', 'Universal', 'Paramount', 'Sony', 'Columbia',
    '20th Century', 'MGM', 'Lionsgate', 'A24', 'Focus Features',
    'DreamWorks', 'Pixar', 'Marvel Studios', 'DC', 'Lucasfilm',
  ],
};

export const GET = route({ access: 'public', response: libraryStudiosResponseSchema }, async ({ reply }) =>
  reply({ studios: POPULAR_STUDIOS })
);
