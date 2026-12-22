import React, {useCallback, useEffect, useState} from 'react';
import {ShieldCheck, RefreshCw, Trash2, CheckCircle2, XCircle, Download, Loader2} from 'lucide-react';
import {apiFetch, getAuthToken} from '../lib/api';
import {formatMoney} from '../lib/data';
import type {AdminOverviewResponse, AuthUser} from '../types';

interface AdminViewProps {
  user: AuthUser | null;
  onOpenAdminLogin: () => void;
}

export function AdminView({user, onOpenAdminLogin}: AdminViewProps) {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AdminOverviewResponse>('/api/admin/overview');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin' && user.emailVerified) {
      void loadOverview();
    }
  }, [user, loadOverview]);

  if (!user || user.role !== 'admin' || !user.emailVerified) {
    return (
      <section className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-8 text-center">
        <ShieldCheck className="mx-auto h-8 w-8 text-slate-400" />
        <h2 className="mt-3 text-xl font-semibold tracking-tight text-slate-900">Admin Console</h2>
        <p className="mt-2 text-sm text-slate-600">
          This area is restricted to the verified Admin Gmail account only. Sign in with your Admin Gmail and complete the 6-digit email verification step to continue.
        </p>
        <button
          type="button"
          onClick={onOpenAdminLogin}
          className="mt-5 rounded-lg bg-[#0F172A] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E293B]"
        >
          Open Admin Login
        </button>
      </section>
    );
  }

  const handleToggleVerify = async (targetUserId: string, verified: boolean) => {
    setNotice(null);
    setError(null);
    try {
      await apiFetch(`/api/admin/users/${targetUserId}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({verified}),
      });
      setNotice(verified ? 'User email marked verified.' : 'User email marked unverified.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update verification status.');
    }
  };

  const handleDeleteUser = async (targetUserId: string, email: string) => {
    setNotice(null);
    setError(null);
    try {
      await apiFetch(`/api/admin/users/${targetUserId}`, {method: 'DELETE'});
      setNotice(`Removed user account ${email}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete user.');
    }
  };

  const handleDeleteTrip = async (tripId: string, title: string) => {
    setNotice(null);
    setError(null);
    try {
      await apiFetch(`/api/admin/trips/${tripId}`, {method: 'DELETE'});
      setNotice(`Deleted saved trip "${title}".`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete trip.');
    }
  };

  const handleDownloadZip = async () => {
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const token = getAuthToken();
      const response = await fetch('/api/admin/export-source', {
        headers: token ? {Authorization: `Bearer ${token}`} : {},
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        let msg = `Export failed (${response.status})`;
        try {
          const parsed = JSON.parse(text) as {error?: string};
          if (parsed.error) msg = parsed.error;
        } catch {
          // keep fallback
        }
        throw new Error(msg);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ai-smart-travel-source.zip';
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Downloaded ai-smart-travel-source.zip with all project source files (secrets and runtime data excluded).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export project archive.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Admin Console</h2>
          <p className="mt-1 text-sm text-slate-600">
            Verified Admin Gmail: <span className="font-mono font-medium text-slate-900">{user.email}</span>{' '}
            {data && (
              <>
                <span aria-hidden="true">·</span>{' '}
                {data.adminSource === 'env' ? 'Locked via ADMIN_EMAIL secret' : 'Locked via verified setup'}
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleDownloadZip()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-60"
          >
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {exporting ? 'Preparing ZIP...' : 'Download project (.zip)'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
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

      {data && (
        <>
          {/* Summary metrics strip */}
          <section className="grid divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
            {[
              {label: 'Registered users', value: data.metrics.totalUsers},
              {label: 'Verified emails', value: data.metrics.verifiedUsers},
              {label: 'Saved trips', value: data.metrics.totalTrips},
              {label: 'Saved budgets', value: data.metrics.totalBudgets},
              {label: 'Active sessions', value: data.metrics.activeSessions},
            ].map((stat) => (
              <div key={stat.label} className="p-5">
                <span className="block text-xs text-slate-500">{stat.label}</span>
                <span className="mt-1 block font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                  {stat.value}
                </span>
              </div>
            ))}
          </section>

          {!data.emailDeliveryConfigured && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-xs text-amber-950">
              Live email sending is not yet connected. Add <span className="font-mono">RESEND_API_KEY</span> or{' '}
              <span className="font-mono">SENDGRID_API_KEY</span> (and <span className="font-mono">ADMIN_EMAIL</span>) in your server secrets to deliver 6-digit verification codes directly to Gmail inboxes before public launch.
            </div>
          )}

          {/* Users table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">Users ({data.users.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-6 py-3 font-medium">Name</th>
                    <th className="px-4 py-3 font-medium">Email</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 font-medium">Email status</th>
                    <th className="px-4 py-3 text-right font-medium">Trips</th>
                    <th className="px-6 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {data.users.map((u) => {
                    const isSelf = u.id === user.id;
                    return (
                      <tr key={u.id}>
                        <td className="px-6 py-3 font-medium text-slate-900">{u.name}</td>
                        <td className="px-4 py-3 font-mono text-slate-600">{u.email}</td>
                        <td className="px-4 py-3 capitalize text-slate-700">{u.role}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center gap-1 ${u.emailVerified ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {u.emailVerified ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5" />
                            )}
                            {u.emailVerified ? 'Verified' : 'Unverified'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">{u.tripCount}</td>
                        <td className="px-6 py-3 text-right">
                          {isSelf ? (
                            <span className="text-slate-400">Active admin</span>
                          ) : (
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => void handleToggleVerify(u.id, !u.emailVerified)}
                                className="font-medium text-[#1D4ED8] hover:underline"
                              >
                                {u.emailVerified ? 'Unverify' : 'Verify'}
                              </button>
                              {u.role !== 'admin' && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteUser(u.id, u.email)}
                                  className="inline-flex items-center gap-1 font-medium text-red-600 hover:underline"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Remove
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Saved Trips table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">Saved trips ({data.trips.length})</h3>
            </div>
            {data.trips.length === 0 ? (
              <p className="px-6 py-8 text-sm text-slate-500">No saved trips yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th className="px-6 py-3 font-medium">Trip</th>
                      <th className="px-4 py-3 font-medium">Owner</th>
                      <th className="px-4 py-3 font-medium">Route</th>
                      <th className="px-4 py-3 font-medium">Dates</th>
                      <th className="px-4 py-3 text-right font-medium">Budget</th>
                      <th className="px-6 py-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {data.trips.map((t) => (
                      <tr key={t.id}>
                        <td className="px-6 py-3 font-medium text-slate-900">{t.title}</td>
                        <td className="px-4 py-3 font-mono text-slate-600">{t.ownerEmail}</td>
                        <td className="px-4 py-3 text-slate-700">
                          {t.origin || '—'} → {t.destination}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600">
                          {t.departureDate} → {t.returnDate}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                          {formatMoney(t.budget, t.currency)}
                        </td>
                        <td className="px-6 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDeleteTrip(t.id, t.title)}
                            className="font-medium text-red-600 hover:underline"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
