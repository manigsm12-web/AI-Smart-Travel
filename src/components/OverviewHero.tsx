import React from 'react';
import {ArrowRight} from 'lucide-react';
import {CURRENCIES, HERO_IMAGE} from '../lib/data';
import type {TravelCategory, TripFormState, WorkspaceTab} from '../types';

interface OverviewHeroProps {
  tripForm: TripFormState;
  onUpdateTrip: (patch: Partial<TripFormState>) => void;
  onNavigate: (tab: WorkspaceTab) => void;
}

const CATEGORIES: TravelCategory[] = ['Solo', 'Couple', 'Family', 'Friends', 'Business'];

export function OverviewHero({
  tripForm,
  onUpdateTrip,
  onNavigate,
}: OverviewHeroProps) {
  return (
    <div className="space-y-12">
      {/* Split Hero with editorial photography */}
      <section className="grid items-stretch gap-8 lg:grid-cols-12">
        <div className="flex flex-col justify-between lg:col-span-6 lg:py-2">
          <div>
            <p className="text-xs font-medium text-slate-500">
              AI itineraries · Live maps & weather · Budget & group split
            </p>
            <h1 className="mt-4 text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-[-0.03em] text-slate-900">
              Plan every mile, cost, and day in one calm workspace.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">
              Combine AI destination recommendations, an autonomous trip agent, live Google Maps routes, editable expense budgets, group settlements, and weather-aware schedules without switching tabs.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onNavigate('planner');
            }}
            className="mt-8 rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="hero-origin">
                  Starting from
                </label>
                <input
                  id="hero-origin"
                  type="text"
                  value={tripForm.origin}
                  onChange={(e) => onUpdateTrip({origin: e.target.value})}
                  placeholder="City or airport"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="hero-dest">
                  Destination
                </label>
                <input
                  id="hero-dest"
                  type="text"
                  value={tripForm.destination}
                  onChange={(e) => onUpdateTrip({destination: e.target.value})}
                  placeholder="Kyoto, Zurich, Goa..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="hero-budget">
                  Total budget
                </label>
                <div className="flex gap-2">
                  <select
                    aria-label="Currency"
                    value={tripForm.currency}
                    onChange={(e) => onUpdateTrip({currency: e.target.value})}
                    className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-medium text-slate-900"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    id="hero-budget"
                    type="number"
                    min={100}
                    value={tripForm.budget}
                    onChange={(e) => onUpdateTrip({budget: Math.max(0, Number(e.target.value) || 0)})}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="hero-category">
                  Traveller type
                </label>
                <select
                  id="hero-category"
                  value={tripForm.category}
                  onChange={(e) => onUpdateTrip({category: e.target.value as TravelCategory})}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E3A8A]"
              >
                Build trip plan
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('agent')}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                Launch AI Agent
              </button>
            </div>
          </form>
        </div>

        <div className="relative min-h-[320px] overflow-hidden rounded-xl border border-slate-200 bg-slate-900 lg:col-span-6">
          <img
            src={HERO_IMAGE}
            alt="Historic cedar street in Kyoto at sunrise with mountain mist"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
            <p className="text-xs font-medium text-white/80">Featured starting plan</p>
            <p className="mt-1 text-xl font-semibold tracking-tight">Kyoto, Japan</p>
            <p className="mt-1 text-sm text-white/85">
              5-day slow cultural route · Morning temples, rail links, and regional dining
            </p>
          </div>
        </div>
      </section>

      {/* Capability Strip (Full-Width 4-Column Row) */}
      <section className="grid divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white md:grid-cols-4 md:divide-x md:divide-y-0">
        {[
          {
            title: 'AI Planner & Agent',
            detail: 'Free-tier Gemini reasoning & optional Ollama API with live weather and FX tool steps.',
            action: () => onNavigate('agent'),
            cta: 'Open AI Agent',
          },
          {
            title: 'Budget & Currency',
            detail: '8 editable cost categories, visual charts, and live exchange rates across 11 currencies.',
            action: () => onNavigate('budget'),
            cta: 'Open Calculator',
          },
          {
            title: 'Maps & Hotels',
            detail: 'Interactive Google Maps routes, nearby attractions, and real hotel comparisons.',
            action: () => onNavigate('map'),
            cta: 'Explore Map',
          },
          {
            title: 'Calendar & Reports',
            detail: 'FullCalendar schedule, .ics export for Google Calendar, and instant PDF/email reports.',
            action: () => onNavigate('calendar'),
            cta: 'View Calendar',
          },
        ].map((item) => (
          <div key={item.title} className="flex flex-col justify-between p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{item.title}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.detail}</p>
            </div>
            <button
              type="button"
              onClick={item.action}
              className="mt-4 inline-flex w-fit items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
            >
              {item.cta}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}
