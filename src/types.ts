export type TravelCategory = 'Solo' | 'Couple' | 'Family' | 'Friends' | 'Business';

export type WorkspaceTab =
  | 'overview'
  | 'planner'
  | 'agent'
  | 'budget'
  | 'split'
  | 'map'
  | 'hotels'
  | 'calendar'
  | 'weather'
  | 'report'
  | 'profile'
  | 'admin';

export interface UserPreferences {
  homeCurrency: string;
  transportPreference: string;
  accommodationPreference: string;
  foodPreference: string;
  travelStyle: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
  preferences: UserPreferences;
  createdAt: string;
}

export interface AdminStatus {
  configured: boolean;
  hasAdminAccount: boolean;
  source: 'env' | 'claimed' | 'unconfigured';
  emailDeliveryConfigured: boolean;
  adminHint: string | null;
}

export interface AdminUserSummary {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
  tripCount: number;
  createdAt: string;
}

export interface AdminTripSummary {
  id: string;
  title: string;
  ownerEmail: string;
  ownerName: string;
  origin: string;
  destination: string;
  departureDate: string;
  returnDate: string;
  budget: number;
  currency: string;
  category: string;
  createdAt: string;
}

export interface AdminOverviewResponse {
  metrics: {
    totalUsers: number;
    verifiedUsers: number;
    totalTrips: number;
    totalBudgets: number;
    activeSessions: number;
  };
  adminEmail: string;
  adminSource: 'env' | 'claimed';
  emailDeliveryConfigured: boolean;
  users: AdminUserSummary[];
  trips: AdminTripSummary[];
}

export interface TripFormState {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate: string;
  travellers: number;
  days: number;
  budget: number;
  currency: string;
  category: TravelCategory;
  transport: string;
  accommodation: string;
  food: string;
}

export interface BudgetCategories {
  transportation: number;
  accommodation: number;
  food: number;
  shopping: number;
  attractions: number;
  activities: number;
  emergency: number;
  other: number;
}

export interface AiRecommendation {
  destination: string;
  country: string;
  tagline: string;
  description: string;
  whyRecommended: string;
  estimatedTotalCost: number;
  estimatedPerPerson: number;
  bestSeason: string;
  recommendationScore: number;
  attractions: string[];
  restaurants: string[];
  activities: string[];
  advantages: string[];
  disadvantages: string[];
  suggestedBudgetSplit: BudgetCategories;
}

export interface RouteBetweenStop {
  name: string;
  approxSegment: string;
  stopType: string;
  whyVisit: string;
  recommendedTime: string;
}

export interface AiRecommendationResponse {
  isFocusedDestination?: boolean;
  budgetSufficient: boolean;
  budgetAssessment: string;
  routeCorridorSummary?: string;
  routeBetweenPlaces?: RouteBetweenStop[];
  recommendations: AiRecommendation[];
  alternativesIfOverBudget: Array<{
    destination: string;
    estimatedTotalCost: number;
    reason: string;
  }>;
}

export interface HotelComparisonItem {
  name: string;
  bestFor: string;
  estimatedTierNote: string;
  pros: string[];
  cons: string[];
  scoreNote: string;
}

export interface HotelComparisonResponse {
  bestPick: string;
  verdictSummary: string;
  hotels: HotelComparisonItem[];
  honestyNote: string;
}

export interface ItineraryDay {
  dayNumber: number;
  theme: string;
  morning: string;
  afternoon: string;
  evening: string;
  diningNote: string;
  estimatedDayCost: number;
}

export interface ItineraryResponse {
  title: string;
  summary: string;
  packingTips: string[];
  transportAdvice: string;
  days: ItineraryDay[];
}

export interface GroupExpenseItem {
  id: string;
  description: string;
  amount: number;
  category: string;
  paidBy: string;
  participants: string[];
  splitType: 'equal' | 'exact' | 'percentage';
  customShares: Record<string, number>;
  date: string;
}

export interface SettlementTransfer {
  from: string;
  to: string;
  amount: number;
}

export interface CalendarActivity {
  id: string;
  title: string;
  date: string;
  endDate?: string;
  startTime?: string;
  type: 'activity' | 'check-in' | 'check-out' | 'reminder' | 'transit';
  location?: string;
  notes?: string;
}

export interface HotelPlaceItem {
  id: string;
  name: string;
  address: string;
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  location: {lat: number; lng: number};
  googleMapsUri?: string;
  types: string[];
  editorialSummary?: string;
  recommendedFor: string;
  estimatedNightlyBand: string;
}

export interface WeatherResponse {
  location: string;
  source: string;
  current: {
    temperatureC: number;
    feelsLikeC: number;
    humidity: number;
    windKmh: number;
    condition: string;
    rainProbability: number;
  };
  daily: Array<{
    date: string;
    tempMin: number;
    tempMax: number;
    condition: string;
    rainProbability: number;
  }>;
  alerts: string[];
  recommendations: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thoughtSummary?: string;
  provider?: string;
  createdAt: string;
}

export interface AiStatus {
  activeProvider: 'gemini' | 'ollama';
  geminiConfigured: boolean;
  geminiModel: string;
  ollamaConfigured: boolean;
  ollamaBaseUrl: string;
  ollamaModel: string;
}

export interface SavedTripItem {
  id: string;
  title: string;
  origin: string;
  destination: string;
  departureDate: string;
  returnDate: string;
  travellers: number;
  days: number;
  budget: number;
  currency: string;
  category: string;
  transport: string;
  accommodation: string;
  food: string;
  status: 'planned' | 'completed';
  itinerary?: ItineraryResponse;
  createdAt: string;
}

export interface SavedDestinationItem {
  id: string;
  name: string;
  country: string;
  notes: string;
  category: string;
  createdAt: string;
}

export interface SavedBudgetItem {
  id: string;
  title: string;
  destination: string;
  currency: string;
  travellers: number;
  days: number;
  availableBudget: number;
  categories: BudgetCategories;
  createdAt: string;
}
