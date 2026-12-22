import React, {useState} from 'react';
import {Sparkles, CalendarPlus, BookmarkPlus, Building2, Loader2, Award} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {addDaysIso, CATEGORY_PROFILES, CURRENCIES, diffDaysInclusive, formatMoney} from '../lib/data';
import type {
  AiRecommendation,
  AiRecommendationResponse,
  AuthUser,
  BudgetCategories,
  CalendarActivity,
  HotelComparisonResponse,
  HotelPlaceItem,
  ItineraryResponse,
  TravelCategory,
  TripFormState,
} from '../types';

interface PlannerViewProps {
  tripForm: TripFormState;
  onUpdateTrip: (patch: Partial<TripFormState>) => void;
  preferredProvider: 'gemini' | 'ollama';
  ollamaConfigured: boolean;
  user: AuthUser | null;
  onRequireAuth: () => void;
  itinerary: ItineraryResponse | null;
  onItineraryChange: (itinerary: ItineraryResponse | null) => void;
  onApplyBudget: (categories: BudgetCategories) => void;
  onAddCalendarEvents: (events: CalendarActivity[]) => void;
  selectedHotels: HotelPlaceItem[];
}

const CATEGORIES: TravelCategory[] = ['Solo', 'Couple', 'Family', 'Friends', 'Business'];

export function PlannerView({
  tripForm,
  onUpdateTrip,
  preferredProvider,
  user,
  onRequireAuth,
  itinerary,
  onItineraryChange,
  onApplyBudget,
  onAddCalendarEvents,
  selectedHotels,
}: PlannerViewProps) {
  const [recommendations, setRecommendations] = useState<AiRecommendationResponse | null>(null);
  const [thoughtSummary, setThoughtSummary] = useState<string | null>(null);
  const [providerUsed, setProviderUsed] = useState<string | null>(null);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [loadingItinerary, setLoadingItinerary] = useState(false);
  const [loadingHotelCompare, setLoadingHotelCompare] = useState(false);
  const [hotelInput, setHotelInput] = useState('');
  const [hotelResult, setHotelResult] = useState<HotelComparisonResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleDateChange = (field: 'departureDate' | 'returnDate', value: string) => {
    const nextStart = field === 'departureDate' ? value : tripForm.departureDate;
    const nextEnd = field === 'returnDate' ? value : tripForm.returnDate;
    const days = diffDaysInclusive(nextStart, nextEnd);
    onUpdateTrip({[field]: value, days});
  };

  const handleRecommend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoadingRecs(true);
    try {
      const res = await apiFetch<{
        data: AiRecommendationResponse;
        thoughtSummary?: string;
        provider: string;
        model: string;
      }>('/api/ai/recommend', {
        method: 'POST',
        body: JSON.stringify({...tripForm, preferredProvider}),
      });
      setRecommendations(res.data);
      setThoughtSummary(res.thoughtSummary ?? null);
      setProviderUsed(`${res.provider === 'ollama' ? 'Ollama' : 'Gemini'} (${res.model})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch AI recommendations.');
    } finally {
      setLoadingRecs(false);
    }
  };

  const handleGenerateItinerary = async (targetDestination?: string) => {
    const dest = targetDestination || tripForm.destination;
    if (!dest.trim()) {
      setError('Enter a destination first to generate an itinerary.');
      return;
    }
    setError(null);
    setNotice(null);
    setLoadingItinerary(true);
    try {
      const res = await apiFetch<{
        itinerary: ItineraryResponse;
        provider: string;
        model: string;
      }>('/api/ai/itinerary', {
        method: 'POST',
        body: JSON.stringify({...tripForm, destination: dest, preferredProvider}),
      });
      onItineraryChange(res.itinerary);
      setProviderUsed(`${res.provider === 'ollama' ? 'Ollama' : 'Gemini'} (${res.model})`);
      if (targetDestination) onUpdateTrip({destination: targetDestination});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate itinerary.');
    } finally {
      setLoadingItinerary(false);
    }
  };

  const handleCompareHotels = async () => {
    const targetDest = tripForm.destination.trim();
    if (!targetDest) {
      setError('Enter your selected destination first so I can compare hotels there.');
      return;
    }
    const typedHotels = hotelInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5)
      .map((name) => ({name}));

    const payloadHotels =
      typedHotels.length >= 2
        ? typedHotels
        : selectedHotels.length >= 2
          ? selectedHotels.map((h) => ({
              name: h.name,
              rating: h.rating,
              userRatingCount: h.userRatingCount,
              priceTier: h.estimatedNightlyBand,
              address: h.address,
            }))
          : [];

    setError(null);
    setLoadingHotelCompare(true);
    try {
      const res = await apiFetch<{
        data: HotelComparisonResponse;
        provider: string;
        model: string;
      }>('/api/ai/compare-hotels', {
        method: 'POST',
        body: JSON.stringify({
          destination: targetDest,
          hotels: payloadHotels,
          budget: tripForm.budget,
          currency: tripForm.currency,
          category: tripForm.category,
          accommodation: tripForm.accommodation,
          travellers: tripForm.travellers,
          days: tripForm.days,
          preferredProvider,
        }),
      });
      setHotelResult(res.data);
      setProviderUsed(`${res.provider === 'ollama' ? 'Ollama' : 'Gemini'} (${res.model})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hotel recommendation failed.');
    } finally {
      setLoadingHotelCompare(false);
    }
  };

  const handleSaveTrip = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch('/api/trips', {
        method: 'POST',
        body: JSON.stringify({
          title: `${tripForm.destination || 'Open'} (${tripForm.days}d ${tripForm.category})`,
          origin: tripForm.origin,
          destination: tripForm.destination || 'Open',
          departureDate: tripForm.departureDate,
          returnDate: tripForm.returnDate,
          travellers: tripForm.travellers,
          days: tripForm.days,
          budget: tripForm.budget,
          currency: tripForm.currency,
          category: tripForm.category,
          transport: tripForm.transport,
          accommodation: tripForm.accommodation,
          food: tripForm.food,
          status: 'planned',
          itinerary: itinerary ?? undefined,
        }),
      });
      setNotice('Trip saved to your profile.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save trip.');
    }
  };

  const handleSaveDestination = async (rec: AiRecommendation) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch('/api/saved-destinations', {
        method: 'POST',
        body: JSON.stringify({
          name: rec.destination,
          country: rec.country,
          notes: rec.tagline,
          category: tripForm.category,
        }),
      });
      setNotice(`Saved ${rec.destination} to your destinations.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save destination.');
    }
  };

  const handleSyncItineraryToCalendar = () => {
    if (!itinerary) return;
    const events: CalendarActivity[] = itinerary.days.map((d) => ({
      id: `it-${Date.now()}-${d.dayNumber}`,
      title: `Day ${d.dayNumber}: ${d.theme}`,
      date: addDaysIso(tripForm.departureDate, d.dayNumber - 1),
      startTime: '09:00',
      type: 'activity',
      location: tripForm.destination,
      notes: `Morning: ${d.morning} | Afternoon: ${d.afternoon} | Evening: ${d.evening}`,
    }));
    onAddCalendarEvents(events);
    setNotice(`Added ${events.length} itinerary days to your Travel Calendar.`);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Trip planner & AI advisor</h2>
          <p className="mt-1 text-sm text-slate-600">
            Configure your dates, traveller profile, and budget to receive structured AI recommendations and itineraries.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSaveTrip()}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
        >
          <BookmarkPlus className="h-3.5 w-3.5" />
          Save trip
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {/* Planning Form */}
      <form onSubmit={handleRecommend} className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="mb-5">
          <span className="mb-2 block text-xs font-medium text-slate-600">Traveller category</span>
          <div className="flex flex-wrap gap-1.5 rounded-lg bg-slate-100 p-1 w-fit">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => onUpdateTrip({category: cat})}
                className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  tripForm.category === cat
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">{CATEGORY_PROFILES[tripForm.category]}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Starting location</label>
            <input
              type="text"
              value={tripForm.origin}
              onChange={(e) => onUpdateTrip({origin: e.target.value})}
              placeholder="e.g., Bengaluru"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Destination (locked focus when filled)</label>
            <input
              type="text"
              value={tripForm.destination}
              onChange={(e) => onUpdateTrip({destination: e.target.value})}
              placeholder="e.g., Mysore, Kyoto, Jaipur"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Departure date</label>
            <input
              type="date"
              value={tripForm.departureDate}
              onChange={(e) => handleDateChange('departureDate', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Return date</label>
            <input
              type="date"
              value={tripForm.returnDate}
              onChange={(e) => handleDateChange('returnDate', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Travellers</label>
            <input
              type="number"
              min={1}
              max={30}
              value={tripForm.travellers}
              onChange={(e) => onUpdateTrip({travellers: Math.max(1, Number(e.target.value) || 1)})}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Trip duration (days)</label>
            <input
              type="number"
              min={1}
              max={30}
              value={tripForm.days}
              onChange={(e) => {
                const d = Math.max(1, Math.min(30, Number(e.target.value) || 1));
                onUpdateTrip({days: d, returnDate: addDaysIso(tripForm.departureDate, d - 1)});
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Available budget</label>
            <div className="flex gap-2">
              <select
                value={tripForm.currency}
                onChange={(e) => onUpdateTrip({currency: e.target.value})}
                className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-medium"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={100}
                value={tripForm.budget}
                onChange={(e) => onUpdateTrip({budget: Math.max(0, Number(e.target.value) || 0)})}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Transportation</label>
            <select
              value={tripForm.transport}
              onChange={(e) => onUpdateTrip({transport: e.target.value})}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option>Flight + Rail</option>
              <option>Flight</option>
              <option>Train / High-Speed Rail</option>
              <option>Road Trip / Rental Car</option>
              <option>Bus / Budget Transit</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Accommodation preference</label>
            <select
              value={tripForm.accommodation}
              onChange={(e) => onUpdateTrip({accommodation: e.target.value})}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option>Boutique Hotel</option>
              <option>Budget Hostel / Guesthouse</option>
              <option>Mid-Range City Hotel</option>
              <option>Family Apartment / Villa</option>
              <option>Luxury Resort</option>
              <option>Business Hotel near Transit</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Food preference</label>
            <select
              value={tripForm.food}
              onChange={(e) => onUpdateTrip({food: e.target.value})}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option>Local & Vegetarian Options</option>
              <option>Strict Vegetarian / Vegan</option>
              <option>Halal Friendly</option>
              <option>Street Food & Casual Dining</option>
              <option>Fine Dining & Culinary Tours</option>
              <option>All Local Cuisine</option>
            </select>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={loadingRecs}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-60"
          >
            {loadingRecs ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {loadingRecs
              ? tripForm.destination.trim()
                ? `Loading ${tripForm.destination.trim()} & route...`
                : 'Analyzing trip options...'
              : tripForm.destination.trim()
                ? `Get ${tripForm.destination.trim()} & en-route guide`
                : 'Get AI recommendations'}
          </button>
          <button
            type="button"
            disabled={loadingItinerary}
            onClick={() => void handleGenerateItinerary()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            {loadingItinerary && <Loader2 className="h-4 w-4 animate-spin" />}
            {loadingItinerary ? 'Building itinerary...' : `Generate ${tripForm.days}-day itinerary`}
          </button>
          {providerUsed && (
            <span className="text-xs text-slate-500">Generated via {providerUsed} · AI planning estimates</span>
          )}
        </div>
      </form>

      {/* AI Recommendations / Focused Destination & En-Route Output */}
      {recommendations && (() => {
        const isFocused = Boolean(
          recommendations.isFocusedDestination ||
            (tripForm.destination.trim() && recommendations.recommendations.length === 1),
        );
        const routeStops = recommendations.routeBetweenPlaces ?? [];
        const focusedDestName =
          recommendations.recommendations[0]?.destination || tripForm.destination.trim();

        return (
          <section className="space-y-5">
            <div
              className={`rounded-xl border px-5 py-4 text-sm ${
                recommendations.budgetSufficient
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              <strong className="font-semibold">
                {recommendations.budgetSufficient ? 'Budget check passed: ' : 'Budget adjustment suggested: '}
              </strong>
              {recommendations.budgetAssessment}
            </div>

            {thoughtSummary && (
              <details className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
                <summary className="cursor-pointer font-medium text-slate-800">View reasoning summary</summary>
                <p className="mt-2 whitespace-pre-wrap leading-relaxed">{thoughtSummary}</p>
              </details>
            )}

            {/* Selected destination dossier (full-width single card when locked) */}
            <div className={recommendations.recommendations.length === 1 ? 'grid gap-6' : 'grid gap-6 lg:grid-cols-3'}>
              {recommendations.recommendations.map((rec) => {
                const single = recommendations.recommendations.length === 1;
                return (
                  <article
                    key={rec.destination}
                    className={`flex flex-col justify-between rounded-xl border border-slate-200 bg-white ${
                      single ? 'p-6' : 'p-5'
                    }`}
                  >
                    <div>
                      <p className="text-xs text-slate-500">
                        {rec.country} <span aria-hidden="true">·</span> AI fit score {rec.recommendationScore}/100{' '}
                        <span aria-hidden="true">·</span> {rec.bestSeason}
                      </p>
                      <h3 className={`mt-1.5 font-semibold text-slate-900 ${single ? 'text-2xl' : 'text-lg'}`}>
                        {rec.destination}
                      </h3>
                      <p className="mt-0.5 text-xs font-medium text-[#1D4ED8]">{rec.tagline}</p>
                      <p className="mt-2.5 max-w-3xl text-sm leading-relaxed text-slate-600">{rec.description}</p>

                      <div className="mt-4 grid grid-cols-2 gap-3 border-y border-slate-100 py-3 sm:max-w-md">
                        <div>
                          <span className="block text-[11px] text-slate-500">Est. total ({tripForm.currency})</span>
                          <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {formatMoney(rec.estimatedTotalCost, tripForm.currency)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] text-slate-500">Est. per person</span>
                          <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {formatMoney(rec.estimatedPerPerson, tripForm.currency)}
                          </span>
                        </div>
                      </div>

                      <p className="mt-3 max-w-3xl text-xs leading-relaxed text-slate-600">
                        <span className="font-semibold text-slate-800">Why it fits:</span> {rec.whyRecommended}
                      </p>

                      <div className={`mt-4 text-xs ${single ? 'grid gap-4 sm:grid-cols-2' : 'space-y-2'}`}>
                        <div className="space-y-2">
                          <div>
                            <span className="font-semibold text-slate-800">Attractions:</span>{' '}
                            <span className="text-slate-600">{rec.attractions.join(' · ')}</span>
                          </div>
                          <div>
                            <span className="font-semibold text-slate-800">Activities:</span>{' '}
                            <span className="text-slate-600">{rec.activities.join(' · ')}</span>
                          </div>
                          <div>
                            <span className="font-semibold text-slate-800">Local food:</span>{' '}
                            <span className="text-slate-600">{rec.restaurants.join(' · ')}</span>
                          </div>
                        </div>
                        <div className="space-y-2">
                          <div>
                            <span className="font-semibold text-slate-800">Pros:</span>{' '}
                            <span className="text-slate-600">{rec.advantages.join('; ')}</span>
                          </div>
                          <div>
                            <span className="font-semibold text-slate-800">Trade-offs:</span>{' '}
                            <span className="text-slate-600">{rec.disadvantages.join('; ')}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                      <button
                        type="button"
                        onClick={() => {
                          onApplyBudget(rec.suggestedBudgetSplit);
                          onUpdateTrip({destination: rec.destination});
                          setNotice(`Applied estimated budget breakdown for ${rec.destination}.`);
                        }}
                        className="rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1E3A8A]"
                      >
                        Use budget
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleGenerateItinerary(rec.destination)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        Build itinerary
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveDestination(rec)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Save
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Places between origin and selected destination */}
            {routeStops.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <h3 className="text-base font-semibold text-slate-900">
                  Places between {tripForm.origin.trim() || 'your starting route'} and {focusedDestName}
                </h3>
                {recommendations.routeCorridorSummary && (
                  <p className="mt-1.5 max-w-3xl text-sm text-slate-600">{recommendations.routeCorridorSummary}</p>
                )}
                <div className="mt-4 divide-y divide-slate-100">
                  {routeStops.map((stop, idx) => (
                    <div key={`${stop.name}-${idx}`} className="grid gap-2 py-3.5 md:grid-cols-12 md:items-start">
                      <div className="md:col-span-4">
                        <p className="text-sm font-semibold text-slate-900">
                          <span className="mr-2 font-mono text-xs text-slate-400 tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {stop.name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {stop.stopType} <span aria-hidden="true">·</span> {stop.approxSegment}
                        </p>
                      </div>
                      <div className="text-sm leading-relaxed text-slate-600 md:col-span-6">{stop.whyVisit}</div>
                      <div className="font-mono text-xs text-slate-500 md:col-span-2 md:text-right">
                        {stop.recommendedTime}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Show alternative destinations ONLY when no destination is locked */}
            {!isFocused && !tripForm.destination.trim() && recommendations.alternativesIfOverBudget.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Lower-cost alternatives</h3>
                <ul className="mt-3 divide-y divide-slate-100 text-sm">
                  {recommendations.alternativesIfOverBudget.map((alt) => (
                    <li key={alt.destination} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <span className="font-medium text-slate-900">{alt.destination}</span>
                        <span className="ml-2 text-xs text-slate-600">{alt.reason}</span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        Est. {formatMoney(alt.estimatedTotalCost, tripForm.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })()}

      {/* Hotel Comparison & Best-Stay Recommendation (Strictly within selected destination) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="inline-flex items-center gap-2 text-base font-semibold text-slate-900">
              <Building2 className="h-4 w-4 text-slate-500" />
              Which hotel is better{tripForm.destination.trim() ? ` in ${tripForm.destination.trim()}` : ''}?
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Enter 2 or more hotel names to compare side by side, or leave blank to get top stay options ranked for your trip.
              {selectedHotels.length >= 2 && !hotelInput.trim() && (
                <> Using your {selectedHotels.length} selected hotels from the Hotels tab.</>
              )}
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-3">
          <input
            type="text"
            value={hotelInput}
            onChange={(e) => setHotelInput(e.target.value)}
            placeholder={
              selectedHotels.length >= 2
                ? `Using: ${selectedHotels.map((h) => h.name).join(', ')}`
                : 'Optional: comma-separated hotel names (or leave blank for suggestions)'
            }
            className="min-w-[260px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="button"
            disabled={loadingHotelCompare}
            onClick={() => void handleCompareHotels()}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {loadingHotelCompare && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {hotelInput.trim() || selectedHotels.length >= 2 ? 'Recommend best hotel' : 'Suggest best hotels'}
          </button>
        </div>

        {hotelResult && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                <Award className="h-4 w-4 text-emerald-700" />
                Best pick: {hotelResult.bestPick}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-emerald-950">{hotelResult.verdictSummary}</p>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {hotelResult.hotels.map((hotel) => {
                const isWinner =
                  hotel.name.toLowerCase().trim() === hotelResult.bestPick.toLowerCase().trim();
                return (
                  <article
                    key={hotel.name}
                    className={`rounded-xl border p-4 ${
                      isWinner ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <p className="text-[11px] font-medium text-slate-500">
                      {isWinner ? 'Recommended pick · ' : ''}
                      {hotel.scoreNote}
                    </p>
                    <h4 className="mt-1 text-sm font-semibold text-slate-900">{hotel.name}</h4>
                    <p className="mt-0.5 text-xs text-slate-600">{hotel.estimatedTierNote}</p>
                    <p className="mt-2 text-xs text-slate-700">
                      <strong className="text-slate-900">Best for:</strong> {hotel.bestFor}
                    </p>
                    <div className="mt-2 space-y-1.5 text-xs">
                      <p className="text-slate-600">
                        <strong className="text-slate-800">Pros:</strong> {hotel.pros.join('; ')}
                      </p>
                      <p className="text-slate-600">
                        <strong className="text-slate-800">Trade-offs:</strong> {hotel.cons.join('; ')}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>

            <p className="text-[11px] text-slate-500">{hotelResult.honestyNote}</p>
          </div>
        )}
      </section>

      {/* Personalized Itinerary */}
      {itinerary && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-xl font-semibold text-slate-900">{itinerary.title}</h3>
              <p className="mt-1 text-sm text-slate-600">{itinerary.summary}</p>
            </div>
            <button
              type="button"
              onClick={handleSyncItineraryToCalendar}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Add to calendar
            </button>
          </div>

          <div className="mt-5 divide-y divide-slate-100">
            {itinerary.days.map((day) => (
              <div key={day.dayNumber} className="grid gap-4 py-4 md:grid-cols-12">
                <div className="md:col-span-3">
                  <span className="font-mono text-xs text-slate-500">Day {day.dayNumber}</span>
                  <h4 className="mt-0.5 text-sm font-semibold text-slate-900">{day.theme}</h4>
                  <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                    Est. {formatMoney(day.estimatedDayCost, tripForm.currency)}
                  </p>
                </div>
                <div className="space-y-1.5 text-sm text-slate-700 md:col-span-9">
                  <p><strong className="text-slate-900">Morning:</strong> {day.morning}</p>
                  <p><strong className="text-slate-900">Afternoon:</strong> {day.afternoon}</p>
                  <p><strong className="text-slate-900">Evening:</strong> {day.evening}</p>
                  <p className="text-xs text-slate-500">Dining note: {day.diningNote}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 md:grid-cols-2">
            <div>
              <h4 className="text-xs font-semibold text-slate-900">Transport guidance</h4>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{itinerary.transportAdvice}</p>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-slate-900">Packing tips</h4>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{itinerary.packingTips.join(' · ')}</p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
