import { db, runInTransaction } from './db.ts';
import { generateId, generateReference } from './security.ts';
import { convertMinorAmount } from './currency.ts';

export function getSetting<T>(key: string, fallback: T): T {
  const row = db.prepare('SELECT value_json FROM platform_settings WHERE key = ?').get(key) as { value_json: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

export function createNotification(userId: string, title: string, message: string, category: string): void {
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, category, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `).run(generateId('ntf'), userId, title, message, category, new Date().toISOString());
}

export function recordOutboxEmail(recipientEmail: string, subject: string, bodyText: string, actionUrl = ''): void {
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  const deliveryMode = smtpConfigured ? 'smtp_configured_queue' : 'sandbox_preview_outbox';
  db.prepare(`
    INSERT INTO email_outbox (id, recipient_email, subject, body_text, action_url, delivery_mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(generateId('mail'), recipientEmail, subject, bodyText, actionUrl, deliveryMode, new Date().toISOString());
}

export function settleCampaignPayment(params: {
  paymentTxId: string;
  campaignId: string;
  providerReference: string;
  processingFeeMinor: number;
  actorUserId: string;
}): { ok: boolean; alreadySettled?: boolean; error?: string } {
  const now = new Date().toISOString();
  return runInTransaction(() => {
    const ptx = db.prepare('SELECT * FROM payment_transactions WHERE id = ?').get(params.paymentTxId) as Record<string, any> | undefined;
    if (!ptx) return { ok: false, error: 'Payment transaction not found' };
    if (ptx.status === 'settled') return { ok: true, alreadySettled: true };

    const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(params.campaignId) as Record<string, any> | undefined;
    if (!campaign) return { ok: false, error: 'Campaign not found' };

    const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(campaign.business_id) as Record<string, any>;

    db.prepare(`
      UPDATE payment_transactions
      SET status = 'settled', provider_reference = ?, processing_fee_minor = ?, settled_at = ?
      WHERE id = ?
    `).run(params.providerReference, params.processingFeeMinor, now, ptx.id);

    db.prepare(`
      INSERT OR IGNORE INTO campaign_funding (
        id, campaign_id, business_id, payment_transaction_id, amount_minor,
        reward_allocation_minor, platform_fee_minor, featured_fee_minor, currency_code, status, settled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'settled', ?)
    `).run(
      generateId('cf'),
      campaign.id,
      campaign.business_id,
      ptx.id,
      ptx.amount_minor,
      campaign.reward_budget_minor,
      campaign.platform_fee_minor,
      campaign.featured_fee_minor || 0,
      campaign.currency_code,
      now
    );

    const insertLedger = db.prepare(`
      INSERT OR IGNORE INTO financial_ledger (
        id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
        user_id, campaign_id, payment_tx_id, idempotency_key, description, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // 1. Business reward escrow allocation (reserved strictly for member task approvals)
    insertLedger.run(
      generateId('ldg'),
      generateReference('LDG'),
      'business_escrow',
      'credit',
      campaign.reward_budget_minor,
      campaign.currency_code,
      business.owner_user_id,
      campaign.id,
      ptx.id,
      `fund_escrow_${ptx.id}`,
      `Campaign escrow funded: ${campaign.campaign_name}`,
      params.actorUserId,
      now
    );

    // 2. Platform commission revenue
    if (campaign.platform_fee_minor > 0) {
      insertLedger.run(
        generateId('ldg'),
        generateReference('LDG'),
        'platform_commission',
        'credit',
        campaign.platform_fee_minor,
        campaign.currency_code,
        business.owner_user_id,
        campaign.id,
        ptx.id,
        `fund_comm_${ptx.id}`,
        `Platform commission collected on campaign funding: ${campaign.campaign_name}`,
        params.actorUserId,
        now
      );
    }

    // 3. Featured placement revenue (if purchased)
    if ((campaign.featured_fee_minor || 0) > 0) {
      insertLedger.run(
        generateId('ldg'),
        generateReference('LDG'),
        'featured_revenue',
        'credit',
        campaign.featured_fee_minor,
        campaign.currency_code,
        business.owner_user_id,
        campaign.id,
        ptx.id,
        `fund_feat_${ptx.id}`,
        `Featured placement fee settled: ${campaign.campaign_name}`,
        params.actorUserId,
        now
      );
    }

    // 4. Processing cost record
    if (params.processingFeeMinor > 0) {
      insertLedger.run(
        generateId('ldg'),
        generateReference('LDG'),
        'payment_processing_cost',
        'debit',
        params.processingFeeMinor,
        campaign.currency_code,
        business.owner_user_id,
        campaign.id,
        ptx.id,
        `fund_proc_${ptx.id}`,
        `Payment processor fee for ${ptx.tx_ref}`,
        params.actorUserId,
        now
      );
    }

    // Activate task only if campaign has ALREADY been moderated & approved
    const nextCampaignStatus = campaign.moderation_status === 'approved' ? 'active' : 'pending_review';
    const featuredUntil = campaign.is_featured
      ? new Date(Date.now() + getSetting<number>('featured_campaign_days', 7) * 86400000).toISOString()
      : null;

    db.prepare(`
      UPDATE campaigns
      SET funding_status = 'funded', campaign_status = ?, featured_until = ?, updated_at = ?
      WHERE id = ?
    `).run(nextCampaignStatus, featuredUntil, now, campaign.id);

    if (nextCampaignStatus === 'active') {
      ensureTaskPublishedForCampaign(campaign.id);
    }

    createNotification(
      business.owner_user_id,
      'Campaign Payment Confirmed',
      `Funding for "${campaign.campaign_name}" has settled (${ptx.mode} mode). Status: ${nextCampaignStatus}.`,
      'billing'
    );

    return { ok: true };
  });
}

export function ensureTaskPublishedForCampaign(campaignId: string): void {
  const c = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId) as Record<string, any> | undefined;
  if (!c) return;
  if (c.moderation_status !== 'approved' || c.funding_status !== 'funded') return;

  const remaining = Math.max(0, Number(c.required_completions) - Number(c.approved_completions));
  const taskStatus =
    c.campaign_status === 'active'
      ? remaining > 0
        ? 'active'
        : 'closed'
      : c.campaign_status === 'paused'
        ? 'paused'
        : 'closed';
  const existingTask = db.prepare('SELECT id FROM tasks WHERE campaign_id = ?').get(campaignId) as { id: string } | undefined;
  const now = new Date().toISOString();

  if (existingTask) {
    db.prepare(`
      UPDATE tasks
      SET title = ?, description = ?, category_slug = ?, instructions = ?, required_evidence = ?,
          eligible_countries_json = ?, eligibility_rules = ?, estimated_minutes = ?,
          currency_code = ?, reward_minor = ?, total_slots = ?, remaining_slots = ?,
          closes_at = ?, status = ?, is_featured = ?, is_demo_data = ?
      WHERE campaign_id = ?
    `).run(
      c.task_title, c.task_description, c.category_slug, c.instructions, c.required_evidence,
      c.eligible_countries_json, c.eligibility_rules, c.estimated_minutes,
      c.currency_code, c.reward_per_task_minor, c.required_completions, remaining,
      c.ends_at, taskStatus, c.is_featured, c.is_demo_data ? 1 : 0, campaignId
    );
  } else {
    db.prepare(`
      INSERT INTO tasks (
        id, campaign_id, title, description, category_slug, instructions, required_evidence,
        eligible_countries_json, eligibility_rules, estimated_minutes, currency_code, reward_minor,
        total_slots, remaining_slots, closes_at, status, is_featured, is_demo_data, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('tsk'), c.id, c.task_title, c.task_description, c.category_slug, c.instructions,
      c.required_evidence, c.eligible_countries_json, c.eligibility_rules, c.estimated_minutes,
      c.currency_code, c.reward_per_task_minor, c.required_completions, remaining,
      c.ends_at, taskStatus, c.is_featured, c.is_demo_data || 0, now
    );
  }
}

export async function approveTaskSubmissionAndCredit(params: {
  submissionId: string;
  reviewerUserId: string;
}): Promise<{ ok: boolean; error?: string; creditedMinor?: number; creditedCurrency?: string }> {
  const sub = db.prepare(`
    SELECT s.*, t.reward_minor, t.currency_code AS task_currency, t.title AS task_title, c.business_id, c.platform_fee_pct, c.required_completions, c.approved_completions, c.reward_budget_minor
    FROM task_submissions s
    JOIN tasks t ON t.id = s.task_id
    JOIN campaigns c ON c.id = s.campaign_id
    WHERE s.id = ?
  `).get(params.submissionId) as Record<string, any> | undefined;

  if (!sub) return { ok: false, error: 'Submission not found' };
  if (sub.status === 'approved') return { ok: false, error: 'Submission already approved' };
  if (sub.status === 'rejected') return { ok: false, error: 'Submission was already rejected' };

  const memberWallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(sub.member_user_id) as Record<string, any> | undefined;
  if (!memberWallet) return { ok: false, error: 'Member wallet not found' };

  // Perform live exchange-rate lookup BEFORE entering SQLite transaction if currencies differ
  const conversion = await convertMinorAmount(
    Number(sub.reward_minor),
    String(sub.task_currency),
    String(memberWallet.currency_code)
  );
  if (!conversion.available) {
    return { ok: false, error: conversion.error || 'Exchange rate unavailable for wallet credit' };
  }

  // Also check referral conversion if applicable
  const referralEnabled = getSetting<boolean>('referral_enabled', true);
  const referralRewardMinor = getSetting<number>('referral_reward_minor', 150);
  const referralCurrency = getSetting<string>('referral_currency', 'USD');
  const referralMaxPerMember = getSetting<number>('referral_max_per_member', 20);
  const minQualifyingTasks = getSetting<number>('min_qualifying_tasks_for_referral', 1);

  const pendingReferral = db.prepare(`
    SELECT r.*, w.id AS ref_wallet_id, w.currency_code AS ref_wallet_currency
    FROM referrals r
    JOIN wallets w ON w.user_id = r.referrer_user_id
    WHERE r.referred_user_id = ? AND r.status = 'registered'
  `).get(sub.member_user_id) as Record<string, any> | undefined;

  let refConversion: Awaited<ReturnType<typeof convertMinorAmount>> | null = null;
  if (referralEnabled && pendingReferral) {
    refConversion = await convertMinorAmount(
      referralRewardMinor,
      referralCurrency,
      String(pendingReferral.ref_wallet_currency)
    );
  }

  const now = new Date().toISOString();

  return runInTransaction(() => {
    // Re-read inside transaction to prevent race / duplicate approval
    const currentSub = db.prepare('SELECT status FROM task_submissions WHERE id = ?').get(sub.id) as { status: string };
    if (currentSub.status === 'approved') {
      return { ok: false, error: 'Submission already approved' };
    }

    const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(sub.campaign_id) as Record<string, any>;
    if (campaign.funding_status !== 'funded') {
      return { ok: false, error: 'Campaign is not funded' };
    }
    if (Number(campaign.approved_completions) >= Number(campaign.required_completions)) {
      return { ok: false, error: 'Campaign completion budget is exhausted' };
    }

    db.prepare(`
      UPDATE task_submissions
      SET status = 'approved', reviewed_by = ?, reviewed_at = ?
      WHERE id = ?
    `).run(params.reviewerUserId, now, sub.id);

    const newApproved = Number(campaign.approved_completions) + 1;
    const remainingSlots = Math.max(0, Number(campaign.required_completions) - newApproved);
    const nextStatus = remainingSlots === 0 ? 'completed' : campaign.campaign_status;

    db.prepare(`
      UPDATE campaigns SET approved_completions = ?, campaign_status = ?, updated_at = ? WHERE id = ?
    `).run(newApproved, nextStatus, now, campaign.id);

    db.prepare(`
      UPDATE tasks SET remaining_slots = ?, status = ? WHERE id = ?
    `).run(remainingSlots, remainingSlots === 0 ? 'closed' : 'active', sub.task_id);

    // Debit business_escrow and credit member_liability in campaign currency
    db.prepare(`
      INSERT INTO financial_ledger (
        id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
        user_id, campaign_id, idempotency_key, description, created_by, created_at
      ) VALUES (?, ?, 'business_escrow', 'debit', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('ldg'),
      generateReference('LDG'),
      sub.reward_minor,
      sub.task_currency,
      sub.member_user_id,
      sub.campaign_id,
      `escrow_release_${sub.id}`,
      `Escrow released for approved task ${sub.task_id}`,
      params.reviewerUserId,
      now
    );

    db.prepare(`
      INSERT INTO financial_ledger (
        id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
        user_id, campaign_id, idempotency_key, description, created_by, created_at
      ) VALUES (?, ?, 'member_liability', 'credit', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('ldg'),
      generateReference('LDG'),
      conversion.convertedMinor,
      memberWallet.currency_code,
      sub.member_user_id,
      sub.campaign_id,
      `member_credit_${sub.id}`,
      `Member reward liability created for approved submission ${sub.id}`,
      params.reviewerUserId,
      now
    );

    // Record earned commission share per completion
    const unitCommission = Math.round(Number(sub.reward_minor) * (Number(sub.platform_fee_pct) / 100));
    db.prepare(`
      INSERT OR IGNORE INTO platform_commissions (
        id, campaign_id, submission_id, gross_amount_minor, commission_rate_pct, commission_minor, currency_code, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'earned', ?)
    `).run(
      generateId('pcm'),
      sub.campaign_id,
      sub.id,
      sub.reward_minor,
      sub.platform_fee_pct,
      unitCommission,
      sub.task_currency,
      now
    );

    // Atomic wallet update + wallet_transaction
    db.prepare(`
      UPDATE wallets
      SET available_balance_minor = available_balance_minor + ?,
          total_earned_minor = total_earned_minor + ?,
          updated_at = ?
      WHERE id = ?
    `).run(conversion.convertedMinor, conversion.convertedMinor, now, memberWallet.id);

    db.prepare(`
      INSERT INTO wallet_transactions (
        id, reference, user_id, wallet_id, tx_type, amount_minor, currency_code,
        original_amount_minor, original_currency_code, exchange_rate, rate_timestamp,
        status, related_type, related_id, description, created_at
      ) VALUES (?, ?, ?, ?, 'task_reward', ?, ?, ?, ?, ?, ?, 'completed', 'task_submission', ?, ?, ?)
    `).run(
      generateId('wtx'),
      generateReference('RWD'),
      sub.member_user_id,
      memberWallet.id,
      conversion.convertedMinor,
      memberWallet.currency_code,
      sub.reward_minor,
      sub.task_currency,
      conversion.rate,
      conversion.rateTimestamp,
      sub.id,
      `Approved reward: ${sub.task_title}`,
      now
    );

    createNotification(
      sub.member_user_id,
      'Task Approved & Reward Credited',
      `Your submission for "${sub.task_title}" was approved. Your wallet has been credited.`,
      'reward'
    );

    // Referral verification: only reward after referred member reaches qualifying approved tasks
    if (referralEnabled && pendingReferral && refConversion && refConversion.available) {
      const approvedCountRow = db.prepare(`
        SELECT COUNT(*) AS cnt FROM task_submissions WHERE member_user_id = ? AND status = 'approved'
      `).get(sub.member_user_id) as { cnt: number };

      const referrerRewardCount = db.prepare(`
        SELECT COUNT(*) AS cnt FROM referrals WHERE referrer_user_id = ? AND status = 'rewarded'
      `).get(pendingReferral.referrer_user_id) as { cnt: number };

      if (approvedCountRow.cnt >= minQualifyingTasks && referrerRewardCount.cnt < referralMaxPerMember) {
        db.prepare(`
          UPDATE referrals
          SET status = 'rewarded', qualifying_submission_id = ?, reward_amount_minor = ?, currency_code = ?, rewarded_at = ?
          WHERE id = ?
        `).run(sub.id, refConversion.convertedMinor, pendingReferral.ref_wallet_currency, now, pendingReferral.id);

        db.prepare(`
          UPDATE wallets
          SET available_balance_minor = available_balance_minor + ?,
              total_earned_minor = total_earned_minor + ?,
              updated_at = ?
          WHERE id = ?
        `).run(refConversion.convertedMinor, refConversion.convertedMinor, now, pendingReferral.ref_wallet_id);

        db.prepare(`
          INSERT INTO wallet_transactions (
            id, reference, user_id, wallet_id, tx_type, amount_minor, currency_code,
            original_amount_minor, original_currency_code, exchange_rate, rate_timestamp,
            status, related_type, related_id, description, created_at
          ) VALUES (?, ?, ?, ?, 'referral_reward', ?, ?, ?, ?, ?, ?, 'completed', 'referral', ?, ?, ?)
        `).run(
          generateId('wtx'),
          generateReference('REF'),
          pendingReferral.referrer_user_id,
          pendingReferral.ref_wallet_id,
          refConversion.convertedMinor,
          pendingReferral.ref_wallet_currency,
          referralRewardMinor,
          referralCurrency,
          refConversion.rate,
          refConversion.rateTimestamp,
          pendingReferral.id,
          'Verified referral bonus (referred member completed qualifying task)',
          now
        );

        db.prepare(`
          INSERT INTO financial_ledger (
            id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
            user_id, idempotency_key, description, created_by, created_at
          ) VALUES (?, ?, 'member_liability', 'credit', ?, ?, ?, ?, ?, 'system', ?)
        `).run(
          generateId('ldg'),
          generateReference('LDG'),
          refConversion.convertedMinor,
          pendingReferral.ref_wallet_currency,
          pendingReferral.referrer_user_id,
          `referral_credit_${pendingReferral.id}`,
          `Verified referral reward for referral ${pendingReferral.id}`,
          now
        );

        createNotification(
          pendingReferral.referrer_user_id,
          'Referral Bonus Credited',
          'A member you referred completed a qualifying task and passed review. Your referral reward is now in your available balance.',
          'reward'
        );
      }
    }

    if (remainingSlots === 0) {
      const biz = db.prepare('SELECT owner_user_id FROM businesses WHERE id = ?').get(sub.business_id) as { owner_user_id: string };
      createNotification(
        biz.owner_user_id,
        'Campaign Completed',
        `All ${campaign.required_completions} target completions have been approved for your campaign.`,
        'campaign'
      );
    }

    return {
      ok: true,
      creditedMinor: conversion.convertedMinor,
      creditedCurrency: String(memberWallet.currency_code),
    };
  });
}

export function createWithdrawalRequest(params: {
  userId: string;
  amountMinor: number;
  payoutMethod: string;
  payoutDetails: Record<string, string>;
}): { ok: boolean; error?: string; request?: Record<string, any> } {
  const now = new Date().toISOString();
  const sandboxMode = getSetting<boolean>('sandbox_payments_enabled', true);
  const autoSettle = getSetting<boolean>('auto_settle_withdrawals', true);

  const txResult = runInTransaction(() => {
    const profile = db.prepare(`
      SELECT p.*, u.email_verified, u.created_at AS user_created_at
      FROM profiles p
      JOIN users u ON u.id = p.user_id
      WHERE p.user_id = ?
    `).get(params.userId) as Record<string, any> | undefined;

    if (!profile) return { ok: false, error: 'Profile not found' };
    if (!profile.email_verified && !sandboxMode) {
      return { ok: false, error: 'Please verify your email address before requesting a withdrawal.' };
    }

    const country = db.prepare('SELECT * FROM countries WHERE code = ?').get(profile.country_code) as Record<string, any> | undefined;
    if (!country || !country.is_enabled) {
      return { ok: false, error: 'Withdrawals are currently unavailable in your country.' };
    }
    if (!country.payout_supported) {
      return {
        ok: false,
        error: `Local payout rails for ${country.name} are not configured/enabled yet. Display currency remains active, and payouts will unlock once a payment partner is verified.`,
      };
    }

    const allowedMethods = JSON.parse(String(country.payout_methods_json || '[]')) as string[];
    if (!allowedMethods.includes(params.payoutMethod)) {
      return { ok: false, error: `Selected payout method is not enabled for ${country.name}.` };
    }

    const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(params.userId) as Record<string, any> | undefined;
    if (!wallet) return { ok: false, error: 'Wallet not found' };

    const currency = db.prepare('SELECT * FROM currencies WHERE code = ?').get(wallet.currency_code) as Record<string, any>;
    if (!currency) return { ok: false, error: 'Currency configuration not found' };

    if (params.amountMinor < Number(currency.min_withdrawal_minor)) {
      return { ok: false, error: `Minimum withdrawal is ${currency.symbol}${(Number(currency.min_withdrawal_minor) / 100).toFixed(2)} ${currency.code}` };
    }
    if (params.amountMinor > Number(currency.max_withdrawal_minor)) {
      return { ok: false, error: `Maximum single withdrawal is ${currency.symbol}${(Number(currency.max_withdrawal_minor) / 100).toFixed(2)} ${currency.code}` };
    }
    if (Number(wallet.available_balance_minor) < params.amountMinor) {
      return { ok: false, error: 'Insufficient available balance' };
    }

    // Prevent duplicate active un-settled withdrawals when manual review queue is active
    const activeReq = db.prepare(`
      SELECT id FROM withdrawal_requests WHERE user_id = ? AND status IN ('pending', 'under_review', 'approved', 'processing')
    `).get(params.userId);
    if (activeReq) {
      return { ok: false, error: 'You already have an active withdrawal request in review or processing.' };
    }

    // Audit risk metadata
    const accountAgeHours = (Date.now() - new Date(String(profile.user_created_at)).getTime()) / 3600000;
    const riskReasons: string[] = [];
    if (accountAgeHours < 24) riskReasons.push('Account created within last 24 hours');
    if (params.amountMinor >= Number(currency.max_withdrawal_minor) * 0.8) riskReasons.push('High-value withdrawal threshold');

    const riskFlag = riskReasons.length > 0 ? 1 : 0;
    const acctRaw = params.payoutDetails.accountNumber || params.payoutDetails.accountEmail || 'account';
    const masked = acctRaw.length > 4 ? `••••${acctRaw.slice(-4)}` : '••••';
    const reqId = generateId('wd');
    const reqRef = generateReference('WDR');

    const initialStatus = autoSettle ? 'paid' : riskFlag ? 'under_review' : 'pending';
    const settlementRef = autoSettle ? generateReference('PAY') : '';
    const history = autoSettle
      ? [
          { status: 'pending', note: 'Withdrawal requested by member', by: params.userId, at: now },
          {
            status: 'paid',
            note: `Confirmed and sent automatically to ${params.payoutMethod} (${masked})`,
            by: 'auto_settlement',
            at: now,
          },
        ]
      : [
          {
            status: initialStatus,
            note: riskFlag ? `Flagged for manual review: ${riskReasons.join('; ')}` : 'Submitted by member',
            by: params.userId,
            at: now,
          },
        ];

    // Atomically deduct from available balance
    const walletUpdate = db.prepare(`
      UPDATE wallets
      SET available_balance_minor = available_balance_minor - ?,
          pending_balance_minor = pending_balance_minor + ?,
          total_withdrawn_minor = total_withdrawn_minor + ?,
          updated_at = ?
      WHERE id = ? AND available_balance_minor >= ?
    `).run(
      params.amountMinor,
      autoSettle ? 0 : params.amountMinor,
      autoSettle ? params.amountMinor : 0,
      now,
      wallet.id,
      params.amountMinor
    );

    if (!walletUpdate.changes) {
      return { ok: false, error: 'Insufficient available balance' };
    }

    db.prepare(`
      INSERT INTO withdrawal_requests (
        id, request_ref, user_id, wallet_id, amount_minor, currency_code,
        payout_method, payout_details_masked, payout_details_json, status,
        risk_flag, risk_notes, reviewed_by, reviewed_at, provider_payout_ref,
        review_history_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      reqId,
      reqRef,
      params.userId,
      wallet.id,
      params.amountMinor,
      wallet.currency_code,
      params.payoutMethod,
      masked,
      JSON.stringify(params.payoutDetails),
      initialStatus,
      riskFlag,
      riskReasons.join('; '),
      autoSettle ? 'auto_settlement' : null,
      autoSettle ? now : null,
      settlementRef,
      JSON.stringify(history),
      now,
      now
    );

    db.prepare(`
      INSERT INTO wallet_transactions (
        id, reference, user_id, wallet_id, tx_type, amount_minor, currency_code,
        original_amount_minor, original_currency_code, exchange_rate, rate_timestamp,
        status, related_type, related_id, description, created_at
      ) VALUES (?, ?, ?, ?, 'withdrawal', ?, ?, ?, ?, 1, ?, ?, 'withdrawal_request', ?, ?, ?)
    `).run(
      generateId('wtx'),
      reqRef,
      params.userId,
      wallet.id,
      -params.amountMinor,
      wallet.currency_code,
      -params.amountMinor,
      wallet.currency_code,
      now,
      autoSettle ? 'completed' : 'pending',
      reqId,
      autoSettle
        ? `Confirmed payout sent via ${params.payoutMethod} (${masked})`
        : `Withdrawal request via ${params.payoutMethod} (${masked})`,
      now
    );

    db.prepare(`
      INSERT INTO financial_ledger (
        id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
        user_id, withdrawal_id, idempotency_key, description, created_by, created_at
      ) VALUES (?, ?, 'payout_settlement', 'debit', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('ldg'),
      generateReference('LDG'),
      params.amountMinor,
      wallet.currency_code,
      params.userId,
      reqId,
      `wd_hold_${reqId}`,
      autoSettle ? `Instant payout settlement ${reqRef} (${settlementRef})` : `Funds reserved for withdrawal ${reqRef}`,
      params.userId,
      now
    );

    if (autoSettle) {
      db.prepare(`
        INSERT OR IGNORE INTO financial_ledger (
          id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
          user_id, withdrawal_id, idempotency_key, description, created_by, created_at
        ) VALUES (?, ?, 'member_liability', 'debit', ?, ?, ?, ?, ?, ?, 'auto_settlement', ?)
      `).run(
        generateId('ldg'),
        generateReference('LDG'),
        params.amountMinor,
        wallet.currency_code,
        params.userId,
        reqId,
        `wd_paid_${reqId}`,
        `Withdrawal ${reqRef} confirmed and dispatched (Ref: ${settlementRef})`,
        now
      );

      createNotification(
        params.userId,
        'Withdrawal Confirmed & Sent',
        `Withdrawal ${reqRef} (${currency.symbol}${(params.amountMinor / 100).toFixed(2)} ${wallet.currency_code}) has been confirmed and sent to ${params.payoutMethod} (${masked}). Settlement Ref: ${settlementRef}.`,
        'wallet'
      );

      const ownerRow = db.prepare(`SELECT user_id FROM user_roles WHERE role = 'owner' LIMIT 1`).get() as
        | { user_id: string }
        | undefined;
      if (ownerRow) {
        createNotification(
          ownerRow.user_id,
          `Member Payout Sent (${reqRef})`,
          `${profile.full_name} withdrew ${currency.symbol}${(params.amountMinor / 100).toFixed(2)} ${wallet.currency_code} via ${params.payoutMethod} (${masked}). Confirmed Ref: ${settlementRef}.`,
          'wallet'
        );
      }
    } else {
      createNotification(
        params.userId,
        'Withdrawal Request Received',
        `Withdrawal ${reqRef} has been queued (${initialStatus.replace('_', ' ')}).`,
        'wallet'
      );
    }

    const created = db.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(reqId) as Record<string, any>;
    return { ok: true, request: created };
  });

  if (txResult.ok) {
    try {
      db.exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch {
      // non-fatal
    }
  }

  return txResult;
}

export function reviewWithdrawalRequest(params: {
  withdrawalId: string;
  decision: 'under_review' | 'approved' | 'processing' | 'paid' | 'rejected' | 'failed' | 'cancelled';
  note: string;
  providerPayoutRef?: string;
  actorUserId: string;
}): { ok: boolean; error?: string } {
  const now = new Date().toISOString();
  return runInTransaction(() => {
    const wd = db.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(params.withdrawalId) as Record<string, any> | undefined;
    if (!wd) return { ok: false, error: 'Withdrawal request not found' };

    if (['paid', 'rejected', 'failed', 'cancelled'].includes(wd.status)) {
      return { ok: false, error: `Withdrawal is already finalized as ${wd.status}` };
    }

    if (params.decision === 'paid' && !params.providerPayoutRef?.trim()) {
      return { ok: false, error: 'A confirmed payment provider settlement reference is required before marking a withdrawal as paid.' };
    }

    const history = JSON.parse(String(wd.review_history_json || '[]')) as Array<Record<string, unknown>>;
    history.push({ status: params.decision, note: params.note, by: params.actorUserId, at: now });

    db.prepare(`
      UPDATE withdrawal_requests
      SET status = ?, reviewed_by = ?, reviewed_at = ?, provider_payout_ref = ?, review_history_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      params.decision,
      params.actorUserId,
      now,
      params.providerPayoutRef || wd.provider_payout_ref || '',
      JSON.stringify(history),
      now,
      wd.id
    );

    if (params.decision === 'paid') {
      db.prepare(`
        UPDATE wallets
        SET pending_balance_minor = MAX(0, pending_balance_minor - ?),
            total_withdrawn_minor = total_withdrawn_minor + ?,
            updated_at = ?
        WHERE id = ?
      `).run(wd.amount_minor, wd.amount_minor, now, wd.wallet_id);

      db.prepare(`
        UPDATE wallet_transactions SET status = 'completed' WHERE related_type = 'withdrawal_request' AND related_id = ?
      `).run(wd.id);

      db.prepare(`
        INSERT OR IGNORE INTO financial_ledger (
          id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
          user_id, withdrawal_id, idempotency_key, description, created_by, created_at
        ) VALUES (?, ?, 'member_liability', 'debit', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        generateId('ldg'),
        generateReference('LDG'),
        wd.amount_minor,
        wd.currency_code,
        wd.user_id,
        wd.id,
        `wd_paid_${wd.id}`,
        `Withdrawal ${wd.request_ref} settled (Ref: ${params.providerPayoutRef})`,
        params.actorUserId,
        now
      );
    } else if (['rejected', 'failed', 'cancelled'].includes(params.decision)) {
      // Refund held funds back to available balance with auditable ledger reversal
      db.prepare(`
        UPDATE wallets
        SET pending_balance_minor = MAX(0, pending_balance_minor - ?),
            available_balance_minor = available_balance_minor + ?,
            updated_at = ?
        WHERE id = ?
      `).run(wd.amount_minor, wd.amount_minor, now, wd.wallet_id);

      db.prepare(`
        UPDATE wallet_transactions SET status = 'reversed' WHERE related_type = 'withdrawal_request' AND related_id = ?
      `).run(wd.id);

      db.prepare(`
        INSERT OR IGNORE INTO financial_ledger (
          id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
          user_id, withdrawal_id, idempotency_key, description, created_by, created_at
        ) VALUES (?, ?, 'payout_settlement', 'credit', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        generateId('ldg'),
        generateReference('LDG'),
        wd.amount_minor,
        wd.currency_code,
        wd.user_id,
        wd.id,
        `wd_reverse_${wd.id}`,
        `Withdrawal ${wd.request_ref} ${params.decision}: balance returned to member wallet`,
        params.actorUserId,
        now
      );
    }

    createNotification(
      wd.user_id,
      `Withdrawal ${wd.request_ref}: ${params.decision.replace('_', ' ')}`,
      params.note || `Your withdrawal status changed to ${params.decision}.`,
      'wallet'
    );

    return { ok: true };
  });
}

export function cancelMemberWithdrawal(params: {
  withdrawalId: string;
  userId: string;
  reason?: string;
}): { ok: boolean; error?: string; requestRef?: string } {
  const wd = db
    .prepare('SELECT id, user_id, status, request_ref FROM withdrawal_requests WHERE id = ?')
    .get(params.withdrawalId) as { id: string; user_id: string; status: string; request_ref: string } | undefined;

  if (!wd || wd.user_id !== params.userId) {
    return { ok: false, error: 'Withdrawal request not found.' };
  }
  if (!['pending', 'under_review'].includes(wd.status)) {
    return { ok: false, error: 'Only pending or under-review withdrawal requests can be cancelled by the member.' };
  }

  const res = reviewWithdrawalRequest({
    withdrawalId: wd.id,
    decision: 'cancelled',
    note: params.reason || 'Cancelled by member prior to approval',
    actorUserId: params.userId,
  });

  if (!res.ok) return res;
  return { ok: true, requestRef: wd.request_ref };
}

export const PLATFORM_REVENUE_BUCKETS = [
  'platform_commission',
  'subscription_revenue',
  'featured_revenue',
  'provider_revenue',
] as const;

export function getOwnerTreasurySummary(): {
  summaryByCurrency: Array<{
    currencyCode: string;
    grossEarnedMinor: number;
    withdrawnMinor: number;
    availableMinor: number;
    buckets: Record<string, { earnedMinor: number; withdrawnMinor: number; availableMinor: number }>;
  }>;
  ownerWithdrawals: Array<Record<string, any>>;
} {
  const rows = db
    .prepare(
      `
      SELECT currency_code, account_bucket, direction, COALESCE(SUM(amount_minor), 0) AS total_minor
      FROM financial_ledger
      WHERE account_bucket IN ('platform_commission', 'subscription_revenue', 'featured_revenue', 'provider_revenue')
      GROUP BY currency_code, account_bucket, direction
    `
    )
    .all() as Array<{ currency_code: string; account_bucket: string; direction: string; total_minor: number }>;

  const currencyMap = new Map<
    string,
    {
      currencyCode: string;
      grossEarnedMinor: number;
      withdrawnMinor: number;
      availableMinor: number;
      buckets: Record<string, { earnedMinor: number; withdrawnMinor: number; availableMinor: number }>;
    }
  >();

  const ensureCurrency = (code: string) => {
    let entry = currencyMap.get(code);
    if (!entry) {
      entry = {
        currencyCode: code,
        grossEarnedMinor: 0,
        withdrawnMinor: 0,
        availableMinor: 0,
        buckets: {
          platform_commission: { earnedMinor: 0, withdrawnMinor: 0, availableMinor: 0 },
          subscription_revenue: { earnedMinor: 0, withdrawnMinor: 0, availableMinor: 0 },
          featured_revenue: { earnedMinor: 0, withdrawnMinor: 0, availableMinor: 0 },
          provider_revenue: { earnedMinor: 0, withdrawnMinor: 0, availableMinor: 0 },
        },
      };
      currencyMap.set(code, entry);
    }
    return entry;
  };

  for (const r of rows) {
    const entry = ensureCurrency(r.currency_code);
    const bucket = entry.buckets[r.account_bucket];
    if (!bucket) continue;
    const amt = Number(r.total_minor || 0);
    if (r.direction === 'credit') {
      bucket.earnedMinor += amt;
      bucket.availableMinor += amt;
      entry.grossEarnedMinor += amt;
      entry.availableMinor += amt;
    } else {
      bucket.withdrawnMinor += amt;
      bucket.availableMinor -= amt;
      entry.withdrawnMinor += amt;
      entry.availableMinor -= amt;
    }
  }

  // Always include USD card cleanly even before first campaign revenue lands
  ensureCurrency('USD');

  const ownerWithdrawals = db
    .prepare(
      `
      SELECT ow.*, p.full_name AS owner_name, u.email AS owner_email
      FROM owner_withdrawals ow
      JOIN profiles p ON p.user_id = ow.owner_user_id
      JOIN users u ON u.id = ow.owner_user_id
      ORDER BY ow.created_at DESC
      LIMIT 100
    `
    )
    .all() as Array<Record<string, any>>;

  return {
    summaryByCurrency: Array.from(currencyMap.values()),
    ownerWithdrawals: ownerWithdrawals.map((ow) => ({
      ...ow,
      sourceBuckets: JSON.parse(String(ow.source_buckets_json || '[]')),
      payoutDetails: JSON.parse(String(ow.payout_details_json || '{}')),
    })),
  };
}

export function createOwnerWithdrawal(params: {
  ownerUserId: string;
  amountMinor: number;
  currencyCode: string;
  payoutMethod: string;
  accountName: string;
  accountNumber: string;
  bankOrNetwork: string;
  providerPayoutRef?: string;
  notes?: string;
  settleImmediately?: boolean;
}): { ok: boolean; error?: string; withdrawal?: Record<string, any> } {
  const now = new Date().toISOString();
  const settleImmediately = params.settleImmediately !== false;

  return runInTransaction(() => {
    const currency = db
      .prepare('SELECT * FROM currencies WHERE code = ? AND is_enabled = 1')
      .get(params.currencyCode) as Record<string, any> | undefined;
    if (!currency) {
      return { ok: false, error: 'Selected currency is not enabled.' };
    }
    if (!Number.isFinite(params.amountMinor) || params.amountMinor <= 0) {
      return { ok: false, error: 'Withdrawal amount must be greater than zero.' };
    }

    const bucketBalances: Array<{ bucket: string; available: number }> = [];
    let totalAvailable = 0;

    for (const bucket of PLATFORM_REVENUE_BUCKETS) {
      const row = db
        .prepare(
          `
          SELECT
            COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_minor ELSE -amount_minor END), 0) AS net_minor
          FROM financial_ledger
          WHERE account_bucket = ? AND currency_code = ?
        `
        )
        .get(bucket, params.currencyCode) as { net_minor: number };
      const net = Math.max(0, Number(row.net_minor || 0));
      bucketBalances.push({ bucket, available: net });
      totalAvailable += net;
    }

    if (totalAvailable < params.amountMinor) {
      return {
        ok: false,
        error: `Insufficient withdrawable platform revenue in ${params.currencyCode}. Available treasury balance is ${currency.symbol}${(totalAvailable / 100).toFixed(2)} ${params.currencyCode}.`,
      };
    }

    let remaining = params.amountMinor;
    const allocations: Array<{ bucket: string; amountMinor: number }> = [];
    for (const b of bucketBalances) {
      if (remaining <= 0) break;
      if (b.available <= 0) continue;
      const take = Math.min(b.available, remaining);
      allocations.push({ bucket: b.bucket, amountMinor: take });
      remaining -= take;
    }

    const acctRaw = params.accountNumber.trim();
    const masked = acctRaw.length > 4 ? `••••${acctRaw.slice(-4)}` : '••••';
    const wdId = generateId('owd');
    const payoutRef = generateReference('OWN');
    const finalProviderRef =
      params.providerPayoutRef?.trim() || (settleImmediately ? generateReference('TRSY') : '');
    const status = settleImmediately ? 'settled' : 'processing';
    const detailsObj = {
      accountName: params.accountName,
      accountNumber: params.accountNumber,
      bankOrNetwork: params.bankOrNetwork,
    };

    db.prepare(
      `
      INSERT INTO owner_withdrawals (
        id, payout_ref, owner_user_id, amount_minor, currency_code, source_buckets_json,
        payout_method, account_name, payout_details_masked, payout_details_json,
        provider_payout_ref, status, notes, created_at, settled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
    ).run(
      wdId,
      payoutRef,
      params.ownerUserId,
      params.amountMinor,
      params.currencyCode,
      JSON.stringify(allocations),
      params.payoutMethod,
      params.accountName,
      masked,
      JSON.stringify(detailsObj),
      finalProviderRef,
      status,
      params.notes || 'Platform Owner treasury withdrawal',
      now,
      settleImmediately ? now : null
    );

    const insertLedger = db.prepare(
      `
      INSERT INTO financial_ledger (
        id, ledger_ref, account_bucket, direction, amount_minor, currency_code,
        user_id, withdrawal_id, idempotency_key, description, created_by, created_at
      ) VALUES (?, ?, ?, 'debit', ?, ?, ?, ?, ?, ?, ?, ?)
    `
    );

    for (const alloc of allocations) {
      insertLedger.run(
        generateId('ldg'),
        generateReference('LDG'),
        alloc.bucket,
        alloc.amountMinor,
        params.currencyCode,
        params.ownerUserId,
        wdId,
        `owner_wd_${wdId}_${alloc.bucket}`,
        `Platform Owner treasury withdrawal ${payoutRef} via ${params.payoutMethod} (${masked})`,
        params.ownerUserId,
        now
      );
    }

    createNotification(
      params.ownerUserId,
      `Treasury Withdrawal ${payoutRef}`,
      `Platform withdrawal of ${currency.symbol}${(params.amountMinor / 100).toFixed(2)} ${params.currencyCode} recorded (${status}).`,
      'wallet'
    );

    const created = db.prepare('SELECT * FROM owner_withdrawals WHERE id = ?').get(wdId) as Record<string, any>;
    return {
      ok: true,
      withdrawal: {
        ...created,
        sourceBuckets: allocations,
        payoutDetails: detailsObj,
      },
    };
  });
}

export function settleOwnerWithdrawal(params: {
  withdrawalId: string;
  ownerUserId: string;
  providerPayoutRef?: string;
  note?: string;
}): { ok: boolean; error?: string } {
  const now = new Date().toISOString();
  return runInTransaction(() => {
    const ow = db.prepare('SELECT * FROM owner_withdrawals WHERE id = ?').get(params.withdrawalId) as
      | Record<string, any>
      | undefined;
    if (!ow) return { ok: false, error: 'Owner withdrawal record not found.' };
    if (ow.status !== 'processing') {
      return { ok: false, error: `Owner withdrawal is already ${ow.status}.` };
    }
    const finalRef = params.providerPayoutRef?.trim() || generateReference('TRSY');
    const nextNotes = params.note?.trim()
      ? `${ow.notes ? `${ow.notes} | ` : ''}${params.note.trim()}`
      : ow.notes;
    db.prepare(
      `
      UPDATE owner_withdrawals
      SET status = 'settled', provider_payout_ref = ?, notes = ?, settled_at = ?
      WHERE id = ?
    `
    ).run(finalRef, nextNotes, now, ow.id);

    createNotification(
      params.ownerUserId,
      `Treasury Payout Settled (${ow.payout_ref})`,
      `Transfer reference ${finalRef} confirmed.`,
      'wallet'
    );
    return { ok: true };
  });
}

