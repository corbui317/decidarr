/**
 * The libraries the E2E fake Plex serves, one per named dataset (src/lib/e2e-datasets.ts).
 * Every value enters the app the way real Plex data does: through plex.tv's account, the
 * server's section list, its section listings and an item's metadata.
 *
 * - demo: the kind data the UI was designed against (the default, which every spec uses).
 * - worst: the realistic worst case for every field the dashboard renders, spread across rows.
 * - empty: one movie library with nothing in it.
 * - one: one library, one title, one of everything.
 * - huge: one movie library with 1,000 titles.
 */
import type { E2eDataset } from '../../src/lib/e2e-datasets';
import { FAKE_PLEX_ACCOUNT, type FakePlexAccount } from '../helpers/fake-integrations';
import { LEGACY_LIBRARY_ITEMS } from '../helpers/legacy-install-seed';

/** An image the fake server draws as an SVG of this size, or one whose path answers 404. */
export type FakeImage = { width: number; height: number } | 'broken';

export interface FakeTitle {
  plexId: string;
  title: string;
  /** The title the item's metadata answers with, when it differs from the section listing's. */
  metadataTitle?: string;
  type?: 'movie' | 'show';
  year?: number;
  genres?: string[];
  contentRating?: string;
  studio?: string;
  rating?: number;
  /** Milliseconds, as Plex reports it. */
  duration?: number;
  summary?: string;
  tagline?: string;
  directors?: string[];
  actors?: string[];
  /** A show's season count. */
  childCount?: number;
  poster?: FakeImage;
  art?: FakeImage;
}

export interface FakeSection {
  id: string;
  title: string;
  type: 'movie' | 'show';
  titles: FakeTitle[];
  collections?: { ratingKey: string; title: string; childCount: number }[];
}

export interface FakePlexDataset {
  account: FakePlexAccount;
  sections: FakeSection[];
}

const POSTER = { width: 600, height: 900 };
const BACKDROP = { width: 1920, height: 1080 };
const MINUTE = 60_000;

/** The default library: the legacy install's two movies, with the metadata a matched Plex title carries. */
const demo: FakePlexDataset = {
  account: FAKE_PLEX_ACCOUNT,
  sections: [
    {
      id: '1',
      title: 'Movies',
      type: 'movie',
      titles: LEGACY_LIBRARY_ITEMS.map((item, index) => ({
        plexId: item.plexId,
        title: item.title,
        // Spin history specs match on this title: a spin shows the item's metadata title.
        metadataTitle: `Fake Movie ${item.plexId}`,
        year: item.year,
        genres: index === 0 ? ['Action', 'Comedy', 'Drama'] : ['Drama', 'Thriller'],
        contentRating: 'PG-13',
        studio: 'Universal Pictures',
        rating: 7.8 - index,
        duration: 118 * MINUTE,
        summary:
          'A retired getaway driver is pulled back for one last job, only to find that the crew he trusted has other plans for the money and for him.',
        tagline: 'One last ride.',
        directors: ['Jane Doe'],
        actors: ['John Smith', 'Emma Stone', 'Ryan Lee'],
        poster: POSTER,
        art: BACKDROP,
      })),
    },
  ],
};

/** A real 2011 title, the longest a matched Plex movie carries. */
const LONGEST_TITLE =
  'Night of the Day of the Dawn of the Son of the Bride of the Return of the Revenge of the Terror of the Attack of the Evil, Mutant, Hellbound, Flesh-Eating, Crawling, Alien, Zombified, Subhumanoid Living Dead, Part 5';

/** A Plex summary as agents write it: long, with a paragraph break. */
const LONG_SUMMARY = [
  'In the fifth and final chapter of the saga, the survivors of the outbreak barricade themselves inside an abandoned shopping mall on the outskirts of a town that no map has listed since 1974. As the undead, the mutants, the aliens and an increasingly bewildered local sheriff converge on the building, the group must decide whether to trust a scientist who claims to have engineered every one of the previous four disasters, or a radio host who insists none of them ever happened.',
  'Shot over eleven years on borrowed equipment and stitched together from footage of four earlier productions, the film is equal parts parody, tribute and endurance test. It features more than two hundred credited extras, a soundtrack recorded in a single afternoon, and what may be the longest opening title sequence ever committed to film, which the director has described in interviews as "the only part of the movie that went according to plan".',
].join('\n\n');

/** Unmatched files keep their file name as the title: no spaces, so nowhere to wrap. */
const FILE_NAME_TITLE = 'The.Lord.of.the.Rings.The.Return.of.the.King.2003.EXTENDED.2160p.UHD.BluRay.x265-TERMINAL';

const worstMovies: FakeTitle[] = [
  {
    plexId: 'worst-1',
    title: LONGEST_TITLE,
    year: 2011,
    genres: [
      'Science Fiction & Fantasy',
      'Horror',
      'Comedy',
      'Action/Adventure',
      'Mystery & Suspense',
      'Dokumentarfilm',
      'Kriegsfilm',
      'Musical',
      'Parody',
      'Cult',
      'Independent',
      'Thriller',
    ],
    contentRating: 'de/FSK 16',
    studio: 'Lowell Mason Productions International Film & Television Distribution GmbH',
    rating: 10,
    duration: 92 * MINUTE,
    summary: LONG_SUMMARY,
    tagline:
      'They came from beyond the grave, beyond the stars, beyond the county line, and beyond any reasonable running time for a tagline on a poster.',
    directors: ['Christopher Alexander Montgomery III', 'Aleksandra Wiśniewska-Kowalczyk', 'Konstantin Oberhauser-Wettstein'],
    actors: [
      'María José de la Cruz y Fernández',
      "Seán O'Brien-Ó Súilleabháin",
      'Đặng Thị Ngọc Hân',
      '王秀英',
      'نور الهدى عبد الرحمن',
      'Jo',
      'Ólafur Darri Ólafsson',
      'J',
    ],
    poster: { width: 200, height: 4000 },
    art: { width: 4000, height: 200 },
  },
  {
    plexId: 'worst-2',
    title: FILE_NAME_TITLE,
    // Unmatched: no year, genres, summary or images, and Plex reports a zero rating.
    rating: 0,
  },
  {
    plexId: 'worst-3',
    title: 'M',
    year: 1931,
    genres: ['Crime'],
    contentRating: 'Not Rated',
    rating: 8.3,
    duration: 117 * MINUTE,
    summary: 'A city hunts a killer.',
    directors: ['Fritz Lang'],
    actors: ['Peter Lorre'],
    poster: 'broken',
    art: 'broken',
  },
  {
    plexId: 'worst-4',
    title: '千と千尋の神隠し',
    year: 2001,
    genres: ['アニメ', 'ファンタジー', 'アドベンチャー'],
    contentRating: 'jp/G',
    studio: 'スタジオジブリ',
    rating: 8.6,
    duration: 125 * MINUTE,
    summary:
      '10歳の少女千尋は、引っ越しの途中で不思議な町に迷い込み、両親を豚に変えられてしまう。千尋は湯屋で働きながら、両親を救い元の世界へ戻る方法を探す。',
    directors: ['宮崎駿'],
    actors: ['柊瑠美', '入野自由', '夏木マリ'],
    poster: POSTER,
    art: BACKDROP,
  },
  {
    plexId: 'worst-5',
    title: 'جدایی نادر از سیمین',
    year: 2011,
    genres: ['درام'],
    rating: 8.3,
    duration: 123 * MINUTE,
    summary: 'زوجی بر سر رفتن از ایران یا ماندن برای مراقبت از پدر بیمار به جدایی می‌رسند.',
    directors: ['اصغر فرهادی'],
    actors: ['پیمان معادی', 'لیلا حاتمی'],
    poster: POSTER,
  },
  {
    plexId: 'worst-6',
    title: 'ฉลาดเกมส์โกง',
    year: 2017,
    genres: ['ระทึกขวัญ'],
    rating: 7.6,
    duration: 130 * MINUTE,
    poster: POSTER,
  },
  {
    plexId: 'worst-7',
    title: '\u{1F469}\u{1F3FD}\u200D\u{1F4BB} Hackathon 2024 (Home Video)',
    year: 2024,
    genres: ['Home Video'],
    duration: 3 * MINUTE,
    poster: { width: 1920, height: 1080 },
  },
  {
    plexId: 'worst-8',
    title: 'Hamlet',
    year: 1948,
    genres: ['Drama'],
    rating: 7.6,
    duration: 154 * MINUTE,
    poster: POSTER,
  },
  {
    plexId: 'worst-9',
    title: 'Hamlet',
    year: 1996,
    genres: ['Drama'],
    rating: 7.7,
    duration: 242 * MINUTE,
    poster: POSTER,
  },
  {
    plexId: 'worst-10',
    title: 'Logistics',
    year: 2012,
    genres: ['Documentary', 'Experimental'],
    rating: 6.2,
    // A real 857-hour film.
    duration: 857 * 60 * MINUTE,
    summary: 'The life cycle of a pedometer, followed in reverse and in real time from a store in Stockholm to the factory in China.',
    poster: POSTER,
  },
  {
    plexId: 'worst-11',
    title: 'Love & Mercy',
    year: 2014,
    genres: ['Drama', 'Music', 'Biography'],
    contentRating: 'PG-13',
    rating: 7.4,
    duration: 121 * MINUTE,
    poster: POSTER,
  },
  {
    plexId: 'worst-12',
    title: 'Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb',
    year: 1964,
    genres: ['Comedy', 'War', 'Sci-Fi', 'comedy'],
    contentRating: 'PG',
    studio: 'Columbia Pictures',
    rating: 8.4,
    duration: 95 * MINUTE,
    poster: POSTER,
  },
];

/** Plex's genre tags vary by agent and language, so one library collects many. */
const MANY_GENRES = [
  'Action', 'Adventure', 'Animation', 'Anime', 'Biography', 'Children', 'Comedy', 'Crime', 'Documentary',
  'Drama', 'Family', 'Fantasy', 'Film-Noir', 'Food', 'Game Show', 'History', 'Home and Garden', 'Horror',
  'Indie', 'Martial Arts', 'Mini-Series', 'Music', 'Musical', 'Mystery', 'News', 'Reality', 'Romance',
  'Science Fiction', 'Short', 'Sport', 'Suspense', 'Talk Show', 'Thriller', 'War', 'Western',
  'Liebesfilm', 'Komödie', 'Abenteuer', 'Kinderfilme_und_Familienfilme',
];

const worst: FakePlexDataset = {
  account: {
    id: FAKE_PLEX_ACCOUNT.id,
    username: 'aleksandra.wisniewska-kowalczyk',
    email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
    // An avatar URL that answers 404.
    thumb: 'https://plex.tv/users/0000000000000000/avatar?c=1',
  },
  sections: [
    {
      id: '1',
      title: 'Films - 4K HDR Remux (Dolby Vision) - Do Not Delete Or Rename',
      type: 'movie',
      titles: [
        ...worstMovies,
        // Genres that only appear on titles further down the list.
        ...MANY_GENRES.map((genre, index) => ({
          plexId: `worst-genre-${index}`,
          title: `${genre} Night`,
          year: 1990 + (index % 30),
          genres: [genre],
          poster: POSTER,
        })),
      ],
      collections: [
        { ratingKey: 'c-1', title: 'Criterion Collection: Essential Films From The Golden Age Of World Cinema', childCount: 1284 },
        { ratingKey: 'c-2', title: 'Marvel', childCount: 1 },
        { ratingKey: 'c-3', title: 'Kinderfilme_und_Familienfilme_Sammlung_2024', childCount: 0 },
      ],
    },
    { id: '2', title: 'Kinderfilme_und_Familienfilme_Sammlung', type: 'movie', titles: [worstMovies[0]] },
    { id: '3', title: '4K', type: 'movie', titles: [worstMovies[1]] },
    { id: '4', title: '映画', type: 'movie', titles: [worstMovies[3]] },
    {
      id: '5',
      title: 'TV Shows (Kids) - Do Not Delete',
      type: 'show',
      titles: [
        {
          plexId: 'worst-show-1',
          type: 'show',
          title: 'Chernobyl',
          year: 2019,
          genres: ['Drama', 'History'],
          contentRating: 'TV-MA',
          rating: 9.3,
          childCount: 1,
          summary: 'The true story of the 1986 nuclear disaster.',
          poster: POSTER,
        },
        {
          plexId: 'worst-show-2',
          type: 'show',
          title: 'The Simpsons',
          year: 1989,
          genres: ['Animation', 'Comedy'],
          contentRating: 'TV-PG',
          rating: 8.7,
          childCount: 36,
          poster: POSTER,
        },
      ],
    },
  ],
};

const empty: FakePlexDataset = {
  account: FAKE_PLEX_ACCOUNT,
  sections: [{ id: '1', title: 'Movies', type: 'movie', titles: [] }],
};

const one: FakePlexDataset = {
  account: { ...FAKE_PLEX_ACCOUNT, username: 'jo' },
  sections: [
    {
      id: '1',
      title: 'Movies',
      type: 'movie',
      titles: [
        {
          plexId: 'one-1',
          title: 'Up',
          year: 2009,
          genres: ['Animation'],
          contentRating: 'PG',
          rating: 8.3,
          duration: 1 * MINUTE,
          summary: 'A balloon salesman ties thousands of balloons to his house and flies away.',
          directors: ['Pete Docter'],
          actors: ['Ed Asner'],
          poster: POSTER,
          art: BACKDROP,
        },
      ],
      collections: [{ ratingKey: 'one-c-1', title: 'Pixar', childCount: 1 }],
    },
  ],
};

const ADJECTIVES = [
  'Silent', 'Broken', 'Golden', 'Last', 'Hidden', 'Crimson', 'Distant', 'Frozen', 'Electric', 'Forgotten',
  'Midnight', 'Restless', 'Savage', 'Burning', 'Endless', 'Wild', 'Quiet', 'Lonely', 'Hollow', 'Bright',
  'Dark', 'Lost', 'Iron', 'Glass', 'Paper',
];
const NOUNS = [
  'Harbor', 'Kingdom', 'Witness', 'Horizon', 'Garden', 'Signal', 'Empire', 'Highway', 'Orchard', 'Frontier',
  'Mirror', 'River', 'Station', 'Summer', 'Winter', 'Promise', 'Shadow', 'Island', 'Engine', 'Letter',
  'Season', 'Border', 'Tide', 'Crown', 'Valley', 'Echo', 'Storm', 'Circus', 'Archive', 'Lantern',
  'Canyon', 'Parade', 'Voyage', 'Dynasty', 'Outpost', 'Requiem', 'Sanctuary', 'Carnival', 'Labyrinth', 'Odyssey',
];
const STANDARD_GENRES = MANY_GENRES.slice(0, 35);

/** 1,000 plausible titles: every adjective and noun pair, each once. */
const huge: FakePlexDataset = {
  account: FAKE_PLEX_ACCOUNT,
  sections: [
    {
      id: '1',
      title: 'Movies',
      type: 'movie',
      titles: Array.from({ length: 1000 }, (_, index) => ({
        plexId: `huge-${index + 1}`,
        title: `The ${ADJECTIVES[index % ADJECTIVES.length]} ${NOUNS[Math.floor(index / ADJECTIVES.length)]}`,
        year: 1950 + (index % 75),
        genres: [STANDARD_GENRES[index % STANDARD_GENRES.length], STANDARD_GENRES[(index * 7) % STANDARD_GENRES.length]],
        contentRating: ['G', 'PG', 'PG-13', 'R'][index % 4],
        rating: Math.round((4 + (index % 60) / 10) * 10) / 10,
        duration: (85 + (index % 70)) * MINUTE,
        summary: 'A story of people, places and the choices that bind them.',
        poster: POSTER,
      })),
    },
  ],
};

export const FAKE_PLEX_DATASETS: Record<E2eDataset, FakePlexDataset> = { demo, worst, empty, one, huge };
