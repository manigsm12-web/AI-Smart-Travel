import React, {useMemo, useState} from 'react';
import {Plus, Trash2, UserPlus, Save} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {formatMoney} from '../lib/data';
import type {AuthUser, GroupExpenseItem, SettlementTransfer} from '../types';

interface GroupSplitViewProps {
  currency: string;
  members: string[];
  onMembersChange: (members: string[]) => void;
  expenses: GroupExpenseItem[];
  onExpensesChange: (expenses: GroupExpenseItem[]) => void;
  user: AuthUser | null;
  onRequireAuth: () => void;
  onSettlementsComputed?: (lines: string[]) => void;
}

export function computeGroupSettlements(
  members: string[],
  expenses: GroupExpenseItem[],
): {
  total: number;
  paid: Record<string, number>;
  owed: Record<string, number>;
  balances: Record<string, number>;
  transfers: SettlementTransfer[];
} {
  const paid: Record<string, number> = {};
  const owed: Record<string, number> = {};
  for (const m of members) {
    paid[m] = 0;
    owed[m] = 0;
  }
  let total = 0;

  for (const exp of expenses) {
    total += exp.amount;
    if (paid[exp.paidBy] === undefined) paid[exp.paidBy] = 0;
    paid[exp.paidBy] += exp.amount;

    const parts = exp.participants.length > 0 ? exp.participants : members;
    if (exp.splitType === 'equal') {
      const share = exp.amount / parts.length;
      for (const p of parts) {
        owed[p] = (owed[p] ?? 0) + share;
      }
    } else if (exp.splitType === 'exact') {
      for (const p of parts) {
        owed[p] = (owed[p] ?? 0) + (exp.customShares[p] ?? 0);
      }
    } else if (exp.splitType === 'percentage') {
      for (const p of parts) {
        const pct = exp.customShares[p] ?? 0;
        owed[p] = (owed[p] ?? 0) + (exp.amount * pct) / 100;
      }
    }
  }

  const balances: Record<string, number> = {};
  const debtors: Array<{name: string; amount: number}> = [];
  const creditors: Array<{name: string; amount: number}> = [];

  for (const m of members) {
    const net = Math.round(((paid[m] ?? 0) - (owed[m] ?? 0)) * 100) / 100;
    balances[m] = net;
    if (net < -0.01) debtors.push({name: m, amount: Math.abs(net)});
    if (net > 0.01) creditors.push({name: m, amount: net});
  }

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const settle = Math.min(debtors[i].amount, creditors[j].amount);
    if (settle > 0.01) {
      transfers.push({
        from: debtors[i].name,
        to: creditors[j].name,
        amount: Math.round(settle * 100) / 100,
      });
    }
    debtors[i].amount -= settle;
    creditors[j].amount -= settle;
    if (debtors[i].amount <= 0.01) i++;
    if (creditors[j].amount <= 0.01) j++;
  }

  return {total, paid, owed, balances, transfers};
}

export function GroupSplitView({
  currency,
  members,
  onMembersChange,
  expenses,
  onExpensesChange,
  user,
  onRequireAuth,
}: GroupSplitViewProps) {
  const [newMember, setNewMember] = useState('');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Food');
  const [paidBy, setPaidBy] = useState(members[0] || '');
  const [participants, setParticipants] = useState<string[]>(members);
  const [splitType, setSplitType] = useState<'equal' | 'exact' | 'percentage'>('equal');
  const [customShares, setCustomShares] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const summary = useMemo(() => computeGroupSettlements(members, expenses), [members, expenses]);

  const applyPreset = (type: 'Solo' | 'Couple' | 'Family' | 'Friends') => {
    const presets: Record<string, string[]> = {
      Solo: ['You'],
      Couple: ['Aarav', 'Meera'],
      Family: ['Parent 1', 'Parent 2', 'Child 1', 'Child 2'],
      Friends: ['Aarav', 'Meera', 'Kabir', 'Diya'],
    };
    const next = presets[type];
    onMembersChange(next);
    setParticipants(next);
    setPaidBy(next[0]);
    onExpensesChange([]);
    setNotice(`Switched member roster to ${type} preset.`);
  };

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMember.trim();
    if (!trimmed || members.includes(trimmed)) return;
    const next = [...members, trimmed];
    onMembersChange(next);
    setParticipants((prev) => [...prev, trimmed]);
    if (!paidBy) setPaidBy(trimmed);
    setNewMember('');
  };

  const handleRemoveMember = (name: string) => {
    if (members.length <= 1) return;
    const next = members.filter((m) => m !== name);
    onMembersChange(next);
    setParticipants((prev) => prev.filter((p) => p !== name));
    if (paidBy === name) setPaidBy(next[0] || '');
  };

  const toggleParticipant = (name: string) => {
    setParticipants((prev) =>
      prev.includes(name) ? prev.filter((p) => p !== name) : [...prev, name],
    );
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const num = Number(amount);
    if (!desc.trim() || !Number.isFinite(num) || num <= 0) {
      setError('Enter a description and positive expense amount.');
      return;
    }
    const activeParts = participants.length > 0 ? participants : members;
    if (splitType === 'exact') {
      const sum = activeParts.reduce((a, p) => a + (customShares[p] ?? 0), 0);
      if (Math.abs(sum - num) > 0.5) {
        setError(`Exact amounts must sum to ${num.toFixed(2)} (currently ${sum.toFixed(2)}).`);
        return;
      }
    }
    if (splitType === 'percentage') {
      const sum = activeParts.reduce((a, p) => a + (customShares[p] ?? 0), 0);
      if (Math.abs(sum - 100) > 0.5) {
        setError(`Percentages must sum to 100% (currently ${sum.toFixed(1)}%).`);
        return;
      }
    }

    const entry: GroupExpenseItem = {
      id: `exp-${Date.now()}`,
      description: desc.trim(),
      amount: num,
      category,
      paidBy: paidBy || members[0],
      participants: activeParts,
      splitType,
      customShares: {...customShares},
      date: new Date().toISOString().slice(0, 10),
    };
    onExpensesChange([entry, ...expenses]);
    setDesc('');
    setAmount('');
    setCustomShares({});
    setNotice('Expense added and settlement recalculated.');
  };

  const handleSaveGroup = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          title: `Group split (${members.length} travellers)`,
          currency,
          tripType: members.length === 1 ? 'Solo' : members.length === 2 ? 'Couple' : 'Friends',
          members,
          expenses,
        }),
      });
      setNotice('Group expense sheet saved to your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save group sheet.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Group expense splitter</h2>
          <p className="mt-1 text-sm text-slate-600">
            Track shared costs with equal, exact, or percentage splits and view simplified settlement transfers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-slate-100 p-1">
            {(['Solo', 'Couple', 'Family', 'Friends'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyPreset(preset)}
                className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-white hover:text-slate-900"
              >
                {preset}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void handleSaveGroup()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E3A8A]"
          >
            <Save className="h-3.5 w-3.5" />
            Save sheet
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {/* Totals & Balances */}
      <section className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <h3 className="text-base font-semibold text-slate-900">Group members</h3>
          <form onSubmit={handleAddMember} className="mt-3 flex gap-2">
            <input
              type="text"
              value={newMember}
              onChange={(e) => setNewMember(e.target.value)}
              placeholder="Add traveller name"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>

          <ul className="mt-4 divide-y divide-slate-100">
            {members.map((m) => {
              const bal = summary.balances[m] ?? 0;
              return (
                <li key={m} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <span className="font-medium text-slate-900">{m}</span>
                    <span className="ml-2 font-mono text-xs text-slate-500 tabular-nums">
                      paid {formatMoney(summary.paid[m] ?? 0, currency)} · share {formatMoney(summary.owed[m] ?? 0, currency)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums ${
                        bal > 0.01 ? 'text-emerald-700' : bal < -0.01 ? 'text-red-700' : 'text-slate-500'
                      }`}
                    >
                      {bal > 0.01 ? `+${formatMoney(bal, currency)}` : bal < -0.01 ? `-${formatMoney(Math.abs(bal), currency)}` : 'Settled'}
                    </span>
                    {members.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m)}
                        aria-label={`Remove ${m}`}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-4">
            <h3 className="text-base font-semibold text-slate-900">Settlement report</h3>
            <span className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
              Total: {formatMoney(summary.total, currency)}
            </span>
          </div>

          {summary.transfers.length === 0 ? (
            <p className="mt-4 text-sm text-slate-600">All members are currently settled up.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {summary.transfers.map((tr, i) => (
                <li key={`${tr.from}-${tr.to}-${i}`} className="flex items-center justify-between py-3 text-sm">
                  <span>
                    <strong className="text-slate-900">{tr.from}</strong> pays{' '}
                    <strong className="text-slate-900">{tr.to}</strong>
                  </span>
                  <span className="font-mono text-sm font-semibold text-[#1D4ED8] tabular-nums">
                    {formatMoney(tr.amount, currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Add Shared Expense */}
      <form onSubmit={handleAddExpense} className="rounded-xl border border-slate-200 bg-white p-6">
        <h3 className="text-base font-semibold text-slate-900">Log a shared expense</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
            <input
              type="text"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="e.g., Dinner at Nishiki Market"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Amount ({currency})</label>
            <input
              type="number"
              min={0.01}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="120"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option>Food</option>
              <option>Transportation</option>
              <option>Accommodation</option>
              <option>Attractions</option>
              <option>Activities</option>
              <option>Shopping</option>
              <option>Other</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Paid by</label>
            <select
              value={paidBy}
              onChange={(e) => setPaidBy(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {members.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Split method</label>
            <select
              value={splitType}
              onChange={(e) => setSplitType(e.target.value as 'equal' | 'exact' | 'percentage')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="equal">Equal split</option>
              <option value="exact">Exact amounts</option>
              <option value="percentage">Percentages (%)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-700">Participants</span>
            <div className="flex flex-wrap gap-2">
              {members.map((m) => {
                const active = participants.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleParticipant(m)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/10 text-[#1D4ED8]'
                        : 'border-slate-300 bg-white text-slate-600'
                    }`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {splitType !== 'equal' && (
          <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
            {participants.map((p) => (
              <div key={p}>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {p} ({splitType === 'percentage' ? '%' : currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={customShares[p] ?? ''}
                  onChange={(e) =>
                    setCustomShares((prev) => ({...prev, [p]: Math.max(0, Number(e.target.value) || 0)}))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm tabular-nums"
                />
              </div>
            ))}
          </div>
        )}

        <button
          type="submit"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E3A8A]"
        >
          <Plus className="h-3.5 w-3.5" />
          Add expense
        </button>
      </form>

      {/* Ledger */}
      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
            <tr>
              <th className="px-4 py-3">Expense</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Paid by</th>
              <th className="px-4 py-3">Split</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {expenses.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-sm text-slate-500">
                  No expenses logged yet. Add a shared expense above.
                </td>
              </tr>
            ) : (
              expenses.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900">{exp.description}</td>
                  <td className="px-4 py-3 text-slate-600">{exp.category}</td>
                  <td className="px-4 py-3 text-slate-700">{exp.paidBy}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {exp.splitType} · {exp.participants.join(', ')}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(exp.amount, currency)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => onExpensesChange(expenses.filter((x) => x.id !== exp.id))}
                      aria-label={`Delete ${exp.description}`}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
