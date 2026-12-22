import React, {useMemo, useState} from 'react';
import {useMapsLibrary} from '@vis.gl/react-google-maps';
import {Search, Check, ExternalLink, Loader2, Building2, Award} from 'lucide-react';
import {apiFetch} from '../lib/api';
import type {HotelComparisonResponse, HotelPlaceItem, TravelCategory, TripFormState} from '../types';

interface HotelsViewProps {
  tripForm: TripFormState;
  mapsApiKey: string;
  selectedHotels: HotelPlaceItem[];
  onSelectedHotelsChange: (hotels: HotelPlaceItem[]) => void;
  preferredProvider: 'gemini' | 'ollama';
}

const PRICE_LABELS: Record<string, string> = {
  FREE: 'Complimentary',
  INEXPENSIVE: 'Budget tier (est.)',
  MODERATE: 'Mid-range tier (est.)',
  EXPENSIVE: 'Upscale tier (est.)',
  VERY_EXPENSIVE: 'Luxury tier (est.)',
};

function recommendForCategory(category: TravelCategory, priceLevel?: string): string {
  if (priceLevel === 'INEXPENSIVE') return 'Solo & budget-focused travellers';
  if (priceLevel === 'VERY_EXPENSIVE') return 'Luxury couples & special occasions';
  if (category === 'Family') return 'Families looking for space and convenient access';
  if (category === 'Friends') return 'Groups valuing central location & transit links';
  if (category === 'Business') return 'Business travellers needing central connectivity';
  return `${category} travellers`;
}

export function HotelsView({
  tripForm,
  mapsApiKey,
  selectedHotels,
  onSelectedHotelsChange,
  preferredProvider,
}: HotelsViewProps) {
  if (!mapsApiKey) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Google Maps API key is not configured in this environment. Set <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span> to search verified hotels via Google Places API (New).
      </div>
    );
  }
  return (
    <HotelsInner
      tripForm={tripForm}
      selectedHotels={selectedHotels}
      onSelectedHotelsChange={onSelectedHotelsChange}
      preferredProvider={preferredProvider}
    />
  );
}

function HotelsInner({
  tripForm,
  selectedHotels,
  onSelectedHotelsChange,
  preferredProvider,
}: Omit<HotelsViewProps, 'mapsApiKey'>) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState(tripForm.destination || 'Kyoto');
  const [minRating, setMinRating] = useState(0);
  const [priceFilter, setPriceFilter] = useState('ALL');
  const [keywordFilter, setKeywordFilter] = useState('');
  const [hotels, setHotels] = useState<HotelPlaceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [verdict, setVerdict] = useState<HotelComparisonResponse | null>(null);
  const [loadingVerdict, setLoadingVerdict] = useState(false);

  const handleRecommendWinner = async () => {
    if (selectedHotels.length < 2) return;
    setLoadingVerdict(true);
    setError(null);
    try {
      const res = await apiFetch<{data: HotelComparisonResponse}>('/api/ai/compare-hotels', {
        method: 'POST',
        body: JSON.stringify({
          destination: query.trim() || tripForm.destination || 'Selected city',
          hotels: selectedHotels.map((h) => ({
            name: h.name,
            rating: h.rating,
            userRatingCount: h.userRatingCount,
            priceTier: h.estimatedNightlyBand,
            address: h.address,
          })),
          budget: tripForm.budget,
          currency: tripForm.currency,
          category: tripForm.category,
          accommodation: tripForm.accommodation,
          travellers: tripForm.travellers,
          days: tripForm.days,
          preferredProvider,
        }),
      });
      setVerdict(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to recommend the best hotel.');
    } finally {
      setLoadingVerdict(false);
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!placesLib) {
      setError('Google Places library is loading. Please try again in a moment.');
      return;
    }
    const target = query.trim();
    if (!target) return;
    setLoading(true);
    setError(null);
    setSearchedOnce(true);
    try {
      const {places} = await placesLib.Place.searchByText({
        textQuery: `${tripForm.accommodation} hotels in ${target}`,
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'location',
          'rating',
          'userRatingCount',
          'priceLevel',
          'googleMapsURI',
          'types',
          'editorialSummary',
        ],
        maxResultCount: 12,
      });

      interface PlaceResultShape {
        id?: string;
        displayName?: string;
        formattedAddress?: string;
        location?: {lat: () => number; lng: () => number};
        rating?: number | null;
        userRatingCount?: number | null;
        priceLevel?: string | null;
        googleMapsURI?: string | null;
        types?: string[];
        editorialSummary?: string | null;
      }

      const list: HotelPlaceItem[] = ((places ?? []) as PlaceResultShape[])
        .filter((p) => Boolean(p.location))
        .map((p) => {
          const pl = p.priceLevel ? String(p.priceLevel) : undefined;
          return {
            id: p.id || `${p.displayName}-${Math.random()}`,
            name: p.displayName || 'Hotel',
            address: p.formattedAddress || 'Address unavailable',
            rating: p.rating ?? undefined,
            userRatingCount: p.userRatingCount ?? undefined,
            priceLevel: pl,
            location: {lat: p.location!.lat(), lng: p.location!.lng()},
            googleMapsUri: p.googleMapsURI ?? undefined,
            types: p.types ?? [],
            editorialSummary: p.editorialSummary ?? undefined,
            recommendedFor: recommendForCategory(tripForm.category, pl),
            estimatedNightlyBand: (pl && PRICE_LABELS[pl]) || 'Check property for live nightly rates',
          };
        });
      setHotels(list);
      if (list.length === 0) {
        setError(`No verified hotels found for "${target}". Try broadening the city name.`);
      }
    } catch (err: unknown) {
      const msg = String(err ?? '');
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setError(err instanceof Error ? err.message : 'Unable to fetch hotel results.');
    } finally {
      setLoading(false);
    }
  };

  const filtered = useMemo(() => {
    return hotels.filter((h) => {
      if ((h.rating ?? 0) < minRating) return false;
      if (priceFilter !== 'ALL' && h.priceLevel !== priceFilter) return false;
      if (keywordFilter.trim()) {
        const kw = keywordFilter.toLowerCase();
        if (!h.name.toLowerCase().includes(kw) && !h.address.toLowerCase().includes(kw)) {
          return false;
        }
      }
      return true;
    });
  }, [hotels, minRating, priceFilter, keywordFilter]);

  const toggleCompare = (hotel: HotelPlaceItem) => {
    if (selectedHotels.some((s) => s.id === hotel.id)) {
      onSelectedHotelsChange(selectedHotels.filter((s) => s.id !== hotel.id));
    } else if (selectedHotels.length < 3) {
      onSelectedHotelsChange([...selectedHotels, hotel]);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Hotels & comparison</h2>
          <p className="mt-1 text-sm text-slate-600">
            Hotel names, addresses, guest ratings, and review counts load directly from Google Places API (New). Live room rates and availability must be verified with the property.
          </p>
        </div>
      </div>

      <form onSubmit={handleSearch} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-5">
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-slate-700">Destination</label>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search city or neighborhood"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Minimum rating</label>
          <select
            value={minRating}
            onChange={(e) => setMinRating(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value={0}>Any rating</option>
            <option value={3.5}>3.5+ stars</option>
            <option value={4}>4.0+ stars</option>
            <option value={4.5}>4.5+ stars</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Price tier</label>
          <select
            value={priceFilter}
            onChange={(e) => setPriceFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="ALL">All tiers</option>
            <option value="INEXPENSIVE">Budget</option>
            <option value="MODERATE">Mid-range</option>
            <option value="EXPENSIVE">Upscale</option>
            <option value="VERY_EXPENSIVE">Luxury</option>
          </select>
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            Find hotels
          </button>
        </div>
        <div className="sm:col-span-2 lg:col-span-5">
          <input
            type="text"
            value={keywordFilter}
            onChange={(e) => setKeywordFilter(e.target.value)}
            placeholder="Filter loaded results by hotel name or street..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800"
          />
        </div>
      </form>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Side-by-side comparison */}
      {selectedHotels.length >= 2 && (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">Side-by-side hotel comparison</h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={loadingVerdict}
                onClick={() => void handleRecommendWinner()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-60"
              >
                {loadingVerdict ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Award className="h-3.5 w-3.5" />}
                {loadingVerdict ? 'Analyzing...' : 'Which hotel is better?'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setVerdict(null);
                  onSelectedHotelsChange([]);
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                Clear comparison
              </button>
            </div>
          </div>
          <table className="w-full min-w-[540px] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Attribute</th>
                {selectedHotels.map((h) => (
                  <th key={h.id} className="px-3 py-2 font-semibold text-slate-900">
                    {h.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              <tr>
                <td className="py-2.5 pr-4 font-medium text-slate-600">Google Rating</td>
                {selectedHotels.map((h) => (
                  <td key={h.id} className="px-3 py-2.5 font-mono tabular-nums text-slate-900">
                    {h.rating !== undefined ? `${h.rating.toFixed(1)} (${h.userRatingCount ?? 0} reviews)` : 'Not listed'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium text-slate-600">Price Tier</td>
                {selectedHotels.map((h) => (
                  <td key={h.id} className="px-3 py-2.5 text-slate-700">{h.estimatedNightlyBand}</td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium text-slate-600">Best suited for</td>
                {selectedHotels.map((h) => (
                  <td key={h.id} className="px-3 py-2.5 text-slate-700">{h.recommendedFor}</td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium text-slate-600">Address</td>
                {selectedHotels.map((h) => (
                  <td key={h.id} className="px-3 py-2.5 text-slate-600">{h.address}</td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium text-slate-600">Stay dates</td>
                {selectedHotels.map((h) => (
                  <td key={h.id} className="px-3 py-2.5 font-mono text-slate-600">
                    {tripForm.departureDate} → {tripForm.returnDate}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>

          {verdict && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                <Award className="h-4 w-4 text-emerald-700" />
                Recommended pick: {verdict.bestPick}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-emerald-950">{verdict.verdictSummary}</p>
              <p className="mt-2 text-[11px] text-emerald-900/80">{verdict.honestyNote}</p>
            </div>
          )}
        </section>
      )}

      {/* Results grid */}
      {!searchedOnce ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <Building2 className="mx-auto h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-900">Search verified hotels for {query}</p>
          <p className="mt-1 text-xs text-slate-500">
            Select up to 3 properties to compare ratings, review volume, location, and suitability side by side.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((hotel) => {
            const isSelected = selectedHotels.some((s) => s.id === hotel.id);
            return (
              <article key={hotel.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
                <div>
                  <p className="text-xs text-slate-500">
                    {hotel.rating !== undefined ? `${hotel.rating.toFixed(1)} ★ (${hotel.userRatingCount ?? 0} reviews)` : 'Rating unverified'}{' '}
                    <span aria-hidden="true">·</span> {hotel.estimatedNightlyBand}
                  </p>
                  <h3 className="mt-1 text-base font-semibold text-slate-900">{hotel.name}</h3>
                  <p className="mt-1 text-xs text-slate-600">{hotel.address}</p>
                  {hotel.editorialSummary && (
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">{hotel.editorialSummary}</p>
                  )}
                  <p className="mt-2 text-[11px] text-slate-500">
                    Best fit: {hotel.recommendedFor} · Check-in/out & live room inventory unverified
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => toggleCompare(hotel)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      isSelected
                        ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5" />}
                    {isSelected ? 'Selected' : 'Compare'}
                  </button>
                  {hotel.googleMapsUri && (
                    <a
                      href={hotel.googleMapsUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
                    >
                      Verify rates
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
