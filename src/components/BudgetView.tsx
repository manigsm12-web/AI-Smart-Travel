import React, {useEffect, useState} from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import {RefreshCw, Save} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {BUDGET_LABELS, CURRENCIES, formatMoney} from '../lib/data';
import type {AuthUser, BudgetCategories, TripFormState} from '../types';

interface BudgetViewProps {
  tripForm: TripFormState;
  onUpdateTrip: (patch: Partial<TripFormState>) => void;
  budget: BudgetCategories;
  onBudgetChange: (next: BudgetCategories) => void;
  user: AuthUser | null;
  onRequireAuth: () => void;
}

export function BudgetView({
  tripForm,
  onUpdateTrip,
  budget,
  onBudgetChange,
  user,
  onRequireAuth,
}: BudgetViewProps) {
  const [rates, setRates] = useState<Record<string, number> | null>(null);
  const [rateUpdatedAt, setRateUpdatedAt] = useState<string | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);
  const [loadingRates, setLoadingRates] = useState(false);
  const [convertTo, setConvertTo] = useState(tripForm.currency === 'INR' ? 'USD' : 'INR');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const fetchRates = async (base: string) => {
    setLoadingRates(true);
    setRateError(null);
    try {
      const res = await apiFetch<{rates: Record<string, number>; updatedAt: string}>(
        `/api/currency/rates?base=${encodeURIComponent(base)}`,
      );
      setRates(res.rates);
      setRateUpdatedAt(res.updatedAt);
    } catch (err) {
      setRateError(err instanceof Error ? err.message : 'Unable to fetch exchange rates.');
    } finally {
      setLoadingRates(false);
    }
  };

  useEffect(() => {
    void fetchRates(tripForm.currency);
  }, [tripForm.currency]);

  const totalEstimated = Object.values(budget).reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
  const perPerson = tripForm.travellers > 0 ? totalEstimated / tripForm.travellers : totalEstimated;
  const perDay = tripForm.days > 0 ? totalEstimated / tripForm.days : totalEstimated;
  const remaining = tripForm.budget - totalEstimated;
  const fxFactor = rates?.[convertTo] ?? null;

  const chartData = BUDGET_LABELS.map((item) => ({
    name: item.label,
    value: budget[item.key],
    color: item.color,
  })).filter((d) => d.value > 0);

  const comparisonData = [
    {label: 'Available', amount: tripForm.budget},
    {label: 'Estimated', amount: totalEstimated},
  ];

  const handleSaveSnapshot = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setSaveMessage(null);
    try {
      await apiFetch('/api/budgets', {
        method: 'POST',
        body: JSON.stringify({
          title: `${tripForm.destination || 'Trip'} budget (${tripForm.days}d)`,
          destination: tripForm.destination || 'Open',
          currency: tripForm.currency,
          travellers: tripForm.travellers,
          days: tripForm.days,
          availableBudget: tripForm.budget,
          categories: budget,
        }),
      });
      setSaveMessage('Budget calculation saved to your profile.');
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Failed to save budget.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Smart budget calculator</h2>
          <p className="mt-1 text-sm text-slate-600">
            Adjust all 8 expense categories, compare against your available budget, and convert live using current exchange rates.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Working currency"
            value={tripForm.currency}
            onChange={(e) => onUpdateTrip({currency: e.target.value})}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleSaveSnapshot()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E3A8A]"
          >
            <Save className="h-3.5 w-3.5" />
            Save budget
          </button>
        </div>
      </div>

      {saveMessage && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
          {saveMessage}
        </div>
      )}

      {/* Key Metrics */}
      <section className="grid divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="p-5">
          <span className="text-xs text-slate-500">Total estimated expenses</span>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMoney(totalEstimated, tripForm.currency)}
          </div>
          {fxFactor && (
            <span className="mt-1 block font-mono text-xs text-slate-500 tabular-nums">
              ≈ {formatMoney(totalEstimated * fxFactor, convertTo)}
            </span>
          )}
        </div>
        <div className="p-5">
          <span className="text-xs text-slate-500">Per person ({tripForm.travellers})</span>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMoney(perPerson, tripForm.currency)}
          </div>
        </div>
        <div className="p-5">
          <span className="text-xs text-slate-500">Daily average ({tripForm.days} days)</span>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMoney(perDay, tripForm.currency)}
          </div>
        </div>
        <div className="p-5">
          <span className="text-xs text-slate-500">Remaining balance</span>
          <div
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              remaining >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {remaining >= 0 ? '' : '−'}
            {formatMoney(Math.abs(remaining), tripForm.currency)}
          </div>
          <span className="mt-1 block text-xs text-slate-500">
            {remaining >= 0 ? 'Within available budget' : 'Over available budget'}
          </span>
        </div>
      </section>

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Editable Categories */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">Expense categories</h3>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <label htmlFor="budget-target">Available:</label>
              <input
                id="budget-target"
                type="number"
                min={0}
                value={tripForm.budget}
                onChange={(e) => onUpdateTrip({budget: Math.max(0, Number(e.target.value) || 0)})}
                className="w-28 rounded-md border border-slate-300 px-2 py-1 font-mono text-xs text-slate-900 tabular-nums"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {BUDGET_LABELS.map((item) => {
              const value = budget[item.key];
              const pct = totalEstimated > 0 ? Math.round((value / totalEstimated) * 100) : 0;
              return (
                <div key={item.key} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{backgroundColor: item.color}}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    <span className="ml-4.5 font-mono text-[11px] text-slate-500 tabular-nums">{pct}% of total</span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    aria-label={item.label}
                    value={value}
                    onChange={(e) =>
                      onBudgetChange({
                        ...budget,
                        [item.key]: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              );
            })}
          </div>
        </section>

        {/* Charts & Live Currency Converter */}
        <div className="space-y-6 lg:col-span-7">
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-base font-semibold text-slate-900">Expense breakdown</h3>
            <div className="mt-4 grid items-center gap-6 md:grid-cols-2">
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={chartData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={56}
                      outerRadius={90}
                      paddingAngle={2}
                    >
                      {chartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: unknown) => formatMoney(Number(val), tripForm.currency)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonData} margin={{top: 8, right: 12, left: 0, bottom: 8}}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{fontSize: 12, fill: '#475569'}} />
                    <YAxis tick={{fontSize: 11, fill: '#64748B'}} />
                    <Tooltip formatter={(val: unknown) => formatMoney(Number(val), tripForm.currency)} />
                    <Bar dataKey="amount" fill="#1D4ED8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">Live currency conversion</h3>
              <button
                type="button"
                onClick={() => void fetchRates(tripForm.currency)}
                disabled={loadingRates}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8] hover:underline"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingRates ? 'animate-spin' : ''}`} />
                Refresh rates
              </button>
            </div>
            {rateError ? (
              <p className="mt-3 text-xs text-red-700">{rateError}</p>
            ) : (
              <>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <span className="text-sm text-slate-600">Convert {tripForm.currency} total to</span>
                  <select
                    value={convertTo}
                    onChange={(e) => setConvertTo(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                {fxFactor && (
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-lg bg-slate-50 p-3">
                      <span className="block text-[11px] text-slate-500">Live rate</span>
                      <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        1 {tripForm.currency} = {fxFactor.toFixed(4)} {convertTo}
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <span className="block text-[11px] text-slate-500">Converted total</span>
                      <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {formatMoney(totalEstimated * fxFactor, convertTo)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <span className="block text-[11px] text-slate-500">Per person</span>
                      <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {formatMoney(perPerson * fxFactor, convertTo)}
                      </span>
                    </div>
                  </div>
                )}
                {rateUpdatedAt && (
                  <p className="mt-3 text-[11px] text-slate-500">
                    Source: open.er-api.com · Updated {new Date(rateUpdatedAt).toLocaleTimeString()}
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
