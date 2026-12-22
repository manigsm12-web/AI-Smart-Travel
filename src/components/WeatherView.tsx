import React, {useEffect, useState} from 'react';
import {Search, Wind, Droplets, CloudRain, AlertTriangle, Loader2} from 'lucide-react';
import {apiFetch} from '../lib/api';
import type {WeatherResponse} from '../types';

interface WeatherViewProps {
  defaultLocation: string;
}

export function WeatherView({defaultLocation}: WeatherViewProps) {
  const [query, setQuery] = useState(defaultLocation || 'Kyoto');
  const [weather, setWeather] = useState<WeatherResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWeather = async (target: string) => {
    const trimmed = target.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<WeatherResponse>(
        `/api/weather?location=${encodeURIComponent(trimmed)}`,
      );
      setWeather(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load weather forecast.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWeather(defaultLocation || 'Kyoto');
  }, [defaultLocation]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Live weather forecast</h2>
          <p className="mt-1 text-sm text-slate-600">
            Real-time meteorological conditions, multi-day outlook, and weather-aware activity recommendations.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadWeather(query);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search destination city"
            className="w-56 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Check
          </button>
        </form>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading && !weather && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
          Loading live weather data...
        </div>
      )}

      {weather && (
        <div className="space-y-6">
          {weather.alerts.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4" />
                Travel weather alert
              </div>
              <ul className="mt-1 list-disc pl-5 text-xs">
                {weather.alerts.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
              <p className="text-xs text-slate-500">
                {weather.location} <span aria-hidden="true">·</span> {weather.source}
              </p>
              <div className="mt-3 flex items-baseline gap-3">
                <span className="font-mono text-5xl font-semibold text-slate-900 tabular-nums">
                  {weather.current.temperatureC}°C
                </span>
                <span className="text-base capitalize text-slate-600">{weather.current.condition}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Feels like <span className="font-mono tabular-nums">{weather.current.feelsLikeC}°C</span>
              </p>

              <div className="mt-6 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4 text-xs">
                <div>
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Droplets className="h-3.5 w-3.5" />
                    Humidity
                  </span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {weather.current.humidity}%
                  </div>
                </div>
                <div>
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Wind className="h-3.5 w-3.5" />
                    Wind
                  </span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {weather.current.windKmh} km/h
                  </div>
                </div>
                <div>
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <CloudRain className="h-3.5 w-3.5" />
                    Rain chance
                  </span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {weather.current.rainProbability}%
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
              <h3 className="text-base font-semibold text-slate-900">Activity guidance</h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-700">
                {weather.recommendations.map((rec) => (
                  <li key={rec} className="rounded-lg bg-slate-50 px-3.5 py-2.5">
                    {rec}
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-base font-semibold text-slate-900">Multi-day forecast</h3>
            <div className="mt-4 divide-y divide-slate-100">
              {weather.daily.map((day) => (
                <div key={day.date} className="grid grid-cols-4 items-center gap-4 py-3 text-sm">
                  <span className="font-mono text-xs text-slate-700">{day.date}</span>
                  <span className="capitalize text-slate-800">{day.condition}</span>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    Rain {day.rainProbability}%
                  </span>
                  <span className="text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {day.tempMin}° / {day.tempMax}°C
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
