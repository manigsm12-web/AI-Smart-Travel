import React, {useEffect, useState} from 'react';
import {X, Eye, EyeOff, ArrowLeft, ShieldCheck, MailCheck} from 'lucide-react';
import {apiFetch, setAuthToken} from '../lib/api';
import type {AdminStatus, AuthUser} from '../types';

interface AuthModalProps {
  open: boolean;
  initialPortal?: 'traveller' | 'admin';
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
}

type Portal = 'traveller' | 'admin';
type TravellerMode = 'login' | 'register' | 'verify-email' | 'forgot' | 'reset';
type AdminMode = 'setup' | 'login' | 'verify-admin';

interface VerificationPayload {
  emailDeliveryConfigured?: boolean;
  message: string;
  verificationCodePreview?: string;
}

export function AuthModal({
  open,
  initialPortal = 'traveller',
  onClose,
  onSuccess,
}: AuthModalProps) {
  const [portal, setPortal] = useState<Portal>(initialPortal);
  const [travellerMode, setTravellerMode] = useState<TravellerMode>('login');
  const [adminMode, setAdminMode] = useState<AdminMode>('login');
  const [adminStatus, setAdminStatus] = useState<AdminStatus | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [pendingUser, setPendingUser] = useState<AuthUser | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [codePreview, setCodePreview] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPortal(initialPortal);
    setError(null);
    setNotice(null);
    setCodePreview(null);
    setVerificationCode('');
    apiFetch<AdminStatus>('/api/auth/admin/status')
      .then((status) => {
        setAdminStatus(status);
        setAdminMode(status.hasAdminAccount ? 'login' : 'setup');
      })
      .catch(() => {
        setAdminStatus(null);
        setAdminMode('setup');
      });
  }, [open, initialPortal]);

  if (!open) return null;

  const resetMessages = () => {
    setError(null);
    setNotice(null);
    setCodePreview(null);
  };

  const switchPortal = (next: Portal) => {
    resetMessages();
    setVerificationCode('');
    setPassword('');
    setPortal(next);
    if (next === 'admin' && adminStatus) {
      setAdminMode(adminStatus.hasAdminAccount ? 'login' : 'setup');
    }
  };

  const handleTravellerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      if (travellerMode === 'login') {
        const res = await apiFetch<{token: string; user: AuthUser}>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({email, password}),
        });
        setAuthToken(res.token);
        onSuccess(res.user);
        onClose();
      } else if (travellerMode === 'register') {
        const res = await apiFetch<{
          token: string;
          user: AuthUser;
          verification?: VerificationPayload;
        }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({name, email, password}),
        });
        setAuthToken(res.token);
        setPendingUser(res.user);
        if (res.verification) {
          setNotice(res.verification.message);
          if (res.verification.verificationCodePreview) {
            setCodePreview(res.verification.verificationCodePreview);
          }
          setTravellerMode('verify-email');
        } else {
          onSuccess(res.user);
          onClose();
        }
      } else if (travellerMode === 'verify-email') {
        const res = await apiFetch<{user: AuthUser; message: string}>('/api/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({email, code: verificationCode.trim()}),
        });
        onSuccess(res.user);
        onClose();
      } else if (travellerMode === 'forgot') {
        const res = await apiFetch<{message: string; resetCodePreview?: string}>(
          '/api/auth/forgot-password',
          {
            method: 'POST',
            body: JSON.stringify({email}),
          },
        );
        setNotice(res.message);
        if (res.resetCodePreview) setCodePreview(res.resetCodePreview);
        setTravellerMode('reset');
      } else if (travellerMode === 'reset') {
        const res = await apiFetch<{message: string}>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({email, code: verificationCode.trim(), newPassword: password}),
        });
        setNotice(res.message);
        setPassword('');
        setVerificationCode('');
        setTravellerMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail.endsWith('@gmail.com')) {
      setError('Only a valid @gmail.com address can access Admin.');
      return;
    }

    setLoading(true);
    try {
      if (adminMode === 'setup') {
        const res = await apiFetch<{
          requiresVerification: boolean;
          email: string;
          message: string;
          verificationCodePreview?: string;
        }>('/api/auth/admin/setup', {
          method: 'POST',
          body: JSON.stringify({name, email: trimmedEmail, password}),
        });
        setEmail(res.email);
        setNotice(res.message);
        if (res.verificationCodePreview) setCodePreview(res.verificationCodePreview);
        setVerificationCode('');
        setAdminMode('verify-admin');
      } else if (adminMode === 'login') {
        const res = await apiFetch<{
          requiresVerification: boolean;
          email: string;
          message: string;
          verificationCodePreview?: string;
        }>('/api/auth/admin/login', {
          method: 'POST',
          body: JSON.stringify({email: trimmedEmail, password}),
        });
        setEmail(res.email);
        setNotice(res.message);
        if (res.verificationCodePreview) setCodePreview(res.verificationCodePreview);
        setVerificationCode('');
        setAdminMode('verify-admin');
      } else if (adminMode === 'verify-admin') {
        const res = await apiFetch<{token: string; user: AuthUser}>('/api/auth/admin/verify', {
          method: 'POST',
          body: JSON.stringify({email: trimmedEmail, code: verificationCode.trim()}),
        });
        setAuthToken(res.token);
        onSuccess(res.user);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSkipVerification = () => {
    if (pendingUser) {
      onSuccess(pendingUser);
      setPendingUser(null);
    }
    onClose();
  };

  const isAdmin = portal === 'admin';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign-in dialog"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Portal Switcher: Traveller vs Admin Gmail */}
        <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => switchPortal('traveller')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              !isAdmin ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Traveller Login
          </button>
          <button
            type="button"
            onClick={() => switchPortal('admin')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              isAdmin ? 'bg-[#0F172A] text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Admin Login
          </button>
        </div>

        {/* Back button for sub-modes */}
        {!isAdmin && (travellerMode === 'forgot' || travellerMode === 'reset') && (
          <button
            type="button"
            onClick={() => {
              resetMessages();
              setTravellerMode('login');
            }}
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to sign in
          </button>
        )}
        {isAdmin && adminMode === 'verify-admin' && (
          <button
            type="button"
            onClick={() => {
              resetMessages();
              setAdminMode(adminStatus?.hasAdminAccount ? 'login' : 'setup');
            }}
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </button>
        )}

        <h2 id="auth-modal-title" className="text-xl font-semibold tracking-tight text-slate-900">
          {!isAdmin && travellerMode === 'login' && 'Sign in to AI Smart Travel'}
          {!isAdmin && travellerMode === 'register' && 'Create your traveller account'}
          {!isAdmin && travellerMode === 'verify-email' && 'Verify your email'}
          {!isAdmin && travellerMode === 'forgot' && 'Reset your password'}
          {!isAdmin && travellerMode === 'reset' && 'Set a new password'}
          {isAdmin && adminMode === 'setup' && 'Set up Admin Gmail'}
          {isAdmin && adminMode === 'login' && 'Admin Gmail Sign In'}
          {isAdmin && adminMode === 'verify-admin' && 'Verify Admin Gmail'}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {!isAdmin && travellerMode === 'login' && 'Access saved trips, budgets, calendar schedules, and preferences.'}
          {!isAdmin && travellerMode === 'register' && 'Save itineraries, destination shortlists, and group settlements.'}
          {!isAdmin && travellerMode === 'verify-email' && 'Enter the 6-digit verification code sent for your email address.'}
          {!isAdmin && travellerMode === 'forgot' && 'Enter your email address to generate a password reset code.'}
          {!isAdmin && travellerMode === 'reset' && 'Enter the reset code and choose a new password.'}
          {isAdmin &&
            adminMode === 'setup' &&
            (adminStatus?.source === 'env'
              ? `Create the admin password and verify ${adminStatus.adminHint || 'the configured Admin Gmail'}.`
              : 'Claim admin access using your @gmail.com address and complete email verification.')}
          {isAdmin &&
            adminMode === 'login' &&
            `Restricted to the verified Admin Gmail${adminStatus?.adminHint ? ` (${adminStatus.adminHint})` : ''}.`}
          {isAdmin &&
            adminMode === 'verify-admin' &&
            'Enter the 6-digit Gmail verification code to unlock the Admin Console.'}
        </p>

        {error && (
          <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
            <p>{notice}</p>
            {codePreview && (
              <p className="mt-2 rounded bg-white px-3 py-1.5 text-center font-mono text-base font-bold tracking-[0.25em] text-slate-900">
                {codePreview}
              </p>
            )}
          </div>
        )}

        {/* TRAVELLER FORM */}
        {!isAdmin && (
          <form onSubmit={handleTravellerSubmit} className="mt-5 space-y-4">
            {travellerMode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700" htmlFor="auth-name">
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ananya Sharma"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700" htmlFor="auth-email">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                readOnly={travellerMode === 'verify-email'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none read-only:bg-slate-50"
              />
            </div>

            {(travellerMode === 'verify-email' || travellerMode === 'reset') && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700" htmlFor="auth-code">
                  {travellerMode === 'verify-email' ? '6-digit verification code' : 'Reset code'}
                </label>
                <input
                  id="auth-code"
                  type="text"
                  required
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value)}
                  placeholder={travellerMode === 'verify-email' ? '123456' : '8-character code'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tracking-widest text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            )}

            {travellerMode !== 'forgot' && travellerMode !== 'verify-email' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700" htmlFor="auth-password">
                    {travellerMode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  {travellerMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        resetMessages();
                        setTravellerMode('forgot');
                      }}
                      className="text-xs font-medium text-[#1D4ED8] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={travellerMode === 'login' ? 1 : 6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={travellerMode === 'login' ? 'Enter password' : 'Minimum 6 characters'}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {loading
                ? 'Please wait...'
                : travellerMode === 'login'
                  ? 'Sign in'
                  : travellerMode === 'register'
                    ? 'Create account & verify email'
                    : travellerMode === 'verify-email'
                      ? 'Verify email'
                      : travellerMode === 'forgot'
                        ? 'Generate reset code'
                        : 'Update password'}
            </button>

            {travellerMode === 'verify-email' && (
              <button
                type="button"
                onClick={handleSkipVerification}
                className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                Continue and verify later from Profile
              </button>
            )}
          </form>
        )}

        {/* ADMIN FORM */}
        {isAdmin && (
          <form onSubmit={handleAdminSubmit} className="mt-5 space-y-4">
            {adminMode === 'setup' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700" htmlFor="admin-name">
                  Admin full name
                </label>
                <input
                  id="admin-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Administrator"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F172A] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700" htmlFor="admin-email">
                Admin Gmail address (@gmail.com only)
              </label>
              <input
                id="admin-email"
                type="email"
                required
                readOnly={adminMode === 'verify-admin'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="youradmin@gmail.com"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F172A] focus:outline-none read-only:bg-slate-50"
              />
            </div>

            {adminMode !== 'verify-admin' ? (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700" htmlFor="admin-password">
                  {adminMode === 'setup' ? 'Create admin password (min 8 characters)' : 'Admin password'}
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={adminMode === 'setup' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={adminMode === 'setup' ? 'Minimum 8 characters' : 'Enter admin password'}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F172A] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700" htmlFor="admin-code">
                  6-digit Gmail verification code
                </label>
                <input
                  id="admin-code"
                  type="text"
                  required
                  maxLength={6}
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center font-mono text-lg tracking-[0.35em] text-slate-900 focus:border-[#0F172A] focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E293B] disabled:opacity-60"
            >
              {adminMode === 'verify-admin' ? (
                <MailCheck className="h-4 w-4" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              {loading
                ? 'Please wait...'
                : adminMode === 'setup'
                  ? 'Send Gmail verification code'
                  : adminMode === 'login'
                    ? 'Continue to Gmail verification'
                    : 'Verify Gmail & open Admin'}
            </button>
          </form>
        )}

        {!isAdmin && (travellerMode === 'login' || travellerMode === 'register') && (
          <div className="mt-5 border-t border-slate-100 pt-4 text-center text-xs text-slate-600">
            {travellerMode === 'login' ? (
              <>
                New to AI Smart Travel?{' '}
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setTravellerMode('register');
                  }}
                  className="font-semibold text-[#1D4ED8] hover:underline"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setTravellerMode('login');
                  }}
                  className="font-semibold text-[#1D4ED8] hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
