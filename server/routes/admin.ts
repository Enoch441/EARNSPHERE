import { Router } from 'express';
import { db, runInTransaction } from '../db.ts';
import {
  requireAuth,
  requireRoles,
  generateId,
  generateReference,
  sanitizeText,
  logAudit,
  type AuthedRequest,
} from '../security.ts';
import {
  approveTaskSubmissionAndCredit,
  createNotification,
  createOwnerWithdrawal,
  ensureTaskPublishedForCampaign,
  getOwnerTreasurySummary,
  getSetting,
  reviewWithdrawalRequest,
  settleOwnerWithdrawal,
} from '../ledger.ts';
import { convertMinorAmount } from '../currency.ts';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRoles('admin', 'owner'));

adminRouter.get('/overview', (_req: AuthedRequest, res) => {
  const counts = {
    totalMembers: (db.prepare(`SELECT COUNT(*) AS c FROM user_roles WHERE role = 'member'`).get() as { c: number }).c,
    activeMembers: (db.prepare(`SELECT COUNT(*) AS c FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role = 'member' AND u.status = 'active'`).get() as { c: number }).c,
    verifiedBusinesses: (db.prepare(`SELECT COUNT(*) AS c FROM businesses WHERE verification_status = 'verified' AND is_demo_data = 0`).get() as { c: number }).c,
    pendingBusinessVerifications: (db.prepare(`SELECT COUNT(*) AS c FROM businesses WHERE verification_status = 'pending'`).get() as { c: number }).c,
    totalCampaigns: (db.prepare(`SELECT COUNT(*) AS c FROM campaigns WHERE is_demo_data = 0`).get() as { c: number }).c,
    activeCampaigns: (db.prepare(`SELECT COUNT(*) AS c FROM campaigns WHERE campaign_status = 'active' AND is_demo_data = 0`).get() as { c: number }).c,
    campaignsAwaitingApproval: (db.prepare(`SELECT COUNT(*) AS c FROM campaigns WHERE moderation_status = 'pending_review'`).get() as { c: number }).c,
    pendingSubmissions: (db.prepare(`SELECT COUNT(*) AS c FROM task_submissions WHERE status IN ('pending_review', 'under_review')`).get() as { c: number }).c,
    approvedSubmissions: (db.prepare(`SELECT COUNT(*) AS c FROM task_submissions WHERE status = 'approved'`).get() as { c: number }).c,
    rejectedSubmissions: (db.prepare(`SELECT COUNT(*) AS c FROM task_submissions WHERE status = 'rejected'`).get() as { c: number }).c,
    pendingWithdrawals: (db.prepare(`SELECT COUNT(*) AS c FROM withdrawal_requests WHERE status IN ('pending', 'under_review', 'approved', 'processing')`).get() as { c: number }).c,
    openSupportTickets: (db.prepare(`SELECT COUNT(*) AS c FROM support_tickets WHERE status IN ('open', 'in_progress')`).get() as { c: number }).c,
  };

  const memberLiabilityMinor = (db.prepare(`
    SELECT COALESCE(SUM(available_balance_minor + pending_balance_minor), 0) AS total FROM wallets
  `).get() as { total: number }).total;

  const ledgerSummary = db.prepare(`
    SELECT account_bucket, direction, currency_code, COALESCE(SUM(amount_minor), 0) AS total_minor
    FROM financial_ledger
    GROUP BY account_bucket, direction, currency_code
  `).all();

  const recentPayments = db.prepare(`
    SELECT * FROM payment_transactions ORDER BY created_at DESC LIMIT 10
  `).all();

  res.json({
    counts,
    memberLiabilityMinor,
    ledgerSummary,
    recentPayments,
  });
});

adminRouter.get('/users', (_req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.email, u.email_verified, u.status, u.suspension_reason, u.failed_login_count,
           u.suspicious_flag, u.suspicious_notes, u.last_login_at, u.created_at,
           p.full_name, p.country_code, p.preferred_currency,
           r.role, r.admin_permissions_json,
           w.available_balance_minor, w.pending_balance_minor, w.currency_code AS wallet_currency
    FROM users u
    JOIN profiles p ON p.user_id = u.id
    JOIN user_roles r ON r.user_id = u.id
    LEFT JOIN wallets w ON w.user_id = u.id
    WHERE u.id != 'demo_business_system'
    ORDER BY u.created_at DESC
  `).all();
  res.json({ users });
});

adminRouter.post('/users/:userId/status', (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const targetId = sanitizeText(req.params.userId, 64);
  const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
  const reason = sanitizeText(req.body?.reason, 300);

  const targetRole = db.prepare('SELECT role FROM user_roles WHERE user_id = ?').get(targetId) as { role: string } | undefined;
  if (!targetRole) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (targetRole.role === 'owner') {
    res.status(403).json({ error: 'The Platform Owner account cannot be suspended.' });
    return;
  }
  if (targetRole.role === 'admin' && actor.role !== 'owner') {
    res.status(403).json({ error: 'Only the Platform Owner can suspend or restore administrator accounts.' });
    return;
  }

  db.prepare(`
    UPDATE users SET status = ?, suspension_reason = ? WHERE id = ?
  `).run(status, status === 'suspended' ? reason || 'Suspended by administrator review' : null, targetId);

  logAudit(actor.id, actor.role, status === 'suspended' ? 'USER_SUSPENDED' : 'USER_RESTORED', 'user', targetId, { reason }, req.ip || '');
  createNotification(targetId, status === 'suspended' ? 'Account Suspended' : 'Account Restored', reason || `Account status updated to ${status}.`, 'security');
  res.json({ ok: true });
});

adminRouter.post('/users/:userId/role', requireRoles('owner'), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const targetId = sanitizeText(req.params.userId, 64);
  const nextRole = req.body?.role;
  const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];

  if (!['member', 'business', 'admin'].includes(nextRole)) {
    res.status(400).json({ error: 'Role must be member, business, or admin.' });
    return;
  }
  if (targetId === actor.id) {
    res.status(400).json({ error: 'Platform Owner cannot change their own role.' });
    return;
  }

  const existing = db.prepare('SELECT role FROM user_roles WHERE user_id = ?').get(targetId) as { role: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  db.prepare(`
    UPDATE user_roles SET role = ?, admin_permissions_json = ?, assigned_by = ?, assigned_at = ? WHERE user_id = ?
  `).run(nextRole, JSON.stringify(permissions), actor.id, new Date().toISOString(), targetId);

  logAudit(actor.id, actor.role, 'ROLE_UPDATED', 'user', targetId, { from: existing.role, to: nextRole, permissions }, req.ip || '');
  res.json({ ok: true });
});

adminRouter.get('/businesses', (_req, res) => {
  const businesses = db.prepare(`
    SELECT b.*,
           (SELECT registration_number FROM business_verifications v WHERE v.business_id = b.id ORDER BY v.submitted_at DESC LIMIT 1) AS registration_number,
           (SELECT tax_id FROM business_verifications v WHERE v.business_id = b.id ORDER BY v.submitted_at DESC LIMIT 1) AS tax_id,
           (SELECT document_notes FROM business_verifications v WHERE v.business_id = b.id ORDER BY v.submitted_at DESC LIMIT 1) AS document_notes
    FROM businesses b
    WHERE b.is_demo_data = 0
    ORDER BY b.created_at DESC
  `).all();
  res.json({ businesses });
});

adminRouter.post('/businesses/:id/verify', (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const businessId = sanitizeText(req.params.id, 64);
  const decision = req.body?.decision === 'verified' ? 'verified' : req.body?.decision === 'rejected' ? 'rejected' : null;
  const notes = sanitizeText(req.body?.notes, 500);

  if (!decision) {
    res.status(400).json({ error: 'Decision must be verified or rejected.' });
    return;
  }
  const biz = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId) as Record<string, any> | undefined;
  if (!biz) {
    res.status(404).json({ error: 'Business not found.' });
    return;
  }

  const now = new Date().toISOString();
  runInTransaction(() => {
    db.prepare(`UPDATE businesses SET verification_status = ?, updated_at = ? WHERE id = ?`).run(decision, now, businessId);
    db.prepare(`
      UPDATE business_verifications
      SET decision = ?, review_notes = ?, reviewed_by = ?, reviewed_at = ?
      WHERE business_id = ? AND decision = 'pending'
    `).run(decision, notes, actor.id, now, businessId);
  });

  logAudit(actor.id, actor.role, `BUSINESS_${decision.toUpperCase()}`, 'business', businessId, { notes }, req.ip || '');
  createNotification(
    biz.owner_user_id,
    `Business Verification ${decision === 'verified' ? 'Approved' : 'Rejected'}`,
    notes || `Your business account status is now ${decision}.`,
    'account'
  );

  res.json({ ok: true });
});

adminRouter.get('/campaigns', (_req, res) => {
  const campaigns = db.prepare(`
    SELECT c.*, b.business_name, b.verification_status AS business_verification, cat.name AS category_name
    FROM campaigns c
    JOIN businesses b ON b.id = c.business_id
    JOIN task_categories cat ON cat.slug = c.category_slug
    ORDER BY c.is_demo_data ASC, c.created_at DESC
  `).all();
  res.json({ campaigns });
});

adminRouter.post('/campaigns/:id/moderate', (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const campaignId = sanitizeText(req.params.id, 64);
  const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
  const notes = sanitizeText(req.body?.notes, 600);

  if (!decision) {
    res.status(400).json({ error: 'Moderation decision must be approved or rejected.' });
    return;
  }

  const campaign = db.prepare(`
    SELECT c.*, b.owner_user_id FROM campaigns c JOIN businesses b ON b.id = c.business_id WHERE c.id = ?
  `).get(campaignId) as Record<string, any> | undefined;

  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }

  const now = new Date().toISOString();
  let nextStatus = campaign.campaign_status;
  if (decision === 'approved') {
    nextStatus = campaign.funding_status === 'funded' ? 'active' : 'awaiting_funding';
  } else {
    nextStatus = 'cancelled';
  }

  db.prepare(`
    UPDATE campaigns SET moderation_status = ?, campaign_status = ?, moderation_notes = ?, updated_at = ? WHERE id = ?
  `).run(decision, nextStatus, notes, now, campaignId);

  if (nextStatus === 'active') {
    ensureTaskPublishedForCampaign(campaignId);
  }

  logAudit(actor.id, actor.role, `CAMPAIGN_${decision.toUpperCase()}`, 'campaign', campaignId, { notes, nextStatus }, req.ip || '');
  createNotification(
    campaign.owner_user_id,
    `Campaign ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
    decision === 'approved'
      ? `"${campaign.campaign_name}" passed moderation. ${campaign.funding_status === 'funded' ? 'Tasks are now live.' : 'Complete funding to launch tasks.'}`
      : `"${campaign.campaign_name}" was rejected: ${notes || 'Policy review failed.'}`,
    'campaign'
  );

  res.json({ ok: true, campaignStatus: nextStatus });
});

adminRouter.post('/campaigns', (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const campaignName = sanitizeText(req.body?.campaignName, 140);
  const taskTitle = sanitizeText(req.body?.taskTitle, 140);
  const taskDescription = sanitizeText(req.body?.taskDescription, 2000);
  const categorySlug = sanitizeText(req.body?.categorySlug, 64);
  const instructions = sanitizeText(req.body?.instructions, 4000);
  const requiredEvidence = sanitizeText(req.body?.requiredEvidence, 500);
  const eligibilityRules = sanitizeText(req.body?.eligibilityRules || 'Verified email required', 400);
  const estimatedMinutes = Math.max(1, Math.min(240, Math.round(Number(req.body?.estimatedMinutes || 10))));
  const currencyCode = sanitizeText(req.body?.currencyCode || 'USD', 5).toUpperCase();
  const rewardPerTaskMinor = Math.round(Number(req.body?.rewardPerTaskMinor || 0));
  const requiredCompletions = Math.round(Number(req.body?.requiredCompletions || 0));
  const isFeatured = Boolean(req.body?.isFeatured);
  const isDemoData = req.body?.isDemoData === undefined ? false : Boolean(req.body?.isDemoData);
  const eligibleCountries = Array.isArray(req.body?.eligibleCountries)
    ? req.body.eligibleCountries.map((c: unknown) => sanitizeText(c, 5).toUpperCase()).filter(Boolean)
    : [];

  if (!campaignName || !taskTitle || !taskDescription || !instructions || !requiredEvidence || eligibleCountries.length === 0) {
    res.status(400).json({ error: 'All task fields, instructions, required evidence, and at least one eligible country are required.' });
    return;
  }
  if (rewardPerTaskMinor <= 0 || requiredCompletions <= 0 || requiredCompletions > 100000) {
    res.status(400).json({ error: 'Reward per task and completion slots must be positive numbers.' });
    return;
  }

  const category = db.prepare('SELECT slug FROM task_categories WHERE slug = ? AND is_active = 1').get(categorySlug);
  if (!category) {
    res.status(400).json({ error: 'Invalid task category.' });
    return;
  }
  const currency = db.prepare('SELECT code FROM currencies WHERE code = ? AND is_enabled = 1').get(currencyCode);
  if (!currency) {
    res.status(400).json({ error: 'Selected currency is not enabled.' });
    return;
  }

  // Ensure a verified publisher business record exists for owner/admin-published tasks
  let publisherBiz = db.prepare(`SELECT id FROM businesses WHERE owner_user_id = ?`).get(actor.id) as { id: string } | undefined;
  const now = new Date().toISOString();
  const campaignId = generateId('cmp');
  const commissionPct = getSetting<number>('platform_commission_pct', 20);
  const rewardBudgetMinor = rewardPerTaskMinor * requiredCompletions;
  const platformFeeMinor = Math.round(rewardBudgetMinor * (commissionPct / 100));
  const totalPayableMinor = rewardBudgetMinor + platformFeeMinor;

  runInTransaction(() => {
    if (!publisherBiz) {
      const bizId = generateId('biz');
      db.prepare(`
        INSERT INTO businesses (
          id, owner_user_id, business_name, contact_person, business_email, country_code,
          website, description, verification_status, is_demo_data, created_at, updated_at
        ) VALUES (?, ?, 'EARNSPHERE Official Campaigns', ?, ?, 'US', '', 'Verified platform-managed campaign publisher.', 'verified', 0, ?, ?)
      `).run(bizId, actor.id, actor.email, actor.email, now, now);
      publisherBiz = { id: bizId };
    }

    db.prepare(`
      INSERT INTO campaigns (
        id, business_id, campaign_name, task_title, task_description, category_slug, instructions, required_evidence,
        eligible_countries_json, eligibility_rules, estimated_minutes, currency_code, reward_per_task_minor,
        required_completions, approved_completions, reward_budget_minor, platform_fee_pct, platform_fee_minor,
        total_payable_minor, is_featured, funding_status, moderation_status, campaign_status, is_demo_data, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'funded', 'approved', 'active', ?, ?, ?)
    `).run(
      campaignId, publisherBiz.id, campaignName, taskTitle, taskDescription, categorySlug, instructions,
      requiredEvidence, JSON.stringify(eligibleCountries), eligibilityRules, estimatedMinutes,
      currencyCode, rewardPerTaskMinor, requiredCompletions, rewardBudgetMinor, commissionPct,
      platformFeeMinor, totalPayableMinor, isFeatured ? 1 : 0, isDemoData ? 1 : 0, now, now
    );

    ensureTaskPublishedForCampaign(campaignId);
  });

  logAudit(actor.id, actor.role, 'CAMPAIGN_CREATED_BY_ADMIN', 'campaign', campaignId, { taskTitle, isDemoData }, req.ip || '');
  res.status(201).json({ ok: true, campaignId });
});

adminRouter.put('/campaigns/:id', (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const campaignId = sanitizeText(req.params.id, 64);
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId) as Record<string, any> | undefined;
  if (!campaign) {
    res.status(404).json({ error: 'Campaign / task not found.' });
    return;
  }

  const campaignName = sanitizeText(req.body?.campaignName ?? campaign.campaign_name, 140);
  const taskTitle = sanitizeText(req.body?.taskTitle ?? campaign.task_title, 140);
  const taskDescription = sanitizeText(req.body?.taskDescription ?? campaign.task_description, 2000);
  const categorySlug = sanitizeText(req.body?.categorySlug ?? campaign.category_slug, 64);
  const instructions = sanitizeText(req.body?.instructions ?? campaign.instructions, 4000);
  const requiredEvidence = sanitizeText(req.body?.requiredEvidence ?? campaign.required_evidence, 500);
  const eligibilityRules = sanitizeText(req.body?.eligibilityRules ?? campaign.eligibility_rules, 400);
  const estimatedMinutes = Math.max(1, Math.min(240, Math.round(Number(req.body?.estimatedMinutes ?? campaign.estimated_minutes))));
  const eligibleCountries = Array.isArray(req.body?.eligibleCountries)
    ? req.body.eligibleCountries.map((c: unknown) => sanitizeText(c, 5).toUpperCase()).filter(Boolean)
    : JSON.parse(String(campaign.eligible_countries_json || '["US"]'));
  const currencyCode = sanitizeText(req.body?.currencyCode ?? campaign.currency_code, 5).toUpperCase();
  const rewardPerTaskMinor = Math.round(Number(req.body?.rewardPerTaskMinor ?? campaign.reward_per_task_minor));
  const requiredCompletions = Math.round(Number(req.body?.requiredCompletions ?? campaign.required_completions));
  const isFeatured = req.body?.isFeatured === undefined ? Boolean(campaign.is_featured) : Boolean(req.body?.isFeatured);
  const isDemoData = req.body?.isDemoData === undefined ? Boolean(campaign.is_demo_data) : Boolean(req.body?.isDemoData);

  const requestedStatus = sanitizeText(req.body?.campaignStatus ?? campaign.campaign_status, 32);
  const allowedStatuses = ['draft', 'pending_review', 'awaiting_funding', 'active', 'paused', 'completed', 'cancelled'];
  const nextStatus = allowedStatuses.includes(requestedStatus) ? requestedStatus : campaign.campaign_status;

  if (!campaignName || !taskTitle || !taskDescription || !instructions || !requiredEvidence || eligibleCountries.length === 0) {
    res.status(400).json({ error: 'All task fields, instructions, required evidence, and at least one eligible country are required.' });
    return;
  }
  if (rewardPerTaskMinor <= 0 || requiredCompletions < Number(campaign.approved_completions || 0) || requiredCompletions <= 0) {
    res.status(400).json({ error: 'Reward must be positive and total slots cannot be lower than already approved completions.' });
    return;
  }

  const category = db.prepare('SELECT slug FROM task_categories WHERE slug = ?').get(categorySlug);
  if (!category) {
    res.status(400).json({ error: 'Invalid category.' });
    return;
  }
  const currency = db.prepare('SELECT code FROM currencies WHERE code = ?').get(currencyCode);
  if (!currency) {
    res.status(400).json({ error: 'Invalid currency code.' });
    return;
  }

  // Keep settled live escrow budget locked unless editing a demo sample or unfunded campaign
  const isFundedLive = campaign.funding_status === 'funded' && !campaign.is_demo_data;
  const finalCurrency = isFundedLive ? campaign.currency_code : currencyCode;
  const finalRewardMinor = isFundedLive ? campaign.reward_per_task_minor : rewardPerTaskMinor;
  const finalCompletions = isFundedLive ? campaign.required_completions : requiredCompletions;

  const feePct = Number(campaign.platform_fee_pct || getSetting<number>('platform_commission_pct', 20));
  const rewardBudgetMinor = isFundedLive ? campaign.reward_budget_minor : finalRewardMinor * finalCompletions;
  const platformFeeMinor = isFundedLive ? campaign.platform_fee_minor : Math.round(rewardBudgetMinor * (feePct / 100));
  const totalPayableMinor = isFundedLive
    ? campaign.total_payable_minor
    : rewardBudgetMinor + platformFeeMinor + Number(campaign.featured_fee_minor || 0);

  const now = new Date().toISOString();
  runInTransaction(() => {
    db.prepare(`
      UPDATE campaigns
      SET campaign_name = ?, task_title = ?, task_description = ?, category_slug = ?, instructions = ?,
          required_evidence = ?, eligible_countries_json = ?, eligibility_rules = ?, estimated_minutes = ?,
          currency_code = ?, reward_per_task_minor = ?, required_completions = ?,
          reward_budget_minor = ?, platform_fee_minor = ?, total_payable_minor = ?,
          is_featured = ?, is_demo_data = ?, campaign_status = ?, updated_at = ?
      WHERE id = ?
    `).run(
      campaignName, taskTitle, taskDescription, categorySlug, instructions,
      requiredEvidence, JSON.stringify(eligibleCountries), eligibilityRules, estimatedMinutes,
      finalCurrency, finalRewardMinor, finalCompletions,
      rewardBudgetMinor, platformFeeMinor, totalPayableMinor,
      isFeatured ? 1 : 0, isDemoData ? 1 : 0, nextStatus, now, campaignId
    );

    if (campaign.moderation_status === 'approved' && campaign.funding_status === 'funded') {
      ensureTaskPublishedForCampaign(campaignId);
    }
  });

  logAudit(actor.id, actor.role, 'CAMPAIGN_UPDATED', 'campaign', campaignId, { taskTitle, nextStatus, isDemoData }, req.ip || '');
  res.json({ ok: true });
});

adminRouter.delete('/campaigns/:id', (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const campaignId = sanitizeText(req.params.id, 64);
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId) as Record<string, any> | undefined;
  if (!campaign) {
    res.status(404).json({ error: 'Campaign / task not found.' });
    return;
  }
  if (campaign.funding_status === 'funded' && !campaign.is_demo_data) {
    res.status(400).json({ error: 'Funded live campaigns cannot be deleted to preserve escrow ledger history. Set status to Closed instead.' });
    return;
  }

  runInTransaction(() => {
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(campaignId);
  });

  logAudit(actor.id, actor.role, 'CAMPAIGN_DELETED', 'campaign', campaignId, { campaignName: campaign.campaign_name }, req.ip || '');
  res.json({ ok: true });
});

adminRouter.get('/submissions', (_req, res) => {
  const submissions = db.prepare(`
    SELECT s.*, t.title AS task_title, t.reward_minor, t.currency_code,
           p.full_name AS member_name, b.business_name
    FROM task_submissions s
    JOIN tasks t ON t.id = s.task_id
    JOIN campaigns c ON c.id = s.campaign_id
    JOIN businesses b ON b.id = c.business_id
    JOIN profiles p ON p.user_id = s.member_user_id
    WHERE s.status != 'started'
    ORDER BY COALESCE(s.submitted_at, s.started_at) DESC
    LIMIT 100
  `).all();
  res.json({ submissions });
});

adminRouter.post('/submissions/:id/review', async (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const submissionId = sanitizeText(req.params.id, 64);
  const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
  const rejectionReason = sanitizeText(req.body?.rejectionReason, 600);

  if (!decision) {
    res.status(400).json({ error: 'Decision must be approve or reject.' });
    return;
  }

  const sub = db.prepare('SELECT * FROM task_submissions WHERE id = ?').get(submissionId) as Record<string, any> | undefined;
  if (!sub) {
    res.status(404).json({ error: 'Submission not found.' });
    return;
  }

  if (decision === 'approve') {
    const result = await approveTaskSubmissionAndCredit({ submissionId, reviewerUserId: actor.id });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    logAudit(actor.id, actor.role, 'SUBMISSION_APPROVED', 'task_submission', submissionId, { creditedMinor: result.creditedMinor }, req.ip || '');
    res.json({ ok: true, creditedMinor: result.creditedMinor, creditedCurrency: result.creditedCurrency });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE task_submissions SET status = 'rejected', rejection_reason = ?, reviewed_by = ?, reviewed_at = ?
    WHERE id = ?
  `).run(rejectionReason || 'Rejected during admin review.', actor.id, now, submissionId);
  createNotification(sub.member_user_id, 'Submission Not Approved', rejectionReason || 'Rejected during review.', 'task');
  logAudit(actor.id, actor.role, 'SUBMISSION_REJECTED', 'task_submission', submissionId, { rejectionReason }, req.ip || '');
  res.json({ ok: true });
});

adminRouter.get('/withdrawals', (_req, res) => {
  const rows = db.prepare(`
    SELECT w.*, p.full_name AS member_name, p.country_code, u.email AS member_email,
           wl.available_balance_minor AS wallet_available_minor,
           wl.pending_balance_minor AS wallet_pending_minor,
           wl.total_withdrawn_minor AS wallet_total_withdrawn_minor
    FROM withdrawal_requests w
    JOIN profiles p ON p.user_id = w.user_id
    JOIN users u ON u.id = w.user_id
    LEFT JOIN wallets wl ON wl.id = w.wallet_id
    ORDER BY w.created_at DESC
  `).all() as Array<Record<string, any>>;
  res.json({
    withdrawals: rows.map((r) => {
      let payoutDetails: Record<string, string> = {};
      try {
        payoutDetails = JSON.parse(String(r.payout_details_json || '{}'));
      } catch {
        payoutDetails = {};
      }
      return {
        ...r,
        payoutDetails,
        reviewHistory: JSON.parse(String(r.review_history_json || '[]')),
      };
    }),
  });
});

adminRouter.post('/withdrawals/:id/decision', (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const withdrawalId = sanitizeText(req.params.id, 64);
  const decision = sanitizeText(req.body?.decision, 32) as
    | 'under_review'
    | 'approved'
    | 'processing'
    | 'paid'
    | 'rejected'
    | 'failed'
    | 'cancelled';
  const note = sanitizeText(req.body?.note, 400);
  const providerPayoutRef = sanitizeText(req.body?.providerPayoutRef, 120);

  const valid = ['under_review', 'approved', 'processing', 'paid', 'rejected', 'failed', 'cancelled'];
  if (!valid.includes(decision)) {
    res.status(400).json({ error: 'Invalid withdrawal status decision.' });
    return;
  }

  const result = reviewWithdrawalRequest({
    withdrawalId,
    decision,
    note,
    providerPayoutRef,
    actorUserId: actor.id,
  });

  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  logAudit(actor.id, actor.role, `WITHDRAWAL_${decision.toUpperCase()}`, 'withdrawal', withdrawalId, { note, providerPayoutRef }, req.ip || '');
  res.json({ ok: true });
});

// OWNER-ONLY PLATFORM TREASURY WITHDRAWALS
adminRouter.get('/treasury', requireRoles('owner'), (_req: AuthedRequest, res) => {
  const summary = getOwnerTreasurySummary();
  res.json({
    ...summary,
    sandboxMode: getSetting<boolean>('sandbox_payments_enabled', true),
  });
});

adminRouter.post('/treasury/withdraw', requireRoles('owner'), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const amountMinor = Math.round(Number(req.body?.amountMinor || 0));
  const currencyCode = sanitizeText(req.body?.currencyCode || 'USD', 5).toUpperCase();
  const payoutMethod = sanitizeText(req.body?.payoutMethod, 80);
  const accountName = sanitizeText(req.body?.accountName, 120);
  const accountNumber = sanitizeText(req.body?.accountNumber, 120);
  const bankOrNetwork = sanitizeText(req.body?.bankOrNetwork, 120);
  const providerPayoutRef = sanitizeText(req.body?.providerPayoutRef, 120);
  const notes = sanitizeText(req.body?.notes, 400);
  const settleImmediately = req.body?.settleImmediately === undefined ? true : Boolean(req.body?.settleImmediately);

  if (!Number.isFinite(amountMinor) || amountMinor <= 0 || !currencyCode || !payoutMethod || !accountName || !accountNumber) {
    res.status(400).json({ error: 'Valid positive amount, currency, payout method, account holder name, and destination account are required.' });
    return;
  }

  const result = createOwnerWithdrawal({
    ownerUserId: actor.id,
    amountMinor,
    currencyCode,
    payoutMethod,
    accountName,
    accountNumber,
    bankOrNetwork,
    providerPayoutRef,
    notes,
    settleImmediately,
  });

  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  logAudit(
    actor.id,
    actor.role,
    'OWNER_TREASURY_WITHDRAWAL',
    'owner_withdrawal',
    String(result.withdrawal?.id || ''),
    {
      payoutRef: result.withdrawal?.payout_ref,
      amountMinor,
      currencyCode,
      payoutMethod,
      status: result.withdrawal?.status,
    },
    req.ip || ''
  );

  res.status(201).json({ ok: true, withdrawal: result.withdrawal });
});

adminRouter.post('/treasury/withdrawals/:id/settle', requireRoles('owner'), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const withdrawalId = sanitizeText(req.params.id, 64);
  const providerPayoutRef = sanitizeText(req.body?.providerPayoutRef, 120);
  const note = sanitizeText(req.body?.note, 300);

  const result = settleOwnerWithdrawal({
    withdrawalId,
    ownerUserId: actor.id,
    providerPayoutRef,
    note,
  });

  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  logAudit(actor.id, actor.role, 'OWNER_TREASURY_SETTLED', 'owner_withdrawal', withdrawalId, { providerPayoutRef, note }, req.ip || '');
  res.json({ ok: true });
});

// OWNER-ONLY FINANCIAL REVENUE DASHBOARD
adminRouter.get('/revenue', requireRoles('owner'), (req: AuthedRequest, res) => {
  const currency = sanitizeText(req.query.currency, 5).toUpperCase();
  const fromDate = sanitizeText(req.query.from, 40);
  const toDate = sanitizeText(req.query.to, 40);

  const filters: string[] = [];
  const params: unknown[] = [];
  if (currency) {
    filters.push('currency_code = ?');
    params.push(currency);
  }
  if (fromDate) {
    filters.push('created_at >= ?');
    params.push(fromDate);
  }
  if (toDate) {
    filters.push('created_at <= ?');
    params.push(`${toDate}T23:59:59.999Z`);
  }

  const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const ledgerRows = db.prepare(`
    SELECT * FROM financial_ledger ${whereClause} ORDER BY created_at DESC LIMIT 250
  `).all(...params) as Array<Record<string, any>>;

  const bucketTotals = db.prepare(`
    SELECT account_bucket, direction, currency_code, COALESCE(SUM(amount_minor), 0) AS total_minor
    FROM financial_ledger ${whereClause}
    GROUP BY account_bucket, direction, currency_code
  `).all(...params) as Array<{ account_bucket: string; direction: string; currency_code: string; total_minor: number }>;

  const paymentSummary = db.prepare(`
    SELECT status, currency_code, COALESCE(SUM(amount_minor), 0) AS total_minor, COUNT(*) AS tx_count
    FROM payment_transactions
    GROUP BY status, currency_code
  `).all();

  const webhooks = db.prepare(`SELECT * FROM payment_webhooks ORDER BY created_at DESC LIMIT 50`).all();

  res.json({
    bucketTotals,
    paymentSummary,
    ledgerEntries: ledgerRows,
    webhooks,
  });
});

adminRouter.post('/wallet-adjustment', requireRoles('owner'), async (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const targetUserId = sanitizeText(req.body?.userId, 64);
  const direction = req.body?.direction === 'debit' ? 'debit' : 'credit';
  const amountMinor = Math.round(Number(req.body?.amountMinor || 0));
  const reason = sanitizeText(req.body?.reason, 300);

  if (!targetUserId || amountMinor <= 0 || reason.length < 8) {
    res.status(400).json({ error: 'Valid user, positive amount, and audit reason (8+ chars) are required.' });
    return;
  }

  const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(targetUserId) as Record<string, any> | undefined;
  if (!wallet) {
    res.status(404).json({ error: 'Member wallet not found.' });
    return;
  }
  if (direction === 'debit' && Number(wallet.available_balance_minor) < amountMinor) {
    res.status(400).json({ error: 'Cannot debit more than wallet available balance.' });
    return;
  }

  const now = new Date().toISOString();
  const signedAmount = direction === 'credit' ? amountMinor : -amountMinor;
  const ref = generateReference('ADJ');

  runInTransaction(() => {
    db.prepare(`
      UPDATE wallets SET available_balance_minor = available_balance_minor + ?, updated_at = ? WHERE id = ?
    `).run(signedAmount, now, wallet.id);

    db.prepare(`
      INSERT INTO wallet_transactions (
        id, reference, user_id, wallet_id, tx_type, amount_minor, currency_code,
        original_amount_minor, original_currency_code, exchange_rate, rate_timestamp,
        status, related_type, related_id, description, created_at
      ) VALUES (?, ?, ?, ?, 'adjustment', ?, ?, ?, ?, 1, ?, 'completed', 'owner_adjustment', ?, ?, ?)
    `).run(
      generateId('wtx'), ref, targetUserId, wallet.id, signedAmount, wallet.currency_code,
      signedAmount, wallet.currency_code, now, actor.id, `Owner adjustment: ${reason}`, now
    );

    db.prepare(`
      INSERT INTO financial_ledger (
        id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
        user_id, idempotency_key, description, created_by, created_at
      ) VALUES (?, ?, 'member_liability', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('ldg'), generateReference('LDG'), direction, amountMinor, wallet.currency_code,
      targetUserId, `adj_${ref}`, `Traceable owner adjustment (${reason})`, actor.id, now
    );
  });

  logAudit(actor.id, actor.role, 'WALLET_ADJUSTMENT', 'wallet', wallet.id, { targetUserId, direction, amountMinor, reason, ref }, req.ip || '');
  createNotification(targetUserId, 'Wallet Adjustment Recorded', `${ref}: ${reason}`, 'wallet');
  res.json({ ok: true, reference: ref });
});

adminRouter.get('/countries', (_req, res) => {
  const countries = db.prepare('SELECT * FROM countries ORDER BY name ASC').all().map((c) => ({
    ...c,
    payout_methods: JSON.parse(String(c.payout_methods_json || '[]')),
  }));
  const currencies = db.prepare('SELECT * FROM currencies ORDER BY code ASC').all();
  const rates = db.prepare('SELECT * FROM exchange_rates ORDER BY target_currency ASC').all();
  res.json({ countries, currencies, rates });
});

adminRouter.put('/countries/:code', requireRoles('owner'), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const code = sanitizeText(req.params.code, 5).toUpperCase();
  const isEnabled = req.body?.isEnabled ? 1 : 0;
  const payoutSupported = req.body?.payoutSupported ? 1 : 0;
  const payoutMethods = Array.isArray(req.body?.payoutMethods)
    ? req.body.payoutMethods.map((m: unknown) => sanitizeText(m, 60)).filter(Boolean)
    : [];
  const restrictedReason = sanitizeText(req.body?.restrictedReason, 300);

  db.prepare(`
    UPDATE countries
    SET is_enabled = ?, payout_supported = ?, payout_methods_json = ?, restricted_reason = ?
    WHERE code = ?
  `).run(isEnabled, payoutSupported, JSON.stringify(payoutMethods), restrictedReason, code);

  logAudit(actor.id, actor.role, 'COUNTRY_CONFIG_UPDATED', 'country', code, { isEnabled, payoutSupported, payoutMethods }, req.ip || '');
  res.json({ ok: true });
});

adminRouter.post('/countries/enable-sandbox-payouts', requireRoles('owner'), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const defaultMethods = [
    'Bank Transfer (Sandbox/Verified)',
    'Mobile Money / Wallet (Sandbox)',
    'Paystack / Stripe Express (Pending Live Keys)',
  ];
  const countries = db.prepare('SELECT code, payout_supported, payout_methods_json FROM countries').all() as Array<{
    code: string;
    payout_supported: number;
    payout_methods_json: string;
  }>;

  let updated = 0;
  for (const c of countries) {
    let methods: string[] = [];
    try {
      methods = JSON.parse(String(c.payout_methods_json || '[]'));
    } catch {
      methods = [];
    }
    if (!c.payout_supported || methods.length === 0) {
      db.prepare(`UPDATE countries SET is_enabled = 1, payout_supported = 1, payout_methods_json = ? WHERE code = ?`).run(
        JSON.stringify(methods.length > 0 ? methods : defaultMethods),
        c.code
      );
      updated += 1;
    }
  }

  logAudit(actor.id, actor.role, 'SANDBOX_PAYOUTS_BULK_ENABLED', 'countries', 'all', { updated }, req.ip || '');
  res.json({ ok: true, updated });
});

adminRouter.put('/currencies/:code', requireRoles('owner'), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const code = sanitizeText(req.params.code, 5).toUpperCase();
  const isEnabled = req.body?.isEnabled ? 1 : 0;
  const minWithdrawalMinor = Math.max(100, Math.round(Number(req.body?.minWithdrawalMinor || 1000)));
  const maxWithdrawalMinor = Math.max(minWithdrawalMinor, Math.round(Number(req.body?.maxWithdrawalMinor || 500000)));

  db.prepare(`
    UPDATE currencies SET is_enabled = ?, min_withdrawal_minor = ?, max_withdrawal_minor = ? WHERE code = ?
  `).run(isEnabled, minWithdrawalMinor, maxWithdrawalMinor, code);

  logAudit(actor.id, actor.role, 'CURRENCY_CONFIG_UPDATED', 'currency', code, { isEnabled, minWithdrawalMinor, maxWithdrawalMinor }, req.ip || '');
  res.json({ ok: true });
});

adminRouter.get('/providers', (_req, res) => {
  const providers = db.prepare('SELECT * FROM provider_integrations ORDER BY provider_name ASC').all().map((p) => ({
    ...p,
    requiredCredentials: JSON.parse(String(p.required_credentials_json || '[]')),
  }));
  const conversions = db.prepare('SELECT * FROM provider_conversions ORDER BY created_at DESC LIMIT 50').all();
  res.json({ providers, conversions });
});

adminRouter.put('/providers/:id', requireRoles('owner'), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const id = sanitizeText(req.params.id, 64);
  const status = ['disabled', 'sandbox', 'configured'].includes(req.body?.status) ? req.body.status : 'disabled';
  const commissionSharePct = Math.max(0, Math.min(90, Number(req.body?.commissionSharePct || 30)));
  const trackingUrlTemplate = sanitizeText(req.body?.trackingUrlTemplate, 300);

  db.prepare(`
    UPDATE provider_integrations
    SET status = ?, commission_share_pct = ?, tracking_url_template = ?, updated_at = ?
    WHERE id = ?
  `).run(status, commissionSharePct, trackingUrlTemplate, new Date().toISOString(), id);

  logAudit(actor.id, actor.role, 'EXTERNAL_PROVIDER_UPDATED', 'provider', id, { status, commissionSharePct }, req.ip || '');
  res.json({ ok: true });
});

adminRouter.post('/providers/:id/sandbox-conversion', requireRoles('owner'), async (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const providerId = sanitizeText(req.params.id, 64);
  const memberUserId = sanitizeText(req.body?.memberUserId, 64);
  const externalRef = sanitizeText(req.body?.externalRef, 120);
  const providerPayoutMinor = Math.round(Number(req.body?.providerPayoutMinor || 0));

  if (!externalRef || !memberUserId || providerPayoutMinor <= 0) {
    res.status(400).json({ error: 'Provider ID, member ID, unique external reference, and positive payout are required.' });
    return;
  }

  const provider = db.prepare('SELECT * FROM provider_integrations WHERE id = ?').get(providerId) as Record<string, any> | undefined;
  if (!provider || provider.status === 'disabled') {
    res.status(400).json({ error: 'External task provider is disabled. Enable sandbox or configured mode first.' });
    return;
  }

  const dup = db.prepare('SELECT id FROM provider_conversions WHERE external_ref = ?').get(externalRef);
  if (dup) {
    res.status(409).json({ error: 'Duplicate provider conversion reference blocked.' });
    return;
  }

  const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(memberUserId) as Record<string, any> | undefined;
  if (!wallet) {
    res.status(404).json({ error: 'Member wallet not found.' });
    return;
  }

  const commissionMinor = Math.round(providerPayoutMinor * (Number(provider.commission_share_pct) / 100));
  const memberShareUsd = providerPayoutMinor - commissionMinor;
  const conv = await convertMinorAmount(memberShareUsd, 'USD', String(wallet.currency_code));
  if (!conv.available) {
    res.status(503).json({ error: conv.error });
    return;
  }

  const now = new Date().toISOString();
  const convId = generateId('pcv');

  runInTransaction(() => {
    db.prepare(`
      INSERT INTO provider_conversions (id, provider_id, external_ref, member_user_id, provider_payout_minor, member_reward_minor, platform_commission_minor, currency_code, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'USD', 'verified', ?)
    `).run(convId, providerId, externalRef, memberUserId, providerPayoutMinor, memberShareUsd, commissionMinor, now);

    db.prepare(`
      UPDATE wallets SET available_balance_minor = available_balance_minor + ?, total_earned_minor = total_earned_minor + ?, updated_at = ? WHERE id = ?
    `).run(conv.convertedMinor, conv.convertedMinor, now, wallet.id);

    db.prepare(`
      INSERT INTO wallet_transactions (
        id, reference, user_id, wallet_id, tx_type, amount_minor, currency_code,
        original_amount_minor, original_currency_code, exchange_rate, rate_timestamp,
        status, related_type, related_id, description, created_at
      ) VALUES (?, ?, ?, ?, 'provider_reward', ?, ?, ?, 'USD', ?, ?, 'completed', 'provider_conversion', ?, ?, ?)
    `).run(
      generateId('wtx'), generateReference('PRV'), memberUserId, wallet.id,
      conv.convertedMinor, wallet.currency_code, memberShareUsd, conv.rate, conv.rateTimestamp,
      convId, `External partner activity (${provider.provider_name})`, now
    );

    db.prepare(`
      INSERT INTO financial_ledger (id, ledger_ref, account_bucket, direction, amount_minor, currency_code, user_id, idempotency_key, description, created_by, created_at)
      VALUES (?, ?, 'provider_revenue', 'credit', ?, 'USD', ?, ?, ?, ?, ?)
    `).run(generateId('ldg'), generateReference('LDG'), commissionMinor, memberUserId, `prv_rev_${externalRef}`, `External provider commission (${externalRef})`, actor.id, now);

    db.prepare(`
      INSERT INTO financial_ledger (id, ledger_ref, account_bucket, direction, amount_minor, currency_code, user_id, idempotency_key, description, created_by, created_at)
      VALUES (?, ?, 'member_liability', 'credit', ?, ?, ?, ?, ?, ?, ?)
    `).run(generateId('ldg'), generateReference('LDG'), conv.convertedMinor, wallet.currency_code, memberUserId, `prv_mem_${externalRef}`, `External provider member share (${externalRef})`, actor.id, now);
  });

  logAudit(actor.id, actor.role, 'PROVIDER_CONVERSION_RECORDED', 'provider_conversion', convId, { externalRef, providerPayoutMinor }, req.ip || '');
  res.status(201).json({ ok: true });
});

adminRouter.get('/referrals', (_req, res) => {
  const referrals = db.prepare(`
    SELECT r.*, p1.full_name AS referrer_name, p2.full_name AS referred_name
    FROM referrals r
    JOIN profiles p1 ON p1.user_id = r.referrer_user_id
    JOIN profiles p2 ON p2.user_id = r.referred_user_id
    ORDER BY r.created_at DESC
  `).all();
  res.json({ referrals });
});

adminRouter.get('/subscriptions', (_req, res) => {
  const plans = db.prepare('SELECT * FROM subscription_plans ORDER BY price_minor ASC').all().map((p) => ({
    ...p,
    features: JSON.parse(String(p.features_json || '[]')),
  }));
  res.json({ plans });
});

adminRouter.put('/subscriptions/:id', requireRoles('owner'), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const id = sanitizeText(req.params.id, 64);
  const priceMinor = Math.max(0, Math.round(Number(req.body?.priceMinor || 0)));
  const maxActiveCampaigns = Math.max(1, Math.round(Number(req.body?.maxActiveCampaigns || 2)));
  const prioritySupport = req.body?.prioritySupport ? 1 : 0;

  db.prepare(`
    UPDATE subscription_plans SET price_minor = ?, max_active_campaigns = ?, priority_support = ? WHERE id = ?
  `).run(priceMinor, maxActiveCampaigns, prioritySupport, id);

  logAudit(actor.id, actor.role, 'SUBSCRIPTION_PLAN_UPDATED', 'subscription_plan', id, { priceMinor, maxActiveCampaigns }, req.ip || '');
  res.json({ ok: true });
});

adminRouter.get('/support', (_req, res) => {
  const tickets = db.prepare(`
    SELECT t.*, p.full_name AS requester_name, u.email AS requester_email
    FROM support_tickets t
    JOIN profiles p ON p.user_id = t.user_id
    JOIN users u ON u.id = t.user_id
    ORDER BY t.created_at DESC
  `).all() as Array<Record<string, any>>;

  const enriched = tickets.map((t) => ({
    ...t,
    replies: db.prepare(`
      SELECT r.*, p.full_name AS author_name FROM support_replies r
      JOIN profiles p ON p.user_id = r.author_user_id
      WHERE r.ticket_id = ? ORDER BY r.created_at ASC
    `).all(t.id),
  }));
  const contactMessages = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 50').all();
  res.json({ tickets: enriched, contactMessages });
});

adminRouter.post('/support/:id/reply', (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const ticketId = sanitizeText(req.params.id, 64);
  const message = sanitizeText(req.body?.message, 2000);
  const status = ['open', 'in_progress', 'resolved', 'closed'].includes(req.body?.status) ? req.body.status : 'in_progress';

  if (!message) {
    res.status(400).json({ error: 'Reply message is required.' });
    return;
  }

  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId) as Record<string, any> | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO support_replies (id, ticket_id, author_user_id, author_role, message, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(generateId('rpl'), ticketId, actor.id, actor.role, message, now);
  db.prepare('UPDATE support_tickets SET status = ?, assigned_admin_id = ?, updated_at = ? WHERE id = ?').run(status, actor.id, now, ticketId);

  createNotification(ticket.user_id, `Support Update (${ticket.ticket_ref})`, `An administrator replied to "${ticket.subject}".`, 'support');
  res.json({ ok: true });
});

adminRouter.get('/settings', (_req, res) => {
  const rows = db.prepare('SELECT * FROM platform_settings').all() as Array<{ key: string; value_json: string; updated_at: string }>;
  const settings: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      settings[r.key] = JSON.parse(r.value_json);
    } catch {
      settings[r.key] = r.value_json;
    }
  }

  const envStatus = {
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET),
    paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY),
    flutterwaveConfigured: Boolean(process.env.FLUTTERWAVE_SECRET_KEY),
    smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
    exchangeRateApiConfigured: Boolean(process.env.EXCHANGE_RATE_API_URL || true), // uses open.er-api.com unless overridden
  };

  res.json({ settings, envStatus });
});

adminRouter.put('/settings', requireRoles('owner'), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const updates = req.body?.settings;
  if (!updates || typeof updates !== 'object') {
    res.status(400).json({ error: 'Settings payload is required.' });
    return;
  }

  const allowedKeys = new Set([
    'platform_commission_pct',
    'featured_campaign_fee_minor',
    'featured_campaign_currency',
    'featured_campaign_days',
    'referral_enabled',
    'referral_reward_minor',
    'referral_currency',
    'referral_max_per_member',
    'min_qualifying_tasks_for_referral',
    'sandbox_payments_enabled',
    'auto_settle_withdrawals',
    'announcement_banner',
    'homepage_hero_subcopy',
  ]);

  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO platform_settings (key, value_json, updated_by, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `);

  for (const [key, val] of Object.entries(updates)) {
    if (!allowedKeys.has(key)) continue;
    upsert.run(key, JSON.stringify(val), actor.id, now);
  }

  logAudit(actor.id, actor.role, 'PLATFORM_SETTINGS_UPDATED', 'platform_settings', 'global', { keys: Object.keys(updates) }, req.ip || '');
  res.json({ ok: true });
});

adminRouter.get('/audit-logs', (_req, res) => {
  const logs = db.prepare(`
    SELECT l.*, p.full_name AS actor_name
    FROM admin_audit_logs l
    LEFT JOIN profiles p ON p.user_id = l.actor_user_id
    ORDER BY l.created_at DESC
    LIMIT 150
  `).all();
  const outbox = db.prepare('SELECT * FROM email_outbox ORDER BY created_at DESC LIMIT 30').all();
  res.json({ logs, outbox });
});

adminRouter.get('/reports/csv', requireRoles('owner'), (_req, res) => {
  const rows = db.prepare(`
    SELECT ledger_ref, account_bucket, direction, amount_minor, currency_code, user_id, campaign_id, withdrawal_id, description, created_by, created_at
    FROM financial_ledger ORDER BY created_at DESC
  `).all() as Array<Record<string, any>>;

  const headers = ['Ledger Ref', 'Bucket', 'Direction', 'Amount', 'Currency', 'User ID', 'Campaign ID', 'Withdrawal ID', 'Description', 'Created By', 'Timestamp'];
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push([
      r.ledger_ref,
      r.account_bucket,
      r.direction,
      (Number(r.amount_minor) / 100).toFixed(2),
      r.currency_code,
      r.user_id || '',
      r.campaign_id || '',
      r.withdrawal_id || '',
      `"${String(r.description).replace(/"/g, '""')}"`,
      r.created_by,
      r.created_at,
    ].join(','));
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="earnsphere-financial-ledger.csv"');
  res.send(lines.join('\n'));
});
