import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'earnsphere.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = FULL;');

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure if already rolled back
    }
    throw err;
  }
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      email_verified INTEGER NOT NULL DEFAULT 0,
      email_verify_token TEXT,
      reset_token TEXT,
      reset_token_expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      suspension_reason TEXT,
      failed_login_count INTEGER NOT NULL DEFAULT 0,
      suspicious_flag INTEGER NOT NULL DEFAULT 0,
      suspicious_notes TEXT,
      last_login_at TEXT,
      last_login_ip TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('member', 'business', 'admin', 'owner')),
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      country_code TEXT NOT NULL,
      preferred_currency TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      referral_code TEXT NOT NULL UNIQUE,
      referred_by_user_id TEXT REFERENCES users(id),
      notification_prefs_json TEXT NOT NULL DEFAULT '{"tasks":true,"wallet":true,"security":true,"marketing":false}',
      terms_accepted_at TEXT NOT NULL,
      privacy_accepted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_roles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('member', 'business', 'admin', 'owner')),
      admin_permissions_json TEXT NOT NULL DEFAULT '[]',
      assigned_by TEXT,
      assigned_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS countries (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      default_currency TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      payout_supported INTEGER NOT NULL DEFAULT 0,
      payout_methods_json TEXT NOT NULL DEFAULT '[]',
      compliance_notes TEXT NOT NULL DEFAULT '',
      restricted_reason TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS currencies (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      minor_unit_decimals INTEGER NOT NULL DEFAULT 2,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      min_withdrawal_minor INTEGER NOT NULL DEFAULT 1000,
      max_withdrawal_minor INTEGER NOT NULL DEFAULT 500000
    );

    CREATE TABLE IF NOT EXISTS exchange_rates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      base_currency TEXT NOT NULL,
      target_currency TEXT NOT NULL,
      rate REAL NOT NULL,
      source TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      UNIQUE(base_currency, target_currency)
    );

    CREATE TABLE IF NOT EXISTS businesses (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      business_name TEXT NOT NULL,
      contact_person TEXT NOT NULL,
      business_email TEXT NOT NULL,
      country_code TEXT NOT NULL,
      website TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'pending', 'verified', 'rejected')),
      subscription_plan_id TEXT NOT NULL DEFAULT 'starter',
      is_demo_data INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS business_verifications (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      registration_number TEXT NOT NULL,
      tax_id TEXT NOT NULL DEFAULT '',
      document_notes TEXT NOT NULL,
      document_filename TEXT NOT NULL DEFAULT '',
      submitted_at TEXT NOT NULL,
      reviewed_by TEXT REFERENCES users(id),
      reviewed_at TEXT,
      decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'verified', 'rejected')),
      review_notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS task_categories (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      campaign_name TEXT NOT NULL,
      task_title TEXT NOT NULL,
      task_description TEXT NOT NULL,
      category_slug TEXT NOT NULL REFERENCES task_categories(slug),
      instructions TEXT NOT NULL,
      required_evidence TEXT NOT NULL,
      eligible_countries_json TEXT NOT NULL,
      eligibility_rules TEXT NOT NULL DEFAULT 'Verified email required',
      estimated_minutes INTEGER NOT NULL DEFAULT 10,
      currency_code TEXT NOT NULL,
      reward_per_task_minor INTEGER NOT NULL CHECK (reward_per_task_minor > 0),
      required_completions INTEGER NOT NULL CHECK (required_completions > 0),
      approved_completions INTEGER NOT NULL DEFAULT 0,
      reward_budget_minor INTEGER NOT NULL,
      platform_fee_pct REAL NOT NULL,
      platform_fee_minor INTEGER NOT NULL,
      total_payable_minor INTEGER NOT NULL,
      is_featured INTEGER NOT NULL DEFAULT 0,
      featured_fee_minor INTEGER NOT NULL DEFAULT 0,
      featured_until TEXT,
      funding_status TEXT NOT NULL DEFAULT 'unfunded' CHECK (funding_status IN ('unfunded', 'pending_settlement', 'funded', 'refunded')),
      moderation_status TEXT NOT NULL DEFAULT 'draft' CHECK (moderation_status IN ('draft', 'pending_review', 'approved', 'rejected')),
      campaign_status TEXT NOT NULL DEFAULT 'draft' CHECK (campaign_status IN ('draft', 'pending_review', 'awaiting_funding', 'active', 'paused', 'completed', 'cancelled')),
      moderation_notes TEXT NOT NULL DEFAULT '',
      supporting_attachment_name TEXT NOT NULL DEFAULT '',
      campaign_terms TEXT NOT NULL DEFAULT '',
      starts_at TEXT,
      ends_at TEXT,
      is_demo_data INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaign_funding (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      payment_transaction_id TEXT NOT NULL UNIQUE,
      amount_minor INTEGER NOT NULL,
      reward_allocation_minor INTEGER NOT NULL,
      platform_fee_minor INTEGER NOT NULL,
      featured_fee_minor INTEGER NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL,
      status TEXT NOT NULL,
      settled_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL UNIQUE REFERENCES campaigns(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category_slug TEXT NOT NULL REFERENCES task_categories(slug),
      instructions TEXT NOT NULL,
      required_evidence TEXT NOT NULL,
      eligible_countries_json TEXT NOT NULL,
      eligibility_rules TEXT NOT NULL,
      estimated_minutes INTEGER NOT NULL DEFAULT 10,
      currency_code TEXT NOT NULL,
      reward_minor INTEGER NOT NULL,
      total_slots INTEGER NOT NULL,
      remaining_slots INTEGER NOT NULL,
      closes_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'closed')),
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_demo_data INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_submissions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      member_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'pending_review', 'under_review', 'approved', 'rejected')),
      submission_text TEXT NOT NULL DEFAULT '',
      evidence_url TEXT NOT NULL DEFAULT '',
      evidence_notes TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL,
      submitted_at TEXT,
      reviewed_by TEXT REFERENCES users(id),
      reviewed_at TEXT,
      rejection_reason TEXT NOT NULL DEFAULT '',
      UNIQUE(task_id, member_user_id)
    );

    CREATE TABLE IF NOT EXISTS submission_evidence (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES task_submissions(id) ON DELETE CASCADE,
      evidence_type TEXT NOT NULL,
      file_name TEXT NOT NULL DEFAULT '',
      content_or_url TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      currency_code TEXT NOT NULL,
      available_balance_minor INTEGER NOT NULL DEFAULT 0,
      pending_balance_minor INTEGER NOT NULL DEFAULT 0,
      total_earned_minor INTEGER NOT NULL DEFAULT 0,
      total_withdrawn_minor INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      tx_type TEXT NOT NULL CHECK (tx_type IN ('task_reward', 'referral_reward', 'withdrawal', 'refund_reversal', 'adjustment', 'provider_reward')),
      amount_minor INTEGER NOT NULL,
      currency_code TEXT NOT NULL,
      original_amount_minor INTEGER NOT NULL,
      original_currency_code TEXT NOT NULL,
      exchange_rate REAL NOT NULL DEFAULT 1,
      rate_timestamp TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'reversed', 'failed')),
      related_type TEXT NOT NULL DEFAULT '',
      related_id TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS financial_ledger (
      id TEXT PRIMARY KEY,
      ledger_ref TEXT NOT NULL UNIQUE,
      account_bucket TEXT NOT NULL CHECK (account_bucket IN (
        'business_escrow',
        'member_liability',
        'platform_commission',
        'subscription_revenue',
        'featured_revenue',
        'provider_revenue',
        'payment_processing_cost',
        'refund_reversal',
        'payout_settlement'
      )),
      direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
      amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
      currency_code TEXT NOT NULL,
      user_id TEXT,
      campaign_id TEXT,
      withdrawal_id TEXT,
      payment_tx_id TEXT,
      idempotency_key TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS withdrawal_requests (
      id TEXT PRIMARY KEY,
      request_ref TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
      currency_code TEXT NOT NULL,
      payout_method TEXT NOT NULL,
      payout_details_masked TEXT NOT NULL,
      payout_details_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'under_review', 'approved', 'processing', 'paid', 'rejected', 'failed', 'cancelled')),
      risk_flag INTEGER NOT NULL DEFAULT 0,
      risk_notes TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT,
      reviewed_at TEXT,
      provider_payout_ref TEXT NOT NULL DEFAULT '',
      review_history_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS owner_withdrawals (
      id TEXT PRIMARY KEY,
      payout_ref TEXT NOT NULL UNIQUE,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
      currency_code TEXT NOT NULL,
      source_buckets_json TEXT NOT NULL,
      payout_method TEXT NOT NULL,
      account_name TEXT NOT NULL,
      payout_details_masked TEXT NOT NULL,
      payout_details_json TEXT NOT NULL,
      provider_payout_ref TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'settled' CHECK (status IN ('processing', 'settled', 'reversed')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      settled_at TEXT
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id TEXT PRIMARY KEY,
      tx_ref TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id),
      business_id TEXT,
      purpose TEXT NOT NULL CHECK (purpose IN ('campaign_funding', 'subscription', 'featured_placement')),
      related_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('sandbox', 'live')),
      amount_minor INTEGER NOT NULL,
      processing_fee_minor INTEGER NOT NULL DEFAULT 0,
      tax_minor INTEGER NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'settled', 'failed', 'refunded', 'reversed')),
      provider_reference TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      settled_at TEXT
    );

    CREATE TABLE IF NOT EXISTS payment_webhooks (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      event_id TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      signature_verified INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      processing_status TEXT NOT NULL,
      processed_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_commissions (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id),
      submission_id TEXT UNIQUE,
      gross_amount_minor INTEGER NOT NULL,
      commission_rate_pct REAL NOT NULL,
      commission_minor INTEGER NOT NULL,
      currency_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'earned',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_integrations (
      id TEXT PRIMARY KEY,
      provider_name TEXT NOT NULL UNIQUE,
      provider_type TEXT NOT NULL,
      tracking_url_template TEXT NOT NULL DEFAULT '',
      commission_share_pct REAL NOT NULL DEFAULT 30,
      status TEXT NOT NULL DEFAULT 'disabled' CHECK (status IN ('disabled', 'sandbox', 'configured')),
      required_credentials_json TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_conversions (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES provider_integrations(id),
      external_ref TEXT NOT NULL UNIQUE,
      member_user_id TEXT NOT NULL REFERENCES users(id),
      provider_payout_minor INTEGER NOT NULL,
      member_reward_minor INTEGER NOT NULL,
      platform_commission_minor INTEGER NOT NULL,
      currency_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'verified',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS referrals (
      id TEXT PRIMARY KEY,
      referrer_user_id TEXT NOT NULL REFERENCES users(id),
      referred_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'qualified', 'rewarded', 'flagged')),
      qualifying_submission_id TEXT,
      reward_amount_minor INTEGER NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL DEFAULT 'USD',
      flag_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      rewarded_at TEXT
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      price_minor INTEGER NOT NULL,
      currency_code TEXT NOT NULL,
      billing_period TEXT NOT NULL,
      max_active_campaigns INTEGER NOT NULL,
      features_json TEXT NOT NULL,
      priority_support INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS business_subscriptions (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
      status TEXT NOT NULL CHECK (status IN ('active', 'cancelled', 'expired')),
      started_at TEXT NOT NULL,
      renews_at TEXT NOT NULL,
      payment_tx_id TEXT
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_ref TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      attachment_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
      assigned_admin_id TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_replies (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      author_user_id TEXT NOT NULL REFERENCES users(id),
      author_role TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details_json TEXT NOT NULL,
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_outbox (
      id TEXT PRIMARY KEY,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body_text TEXT NOT NULL,
      action_url TEXT NOT NULL DEFAULT '',
      delivery_mode TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_submissions_member ON task_submissions(member_user_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_campaign ON task_submissions(campaign_id);
    CREATE INDEX IF NOT EXISTS idx_ledger_bucket ON financial_ledger(account_bucket);
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON wallet_transactions(user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_owner_wd_created ON owner_withdrawals(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_user_sessions_hash ON user_sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);
  `);

  seedReferenceData();
}

function seedReferenceData(): void {
  const now = new Date().toISOString();

  const currencies = [
    ['USD', 'US Dollar', '$', 2, 1, 500, 500000],
    ['NGN', 'Nigerian Naira', '₦', 2, 1, 500000, 250000000],
    ['GBP', 'British Pound', '£', 2, 1, 500, 400000],
    ['EUR', 'Euro', '€', 2, 1, 500, 450000],
    ['GHS', 'Ghanaian Cedi', 'GH₵', 2, 1, 10000, 5000000],
    ['ZAR', 'South African Rand', 'R', 2, 1, 15000, 8000000],
    ['KES', 'Kenyan Shilling', 'KSh', 2, 1, 100000, 50000000],
    ['CAD', 'Canadian Dollar', 'CA$', 2, 1, 500, 500000],
    ['INR', 'Indian Rupee', '₹', 2, 1, 50000, 30000000],
  ] as const;

  const insertCurrency = db.prepare(`
    INSERT OR IGNORE INTO currencies (code, name, symbol, minor_unit_decimals, is_enabled, min_withdrawal_minor, max_withdrawal_minor)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const c of currencies) insertCurrency.run(...c);

  // Idempotent upgrade of initial default min withdrawal limits for testing usability
  db.prepare(`UPDATE currencies SET min_withdrawal_minor = 500 WHERE code IN ('USD', 'GBP', 'EUR') AND min_withdrawal_minor = 1000`).run();
  db.prepare(`UPDATE currencies SET min_withdrawal_minor = 500 WHERE code = 'CAD' AND min_withdrawal_minor = 1500`).run();

  const countries = [
    ['US', 'United States', 'USD', 1, 1, JSON.stringify(['Bank Transfer / ACH (Sandbox)', 'PayPal / Wallet (Sandbox)', 'Stripe Express (Pending Live Keys)']), 'Sandbox & Admin manual payout queue active. Configure Stripe Connect Express / ACH keys for automated live payouts.', ''],
    ['NG', 'Nigeria', 'NGN', 1, 1, JSON.stringify(['Local Bank Transfer (Sandbox)', 'Mobile Wallet (Sandbox)', 'Paystack Transfer (Pending Live Keys)']), 'Sandbox & Admin manual payout queue active. Configure Paystack / Flutterwave keys for automated live transfers.', ''],
    ['GB', 'United Kingdom', 'GBP', 1, 1, JSON.stringify(['UK Faster Payments (Sandbox)', 'Wise / Bank Transfer (Sandbox)', 'Stripe UK (Pending Live Keys)']), 'Sandbox & Admin manual payout queue active. Configure Stripe UK / Wise keys for automated live payouts.', ''],
    ['DE', 'Germany (Eurozone)', 'EUR', 1, 1, JSON.stringify(['SEPA Bank Transfer (Sandbox)', 'PayPal / Wallet (Sandbox)', 'Stripe EU (Pending Live Keys)']), 'Sandbox & Admin manual payout queue active. Configure SEPA / Stripe EU keys for automated live payouts.', ''],
    ['GH', 'Ghana', 'GHS', 1, 1, JSON.stringify(['Mobile Money (Sandbox)', 'Local Bank Transfer (Sandbox)', 'Paystack Ghana (Pending Live Keys)']), 'Sandbox & Admin manual payout queue active. Configure Paystack Ghana / Flutterwave Mobile Money keys for live payouts.', ''],
    ['ZA', 'South Africa', 'ZAR', 1, 1, JSON.stringify(['EFT Bank Transfer (Sandbox)', 'Paystack South Africa (Pending Live Keys)']), 'Sandbox & Admin manual payout queue active. Configure Paystack South Africa / Ozow keys for live payouts.', ''],
    ['KE', 'Kenya', 'KES', 1, 1, JSON.stringify(['M-Pesa Mobile Money (Sandbox)', 'Local Bank Transfer (Sandbox)', 'Flutterwave Kenya (Pending Live Keys)']), 'Sandbox & Admin manual payout queue active. Configure Flutterwave M-Pesa keys for live payouts.', ''],
    ['CA', 'Canada', 'CAD', 1, 1, JSON.stringify(['Interac e-Transfer (Sandbox)', 'Canadian Bank EFT (Sandbox)', 'Stripe Canada (Pending Live Keys)']), 'Sandbox & Admin manual payout queue active. Configure Stripe Canada / Interac keys for live payouts.', ''],
    ['IN', 'India', 'INR', 1, 1, JSON.stringify(['UPI / Bank IMPS (Sandbox)', 'Local Bank Transfer (Sandbox)']), 'Sandbox & Admin manual payout queue active. Live local payouts require RBI-compliant partner verification.', ''],
  ] as const;

  const insertCountry = db.prepare(`
    INSERT OR IGNORE INTO countries (code, name, default_currency, is_enabled, payout_supported, payout_methods_json, compliance_notes, restricted_reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const c of countries) insertCountry.run(...c);

  // Idempotent upgrade: enable Sandbox payout methods for previously unconfigured default countries
  const upgradeCountry = db.prepare(`
    UPDATE countries
    SET payout_supported = 1, payout_methods_json = ?, compliance_notes = ?
    WHERE code = ? AND payout_supported = 0 AND payout_methods_json = '[]' AND restricted_reason = ''
  `);
  for (const c of countries) {
    upgradeCountry.run(c[5], c[6], c[0]);
  }

  const categories = [
    ['cat_games', 'game-challenges', 'Educational Skill Games', 'Play-to-earn educational mini-games in mental math, STEM trivia, vocabulary, spatial memory, and mathematical logic.'],
    ['cat_surveys', 'online-surveys', 'Online Surveys', 'Structured consumer opinion and demographic questionnaires commissioned by verified organizations.'],
    ['cat_feedback', 'product-feedback', 'Product Feedback', 'Detailed evaluations of digital features, onboarding flows, and packaging concepts.'],
    ['cat_webtest', 'website-testing', 'Website Testing', 'Structured usability walkthroughs, checkout audits, and broken-link reports across browsers.'],
    ['cat_apptest', 'mobile-app-testing', 'Mobile Application Testing', 'Beta app test scripts, bug reproduction notes, and device compatibility checks.'],
    ['cat_research', 'market-research', 'Market Research', 'Regional pricing checks, category comparisons, and structured competitive summaries.'],
    ['cat_promo', 'promotional-campaigns', 'Promotional Campaigns', 'Verified awareness and legitimate brand engagement campaigns with clear disclosure rules.'],
    ['cat_digital', 'digital-research', 'Digital Research', 'Public-source fact verification, directory categorization, and dataset annotation.'],
    ['cat_content', 'content-feedback', 'Content Feedback', 'Editorial clarity reviews, localization proofreading, and media comprehension checks.'],
  ] as const;

  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO task_categories (id, slug, name, description, is_active) VALUES (?, ?, ?, ?, 1)
  `);
  for (const cat of categories) insertCat.run(...cat);

  const plans = [
    ['plan_starter', 'starter', 'Starter', 0, 'USD', 'monthly', 2, JSON.stringify(['Up to 2 concurrent active campaigns', 'Standard moderation queue', 'Campaign CSV export', 'Transparent per-campaign commission']), 0],
    ['plan_growth', 'growth', 'Growth', 4900, 'USD', 'monthly', 15, JSON.stringify(['Up to 15 concurrent active campaigns', 'Multi-country targeting rules', 'Detailed country breakdown reports', 'Faster moderation SLA']), 0],
    ['plan_enterprise', 'enterprise', 'Enterprise', 19900, 'USD', 'monthly', 100, JSON.stringify(['Up to 100 concurrent active campaigns', 'Dedicated compliance & QA review', 'Custom research workflows', 'Priority account support']), 1],
  ] as const;

  const insertPlan = db.prepare(`
    INSERT OR IGNORE INTO subscription_plans (id, slug, name, price_minor, currency_code, billing_period, max_active_campaigns, features_json, priority_support, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  for (const p of plans) insertPlan.run(...p);

  const defaultSettings: Array<[string, unknown]> = [
    ['platform_commission_pct', 20],
    ['featured_campaign_fee_minor', 2500],
    ['featured_campaign_currency', 'USD'],
    ['featured_campaign_days', 7],
    ['referral_enabled', true],
    ['referral_reward_minor', 150],
    ['referral_currency', 'USD'],
    ['referral_max_per_member', 20],
    ['min_qualifying_tasks_for_referral', 1],
    ['sandbox_payments_enabled', true],
    ['auto_settle_withdrawals', true],
    ['designated_owner_email', 'aaronhart235@gmail.com'],
    ['announcement_banner', 'EARNSPHERE Educational Arcade — Play Math, STEM, Vocabulary, Memory Grid & Sequence Logic games to learn and earn verified rewards.'],
    ['homepage_hero_subcopy', 'Play educational skill games—covering mental arithmetic, STEM & world facts, academic vocabulary, spatial coordinates, and mathematical patterns—backed by a multi-currency financial ledger.'],
    ['payment_providers_config', {
      stripe: { name: 'Stripe', regions: ['US', 'GB', 'DE', 'CA'], secretEnv: 'STRIPE_SECRET_KEY', webhookEnv: 'STRIPE_WEBHOOK_SECRET', mode: 'unconfigured' },
      paystack: { name: 'Paystack', regions: ['NG', 'GH', 'ZA'], secretEnv: 'PAYSTACK_SECRET_KEY', webhookEnv: 'PAYSTACK_SECRET_KEY', mode: 'unconfigured' },
      flutterwave: { name: 'Flutterwave', regions: ['NG', 'GH', 'KE', 'ZA'], secretEnv: 'FLUTTERWAVE_SECRET_KEY', webhookEnv: 'FLUTTERWAVE_WEBHOOK_HASH', mode: 'unconfigured' },
    }],
  ];

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO platform_settings (key, value_json, updated_by, updated_at) VALUES (?, ?, 'system', ?)
  `);
  for (const [k, v] of defaultSettings) {
    insertSetting.run(k, JSON.stringify(v), now);
  }

  const externalProviders = [
    ['prov_research_panel', 'Survey & Panel API Partner (Template)', 'survey_wall', 'https://partner.example.com/survey?uid={member_id}', 30, 'disabled', JSON.stringify(['PARTNER_API_KEY', 'PARTNER_WEBHOOK_SECRET']), 'Requires signed commercial agreement and verified S2S callback secret before activation.'],
    ['prov_app_telemetry', 'Mobile Beta Testing Network (Template)', 'app_testing', 'https://testing.example.com/session?user={member_id}', 25, 'disabled', JSON.stringify(['TESTING_PARTNER_TOKEN', 'HMAC_SIGNING_KEY']), 'Inactive until partner credentials and webhook signature verification are configured.'],
  ] as const;

  const insertExtProv = db.prepare(`
    INSERT OR IGNORE INTO provider_integrations (id, provider_name, provider_type, tracking_url_template, commission_share_pct, status, required_credentials_json, notes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const ep of externalProviders) insertExtProv.run(...ep, now);

  // Playable Interactive Educational Game Tasks seeded as ready-to-play marketplace challenges
  const gameCampaigns = [
    {
      id: 'camp_demo_01',
      taskId: 'task_demo_01',
      name: 'Educational Game: Mental Math & Arithmetic Mastery',
      title: 'Mental Math & Arithmetic Mastery — 6-Round Challenge',
      desc: 'Practice rapid addition, multiplication, inverse division, percentages, and square numbers with strategy tips. Score 5/6+ in 60s to earn.',
      cat: 'game-challenges',
      instructions: '1. Click Play Game & Earn.\n2. Solve 6 arithmetic & percentage questions before the 60s clock ends.\n3. Score 5/6 or higher and click Claim Reward to credit your wallet.',
      evidence: 'Verified educational math completion telemetry (recorded automatically upon winning).',
      countries: JSON.stringify(['US', 'GB', 'NG', 'GH', 'ZA', 'KE', 'DE', 'CA', 'IN']),
      minutes: 2,
      currency: 'USD',
      rewardMinor: 450,
      slots: 100,
      featured: 1,
    },
    {
      id: 'camp_demo_02',
      taskId: 'task_demo_02',
      name: 'Educational Game: Spatial Memory & Coordinate Grid',
      title: 'Spatial Memory & Coordinate Grid — Recall Challenge',
      desc: 'Train working memory and grid-coordinate recall (A1–C3) across 3 progressive visual sequence levels to earn your reward.',
      cat: 'game-challenges',
      instructions: '1. Click Play Game & Earn.\n2. Memorize the emerald coordinate sequence across Levels 1, 2, and 3.\n3. Repeat each pattern accurately to claim your reward.',
      evidence: 'Verified 3-level spatial coordinate telemetry (recorded automatically).',
      countries: JSON.stringify(['US', 'GB', 'NG', 'GH', 'ZA', 'KE', 'DE', 'CA', 'IN']),
      minutes: 3,
      currency: 'USD',
      rewardMinor: 350,
      slots: 150,
      featured: 0,
    },
    {
      id: 'camp_demo_03',
      taskId: 'task_demo_03',
      name: 'Educational Game: STEM & World Knowledge Arena',
      title: 'STEM & World Knowledge Arena — 8-Round Quiz Game',
      desc: 'Identify chemistry symbols, astronomy facts, geometry rules, and world capitals against a rapid clock. Reach 6/8+ hits to win.',
      cat: 'game-challenges',
      instructions: '1. Click Play Game & Earn.\n2. Answer 8 rapid STEM & Geography questions with instant learning notes.\n3. Reach at least 6/8 accurate answers to submit and earn.',
      evidence: 'Verified STEM & Geography quiz log (recorded automatically).',
      countries: JSON.stringify(['US', 'GB', 'NG', 'GH', 'ZA', 'KE', 'DE', 'CA', 'IN']),
      minutes: 2,
      currency: 'USD',
      rewardMinor: 500,
      slots: 120,
      featured: 1,
    },
    {
      id: 'camp_demo_04',
      taskId: 'task_demo_04',
      name: 'Educational Game: Academic Vocabulary & Spelling Lab',
      title: 'Academic Vocabulary & Spelling Lab — 5-Term Challenge',
      desc: 'Decode scrambled science, math, and literacy terms using subject definition clues within 75 seconds. Solve 4/5+ to win.',
      cat: 'game-challenges',
      instructions: '1. Click Play Game & Earn.\n2. Unscramble 5 academic vocabulary terms using each definition clue.\n3. Solve at least 4/5 terms to claim your reward.',
      evidence: 'Verified academic vocabulary completion log (recorded automatically).',
      countries: JSON.stringify(['US', 'GB', 'NG', 'GH', 'ZA', 'KE', 'DE', 'CA', 'IN']),
      minutes: 3,
      currency: 'USD',
      rewardMinor: 400,
      slots: 120,
      featured: 0,
    },
    {
      id: 'camp_demo_05',
      taskId: 'task_demo_05',
      name: 'Educational Game: Number Sequence & Logic Lab',
      title: 'Number Sequence & Logic Lab — 5-Stage Pattern Puzzle',
      desc: 'Master arithmetic progressions, geometric powers, squares, and Fibonacci sums across 5 stages. Score 4/5+ to unlock payout.',
      cat: 'game-challenges',
      instructions: '1. Click Play Game & Earn.\n2. Identify the mathematical rule driving each sequence.\n3. Solve at least 4/5 logic stages to unlock your reward claim.',
      evidence: 'Verified mathematical logic score telemetry (recorded automatically).',
      countries: JSON.stringify(['US', 'GB', 'NG', 'GH', 'ZA', 'KE', 'DE', 'CA', 'IN']),
      minutes: 3,
      currency: 'USD',
      rewardMinor: 550,
      slots: 90,
      featured: 1,
    },
  ];

  const demoUserExists = db.prepare(`SELECT id FROM users WHERE id = 'demo_business_system'`).get();
  if (!demoUserExists) {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, email_verified, status, created_at)
      VALUES ('demo_business_system', 'demo-catalog@earnsphere.internal', 'LOCKED_DEMO_ACCOUNT', 1, 'suspended', ?)
    `).run(now);
    db.prepare(`
      INSERT INTO profiles (user_id, full_name, country_code, preferred_currency, bio, referral_code, terms_accepted_at, privacy_accepted_at, updated_at)
      VALUES ('demo_business_system', 'EARNSPHERE Game Studio', 'US', 'USD', 'Interactive skill game challenge publisher.', 'GAMEORG01', ?, ?, ?)
    `).run(now, now, now);
    db.prepare(`
      INSERT INTO user_roles (user_id, role, assigned_by, assigned_at)
      VALUES ('demo_business_system', 'business', 'system', ?)
    `).run(now);
    db.prepare(`
      INSERT INTO businesses (id, owner_user_id, business_name, contact_person, business_email, country_code, website, description, verification_status, is_demo_data, created_at, updated_at)
      VALUES ('biz_demo_01', 'demo_business_system', 'EARNSPHERE Arcade Tasks', 'Game Producer', 'demo-catalog@earnsphere.internal', 'US', '', 'Skill-based mini-game tasks where verified members earn by completing rounds.', 'verified', 1, ?, ?)
    `).run(now, now);

    for (const dc of gameCampaigns) {
      const rewardBudget = dc.rewardMinor * dc.slots;
      const feeMinor = Math.round(rewardBudget * 0.2);
      db.prepare(`
        INSERT INTO campaigns (
          id, business_id, campaign_name, task_title, task_description, category_slug, instructions, required_evidence,
          eligible_countries_json, eligibility_rules, estimated_minutes, currency_code, reward_per_task_minor,
          required_completions, approved_completions, reward_budget_minor, platform_fee_pct, platform_fee_minor,
          total_payable_minor, is_featured, funding_status, moderation_status, campaign_status, is_demo_data, created_at, updated_at
        ) VALUES (?, 'biz_demo_01', ?, ?, ?, ?, ?, ?, ?, 'Open to verified members (skill game pass)', ?, ?, ?, ?, 0, ?, 20, ?, ?, ?, 'funded', 'approved', 'active', 1, ?, ?)
      `).run(
        dc.id, dc.name, dc.title, dc.desc, dc.cat, dc.instructions, dc.evidence,
        dc.countries, dc.minutes, dc.currency, dc.rewardMinor, dc.slots,
        rewardBudget, feeMinor, rewardBudget + feeMinor, dc.featured, now, now
      );

      db.prepare(`
        INSERT INTO tasks (
          id, campaign_id, title, description, category_slug, instructions, required_evidence,
          eligible_countries_json, eligibility_rules, estimated_minutes, currency_code, reward_minor,
          total_slots, remaining_slots, status, is_featured, is_demo_data, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open to verified members (skill game pass)', ?, ?, ?, ?, ?, 'active', ?, 1, ?)
      `).run(
        dc.taskId, dc.id, dc.title, dc.desc, dc.cat, dc.instructions, dc.evidence,
        dc.countries, dc.minutes, dc.currency, dc.rewardMinor, dc.slots, dc.slots, dc.featured, now
      );
    }
  } else {
    // Upgrade earlier sample/non-educative platform defaults & category copy automatically
    db.prepare(`
      UPDATE task_categories SET name = 'Educational Skill Games',
        description = 'Play-to-earn educational mini-games in mental math, STEM trivia, vocabulary, spatial memory, and mathematical logic.'
      WHERE id = 'cat_games'
    `).run();
    db.prepare(`
      UPDATE platform_settings SET value_json = ? WHERE key = 'announcement_banner' AND (value_json LIKE '%International task workflows%' OR value_json LIKE '%EARNSPHERE Skill Arcade%')
    `).run(JSON.stringify('EARNSPHERE Educational Arcade — Play Math, STEM, Vocabulary, Memory Grid & Sequence Logic games to learn and earn verified rewards.'));
    db.prepare(`
      UPDATE platform_settings SET value_json = ? WHERE key = 'homepage_hero_subcopy' AND (value_json LIKE '%A regulated-style global marketplace%' OR value_json LIKE '%Play verified skill mini-games%')
    `).run(JSON.stringify('Play educational skill games—covering mental arithmetic, STEM & world facts, academic vocabulary, spatial coordinates, and mathematical patterns—backed by a multi-currency financial ledger.'));

    db.prepare(`
      UPDATE businesses SET business_name = 'EARNSPHERE Educational Arcade', contact_person = 'Curriculum Producer',
        description = 'Educational skill-based games where verified players learn and earn rewards.'
      WHERE id = 'biz_demo_01'
    `).run();

    for (const dc of gameCampaigns) {
      const rewardBudget = dc.rewardMinor * dc.slots;
      const feeMinor = Math.round(rewardBudget * 0.2);
      const existingCamp = db.prepare(`SELECT task_title, campaign_name FROM campaigns WHERE id = ?`).get(dc.id) as { task_title: string; campaign_name: string } | undefined;
      if (!existingCamp) {
        db.prepare(`
          INSERT INTO campaigns (
            id, business_id, campaign_name, task_title, task_description, category_slug, instructions, required_evidence,
            eligible_countries_json, eligibility_rules, estimated_minutes, currency_code, reward_per_task_minor,
            required_completions, approved_completions, reward_budget_minor, platform_fee_pct, platform_fee_minor,
            total_payable_minor, is_featured, funding_status, moderation_status, campaign_status, is_demo_data, created_at, updated_at
          ) VALUES (?, 'biz_demo_01', ?, ?, ?, ?, ?, ?, ?, 'Open to verified members (educational skill pass)', ?, ?, ?, ?, 0, ?, 20, ?, ?, ?, 'funded', 'approved', 'active', 1, ?, ?)
        `).run(
          dc.id, dc.name, dc.title, dc.desc, dc.cat, dc.instructions, dc.evidence,
          dc.countries, dc.minutes, dc.currency, dc.rewardMinor, dc.slots,
          rewardBudget, feeMinor, rewardBudget + feeMinor, dc.featured, now, now
        );
        db.prepare(`
          INSERT OR IGNORE INTO tasks (
            id, campaign_id, title, description, category_slug, instructions, required_evidence,
            eligible_countries_json, eligibility_rules, estimated_minutes, currency_code, reward_minor,
            total_slots, remaining_slots, status, is_featured, is_demo_data, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open to verified members (educational skill pass)', ?, ?, ?, ?, ?, 'active', ?, 1, ?)
        `).run(
          dc.taskId, dc.id, dc.title, dc.desc, dc.cat, dc.instructions, dc.evidence,
          dc.countries, dc.minutes, dc.currency, dc.rewardMinor, dc.slots, dc.slots, dc.featured, now
        );
      } else if (existingCamp.task_title.startsWith('[Sample]') || existingCamp.campaign_name.startsWith('Game Task:')) {
        db.prepare(`
          UPDATE campaigns
          SET campaign_name = ?, task_title = ?, task_description = ?, category_slug = ?, instructions = ?, required_evidence = ?,
              eligibility_rules = 'Open to verified members (educational skill pass)', estimated_minutes = ?, reward_per_task_minor = ?,
              required_completions = ?, reward_budget_minor = ?, platform_fee_minor = ?, total_payable_minor = ?,
              is_featured = ?, updated_at = ?
          WHERE id = ?
        `).run(
          dc.name, dc.title, dc.desc, dc.cat, dc.instructions, dc.evidence,
          dc.minutes, dc.rewardMinor, dc.slots, rewardBudget, feeMinor, rewardBudget + feeMinor,
          dc.featured, now, dc.id
        );
        db.prepare(`
          UPDATE tasks
          SET title = ?, description = ?, category_slug = ?, instructions = ?, required_evidence = ?,
              eligibility_rules = 'Open to verified members (educational skill pass)', estimated_minutes = ?, reward_minor = ?,
              total_slots = ?, remaining_slots = ?, is_featured = ?
          WHERE id = ?
        `).run(
          dc.title, dc.desc, dc.cat, dc.instructions, dc.evidence,
          dc.minutes, dc.rewardMinor, dc.slots, dc.slots, dc.featured, dc.taskId
        );
      }
    }
  }
}
