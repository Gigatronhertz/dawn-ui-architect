// Shared Experience types — used by api.ts, Admin.tsx, and Explore.tsx.
// The canonical schema lives in src/data/experiences.ts;
// this file exports the same types so API-sourced data matches.

export interface DaySchedule {
  time: string;
  activity: string;
  details?: string;
}

export interface Experience {
  id: string;
  name: string;
  tagline: string;
  description: string;
  pricePerPersonPerDay: number;
  /** Worded as a trip or an event on the site. */
  kind?: 'trip' | 'event';
  /** Admin turned monthly payments off for trips made from this listing. */
  monthlyOff?: boolean;
  /** "Different prices for men and women": when on, these replace the single price. */
  genderPricing?: boolean;
  priceMale?: number | null;
  priceFemale?: number | null;
  maxDays: number;
  category: 'adventure' | 'culture' | 'nature' | 'leisure' | 'food' | 'nightlife';
  location: string;
  imageId: string;
  colorFallback: string;
  included: string[];
  schedule: DaySchedule[];
  scheduleOverrides: Record<number, DaySchedule[]>;
  highlights: string[];
  groupMin: number;
  groupMax: number;
  notes: string | null;
  state: string;
  published: boolean;
  sortOrder: number;
  createdAt?: number;
  updatedAt?: number;
}

/** Men's and women's prices per person per day, or null when the trip has one price. */
export function genderPrices(e: Pick<Experience, 'genderPricing' | 'priceMale' | 'priceFemale'>): { male: number; female: number } | null {
  return e.genderPricing && Number(e.priceMale) > 0 && Number(e.priceFemale) > 0
    ? { male: Number(e.priceMale), female: Number(e.priceFemale) }
    : null;
}

/** The lowest price a person can pay per day: the single price, or the lower of men's and women's. */
export function fromPrice(e: Pick<Experience, 'pricePerPersonPerDay' | 'genderPricing' | 'priceMale' | 'priceFemale'>): number {
  const g = genderPrices(e);
  return g ? Math.min(g.male, g.female) : e.pricePerPersonPerDay;
}

/** "Men ₦X · Women ₦Y" for anything with men's and women's prices, else null. */
export function genderPriceText(x: { genderPricing?: boolean; priceMale?: number | null; priceFemale?: number | null }): string | null {
  if (!(x.genderPricing && Number(x.priceMale) > 0 && Number(x.priceFemale) > 0)) return null;
  const n = (v: number) => `₦${Math.round(v).toLocaleString("en-NG")}`;
  return `Men ${n(Number(x.priceMale))} · Women ${n(Number(x.priceFemale))}`;
}

export interface AIPlan {
  title: string;
  tagline: string;
  schedule: DaySchedule[];
  highlights: string[];
  estimatedCostPerPerson: number;
  included: string[];
  notes: string | null;
}

export const EMPTY_EXPERIENCE: Omit<Experience, 'id' | 'createdAt' | 'updatedAt'> = {
  name:                 '',
  tagline:              '',
  description:          '',
  pricePerPersonPerDay: 0,
  kind:                 'trip',
  genderPricing:        false,
  priceMale:            null,
  priceFemale:          null,
  maxDays:              1,
  category:             'leisure',
  location:             '',
  imageId:              '',
  colorFallback:        '#2F4A33',
  included:             [],
  schedule:             [],
  scheduleOverrides:    {},
  highlights:           [],
  groupMin:             2,
  groupMax:             40,
  notes:                null,
  state:                'Lagos',
  published:            true,
  sortOrder:            0,
};

// ── Nightlife venues — curated for Explore's "Nightlife in {city}" section ──

/** One line of a venue's weekly line-up, e.g. { day: "Wednesday", activity: "Karaoke Night" }. */
export interface WeeklyProgramEntry {
  day: string;
  activity: string;
}

export const DAYS_OF_WEEK = [
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
] as const;

export interface NightlifeVenue {
  id: string;
  name: string;
  tagline: string;
  vibe: string;       // e.g. "Bar", "Club", "Lounge", "Rooftop"
  location: string;
  imageId: string;
  colorFallback: string;
  feeMin: number;
  feeMax: number;
  feeNote: string | null;
  /** "Different prices for men and women": shown instead of the range. */
  genderPricing?: boolean;
  priceMale?: number | null;
  priceFemale?: number | null;
  /** What's on which night, e.g. Wednesday → Karaoke, Friday → Party Night. */
  weeklyProgram: WeeklyProgramEntry[];
  state: string;
  published: boolean;
  sortOrder: number;
  createdAt?: number;
  updatedAt?: number;
}

export const NIGHTLIFE_VIBES = ['Bar', 'Club', 'Lounge', 'Rooftop', 'Beach Club', 'Live Music'] as const;

export const EMPTY_NIGHTLIFE_VENUE: Omit<NightlifeVenue, 'id' | 'createdAt' | 'updatedAt'> = {
  name:          '',
  tagline:       '',
  vibe:          'Bar',
  location:      '',
  imageId:       '',
  colorFallback: '#1A1A1A',
  feeMin:        0,
  feeMax:        0,
  feeNote:       null,
  genderPricing: false,
  priceMale:     null,
  priceFemale:   null,
  weeklyProgram: [],
  state:         'Lagos',
  published:     true,
  sortOrder:     0,
};

// ── Events — curated for Explore's "What's on" section ──────────────────────

export interface EventItem {
  id: string;
  name: string;
  tagline: string;
  description: string;
  category: string;   // e.g. "concert", "festival", "sports", "comedy", "other"
  location: string;
  eventDate: string | null; // ISO date, e.g. "2026-11-20"
  imageId: string;
  colorFallback: string;
  priceMin: number;
  priceMax: number;
  priceNote: string | null;
  /** "Different prices for men and women": shown instead of the range. */
  genderPricing?: boolean;
  priceMale?: number | null;
  priceFemale?: number | null;
  ticketUrl: string | null;
  state: string;
  published: boolean;
  sortOrder: number;
  createdAt?: number;
  updatedAt?: number;
}

export const EVENT_CATEGORIES = ['concert', 'festival', 'sports', 'comedy', 'other'] as const;

export const EMPTY_EVENT: Omit<EventItem, 'id' | 'createdAt' | 'updatedAt'> = {
  name:          '',
  tagline:       '',
  description:   '',
  category:      'other',
  location:      '',
  eventDate:     null,
  imageId:       '',
  colorFallback: '#2F4A33',
  priceMin:      0,
  priceMax:      0,
  priceNote:     null,
  genderPricing: false,
  priceMale:     null,
  priceFemale:   null,
  ticketUrl:     null,
  state:         'Lagos',
  published:     true,
  sortOrder:     0,
};
