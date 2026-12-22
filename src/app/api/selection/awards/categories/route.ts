import { awardCategoriesResponseSchema, type AwardCategory } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';

/** The score presets a person can filter by. */
const CATEGORIES: AwardCategory[] = [
  { id: 'top_rated', name: 'Top Rated (8.0+)', icon: 'star' },
  { id: 'critically_acclaimed', name: 'Highly Rated (7.5+)', icon: 'oscar' },
  { id: 'hidden_gems', name: 'Hidden Gems (6.5-8.0)', icon: 'masks' },
];

export const GET = route({ access: 'public', response: awardCategoriesResponseSchema }, async ({ reply }) =>
  reply({ categories: CATEGORIES })
);
