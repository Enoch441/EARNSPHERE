import React, { useEffect, useState } from 'react';
import { ShieldCheck, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import type { BootstrapData } from '../types.ts';

interface AuthPagesProps {
  mode: 'login' | 'register' | 'verify-email' | 'owner-setup';
  initialRegisterRole?: 'member' | 'business';
  bootstrap: BootstrapData;
  onAuthenticated: () => Promise<void>;
  onNavigate: (page: string) => void;
}

export function AuthPages({
  mode,
  initialRegisterRole = 'member',
  bootstrap,
  onAuthenticated,
  onNavigate,
}: AuthPagesProps) {
  const [accountType, setAccountType] = useState<'member' | 'business'>(initialRegisterRole);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [countryCode, setCountryCode] = useState(bootstrap.detectedCountry || 'US');
  const [preferredCurrency, setPreferredCurrency] = useState('USD');
  const [referralCode, setReferralCode] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessWebsite, setBusinessWebsite] = useState('');
  const [businessDescription, setBusinessDescription] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);

  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  // Email verification & password reset
  const [verifyToken, setVerifyToken] = useState('');
  const [resetMode, setResetMode] = useState<'none' | 'request' | 'confirm'>('none');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Owner bootstrap
  const [ownerClaimed, setOwnerClaimed] = useState<boolean | null>(null);
  const [passcodeRequired, setPasscodeRequired] = useState(false);
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');

  useEffect(() => {
    setAccountType(initialRegisterRole);
  }, [initialRegisterRole]);

  useEffect(() => {
    const c = bootstrap.countries.find((ct) => ct.code === countryCode);
    if (c) {
      setPreferredCurrency(c.default_currency);
    }
  }, [countryCode, bootstrap.countries]);

  useEffect(() => {
    if (mode === 'owner-setup') {
      apiRequest<{ ownerClaimed: boolean; passcodeRequired: boolean }>('/api/auth/owner-bootstrap-status')
        .then((res) => {
          setOwnerClaimed(res.ownerClaimed);
          setPasscodeRequired(res.passcodeRequired);
        })
        .catch(() => setOwnerClaimed(false));
    }
  }, [mode]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ token?: string; needsOwnerSetup?: boolean }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      if (res.needsOwnerSetup) {
        setOwnerClaimed(false);
        onNavigate('owner-setup');
        return;
      }
      if (res.token) {
        setAuthToken(res.token);
        await onAuthenticated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const res = await apiRequest<{
        token: string;
        sandboxVerificationToken?: string;
        message: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: {
          fullName,
          email,
          password,
          accountType,
          countryCode,
          preferredCurrency,
          referralCode,
          businessName,
          businessWebsite,
          businessDescription,
          acceptedTerms,
          acceptedPrivacy,
        },
      });
      setAuthToken(res.token);
      if (res.sandboxVerificationToken) {
        setVerifyToken(res.sandboxVerificationToken);
        setInfo(`${res.message} Token: ${res.sandboxVerificationToken}`);
      } else {
        await onAuthenticated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest('/api/auth/verify-email', {
        method: 'POST',
        body: { token: verifyToken },
      });
      setInfo('Email verified! Opening your dashboard...');
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string; sandboxResetToken?: string }>('/api/auth/request-password-reset', {
        method: 'POST',
        body: { email },
      });
      if (res.sandboxResetToken) {
        setResetToken(res.sandboxResetToken);
        setInfo(`Sandbox Reset Token (SMTP unconfigured): ${res.sandboxResetToken}`);
      } else {
        setInfo(res.message);
      }
      setResetMode('confirm');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request reset');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: { token: resetToken, newPassword },
      });
      setInfo(res.message);
      setResetMode('none');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password');
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/auth/owner-bootstrap', {
        method: 'POST',
        body: { fullName, email, password, countryCode, preferredCurrency, bootstrapPasscode },
      });
      setAuthToken(res.token);
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim Platform Owner account');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'owner-setup') {
    return (
      <div className="max-w-lg mx-auto px-4 py-14">
        <div className="bg-white p-7 rounded-xl border border-slate-200 space-y-5">
          <div className="flex items-center gap-2.5 text-[#0B192C]">
            <ShieldCheck className="w-5 h-5 text-emerald-700" />
            <h1 className="font-display text-xl font-bold">Private Platform Owner Portal</h1>
          </div>

          {ownerClaimed === null ? (
            <p className="text-sm text-slate-500">Verifying portal status...</p>
          ) : ownerClaimed ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Owner setup is locked. Sign in privately with your Platform Owner credentials.
              </p>
              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Owner Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg disabled:opacity-50"
              >
                {busy ? 'Signing in...' : 'Sign In to Owner Console'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleOwnerClaim} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Private first-run setup: claim the Platform Owner account{!passcodeRequired ? ' (no external key required)' : ''}. Once claimed, setup locks permanently and keeps you signed in.
              </p>
              {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Owner Full Name</label>
                <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Owner Email</label>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Password (8+ chars)</label>
                <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              {passcodeRequired && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">OWNER_BOOTSTRAP_PASSCODE</label>
                  <input type="password" required value={bootstrapPasscode} onChange={(e) => setBootstrapPasscode(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
              )}
              <button type="submit" disabled={busy} className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg disabled:opacity-50">
                {busy ? 'Creating Owner Account...' : 'Claim Platform Owner Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (mode === 'verify-email' || (mode === 'register' && info && verifyToken)) {
    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="bg-white p-7 rounded-xl border border-slate-200 space-y-5">
          <h1 className="font-display text-xl font-bold text-[#0B192C]">Verify Your Email Address</h1>
          {info && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 break-all">
              {info}
            </div>
          )}
          {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
          <form onSubmit={handleVerifyEmail} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Verification Token</label>
              <input
                type="text"
                required
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <button type="submit" disabled={busy} className="w-full py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg">
              {busy ? 'Verifying...' : 'Confirm Email Verification'}
            </button>
            <button
              type="button"
              onClick={() => onAuthenticated()}
              className="w-full py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Continue to Dashboard (Verify Later)
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (mode === 'login') {
    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="bg-white p-7 rounded-xl border border-slate-200 space-y-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0B192C]">Sign in to EARNSPHERE</h1>
            <p className="mt-1 text-xs text-slate-500">Access your player or sponsor account.</p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {info && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2 break-all">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          {resetMode === 'none' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg disabled:opacity-50"
              >
                {busy ? 'Signing in...' : 'Sign In'}
              </button>
              <div className="flex items-center justify-between text-xs pt-2">
                <button type="button" onClick={() => setResetMode('request')} className="text-slate-600 hover:text-[#0B192C]">
                  Forgot password?
                </button>
                <button type="button" onClick={() => onNavigate('register')} className="font-semibold text-emerald-700 hover:text-emerald-800">
                  Create account
                </button>
              </div>
            </form>
          )}

          {resetMode === 'request' && (
            <form onSubmit={handleRequestReset} className="space-y-4">
              <p className="text-xs text-slate-600">Enter your email address to request a password reset token.</p>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <button type="submit" disabled={busy} className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B192C] rounded-lg">
                Send Reset Instructions
              </button>
              <button type="button" onClick={() => setResetMode('none')} className="w-full text-xs text-slate-600">
                Back to Sign In
              </button>
            </form>
          )}

          {resetMode === 'confirm' && (
            <form onSubmit={handleConfirmReset} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reset Token</label>
                <input type="text" required value={resetToken} onChange={(e) => setResetToken(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">New Password (8+ chars)</label>
                <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <button type="submit" disabled={busy} className="w-full py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg">
                Reset Password
              </button>
              <button type="button" onClick={() => setResetMode('none')} className="w-full text-xs text-slate-600">
                Cancel
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Register View
  return (
    <div className="max-w-xl mx-auto px-4 py-12">
      <div className="bg-white p-7 sm:p-8 rounded-xl border border-slate-200 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B192C]">Create Your EARNSPHERE Account</h1>
          <p className="mt-1 text-xs text-slate-500">
            Select your account type and confirm your country of residence and display currency.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setAccountType('member')}
            className={`py-2 text-xs font-semibold rounded-md transition-colors ${
              accountType === 'member' ? 'bg-white text-[#0B192C] shadow-sm' : 'text-slate-600'
            }`}
          >
            Join as a Player
          </button>
          <button
            type="button"
            onClick={() => setAccountType('business')}
            className={`py-2 text-xs font-semibold rounded-md transition-colors ${
              accountType === 'business' ? 'bg-white text-[#0B192C] shadow-sm' : 'text-slate-600'
            }`}
          >
            Sponsor Games (Business)
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Password (minimum 8 characters)</label>
            <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Country of Residence (detected: {bootstrap.detectedCountry})
              </label>
              <select
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {bootstrap.countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Preferred Display Currency</label>
              <select
                value={preferredCurrency}
                onChange={(e) => setPreferredCurrency(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {bootstrap.currencies.map((cur) => (
                  <option key={cur.code} value={cur.code}>
                    {cur.code} — {cur.name} ({cur.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {accountType === 'member' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Referral Code (optional)</label>
              <input
                type="text"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value)}
                placeholder="e.g. ES1A2B3C"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono uppercase"
              />
            </div>
          )}

          {accountType === 'business' && (
            <div className="pt-2 border-t border-slate-100 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Registered Business Name</label>
                <input type="text" required value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Company Website (optional)</label>
                <input type="url" value={businessWebsite} onChange={(e) => setBusinessWebsite(e.target.value)} placeholder="https://company.com" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Business Description</label>
                <textarea rows={2} value={businessDescription} onChange={(e) => setBusinessDescription(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            </div>
          )}

          <div className="space-y-2.5 pt-2 text-xs text-slate-600">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} className="mt-0.5 rounded border-slate-300" />
              <span>
                I accept the{' '}
                <button type="button" onClick={() => onNavigate('terms')} className="underline text-[#0B192C]">
                  Terms and Conditions
                </button>{' '}
                and Responsible Earning Policy.
              </span>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={acceptedPrivacy} onChange={(e) => setAcceptedPrivacy(e.target.checked)} className="mt-0.5 rounded border-slate-300" />
              <span>
                I accept the{' '}
                <button type="button" onClick={() => onNavigate('privacy')} className="underline text-[#0B192C]">
                  Privacy Policy
                </button>{' '}
                regarding international task and payout processing.
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg disabled:opacity-50"
          >
            {busy ? 'Creating Account...' : accountType === 'member' ? 'Create Free Member Account' : 'Create Business Account'}
          </button>

          <p className="text-center text-xs text-slate-500">
            Already registered?{' '}
            <button type="button" onClick={() => onNavigate('login')} className="font-semibold text-emerald-700">
              Sign in
            </button>
          </p>
        </form>
      </div>
    </div>
  );
}
