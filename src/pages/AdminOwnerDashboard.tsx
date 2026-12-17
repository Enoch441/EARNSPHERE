import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Building2,
  Megaphone,
  ClipboardCheck,
  ArrowUpRight,
  DollarSign,
  Globe2,
  Plug,
  LifeBuoy,
  ShieldAlert,
  Sliders,
  Download,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Pencil,
  Trash2,
  Plus,
} from 'lucide-react';
import { PortalShell, type NavSection } from '../components/PortalShell.tsx';
import { apiRequest, downloadCsv, formatMoney } from '../lib/api.ts';
import type { BootstrapData, MeResponse } from '../types.ts';

interface AdminOwnerDashboardProps {
  me: MeResponse;
  bootstrap: BootstrapData;
  onRefreshBootstrap: () => Promise<void>;
  onGoPublic: () => void;
  onLogout: () => void;
}

export function AdminOwnerDashboard({
  me,
  bootstrap,
  onRefreshBootstrap,
  onGoPublic,
  onLogout,
}: AdminOwnerDashboardProps) {
  const isOwner = me.user.role === 'owner';
  const [section, setSection] = useState('overview');

  const [overview, setOverview] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [businesses, setBusinesses] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [revenueData, setRevenueData] = useState<any>(null);
  const [revCurrency, setRevCurrency] = useState('');
  const [revFrom, setRevFrom] = useState('');
  const [revTo, setRevTo] = useState('');
  const [geoData, setGeoData] = useState<any>(null);
  const [providerData, setProviderData] = useState<any>(null);
  const [supportData, setSupportData] = useState<any>(null);
  const [auditData, setAuditData] = useState<any>(null);
  const [settingsData, setSettingsData] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [referrals, setReferrals] = useState<any[]>([]);

  // Inline action states
  const [modNotes, setModNotes] = useState<Record<string, string>>({});
  const [wdRefs, setWdRefs] = useState<Record<string, string>>({});
  const [wdNotes, setWdNotes] = useState<Record<string, string>>({});
  const [wdSubTab, setWdSubTab] = useState<'members' | 'treasury'>('members');
  const [wdStatusFilter, setWdStatusFilter] = useState<string>('all');
  const [wdSearch, setWdSearch] = useState('');
  const [expandedAdminWdId, setExpandedAdminWdId] = useState<string | null>(null);

  // Owner Treasury Withdrawal state
  const [treasuryData, setTreasuryData] = useState<any>(null);
  const [trCurrency, setTrCurrency] = useState('USD');
  const [trAmount, setTrAmount] = useState('');
  const [trMethod, setTrMethod] = useState('Bank Wire / ACH (Sandbox)');
  const [trAccountName, setTrAccountName] = useState(me.user.fullName || 'Platform Owner');
  const [trAccountNumber, setTrAccountNumber] = useState('');
  const [trBank, setTrBank] = useState('');
  const [trRef, setTrRef] = useState('');
  const [trNotes, setTrNotes] = useState('');
  const [trSettleNow, setTrSettleNow] = useState(true);
  const [trProcessingRefs, setTrProcessingRefs] = useState<Record<string, string>>({});

  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});
  const [adjUserId, setAdjUserId] = useState('');
  const [adjDir, setAdjDir] = useState<'credit' | 'debit'>('credit');
  const [adjAmountMajor, setAdjAmountMajor] = useState('5.00');
  const [adjReason, setAdjReason] = useState('');

  // Editable settings state
  const [editSettings, setEditSettings] = useState<Record<string, any>>({});

  // Task / Campaign Create & Edit state
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [campForm, setCampForm] = useState({
    campaignName: '',
    taskTitle: '',
    taskDescription: '',
    categorySlug: bootstrap.categories[0]?.slug || 'website-testing',
    instructions: '',
    requiredEvidence: '',
    eligibilityRules: 'Verified email required',
    estimatedMinutes: 10,
    eligibleCountries: ['US', 'GB', 'NG', 'GH', 'ZA', 'KE', 'DE', 'CA', 'IN'] as string[],
    currencyCode: 'USD',
    rewardMajor: '5.00',
    requiredCompletions: 50,
    campaignStatus: 'active',
    isFeatured: false,
    isDemoData: false,
  });

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const openEditCampaign = (c: any) => {
    let countries: string[] = ['US'];
    try {
      const parsed = JSON.parse(String(c.eligible_countries_json || '["US"]'));
      if (Array.isArray(parsed) && parsed.length > 0) countries = parsed;
    } catch {
      countries = ['US'];
    }
    setEditingCampaignId(c.id);
    setConfirmDeleteId(null);
    setCampForm({
      campaignName: c.campaign_name || '',
      taskTitle: c.task_title || '',
      taskDescription: c.task_description || '',
      categorySlug: c.category_slug || bootstrap.categories[0]?.slug || 'website-testing',
      instructions: c.instructions || '',
      requiredEvidence: c.required_evidence || '',
      eligibilityRules: c.eligibility_rules || 'Verified email required',
      estimatedMinutes: Number(c.estimated_minutes || 10),
      eligibleCountries: countries,
      currencyCode: c.currency_code || 'USD',
      rewardMajor: (Number(c.reward_per_task_minor || 100) / 100).toFixed(2),
      requiredCompletions: Number(c.required_completions || 25),
      campaignStatus: c.campaign_status || 'active',
      isFeatured: Boolean(c.is_featured),
      isDemoData: Boolean(c.is_demo_data),
    });
  };

  const openNewCampaign = () => {
    setEditingCampaignId('__new__');
    setConfirmDeleteId(null);
    setCampForm({
      campaignName: '',
      taskTitle: '',
      taskDescription: '',
      categorySlug: bootstrap.categories[0]?.slug || 'website-testing',
      instructions: '',
      requiredEvidence: '',
      eligibilityRules: 'Verified email required',
      estimatedMinutes: 10,
      eligibleCountries: ['US', 'GB', 'NG', 'GH', 'ZA', 'KE', 'DE', 'CA', 'IN'],
      currencyCode: 'USD',
      rewardMajor: '5.00',
      requiredCompletions: 50,
      campaignStatus: 'active',
      isFeatured: false,
      isDemoData: false,
    });
  };

  const toggleFormCountry = (code: string) => {
    setCampForm((prev) => ({
      ...prev,
      eligibleCountries: prev.eligibleCountries.includes(code)
        ? prev.eligibleCountries.filter((c) => c !== code)
        : [...prev.eligibleCountries, code],
    }));
  };

  const handleSaveCampaignForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const rewardMinor = Math.round(Number(campForm.rewardMajor) * 100);
    const payload = {
      campaignName: campForm.campaignName,
      taskTitle: campForm.taskTitle,
      taskDescription: campForm.taskDescription,
      categorySlug: campForm.categorySlug,
      instructions: campForm.instructions,
      requiredEvidence: campForm.requiredEvidence,
      eligibilityRules: campForm.eligibilityRules,
      estimatedMinutes: campForm.estimatedMinutes,
      eligibleCountries: campForm.eligibleCountries,
      currencyCode: campForm.currencyCode,
      rewardPerTaskMinor: rewardMinor,
      requiredCompletions: campForm.requiredCompletions,
      campaignStatus: campForm.campaignStatus,
      isFeatured: campForm.isFeatured,
      isDemoData: campForm.isDemoData,
    };

    if (editingCampaignId === '__new__') {
      await handleAction(
        () => apiRequest('/api/admin/campaigns', { method: 'POST', body: payload }),
        `Published new task "${campForm.taskTitle}"`
      );
      setEditingCampaignId(null);
    } else if (editingCampaignId) {
      const targetId = editingCampaignId;
      await handleAction(
        () => apiRequest(`/api/admin/campaigns/${targetId}`, { method: 'PUT', body: payload }),
        `Updated task "${campForm.taskTitle}"`
      );
      setEditingCampaignId(null);
    }
  };

  const loadSection = useCallback(async () => {
    try {
      if (section === 'overview') {
        setOverview(await apiRequest('/api/admin/overview'));
      } else if (section === 'users') {
        const res = await apiRequest<{ users: any[] }>('/api/admin/users');
        setUsers(res.users);
      } else if (section === 'businesses') {
        const res = await apiRequest<{ businesses: any[] }>('/api/admin/businesses');
        setBusinesses(res.businesses);
      } else if (section === 'campaigns') {
        const res = await apiRequest<{ campaigns: any[] }>('/api/admin/campaigns');
        setCampaigns(res.campaigns);
      } else if (section === 'submissions') {
        const res = await apiRequest<{ submissions: any[] }>('/api/admin/submissions');
        setSubmissions(res.submissions);
      } else if (section === 'withdrawals') {
        const res = await apiRequest<{ withdrawals: any[] }>('/api/admin/withdrawals');
        setWithdrawals(res.withdrawals);
        setGeoData(await apiRequest('/api/admin/countries'));
        if (isOwner) {
          setTreasuryData(await apiRequest('/api/admin/treasury'));
        }
      } else if (section === 'revenue' && isOwner) {
        const p = new URLSearchParams();
        if (revCurrency) p.set('currency', revCurrency);
        if (revFrom) p.set('from', revFrom);
        if (revTo) p.set('to', revTo);
        setRevenueData(await apiRequest(`/api/admin/revenue?${p.toString()}`));
        const uRes = await apiRequest<{ users: any[] }>('/api/admin/users');
        setUsers(uRes.users);
      } else if (section === 'geo') {
        setGeoData(await apiRequest('/api/admin/countries'));
      } else if (section === 'providers') {
        setProviderData(await apiRequest('/api/admin/providers'));
        const pRes = await apiRequest<{ plans: any[] }>('/api/admin/subscriptions');
        setPlans(pRes.plans);
        const rRes = await apiRequest<{ referrals: any[] }>('/api/admin/referrals');
        setReferrals(rRes.referrals);
      } else if (section === 'support') {
        setSupportData(await apiRequest('/api/admin/support'));
      } else if (section === 'audit') {
        setAuditData(await apiRequest('/api/admin/audit-logs'));
      } else if (section === 'settings') {
        const s = await apiRequest('/api/admin/settings');
        setSettingsData(s);
        setEditSettings(s.settings || {});
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load admin data' });
    }
  }, [section, isOwner, revCurrency, revFrom, revTo]);

  useEffect(() => {
    loadSection();
  }, [loadSection]);

  const sections: NavSection[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'users', label: 'Users & Admins', icon: <Users className="w-4 h-4" /> },
    { id: 'businesses', label: 'Business Verification', icon: <Building2 className="w-4 h-4" />, badge: overview?.counts?.pendingBusinessVerifications },
    { id: 'campaigns', label: 'Campaign Moderation', icon: <Megaphone className="w-4 h-4" />, badge: overview?.counts?.campaignsAwaitingApproval },
    { id: 'submissions', label: 'Task Submissions', icon: <ClipboardCheck className="w-4 h-4" /> },
    { id: 'withdrawals', label: 'Withdrawals', icon: <ArrowUpRight className="w-4 h-4" />, badge: overview?.counts?.pendingWithdrawals },
    ...(isOwner ? [{ id: 'revenue', label: 'Revenue & Ledger', icon: <DollarSign className="w-4 h-4" /> }] : []),
    { id: 'geo', label: 'Countries & Currencies', icon: <Globe2 className="w-4 h-4" /> },
    { id: 'providers', label: 'Providers, Plans & Refs', icon: <Plug className="w-4 h-4" /> },
    { id: 'support', label: 'Support & Inquiries', icon: <LifeBuoy className="w-4 h-4" />, badge: overview?.counts?.openSupportTickets },
    { id: 'audit', label: 'Audit Logs & Outbox', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings & Readiness', icon: <Sliders className="w-4 h-4" /> },
  ];

  const handleAction = async (fn: () => Promise<void>, successMsg: string) => {
    setFeedback(null);
    setBusy(true);
    try {
      await fn();
      setFeedback({ type: 'ok', text: successMsg });
      await loadSection();
      await onRefreshBootstrap();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action failed' });
    } finally {
      setBusy(false);
    }
  };

  // Compute separated revenue buckets from revenueData
  const computeBucketNet = (bucket: string) => {
    if (!revenueData?.bucketTotals) return [];
    const map = new Map<string, number>();
    for (const row of revenueData.bucketTotals) {
      if (row.account_bucket !== bucket) continue;
      const prev = map.get(row.currency_code) || 0;
      const delta = row.direction === 'credit' ? Number(row.total_minor) : -Number(row.total_minor);
      map.set(row.currency_code, prev + delta);
    }
    return Array.from(map.entries());
  };

  return (
    <PortalShell
      portalTitle={isOwner ? 'Platform Owner Console' : 'Administrator Console'}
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
        <div className={`mb-6 p-3.5 rounded-lg border text-xs flex items-start gap-2 ${feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-900'}`}>
          {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {section === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {[
              ['Registered Members', overview.counts.totalMembers],
              ['Active Members', overview.counts.activeMembers],
              ['Verified Businesses', overview.counts.verifiedBusinesses],
              ['Pending Biz Verifications', overview.counts.pendingBusinessVerifications],
              ['Total Live Campaigns', overview.counts.totalCampaigns],
              ['Active Live Campaigns', overview.counts.activeCampaigns],
              ['Campaigns Awaiting Review', overview.counts.campaignsAwaitingApproval],
              ['Pending Task Submissions', overview.counts.pendingSubmissions],
              ['Approved Submissions', overview.counts.approvedSubmissions],
              ['Rejected Submissions', overview.counts.rejectedSubmissions],
              ['Pending Withdrawals', overview.counts.pendingWithdrawals],
              ['Open Support Tickets', overview.counts.openSupportTickets],
            ].map(([label, val]) => (
              <div key={String(label)} className="bg-white p-4 rounded-xl border border-slate-200">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{val}</p>
              </div>
            ))}
          </div>

          <div className="bg-white p-6 rounded-xl border border-slate-200">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Ledger Accounting Summary by Bucket</h2>
            {overview.ledgerSummary.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">No financial ledger entries recorded yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Account Bucket</th>
                      <th className="px-4 py-2.5 font-medium">Direction</th>
                      <th className="px-4 py-2.5 font-medium">Currency</th>
                      <th className="px-4 py-2.5 font-medium text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {overview.ledgerSummary.map((r: any, i: number) => (
                      <tr key={i}>
                        <td className="px-4 py-2.5 font-mono">{r.account_bucket}</td>
                        <td className="px-4 py-2.5 capitalize">{r.direction}</td>
                        <td className="px-4 py-2.5 font-mono">{r.currency_code}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatMoney(r.total_minor, r.currency_code, bootstrap.currencies)}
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

      {section === 'users' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">User &amp; Role Management</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Name &amp; Email</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Country / Status</th>
                  <th className="px-4 py-3 font-medium">Wallet</th>
                  <th className="px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#0B192C]">{u.full_name}</p>
                      <p className="text-slate-500">{u.email}</p>
                      {Boolean(u.suspicious_flag) && <p className="text-red-700 font-medium">Flagged: {u.suspicious_notes}</p>}
                    </td>
                    <td className="px-4 py-3 capitalize font-medium">{u.role}</td>
                    <td className="px-4 py-3">
                      <span>{u.country_code} · </span>
                      <span className={u.status === 'suspended' ? 'text-red-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                        {u.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {u.wallet_currency ? formatMoney(u.available_balance_minor, u.wallet_currency, bootstrap.currencies) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        {u.role !== 'owner' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleAction(
                                () =>
                                  apiRequest(`/api/admin/users/${u.id}/status`, {
                                    method: 'POST',
                                    body: {
                                      status: u.status === 'suspended' ? 'active' : 'suspended',
                                      reason: u.status === 'suspended' ? 'Restored after review' : 'Suspended by admin',
                                    },
                                  }),
                                `Updated status for ${u.email}`
                              )
                            }
                            className="px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-50"
                          >
                            {u.status === 'suspended' ? 'Restore' : 'Suspend'}
                          </button>
                        )}
                        {isOwner && u.role !== 'owner' && (
                          <select
                            value={u.role}
                            onChange={(e) =>
                              handleAction(
                                () =>
                                  apiRequest(`/api/admin/users/${u.id}/role`, {
                                    method: 'POST',
                                    body: { role: e.target.value, permissions: ['moderation', 'support'] },
                                  }),
                                `Updated role for ${u.email}`
                              )
                            }
                            className="px-2 py-1 border border-slate-200 rounded bg-white"
                          >
                            <option value="member">member</option>
                            <option value="business">business</option>
                            <option value="admin">admin</option>
                          </select>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'businesses' && (
        <div className="space-y-4">
          {businesses.length === 0 ? (
            <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-xs text-slate-500">
              No registered business accounts yet.
            </div>
          ) : (
            businesses.map((b) => (
              <div key={b.id} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#0B192C]">{b.business_name}</h3>
                    <p className="text-xs text-slate-500">
                      {b.contact_person} · {b.business_email} · {b.country_code} · Status: <span className="font-semibold capitalize">{b.verification_status}</span>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleAction(
                          () => apiRequest(`/api/admin/businesses/${b.id}/verify`, { method: 'POST', body: { decision: 'verified', notes: modNotes[b.id] || 'Verified' } }),
                          `Verified ${b.business_name}`
                        )
                      }
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                    >
                      Approve Verification
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleAction(
                          () => apiRequest(`/api/admin/businesses/${b.id}/verify`, { method: 'POST', body: { decision: 'rejected', notes: modNotes[b.id] || 'Insufficient documentation' } }),
                          `Rejected ${b.business_name}`
                        )
                      }
                      className="px-3 py-1.5 text-xs font-semibold text-red-700 border border-red-200 rounded-lg"
                    >
                      Reject
                    </button>
                  </div>
                </div>
                {b.registration_number && (
                  <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded border border-slate-200">
                    Reg: {b.registration_number} {b.tax_id ? `· Tax ID: ${b.tax_id}` : ''} — {b.document_notes}
                  </p>
                )}
                <input
                  type="text"
                  placeholder="Optional review note..."
                  value={modNotes[b.id] || ''}
                  onChange={(e) => setModNotes({ ...modNotes, [b.id]: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            ))
          )}
        </div>
      )}

      {section === 'campaigns' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Tasks &amp; Campaign Moderation</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Edit any existing task (including initial sample tasks), publish a new task directly, or pause/remove tasks.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (editingCampaignId === '__new__' ? setEditingCampaignId(null) : openNewCampaign())}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {editingCampaignId === '__new__' ? 'Close New Task Form' : 'Create New Task'}
            </button>
          </div>

          {editingCampaignId && (
            <form onSubmit={handleSaveCampaignForm} className="bg-white p-6 rounded-xl border border-slate-300 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-display text-base font-bold text-[#0B192C]">
                  {editingCampaignId === '__new__' ? 'Create & Publish New Task' : 'Edit Task & Campaign Details'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingCampaignId(null)}
                  className="text-xs font-medium text-slate-500 hover:text-[#0B192C]"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Campaign Label *</label>
                  <input
                    type="text"
                    required
                    value={campForm.campaignName}
                    onChange={(e) => setCampForm({ ...campForm, campaignName: e.target.value })}
                    placeholder="e.g. Mobile App Feedback Study"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Category *</label>
                  <select
                    value={campForm.categorySlug}
                    onChange={(e) => setCampForm({ ...campForm, categorySlug: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {bootstrap.categories.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>{cat.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="text-xs">
                <label className="block font-medium text-slate-700 mb-1">Public Task Title *</label>
                <input
                  type="text"
                  required
                  value={campForm.taskTitle}
                  onChange={(e) => setCampForm({ ...campForm, taskTitle: e.target.value })}
                  placeholder="Title shown to members on Browse Opportunities"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="text-xs">
                <label className="block font-medium text-slate-700 mb-1">Task Description *</label>
                <textarea
                  rows={2}
                  required
                  value={campForm.taskDescription}
                  onChange={(e) => setCampForm({ ...campForm, taskDescription: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="text-xs">
                <label className="block font-medium text-slate-700 mb-1">Step-by-Step Instructions *</label>
                <textarea
                  rows={3}
                  required
                  value={campForm.instructions}
                  onChange={(e) => setCampForm({ ...campForm, instructions: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Required Evidence *</label>
                  <input
                    type="text"
                    required
                    value={campForm.requiredEvidence}
                    onChange={(e) => setCampForm({ ...campForm, requiredEvidence: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Eligibility Rules</label>
                  <input
                    type="text"
                    value={campForm.eligibilityRules}
                    onChange={(e) => setCampForm({ ...campForm, eligibilityRules: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="text-xs">
                <label className="block font-medium text-slate-700 mb-1.5">Eligible Countries *</label>
                <div className="flex flex-wrap gap-2">
                  {bootstrap.countries.map((ct) => {
                    const selected = campForm.eligibleCountries.includes(ct.code);
                    return (
                      <button
                        key={ct.code}
                        type="button"
                        onClick={() => toggleFormCountry(ct.code)}
                        className={`px-2.5 py-1 rounded-md border ${
                          selected ? 'bg-[#0B192C] text-white border-[#0B192C]' : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {ct.code}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Currency</label>
                  <select
                    value={campForm.currencyCode}
                    onChange={(e) => setCampForm({ ...campForm, currencyCode: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {bootstrap.currencies.map((cur) => (
                      <option key={cur.code} value={cur.code}>{cur.code}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Reward / Task</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.10"
                    required
                    value={campForm.rewardMajor}
                    onChange={(e) => setCampForm({ ...campForm, rewardMajor: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Total Slots</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={campForm.requiredCompletions}
                    onChange={(e) => setCampForm({ ...campForm, requiredCompletions: Math.max(1, Number(e.target.value)) })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Est. Minutes</label>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    required
                    value={campForm.estimatedMinutes}
                    onChange={(e) => setCampForm({ ...campForm, estimatedMinutes: Math.max(1, Number(e.target.value)) })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                {editingCampaignId !== '__new__' && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Task Status</label>
                    <select
                      value={campForm.campaignStatus}
                      onChange={(e) => setCampForm({ ...campForm, campaignStatus: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="active">Active</option>
                      <option value="paused">Paused</option>
                      <option value="completed">Closed</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-6 text-xs pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={campForm.isFeatured}
                    onChange={(e) => setCampForm({ ...campForm, isFeatured: e.target.checked })}
                  />
                  <span>Featured / Promoted Task</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={campForm.isDemoData}
                    onChange={(e) => setCampForm({ ...campForm, isDemoData: e.target.checked })}
                  />
                  <span>Label as Demonstration Sample (uncheck for Live Task)</span>
                </label>
              </div>

              <div className="flex items-center gap-3 pt-2 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                >
                  {busy ? 'Saving...' : editingCampaignId === '__new__' ? 'Publish Task Now' : 'Save Task Changes'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCampaignId(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {campaigns.map((c) => (
            <div key={c.id} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">
                    {c.business_name} · {c.category_name} · {c.is_demo_data ? 'Demonstration Sample' : 'Live Campaign'}
                  </p>
                  <h3 className="font-display text-base font-bold text-[#0B192C] mt-0.5">{c.campaign_name}</h3>
                  <p className="text-xs text-slate-600 mt-1">{c.task_title} — {c.task_description}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Moderation: <span className="font-semibold capitalize">{c.moderation_status}</span> · Funding: <span className="font-semibold capitalize">{c.funding_status}</span> · Status: <span className="font-semibold capitalize">{c.campaign_status}</span>
                  </p>
                </div>
                <div className="font-mono text-xs text-right tabular-nums shrink-0">
                  <p className="font-semibold">{formatMoney(c.reward_per_task_minor, c.currency_code, bootstrap.currencies)} × {c.required_completions}</p>
                  <p className="text-slate-500">Total: {formatMoney(c.total_payable_minor, c.currency_code, bootstrap.currencies)}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openEditCampaign(c)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B192C] border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit Task
                </button>

                {c.moderation_status === 'approved' && c.funding_status === 'funded' && (c.campaign_status === 'active' || c.campaign_status === 'paused') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleAction(
                        () =>
                          apiRequest(`/api/admin/campaigns/${c.id}`, {
                            method: 'PUT',
                            body: { campaignStatus: c.campaign_status === 'active' ? 'paused' : 'active' },
                          }),
                        c.campaign_status === 'active' ? `Paused "${c.task_title}"` : `Activated "${c.task_title}"`
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                  >
                    {c.campaign_status === 'active' ? 'Pause Task' : 'Resume Task'}
                  </button>
                )}

                {(Boolean(c.is_demo_data) || c.funding_status !== 'funded') && (
                  confirmDeleteId === c.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleAction(async () => {
                            await apiRequest(`/api/admin/campaigns/${c.id}`, { method: 'DELETE' });
                            setConfirmDeleteId(null);
                          }, `Removed "${c.task_title}"`)
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap"
                      >
                        Confirm Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 text-xs text-slate-600 border border-slate-200 rounded-lg"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDeleteId(c.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  )
                )}
              </div>

              {c.moderation_status === 'pending_review' && (
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    placeholder="Moderation note..."
                    value={modNotes[c.id] || ''}
                    onChange={(e) => setModNotes({ ...modNotes, [c.id]: e.target.value })}
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleAction(
                        () => apiRequest(`/api/admin/campaigns/${c.id}/moderate`, { method: 'POST', body: { decision: 'approved', notes: modNotes[c.id] || 'Approved' } }),
                        `Approved campaign "${c.campaign_name}"`
                      )
                    }
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                  >
                    Approve Campaign
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleAction(
                        () => apiRequest(`/api/admin/campaigns/${c.id}/moderate`, { method: 'POST', body: { decision: 'rejected', notes: modNotes[c.id] || 'Does not meet task policy' } }),
                        `Rejected campaign "${c.campaign_name}"`
                      )
                    }
                    className="px-4 py-1.5 text-xs font-semibold text-red-700 border border-red-200 rounded-lg"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {section === 'submissions' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Recent Member Submissions</h2>
          </div>
          {submissions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No submissions yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Member</th>
                    <th className="px-4 py-3 font-medium">Task / Business</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Reward</th>
                    <th className="px-4 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {submissions.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-medium">{s.member_name}</td>
                      <td className="px-4 py-3">
                        <p>{s.task_title} ({s.business_name})</p>
                        {s.submission_text && <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">{s.submission_text}</p>}
                      </td>
                      <td className="px-4 py-3 capitalize">{String(s.status).replace('_', ' ')}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatMoney(s.reward_minor, s.currency_code, bootstrap.currencies)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {['pending_review', 'under_review'].includes(s.status) ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleAction(
                                  () => apiRequest(`/api/admin/submissions/${s.id}/review`, { method: 'POST', body: { decision: 'approve' } }),
                                  `Approved submission and credited ${s.member_name}`
                                )
                              }
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap"
                            >
                              Approve &amp; Credit
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleAction(
                                  () =>
                                    apiRequest(`/api/admin/submissions/${s.id}/review`, {
                                      method: 'POST',
                                      body: { decision: 'reject', rejectionReason: 'Insufficient evidence provided' },
                                    }),
                                  `Rejected submission from ${s.member_name}`
                                )
                              }
                              className="px-2.5 py-1 text-[11px] font-medium text-red-700 border border-red-200 rounded hover:bg-red-50 whitespace-nowrap"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">Reviewed</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {section === 'withdrawals' && (
        <div className="space-y-6">
          {/* Sub-navigation between Member Withdrawals and Admin/Owner Treasury Withdrawal */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setWdSubTab('members')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                  wdSubTab === 'members'
                    ? 'bg-[#0B192C] text-white border-[#0B192C]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Member Payout Queue ({withdrawals.length})
              </button>
              <button
                type="button"
                onClick={() => setWdSubTab('treasury')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                  wdSubTab === 'treasury'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Admin / Owner Treasury Withdrawal
              </button>
            </div>

            {wdSubTab === 'members' && isOwner && geoData?.countries?.some((c: any) => !c.payout_supported) && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleAction(
                    () => apiRequest('/api/admin/countries/enable-sandbox-payouts', { method: 'POST' }),
                    'Enabled Sandbox payout rails across all remaining countries.'
                  )
                }
                className="px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
              >
                Enable Sandbox Payouts (All Countries)
              </button>
            )}
          </div>

          {wdSubTab === 'members' && (() => {
            const activeStatuses = ['pending', 'under_review', 'approved', 'processing'];
            const pendingCount = withdrawals.filter((w) => ['pending', 'under_review'].includes(w.status)).length;
            const approvedProcessingCount = withdrawals.filter((w) => ['approved', 'processing'].includes(w.status)).length;
            const paidCount = withdrawals.filter((w) => w.status === 'paid').length;
            const searchLower = wdSearch.trim().toLowerCase();

            const filteredWithdrawals = withdrawals.filter((w) => {
              if (wdStatusFilter === 'active' && !activeStatuses.includes(w.status)) return false;
              if (wdStatusFilter !== 'all' && wdStatusFilter !== 'active' && w.status !== wdStatusFilter) return false;
              if (!searchLower) return true;
              return (
                String(w.request_ref || '').toLowerCase().includes(searchLower) ||
                String(w.member_name || '').toLowerCase().includes(searchLower) ||
                String(w.member_email || '').toLowerCase().includes(searchLower) ||
                String(w.country_code || '').toLowerCase().includes(searchLower) ||
                String(w.payout_method || '').toLowerCase().includes(searchLower)
              );
            });

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <p className="text-xs text-slate-500">Needs Review</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{pendingCount}</p>
                  </div>
                  <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <p className="text-xs text-slate-500">Approved / Processing</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{approvedProcessingCount}</p>
                  </div>
                  <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <p className="text-xs text-slate-500">Confirmed Paid</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">{paidCount}</p>
                  </div>
                  <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <p className="text-xs text-slate-500">Total Requests</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{withdrawals.length}</p>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      ['all', 'All'],
                      ['active', 'Open Queue'],
                      ['pending', 'Pending'],
                      ['under_review', 'Under Review'],
                      ['approved', 'Approved'],
                      ['processing', 'Processing'],
                      ['paid', 'Paid'],
                      ['rejected', 'Rejected'],
                    ].map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setWdStatusFilter(val)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                          wdStatusFilter === val
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={wdSearch}
                    onChange={(e) => setWdSearch(e.target.value)}
                    placeholder="Search ref, member, email, country..."
                    className="sm:w-64 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>

                {filteredWithdrawals.length === 0 ? (
                  <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-xs text-slate-500">
                    No withdrawal requests match the current filter.
                  </div>
                ) : (
                  filteredWithdrawals.map((w) => {
                    const details = w.payoutDetails || {};
                    const isFinal = ['paid', 'rejected', 'failed', 'cancelled'].includes(w.status);
                    return (
                      <div key={w.id} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="space-y-1">
                            <p className="font-mono text-xs text-slate-500">
                              {w.request_ref} · {String(w.created_at).slice(0, 16).replace('T', ' ')} · Country: {w.country_code}
                            </p>
                            <p className="text-sm font-semibold text-[#0B192C]">
                              {w.member_name} <span className="font-normal text-slate-500">({w.member_email})</span>
                            </p>
                            {Boolean(w.risk_flag) && (
                              <p className="text-xs text-amber-800 font-medium">Risk Check: {w.risk_notes}</p>
                            )}
                          </div>
                          <div className="sm:text-right">
                            <p className="font-mono text-xl font-bold text-[#0B192C] tabular-nums">
                              {formatMoney(w.amount_minor, w.currency_code, bootstrap.currencies)}
                            </p>
                            <span
                              className={`text-xs font-semibold capitalize ${
                                w.status === 'paid'
                                  ? 'text-emerald-700'
                                  : ['rejected', 'failed', 'cancelled'].includes(w.status)
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {String(w.status).replace('_', ' ')}
                            </span>
                          </div>
                        </div>

                        {/* Unmasked Payout Destination Details for Admin Verification */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                          <div>
                            <p className="text-[11px] text-slate-500">Payout Method</p>
                            <p className="font-semibold text-[#0B192C] mt-0.5">{w.payout_method}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Account Holder</p>
                            <p className="font-semibold text-[#0B192C] mt-0.5">{details.accountName || '—'}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Account / IBAN / Wallet ID</p>
                            <p className="font-mono font-semibold text-[#0B192C] mt-0.5 break-all">
                              {details.accountNumber || details.accountEmail || w.payout_details_masked}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Bank / Network · Member Wallet</p>
                            <p className="font-medium text-[#0B192C] mt-0.5">
                              {details.bankOrNetwork || '—'} · Avail{' '}
                              <span className="font-mono tabular-nums">
                                {formatMoney(w.wallet_available_minor ?? 0, w.currency_code, bootstrap.currencies)}
                              </span>
                            </p>
                          </div>
                        </div>

                        {w.provider_payout_ref && (
                          <p className="text-xs font-mono text-emerald-800">
                            Confirmed Settlement Reference: {w.provider_payout_ref}
                          </p>
                        )}

                        {!isFinal && (
                          <div className="space-y-2.5 pt-2 border-t border-slate-100">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  placeholder="Transfer / Settlement Ref (required for Confirm Paid)..."
                                  value={wdRefs[w.id] || ''}
                                  onChange={(e) => setWdRefs({ ...wdRefs, [w.id]: e.target.value })}
                                  className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setWdRefs({
                                      ...wdRefs,
                                      [w.id]: `SBX-PAY-${String(w.request_ref || w.id).slice(-8)}`,
                                    })
                                  }
                                  className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                                >
                                  Sandbox Ref
                                </button>
                              </div>
                              <input
                                type="text"
                                placeholder="Admin review note..."
                                value={wdNotes[w.id] || ''}
                                onChange={(e) => setWdNotes({ ...wdNotes, [w.id]: e.target.value })}
                                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                              />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {w.status === 'pending' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    handleAction(
                                      () =>
                                        apiRequest(`/api/admin/withdrawals/${w.id}/decision`, {
                                          method: 'POST',
                                          body: { decision: 'under_review', note: wdNotes[w.id] || 'Placed under manual review' },
                                        }),
                                      `Moved ${w.request_ref} to Under Review`
                                    )
                                  }
                                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
                                >
                                  Mark Under Review
                                </button>
                              )}
                              {w.status !== 'approved' && w.status !== 'processing' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    handleAction(
                                      () =>
                                        apiRequest(`/api/admin/withdrawals/${w.id}/decision`, {
                                          method: 'POST',
                                          body: { decision: 'approved', note: wdNotes[w.id] || 'Approved for settlement' },
                                        }),
                                      `Approved ${w.request_ref}`
                                    )
                                  }
                                  className="px-3 py-1.5 text-xs font-semibold text-[#0B192C] border border-slate-300 hover:bg-slate-50 rounded-lg"
                                >
                                  Approve
                                </button>
                              )}
                              {w.status !== 'processing' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    handleAction(
                                      () =>
                                        apiRequest(`/api/admin/withdrawals/${w.id}/decision`, {
                                          method: 'POST',
                                          body: { decision: 'processing', note: wdNotes[w.id] || 'Transfer initiated to payout rail' },
                                        }),
                                      `Marked ${w.request_ref} as Processing`
                                    )
                                  }
                                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
                                >
                                  Mark Processing
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleAction(
                                    () =>
                                      apiRequest(`/api/admin/withdrawals/${w.id}/decision`, {
                                        method: 'POST',
                                        body: {
                                          decision: 'paid',
                                          providerPayoutRef: wdRefs[w.id] || '',
                                          note: wdNotes[w.id] || 'Provider settlement confirmed',
                                        },
                                      }),
                                    `Confirmed ${w.request_ref} as Paid`
                                  )
                                }
                                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                              >
                                Confirm Paid
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleAction(
                                    () =>
                                      apiRequest(`/api/admin/withdrawals/${w.id}/decision`, {
                                        method: 'POST',
                                        body: { decision: 'rejected', note: wdNotes[w.id] || 'Rejected during review' },
                                      }),
                                    `Rejected ${w.request_ref} and restored member wallet balance`
                                  )
                                }
                                className="px-3 py-1.5 text-xs font-semibold text-red-700 border border-red-200 hover:bg-red-50 rounded-lg"
                              >
                                Reject &amp; Refund Balance
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => setExpandedAdminWdId(expandedAdminWdId === w.id ? null : w.id)}
                            className="text-[11px] font-medium text-slate-600 hover:text-[#0B192C]"
                          >
                            {expandedAdminWdId === w.id ? 'Hide Review History' : `View Review History (${(w.reviewHistory || []).length})`}
                          </button>
                        </div>

                        {expandedAdminWdId === w.id && (
                          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                            {(w.reviewHistory || []).map((ev: any, idx: number) => (
                              <div key={idx} className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-slate-400">{String(ev.at || '').slice(0, 19).replace('T', ' ')}</span>
                                <span className="font-semibold capitalize text-[#0B192C]">{String(ev.status || '').replace('_', ' ')}</span>
                                <span>— {ev.note || 'Updated'}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            );
          })()}

          {wdSubTab === 'treasury' && (
            !isOwner ? (
              <div className="bg-white p-8 rounded-xl border border-slate-200 text-xs text-slate-600 space-y-2">
                <p className="font-display text-base font-semibold text-[#0B192C]">Platform Owner Access Required</p>
                <p>
                  Only the Platform Owner account can withdraw accumulated platform commission, subscription, featured placement, and external provider revenue from the Treasury. Delegated administrators can review and settle the Member Payout Queue above.
                </p>
              </div>
            ) : treasuryData && (() => {
              const selectedCurrencySummary =
                (treasuryData.summaryByCurrency || []).find((s: any) => s.currencyCode === trCurrency) ||
                { currencyCode: trCurrency, grossEarnedMinor: 0, withdrawnMinor: 0, availableMinor: 0, buckets: {} };

              return (
                <div className="space-y-6">
                  <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-4 text-xs text-emerald-950">
                    <p className="font-semibold">Ring-Fenced Treasury Accounting</p>
                    <p className="mt-1 text-emerald-900">
                      You can withdraw net earned platform revenue (Campaign Commissions, Business Subscriptions, Featured Fees, and Provider Share). Member reward balances and Business Escrow pools are strictly isolated and cannot be drawn from Treasury.
                    </p>
                  </div>

                  {/* Per-currency treasury balances */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {(treasuryData.summaryByCurrency || []).map((curSum: any) => (
                      <div key={curSum.currencyCode} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-bold text-[#0B192C]">{curSum.currencyCode} Treasury</span>
                          <span className="text-[11px] text-slate-500">Available to Withdraw</span>
                        </div>
                        <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                          {formatMoney(curSum.availableMinor, curSum.currencyCode, bootstrap.currencies)}
                        </p>
                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                          <div>
                            <p className="text-slate-500">Gross Platform Earned</p>
                            <p className="font-mono font-semibold text-[#0B192C] tabular-nums">
                              {formatMoney(curSum.grossEarnedMinor, curSum.currencyCode, bootstrap.currencies)}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500">Owner Withdrawn</p>
                            <p className="font-mono font-semibold text-[#0B192C] tabular-nums">
                              {formatMoney(curSum.withdrawnMinor, curSum.currencyCode, bootstrap.currencies)}
                            </p>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px] text-slate-600">
                          <div className="flex justify-between">
                            <span>Campaign Commissions</span>
                            <span className="font-mono tabular-nums">{formatMoney(curSum.buckets?.platform_commission?.availableMinor || 0, curSum.currencyCode, bootstrap.currencies)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Subscriptions</span>
                            <span className="font-mono tabular-nums">{formatMoney(curSum.buckets?.subscription_revenue?.availableMinor || 0, curSum.currencyCode, bootstrap.currencies)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Featured Fees</span>
                            <span className="font-mono tabular-nums">{formatMoney(curSum.buckets?.featured_revenue?.availableMinor || 0, curSum.currencyCode, bootstrap.currencies)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>External Providers</span>
                            <span className="font-mono tabular-nums">{formatMoney(curSum.buckets?.provider_revenue?.availableMinor || 0, curSum.currencyCode, bootstrap.currencies)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Withdraw Platform Earnings Form */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const amountMinor = Math.round(Number(trAmount) * 100);
                      handleAction(async () => {
                        await apiRequest('/api/admin/treasury/withdraw', {
                          method: 'POST',
                          body: {
                            amountMinor,
                            currencyCode: trCurrency,
                            payoutMethod: trMethod,
                            accountName: trAccountName,
                            accountNumber: trAccountNumber,
                            bankOrNetwork: trBank,
                            providerPayoutRef: trRef,
                            notes: trNotes,
                            settleImmediately: trSettleNow,
                          },
                        });
                        setTrAmount('');
                        setTrRef('');
                        setTrNotes('');
                      }, 'Platform Owner treasury withdrawal recorded in financial ledger.');
                    }}
                    className="bg-white p-6 rounded-xl border border-slate-200 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-base font-semibold text-[#0B192C]">Withdraw Platform Revenue</h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Records an auditable debit across platform revenue ledger buckets and generates a payout settlement receipt.
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                        Max Available: {formatMoney(selectedCurrencySummary.availableMinor, trCurrency, bootstrap.currencies)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Currency</label>
                        <select
                          value={trCurrency}
                          onChange={(e) => setTrCurrency(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono"
                        >
                          {(treasuryData.summaryByCurrency || []).map((s: any) => (
                            <option key={s.currencyCode} value={s.currencyCode}>
                              {s.currencyCode} (Avail: {formatMoney(s.availableMinor, s.currencyCode, bootstrap.currencies)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block font-medium text-slate-700">Amount ({trCurrency})</label>
                          <button
                            type="button"
                            disabled={selectedCurrencySummary.availableMinor <= 0}
                            onClick={() => setTrAmount((Number(selectedCurrencySummary.availableMinor || 0) / 100).toFixed(2))}
                            className="text-[11px] font-semibold text-emerald-700 hover:underline disabled:text-slate-400"
                          >
                            Max Available
                          </button>
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={trAmount}
                          onChange={(e) => setTrAmount(e.target.value)}
                          placeholder="e.g. 25.00"
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Payout Method</label>
                        <select
                          value={trMethod}
                          onChange={(e) => setTrMethod(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="Bank Wire / ACH (Sandbox)">Bank Wire / ACH (Sandbox)</option>
                          <option value="Stripe / Paystack Business Settlement">Stripe / Paystack Business Settlement</option>
                          <option value="Wise Business Payout">Wise Business Payout</option>
                          <option value="Local Bank / Mobile Money">Local Bank / Mobile Money</option>
                          <option value="Manual Corporate Transfer">Manual Corporate Transfer</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Beneficiary / Account Name</label>
                        <input
                          type="text"
                          required
                          value={trAccountName}
                          onChange={(e) => setTrAccountName(e.target.value)}
                          placeholder="Owner or Company Legal Name"
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Account / IBAN / Wallet ID</label>
                        <input
                          type="text"
                          required
                          value={trAccountNumber}
                          onChange={(e) => setTrAccountNumber(e.target.value)}
                          placeholder="Destination account or IBAN"
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Bank / Institution Name</label>
                        <input
                          type="text"
                          value={trBank}
                          onChange={(e) => setTrBank(e.target.value)}
                          placeholder="e.g. Mercury, Wise, GTBank, Stripe"
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Settlement Mode</label>
                        <select
                          value={trSettleNow ? 'settled' : 'processing'}
                          onChange={(e) => setTrSettleNow(e.target.value === 'settled')}
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="settled">Confirm Settled Immediately (Sandbox / Manual)</option>
                          <option value="processing">Queue as Processing (Confirm Ref Later)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Transfer Reference (Optional)</label>
                        <input
                          type="text"
                          value={trRef}
                          onChange={(e) => setTrRef(e.target.value)}
                          placeholder="Auto-generates if settled now"
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Treasury Note (Optional)</label>
                        <input
                          type="text"
                          value={trNotes}
                          onChange={(e) => setTrNotes(e.target.value)}
                          placeholder="e.g. Monthly revenue sweep"
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={busy || selectedCurrencySummary.availableMinor <= 0}
                      className="px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
                    >
                      Withdraw Platform Earnings
                    </button>
                  </form>

                  {/* Owner Treasury Withdrawal History */}
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200">
                      <h2 className="font-display text-base font-semibold text-[#0B192C]">Admin / Owner Treasury Withdrawal History</h2>
                    </div>
                    {(treasuryData.ownerWithdrawals || []).length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        No treasury withdrawals recorded yet. Once businesses fund campaigns or pay subscription/featured fees, withdrawable revenue appears above.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                            <tr>
                              <th className="px-4 py-3 font-medium">Payout Ref &amp; Date</th>
                              <th className="px-4 py-3 font-medium">Destination</th>
                              <th className="px-4 py-3 font-medium">Revenue Buckets</th>
                              <th className="px-4 py-3 font-medium">Settlement Ref</th>
                              <th className="px-4 py-3 font-medium">Status</th>
                              <th className="px-4 py-3 font-medium text-right">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {treasuryData.ownerWithdrawals.map((ow: any) => (
                              <tr key={ow.id}>
                                <td className="px-4 py-3">
                                  <p className="font-mono font-semibold text-[#0B192C]">{ow.payout_ref}</p>
                                  <p className="text-[11px] text-slate-400">{String(ow.created_at).slice(0, 16).replace('T', ' ')}</p>
                                </td>
                                <td className="px-4 py-3">
                                  <p className="font-medium text-[#0B192C]">{ow.account_name} · {ow.payout_method}</p>
                                  <p className="font-mono text-[11px] text-slate-500">
                                    {ow.payoutDetails?.accountNumber || ow.payout_details_masked}
                                    {ow.payoutDetails?.bankOrNetwork ? ` (${ow.payoutDetails.bankOrNetwork})` : ''}
                                  </p>
                                </td>
                                <td className="px-4 py-3 text-[11px] font-mono text-slate-600">
                                  {(ow.sourceBuckets || [])
                                    .map((sb: any) => `${sb.bucket.replace('_revenue', '').replace('platform_', '')}: ${formatMoney(sb.amountMinor, ow.currency_code, bootstrap.currencies)}`)
                                    .join(', ')}
                                </td>
                                <td className="px-4 py-3 font-mono text-slate-600">
                                  {ow.provider_payout_ref || 'Pending confirmation'}
                                </td>
                                <td className="px-4 py-3">
                                  {ow.status === 'processing' ? (
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="text"
                                        placeholder="Transfer ref..."
                                        value={trProcessingRefs[ow.id] || ''}
                                        onChange={(e) => setTrProcessingRefs({ ...trProcessingRefs, [ow.id]: e.target.value })}
                                        className="w-28 px-2 py-1 text-[11px] border border-slate-200 rounded font-mono"
                                      />
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          handleAction(
                                            () =>
                                              apiRequest(`/api/admin/treasury/withdrawals/${ow.id}/settle`, {
                                                method: 'POST',
                                                body: { providerPayoutRef: trProcessingRefs[ow.id] || '' },
                                              }),
                                            `Settled ${ow.payout_ref}`
                                          )
                                        }
                                        className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 rounded"
                                      >
                                        Settle
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="capitalize font-semibold text-emerald-700">{ow.status}</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right font-mono font-bold text-[#0B192C] tabular-nums">
                                  {formatMoney(ow.amount_minor, ow.currency_code, bootstrap.currencies)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()
          )}
        </div>
      )}

      {section === 'revenue' && isOwner && revenueData && (
        <div className="space-y-6">
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <select value={revCurrency} onChange={(e) => setRevCurrency(e.target.value)} className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white">
                <option value="">All currencies</option>
                {bootstrap.currencies.map((c) => (
                  <option key={c.code} value={c.code}>{c.code}</option>
                ))}
              </select>
              <input type="date" value={revFrom} onChange={(e) => setRevFrom(e.target.value)} className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg" />
              <input type="date" value={revTo} onChange={(e) => setRevTo(e.target.value)} className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setWdSubTab('treasury');
                  setSection('withdrawals');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                <ArrowUpRight className="w-3.5 h-3.5" /> Withdraw Platform Revenue
              </button>
              <button
                type="button"
                onClick={() => downloadCsv('/api/admin/reports/csv', 'earnsphere-financial-ledger.csv')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B192C] border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" /> Export Full Ledger CSV
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              ['Platform Commission Revenue', 'platform_commission'],
              ['Business Subscription Revenue', 'subscription_revenue'],
              ['Featured Placement Revenue', 'featured_revenue'],
              ['External Provider Revenue', 'provider_revenue'],
              ['Business Escrow Liability (Member Pool)', 'business_escrow'],
              ['Member Wallet Obligations', 'member_liability'],
            ].map(([title, bucket]) => {
              const entries = computeBucketNet(bucket);
              return (
                <div key={bucket} className="bg-white p-5 rounded-xl border border-slate-200">
                  <p className="text-xs text-slate-500">{title}</p>
                  {entries.length === 0 ? (
                    <p className="mt-1 font-mono text-xl font-bold text-slate-400 tabular-nums">$0.00</p>
                  ) : (
                    entries.map(([cur, val]) => (
                      <p key={cur} className="mt-1 font-mono text-xl font-bold text-[#0B192C] tabular-nums">
                        {formatMoney(val, cur, bootstrap.currencies)}
                      </p>
                    ))
                  )}
                </div>
              );
            })}
          </div>

          {/* Traceable Wallet Adjustment (never silent!) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAction(
                () =>
                  apiRequest('/api/admin/wallet-adjustment', {
                    method: 'POST',
                    body: {
                      userId: adjUserId,
                      direction: adjDir,
                      amountMinor: Math.round(Number(adjAmountMajor) * 100),
                      reason: adjReason,
                    },
                  }),
                'Traceable wallet adjustment recorded in financial ledger.'
              );
            }}
            className="bg-white p-6 rounded-xl border border-slate-200 space-y-4"
          >
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Traceable Owner Wallet Adjustment</h2>
            <p className="text-xs text-slate-500">Every manual adjustment creates an immutable ledger entry, wallet transaction, and audit log record.</p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select required value={adjUserId} onChange={(e) => setAdjUserId(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
                <option value="">Select user...</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.full_name} ({u.email})</option>
                ))}
              </select>
              <select value={adjDir} onChange={(e) => setAdjDir(e.target.value as 'credit' | 'debit')} className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
                <option value="credit">Credit (+)</option>
                <option value="debit">Debit (-)</option>
              </select>
              <input type="number" step="0.01" min="0.01" required value={adjAmountMajor} onChange={(e) => setAdjAmountMajor(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono" />
              <input type="text" required minLength={8} placeholder="Mandatory audit reason..." value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] rounded-lg">
              Record Ledger Adjustment
            </button>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Immutable Financial Ledger</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Ledger Ref</th>
                    <th className="px-4 py-3 font-medium">Bucket</th>
                    <th className="px-4 py-3 font-medium">Dir</th>
                    <th className="px-4 py-3 font-medium">Description</th>
                    <th className="px-4 py-3 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {revenueData.ledgerEntries.map((l: any) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2.5 font-mono">{l.ledger_ref}</td>
                      <td className="px-4 py-2.5 font-mono">{l.account_bucket}</td>
                      <td className="px-4 py-2.5 capitalize">{l.direction}</td>
                      <td className="px-4 py-2.5">{l.description}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatMoney(l.amount_minor, l.currency_code, bootstrap.currencies)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {section === 'geo' && geoData && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0B192C]">Live Timestamped Exchange Rates (Base: USD)</h2>
                <p className="text-xs text-slate-500">Fetched from reputable exchange-rate API — never hardcoded.</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleAction(
                    () => apiRequest('/api/public/exchange-rates/refresh', { method: 'POST' }),
                    'Refreshed live exchange rates.'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B192C] rounded-lg"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Live Rates
              </button>
            </div>
            {geoData.rates.length === 0 ? (
              <p className="text-xs text-amber-800">No cached exchange rates stored yet. Click Refresh Live Rates above.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                {geoData.rates.map((r: any) => (
                  <div key={r.target_currency} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="font-mono font-bold text-[#0B192C]">1 USD = {r.rate} {r.target_currency}</p>
                    <p className="text-[11px] text-slate-500 mt-1">{r.source} · {r.fetched_at.slice(0, 16)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Country &amp; Payout Rail Controls</h2>
              <p className="text-xs text-slate-500 mt-1">
                Owner tip: Click any country&apos;s payout rail button below to enable Sandbox payout rails for member withdrawal testing without external keys.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Country</th>
                    <th className="px-4 py-3 font-medium">Currency</th>
                    <th className="px-4 py-3 font-medium">Access</th>
                    <th className="px-4 py-3 font-medium">Payout Rails</th>
                    <th className="px-4 py-3 font-medium">Compliance Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {geoData.countries.map((c: any) => (
                    <tr key={c.code}>
                      <td className="px-4 py-3 font-semibold">{c.name} ({c.code})</td>
                      <td className="px-4 py-3 font-mono">{c.default_currency}</td>
                      <td className="px-4 py-3">
                        {isOwner ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleAction(
                                () =>
                                  apiRequest(`/api/admin/countries/${c.code}`, {
                                    method: 'PUT',
                                    body: { isEnabled: !c.is_enabled, payoutSupported: Boolean(c.payout_supported), payoutMethods: c.payout_methods },
                                  }),
                                `Updated access for ${c.name}`
                              )
                            }
                            className={`px-2.5 py-1 rounded border ${c.is_enabled ? 'border-emerald-300 text-emerald-800' : 'border-red-300 text-red-800'}`}
                          >
                            {c.is_enabled ? 'Enabled' : 'Restricted'}
                          </button>
                        ) : (
                          <span>{c.is_enabled ? 'Enabled' : 'Restricted'}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {isOwner ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleAction(
                                () =>
                                  apiRequest(`/api/admin/countries/${c.code}`, {
                                    method: 'PUT',
                                    body: {
                                      isEnabled: Boolean(c.is_enabled),
                                      payoutSupported: !c.payout_supported,
                                      payoutMethods: !c.payout_supported ? ['Bank Transfer (Sandbox/Verified)'] : [],
                                    },
                                  }),
                                `Updated payout rail status for ${c.name}`
                              )
                            }
                            className={`px-2.5 py-1 rounded border ${c.payout_supported ? 'border-emerald-300 text-emerald-800' : 'border-slate-300 text-slate-600'}`}
                          >
                            {c.payout_supported ? `Active (${c.payout_methods.join(', ')})` : 'Disabled (Enable Payouts)'}
                          </button>
                        ) : (
                          <span>{c.payout_supported ? 'Active' : 'Not configured'}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500 max-w-xs">{c.compliance_notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {section === 'providers' && providerData && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">External Task-Provider Integrations</h2>
            <p className="text-xs text-slate-500">
              Providers remain disabled until commercial agreements and S2S webhook secrets are verified.
            </p>
            <div className="space-y-3">
              {providerData.providers.map((p: any) => (
                <div key={p.id} className="p-4 rounded-lg border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#0B192C]">{p.provider_name}</p>
                    <p className="text-slate-500 mt-0.5">
                      Share: {p.commission_share_pct}% · Required secrets: {p.requiredCredentials.join(', ')}
                    </p>
                    <p className="text-slate-500 mt-0.5">{p.notes}</p>
                  </div>
                  {isOwner && (
                    <select
                      value={p.status}
                      onChange={(e) =>
                        handleAction(
                          () => apiRequest(`/api/admin/providers/${p.id}`, { method: 'PUT', body: { status: e.target.value, commissionSharePct: p.commission_share_pct, trackingUrlTemplate: p.tracking_url_template } }),
                          `Updated ${p.provider_name}`
                        )
                      }
                      className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="disabled">Disabled</option>
                      <option value="sandbox">Sandbox Testing</option>
                      <option value="configured">Configured (Live)</option>
                    </select>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Subscription Plans Configuration</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {plans.map((pl) => (
                <div key={pl.id} className="p-4 rounded-lg border border-slate-200 text-xs space-y-2">
                  <p className="font-bold text-sm text-[#0B192C]">{pl.name}</p>
                  <p className="font-mono text-base font-semibold">{formatMoney(pl.price_minor, pl.currency_code, bootstrap.currencies)} / {pl.billing_period}</p>
                  <p className="text-slate-600">Campaign limit: {pl.max_active_campaigns}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-3">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Referral Activity ({referrals.length})</h2>
            {referrals.length === 0 ? (
              <p className="text-xs text-slate-500">No referral activity recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-4 py-2 font-medium">Referrer</th>
                      <th className="px-4 py-2 font-medium">Referred Member</th>
                      <th className="px-4 py-2 font-medium">Status</th>
                      <th className="px-4 py-2 font-medium text-right">Reward</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {referrals.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2">{r.referrer_name}</td>
                        <td className="px-4 py-2">{r.referred_name}</td>
                        <td className="px-4 py-2 capitalize">{r.status}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">{formatMoney(r.reward_amount_minor, r.currency_code, bootstrap.currencies)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'support' && supportData && (
        <div className="space-y-6">
          <div className="space-y-4">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Member &amp; Business Support Tickets</h2>
            {supportData.tickets.length === 0 ? (
              <div className="bg-white p-8 rounded-xl border border-slate-200 text-xs text-slate-500 text-center">No support tickets open.</div>
            ) : (
              supportData.tickets.map((t: any) => (
                <div key={t.id} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3 text-xs">
                  <div className="flex justify-between">
                    <span className="font-mono text-slate-500">{t.ticket_ref} · {t.requester_name} ({t.requester_email})</span>
                    <span className="font-semibold capitalize">{t.status.replace('_', ' ')}</span>
                  </div>
                  <p className="font-semibold text-sm text-[#0B192C]">{t.subject}</p>
                  <p className="text-slate-600">{t.description}</p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Write admin reply..."
                      value={replyTexts[t.id] || ''}
                      onChange={(e) => setReplyTexts({ ...replyTexts, [t.id]: e.target.value })}
                      className="flex-1 px-3 py-1.5 border border-slate-200 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          () => apiRequest(`/api/admin/support/${t.id}/reply`, { method: 'POST', body: { message: replyTexts[t.id], status: 'resolved' } }),
                          `Replied and resolved ${t.ticket_ref}`
                        )
                      }
                      className="px-3.5 py-1.5 font-semibold text-white bg-[#0B192C] rounded-lg"
                    >
                      Reply &amp; Resolve
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 font-display text-sm font-semibold text-[#0B192C]">
              Public Contact Form Inquiries ({supportData.contactMessages.length})
            </div>
            {supportData.contactMessages.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">No public contact messages yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {supportData.contactMessages.map((m: any) => (
                  <div key={m.id} className="p-4 text-xs">
                    <p className="font-semibold text-[#0B192C]">{m.subject} — {m.name} ({m.email})</p>
                    <p className="text-slate-600 mt-1">{m.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'audit' && auditData && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Administrative Security Audit Logs</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Timestamp</th>
                    <th className="px-4 py-3 font-medium">Actor</th>
                    <th className="px-4 py-3 font-medium">Action</th>
                    <th className="px-4 py-3 font-medium">Target</th>
                    <th className="px-4 py-3 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditData.logs.map((l: any) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{l.created_at.slice(0, 19).replace('T', ' ')}</td>
                      <td className="px-4 py-2.5">{l.actor_name || l.actor_user_id} ({l.actor_role})</td>
                      <td className="px-4 py-2.5 font-mono font-semibold">{l.action}</td>
                      <td className="px-4 py-2.5 font-mono">{l.target_type}:{l.target_id}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-500 max-w-xs truncate">{l.details_json}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-[#0B192C]">Email Outbox (Sandbox Preview / SMTP Queue)</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {auditData.outbox.map((m: any) => (
                <div key={m.id} className="p-4 text-xs">
                  <p className="font-semibold text-[#0B192C]">{m.subject} → {m.recipient_email}</p>
                  <p className="text-slate-500 font-mono mt-0.5">Mode: {m.delivery_mode} · {m.created_at}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {section === 'settings' && settingsData && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Platform Commercial &amp; CMS Settings</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Campaign Commission (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="50"
                  disabled={!isOwner}
                  value={editSettings.platform_commission_pct ?? 20}
                  onChange={(e) => setEditSettings({ ...editSettings, platform_commission_pct: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Featured Fee (USD minor units)</label>
                <input
                  type="number"
                  min="0"
                  disabled={!isOwner}
                  value={editSettings.featured_campaign_fee_minor ?? 2500}
                  onChange={(e) => setEditSettings({ ...editSettings, featured_campaign_fee_minor: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Referral Bonus (USD minor units)</label>
                <input
                  type="number"
                  min="0"
                  disabled={!isOwner}
                  value={editSettings.referral_reward_minor ?? 150}
                  onChange={(e) => setEditSettings({ ...editSettings, referral_reward_minor: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Platform Announcement Banner</label>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={editSettings.announcement_banner ?? ''}
                  onChange={(e) => setEditSettings({ ...editSettings, announcement_banner: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex flex-wrap gap-6 pt-1">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!isOwner}
                    checked={Boolean(editSettings.referral_enabled)}
                    onChange={(e) => setEditSettings({ ...editSettings, referral_enabled: e.target.checked })}
                  />
                  <span>Referrals Enabled</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!isOwner}
                    checked={Boolean(editSettings.sandbox_payments_enabled)}
                    onChange={(e) => setEditSettings({ ...editSettings, sandbox_payments_enabled: e.target.checked })}
                  />
                  <span>Sandbox Test Checkout Enabled</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!isOwner}
                    checked={editSettings.auto_settle_withdrawals === undefined ? true : Boolean(editSettings.auto_settle_withdrawals)}
                    onChange={(e) => setEditSettings({ ...editSettings, auto_settle_withdrawals: e.target.checked })}
                  />
                  <span>Auto-Confirm &amp; Send Member Withdrawals Immediately</span>
                </label>
              </div>
            </div>

            {isOwner && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleAction(
                    () => apiRequest('/api/admin/settings', { method: 'PUT', body: { settings: editSettings } }),
                    'Platform settings updated and logged.'
                  )
                }
                className="px-5 py-2 text-xs font-semibold text-white bg-[#0B192C] rounded-lg"
              >
                Save Platform Settings
              </button>
            )}
          </div>

          {isOwner && (
            <div className="bg-slate-900 text-slate-100 p-6 rounded-xl border border-slate-800 space-y-2 text-xs">
              <h2 className="font-display text-base font-semibold text-white">Private Platform Owner Portal</h2>
              <p className="text-slate-300 leading-relaxed">
                Platform Owner access has been removed from all public menus and login screens. Use your private URL path whenever you need to open the Owner Portal directly after signing out:
              </p>
              <div className="p-3 rounded-lg bg-slate-800/80 border border-slate-700 font-mono text-emerald-300 break-all">
                {typeof window !== 'undefined' ? `${window.location.origin}/?portal=owner` : '/?portal=owner'}
                <span className="text-slate-400"> (or /owner-portal)</span>
              </div>
              <p className="text-slate-400">
                Your session stays signed in automatically across browser refreshes and server restarts for up to 30 days until you click Log Out.
              </p>
            </div>
          )}

          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-3 text-xs">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">External Integration &amp; Launch-Readiness Checklist</h2>
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
              <span className="font-semibold">No API Keys Required for Sandbox Mode:</span> User accounts, email verification previews, campaign moderation, Sandbox escrow funding, task approvals, financial ledger accounting, and withdrawal reviews all operate locally with zero external keys. Live payment gateway keys are optional for production rollout.
            </div>
            <ul className="space-y-2 text-slate-700 pt-1">
              <li>Stripe (US/UK/EU/CA): {settingsData.envStatus.stripeConfigured ? 'Connected' : 'Optional for live billing — Sandbox Test Checkout is active'}</li>
              <li>Paystack (NG/GH/ZA): {settingsData.envStatus.paystackConfigured ? 'Connected' : 'Optional for live billing — Sandbox Test Checkout is active'}</li>
              <li>Flutterwave (NG/GH/KE/ZA): {settingsData.envStatus.flutterwaveConfigured ? 'Connected' : 'Optional for live billing — Sandbox Test Checkout is active'}</li>
              <li>Transactional Email (SMTP): {settingsData.envStatus.smtpConfigured ? 'Connected' : 'Active via local Sandbox Email Outbox (no SMTP key required)'}</li>
              <li>Live Exchange Rates: Active via timestamped open.er-api.com lookup (no API key required)</li>
              <li>Database Engine: Embedded SQLite relational ledger active locally (zero external DB setup required)</li>
            </ul>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
