import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Briefcase,
  ClipboardCheck,
  Wallet,
  Users,
  Bell,
  LifeBuoy,
  Settings,
  Search,
  AlertCircle,
  CheckCircle2,
  Copy,
} from 'lucide-react';
import { PortalShell, type NavSection } from '../components/PortalShell.tsx';
import { ResilientImage } from '../components/BrandLogo.tsx';
import { GameTaskPlayer, type GameResultPayload } from '../components/GameTaskPlayer.tsx';
import { getGameArtwork } from '../lib/gameMedia.ts';
import { apiRequest, formatMoney } from '../lib/api.ts';
import type { BootstrapData, MeResponse } from '../types.ts';

interface MemberDashboardProps {
  me: MeResponse;
  bootstrap: BootstrapData;
  onRefreshMe: () => Promise<void>;
  onGoPublic: () => void;
  onLogout: () => void;
}

export function MemberDashboard({
  me,
  bootstrap,
  onRefreshMe,
  onGoPublic,
  onLogout,
}: MemberDashboardProps) {
  const [section, setSection] = useState('overview');
  const [dashData, setDashData] = useState<any>(null);
  const [tasks, setTasks] = useState<any[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [walletData, setWalletData] = useState<any>(null);
  const [referralData, setReferralData] = useState<any>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);

  const [taskSearch, setTaskSearch] = useState('');
  const [taskCategory, setTaskCategory] = useState('');
  const [taskSort, setTaskSort] = useState('featured');
  const [selectedTask, setSelectedTask] = useState<any>(null);
  const [subText, setSubText] = useState('');
  const [subUrl, setSubUrl] = useState('');
  const [subNotes, setSubNotes] = useState('');

  // Withdrawal form
  const [wdAmount, setWdAmount] = useState('');
  const [wdMethod, setWdMethod] = useState('');
  const [wdAccountName, setWdAccountName] = useState('');
  const [wdAccountNumber, setWdAccountNumber] = useState('');
  const [wdBank, setWdBank] = useState('');
  const [expandedWdId, setExpandedWdId] = useState<string | null>(null);

  // Support ticket form
  const [tktCategory, setTktCategory] = useState('Task Dispute');
  const [tktSubject, setTktSubject] = useState('');
  const [tktDesc, setTktDesc] = useState('');
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});

  // Profile / security form
  const [profName, setProfName] = useState(me.user.fullName);
  const [profCountry, setProfCountry] = useState(me.user.countryCode);
  const [profCurrency, setProfCurrency] = useState(me.user.preferredCurrency);
  const [profBio, setProfBio] = useState(me.user.bio || '');
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [verifyTokenInput, setVerifyTokenInput] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSectionData = useCallback(async () => {
    try {
      if (section === 'overview') {
        const d = await apiRequest('/api/member/dashboard');
        setDashData(d);
      } else if (section === 'tasks') {
        const params = new URLSearchParams({ sort: taskSort });
        if (taskCategory) params.set('category', taskCategory);
        if (taskSearch) params.set('q', taskSearch);
        const d = await apiRequest<{ tasks: any[] }>(`/api/member/tasks?${params.toString()}`);
        setTasks(d.tasks);
      } else if (section === 'submissions') {
        const d = await apiRequest<{ submissions: any[] }>('/api/member/submissions');
        setSubmissions(d.submissions);
      } else if (section === 'wallet') {
        const d = await apiRequest('/api/member/wallet');
        setWalletData(d);
        if (d.countryPayout?.payoutMethods?.length && !wdMethod) {
          setWdMethod(d.countryPayout.payoutMethods[0]);
        }
      } else if (section === 'referrals') {
        const d = await apiRequest('/api/member/referrals');
        setReferralData(d);
      } else if (section === 'notifications') {
        const d = await apiRequest<{ notifications: any[] }>('/api/member/notifications');
        setNotifications(d.notifications);
      } else if (section === 'support') {
        const d = await apiRequest<{ tickets: any[] }>('/api/member/support');
        setTickets(d.tickets);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load section data' });
    }
  }, [section, taskCategory, taskSearch, taskSort, wdMethod]);

  useEffect(() => {
    loadSectionData();
  }, [loadSectionData]);

  const sections: NavSection[] = [
    { id: 'overview', label: 'Player Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'tasks', label: 'Game Arena', icon: <Briefcase className="w-4 h-4" /> },
    { id: 'submissions', label: 'Scores & Claims', icon: <ClipboardCheck className="w-4 h-4" /> },
    { id: 'wallet', label: 'Wallet & Payouts', icon: <Wallet className="w-4 h-4" /> },
    { id: 'referrals', label: 'Referrals', icon: <Users className="w-4 h-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" />, badge: me.unreadNotifications },
    { id: 'support', label: 'Support & Disputes', icon: <LifeBuoy className="w-4 h-4" /> },
    { id: 'profile', label: 'Profile & Security', icon: <Settings className="w-4 h-4" /> },
  ];

  const handleStartTask = async (task: any) => {
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest(`/api/member/tasks/${task.id}/start`, { method: 'POST' });
      setSelectedTask(task);
      setSubText('');
      setSubUrl('');
      setSubNotes('');
      await loadSectionData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to start task' });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask) return;
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest(`/api/member/tasks/${selectedTask.id}/submit`, {
        method: 'POST',
        body: { submissionText: subText, evidenceUrl: subUrl, evidenceNotes: subNotes },
      });
      setSelectedTask(null);
      setFeedback({ type: 'ok', text: 'Submission received and queued for review. Rewards credit after approval.' });
      await loadSectionData();
      await onRefreshMe();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Submission failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleGameWin = async (result: GameResultPayload) => {
    if (!selectedTask) return;
    setFeedback(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ status: string; creditedMinor?: number; creditedCurrency?: string }>(
        `/api/member/tasks/${selectedTask.id}/submit`,
        {
          method: 'POST',
          body: {
            submissionText: `${result.summary} | Score ${result.score}/${result.maxScore} in ${(result.elapsedMs / 1000).toFixed(1)}s`,
            evidenceNotes: `Verified game mode: ${result.mode}`,
            gameResult: result,
          },
        }
      );
      setSelectedTask(null);
      setFeedback({
        type: 'ok',
        text:
          res.status === 'approved'
            ? 'Game won! Your reward has been credited to your wallet balance.'
            : 'Game score submitted and queued for review.',
      });
      await loadSectionData();
      await onRefreshMe();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to submit game result' });
    } finally {
      setBusy(false);
    }
  };

  const handleRequestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const amountMinor = Math.round(Number(wdAmount) * 100);
      const res = await apiRequest<{ withdrawal?: { request_ref?: string; status?: string; provider_payout_ref?: string } }>('/api/member/withdrawals', {
        method: 'POST',
        body: {
          amountMinor,
          payoutMethod: wdMethod || walletData?.countryPayout?.payoutMethods?.[0] || '',
          accountName: wdAccountName,
          accountNumber: wdAccountNumber,
          bankOrNetwork: wdBank,
        },
      });
      setWdAmount('');
      setWdAccountNumber('');
      setFeedback({
        type: 'ok',
        text:
          res.withdrawal?.status === 'paid'
            ? `Withdrawal ${res.withdrawal.request_ref || ''} confirmed and sent to your account! Settlement Ref: ${res.withdrawal.provider_payout_ref || ''}`
            : `Withdrawal request ${res.withdrawal?.request_ref || ''} submitted and placed in review.`,
      });
      await loadSectionData();
      await onRefreshMe();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to submit withdrawal' });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelWithdrawal = async (withdrawalId: string, requestRef: string) => {
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest(`/api/member/withdrawals/${withdrawalId}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled by member from Wallet console' },
      });
      setFeedback({ type: 'ok', text: `Cancelled ${requestRef} and restored funds to your available balance.` });
      await loadSectionData();
      await onRefreshMe();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to cancel withdrawal' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ ticketRef: string }>('/api/member/support', {
        method: 'POST',
        body: { category: tktCategory, subject: tktSubject, description: tktDesc },
      });
      setTktSubject('');
      setTktDesc('');
      setFeedback({ type: 'ok', text: `Support ticket ${res.ticketRef} opened.` });
      await loadSectionData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to open ticket' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PUT',
        body: { fullName: profName, countryCode: profCountry, preferredCurrency: profCurrency, bio: profBio },
      });
      setFeedback({ type: 'ok', text: 'Profile preferences saved.' });
      await onRefreshMe();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update profile' });
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerify = async () => {
    setFeedback(null);
    try {
      const res = await apiRequest<{ sandboxVerificationToken?: string; message: string }>('/api/auth/resend-verification', {
        method: 'POST',
      });
      if (res.sandboxVerificationToken) {
        setVerifyTokenInput(res.sandboxVerificationToken);
      }
      setFeedback({ type: 'ok', text: res.message });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed' });
    }
  };

  const handleConfirmVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/auth/verify-email', { method: 'POST', body: { token: verifyTokenInput } });
      setFeedback({ type: 'ok', text: 'Email address verified!' });
      await onRefreshMe();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Invalid token' });
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword: curPwd, newPassword: newPwd },
      });
      setCurPwd('');
      setNewPwd('');
      setFeedback({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to change password' });
    }
  };

  return (
    <PortalShell
      portalTitle="Member Portal"
      sections={sections}
      activeSection={section}
      onSelectSection={(s) => {
        setFeedback(null);
        setSection(s);
      }}
      me={me}
      onGoPublic={onGoPublic}
      onLogout={onLogout}
    >
      {feedback && (
        <div
          className={`mb-6 p-3.5 rounded-lg border text-xs flex items-start gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {section === 'overview' && dashData && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#0B192C]">
                Welcome back, {me.user.fullName}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                Country: {dashData.profile?.country_name} ({me.user.countryCode}) · Wallet Currency: {me.wallet?.currency_code}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSection('tasks')}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg whitespace-nowrap shrink-0"
            >
              Browse Available Tasks ({dashData.stats.availableTasks})
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Available Wallet Balance</p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {formatMoney(dashData.stats.availableBalanceMinor, me.wallet?.currency_code, bootstrap.currencies)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Approved Earnings (Lifetime)</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">
                {formatMoney(dashData.stats.approvedEarningsMinor, me.wallet?.currency_code, bootstrap.currencies)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Total Withdrawn</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">
                {formatMoney(dashData.stats.totalWithdrawnMinor, me.wallet?.currency_code, bootstrap.currencies)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Available Eligible Tasks</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{dashData.stats.availableTasks}</p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Approved Tasks Completed</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{dashData.stats.tasksCompleted}</p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Pending Review Submissions</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{dashData.stats.pendingSubmissions}</p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Recent Wallet Transactions</h2>
              <button type="button" onClick={() => setSection('wallet')} className="text-xs font-medium text-emerald-700">
                View all
              </button>
            </div>
            {dashData.recentTransactions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No ledger transactions yet. Complete an eligible task to receive approved rewards.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-3 font-medium">Reference</th>
                      <th className="px-5 py-3 font-medium">Description</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashData.recentTransactions.map((tx: any) => (
                      <tr key={tx.id}>
                        <td className="px-5 py-3 font-mono text-slate-700">{tx.reference}</td>
                        <td className="px-5 py-3 text-slate-700">{tx.description}</td>
                        <td className="px-5 py-3 capitalize text-slate-600">{tx.status}</td>
                        <td className={`px-5 py-3 text-right font-mono font-medium tabular-nums ${tx.amount_minor >= 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                          {formatMoney(tx.amount_minor, tx.currency_code, bootstrap.currencies)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'tasks' && (
        <div className="space-y-6">
          <div className="bg-white p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={taskSearch}
                onChange={(e) => setTaskSearch(e.target.value)}
                placeholder="Search eligible tasks..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <select value={taskCategory} onChange={(e) => setTaskCategory(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
              <option value="">All categories</option>
              {bootstrap.categories.map((c) => (
                <option key={c.slug} value={c.slug}>{c.name}</option>
              ))}
            </select>
            <select value={taskSort} onChange={(e) => setTaskSort(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
              <option value="featured">Featured &amp; Newest</option>
              <option value="reward_desc">Highest Reward First</option>
              <option value="time_asc">Shortest Estimated Time</option>
            </select>
          </div>

          {selectedTask && selectedTask.category_slug === 'game-challenges' && (
            <GameTaskPlayer
              task={selectedTask}
              rewardDisplay={
                selectedTask.localDisplay?.available
                  ? formatMoney(selectedTask.localDisplay.convertedMinor, me.user.preferredCurrency, bootstrap.currencies)
                  : formatMoney(selectedTask.reward_minor, selectedTask.currency_code, bootstrap.currencies)
              }
              busy={busy}
              onCancel={() => setSelectedTask(null)}
              onSubmitWin={handleGameWin}
            />
          )}

          {selectedTask && selectedTask.category_slug !== 'game-challenges' && (
            <form onSubmit={handleSubmitTask} className="bg-white p-6 rounded-xl border border-slate-300 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-emerald-700">Active Task Workspace</p>
                  <h2 className="font-display text-lg font-bold text-[#0B192C] mt-0.5">{selectedTask.title}</h2>
                </div>
                <button type="button" onClick={() => setSelectedTask(null)} className="text-xs text-slate-500 hover:text-slate-800">
                  Close
                </button>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 whitespace-pre-line space-y-2">
                <p className="font-semibold text-[#0B192C]">Instructions</p>
                <p>{selectedTask.instructions}</p>
                <p className="font-semibold text-[#0B192C] pt-2">Required Evidence</p>
                <p>{selectedTask.required_evidence}</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Completed Work / Answers *</label>
                <textarea
                  required
                  minLength={15}
                  rows={4}
                  value={subText}
                  onChange={(e) => setSubText(e.target.value)}
                  placeholder="Provide your detailed findings, survey responses, or testing report..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Evidence / Screenshot URL (optional)</label>
                  <input
                    type="url"
                    value={subUrl}
                    onChange={(e) => setSubUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Additional Notes (optional)</label>
                  <input
                    type="text"
                    value={subNotes}
                    onChange={(e) => setSubNotes(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button type="button" onClick={() => setSelectedTask(null)} className="px-4 py-2 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg">
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="px-5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50">
                  {busy ? 'Submitting...' : 'Submit Task for Review'}
                </button>
              </div>
            </form>
          )}

          {tasks.length === 0 ? (
            <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-sm text-slate-500">
              No active tasks currently match your country ({me.user.countryCode}) and filter criteria.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {tasks.map((t) => {
                const art = t.category_slug === 'game-challenges' ? getGameArtwork(t) : null;
                return (
                  <div key={t.id} className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between">
                    <div>
                      {art && (
                        <div className="aspect-[4/3] w-full overflow-hidden border-b border-slate-200 bg-slate-100">
                          <ResilientImage
                            src={art.src}
                            alt={art.alt}
                            fallbackTitle={art.fallbackTitle}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="p-6">
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span>{art ? art.subject : t.category_name}</span>
                          <span>{t.isDemoData ? 'Educational Arcade' : t.isFeatured ? 'Promoted' : 'Live Campaign'}</span>
                        </div>
                        <h3 className="mt-2 font-display text-base font-semibold text-[#0B192C]">{t.title}</h3>
                        <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{t.description}</p>
                        <p className="mt-3 text-xs text-slate-500">
                          {t.business_name} · ~{t.estimated_minutes} min · {t.remaining_slots} places left
                        </p>
                        <p className="mt-1 text-xs text-slate-500">Eligibility: {t.eligibility_rules}</p>
                      </div>
                    </div>

                    <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                          {t.localDisplay?.available
                            ? formatMoney(t.localDisplay.convertedMinor, me.user.preferredCurrency, bootstrap.currencies)
                            : formatMoney(t.reward_minor, t.currency_code, bootstrap.currencies)}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          Original: {formatMoney(t.reward_minor, t.currency_code, bootstrap.currencies)}
                          {t.localDisplay?.available && t.currency_code !== me.user.preferredCurrency
                            ? ` · Rate ${t.localDisplay.rate}`
                            : !t.localDisplay?.available
                            ? ' · Live conversion unavailable'
                            : ''}
                        </p>
                      </div>

                      {t.my_submission_status && t.my_submission_status !== 'started' ? (
                        <span className="text-xs font-medium text-slate-600 capitalize">
                          Status: {t.my_submission_status.replace('_', ' ')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleStartTask(t)}
                          disabled={busy}
                          className={`px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 ${
                            t.category_slug === 'game-challenges'
                              ? 'bg-emerald-700 hover:bg-emerald-800'
                              : 'bg-[#0B192C] hover:bg-[#13294B]'
                          }`}
                        >
                          {t.category_slug === 'game-challenges'
                            ? t.my_submission_status === 'started'
                              ? 'Resume Game'
                              : 'Play Game & Earn'
                            : t.my_submission_status === 'started'
                              ? 'Continue & Submit'
                              : 'Start Task'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === 'submissions' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">My Task Submissions</h2>
          </div>
          {submissions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">You have not started or submitted any tasks yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Task</th>
                    <th className="px-5 py-3 font-medium">Publisher</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium">Review Notes</th>
                    <th className="px-5 py-3 font-medium text-right">Reward</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {submissions.map((s) => (
                    <tr key={s.id}>
                      <td className="px-5 py-3 font-medium text-[#0B192C]">{s.task_title}</td>
                      <td className="px-5 py-3 text-slate-600">{s.business_name}</td>
                      <td className="px-5 py-3 capitalize font-medium text-slate-700">{String(s.status).replace('_', ' ')}</td>
                      <td className="px-5 py-3 text-slate-500">{s.rejection_reason || '—'}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums">
                        {formatMoney(s.reward_minor, s.currency_code, bootstrap.currencies)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {section === 'wallet' && walletData && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Available Balance</p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {formatMoney(walletData.wallet.available_balance_minor, walletData.wallet.currency_code, bootstrap.currencies)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Pending Withdrawals</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">
                {formatMoney(walletData.wallet.pending_balance_minor, walletData.wallet.currency_code, bootstrap.currencies)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Total Earned (Ledger Verified)</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">
                {formatMoney(walletData.ledgerReconciliation.totalCreditedMinor, walletData.wallet.currency_code, bootstrap.currencies)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Total Settled Payouts</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">
                {formatMoney(walletData.ledgerReconciliation.totalSettledPayoutsMinor, walletData.wallet.currency_code, bootstrap.currencies)}
              </p>
            </div>
          </div>

          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Request Withdrawal</h2>
              {walletData.autoSettleWithdrawals ? (
                <span className="text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                  Instant Confirmed Payouts Active
                </span>
              ) : walletData.sandboxMode ? (
                <span className="text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                  Sandbox &amp; Admin Review Payouts Active
                </span>
              ) : null}
            </div>

            {!me.user.emailVerified && !walletData.sandboxMode && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                <span>Please verify your email address before submitting a withdrawal request.</span>
                <button
                  type="button"
                  onClick={() => setSection('profile')}
                  className="px-3 py-1 font-semibold bg-amber-900 text-white rounded-md"
                >
                  Verify Email
                </button>
              </div>
            )}

            {!walletData.countryPayout.payoutSupported ? (
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                <p className="font-semibold">
                  Payout rails not yet verified for {walletData.countryPayout.countryName} ({walletData.countryPayout.countryCode})
                </p>
                <p>{walletData.countryPayout.complianceNotes || 'Display currency is active; payouts remain disabled until the Platform Owner configures a verified payout gateway for this country.'}</p>
              </div>
            ) : (
              <form onSubmit={handleRequestWithdrawal} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Amount ({walletData.wallet.currency_code})
                    </label>
                    <button
                      type="button"
                      disabled={walletData.wallet.available_balance_minor <= 0}
                      onClick={() => setWdAmount((Number(walletData.wallet.available_balance_minor || 0) / 100).toFixed(2))}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline disabled:text-slate-400"
                    >
                      Withdraw Max
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={wdAmount}
                    onChange={(e) => setWdAmount(e.target.value)}
                    placeholder="e.g. 5.00"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Min: {formatMoney(walletData.currency?.min_withdrawal_minor, walletData.wallet.currency_code, bootstrap.currencies)} · Max: {formatMoney(walletData.currency?.max_withdrawal_minor, walletData.wallet.currency_code, bootstrap.currencies)}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payout Method</label>
                  <select
                    value={wdMethod || walletData.countryPayout.payoutMethods[0] || ''}
                    onChange={(e) => setWdMethod(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {walletData.countryPayout.payoutMethods.map((m: string) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Account Holder Name</label>
                  <input type="text" required value={wdAccountName} onChange={(e) => setWdAccountName(e.target.value)} placeholder="Full legal name on account" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Account / IBAN / Wallet ID</label>
                  <input type="text" required value={wdAccountNumber} onChange={(e) => setWdAccountNumber(e.target.value)} placeholder="Account number, IBAN, or PayPal/MoMo ID" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Bank / Provider Name</label>
                  <input type="text" value={wdBank} onChange={(e) => setWdBank(e.target.value)} placeholder="e.g. Chase, GTBank, PayPal, M-Pesa" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={busy || (!me.user.emailVerified && !walletData.sandboxMode)}
                    className="w-full py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] disabled:opacity-50 rounded-lg"
                  >
                    {walletData.autoSettleWithdrawals ? 'Confirm & Withdraw Now' : 'Submit Withdrawal Request'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Withdrawal History</h2>
              <span className="text-[11px] text-slate-500">
                {walletData.autoSettleWithdrawals
                  ? 'Withdrawals are confirmed and sent immediately with a settlement reference'
                  : 'Funds move from Available to Pending while under review'}
              </span>
            </div>
            {walletData.withdrawals.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">No withdrawal requests submitted yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-medium">Ref &amp; Date</th>
                      <th className="px-5 py-3 font-medium">Method &amp; Destination</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium">Settlement Ref</th>
                      <th className="px-5 py-3 font-medium text-right">Amount</th>
                      <th className="px-5 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {walletData.withdrawals.map((w: any) => (
                      <React.Fragment key={w.id}>
                        <tr>
                          <td className="px-5 py-3">
                            <p className="font-mono font-medium text-[#0B192C]">{w.request_ref}</p>
                            <p className="text-[11px] text-slate-400">{String(w.created_at).slice(0, 16).replace('T', ' ')}</p>
                          </td>
                          <td className="px-5 py-3">{w.payout_method} ({w.payout_details_masked})</td>
                          <td className="px-5 py-3">
                            <span className={`capitalize font-semibold ${
                              w.status === 'paid'
                                ? 'text-emerald-700'
                                : ['rejected', 'failed', 'cancelled'].includes(w.status)
                                  ? 'text-slate-500'
                                  : 'text-amber-700'
                            }`}>
                              {String(w.status).replace('_', ' ')}
                            </span>
                          </td>
                          <td className="px-5 py-3 font-mono text-slate-500">{w.provider_payout_ref || 'Pending settlement'}</td>
                          <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums">
                            {formatMoney(w.amount_minor, w.currency_code, bootstrap.currencies)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              {['pending', 'under_review'].includes(w.status) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleCancelWithdrawal(w.id, w.request_ref)}
                                  className="px-2.5 py-1 text-[11px] font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded"
                                >
                                  Cancel
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setExpandedWdId(expandedWdId === w.id ? null : w.id)}
                                className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded"
                              >
                                {expandedWdId === w.id ? 'Hide Timeline' : 'Timeline'}
                              </button>
                            </div>
                          </td>
                        </tr>
                        {expandedWdId === w.id && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={6} className="px-5 py-3 text-[11px] text-slate-600 space-y-1.5">
                              {w.risk_notes && (
                                <p className="text-amber-800 font-medium">Review Flag: {w.risk_notes}</p>
                              )}
                              <p className="font-semibold text-[#0B192C]">Status Timeline</p>
                              {(w.reviewHistory || []).length === 0 ? (
                                <p className="text-slate-400">No review notes recorded yet.</p>
                              ) : (
                                <ul className="space-y-1">
                                  {(w.reviewHistory || []).map((ev: any, idx: number) => (
                                    <li key={idx} className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono text-slate-400">{String(ev.at || '').slice(0, 19).replace('T', ' ')}</span>
                                      <span className="font-semibold capitalize text-[#0B192C]">{String(ev.status || '').replace('_', ' ')}</span>
                                      <span>— {ev.note || 'Status updated'}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Full Transaction Ledger</h2>
            </div>
            {walletData.transactions.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">No transactions recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-medium">Reference</th>
                      <th className="px-5 py-3 font-medium">Type</th>
                      <th className="px-5 py-3 font-medium">Description</th>
                      <th className="px-5 py-3 font-medium">Original &amp; Rate</th>
                      <th className="px-5 py-3 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {walletData.transactions.map((tx: any) => (
                      <tr key={tx.id}>
                        <td className="px-5 py-3 font-mono">{tx.reference}</td>
                        <td className="px-5 py-3 capitalize">{String(tx.tx_type).replace('_', ' ')}</td>
                        <td className="px-5 py-3">{tx.description}</td>
                        <td className="px-5 py-3 font-mono text-slate-500">
                          {formatMoney(tx.original_amount_minor, tx.original_currency_code, bootstrap.currencies)} @ {tx.exchange_rate}
                        </td>
                        <td className={`px-5 py-3 text-right font-mono font-medium tabular-nums ${tx.amount_minor >= 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                          {formatMoney(tx.amount_minor, tx.currency_code, bootstrap.currencies)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'referrals' && referralData && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-3">
            <h2 className="font-display text-lg font-bold text-[#0B192C]">Member Referral Program</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Referral rewards are credited only after an invited member completes {referralData.rules.minQualifyingTasks} approved qualifying task(s). Registration alone never generates payouts.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <div className="px-4 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm font-semibold text-[#0B192C]">
                {referralData.referralCode}
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(referralData.referralCode);
                  setFeedback({ type: 'ok', text: 'Referral code copied.' });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Code
              </button>
              <span className="text-xs text-slate-500">
                Status: {referralData.rules.enabled ? 'Active' : 'Paused by Owner'} · Bonus:{' '}
                {formatMoney(referralData.rules.rewardMinor, referralData.rules.currency, bootstrap.currencies)} (cap {referralData.rules.maxPerMember})
              </span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 font-display text-sm font-semibold text-[#0B192C]">
              Invited Members ({referralData.referrals.length})
            </div>
            {referralData.referrals.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">No referred members yet.</div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Member</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium">Joined</th>
                    <th className="px-5 py-3 font-medium text-right">Reward</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {referralData.referrals.map((r: any) => (
                    <tr key={r.id}>
                      <td className="px-5 py-3">{r.referred_name}</td>
                      <td className="px-5 py-3 capitalize">{r.status}</td>
                      <td className="px-5 py-3 font-mono text-slate-500">{r.created_at.slice(0, 10)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums">
                        {r.reward_amount_minor > 0 ? formatMoney(r.reward_amount_minor, r.currency_code, bootstrap.currencies) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {section === 'notifications' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Notifications</h2>
            <button
              type="button"
              onClick={async () => {
                await apiRequest('/api/member/notifications/read-all', { method: 'POST' });
                await loadSectionData();
                await onRefreshMe();
              }}
              className="text-xs font-medium text-emerald-700"
            >
              Mark all read
            </button>
          </div>
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No notifications yet.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div key={n.id} className={`p-5 ${n.is_read ? 'bg-white' : 'bg-emerald-50/40'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#0B192C]">{n.title}</p>
                    <span className="text-[11px] font-mono text-slate-400">{n.created_at.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'support' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateTicket} className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Open Support or Dispute Ticket</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select value={tktCategory} onChange={(e) => setTktCategory(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
                  <option>Task Dispute</option>
                  <option>Withdrawal &amp; Wallet</option>
                  <option>Account Verification</option>
                  <option>General Help</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
                <input type="text" required value={tktSubject} onChange={(e) => setTktSubject(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <textarea required minLength={15} rows={3} value={tktDesc} onChange={(e) => setTktDesc(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] rounded-lg">
              Submit Ticket
            </button>
          </form>

          <div className="space-y-4">
            {tickets.map((t) => (
              <div key={t.id} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-slate-500">{t.ticket_ref} · {t.category}</p>
                    <h3 className="font-semibold text-sm text-[#0B192C]">{t.subject}</h3>
                  </div>
                  <span className="text-xs font-medium capitalize text-emerald-700">{t.status.replace('_', ' ')}</span>
                </div>
                <p className="text-xs text-slate-600">{t.description}</p>
                {t.replies?.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    {t.replies.map((r: any) => (
                      <div key={r.id} className="p-3 rounded-lg bg-slate-50 text-xs">
                        <p className="font-semibold text-[#0B192C]">{r.author_name} ({r.author_role})</p>
                        <p className="mt-1 text-slate-700">{r.message}</p>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 pt-2">
                  <input
                    type="text"
                    value={replyTexts[t.id] || ''}
                    onChange={(e) => setReplyTexts({ ...replyTexts, [t.id]: e.target.value })}
                    placeholder="Add a reply..."
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!replyTexts[t.id]) return;
                      await apiRequest(`/api/member/support/${t.id}/reply`, { method: 'POST', body: { message: replyTexts[t.id] } });
                      setReplyTexts({ ...replyTexts, [t.id]: '' });
                      await loadSectionData();
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0B192C] rounded-lg"
                  >
                    Reply
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveProfile} className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Profile &amp; Regional Settings</h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input type="text" required value={profName} onChange={(e) => setProfName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Country of Residence</label>
              <select value={profCountry} onChange={(e) => setProfCountry(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
                {bootstrap.countries.map((c) => (
                  <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Preferred Display Currency</label>
              <select value={profCurrency} onChange={(e) => setProfCurrency(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
                {bootstrap.currencies.map((cur) => (
                  <option key={cur.code} value={cur.code}>{cur.code} — {cur.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bio / Skills Summary</label>
              <textarea rows={2} value={profBio} onChange={(e) => setProfBio(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] rounded-lg">
              Save Preferences
            </button>
          </form>

          <div className="space-y-6">
            <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-3">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Email Verification Status</h2>
              {me.user.emailVerified ? (
                <p className="text-xs text-emerald-700 font-medium">Your email ({me.user.email}) is verified.</p>
              ) : (
                <form onSubmit={handleConfirmVerify} className="space-y-3">
                  <p className="text-xs text-slate-600">Verify your email to submit completed tasks and withdraw funds.</p>
                  <button type="button" onClick={handleResendVerify} className="text-xs font-semibold text-[#0B192C] underline">
                    Generate Verification Token
                  </button>
                  <input
                    type="text"
                    required
                    value={verifyTokenInput}
                    onChange={(e) => setVerifyTokenInput(e.target.value)}
                    placeholder="Paste verification token"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                  <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg">
                    Verify Email
                  </button>
                </form>
              )}
            </div>

            <form onSubmit={handleChangePassword} className="bg-white p-6 rounded-xl border border-slate-200 space-y-3">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Change Password</h2>
              <input type="password" required value={curPwd} onChange={(e) => setCurPwd(e.target.value)} placeholder="Current password" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
              <input type="password" required minLength={8} value={newPwd} onChange={(e) => setNewPwd(e.target.value)} placeholder="New password (8+ chars)" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
              <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] rounded-lg">
                Update Password
              </button>
            </form>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
