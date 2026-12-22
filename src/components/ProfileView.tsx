import React, {useEffect, useState} from 'react';
import {Trash2, LogOut, Bookmark, Calendar, Wallet} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {CURRENCIES, formatMoney} from '../lib/data';
import type {
  AuthUser,
  SavedBudgetItem,
  SavedDestinationItem,
  SavedTripItem,
  TripFormState,
  UserPreferences,
} from '../types';

interface ProfileViewProps {
  user: AuthUser | null;
  onRequireAuth: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
  onLoadTrip: (trip: Partial<TripFormState>) => void;
}

export function ProfileView({
  user,
  onRequireAuth,
  onUserUpdated,
  onLogout,
  onLoadTrip,
}: ProfileViewProps) {
  const [name, setName] = useState(user?.name ?? '');
  const [prefs, setPrefs] = useState<UserPreferences>(
    user?.preferences ?? {
      homeCurrency: 'USD',
      transportPreference: 'Flight + Rail',
      accommodationPreference: 'Boutique Hotel',
      foodPreference: 'Local & Vegetarian Options',
      travelStyle: 'Balanced',
    },
  );
  const [savedDestinations, setSavedDestinations] = useState<SavedDestinationItem[]>([]);
  const [savedTrips, setSavedTrips] = useState<SavedTripItem[]>([]);
  const [savedBudgets, setSavedBudgets] = useState<SavedBudgetItem[]>([]);
  const [newDestName, setNewDestName] = useState('');
  const [newDestCountry, setNewDestCountry] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyPromptOpen, setVerifyPromptOpen] = useState(false);
  const [verifyPreview, setVerifyPreview] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setPrefs(user.preferences);
    let active = true;
    setLoading(true);
    Promise.all([
      apiFetch<{destinations: SavedDestinationItem[]}>('/api/saved-destinations'),
      apiFetch<{trips: SavedTripItem[]}>('/api/trips'),
      apiFetch<{budgets: SavedBudgetItem[]}>('/api/budgets'),
    ])
      .then(([d, t, b]) => {
        if (!active) return;
        setSavedDestinations(d.destinations);
        setSavedTrips(t.trips);
        setSavedBudgets(b.budgets);
      })
      .catch((err) => {
        console.error('Failed to load profile records:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  if (!user) {
    return (
      <section className="mx-auto max-w-3xl py-16 text-center">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Your Traveller Profile</h2>
        <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
          Sign in or create an account to save destination shortlists, previous trips, travel preferences, and budget calculations across sessions.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-6 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E3A8A]"
        >
          Sign in or register
        </button>
      </section>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    try {
      const res = await apiFetch<{user: AuthUser}>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({name, preferences: prefs}),
      });
      onUserUpdated(res.user);
      setStatusMsg('Profile and travel preferences saved.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not update profile.');
    }
  };

  const handleAddDestination = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDestName.trim()) return;
    try {
      const res = await apiFetch<{destination: SavedDestinationItem}>('/api/saved-destinations', {
        method: 'POST',
        body: JSON.stringify({
          name: newDestName.trim(),
          country: newDestCountry.trim(),
          notes: '',
          category: prefs.travelStyle,
        }),
      });
      setSavedDestinations((prev) => [res.destination, ...prev]);
      setNewDestName('');
      setNewDestCountry('');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to save destination.');
    }
  };

  const handleDeleteDestination = async (id: string) => {
    await apiFetch(`/api/saved-destinations/${id}`, {method: 'DELETE'});
    setSavedDestinations((prev) => prev.filter((d) => d.id !== id));
  };

  const handleDeleteTrip = async (id: string) => {
    await apiFetch(`/api/trips/${id}`, {method: 'DELETE'});
    setSavedTrips((prev) => prev.filter((t) => t.id !== id));
  };

  const handleDeleteBudget = async (id: string) => {
    await apiFetch(`/api/budgets/${id}`, {method: 'DELETE'});
    setSavedBudgets((prev) => prev.filter((b) => b.id !== id));
  };

  const handleSendVerification = async () => {
    setVerifyBusy(true);
    setStatusMsg(null);
    setVerifyPreview(null);
    try {
      const res = await apiFetch<{
        message: string;
        verificationCodePreview?: string;
        alreadyVerified?: boolean;
      }>('/api/auth/send-verification', {
        method: 'POST',
        body: JSON.stringify({email: user.email}),
      });
      setStatusMsg(res.message);
      if (res.verificationCodePreview) setVerifyPreview(res.verificationCodePreview);
      if (!res.alreadyVerified) setVerifyPromptOpen(true);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to send verification code.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleConfirmVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyBusy(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{user: AuthUser; message: string}>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({email: user.email, code: verifyCode.trim()}),
      });
      onUserUpdated(res.user);
      setVerifyPromptOpen(false);
      setVerifyPreview(null);
      setVerifyCode('');
      setStatusMsg(res.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setVerifyBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">{user.name}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {user.email} <span aria-hidden="true">·</span>{' '}
            <span className={user.emailVerified ? 'text-emerald-700' : 'text-amber-700'}>
              {user.emailVerified ? 'Email verified' : 'Email unverified'}
            </span>{' '}
            <span aria-hidden="true">·</span> Home currency {prefs.homeCurrency}
            {user.role === 'admin' && (
              <>
                {' '}
                <span aria-hidden="true">·</span> Admin
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!user.emailVerified && (
            <button
              type="button"
              disabled={verifyBusy}
              onClick={() => void handleSendVerification()}
              className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              Verify email
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
          <p>{statusMsg}</p>
          {verifyPreview && (
            <p className="mt-1.5 font-mono text-sm font-bold tracking-[0.2em] text-slate-900">
              Preview code: {verifyPreview}
            </p>
          )}
        </div>
      )}

      {verifyPromptOpen && !user.emailVerified && (
        <form onSubmit={handleConfirmVerification} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <input
            type="text"
            maxLength={6}
            required
            value={verifyCode}
            onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))}
            placeholder="Enter 6-digit code"
            className="w-48 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tracking-widest"
          />
          <button
            type="submit"
            disabled={verifyBusy}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            Confirm code
          </button>
        </form>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        <form onSubmit={handleSaveProfile} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <h3 className="text-base font-semibold text-slate-900">Personal travel preferences</h3>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Display name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Home currency</label>
              <select
                value={prefs.homeCurrency}
                onChange={(e) => setPrefs((p) => ({...p, homeCurrency: e.target.value}))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Travel pace</label>
              <select
                value={prefs.travelStyle}
                onChange={(e) => setPrefs((p) => ({...p, travelStyle: e.target.value}))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="Relaxed">Relaxed</option>
                <option value="Balanced">Balanced</option>
                <option value="Fast-paced">Fast-paced</option>
                <option value="Luxury">Luxury</option>
                <option value="Budget-focused">Budget-focused</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Transport preference</label>
            <input
              type="text"
              value={prefs.transportPreference}
              onChange={(e) => setPrefs((p) => ({...p, transportPreference: e.target.value}))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Accommodation preference</label>
            <input
              type="text"
              value={prefs.accommodationPreference}
              onChange={(e) => setPrefs((p) => ({...p, accommodationPreference: e.target.value}))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Food preference</label>
            <input
              type="text"
              value={prefs.foodPreference}
              onChange={(e) => setPrefs((p) => ({...p, foodPreference: e.target.value}))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E3A8A]"
          >
            Save preferences
          </button>
        </form>

        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between gap-4">
              <h3 className="inline-flex items-center gap-2 text-base font-semibold text-slate-900">
                <Bookmark className="h-4 w-4 text-slate-500" />
                Saved destinations
              </h3>
              <span className="font-mono text-xs text-slate-500 tabular-nums">{savedDestinations.length}</span>
            </div>
            <form onSubmit={handleAddDestination} className="mt-4 flex flex-wrap gap-2">
              <input
                type="text"
                value={newDestName}
                onChange={(e) => setNewDestName(e.target.value)}
                placeholder="Destination city"
                className="min-w-[160px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={newDestCountry}
                onChange={(e) => setNewDestCountry(e.target.value)}
                placeholder="Country"
                className="w-36 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg border border-slate-300 bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Save
              </button>
            </form>
            {loading ? (
              <p className="mt-4 text-sm text-slate-500">Loading saved items...</p>
            ) : savedDestinations.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">No saved destinations yet. Add places above or save from AI recommendations.</p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {savedDestinations.map((d) => (
                  <li key={d.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <span className="font-medium text-slate-900">{d.name}</span>
                      {d.country && <span className="text-slate-500"> · {d.country}</span>}
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onLoadTrip({destination: d.name})}
                        className="text-xs font-medium text-[#1D4ED8] hover:underline"
                      >
                        Plan trip
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteDestination(d.id)}
                        aria-label={`Remove ${d.name}`}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="inline-flex items-center gap-2 text-base font-semibold text-slate-900">
              <Calendar className="h-4 w-4 text-slate-500" />
              Trips & travel history
            </h3>
            {savedTrips.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No saved trips yet. Save a plan from the Trip Planner tab.</p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {savedTrips.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div>
                      <div className="font-medium text-slate-900">{t.title}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {t.origin} to {t.destination} · {t.days} days · {t.travellers} traveller(s) ·{' '}
                        <span className="font-mono tabular-nums">{formatMoney(t.budget, t.currency)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          onLoadTrip({
                            origin: t.origin,
                            destination: t.destination,
                            departureDate: t.departureDate,
                            returnDate: t.returnDate,
                            travellers: t.travellers,
                            days: t.days,
                            budget: t.budget,
                            currency: t.currency,
                            transport: t.transport,
                            accommodation: t.accommodation,
                            food: t.food,
                          })
                        }
                        className="text-xs font-medium text-[#1D4ED8] hover:underline"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteTrip(t.id)}
                        aria-label={`Delete ${t.title}`}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="inline-flex items-center gap-2 text-base font-semibold text-slate-900">
              <Wallet className="h-4 w-4 text-slate-500" />
              Saved budget snapshots
            </h3>
            {savedBudgets.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No saved budget snapshots yet.</p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {savedBudgets.map((b) => {
                  const total = Object.values(b.categories).reduce((acc, v) => acc + v, 0);
                  return (
                    <li key={b.id} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <span className="font-medium text-slate-900">{b.title}</span>
                        <span className="ml-2 font-mono text-xs text-slate-500 tabular-nums">
                          {formatMoney(total, b.currency)} / {formatMoney(b.availableBudget, b.currency)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBudget(b.id)}
                        aria-label={`Delete ${b.title}`}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
