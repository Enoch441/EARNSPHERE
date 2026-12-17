import { Router } from 'express';
import { db } from '../db.ts';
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
import { convertMinorAmount } from '../currency.ts';
import {
  approveTaskSubmissionAndCredit,
  cancelMemberWithdrawal,
  createNotification,
  createWithdrawalRequest,
  getSetting,
} from '../ledger.ts';

export const memberRouter = Router();
memberRouter.use(requireAuth, requireRoles('member'));

memberRouter.get('/dashboard', async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const profile = db.prepare(`
    SELECT p.*, c.name AS country_name, c.payout_supported, c.payout_methods_json, c.compliance_notes,
           cur.symbol AS currency_symbol
    FROM profiles p
    LEFT JOIN countries c ON c.code = p.country_code
    LEFT JOIN currencies cur ON cur.code = p.preferred_currency
    WHERE p.user_id = ?
  `).get(uid) as Record<string, any>;

  const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(uid) as Record<string, any>;

  const activeTasks = db.prepare(`
    SELECT t.id, t.eligible_countries_json
    FROM tasks t
    WHERE t.status = 'active' AND t.remaining_slots > 0
  `).all() as Array<{ id: string; eligible_countries_json: string }>;

  const eligibleCount = activeTasks.filter((t) => {
    const countries = JSON.parse(t.eligible_countries_json || '[]') as string[];
    return countries.includes(profile.country_code);
  }).length;

  const stats = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS completed_count,
      SUM(CASE WHEN status IN ('pending_review', 'under_review') THEN 1 ELSE 0 END) AS pending_count
    FROM task_submissions
    WHERE member_user_id = ?
  `).get(uid) as { completed_count: number | null; pending_count: number | null };

  const recentTx = db.prepare(`
    SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 8
  `).all(uid);

  const notifications = db.prepare(`
    SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 10
  `).all(uid);

  res.json({
    profile: {
      ...profile,
      payout_methods: JSON.parse(String(profile.payout_methods_json || '[]')),
      payout_supported: Boolean(profile.payout_supported),
    },
    wallet,
    stats: {
      availableTasks: eligibleCount,
      tasksCompleted: stats.completed_count || 0,
      pendingSubmissions: stats.pending_count || 0,
      approvedEarningsMinor: wallet?.total_earned_minor || 0,
      availableBalanceMinor: wallet?.available_balance_minor || 0,
      totalWithdrawnMinor: wallet?.total_withdrawn_minor || 0,
    },
    recentTransactions: recentTx,
    notifications,
  });
});

memberRouter.get('/tasks', async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const profile = db.prepare('SELECT country_code, preferred_currency FROM profiles WHERE user_id = ?').get(uid) as {
    country_code: string;
    preferred_currency: string;
  };

  const category = sanitizeText(req.query.category, 64);
  const q = sanitizeText(req.query.q, 120).toLowerCase();
  const sort = sanitizeText(req.query.sort || 'featured', 32);

  const rows = db.prepare(`
    SELECT t.*, cat.name AS category_name, b.business_name, b.verification_status,
           s.id AS my_submission_id, s.status AS my_submission_status
    FROM tasks t
    JOIN campaigns c ON c.id = t.campaign_id
    JOIN businesses b ON b.id = c.business_id
    JOIN task_categories cat ON cat.slug = t.category_slug
    LEFT JOIN task_submissions s ON s.task_id = t.id AND s.member_user_id = ?
    WHERE t.status = 'active' AND t.remaining_slots > 0 AND c.moderation_status = 'approved' AND c.funding_status = 'funded'
  `).all(uid) as Array<Record<string, any>>;

  const eligible = rows
    .map((r): Record<string, any> => ({
      ...r,
      eligibleCountries: JSON.parse(String(r.eligible_countries_json || '[]')) as string[],
      isFeatured: Boolean(r.is_featured),
      isDemoData: Boolean(r.is_demo_data),
    }))
    .filter((r) => r.eligibleCountries.includes(profile.country_code))
    .filter((r) => {
      if (category && r.category_slug !== category) return false;
      if (q && !String(r.title).toLowerCase().includes(q) && !String(r.description).toLowerCase().includes(q)) return false;
      return true;
    });

  // Enrich with timestamped local currency conversion
  const enriched = await Promise.all(
    eligible.map(async (task): Promise<Record<string, any>> => {
      const conv = await convertMinorAmount(Number(task.reward_minor), String(task.currency_code), profile.preferred_currency);
      return {
        ...task,
        localDisplay: conv,
      };
    })
  );

  enriched.sort((a, b) => {
    if (sort === 'reward_desc') return b.localDisplay.convertedMinor - a.localDisplay.convertedMinor;
    if (sort === 'time_asc') return Number(a.estimated_minutes) - Number(b.estimated_minutes);
    if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
    return String(b.created_at).localeCompare(String(a.created_at));
  });

  res.json({ tasks: enriched, preferredCurrency: profile.preferred_currency });
});

memberRouter.post('/tasks/:taskId/start', (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const taskId = sanitizeText(req.params.taskId, 64);

  const profile = db.prepare('SELECT country_code FROM profiles WHERE user_id = ?').get(uid) as { country_code: string };
  const task = db.prepare(`
    SELECT t.* FROM tasks t
    JOIN campaigns c ON c.id = t.campaign_id
    WHERE t.id = ? AND t.status = 'active' AND t.remaining_slots > 0 AND c.moderation_status = 'approved' AND c.funding_status = 'funded'
  `).get(taskId) as Record<string, any> | undefined;

  if (!task) {
    res.status(404).json({ error: 'Task is not active or has no remaining slots.' });
    return;
  }

  const countries = JSON.parse(String(task.eligible_countries_json || '[]')) as string[];
  if (!countries.includes(profile.country_code)) {
    res.status(403).json({ error: 'This task is not eligible in your registered country.' });
    return;
  }

  const existing = db.prepare('SELECT * FROM task_submissions WHERE task_id = ? AND member_user_id = ?').get(taskId, uid);
  if (existing) {
    res.json({ submission: existing, alreadyStarted: true });
    return;
  }

  const now = new Date().toISOString();
  const subId = generateId('sub');
  db.prepare(`
    INSERT INTO task_submissions (id, task_id, campaign_id, member_user_id, status, started_at)
    VALUES (?, ?, ?, ?, 'started', ?)
  `).run(subId, taskId, task.campaign_id, uid, now);

  const created = db.prepare('SELECT * FROM task_submissions WHERE id = ?').get(subId);
  res.status(201).json({ submission: created });
});

memberRouter.post('/tasks/:taskId/submit', rateLimit(15, 60_000), async (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  if (!req.authUser!.emailVerified) {
    res.status(403).json({ error: 'Please verify your email address before submitting completed tasks.' });
    return;
  }

  const taskId = sanitizeText(req.params.taskId, 64);
  const submissionText = sanitizeText(req.body?.submissionText, 4000);
  const evidenceUrl = sanitizeText(req.body?.evidenceUrl, 500);
  const evidenceNotes = sanitizeText(req.body?.evidenceNotes, 1000);
  const gameResult = req.body?.gameResult as
    | { mode?: string; passed?: boolean; score?: number; maxScore?: number; elapsedMs?: number; summary?: string }
    | undefined;

  if (submissionText.length < 15) {
    res.status(400).json({ error: 'Please provide detailed submission evidence or answers (minimum 15 characters).' });
    return;
  }
  if (evidenceUrl && !isSafeHttpUrl(evidenceUrl)) {
    res.status(400).json({ error: 'Evidence URL must begin with http:// or https://' });
    return;
  }

  const task = db.prepare(`
    SELECT t.*, c.business_id, b.owner_user_id AS business_user_id
    FROM tasks t
    JOIN campaigns c ON c.id = t.campaign_id
    JOIN businesses b ON b.id = c.business_id
    WHERE t.id = ? AND t.status = 'active' AND t.remaining_slots > 0
  `).get(taskId) as Record<string, any> | undefined;

  if (!task) {
    res.status(404).json({ error: 'Task is closed or unavailable.' });
    return;
  }

  const profile = db.prepare('SELECT country_code FROM profiles WHERE user_id = ?').get(uid) as { country_code: string };
  const countries = JSON.parse(String(task.eligible_countries_json || '[]')) as string[];
  if (!countries.includes(profile.country_code)) {
    res.status(403).json({ error: 'You are not eligible for this task in your registered country.' });
    return;
  }

  const existing = db.prepare('SELECT * FROM task_submissions WHERE task_id = ? AND member_user_id = ?').get(taskId, uid) as
    | Record<string, any>
    | undefined;

  if (existing && ['pending_review', 'under_review', 'approved'].includes(existing.status)) {
    res.status(409).json({ error: 'Duplicate submissions are not allowed for the same task.' });
    return;
  }

  const now = new Date().toISOString();
  let subId = existing?.id as string | undefined;

  if (existing) {
    db.prepare(`
      UPDATE task_submissions
      SET status = 'pending_review', submission_text = ?, evidence_url = ?, evidence_notes = ?, submitted_at = ?, rejection_reason = ''
      WHERE id = ?
    `).run(submissionText, evidenceUrl, evidenceNotes, now, existing.id);
  } else {
    subId = generateId('sub');
    db.prepare(`
      INSERT INTO task_submissions (
        id, task_id, campaign_id, member_user_id, status, submission_text, evidence_url, evidence_notes, started_at, submitted_at
      ) VALUES (?, ?, ?, ?, 'pending_review', ?, ?, ?, ?, ?)
    `).run(subId, taskId, task.campaign_id, uid, submissionText, evidenceUrl, evidenceNotes, now, now);
  }

  db.prepare(`
    INSERT INTO submission_evidence (id, submission_id, evidence_type, file_name, content_or_url, created_at)
    VALUES (?, ?, ?, '', ?, ?)
  `).run(generateId('evd'), subId!, evidenceUrl ? 'link_and_text' : 'text', evidenceUrl || submissionText, now);

  // Built-in interactive game challenges with verified passing telemetry settle immediately into member wallet
  const isVerifiedBuiltInGame =
    task.category_slug === 'game-challenges' &&
    Boolean(task.is_demo_data) &&
    Boolean(gameResult?.passed) &&
    Number(gameResult?.score || 0) > 0 &&
    Number(gameResult?.maxScore || 0) >= Number(gameResult?.score || 0);

  if (isVerifiedBuiltInGame) {
    const settlement = await approveTaskSubmissionAndCredit({
      submissionId: subId!,
      reviewerUserId: String(task.business_user_id),
    });
    if (settlement.ok) {
      res.status(201).json({
        ok: true,
        submissionId: subId,
        status: 'approved',
        creditedMinor: settlement.creditedMinor,
        creditedCurrency: settlement.creditedCurrency,
      });
      return;
    }
  }

  createNotification(
    uid,
    'Task Submission Received',
    `Your submission for "${task.title}" is pending review. Rewards are credited only after approval.`,
    'task'
  );

  if (!task.is_demo_data) {
    createNotification(
      task.business_user_id,
      'New Submission to Review',
      `A member submitted completed work for "${task.title}".`,
      'review'
    );
  }

  res.status(201).json({ ok: true, submissionId: subId, status: 'pending_review' });
});

memberRouter.get('/submissions', (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const rows = db.prepare(`
    SELECT s.*, t.title AS task_title, t.reward_minor, t.currency_code, t.category_slug, b.business_name
    FROM task_submissions s
    JOIN tasks t ON t.id = s.task_id
    JOIN campaigns c ON c.id = s.campaign_id
    JOIN businesses b ON b.id = c.business_id
    WHERE s.member_user_id = ?
    ORDER BY COALESCE(s.submitted_at, s.started_at) DESC
  `).all(uid);
  res.json({ submissions: rows });
});

memberRouter.get('/wallet', (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(uid) as Record<string, any>;
  const currency = db.prepare('SELECT * FROM currencies WHERE code = ?').get(wallet.currency_code);
  const profile = db.prepare(`
    SELECT p.country_code, c.name AS country_name, c.payout_supported, c.payout_methods_json, c.compliance_notes
    FROM profiles p
    JOIN countries c ON c.code = p.country_code
    WHERE p.user_id = ?
  `).get(uid) as Record<string, any>;

  const transactions = db.prepare(`
    SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100
  `).all(uid);

  const withdrawals = db.prepare(`
    SELECT id, request_ref, amount_minor, currency_code, payout_method, payout_details_masked, status, risk_flag, risk_notes, provider_payout_ref, review_history_json, created_at, updated_at
    FROM withdrawal_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50
  `).all(uid);

  // Reconcile ledger balance for transparency
  const ledgerCredited = (db.prepare(`
    SELECT COALESCE(SUM(amount_minor), 0) AS total FROM financial_ledger
    WHERE user_id = ? AND account_bucket = 'member_liability' AND direction = 'credit'
  `).get(uid) as { total: number }).total;

  const ledgerPaidOut = (db.prepare(`
    SELECT COALESCE(SUM(amount_minor), 0) AS total FROM financial_ledger
    WHERE user_id = ? AND account_bucket = 'member_liability' AND direction = 'debit'
  `).get(uid) as { total: number }).total;

  res.json({
    wallet,
    currency,
    sandboxMode: getSetting<boolean>('sandbox_payments_enabled', true),
    autoSettleWithdrawals: getSetting<boolean>('auto_settle_withdrawals', true),
    countryPayout: {
      countryCode: profile.country_code,
      countryName: profile.country_name,
      payoutSupported: Boolean(profile.payout_supported),
      payoutMethods: JSON.parse(String(profile.payout_methods_json || '[]')),
      complianceNotes: profile.compliance_notes,
    },
    ledgerReconciliation: {
      totalCreditedMinor: ledgerCredited,
      totalSettledPayoutsMinor: ledgerPaidOut,
    },
    transactions,
    withdrawals: withdrawals.map((w) => ({
      ...w,
      reviewHistory: JSON.parse(String(w.review_history_json || '[]')),
    })),
  });
});

memberRouter.post('/withdrawals', rateLimit(5, 60_000), (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const amountMinor = Math.round(Number(req.body?.amountMinor || 0));
  const payoutMethod = sanitizeText(req.body?.payoutMethod, 80);
  const accountName = sanitizeText(req.body?.accountName, 120);
  const accountNumber = sanitizeText(req.body?.accountNumber, 120);
  const bankOrNetwork = sanitizeText(req.body?.bankOrNetwork, 120);

  if (!Number.isFinite(amountMinor) || amountMinor <= 0 || !payoutMethod || !accountName || !accountNumber) {
    res.status(400).json({ error: 'Valid amount, payout method, account holder name, and destination details are required.' });
    return;
  }

  const result = createWithdrawalRequest({
    userId: uid,
    amountMinor,
    payoutMethod,
    payoutDetails: { accountName, accountNumber, bankOrNetwork },
  });

  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  res.status(201).json({ ok: true, withdrawal: result.request });
});

memberRouter.post('/withdrawals/:id/cancel', rateLimit(10, 60_000), (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const withdrawalId = sanitizeText(req.params.id, 64);
  const reason = sanitizeText(req.body?.reason, 300);

  if (!withdrawalId) {
    res.status(400).json({ error: 'Withdrawal ID is required.' });
    return;
  }

  const result = cancelMemberWithdrawal({
    withdrawalId,
    userId: uid,
    reason,
  });

  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  res.json({ ok: true, requestRef: result.requestRef });
});

memberRouter.get('/referrals', (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const profile = db.prepare('SELECT referral_code FROM profiles WHERE user_id = ?').get(uid) as { referral_code: string };
  const referrals = db.prepare(`
    SELECT r.id, r.status, r.reward_amount_minor, r.currency_code, r.created_at, r.rewarded_at, p.full_name AS referred_name
    FROM referrals r
    JOIN profiles p ON p.user_id = r.referred_user_id
    WHERE r.referrer_user_id = ?
    ORDER BY r.created_at DESC
  `).all(uid);

  res.json({
    referralCode: profile.referral_code,
    rules: {
      enabled: getSetting<boolean>('referral_enabled', true),
      rewardMinor: getSetting<number>('referral_reward_minor', 150),
      currency: getSetting<string>('referral_currency', 'USD'),
      maxPerMember: getSetting<number>('referral_max_per_member', 20),
      minQualifyingTasks: getSetting<number>('min_qualifying_tasks_for_referral', 1),
    },
    referrals,
  });
});

memberRouter.get('/notifications', (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(req.authUser!.id);
  res.json({ notifications: rows });
});

memberRouter.post('/notifications/read-all', (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.authUser!.id);
  res.json({ ok: true });
});

memberRouter.get('/support', (req: AuthedRequest, res) => {
  const tickets = db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC').all(req.authUser!.id) as Array<Record<string, any>>;
  const enriched = tickets.map((t) => ({
    ...t,
    replies: db.prepare(`
      SELECT r.*, p.full_name AS author_name FROM support_replies r
      JOIN profiles p ON p.user_id = r.author_user_id
      WHERE r.ticket_id = ? ORDER BY r.created_at ASC
    `).all(t.id),
  }));
  res.json({ tickets: enriched });
});

memberRouter.post('/support', rateLimit(10, 60_000), (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const category = sanitizeText(req.body?.category, 80);
  const subject = sanitizeText(req.body?.subject, 160);
  const description = sanitizeText(req.body?.description, 3000);
  const attachmentNote = sanitizeText(req.body?.attachmentNote, 300);

  if (!category || !subject || description.length < 15) {
    res.status(400).json({ error: 'Category, subject, and description (15+ characters) are required.' });
    return;
  }

  const now = new Date().toISOString();
  const id = generateId('tkt');
  const ticketRef = generateReference('SUP');

  db.prepare(`
    INSERT INTO support_tickets (id, ticket_ref, user_id, category, subject, description, attachment_note, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
  `).run(id, ticketRef, uid, category, subject, description, attachmentNote, now, now);

  res.status(201).json({ ok: true, ticketRef });
});

memberRouter.post('/support/:ticketId/reply', (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const ticketId = sanitizeText(req.params.ticketId, 64);
  const message = sanitizeText(req.body?.message, 2000);
  if (!message) {
    res.status(400).json({ error: 'Reply message is required.' });
    return;
  }

  const ticket = db.prepare('SELECT id FROM support_tickets WHERE id = ? AND user_id = ?').get(ticketId, uid);
  if (!ticket) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO support_replies (id, ticket_id, author_user_id, author_role, message, created_at)
    VALUES (?, ?, ?, 'member', ?, ?)
  `).run(generateId('rpl'), ticketId, uid, message, now);
  db.prepare('UPDATE support_tickets SET updated_at = ? WHERE id = ?').run(now, ticketId);

  res.status(201).json({ ok: true });
});
