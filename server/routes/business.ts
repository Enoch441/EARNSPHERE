import { Router } from 'express';
import { db, runInTransaction } from '../db.ts';
import {
  requireAuth,
  requireRoles,
  generateId,
  generateReference,
  sanitizeText,
  isSafeHttpUrl,
  rateLimit,
  type AuthedRequest,
} from '../security.ts';
import {
  approveTaskSubmissionAndCredit,
  createNotification,
  ensureTaskPublishedForCampaign,
  getSetting,
  settleCampaignPayment,
} from '../ledger.ts';
import { convertMinorAmount } from '../currency.ts';

export const businessRouter = Router();
businessRouter.use(requireAuth, requireRoles('business'));

function getBusinessForUser(userId: string): Record<string, any> | undefined {
  return db.prepare('SELECT * FROM businesses WHERE owner_user_id = ?').get(userId) as Record<string, any> | undefined;
}

businessRouter.get('/dashboard', (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const business = getBusinessForUser(uid);
  if (!business) {
    res.status(404).json({ error: 'Business profile not found.' });
    return;
  }

  const verifications = db.prepare(`
    SELECT * FROM business_verifications WHERE business_id = ? ORDER BY submitted_at DESC LIMIT 5
  `).all(business.id);

  const campaigns = db.prepare(`
    SELECT c.*, cat.name AS category_name,
      (SELECT COUNT(*) FROM task_submissions s WHERE s.campaign_id = c.id AND s.status IN ('pending_review', 'under_review')) AS pending_reviews,
      (SELECT COUNT(*) FROM task_submissions s WHERE s.campaign_id = c.id AND s.status = 'rejected') AS rejected_count
    FROM campaigns c
    JOIN task_categories cat ON cat.slug = c.category_slug
    WHERE c.business_id = ?
    ORDER BY c.created_at DESC
  `).all(business.id) as Array<Record<string, any>>;

  const totalSpentMinor = (db.prepare(`
    SELECT COALESCE(SUM(amount_minor), 0) AS total FROM payment_transactions WHERE business_id = ? AND status = 'settled'
  `).get(business.id) as { total: number }).total;

  const currentPlan = db.prepare('SELECT * FROM subscription_plans WHERE id = ? OR slug = ?').get(
    business.subscription_plan_id,
    business.subscription_plan_id
  );

  const notifications = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15').all(uid);

  const providersConfig = getSetting<Record<string, any>>('payment_providers_config', {});
  const paymentIntegrationStatus = {
    sandboxEnabled: getSetting<boolean>('sandbox_payments_enabled', true),
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY),
    flutterwaveConfigured: Boolean(process.env.FLUTTERWAVE_SECRET_KEY),
    providersConfig,
  };

  res.json({
    business,
    verifications,
    campaigns: campaigns.map((c) => ({
      ...c,
      eligibleCountries: JSON.parse(String(c.eligible_countries_json || '[]')),
    })),
    summary: {
      totalCampaigns: campaigns.length,
      activeCampaigns: campaigns.filter((c) => c.campaign_status === 'active').length,
      pendingReviews: campaigns.reduce((acc, c) => acc + Number(c.pending_reviews || 0), 0),
      totalApprovedCompletions: campaigns.reduce((acc, c) => acc + Number(c.approved_completions || 0), 0),
      totalFundedMinor: totalSpentMinor,
    },
    currentPlan,
    pricingConfig: {
      platformCommissionPct: getSetting<number>('platform_commission_pct', 20),
      featuredCampaignFeeMinor: getSetting<number>('featured_campaign_fee_minor', 2500),
      featuredCampaignCurrency: getSetting<string>('featured_campaign_currency', 'USD'),
      featuredCampaignDays: getSetting<number>('featured_campaign_days', 7),
    },
    paymentIntegrationStatus,
    notifications,
  });
});

businessRouter.post('/verification', rateLimit(5, 60_000), (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const business = getBusinessForUser(uid);
  if (!business) {
    res.status(404).json({ error: 'Business record not found.' });
    return;
  }

  const businessName = sanitizeText(req.body?.businessName || business.business_name, 150);
  const contactPerson = sanitizeText(req.body?.contactPerson || business.contact_person, 120);
  const website = sanitizeText(req.body?.website || '', 240);
  const description = sanitizeText(req.body?.description || '', 1500);
  const registrationNumber = sanitizeText(req.body?.registrationNumber, 100);
  const taxId = sanitizeText(req.body?.taxId, 100);
  const documentNotes = sanitizeText(req.body?.documentNotes, 1000);
  const documentFilename = sanitizeText(req.body?.documentFilename, 200);

  if (!businessName || !registrationNumber || !documentNotes) {
    res.status(400).json({ error: 'Business name, registration number, and verification documentation notes are required.' });
    return;
  }
  if (website && !isSafeHttpUrl(website)) {
    res.status(400).json({ error: 'Website URL must start with http:// or https://' });
    return;
  }

  const now = new Date().toISOString();
  runInTransaction(() => {
    db.prepare(`
      UPDATE businesses
      SET business_name = ?, contact_person = ?, website = ?, description = ?, verification_status = 'pending', updated_at = ?
      WHERE id = ?
    `).run(businessName, contactPerson, website, description, now, business.id);

    db.prepare(`
      INSERT INTO business_verifications (
        id, business_id, registration_number, tax_id, document_notes, document_filename, submitted_at, decision
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
    `).run(generateId('bvf'), business.id, registrationNumber, taxId, documentNotes, documentFilename, now);
  });

  createNotification(uid, 'Business Verification Submitted', 'Your verification documents are under review by EARNSPHERE administrators.', 'account');
  res.status(201).json({ ok: true });
});

businessRouter.post('/campaigns', rateLimit(15, 60_000), async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const business = getBusinessForUser(uid);
  if (!business) {
    res.status(404).json({ error: 'Business account not found.' });
    return;
  }

  const campaignName = sanitizeText(req.body?.campaignName, 140);
  const taskTitle = sanitizeText(req.body?.taskTitle, 140);
  const taskDescription = sanitizeText(req.body?.taskDescription, 2000);
  const categorySlug = sanitizeText(req.body?.categorySlug, 64);
  const instructions = sanitizeText(req.body?.instructions, 4000);
  const requiredEvidence = sanitizeText(req.body?.requiredEvidence, 500);
  const eligibleCountries = Array.isArray(req.body?.eligibleCountries)
    ? req.body.eligibleCountries.map((c: unknown) => sanitizeText(c, 5).toUpperCase()).filter(Boolean)
    : [];
  const eligibilityRules = sanitizeText(req.body?.eligibilityRules || 'Verified email required', 400);
  const estimatedMinutes = Math.max(1, Math.min(240, Math.round(Number(req.body?.estimatedMinutes || 10))));
  const currencyCode = sanitizeText(req.body?.currencyCode || 'USD', 5).toUpperCase();
  const rewardPerTaskMinor = Math.round(Number(req.body?.rewardPerTaskMinor || 0));
  const requiredCompletions = Math.round(Number(req.body?.requiredCompletions || 0));
  const isFeatured = Boolean(req.body?.isFeatured);
  const saveAsDraft = Boolean(req.body?.saveAsDraft);
  const supportingAttachmentName = sanitizeText(req.body?.supportingAttachmentName, 200);
  const campaignTerms = sanitizeText(req.body?.campaignTerms, 2000);
  const startsAt = sanitizeText(req.body?.startsAt, 40) || null;
  const endsAt = sanitizeText(req.body?.endsAt, 40) || null;

  if (!campaignName || !taskTitle || !taskDescription || !instructions || !requiredEvidence || eligibleCountries.length === 0) {
    res.status(400).json({ error: 'All campaign fields, instructions, required evidence, and at least one eligible country are required.' });
    return;
  }
  if (rewardPerTaskMinor <= 0 || requiredCompletions <= 0 || requiredCompletions > 100000) {
    res.status(400).json({ error: 'Reward per completion and required completions must be positive integers.' });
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

  // Enforce subscription active campaign limit when submitting for review
  if (!saveAsDraft) {
    const plan = db.prepare('SELECT max_active_campaigns FROM subscription_plans WHERE id = ? OR slug = ?').get(
      business.subscription_plan_id,
      business.subscription_plan_id
    ) as { max_active_campaigns: number } | undefined;
    const activeCount = (db.prepare(`
      SELECT COUNT(*) AS cnt FROM campaigns WHERE business_id = ? AND campaign_status IN ('pending_review', 'awaiting_funding', 'active')
    `).get(business.id) as { cnt: number }).cnt;
    if (plan && activeCount >= plan.max_active_campaigns) {
      res.status(403).json({
        error: `Your current subscription plan allows up to ${plan.max_active_campaigns} active/queued campaigns. Upgrade your plan or close completed campaigns.`,
      });
      return;
    }
  }

  // Calculate transparent budget from owner-configured platform fee
  const commissionPct = getSetting<number>('platform_commission_pct', 20);
  const rewardBudgetMinor = rewardPerTaskMinor * requiredCompletions;
  const platformFeeMinor = Math.round(rewardBudgetMinor * (commissionPct / 100));

  let featuredFeeMinor = 0;
  if (isFeatured) {
    const baseFeaturedMinor = getSetting<number>('featured_campaign_fee_minor', 2500);
    const baseFeaturedCurr = getSetting<string>('featured_campaign_currency', 'USD');
    const conv = await convertMinorAmount(baseFeaturedMinor, baseFeaturedCurr, currencyCode);
    if (!conv.available) {
      res.status(503).json({ error: conv.error || 'Exchange rate unavailable to price featured placement in selected currency.' });
      return;
    }
    featuredFeeMinor = conv.convertedMinor;
  }

  const totalPayableMinor = rewardBudgetMinor + platformFeeMinor + featuredFeeMinor;
  const now = new Date().toISOString();
  const campaignId = generateId('cmp');
  const modStatus = saveAsDraft ? 'draft' : 'pending_review';
  const campStatus = saveAsDraft ? 'draft' : 'pending_review';

  db.prepare(`
    INSERT INTO campaigns (
      id, business_id, campaign_name, task_title, task_description, category_slug, instructions,
      required_evidence, eligible_countries_json, eligibility_rules, estimated_minutes,
      currency_code, reward_per_task_minor, required_completions, approved_completions,
      reward_budget_minor, platform_fee_pct, platform_fee_minor, total_payable_minor,
      is_featured, featured_fee_minor, funding_status, moderation_status, campaign_status,
      supporting_attachment_name, campaign_terms, starts_at, ends_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 'unfunded', ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    campaignId, business.id, campaignName, taskTitle, taskDescription, categorySlug, instructions,
    requiredEvidence, JSON.stringify(eligibleCountries), eligibilityRules, estimatedMinutes,
    currencyCode, rewardPerTaskMinor, requiredCompletions,
    rewardBudgetMinor, commissionPct, platformFeeMinor, totalPayableMinor,
    isFeatured ? 1 : 0, featuredFeeMinor, modStatus, campStatus,
    supportingAttachmentName, campaignTerms, startsAt, endsAt, now, now
  );

  if (!saveAsDraft) {
    createNotification(uid, 'Campaign Submitted for Review', `"${campaignName}" is queued for moderation review before funding.`, 'campaign');
  }

  const created = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
  res.status(201).json({ campaign: created });
});

businessRouter.put('/campaigns/:id', (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const business = getBusinessForUser(uid);
  const campaignId = sanitizeText(req.params.id, 64);
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ? AND business_id = ?').get(campaignId, business?.id) as Record<string, any> | undefined;
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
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

  if (!campaignName || !taskTitle || !taskDescription || !instructions || !requiredEvidence || eligibleCountries.length === 0) {
    res.status(400).json({ error: 'All task fields, instructions, required evidence, and at least one country are required.' });
    return;
  }

  const now = new Date().toISOString();
  const isFunded = campaign.funding_status === 'funded';

  if (isFunded) {
    const requestedStatus = req.body?.campaignStatus === 'paused' ? 'paused' : req.body?.campaignStatus === 'active' ? 'active' : campaign.campaign_status;
    db.prepare(`
      UPDATE campaigns
      SET campaign_name = ?, task_title = ?, task_description = ?, instructions = ?, required_evidence = ?,
          eligibility_rules = ?, estimated_minutes = ?, eligible_countries_json = ?, campaign_status = ?, updated_at = ?
      WHERE id = ?
    `).run(
      campaignName, taskTitle, taskDescription, instructions, requiredEvidence,
      eligibilityRules, estimatedMinutes, JSON.stringify(eligibleCountries), requestedStatus, now, campaignId
    );
    ensureTaskPublishedForCampaign(campaignId);
    res.json({ ok: true });
    return;
  }

  // Unfunded campaigns can update budget, currency, reward, completions, and category too
  const currencyCode = sanitizeText(req.body?.currencyCode ?? campaign.currency_code, 5).toUpperCase();
  const rewardPerTaskMinor = Math.round(Number(req.body?.rewardPerTaskMinor ?? campaign.reward_per_task_minor));
  const requiredCompletions = Math.round(Number(req.body?.requiredCompletions ?? campaign.required_completions));

  if (rewardPerTaskMinor <= 0 || requiredCompletions <= 0 || requiredCompletions > 100000) {
    res.status(400).json({ error: 'Reward and required completions must be positive integers.' });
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

  const commissionPct = Number(campaign.platform_fee_pct || getSetting<number>('platform_commission_pct', 20));
  const rewardBudgetMinor = rewardPerTaskMinor * requiredCompletions;
  const platformFeeMinor = Math.round(rewardBudgetMinor * (commissionPct / 100));
  const totalPayableMinor = rewardBudgetMinor + platformFeeMinor + Number(campaign.featured_fee_minor || 0);

  db.prepare(`
    UPDATE campaigns
    SET campaign_name = ?, task_title = ?, task_description = ?, category_slug = ?, instructions = ?,
        required_evidence = ?, eligible_countries_json = ?, eligibility_rules = ?, estimated_minutes = ?,
        currency_code = ?, reward_per_task_minor = ?, required_completions = ?,
        reward_budget_minor = ?, platform_fee_minor = ?, total_payable_minor = ?, updated_at = ?
    WHERE id = ?
  `).run(
    campaignName, taskTitle, taskDescription, categorySlug, instructions,
    requiredEvidence, JSON.stringify(eligibleCountries), eligibilityRules, estimatedMinutes,
    currencyCode, rewardPerTaskMinor, requiredCompletions,
    rewardBudgetMinor, platformFeeMinor, totalPayableMinor, now, campaignId
  );

  res.json({ ok: true });
});

businessRouter.delete('/campaigns/:id', (req: AuthedRequest, res) => {
  const business = getBusinessForUser(req.authUser!.id);
  const campaignId = sanitizeText(req.params.id, 64);
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ? AND business_id = ?').get(campaignId, business?.id) as Record<string, any> | undefined;
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }
  if (campaign.funding_status === 'funded') {
    res.status(400).json({ error: 'Funded campaigns cannot be deleted. Pause the campaign instead.' });
    return;
  }
  db.prepare('DELETE FROM campaigns WHERE id = ?').run(campaignId);
  res.json({ ok: true });
});

businessRouter.post('/campaigns/:id/submit-review', (req: AuthedRequest, res) => {
  const business = getBusinessForUser(req.authUser!.id);
  const campaignId = sanitizeText(req.params.id, 64);
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ? AND business_id = ?').get(campaignId, business?.id) as Record<string, any> | undefined;
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }
  if (campaign.moderation_status !== 'draft' && campaign.moderation_status !== 'rejected') {
    res.status(400).json({ error: 'Campaign has already been submitted for review.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE campaigns SET moderation_status = 'pending_review', campaign_status = 'pending_review', updated_at = ? WHERE id = ?
  `).run(now, campaign.id);
  res.json({ ok: true });
});

businessRouter.post('/campaigns/:id/fund', rateLimit(10, 60_000), (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const business = getBusinessForUser(uid);
  const campaignId = sanitizeText(req.params.id, 64);
  const provider = sanitizeText(req.body?.provider || 'sandbox_gateway', 40);
  const mode = req.body?.mode === 'live' ? 'live' : 'sandbox';
  const idempotencyKey = sanitizeText(req.body?.idempotencyKey || `camp_fund_${campaignId}`, 120);

  if (!business) {
    res.status(404).json({ error: 'Business profile not found.' });
    return;
  }

  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ? AND business_id = ?').get(campaignId, business.id) as Record<string, any> | undefined;
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }
  if (campaign.moderation_status !== 'approved') {
    res.status(400).json({ error: 'Campaign must pass moderation approval before funding.' });
    return;
  }
  if (campaign.funding_status === 'funded') {
    res.status(409).json({ error: 'Campaign is already funded.' });
    return;
  }

  // Enforce explicit credential check for live payments
  if (mode === 'live') {
    const keyMap: Record<string, string | undefined> = {
      stripe: process.env.STRIPE_SECRET_KEY,
      paystack: process.env.PAYSTACK_SECRET_KEY,
      flutterwave: process.env.FLUTTERWAVE_SECRET_KEY,
    };
    if (!keyMap[provider]) {
      res.status(503).json({
        error: `Live ${provider} payments are disabled because ${provider.toUpperCase()}_SECRET_KEY is not configured in server secrets. Use Sandbox Test Checkout or configure live credentials.`,
      });
      return;
    }
  } else {
    if (!getSetting<boolean>('sandbox_payments_enabled', true)) {
      res.status(403).json({ error: 'Sandbox test payments have been disabled by the Platform Owner.' });
      return;
    }
  }

  // Idempotent payment transaction lookup
  const existingPtx = db.prepare('SELECT * FROM payment_transactions WHERE idempotency_key = ?').get(idempotencyKey) as Record<string, any> | undefined;
  if (existingPtx && existingPtx.status === 'settled') {
    res.json({ ok: true, paymentTransaction: existingPtx, alreadySettled: true });
    return;
  }

  const now = new Date().toISOString();
  const ptxId = existingPtx?.id || generateId('ptx');
  const txRef = existingPtx?.tx_ref || generateReference('PAY');

  if (!existingPtx) {
    db.prepare(`
      INSERT INTO payment_transactions (
        id, tx_ref, idempotency_key, user_id, business_id, purpose, related_id,
        provider, mode, amount_minor, currency_code, status, created_at
      ) VALUES (?, ?, ?, ?, ?, 'campaign_funding', ?, ?, ?, ?, ?, 'pending', ?)
    `).run(
      ptxId, txRef, idempotencyKey, uid, business.id, campaign.id,
      provider, mode, campaign.total_payable_minor, campaign.currency_code, now
    );
  }

  // In sandbox mode, simulate verified webhook settlement path cleanly (never marking settled on frontend redirect alone!)
  const simulatedFee = Math.round(Number(campaign.total_payable_minor) * 0.029);
  const providerRef = `SBX-${generateReference('GW')}`;
  const settlement = settleCampaignPayment({
    paymentTxId: ptxId,
    campaignId: campaign.id,
    providerReference: providerRef,
    processingFeeMinor: simulatedFee,
    actorUserId: uid,
  });

  if (!settlement.ok) {
    res.status(400).json({ error: settlement.error });
    return;
  }

  const ptx = db.prepare('SELECT * FROM payment_transactions WHERE id = ?').get(ptxId);
  res.status(201).json({ ok: true, paymentTransaction: ptx });
});

businessRouter.get('/campaigns/:id/submissions', (req: AuthedRequest, res) => {
  const business = getBusinessForUser(req.authUser!.id);
  const campaignId = sanitizeText(req.params.id, 64);
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ? AND business_id = ?').get(campaignId, business?.id);
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }

  const submissions = db.prepare(`
    SELECT s.*, p.full_name AS member_name, p.country_code AS member_country
    FROM task_submissions s
    JOIN profiles p ON p.user_id = s.member_user_id
    WHERE s.campaign_id = ? AND s.status != 'started'
    ORDER BY s.submitted_at DESC
  `).all(campaignId);

  res.json({ campaign, submissions });
});

businessRouter.post('/submissions/:id/review', rateLimit(30, 60_000), async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const business = getBusinessForUser(uid);
  const submissionId = sanitizeText(req.params.id, 64);
  const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
  const rejectionReason = sanitizeText(req.body?.rejectionReason, 600);

  if (!decision) {
    res.status(400).json({ error: 'Decision must be approve or reject.' });
    return;
  }
  if (decision === 'reject' && rejectionReason.length < 5) {
    res.status(400).json({ error: 'A clear reason is required when rejecting a submission.' });
    return;
  }

  // Enforce strict ownership: business can ONLY review submissions for its own campaigns
  const sub = db.prepare(`
    SELECT s.*, t.title AS task_title, c.business_id
    FROM task_submissions s
    JOIN tasks t ON t.id = s.task_id
    JOIN campaigns c ON c.id = s.campaign_id
    WHERE s.id = ? AND c.business_id = ?
  `).get(submissionId, business?.id) as Record<string, any> | undefined;

  if (!sub) {
    res.status(404).json({ error: 'Submission not found for your business campaigns.' });
    return;
  }

  if (decision === 'approve') {
    const result = await approveTaskSubmissionAndCredit({ submissionId, reviewerUserId: uid });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true, status: 'approved', creditedMinor: result.creditedMinor, creditedCurrency: result.creditedCurrency });
    return;
  }

  if (sub.status === 'approved') {
    res.status(409).json({ error: 'Approved submissions cannot be rejected.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE task_submissions
    SET status = 'rejected', rejection_reason = ?, reviewed_by = ?, reviewed_at = ?
    WHERE id = ?
  `).run(rejectionReason, uid, now, submissionId);

  createNotification(
    sub.member_user_id,
    'Submission Needs Attention (Rejected)',
    `Your submission for "${sub.task_title}" was rejected: ${rejectionReason}`,
    'review'
  );

  res.json({ ok: true, status: 'rejected' });
});

businessRouter.post('/subscriptions/activate', rateLimit(5, 60_000), (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const business = getBusinessForUser(uid);
  const planSlug = sanitizeText(req.body?.planSlug, 40);
  if (!business) {
    res.status(404).json({ error: 'Business not found.' });
    return;
  }
  const plan = db.prepare('SELECT * FROM subscription_plans WHERE slug = ? AND is_active = 1').get(planSlug) as Record<string, any> | undefined;
  if (!plan) {
    res.status(404).json({ error: 'Subscription plan not found.' });
    return;
  }

  const sandboxEnabled = getSetting<boolean>('sandbox_payments_enabled', true);
  if (Number(plan.price_minor) > 0 && !sandboxEnabled && !process.env.STRIPE_SECRET_KEY) {
    res.status(503).json({ error: 'Paid subscription checkout requires Stripe credentials or Sandbox mode.' });
    return;
  }

  const now = new Date().toISOString();
  const renewsAt = new Date(Date.now() + 30 * 86400000).toISOString();

  runInTransaction(() => {
    let ptxId: string | null = null;
    if (Number(plan.price_minor) > 0) {
      ptxId = generateId('ptx');
      db.prepare(`
        INSERT INTO payment_transactions (
          id, tx_ref, idempotency_key, user_id, business_id, purpose, related_id,
          provider, mode, amount_minor, currency_code, status, provider_reference, created_at, settled_at
        ) VALUES (?, ?, ?, ?, ?, 'subscription', ?, 'sandbox_gateway', 'sandbox', ?, ?, 'settled', ?, ?, ?)
      `).run(
        ptxId, generateReference('SUB'), `sub_${business.id}_${plan.id}_${Date.now()}`,
        uid, business.id, plan.id, plan.price_minor, plan.currency_code, `SBX-${generateReference('SUB')}`, now, now
      );

      db.prepare(`
        INSERT INTO financial_ledger (
          id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
          user_id, payment_tx_id, idempotency_key, description, created_by, created_at
        ) VALUES (?, ?, 'subscription_revenue', 'credit', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        generateId('ldg'), generateReference('LDG'), plan.price_minor, plan.currency_code,
        uid, ptxId, `sub_rev_${ptxId}`, `Business subscription (${plan.name}): ${business.business_name}`, uid, now
      );
    }

    db.prepare(`UPDATE business_subscriptions SET status = 'cancelled' WHERE business_id = ? AND status = 'active'`).run(business.id);
    db.prepare(`
      INSERT INTO business_subscriptions (id, business_id, plan_id, status, started_at, renews_at, payment_tx_id)
      VALUES (?, ?, ?, 'active', ?, ?, ?)
    `).run(generateId('bsub'), business.id, plan.id, now, renewsAt, ptxId);

    db.prepare(`UPDATE businesses SET subscription_plan_id = ?, updated_at = ? WHERE id = ?`).run(plan.slug, now, business.id);
  });

  res.json({ ok: true, plan: plan.slug });
});

businessRouter.get('/reports/csv', (req: AuthedRequest, res) => {
  const business = getBusinessForUser(req.authUser!.id);
  if (!business) {
    res.status(404).send('Business not found');
    return;
  }

  const rows = db.prepare(`
    SELECT c.campaign_name, c.category_slug, c.currency_code, c.reward_per_task_minor, c.required_completions,
           c.approved_completions, c.reward_budget_minor, c.platform_fee_minor, c.total_payable_minor,
           c.funding_status, c.moderation_status, c.campaign_status, c.created_at
    FROM campaigns c WHERE c.business_id = ? ORDER BY c.created_at DESC
  `).all(business.id) as Array<Record<string, any>>;

  const headers = ['Campaign Name', 'Category', 'Currency', 'Reward Per Task', 'Target Completions', 'Approved Completions', 'Reward Budget', 'Platform Fee', 'Total Payable', 'Funding Status', 'Moderation', 'Status', 'Created At'];
  const csvLines = [headers.join(',')];
  for (const r of rows) {
    csvLines.push([
      `"${String(r.campaign_name).replace(/"/g, '""')}"`,
      r.category_slug,
      r.currency_code,
      (Number(r.reward_per_task_minor) / 100).toFixed(2),
      r.required_completions,
      r.approved_completions,
      (Number(r.reward_budget_minor) / 100).toFixed(2),
      (Number(r.platform_fee_minor) / 100).toFixed(2),
      (Number(r.total_payable_minor) / 100).toFixed(2),
      r.funding_status,
      r.moderation_status,
      r.campaign_status,
      r.created_at,
    ].join(','));
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="earnsphere-business-campaigns.csv"');
  res.send(csvLines.join('\n'));
});

businessRouter.get('/support', (req: AuthedRequest, res) => {
  const tickets = db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC').all(req.authUser!.id);
  res.json({ tickets });
});

businessRouter.post('/support', rateLimit(10, 60_000), (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const category = sanitizeText(req.body?.category, 80);
  const subject = sanitizeText(req.body?.subject, 160);
  const description = sanitizeText(req.body?.description, 3000);
  if (!category || !subject || description.length < 15) {
    res.status(400).json({ error: 'Category, subject, and description (15+ characters) are required.' });
    return;
  }
  const now = new Date().toISOString();
  const ticketRef = generateReference('SUP');
  db.prepare(`
    INSERT INTO support_tickets (id, ticket_ref, user_id, category, subject, description, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)
  `).run(generateId('tkt'), ticketRef, uid, category, subject, description, now, now);
  res.status(201).json({ ok: true, ticketRef });
});
