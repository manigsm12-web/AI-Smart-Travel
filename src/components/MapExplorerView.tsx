import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {Search, Navigation, MapPin, Plus, Trash2, Loader2} from 'lucide-react';
import type {TripFormState} from '../types';

interface PlaceLatLng {
  lat: () => number;
  lng: () => number;
}

interface PlaceResultShape {
  id?: string;
  displayName?: string;
  formattedAddress?: string;
  location?: PlaceLatLng;
  rating?: number | null;
  userRatingCount?: number | null;
  googleMapsURI?: string | null;
  viewport?: unknown;
}

interface AutocompleteSuggestionShape {
  placePrediction?: {
    placeId?: string;
    text: {text: string};
    toPlace: () => {
      displayName?: string;
      location?: PlaceLatLng;
      viewport?: unknown;
      fetchFields: (opts: {fields: string[]}) => Promise<void>;
    };
  };
}

interface PolylineShape {
  setOptions: (opts: {strokeColor: string; strokeWeight: number}) => void;
  setMap: (map: unknown) => void;
}

interface RouteShape {
  distanceMeters?: number;
  durationMillis?: number;
  viewport?: unknown;
  createPolylines: () => PolylineShape[];
}

interface MapPoint {
  id: string;
  name: string;
  address: string;
  position: {lat: number; lng: number};
  category: 'search' | 'attraction' | 'restaurant' | 'hotel' | 'itinerary';
  rating?: number;
  ratingCount?: number;
  googleMapsUri?: string;
}

interface MapExplorerViewProps {
  tripForm: TripFormState;
  mapsApiKey: string;
}

interface RouteSummary {
  distanceKm: number;
  durationMin: number;
}

function isQuotaError(err: unknown): boolean {
  const msg = String(err ?? '');
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OverQuotaMapError')
  );
}

function RoutePolylineController({
  origin,
  destination,
  waypoints,
  travelMode,
  onSummary,
  onError,
}: {
  origin: MapPoint | null;
  destination: MapPoint | null;
  waypoints: MapPoint[];
  travelMode: 'DRIVING' | 'WALKING' | 'TRANSIT';
  onSummary: (summary: RouteSummary | null) => void;
  onError: (msg: string | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<PolylineShape[]>([]);
  const lastKeyRef = useRef<string | null>(null);
  const onSummaryRef = useRef(onSummary);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onSummaryRef.current = onSummary;
    onErrorRef.current = onError;
  });

  const originKey = origin ? `${origin.position.lat},${origin.position.lng}` : '';
  const destKey = destination ? `${destination.position.lat},${destination.position.lng}` : '';
  const wpKey = waypoints.map((w) => `${w.position.lat},${w.position.lng}`).join('|');

  useEffect(() => {
    if (!originKey || !destKey || !routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      if (!originKey || !destKey) onSummaryRef.current(null);
      return;
    }

    const requestKey = `${originKey}->${wpKey}->${destKey}:${travelMode}`;
    if (lastKeyRef.current === requestKey) return;

    let cancelled = false;
    lastKeyRef.current = requestKey;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const intermediates =
      travelMode === 'TRANSIT'
        ? []
        : waypoints.map((w) => ({location: w.position}));

    routesLib.Route.computeRoutes({
      origin: origin!.position,
      destination: destination!.position,
      ...(intermediates.length > 0 ? {intermediates} : {}),
      travelMode,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    })
      .then((res: {routes?: RouteShape[]}) => {
        if (cancelled) return;
        const primary = res.routes?.[0];
        if (!primary) {
          onSummaryRef.current(null);
          onErrorRef.current('No route found between those points for the selected travel mode.');
          return;
        }
        const lines = primary.createPolylines();
        lines.forEach((line: PolylineShape) => {
          line.setOptions({strokeColor: '#1D4ED8', strokeWeight: 5});
          line.setMap(map);
        });
        polylinesRef.current = lines;
        if (primary.viewport) {
          (map as {fitBounds: (b: unknown) => void}).fitBounds(primary.viewport);
        }
        onErrorRef.current(null);
        onSummaryRef.current({
          distanceKm: (primary.distanceMeters ?? 0) / 1000,
          durationMin: Math.round((primary.durationMillis ?? 0) / 60000),
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onSummaryRef.current(null);
        onErrorRef.current(
          err instanceof Error ? err.message : 'Unable to compute route right now.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey, wpKey, travelMode]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

export function MapExplorerView({tripForm, mapsApiKey}: MapExplorerViewProps) {
  if (!mapsApiKey) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Google Maps API key is not configured in this environment. Set <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span> to enable interactive maps, nearby discovery, and route calculation.
      </div>
    );
  }
  return <MapExplorerInner tripForm={tripForm} />;
}

function MapExplorerInner({tripForm}: {tripForm: TripFormState}) {
  const map = useMap();
  const placesLib = useMapsLibrary('places');

  const [query, setQuery] = useState(tripForm.destination || 'Kyoto');
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionShape[]>([]);
  const [searching, setSearching] = useState(false);
  const [points, setPoints] = useState<MapPoint[]>([]);
  const [itineraryStops, setItineraryStops] = useState<MapPoint[]>([]);
  const [selectedPoint, setSelectedPoint] = useState<MapPoint | null>(null);
  const [activeCategory, setActiveCategory] = useState<'attraction' | 'restaurant' | 'hotel'>('attraction');
  const [travelMode, setTravelMode] = useState<'DRIVING' | 'WALKING' | 'TRANSIT'>('DRIVING');
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [mapCenter, setMapCenter] = useState<{lat: number; lng: number}>({lat: 35.0116, lng: 135.7681});
  const [error, setError] = useState<string | null>(null);

  const sessionTokenRef = useRef<unknown>(null);
  const lastFetchedQueryRef = useRef<string | null>(null);

  useEffect(() => {
    if (!placesLib || !query.trim() || query.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const trimmed = query.trim();
    if (lastFetchedQueryRef.current === trimmed) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedQueryRef.current = trimmed;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      })
        .then((res: {suggestions?: AutocompleteSuggestionShape[]}) => {
          if (cancelled) return;
          setSuggestions(res.suggestions ?? []);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setSuggestions([]);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, query]);

  const handleSearchNearby = useCallback(
    async (category: 'attraction' | 'restaurant' | 'hotel', searchText?: string) => {
      if (!placesLib) {
        setError('Google Maps Places library is still loading. Please try again in a moment.');
        return;
      }
      const target = (searchText ?? query).trim();
      if (!target) return;
      setError(null);
      setSearching(true);
      setActiveCategory(category);
      const label =
        category === 'attraction'
          ? 'top tourist attractions'
          : category === 'restaurant'
            ? 'best local restaurants'
            : 'hotels';
      try {
        const result = (await placesLib.Place.searchByText({
          textQuery: `${label} in ${target}`,
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'rating',
            'userRatingCount',
            'googleMapsURI',
          ],
          maxResultCount: 10,
        })) as {places?: PlaceResultShape[]};
        const mapped: MapPoint[] = (result.places ?? [])
          .filter((p) => Boolean(p.location))
          .map((p) => ({
            id: p.id || `${p.displayName}-${Math.random()}`,
            name: p.displayName || 'Unnamed place',
            address: p.formattedAddress || '',
            position: {lat: p.location!.lat(), lng: p.location!.lng()},
            category,
            rating: p.rating ?? undefined,
            ratingCount: p.userRatingCount ?? undefined,
            googleMapsUri: p.googleMapsURI ?? undefined,
          }));
        setPoints(mapped);
        if (mapped.length > 0) {
          setMapCenter(mapped[0].position);
          map?.panTo(mapped[0].position);
          map?.setZoom(13);
        } else {
          setError(`No ${label} found for "${target}".`);
        }
      } catch (err: unknown) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setError(err instanceof Error ? err.message : 'Location search failed.');
      } finally {
        setSearching(false);
      }
    },
    [placesLib, query, map],
  );

  const handleSelectSuggestion = async (suggestion: AutocompleteSuggestionShape) => {
    if (!suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
      });
      const label = place.displayName || suggestion.placePrediction.text.text;
      setQuery(label);
      setSuggestions([]);
      sessionTokenRef.current = null;
      if (place.location) {
        const pos = {lat: place.location.lat(), lng: place.location.lng()};
        setMapCenter(pos);
        if (place.viewport && map) {
          (map as {fitBounds: (b: unknown) => void}).fitBounds(place.viewport);
        } else if (map) {
          map.panTo(pos);
          map.setZoom(13);
        }
        void handleSearchNearby(activeCategory, label);
      }
    } catch (err: unknown) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setError('Could not load details for the selected place.');
    }
  };

  const addStop = (pt: MapPoint) => {
    if (itineraryStops.some((s) => s.id === pt.id)) return;
    setItineraryStops((prev) => [...prev, {...pt, category: 'itinerary'}]);
  };

  const removeStop = (id: string) => {
    setItineraryStops((prev) => prev.filter((s) => s.id !== id));
  };

  const originStop = itineraryStops[0] ?? null;
  const destStop = itineraryStops.length >= 2 ? itineraryStops[itineraryStops.length - 1] : null;
  const midStops = itineraryStops.length > 2 ? itineraryStops.slice(1, -1) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Interactive map & routes</h2>
          <p className="mt-1 text-sm text-slate-600">
            Search verified places via Google Places API (New), add itinerary stops, and calculate distances and travel times via Routes API.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(['attraction', 'restaurant', 'hotel'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => void handleSearchNearby(cat)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                activeCategory === cat ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat === 'attraction' ? 'Attractions' : cat === 'restaurant' ? 'Restaurants' : 'Hotels'}
            </button>
          ))}
        </div>
      </div>

      <div className="relative flex flex-wrap gap-2">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              lastFetchedQueryRef.current = null;
              setQuery(e.target.value);
            }}
            placeholder="Search a destination, landmark, or neighborhood..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
          />
          {suggestions.length > 0 && (
            <ul className="absolute left-0 right-0 top-11 z-20 max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
              {suggestions.map((s) => {
                const pred = s.placePrediction;
                if (!pred) return null;
                return (
                  <li key={pred.placeId || pred.text.text}>
                    <button
                      type="button"
                      onClick={() => void handleSelectSuggestion(s)}
                      className="w-full px-3.5 py-2.5 text-left text-sm text-slate-800 hover:bg-slate-50"
                    >
                      {pred.text.text}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <button
          type="button"
          disabled={searching}
          onClick={() => void handleSearchNearby(activeCategory)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-60"
        >
          {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
          Search places
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-8">
          <div className="h-[520px] w-full">
            <GoogleMap
              defaultCenter={mapCenter}
              defaultZoom={12}
              mapId="DEMO_MAP_ID"
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{width: '100%', height: '100%'}}
            >
              {points.map((pt) => (
                <AdvancedMarker
                  key={pt.id}
                  position={pt.position}
                  onClick={() => setSelectedPoint(pt)}
                >
                  <Pin
                    background={
                      pt.category === 'hotel'
                        ? '#0F172A'
                        : pt.category === 'restaurant'
                          ? '#D97706'
                          : '#1D4ED8'
                    }
                    glyphColor="#FFFFFF"
                    borderColor="#FFFFFF"
                  />
                </AdvancedMarker>
              ))}

              {itineraryStops.map((stop, idx) => (
                <AdvancedMarker
                  key={`stop-${stop.id}`}
                  position={stop.position}
                  onClick={() => setSelectedPoint(stop)}
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-emerald-700 font-mono text-xs font-semibold text-white shadow">
                    {idx + 1}
                  </div>
                </AdvancedMarker>
              ))}

              {selectedPoint && (
                <InfoWindow
                  position={selectedPoint.position}
                  onCloseClick={() => setSelectedPoint(null)}
                >
                  <div className="max-w-[240px] space-y-1 p-1 text-slate-900">
                    <div className="text-sm font-semibold">{selectedPoint.name}</div>
                    {selectedPoint.address && (
                      <div className="text-xs text-slate-600">{selectedPoint.address}</div>
                    )}
                    {selectedPoint.rating !== undefined && (
                      <div className="font-mono text-xs text-slate-700">
                        Rating {selectedPoint.rating.toFixed(1)} ({selectedPoint.ratingCount ?? 0} reviews)
                      </div>
                    )}
                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => addStop(selectedPoint)}
                        className="text-xs font-semibold text-[#1D4ED8] hover:underline"
                      >
                        Add to route
                      </button>
                      {selectedPoint.googleMapsUri && (
                        <a
                          href={selectedPoint.googleMapsUri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-slate-600 hover:underline"
                        >
                          Open in Maps
                        </a>
                      )}
                    </div>
                  </div>
                </InfoWindow>
              )}

              <RoutePolylineController
                origin={originStop}
                destination={destStop}
                waypoints={midStops}
                travelMode={travelMode}
                onSummary={setRouteSummary}
                onError={(msg) => {
                  if (msg) setError(msg);
                }}
              />
            </GoogleMap>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-4">
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Navigation className="h-4 w-4 text-slate-500" />
                Route stops ({itineraryStops.length})
              </h3>
              <select
                aria-label="Travel mode"
                value={travelMode}
                onChange={(e) => setTravelMode(e.target.value as 'DRIVING' | 'WALKING' | 'TRANSIT')}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
              >
                <option value="DRIVING">Driving</option>
                <option value="WALKING">Walking</option>
                <option value="TRANSIT">Transit</option>
              </select>
            </div>

            {itineraryStops.length === 0 ? (
              <p className="mt-2.5 text-xs text-slate-500">
                Search places and click “Add” on two or more locations to plot directions and calculate distance and travel time.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 text-xs">
                {itineraryStops.map((stop, idx) => (
                  <li key={stop.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="truncate">
                      <span className="mr-1.5 font-mono font-semibold text-emerald-700">{idx + 1}.</span>
                      {stop.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeStop(stop.id)}
                      aria-label={`Remove ${stop.name}`}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {routeSummary && (
              <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                <div>
                  <span className="block text-slate-500">Distance</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {routeSummary.distanceKm.toFixed(1)} km
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">Est. journey</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {routeSummary.durationMin} min
                  </span>
                </div>
              </div>
            )}
          </section>

          <section className="max-h-[340px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Results ({points.length})
            </h3>
            {points.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Click “Search places” to load verified nearby attractions, restaurants, or hotels.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100">
                {points.map((pt) => (
                  <li key={pt.id} className="py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPoint(pt);
                          map?.panTo(pt.position);
                          map?.setZoom(15);
                        }}
                        className="text-left text-xs font-semibold text-slate-900 hover:text-[#1D4ED8]"
                      >
                        {pt.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => addStop(pt)}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Plus className="h-3 w-3" />
                        Add
                      </button>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">{pt.address}</p>
                    {pt.rating !== undefined && (
                      <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
                        {pt.rating.toFixed(1)} ★ · {pt.ratingCount ?? 0} reviews
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
