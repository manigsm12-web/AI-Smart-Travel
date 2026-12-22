import React, {useState} from 'react';
import {CheckCircle2, Loader2, Play, ArrowRight, Terminal} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {addDaysIso, CURRENCIES, formatMoney} from '../lib/data';
import type {AiStatus, BudgetCategories, CalendarActivity, TripFormState} from '../types';

interface AgentStep {
  tool: string;
  status: 'done' | 'skipped';
  summary: string;
}

interface AgentPlan {
  headline: string;
  executiveSummary: string;
  weatherStrategy: string;
  corridorNote?: string;
  routeStopsBetween?: Array<{
    name: string;
    approxSegment: string;
    note: string;
  }>;
  budgetAllocation: BudgetCategories;
  calendarEvents: Array<{
    dayOffset: number;
    title: string;
    type: string;
    location: string;
    startTime: string;
    notes: string;
  }>;
  smartTips: string[];
  packingChecklist: string[];
}

interface AgentViewProps {
  tripForm: TripFormState;
  aiStatus: AiStatus | null;
  preferredProvider: 'gemini' | 'ollama';
  onChangeProvider: (provider: 'gemini' | 'ollama') => void;
  onApplyBudget: (categories: BudgetCategories) => void;
  onAddCalendarEvents: (events: CalendarActivity[]) => void;
}

const SAMPLE_GOALS = [
  'Plan a relaxed cultural trip with great local food, smart rail transfers, and a rainy-day indoor backup.',
  'Optimize every dollar for maximum landmarks, affordable central stays, and zero wasted transit time.',
  'Balance scenic outdoor viewpoints with comfortable rest windows and realistic evening dining spots.',
];

export function AgentView({
  tripForm,
  aiStatus,
  preferredProvider,
  onChangeProvider,
  onApplyBudget,
  onAddCalendarEvents,
}: AgentViewProps) {
  const [goal, setGoal] = useState(SAMPLE_GOALS[0]);
  const [targetCurrency, setTargetCurrency] = useState(tripForm.currency === 'INR' ? 'USD' : 'INR');
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [plan, setPlan] = useState<AgentPlan | null>(null);
  const [weatherSummary, setWeatherSummary] = useState<string | null>(null);
  const [fxSummary, setFxSummary] = useState<string | null>(null);
  const [thoughtSummary, setThoughtSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);

  const handleRunAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAppliedNotice(null);
    setRunning(true);
    setSteps([]);
    setPlan(null);
    try {
      const res = await apiFetch<{
        steps: AgentStep[];
        plan: AgentPlan;
        weatherSummary: string;
        fxSummary: string;
        thoughtSummary?: string;
      }>('/api/ai/agent', {
        method: 'POST',
        body: JSON.stringify({
          goal,
          origin: tripForm.origin,
          destination: tripForm.destination || 'Kyoto',
          departureDate: tripForm.departureDate,
          days: tripForm.days,
          travellers: tripForm.travellers,
          budget: tripForm.budget,
          currency: tripForm.currency,
          targetCurrency,
          category: tripForm.category,
          preferredProvider,
        }),
      });
      setSteps(res.steps);
      setPlan(res.plan);
      setWeatherSummary(res.weatherSummary);
      setFxSummary(res.fxSummary);
      setThoughtSummary(res.thoughtSummary ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Agent execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleApplyAll = () => {
    if (!plan) return;
    onApplyBudget(plan.budgetAllocation);
    const validTypes: Array<CalendarActivity['type']> = [
      'activity',
      'check-in',
      'check-out',
      'reminder',
      'transit',
    ];
    const events: CalendarActivity[] = plan.calendarEvents.map((ev, idx) => {
      const normalizedType = validTypes.includes(ev.type as CalendarActivity['type'])
        ? (ev.type as CalendarActivity['type'])
        : 'activity';
      return {
        id: `agent-${Date.now()}-${idx}`,
        title: ev.title,
        date: addDaysIso(tripForm.departureDate, Math.max(0, ev.dayOffset)),
        startTime: ev.startTime || '09:00',
        type: normalizedType,
        location: ev.location || tripForm.destination,
        notes: ev.notes,
      };
    });
    onAddCalendarEvents(events);
    setAppliedNotice(
      `Applied budget allocation and added ${events.length} scheduled events to your Travel Calendar.`,
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Autonomous AI Travel Agent</h2>
          <p className="mt-1 text-sm text-slate-600">
            Executes live weather checks, live currency conversion, and free-tier AI reasoning to assemble a ready-to-apply workspace plan.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => onChangeProvider('gemini')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
              preferredProvider === 'gemini' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Gemini (Free Tier)
          </button>
          <button
            type="button"
            onClick={() => onChangeProvider('ollama')}
            disabled={!aiStatus?.ollamaConfigured}
            title={
              aiStatus?.ollamaConfigured
                ? `Use Ollama (${aiStatus.ollamaModel})`
                : 'Set OLLAMA_BASE_URL in server environment to enable'
            }
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
              preferredProvider === 'ollama' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Ollama API {aiStatus?.ollamaConfigured ? `(${aiStatus.ollamaModel})` : '(Local optional)'}
          </button>
        </div>
      </div>

      <form onSubmit={handleRunAgent} className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <label className="mb-1.5 block text-xs font-medium text-slate-700" htmlFor="agent-goal">
              Describe what you want the travel agent to execute
            </label>
            <textarea
              id="agent-goal"
              rows={3}
              required
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              {SAMPLE_GOALS.map((sample, i) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setGoal(sample)}
                  className="text-left text-xs text-[#1D4ED8] hover:underline"
                >
                  Preset {i + 1}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 lg:col-span-4">
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <div className="font-medium text-slate-900">Active trip context</div>
              <p className="mt-1">
                {tripForm.destination || 'Kyoto'} · {tripForm.days} days · {tripForm.travellers}{' '}
                {tripForm.category} ·{' '}
                <span className="font-mono tabular-nums">{formatMoney(tripForm.budget, tripForm.currency)}</span>
              </p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Convert budget reference to</label>
              <select
                value={targetCurrency}
                onChange={(e) => setTargetCurrency(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={running}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              {running ? 'Running live tools...' : 'Run AI Travel Agent'}
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {appliedNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {appliedNotice}
        </div>
      )}

      {/* Tool execution log */}
      {steps.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Agent tool trace</h3>
          <ul className="mt-3 divide-y divide-slate-100">
            {steps.map((step, i) => (
              <li key={`${step.tool}-${i}`} className="flex items-start gap-3 py-2.5 text-sm">
                <CheckCircle2
                  className={`mt-0.5 h-4 w-4 shrink-0 ${step.status === 'done' ? 'text-emerald-600' : 'text-amber-500'}`}
                />
                <div>
                  <span className="font-medium text-slate-900">{step.tool}</span>
                  <p className="text-xs text-slate-600">{step.summary}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Synthesized plan */}
      {plan && (
        <section className="space-y-6 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-xl font-semibold text-slate-900">{plan.headline}</h3>
              <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-600">{plan.executiveSummary}</p>
            </div>
            <button
              type="button"
              onClick={handleApplyAll}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Apply to Budget & Calendar
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-4">
              <h4 className="text-xs font-semibold text-slate-900">Live weather strategy</h4>
              <p className="mt-1 text-xs text-slate-500">{weatherSummary}</p>
              <p className="mt-2 text-sm text-slate-700">{plan.weatherStrategy}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-4">
              <h4 className="text-xs font-semibold text-slate-900">Currency & budget check</h4>
              <p className="mt-1 font-mono text-xs text-slate-600 tabular-nums">{fxSummary}</p>
              <p className="mt-2 text-xs text-slate-600">
                Total allocated:{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatMoney(
                    Object.values(plan.budgetAllocation).reduce((a, b) => a + b, 0),
                    tripForm.currency,
                  )}
                </span>{' '}
                (planning estimate)
              </p>
            </div>
          </div>

          {plan.routeStopsBetween && plan.routeStopsBetween.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <h4 className="text-sm font-semibold text-slate-900">
                Places between {tripForm.origin.trim() || 'your start'} and {tripForm.destination || 'Kyoto'}
              </h4>
              {plan.corridorNote && <p className="mt-1 text-xs text-slate-600">{plan.corridorNote}</p>}
              <ul className="mt-3 divide-y divide-slate-200/70 text-sm">
                {plan.routeStopsBetween.map((stop, idx) => (
                  <li key={`${stop.name}-${idx}`} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                    <div>
                      <span className="font-medium text-slate-900">{stop.name}</span>
                      <span className="ml-2 text-xs text-slate-600">{stop.note}</span>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-slate-500">{stop.approxSegment}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h4 className="text-sm font-semibold text-slate-900">Proposed calendar events</h4>
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {plan.calendarEvents.map((ev, i) => (
                  <li key={`${ev.title}-${i}`} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">{ev.title}</span>
                      <span className="font-mono text-xs text-slate-500">
                        Day {ev.dayOffset + 1} · {ev.startTime}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {ev.type} · {ev.notes}
                    </p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">Smart execution tips</h4>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-slate-600">
                  {plan.smartTips.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="text-sm font-semibold text-slate-900">Packing checklist</h4>
                <p className="mt-1.5 text-sm text-slate-600">{plan.packingChecklist.join(' · ')}</p>
              </div>
            </div>
          </div>

          {thoughtSummary && (
            <details className="border-t border-slate-100 pt-3 text-xs text-slate-600">
              <summary className="cursor-pointer font-medium text-slate-800">Agent reasoning trace</summary>
              <p className="mt-2 whitespace-pre-wrap leading-relaxed">{thoughtSummary}</p>
            </details>
          )}
        </section>
      )}

      {/* Honest Ollama self-hosting note */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-xs text-slate-600">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <Terminal className="h-4 w-4" />
          Using a self-hosted Ollama API
        </div>
        <p className="mt-1.5 leading-relaxed">
          In this hosted preview, AI Smart Travel runs on free-tier Gemini (<span className="font-mono">gemini-helium</span>), live Open-Meteo weather, and live <span className="font-mono">open.er-api.com</span> exchange rates—no paid key required. When running this app locally alongside Ollama, set{' '}
          <span className="font-mono">AI_PROVIDER=ollama</span>, <span className="font-mono">OLLAMA_BASE_URL=http://localhost:11434</span>, and <span className="font-mono">OLLAMA_MODEL=llama3.2</span> in your server <span className="font-mono">.env</span> file to route the Agent, Planner, and Chatbot directly to your local Ollama instance.
        </p>
      </div>
    </div>
  );
}
