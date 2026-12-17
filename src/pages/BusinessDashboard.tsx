import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Building2,
  PlusCircle,
  Megaphone,
  ClipboardList,
  CreditCard,
  Download,
  LifeBuoy,
  Bell,
  AlertCircle,
  CheckCircle2,
  Pencil,
  Trash2,
} from 'lucide-react';
import { PortalShell, type NavSection } from '../components/PortalShell.tsx';
import { apiRequest, downloadCsv, formatMoney } from '../lib/api.ts';
import type { BootstrapData, MeResponse } from '../types.ts';

interface BusinessDashboardProps {
  me: MeResponse;
  bootstrap: BootstrapData;
  onRefreshMe: () => Promise<void>;
  onGoPublic: () => void;
  onLogout: () => void;
}

export function BusinessDashboard({
  me,
  bootstrap,
  onRefreshMe,
  onGoPublic,
  onLogout,
}: BusinessDashboardProps) {
  const [section, setSection] = useState('overview');
  const [dash, setDash] = useState<any>(null);
  const [selectedCampaignForReview, setSelectedCampaignForReview] = useState<string>('');
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [tickets, setTickets] = useState<any[]>([]);

  // Verification form
  const [regNumber, setRegNumber] = useState('');
  const [taxId, setTaxId] = useState('');
  const [docNotes, setDocNotes] = useState('');
  const [docFile, setDocFile] = useState('');

  // New Campaign form
  const [campName, setCampName] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [catSlug, setCatSlug] = useState(bootstrap.categories[0]?.slug || 'online-surveys');
  const [instructions, setInstructions] = useState('');
  const [reqEvidence, setReqEvidence] = useState('');
  const [selectedCountries, setSelectedCountries] = useState<string[]>(['US', 'GB', 'NG']);
  const [eligibilityRules, setEligibilityRules] = useState('Verified email required');
  const [estMinutes, setEstMinutes] = useState(10);
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [rewardMajor, setRewardMajor] = useState('3.00');
  const [reqCompletions, setReqCompletions] = useState(25);
  const [isFeatured, setIsFeatured] = useState(false);

  // Support
  const [tktCat, setTktCat] = useState('Campaign Billing');
  const [tktSub, setTktSub] = useState('');
  const [tktDesc, setTktDesc] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Edit campaign / task state
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    campaignName: '',
    taskTitle: '',
    taskDescription: '',
    categorySlug: bootstrap.categories[0]?.slug || 'online-surveys',
    instructions: '',
    requiredEvidence: '',
    eligibilityRules: 'Verified email required',
    estimatedMinutes: 10,
    eligibleCountries: ['US', 'GB', 'NG'] as string[],
    currencyCode: 'USD',
    rewardMajor: '3.00',
    requiredCompletions: 25,
    isFunded: false,
    campaignStatus: 'active',
  });

  const openEditCampaign = (c: any) => {
    setEditingCampaignId(c.id);
    setConfirmDeleteId(null);
    setEditForm({
      campaignName: c.campaign_name || '',
      taskTitle: c.task_title || '',
      taskDescription: c.task_description || '',
      categorySlug: c.category_slug || bootstrap.categories[0]?.slug || 'online-surveys',
      instructions: c.instructions || '',
      requiredEvidence: c.required_evidence || '',
      eligibilityRules: c.eligibility_rules || 'Verified email required',
      estimatedMinutes: Number(c.estimated_minutes || 10),
      eligibleCountries: Array.isArray(c.eligibleCountries) && c.eligibleCountries.length > 0 ? c.eligibleCountries : ['US'],
      currencyCode: c.currency_code || 'USD',
      rewardMajor: (Number(c.reward_per_task_minor || 100) / 100).toFixed(2),
      requiredCompletions: Number(c.required_completions || 25),
      isFunded: c.funding_status === 'funded',
      campaignStatus: c.campaign_status || 'active',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCampaignId) return;
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest(`/api/business/campaigns/${editingCampaignId}`, {
        method: 'PUT',
        body: {
          campaignName: editForm.campaignName,
          taskTitle: editForm.taskTitle,
          taskDescription: editForm.taskDescription,
          categorySlug: editForm.categorySlug,
          instructions: editForm.instructions,
          requiredEvidence: editForm.requiredEvidence,
          eligibilityRules: editForm.eligibilityRules,
          estimatedMinutes: editForm.estimatedMinutes,
          eligibleCountries: editForm.eligibleCountries,
          ...(editForm.isFunded
            ? { campaignStatus: editForm.campaignStatus }
            : {
                currencyCode: editForm.currencyCode,
                rewardPerTaskMinor: Math.round(Number(editForm.rewardMajor) * 100),
                requiredCompletions: editForm.requiredCompletions,
              }),
        },
      });
      setEditingCampaignId(null);
      setFeedback({ type: 'ok', text: `Updated task "${editForm.taskTitle}".` });
      await loadDash();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update task' });
    } finally {
      setBusy(false);
    }
  };

  const loadDash = useCallback(async () => {
    try {
      const d = await apiRequest('/api/business/dashboard');
      setDash(d);
      if (!selectedCampaignForReview && d.campaigns?.length > 0) {
        setSelectedCampaignForReview(d.campaigns[0].id);
      }
      if (section === 'support') {
        const st = await apiRequest<{ tickets: any[] }>('/api/business/support');
        setTickets(st.tickets);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load business workspace' });
    }
  }, [section, selectedCampaignForReview]);

  useEffect(() => {
    loadDash();
  }, [loadDash]);

  useEffect(() => {
    if (section === 'reviews' && selectedCampaignForReview) {
      apiRequest<{ submissions: any[] }>(`/api/business/campaigns/${selectedCampaignForReview}/submissions`)
        .then((res) => setSubmissions(res.submissions))
        .catch(() => setSubmissions([]));
    }
  }, [section, selectedCampaignForReview]);

  const sections: NavSection[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'verification', label: 'Verification', icon: <Building2 className="w-4 h-4" /> },
    { id: 'create', label: 'Create Campaign', icon: <PlusCircle className="w-4 h-4" /> },
    { id: 'campaigns', label: 'My Campaigns', icon: <Megaphone className="w-4 h-4" /> },
    { id: 'reviews', label: 'Submission Reviews', icon: <ClipboardList className="w-4 h-4" />, badge: dash?.summary?.pendingReviews },
    { id: 'billing', label: 'Plans & Gateways', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" />, badge: me.unreadNotifications },
    { id: 'support', label: 'Support', icon: <LifeBuoy className="w-4 h-4" /> },
  ];

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest('/api/business/verification', {
        method: 'POST',
        body: { registrationNumber: regNumber, taxId, documentNotes: docNotes, documentFilename: docFile },
      });
      setFeedback({ type: 'ok', text: 'Verification details submitted for administrator review.' });
      await loadDash();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Submission failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCampaign = async (saveAsDraft: boolean) => {
    setFeedback(null);
    setBusy(true);
    try {
      const rewardMinor = Math.round(Number(rewardMajor) * 100);
      await apiRequest('/api/business/campaigns', {
        method: 'POST',
        body: {
          campaignName: campName,
          taskTitle,
          taskDescription: taskDesc,
          categorySlug: catSlug,
          instructions,
          requiredEvidence: reqEvidence,
          eligibleCountries: selectedCountries,
          eligibilityRules,
          estimatedMinutes: estMinutes,
          currencyCode,
          rewardPerTaskMinor: rewardMinor,
          requiredCompletions: reqCompletions,
          isFeatured,
          saveAsDraft,
        },
      });
      setCampName('');
      setTaskTitle('');
      setTaskDesc('');
      setInstructions('');
      setReqEvidence('');
      setFeedback({
        type: 'ok',
        text: saveAsDraft ? 'Campaign saved as draft.' : 'Campaign submitted for moderation review.',
      });
      setSection('campaigns');
      await loadDash();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to create campaign' });
    } finally {
      setBusy(false);
    }
  };

  const handleFundCampaign = async (campaignId: string, mode: 'sandbox' | 'live', provider: string) => {
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest(`/api/business/campaigns/${campaignId}/fund`, {
        method: 'POST',
        body: { mode, provider, idempotencyKey: `fund_${campaignId}_${mode}` },
      });
      setFeedback({ type: 'ok', text: 'Campaign funding settled into escrow! Tasks are now active if moderation approved.' });
      await loadDash();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Funding failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleReviewSubmission = async (subId: string, decision: 'approve' | 'reject') => {
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest(`/api/business/submissions/${subId}/review`, {
        method: 'POST',
        body: { decision, rejectionReason: rejectReasons[subId] || '' },
      });
      setFeedback({ type: 'ok', text: decision === 'approve' ? 'Submission approved and member wallet credited from escrow.' : 'Submission rejected with reason.' });
      const res = await apiRequest<{ submissions: any[] }>(`/api/business/campaigns/${selectedCampaignForReview}/submissions`);
      setSubmissions(res.submissions);
      await loadDash();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Review failed' });
    } finally {
      setBusy(false);
    }
  };

  const toggleCountry = (code: string) => {
    setSelectedCountries((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  };

  const rewardMinorPreview = Math.max(0, Math.round(Number(rewardMajor || 0) * 100));
  const rewardPoolPreview = rewardMinorPreview * Math.max(1, reqCompletions || 1);
  const feePctPreview = dash?.pricingConfig?.platformCommissionPct ?? bootstrap.settings.platformCommissionPct;
  const platformFeePreview = Math.round(rewardPoolPreview * (feePctPreview / 100));

  return (
    <PortalShell
      portalTitle="Business Portal"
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

      {section === 'overview' && dash && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#0B192C]">{dash.business.business_name}</h1>
              <p className="mt-1 text-xs text-slate-500">
                Verification: <span className="font-semibold capitalize text-[#0B192C]">{dash.business.verification_status}</span> · Plan: <span className="capitalize font-semibold">{dash.business.subscription_plan_id}</span>
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => downloadCsv('/api/business/reports/csv', 'earnsphere-campaigns.csv')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
              <button
                type="button"
                onClick={() => setSection('create')}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg"
              >
                New Campaign
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Total Campaigns</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{dash.summary.totalCampaigns}</p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Active Live Campaigns</p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">{dash.summary.activeCampaigns}</p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Submissions Awaiting Review</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{dash.summary.pendingReviews}</p>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Total Approved Completions</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{dash.summary.totalApprovedCompletions}</p>
            </div>
          </div>
        </div>
      )}

      {section === 'verification' && dash && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSubmitVerification} className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Business Verification Details</h2>
            <p className="text-xs text-slate-500">
              Current status: <span className="font-semibold capitalize text-[#0B192C]">{dash.business.verification_status}</span>
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Registration / Incorporation Number *</label>
              <input type="text" required value={regNumber} onChange={(e) => setRegNumber(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tax / VAT ID (optional)</label>
              <input type="text" value={taxId} onChange={(e) => setTaxId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supporting Document Reference / Filename</label>
              <input type="text" value={docFile} onChange={(e) => setDocFile(e.target.value)} placeholder="e.g. certificate-of-incorporation.pdf" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Verification Notes *</label>
              <textarea required rows={3} value={docNotes} onChange={(e) => setDocNotes(e.target.value)} placeholder="Describe your organization and intended research/testing campaigns..." className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <button type="submit" disabled={busy} className="px-5 py-2 text-xs font-semibold text-white bg-[#0B192C] rounded-lg">
              Submit for Verification
            </button>
          </form>

          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-3">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Verification History</h2>
            {dash.verifications.length === 0 ? (
              <p className="text-xs text-slate-500">No verification submissions yet.</p>
            ) : (
              dash.verifications.map((v: any) => (
                <div key={v.id} className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex justify-between font-semibold">
                    <span>Reg: {v.registration_number}</span>
                    <span className="capitalize">{v.decision}</span>
                  </div>
                  <p className="text-slate-600">{v.document_notes}</p>
                  {v.review_notes && <p className="text-slate-500">Reviewer: {v.review_notes}</p>}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {section === 'create' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white p-6 rounded-xl border border-slate-200 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#0B192C]">Create Task Campaign</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Internal Campaign Name *</label>
                <input type="text" value={campName} onChange={(e) => setCampName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category *</label>
                <select value={catSlug} onChange={(e) => setCatSlug(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
                  {bootstrap.categories.map((c) => (
                    <option key={c.slug} value={c.slug}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Public Task Title *</label>
              <input type="text" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Task Description *</label>
              <textarea rows={2} value={taskDesc} onChange={(e) => setTaskDesc(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Step-by-Step Instructions *</label>
              <textarea rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Required Evidence *</label>
              <input type="text" value={reqEvidence} onChange={(e) => setReqEvidence(e.target.value)} placeholder="e.g. Written usability summary + screenshot link" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Eligible Countries *</label>
              <div className="flex flex-wrap gap-2">
                {bootstrap.countries.map((c) => {
                  const selected = selectedCountries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => toggleCountry(c.code)}
                      className={`px-2.5 py-1 text-xs rounded-md border ${
                        selected ? 'bg-[#0B192C] text-white border-[#0B192C]' : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {c.code}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
                <select value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
                  {bootstrap.currencies.map((cur) => (
                    <option key={cur.code} value={cur.code}>{cur.code}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reward / Task</label>
                <input type="number" step="0.01" min="0.10" value={rewardMajor} onChange={(e) => setRewardMajor(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Completions</label>
                <input type="number" min={1} value={reqCompletions} onChange={(e) => setReqCompletions(Math.max(1, Number(e.target.value)))} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Est. Minutes</label>
                <input type="number" min={1} value={estMinutes} onChange={(e) => setEstMinutes(Math.max(1, Number(e.target.value)))} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Eligibility Rules</label>
              <input type="text" value={eligibilityRules} onChange={(e) => setEligibilityRules(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 pt-1 cursor-pointer">
              <input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} />
              <span>
                Add optional Promoted / Featured Placement (+{formatMoney(bootstrap.settings.featuredCampaignFeeMinor, bootstrap.settings.featuredCampaignCurrency, bootstrap.currencies)} equivalent for {bootstrap.settings.featuredCampaignDays} days)
              </span>
            </label>

            <div className="flex flex-wrap gap-3 pt-3 border-t border-slate-200">
              <button type="button" disabled={busy} onClick={() => handleCreateCampaign(true)} className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50">
                Save as Draft
              </button>
              <button type="button" disabled={busy} onClick={() => handleCreateCampaign(false)} className="px-5 py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-[#13294B] rounded-lg">
                Submit for Moderation Review
              </button>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white p-6 rounded-xl border border-slate-200 h-fit space-y-4">
            <h3 className="font-display text-base font-semibold text-[#0B192C]">Transparent Budget Breakdown</h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Member reward allocation</span>
                <span className="font-mono font-medium tabular-nums">{formatMoney(rewardPoolPreview, currencyCode, bootstrap.currencies)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Platform commission ({feePctPreview}%)</span>
                <span className="font-mono font-medium tabular-nums">{formatMoney(platformFeePreview, currencyCode, bootstrap.currencies)}</span>
              </div>
              {isFeatured && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Featured placement (converted on submit)</span>
                  <span className="font-mono font-medium tabular-nums">
                    +{formatMoney(bootstrap.settings.featuredCampaignFeeMinor, bootstrap.settings.featuredCampaignCurrency, bootstrap.currencies)}
                  </span>
                </div>
              )}
              <div className="pt-3 border-t border-slate-200 flex justify-between font-semibold text-sm text-[#0B192C]">
                <span>Estimated Total</span>
                <span className="font-mono text-emerald-700 tabular-nums">
                  {formatMoney(rewardPoolPreview + platformFeePreview, currencyCode, bootstrap.currencies)}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Campaigns do not go live until moderated by EARNSPHERE and funded in full. Excludes separately disclosed processor fees or taxes.
            </p>
          </div>
        </div>
      )}

      {section === 'campaigns' && dash && (
        <div className="space-y-4">
          {editingCampaignId && (
            <form onSubmit={handleSaveEdit} className="bg-white p-6 rounded-xl border border-slate-300 space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-display text-base font-bold text-[#0B192C]">Edit Task &amp; Campaign</h3>
                <button type="button" onClick={() => setEditingCampaignId(null)} className="text-slate-500 hover:text-[#0B192C]">
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Campaign Name *</label>
                  <input type="text" required value={editForm.campaignName} onChange={(e) => setEditForm({ ...editForm, campaignName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Public Task Title *</label>
                  <input type="text" required value={editForm.taskTitle} onChange={(e) => setEditForm({ ...editForm, taskTitle: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Task Description *</label>
                <textarea rows={2} required value={editForm.taskDescription} onChange={(e) => setEditForm({ ...editForm, taskDescription: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Step-by-Step Instructions *</label>
                <textarea rows={3} required value={editForm.instructions} onChange={(e) => setEditForm({ ...editForm, instructions: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Required Evidence *</label>
                  <input type="text" required value={editForm.requiredEvidence} onChange={(e) => setEditForm({ ...editForm, requiredEvidence: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Est. Minutes</label>
                  <input type="number" min={1} max={240} required value={editForm.estimatedMinutes} onChange={(e) => setEditForm({ ...editForm, estimatedMinutes: Math.max(1, Number(e.target.value)) })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                </div>
              </div>
              {!editForm.isFunded && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Category</label>
                    <select value={editForm.categorySlug} onChange={(e) => setEditForm({ ...editForm, categorySlug: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white">
                      {bootstrap.categories.map((cat) => (
                        <option key={cat.slug} value={cat.slug}>{cat.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Currency</label>
                    <select value={editForm.currencyCode} onChange={(e) => setEditForm({ ...editForm, currencyCode: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white">
                      {bootstrap.currencies.map((cur) => (
                        <option key={cur.code} value={cur.code}>{cur.code}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Reward / Task</label>
                    <input type="number" step="0.01" min="0.10" required value={editForm.rewardMajor} onChange={(e) => setEditForm({ ...editForm, rewardMajor: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Completions</label>
                    <input type="number" min={1} required value={editForm.requiredCompletions} onChange={(e) => setEditForm({ ...editForm, requiredCompletions: Math.max(1, Number(e.target.value)) })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                  </div>
                </div>
              )}
              <div className="flex items-center gap-3 pt-2 border-t border-slate-100">
                <button type="submit" disabled={busy} className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap">
                  {busy ? 'Saving...' : 'Save Task Changes'}
                </button>
                <button type="button" onClick={() => setEditingCampaignId(null)} className="px-4 py-2 text-slate-600 border border-slate-200 rounded-lg">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {dash.campaigns.length === 0 ? (
            <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-sm text-slate-500">
              No campaigns created yet. Create your first campaign to reach verified contributors.
            </div>
          ) : (
            dash.campaigns.map((c: any) => (
              <div key={c.id} className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div>
                    <div className="text-xs text-slate-500">
                      {c.category_name} · Moderation: <span className="font-semibold capitalize">{c.moderation_status.replace('_', ' ')}</span> · Funding: <span className="font-semibold capitalize">{c.funding_status}</span> · Status: <span className="font-semibold capitalize text-[#0B192C]">{c.campaign_status.replace('_', ' ')}</span>
                    </div>
                    <h3 className="mt-1 font-display text-lg font-bold text-[#0B192C]">{c.campaign_name}</h3>
                    <p className="text-xs text-slate-600 mt-1">{c.task_title}</p>
                    {c.moderation_notes && <p className="mt-1 text-xs text-amber-800">Moderation Note: {c.moderation_notes}</p>}
                  </div>
                  <div className="text-left md:text-right font-mono text-xs space-y-1 shrink-0 tabular-nums">
                    <p className="font-bold text-sm text-[#0B192C]">Total: {formatMoney(c.total_payable_minor, c.currency_code, bootstrap.currencies)}</p>
                    <p className="text-slate-500">Reward Pool: {formatMoney(c.reward_budget_minor, c.currency_code, bootstrap.currencies)} ({c.platform_fee_pct}% fee)</p>
                    <p className="text-emerald-700 font-semibold">{c.approved_completions} / {c.required_completions} approved</p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEditCampaign(c)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B192C] border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit Task
                  </button>

                  {c.funding_status === 'funded' && (c.campaign_status === 'active' || c.campaign_status === 'paused') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await apiRequest(`/api/business/campaigns/${c.id}`, {
                            method: 'PUT',
                            body: { campaignStatus: c.campaign_status === 'active' ? 'paused' : 'active' },
                          });
                          setFeedback({ type: 'ok', text: c.campaign_status === 'active' ? 'Task paused.' : 'Task resumed.' });
                          await loadDash();
                        } catch (err) {
                          setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update status' });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      {c.campaign_status === 'active' ? 'Pause Task' : 'Resume Task'}
                    </button>
                  )}

                  {c.funding_status !== 'funded' && (
                    confirmDeleteId === c.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await apiRequest(`/api/business/campaigns/${c.id}`, { method: 'DELETE' });
                              setConfirmDeleteId(null);
                              setFeedback({ type: 'ok', text: `Deleted "${c.campaign_name}".` });
                              await loadDash();
                            } catch (err) {
                              setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed' });
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg whitespace-nowrap"
                        >
                          Confirm Delete
                        </button>
                        <button type="button" onClick={() => setConfirmDeleteId(null)} className="px-2.5 py-1.5 text-xs text-slate-600 border border-slate-200 rounded-lg">
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(c.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    )
                  )}

                  {c.moderation_status === 'draft' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/business/campaigns/${c.id}/submit-review`, { method: 'POST' });
                        await loadDash();
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0B192C] rounded-lg"
                    >
                      Submit for Review
                    </button>
                  )}

                  {c.moderation_status === 'approved' && c.funding_status !== 'funded' && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleFundCampaign(c.id, 'sandbox', 'sandbox_gateway')}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                      >
                        Fund via Sandbox Test Checkout (No Key Required)
                      </button>
                      <button
                        type="button"
                        disabled={
                          busy ||
                          !(
                            dash.paymentIntegrationStatus.stripeConfigured ||
                            dash.paymentIntegrationStatus.paystackConfigured ||
                            dash.paymentIntegrationStatus.flutterwaveConfigured
                          )
                        }
                        title={
                          dash.paymentIntegrationStatus.stripeConfigured ||
                          dash.paymentIntegrationStatus.paystackConfigured ||
                          dash.paymentIntegrationStatus.flutterwaveConfigured
                            ? 'Pay using live payment gateway'
                            : 'Optional live gateway keys are not set — use Sandbox Test Checkout'
                        }
                        onClick={() => handleFundCampaign(c.id, 'live', 'stripe')}
                        className="px-3.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {dash.paymentIntegrationStatus.stripeConfigured ||
                        dash.paymentIntegrationStatus.paystackConfigured ||
                        dash.paymentIntegrationStatus.flutterwaveConfigured
                          ? 'Live Gateway Checkout'
                          : 'Live Gateway (Optional — Unconfigured)'}
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCampaignForReview(c.id);
                      setSection('reviews');
                    }}
                    className="px-3.5 py-1.5 text-xs font-medium text-[#0B192C] border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    Review Submissions ({c.pending_reviews} pending)
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'reviews' && dash && (
        <div className="space-y-5">
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[#0B192C]">Select Campaign to Review Submissions</span>
            <select
              value={selectedCampaignForReview}
              onChange={(e) => setSelectedCampaignForReview(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {dash.campaigns.map((c: any) => (
                <option key={c.id} value={c.id}>{c.campaign_name} ({c.pending_reviews} pending)</option>
              ))}
            </select>
          </div>

          {submissions.length === 0 ? (
            <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-xs text-slate-500">
              No submitted member work yet for this campaign.
            </div>
          ) : (
            <div className="space-y-4">
              {submissions.map((s) => (
                <div key={s.id} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0B192C]">{s.member_name} ({s.member_country})</span>
                    <span className="capitalize font-medium text-slate-600">{String(s.status).replace('_', ' ')}</span>
                  </div>
                  <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-200 whitespace-pre-line">{s.submission_text}</p>
                  {s.evidence_url && (
                    <p className="text-xs text-slate-600">
                      Evidence link: <span className="font-mono underline">{s.evidence_url}</span>
                    </p>
                  )}
                  {['pending_review', 'under_review'].includes(s.status) && (
                    <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleReviewSubmission(s.id, 'approve')}
                        className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        Approve &amp; Release Escrow Reward
                      </button>
                      <input
                        type="text"
                        value={rejectReasons[s.id] || ''}
                        onChange={(e) => setRejectReasons({ ...rejectReasons, [s.id]: e.target.value })}
                        placeholder="Rejection reason (required to reject)..."
                        className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleReviewSubmission(s.id, 'reject')}
                        className="px-4 py-2 text-xs font-semibold text-red-700 border border-red-200 hover:bg-red-50 rounded-lg"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'billing' && dash && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-3">
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Payment Gateway Configuration Status</h2>
            <p className="text-xs text-slate-600">
              No API keys are required to test campaigns right now: Sandbox Test Checkout is{' '}
              <span className="font-semibold text-emerald-700">
                {dash.paymentIntegrationStatus.sandboxEnabled ? 'active for full workflow testing (no real money)' : 'disabled'}
              </span>
              . Live payment gateways remain safely disabled until optional production keys are configured.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pt-2">
              <div className="p-4 rounded-lg border border-slate-200">
                <p className="font-semibold">Stripe (US, UK, EU, CA)</p>
                <p className="mt-1 text-slate-600">{dash.paymentIntegrationStatus.stripeConfigured ? 'Configured' : 'Optional — disabled in Sandbox Mode'}</p>
              </div>
              <div className="p-4 rounded-lg border border-slate-200">
                <p className="font-semibold">Paystack (NG, GH, ZA)</p>
                <p className="mt-1 text-slate-600">{dash.paymentIntegrationStatus.paystackConfigured ? 'Configured' : 'Optional — disabled in Sandbox Mode'}</p>
              </div>
              <div className="p-4 rounded-lg border border-slate-200">
                <p className="font-semibold">Flutterwave (NG, GH, KE, ZA)</p>
                <p className="mt-1 text-slate-600">{dash.paymentIntegrationStatus.flutterwaveConfigured ? 'Configured' : 'Optional — disabled in Sandbox Mode'}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {bootstrap.subscriptionPlans.map((plan) => (
              <div key={plan.id} className="bg-white p-6 rounded-xl border border-slate-200 flex flex-col justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-[#0B192C]">{plan.name}</h3>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                    {formatMoney(plan.price_minor, plan.currency_code, bootstrap.currencies)} / {plan.billing_period}
                  </p>
                  <p className="mt-2 text-xs text-slate-600">Up to {plan.max_active_campaigns} active campaigns</p>
                </div>
                <button
                  type="button"
                  disabled={dash.business.subscription_plan_id === plan.slug || busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await apiRequest('/api/business/subscriptions/activate', { method: 'POST', body: { planSlug: plan.slug } });
                      setFeedback({ type: 'ok', text: `Activated ${plan.name} plan (sandbox settlement).` });
                      await loadDash();
                      await onRefreshMe();
                    } catch (err) {
                      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to change plan' });
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="mt-5 w-full py-2 text-xs font-semibold rounded-lg border border-slate-300 disabled:opacity-50 hover:bg-slate-50"
                >
                  {dash.business.subscription_plan_id === plan.slug ? 'Current Plan' : `Activate ${plan.name}`}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'notifications' && dash && (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {dash.notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No notifications yet.</div>
          ) : (
            dash.notifications.map((n: any) => (
              <div key={n.id} className="p-5">
                <p className="text-sm font-semibold text-[#0B192C]">{n.title}</p>
                <p className="mt-1 text-xs text-slate-600">{n.message}</p>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'support' && (
        <div className="space-y-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                const res = await apiRequest<{ ticketRef: string }>('/api/business/support', {
                  method: 'POST',
                  body: { category: tktCat, subject: tktSub, description: tktDesc },
                });
                setTktSub('');
                setTktDesc('');
                setFeedback({ type: 'ok', text: `Ticket ${res.ticketRef} submitted.` });
                await loadDash();
              } catch (err) {
                setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed' });
              } finally {
                setBusy(false);
              }
            }}
            className="bg-white p-6 rounded-xl border border-slate-200 space-y-4"
          >
            <h2 className="font-display text-base font-semibold text-[#0B192C]">Business Support Request</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <select value={tktCat} onChange={(e) => setTktCat(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white">
                <option>Campaign Billing</option>
                <option>Business Verification</option>
                <option>Submission Dispute</option>
              </select>
              <input type="text" required placeholder="Subject" value={tktSub} onChange={(e) => setTktSub(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            </div>
            <textarea required minLength={15} rows={3} placeholder="Describe your request..." value={tktDesc} onChange={(e) => setTktDesc(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] rounded-lg">
              Open Ticket
            </button>
          </form>

          {tickets.map((t) => (
            <div key={t.id} className="bg-white p-5 rounded-xl border border-slate-200 text-xs space-y-1">
              <p className="font-mono text-slate-500">{t.ticket_ref} · {t.status}</p>
              <p className="font-semibold text-sm text-[#0B192C]">{t.subject}</p>
              <p className="text-slate-600">{t.description}</p>
            </div>
          ))}
        </div>
      )}
    </PortalShell>
  );
}
