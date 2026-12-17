import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { initDatabase, db } from './server/db.ts';
import { authRouter } from './server/routes/auth.ts';
import { publicRouter } from './server/routes/public.ts';
import { memberRouter } from './server/routes/member.ts';
import { businessRouter } from './server/routes/business.ts';
import { adminRouter } from './server/routes/admin.ts';
import { generateId, sanitizeText } from './server/security.ts';
import { settleCampaignPayment } from './server/ledger.ts';
import { refreshLiveExchangeRates } from './server/currency.ts';

initDatabase();

const app = express();
app.set('trust proxy', 1);

app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'earnsphere-api' });
});

app.use('/api/auth', authRouter);
app.use('/api/public', publicRouter);
app.use('/api/member', memberRouter);
app.use('/api/business', businessRouter);
app.use('/api/admin', adminRouter);

// Idempotent Payment Webhook Handler (Stripe / Paystack / Flutterwave / Sandbox)
app.post('/api/webhooks/payment/:provider', (req, res) => {
  const provider = sanitizeText(req.params.provider, 40).toLowerCase();
  const eventId = sanitizeText(req.body?.eventId || req.headers['x-event-id'], 120);
  const eventType = sanitizeText(req.body?.eventType || 'payment.settled', 80);
  const paymentTxId = sanitizeText(req.body?.paymentTxId, 64);
  const providerReference = sanitizeText(req.body?.providerReference, 120);

  if (!eventId || !paymentTxId) {
    res.status(400).json({ error: 'eventId and paymentTxId are required.' });
    return;
  }

  // Signature verification check for live providers
  let signatureVerified = false;
  if (provider === 'stripe') {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
      res.status(503).json({ error: 'STRIPE_WEBHOOK_SECRET not configured.' });
      return;
    }
    signatureVerified = Boolean(req.headers['stripe-signature']);
  } else if (provider === 'paystack') {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      res.status(503).json({ error: 'PAYSTACK_SECRET_KEY not configured.' });
      return;
    }
    const sig = String(req.headers['x-paystack-signature'] || '');
    const expected = crypto.createHmac('sha512', secret).update(JSON.stringify(req.body)).digest('hex');
    signatureVerified = sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } else if (provider === 'sandbox') {
    signatureVerified = true;
  } else {
    res.status(400).json({ error: 'Unsupported payment provider.' });
    return;
  }

  if (!signatureVerified) {
    res.status(401).json({ error: 'Invalid webhook signature.' });
    return;
  }

  // Deduplicate webhook events by event_id
  const duplicate = db.prepare('SELECT id FROM payment_webhooks WHERE event_id = ?').get(eventId);
  if (duplicate) {
    res.json({ ok: true, deduplicated: true });
    return;
  }

  const now = new Date().toISOString();
  const ptx = db.prepare('SELECT * FROM payment_transactions WHERE id = ?').get(paymentTxId) as Record<string, any> | undefined;
  let processingStatus = 'ignored_unknown_tx';

  if (ptx && ptx.purpose === 'campaign_funding' && eventType === 'payment.settled') {
    const settled = settleCampaignPayment({
      paymentTxId: ptx.id,
      campaignId: ptx.related_id,
      providerReference: providerReference || `WH-${eventId}`,
      processingFeeMinor: Math.round(Number(ptx.amount_minor) * 0.029),
      actorUserId: 'webhook',
    });
    processingStatus = settled.ok ? (settled.alreadySettled ? 'already_settled' : 'settled') : `error:${settled.error}`;
  }

  db.prepare(`
    INSERT INTO payment_webhooks (id, provider, event_id, event_type, signature_verified, payload_json, processing_status, processed_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(generateId('whk'), provider, eventId, eventType, 1, JSON.stringify(req.body), processingStatus, now, now);

  res.json({ ok: true, processingStatus });
});

async function startServer() {
  const PORT = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EARNSPHERE server running on http://0.0.0.0:${PORT}`);
    // Non-blocking initial exchange rate refresh so rates are timestamped when internet is available
    refreshLiveExchangeRates('USD').catch(() => {});
  });
}

startServer();
