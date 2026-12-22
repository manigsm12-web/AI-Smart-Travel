import type {BudgetCategories, CalendarActivity, GroupExpenseItem, TravelCategory, TripFormState} from '../types';

export const HERO_IMAGE = '/src/assets/images/hero_kyoto_sunrise_1797922945362.jpg';

export interface CuratedDestination {
  id: string;
  name: string;
  country: string;
  image: string;
  bestFor: TravelCategory;
  bestSeason: string;
  summary: string;
  highlights: string[];
  planningGuideUsd: number;
}

export const CURATED_DESTINATIONS: CuratedDestination[] = [
  {
    id: 'swiss-alps',
    name: 'Lauterbrunnen & Zermatt',
    country: 'Switzerland',
    image: '/src/assets/images/dest_swiss_alps_1797922945509.jpg',
    bestFor: 'Couple',
    bestSeason: 'June – September · December – March',
    summary: 'Glacial valleys, panoramic mountain railways, and quiet timber chalets ideal for scenic escapes.',
    highlights: ['Gornergrat Railway', 'Staubbach Falls', 'Oeschinen Lake'],
    planningGuideUsd: 3400,
  },
  {
    id: 'amalfi-coast',
    name: 'Amalfi Coast',
    country: 'Italy',
    image: '/src/assets/images/dest_amalfi_coast_1797922944440.jpg',
    bestFor: 'Couple',
    bestSeason: 'May – June · September – October',
    summary: 'Cliffside villages framed by terraced lemon groves, coastal ferries, and slow Mediterranean dining.',
    highlights: ['Path of the Gods', 'Ravello Gardens', 'Positano Ferry'],
    planningGuideUsd: 2900,
  },
  {
    id: 'udaipur-rajasthan',
    name: 'Udaipur',
    country: 'India',
    image: '/src/assets/images/dest_rajasthan_courtyard_1797922946133.jpg',
    bestFor: 'Family',
    bestSeason: 'October – March',
    summary: 'Historic lakefront sandstone palaces, carved courtyards, and heritage hospitality at approachable cost.',
    highlights: ['City Palace', 'Lake Pichola Boat Ride', 'Saheliyon-ki-Bari'],
    planningGuideUsd: 1200,
  },
  {
    id: 'aoyama-tokyo',
    name: 'Tokyo',
    country: 'Japan',
    image: '/src/assets/images/dest_tokyo_evening_1797922947710.jpg',
    bestFor: 'Friends',
    bestSeason: 'March – May · October – November',
    summary: 'Layered architecture, spotless rail links, late-night dining counters, and world-class museums.',
    highlights: ['Meiji Shrine', 'Nezu Museum', 'Shibuya Sky'],
    planningGuideUsd: 2600,
  },
];

export const CURRENCIES = [
  {code: 'USD', label: 'US Dollar', symbol: '$'},
  {code: 'INR', label: 'Indian Rupee', symbol: '₹'},
  {code: 'EUR', label: 'Euro', symbol: '€'},
  {code: 'GBP', label: 'British Pound', symbol: '£'},
  {code: 'JPY', label: 'Japanese Yen', symbol: '¥'},
  {code: 'AED', label: 'UAE Dirham', symbol: 'د.إ'},
  {code: 'SGD', label: 'Singapore Dollar', symbol: 'S$'},
  {code: 'AUD', label: 'Australian Dollar', symbol: 'A$'},
  {code: 'CAD', label: 'Canadian Dollar', symbol: 'C$'},
  {code: 'CHF', label: 'Swiss Franc', symbol: 'CHF '},
  {code: 'THB', label: 'Thai Baht', symbol: '฿'},
];

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: currency === 'JPY' ? 0 : 0,
    }).format(Number.isFinite(amount) ? amount : 0);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString()}`;
  }
}

export const CATEGORY_PROFILES: Record<TravelCategory, string> = {
  Solo: 'Affordable transit hubs, walkable neighborhoods, safe central stays, and flexible day passes.',
  Couple: 'Scenic viewpoints, peaceful boutique stays, sunset dining, and slower multi-night pacing.',
  Family: 'Accessible attractions, interconnected rooms, reliable private transfers, and relaxed schedules.',
  Friends: 'Group-friendly villas or apartments, outdoor adventures, nightlife, and shared local tours.',
  Business: 'Central transit access, reliable desk/Wi-Fi hotels, fast airport links, and efficient scheduling.',
};

export const BUDGET_LABELS: Array<{key: keyof BudgetCategories; label: string; color: string}> = [
  {key: 'transportation', label: 'Transportation', color: '#1D4ED8'},
  {key: 'accommodation', label: 'Hotel Accommodation', color: '#0F172A'},
  {key: 'food', label: 'Food & Dining', color: '#0284C7'},
  {key: 'attractions', label: 'Tourist Attractions', color: '#0D9488'},
  {key: 'activities', label: 'Activities & Tours', color: '#D97706'},
  {key: 'shopping', label: 'Shopping', color: '#64748B'},
  {key: 'emergency', label: 'Emergency Reserve', color: '#DC2626'},
  {key: 'other', label: 'Other Expenses', color: '#94A3B8'},
];

export function addDaysIso(startIso: string, offset: number): string {
  const base = startIso ? new Date(`${startIso}T12:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return new Date().toISOString().slice(0, 10);
  base.setDate(base.getDate() + offset);
  return base.toISOString().slice(0, 10);
}

export function diffDaysInclusive(startIso: string, endIso: string): number {
  const s = new Date(`${startIso}T12:00:00`);
  const e = new Date(`${endIso}T12:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 5;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, Math.min(60, diff));
}

const defaultStart = addDaysIso(new Date().toISOString().slice(0, 10), 14);
const defaultEnd = addDaysIso(defaultStart, 4);

export const INITIAL_TRIP_FORM: TripFormState = {
  origin: 'Bengaluru',
  destination: 'Kyoto',
  departureDate: defaultStart,
  returnDate: defaultEnd,
  travellers: 2,
  days: 5,
  budget: 2800,
  currency: 'USD',
  category: 'Couple',
  transport: 'Flight + Rail',
  accommodation: 'Boutique Hotel',
  food: 'Local & Vegetarian Options',
};

export const INITIAL_BUDGET: BudgetCategories = {
  transportation: 820,
  accommodation: 760,
  food: 420,
  shopping: 180,
  attractions: 190,
  activities: 210,
  emergency: 140,
  other: 80,
};

export const INITIAL_GROUP_MEMBERS = ['Aarav', 'Meera'];

export const INITIAL_GROUP_EXPENSES: GroupExpenseItem[] = [
  {
    id: 'exp-1',
    description: 'Round-trip airport express & regional rail pass',
    amount: 240,
    category: 'Transportation',
    paidBy: 'Aarav',
    participants: ['Aarav', 'Meera'],
    splitType: 'equal',
    customShares: {},
    date: defaultStart,
  },
  {
    id: 'exp-2',
    description: 'Deposit for boutique stay near Higashiyama',
    amount: 520,
    category: 'Accommodation',
    paidBy: 'Meera',
    participants: ['Aarav', 'Meera'],
    splitType: 'equal',
    customShares: {},
    date: defaultStart,
  },
];

export const INITIAL_CALENDAR_EVENTS: CalendarActivity[] = [
  {
    id: 'cal-1',
    title: 'Hotel check-in (Central Higashiyama)',
    date: defaultStart,
    startTime: '15:00',
    type: 'check-in',
    location: 'Kyoto, Japan',
    notes: 'Confirm early luggage drop if arriving by midday rail.',
  },
  {
    id: 'cal-2',
    title: 'Morning temple walk & Philosopher’s Path',
    date: addDaysIso(defaultStart, 1),
    startTime: '08:00',
    type: 'activity',
    location: 'Sakyo Ward, Kyoto',
    notes: 'Start early to avoid midday crowds.',
  },
  {
    id: 'cal-3',
    title: 'Check-out & airport express transfer',
    date: defaultEnd,
    startTime: '11:00',
    type: 'check-out',
    location: 'Kyoto Station',
    notes: 'Allow 90 minutes before departure check-in.',
  },
];
