import { Router } from 'express';
import { db } from '../db.ts';
import { generateId, isValidEmail, sanitizeText, rateLimit } from '../security.ts';
import { getSetting } from '../ledger.ts';
import { getExchangeRate, refreshLiveExchangeRates } from '../currency.ts';

export const publicRouter = Router();

publicRouter.get('/bootstrap', async (req, res) => {
  const countries = db.prepare('SELECT * FROM countries WHERE is_enabled = 1 ORDER BY name ASC').all();
  const currencies = db.prepare('SELECT * FROM currencies WHERE is_enabled = 1 ORDER BY code ASC').all();
  const categories = db.prepare('SELECT * FROM task_categories WHERE is_active = 1 ORDER BY name ASC').all();
  const plans = db.prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY price_minor ASC').all();

  const acceptLang = String(req.headers['accept-language'] || '');
  let detectedCountry = 'US';
  if (acceptLang.includes('en-NG') || acceptLang.includes('NG')) detectedCountry = 'NG';
  else if (acceptLang.includes('en-GB') || acceptLang.includes('GB')) detectedCountry = 'GB';
  else if (acceptLang.includes('de') || acceptLang.includes('fr')) detectedCountry = 'DE';
  else if (acceptLang.includes('en-CA')) detectedCountry = 'CA';
  else if (acceptLang.includes('en-ZA')) detectedCountry = 'ZA';
  else if (acceptLang.includes('en-IN')) detectedCountry = 'IN';

  // Live DB stats only (zero invented statistics)
  const liveMemberCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM user_roles WHERE role = 'member'`).get() as { cnt: number }).cnt;
  const liveBusinessCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM businesses WHERE verification_status = 'verified' AND is_demo_data = 0`).get() as { cnt: number }).cnt;
  const liveActiveTasks = (db.prepare(`SELECT COUNT(*) AS cnt FROM tasks WHERE status = 'active' AND is_demo_data = 0`).get() as { cnt: number }).cnt;
  const demoActiveTasks = (db.prepare(`SELECT COUNT(*) AS cnt FROM tasks WHERE status = 'active' AND is_demo_data = 1`).get() as { cnt: number }).cnt;
  const approvedCompletions = (db.prepare(`SELECT COUNT(*) AS cnt FROM task_submissions WHERE status = 'approved'`).get() as { cnt: number }).cnt;

  res.json({
    countries: countries.map((c) => ({
      ...c,
      payout_methods: JSON.parse(String(c.payout_methods_json || '[]')),
    })),
    currencies,
    categories,
    subscriptionPlans: plans.map((p) => ({
      ...p,
      features: JSON.parse(String(p.features_json || '[]')),
    })),
    detectedCountry,
    settings: {
      platformCommissionPct: getSetting<number>('platform_commission_pct', 20),
      featuredCampaignFeeMinor: getSetting<number>('featured_campaign_fee_minor', 2500),
      featuredCampaignCurrency: getSetting<string>('featured_campaign_currency', 'USD'),
      featuredCampaignDays: getSetting<number>('featured_campaign_days', 7),
      referralEnabled: getSetting<boolean>('referral_enabled', true),
      referralRewardMinor: getSetting<number>('referral_reward_minor', 150),
      referralCurrency: getSetting<string>('referral_currency', 'USD'),
      sandboxPaymentsEnabled: getSetting<boolean>('sandbox_payments_enabled', true),
      announcementBanner: getSetting<string>('announcement_banner', ''),
      homepageHeroSubcopy: getSetting<string>('homepage_hero_subcopy', ''),
    },
    liveStats: {
      registeredMembers: liveMemberCount,
      verifiedBusinesses: liveBusinessCount,
      liveActiveTasks,
      demoActiveTasks,
      approvedCompletions,
      enabledCountries: countries.length,
    },
  });
});

publicRouter.get('/tasks', (req, res) => {
  const category = sanitizeText(req.query.category, 64);
  const country = sanitizeText(req.query.country, 8).toUpperCase();
  const q = sanitizeText(req.query.q, 120).toLowerCase();

  const rows = db.prepare(`
    SELECT t.id, t.title, t.description, t.category_slug, cat.name AS category_name,
           t.eligible_countries_json, t.eligibility_rules, t.estimated_minutes,
           t.currency_code, t.reward_minor, t.total_slots, t.remaining_slots,
           t.closes_at, t.status, t.is_featured, t.is_demo_data,
           b.business_name, b.verification_status
    FROM tasks t
    JOIN campaigns c ON c.id = t.campaign_id
    JOIN businesses b ON b.id = c.business_id
    JOIN task_categories cat ON cat.slug = t.category_slug
    WHERE t.status = 'active' AND t.remaining_slots > 0
    ORDER BY t.is_featured DESC, t.is_demo_data ASC, t.created_at DESC
  `).all() as Array<Record<string, any>>;

  const filtered = rows
    .map((r): Record<string, any> => ({
      ...r,
      eligibleCountries: JSON.parse(String(r.eligible_countries_json || '[]')) as string[],
      isFeatured: Boolean(r.is_featured),
      isDemoData: Boolean(r.is_demo_data),
    }))
    .filter((r) => {
      if (category && r.category_slug !== category) return false;
      if (country && !r.eligibleCountries.includes(country)) return false;
      if (q && !String(r.title).toLowerCase().includes(q) && !String(r.description).toLowerCase().includes(q)) return false;
      return true;
    });

  res.json({ tasks: filtered });
});

publicRouter.get('/exchange-rate', async (req, res) => {
  const from = sanitizeText(req.query.from || 'USD', 5).toUpperCase();
  const to = sanitizeText(req.query.to || 'USD', 5).toUpperCase();
  const info = await getExchangeRate(from, to);
  res.json(info);
});

publicRouter.post('/exchange-rates/refresh', rateLimit(5, 60_000), async (_req, res) => {
  const result = await refreshLiveExchangeRates('USD');
  res.json(result);
});

publicRouter.post('/contact', rateLimit(10, 60_000), (req, res) => {
  const name = sanitizeText(req.body?.name, 120);
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const subject = sanitizeText(req.body?.subject, 160);
  const message = sanitizeText(req.body?.message, 2500);

  if (!name || !isValidEmail(email) || !subject || message.length < 10) {
    res.status(400).json({ error: 'Name, valid email, subject, and a message (10+ characters) are required.' });
    return;
  }

  db.prepare(`
    INSERT INTO contact_messages (id, name, email, subject, message, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'new', ?)
  `).run(generateId('msg'), name, email, subject, message, new Date().toISOString());

  res.status(201).json({ ok: true, message: 'Thank you. Your inquiry has been recorded for our support team.' });
});
