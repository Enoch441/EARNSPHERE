import { Router } from 'express';
import crypto from 'node:crypto';
import { db, runInTransaction } from '../db.ts';
import {
  generateId,
  hashPassword,
  verifyPassword,
  signSessionToken,
  isValidEmail,
  sanitizeText,
  requireAuth,
  rateLimit,
  logAudit,
  setSessionCookie,
  clearSessionCookie,
  revokeSessionToken,
  parseSessionCookie,
  resolveRequestAuthUser,
  type AuthedRequest,
} from '../security.ts';
import { createNotification, recordOutboxEmail } from '../ledger.ts';

export const authRouter = Router();

function getDesignatedOwnerEmail(): string {
  const envEmail = sanitizeText(process.env.OWNER_EMAIL || '', 254).toLowerCase();
  if (envEmail) return envEmail;
  const row = db.prepare(`SELECT value_json FROM platform_settings WHERE key = 'designated_owner_email'`).get() as
    | { value_json: string }
    | undefined;
  if (!row) return '';
  try {
    return sanitizeText(JSON.parse(row.value_json), 254).toLowerCase();
  } catch {
    return '';
  }
}

authRouter.get('/owner-bootstrap-status', (_req, res) => {
  const ownerRow = db.prepare(`SELECT user_id FROM user_roles WHERE role = 'owner' LIMIT 1`).get();
  const passcodeRequired = Boolean(process.env.OWNER_BOOTSTRAP_PASSCODE && process.env.OWNER_BOOTSTRAP_PASSCODE.length > 0);
  res.json({
    ownerClaimed: Boolean(ownerRow),
    passcodeRequired,
  });
});

authRouter.post('/owner-bootstrap', rateLimit(5, 60_000), (req, res) => {
  const existingOwner = db.prepare(`SELECT user_id FROM user_roles WHERE role = 'owner' LIMIT 1`).get();
  if (existingOwner) {
    res.status(403).json({ error: 'Platform Owner account has already been claimed.' });
    return;
  }

  const expectedPasscode = process.env.OWNER_BOOTSTRAP_PASSCODE || '';
  if (expectedPasscode) {
    const provided = sanitizeText(req.body?.bootstrapPasscode, 200);
    if (!provided || provided !== expectedPasscode) {
      res.status(403).json({ error: 'Invalid owner bootstrap passcode.' });
      return;
    }
  }

  const fullName = sanitizeText(req.body?.fullName, 120);
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const countryCode = sanitizeText(req.body?.countryCode || 'US', 5).toUpperCase();
  const preferredCurrency = sanitizeText(req.body?.preferredCurrency || 'USD', 5).toUpperCase();

  if (!fullName || !isValidEmail(email) || password.length < 8) {
    res.status(400).json({ error: 'Full name, valid email, and password (8+ chars) are required.' });
    return;
  }

  const dup = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email) as
    | { id: string; password_hash: string }
    | undefined;
  if (dup) {
    const designated = getDesignatedOwnerEmail();
    if (designated && email === designated && verifyPassword(password, String(dup.password_hash))) {
      const nowUpgrade = new Date().toISOString();
      runInTransaction(() => {
        db.prepare(`UPDATE users SET email_verified = 1 WHERE id = ?`).run(dup.id);
        db.prepare(`
          UPDATE user_roles SET role = 'owner', admin_permissions_json = '["*"]', assigned_by = 'bootstrap', assigned_at = ?
          WHERE user_id = ?
        `).run(nowUpgrade, dup.id);
      });
      try {
        db.exec('PRAGMA wal_checkpoint(PASSIVE);');
      } catch {
        // non-fatal
      }
      logAudit(dup.id, 'owner', 'OWNER_BOOTSTRAP_CLAIMED', 'user', dup.id, { email, upgraded: true }, req.ip || '');
      const token = signSessionToken(dup.id, 'owner');
      setSessionCookie(req, res, token);
      res.status(201).json({ token, role: 'owner' });
      return;
    }
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const now = new Date().toISOString();
  const userId = generateId('usr');
  const referralCode = `OWN${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  runInTransaction(() => {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, email_verified, status, created_at)
      VALUES (?, ?, ?, 1, 'active', ?)
    `).run(userId, email, hashPassword(password), now);

    db.prepare(`
      INSERT INTO profiles (user_id, full_name, country_code, preferred_currency, bio, referral_code, terms_accepted_at, privacy_accepted_at, updated_at)
      VALUES (?, ?, ?, ?, 'Platform Owner', ?, ?, ?, ?)
    `).run(userId, fullName, countryCode, preferredCurrency, referralCode, now, now, now);

    db.prepare(`
      INSERT INTO user_roles (user_id, role, admin_permissions_json, assigned_by, assigned_at)
      VALUES (?, 'owner', '["*"]', 'bootstrap', ?)
    `).run(userId, now);

    db.prepare(`
      INSERT INTO wallets (id, user_id, currency_code, available_balance_minor, pending_balance_minor, total_earned_minor, total_withdrawn_minor, updated_at)
      VALUES (?, ?, ?, 0, 0, 0, 0, ?)
    `).run(generateId('wal'), userId, preferredCurrency, now);
  });

  try {
    db.exec('PRAGMA wal_checkpoint(PASSIVE);');
  } catch {
    // non-fatal
  }

  logAudit(userId, 'owner', 'OWNER_BOOTSTRAP_CLAIMED', 'user', userId, { email }, req.ip || '');
  const token = signSessionToken(userId, 'owner');
  setSessionCookie(req, res, token);
  res.status(201).json({ token, role: 'owner' });
});

authRouter.post('/register', rateLimit(15, 60_000), (req, res) => {
  const fullName = sanitizeText(req.body?.fullName, 120);
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const accountType = req.body?.accountType === 'business' ? 'business' : 'member';
  const countryCode = sanitizeText(req.body?.countryCode, 5).toUpperCase();
  const preferredCurrency = sanitizeText(req.body?.preferredCurrency, 5).toUpperCase();
  const acceptedTerms = Boolean(req.body?.acceptedTerms);
  const acceptedPrivacy = Boolean(req.body?.acceptedPrivacy);
  const referralCodeInput = sanitizeText(req.body?.referralCode, 32).toUpperCase();

  // Business fields if accountType === 'business'
  const businessName = sanitizeText(req.body?.businessName, 150);
  const businessWebsite = sanitizeText(req.body?.businessWebsite, 240);
  const businessDescription = sanitizeText(req.body?.businessDescription, 1000);

  if (!fullName || !isValidEmail(email) || password.length < 8) {
    res.status(400).json({ error: 'Valid full name, email address, and password (minimum 8 characters) are required.' });
    return;
  }
  if (!acceptedTerms || !acceptedPrivacy) {
    res.status(400).json({ error: 'You must accept the Terms and Conditions and Privacy Policy to register.' });
    return;
  }
  if (accountType === 'business' && !businessName) {
    res.status(400).json({ error: 'Business name is required for business accounts.' });
    return;
  }

  const country = db.prepare('SELECT * FROM countries WHERE code = ? AND is_enabled = 1').get(countryCode) as Record<string, any> | undefined;
  if (!country) {
    res.status(400).json({ error: 'Selected country is not currently enabled on EARNSPHERE.' });
    return;
  }
  const currency = db.prepare('SELECT * FROM currencies WHERE code = ? AND is_enabled = 1').get(preferredCurrency) as Record<string, any> | undefined;
  if (!currency) {
    res.status(400).json({ error: 'Selected currency is not currently enabled.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email address already exists.' });
    return;
  }

  const now = new Date().toISOString();
  const userId = generateId('usr');
  const verifyToken = crypto.randomBytes(20).toString('hex');
  const ownRefCode = `ES${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  let referrerId: string | null = null;
  if (accountType === 'member' && referralCodeInput) {
    const refProfile = db.prepare(`
      SELECT p.user_id FROM profiles p
      JOIN user_roles r ON r.user_id = p.user_id
      WHERE p.referral_code = ? AND r.role = 'member'
    `).get(referralCodeInput) as { user_id: string } | undefined;
    if (refProfile) {
      referrerId = refProfile.user_id;
    }
  }

  runInTransaction(() => {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, email_verified, email_verify_token, status, created_at)
      VALUES (?, ?, ?, 0, ?, 'active', ?)
    `).run(userId, email, hashPassword(password), verifyToken, now);

    db.prepare(`
      INSERT INTO profiles (user_id, full_name, country_code, preferred_currency, bio, referral_code, referred_by_user_id, terms_accepted_at, privacy_accepted_at, updated_at)
      VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?)
    `).run(userId, fullName, countryCode, preferredCurrency, ownRefCode, referrerId, now, now, now);

    // Strictly enforce only 'member' or 'business' on self-registration
    db.prepare(`
      INSERT INTO user_roles (user_id, role, admin_permissions_json, assigned_by, assigned_at)
      VALUES (?, ?, '[]', 'self_register', ?)
    `).run(userId, accountType, now);

    db.prepare(`
      INSERT INTO wallets (id, user_id, currency_code, available_balance_minor, pending_balance_minor, total_earned_minor, total_withdrawn_minor, updated_at)
      VALUES (?, ?, ?, 0, 0, 0, 0, ?)
    `).run(generateId('wal'), userId, preferredCurrency, now);

    if (accountType === 'business') {
      db.prepare(`
        INSERT INTO businesses (id, owner_user_id, business_name, contact_person, business_email, country_code, website, description, verification_status, subscription_plan_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unverified', 'starter', ?, ?)
      `).run(generateId('biz'), userId, businessName, fullName, email, countryCode, businessWebsite, businessDescription, now, now);
    }

    if (referrerId) {
      db.prepare(`
        INSERT INTO referrals (id, referrer_user_id, referred_user_id, status, created_at)
        VALUES (?, ?, ?, 'registered', ?)
      `).run(generateId('ref'), referrerId, userId, now);
    }
  });

  createNotification(
    userId,
    'Welcome to EARNSPHERE',
    'Your account has been created. Please verify your email address to unlock full task and withdrawal features.',
    'account'
  );

  const verifyUrl = `/verify-email?token=${verifyToken}`;
  recordOutboxEmail(
    email,
    'Verify your EARNSPHERE email address',
    `Hello ${fullName},\n\nPlease verify your email address using token: ${verifyToken}\nLink: ${verifyUrl}`,
    verifyUrl
  );

  try {
    db.exec('PRAGMA wal_checkpoint(PASSIVE);');
  } catch {
    // non-fatal
  }

  const token = signSessionToken(userId, accountType);
  setSessionCookie(req, res, token);
  res.status(201).json({
    token,
    role: accountType,
    emailVerified: false,
    sandboxVerificationToken: process.env.SMTP_HOST ? undefined : verifyToken,
    message: process.env.SMTP_HOST
      ? 'Registration successful. Check your inbox for the verification email.'
      : 'Registration successful and saved permanently. Use the sandbox email verification token provided to complete verification.',
  });
});

authRouter.post('/login', rateLimit(20, 60_000), (req, res) => {
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!isValidEmail(email) || !password) {
    res.status(400).json({ error: 'Valid email and password are required.' });
    return;
  }

  const user = db.prepare(`
    SELECT u.*, r.role
    FROM users u
    JOIN user_roles r ON r.user_id = u.id
    WHERE u.email = ?
  `).get(email) as Record<string, any> | undefined;

  const existingOwner = db.prepare(`SELECT user_id FROM user_roles WHERE role = 'owner' LIMIT 1`).get();
  const designatedOwner = getDesignatedOwnerEmail();

  if (!user) {
    if (!existingOwner && designatedOwner && email === designatedOwner) {
      res.json({ needsOwnerSetup: true, email });
      return;
    }
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (!verifyPassword(password, String(user.password_hash))) {
    const nextCount = Number(user.failed_login_count || 0) + 1;
    const flag = nextCount >= 5 ? 1 : Number(user.suspicious_flag || 0);
    db.prepare(`
      UPDATE users SET failed_login_count = ?, suspicious_flag = ?, suspicious_notes = ? WHERE id = ?
    `).run(nextCount, flag, flag ? 'Multiple failed login attempts detected' : user.suspicious_notes || null, user.id);
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (user.status === 'suspended') {
    res.status(403).json({ error: user.suspension_reason || 'This account is suspended. Please contact EARNSPHERE support.' });
    return;
  }

  const now = new Date().toISOString();
  let effectiveRole = String(user.role);

  if (!existingOwner && designatedOwner && email === designatedOwner && effectiveRole !== 'owner') {
    runInTransaction(() => {
      db.prepare(`UPDATE users SET email_verified = 1 WHERE id = ?`).run(user.id);
      db.prepare(`
        UPDATE user_roles SET role = 'owner', admin_permissions_json = '["*"]', assigned_by = 'bootstrap', assigned_at = ?
        WHERE user_id = ?
      `).run(now, user.id);
    });
    effectiveRole = 'owner';
    logAudit(String(user.id), 'owner', 'OWNER_BOOTSTRAP_CLAIMED', 'user', String(user.id), { email, autoUpgraded: true }, req.ip || '');
  }

  db.prepare(`
    UPDATE users SET failed_login_count = 0, last_login_at = ?, last_login_ip = ? WHERE id = ?
  `).run(now, req.ip || '', user.id);

  try {
    db.exec('PRAGMA wal_checkpoint(PASSIVE);');
  } catch {
    // non-fatal
  }

  const token = signSessionToken(String(user.id), effectiveRole as 'member' | 'business' | 'admin' | 'owner');
  setSessionCookie(req, res, token);
  res.json({
    token,
    role: effectiveRole,
    emailVerified: Boolean(user.email_verified) || effectiveRole === 'owner',
  });
});

authRouter.post('/logout', (req, res) => {
  const header = req.headers.authorization;
  const bearerToken = header && header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : null;
  const cookieToken = parseSessionCookie(req);
  revokeSessionToken(bearerToken);
  revokeSessionToken(cookieToken);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

authRouter.post('/verify-email', rateLimit(15, 60_000), (req, res) => {
  const token = sanitizeText(req.body?.token, 120);
  if (!token) {
    res.status(400).json({ error: 'Verification token is required.' });
    return;
  }

  const user = db.prepare('SELECT id, email FROM users WHERE email_verify_token = ?').get(token) as { id: string; email: string } | undefined;
  if (!user) {
    res.status(400).json({ error: 'Invalid or expired verification token.' });
    return;
  }

  db.prepare(`UPDATE users SET email_verified = 1, email_verify_token = NULL WHERE id = ?`).run(user.id);
  createNotification(user.id, 'Email Verified', 'Your email address has been verified.', 'account');
  res.json({ ok: true, message: 'Email verified successfully.' });
});

authRouter.post('/resend-verification', requireAuth, rateLimit(5, 60_000), (req: AuthedRequest, res) => {
  const userId = req.authUser!.id;
  const user = db.prepare('SELECT email, email_verified FROM users WHERE id = ?').get(userId) as { email: string; email_verified: number };
  if (user.email_verified) {
    res.json({ ok: true, message: 'Email is already verified.' });
    return;
  }
  const verifyToken = crypto.randomBytes(20).toString('hex');
  db.prepare('UPDATE users SET email_verify_token = ? WHERE id = ?').run(verifyToken, userId);
  recordOutboxEmail(user.email, 'Verify your EARNSPHERE email', `Verification token: ${verifyToken}`, `/verify-email?token=${verifyToken}`);
  res.json({
    ok: true,
    sandboxVerificationToken: process.env.SMTP_HOST ? undefined : verifyToken,
    message: process.env.SMTP_HOST ? 'Verification email dispatched.' : 'Sandbox verification token generated.',
  });
});

authRouter.post('/request-password-reset', rateLimit(5, 60_000), (req, res) => {
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
  let sandboxResetToken: string | undefined;
  if (user) {
    const resetToken = crypto.randomBytes(20).toString('hex');
    const expiresAt = new Date(Date.now() + 3600_000).toISOString();
    db.prepare('UPDATE users SET reset_token = ?, reset_token_expires_at = ? WHERE id = ?').run(resetToken, expiresAt, user.id);
    recordOutboxEmail(email, 'EARNSPHERE Password Reset', `Reset token: ${resetToken}`, `/reset-password?token=${resetToken}`);
    if (!process.env.SMTP_HOST) sandboxResetToken = resetToken;
  }
  res.json({
    ok: true,
    sandboxResetToken,
    message: 'If an account matches that email, password reset instructions have been issued.',
  });
});

authRouter.post('/reset-password', rateLimit(10, 60_000), (req, res) => {
  const token = sanitizeText(req.body?.token, 120);
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!token || newPassword.length < 8) {
    res.status(400).json({ error: 'Valid reset token and new password (8+ characters) are required.' });
    return;
  }
  const user = db.prepare('SELECT id, reset_token_expires_at FROM users WHERE reset_token = ?').get(token) as
    | { id: string; reset_token_expires_at: string }
    | undefined;
  if (!user || !user.reset_token_expires_at || new Date(user.reset_token_expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Reset token is invalid or expired.' });
    return;
  }

  db.prepare(`
    UPDATE users SET password_hash = ?, reset_token = NULL, reset_token_expires_at = NULL, failed_login_count = 0 WHERE id = ?
  `).run(hashPassword(newPassword), user.id);
  db.prepare(`UPDATE user_sessions SET revoked = 1 WHERE user_id = ?`).run(user.id);
  res.json({ ok: true, message: 'Password updated successfully. You may now log in.' });
});

function buildMePayload(uid: string) {
  const user = db.prepare(`
    SELECT u.id, u.email, u.email_verified, u.status, u.created_at, u.last_login_at,
           p.full_name, p.country_code, p.preferred_currency, p.bio, p.referral_code, p.notification_prefs_json,
           r.role, r.admin_permissions_json
    FROM users u
    JOIN profiles p ON p.user_id = u.id
    JOIN user_roles r ON r.user_id = u.id
    WHERE u.id = ?
  `).get(uid) as Record<string, any> | undefined;

  if (!user) return null;

  const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(uid) as Record<string, any> | undefined;
  const business = user.role === 'business'
    ? db.prepare('SELECT * FROM businesses WHERE owner_user_id = ?').get(uid)
    : null;
  const unreadNotifications = db.prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0').get(uid) as { cnt: number };

  return {
    user: {
      id: user.id,
      email: user.email,
      emailVerified: Boolean(user.email_verified),
      status: user.status,
      role: user.role,
      adminPermissions: JSON.parse(String(user.admin_permissions_json || '[]')),
      fullName: user.full_name,
      countryCode: user.country_code,
      preferredCurrency: user.preferred_currency,
      bio: user.bio,
      referralCode: user.referral_code,
      notificationPrefs: JSON.parse(String(user.notification_prefs_json || '{}')),
      createdAt: user.created_at,
      lastLoginAt: user.last_login_at,
    },
    wallet,
    business,
    unreadNotifications: unreadNotifications.cnt,
  };
}

authRouter.get('/session', (req, res) => {
  const resolved = resolveRequestAuthUser(req);
  if (!resolved.authUser) {
    res.json({ authenticated: false });
    return;
  }
  const payload = buildMePayload(resolved.authUser.id);
  if (!payload) {
    res.json({ authenticated: false });
    return;
  }
  res.json({ authenticated: true, ...payload });
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  const payload = buildMePayload(req.authUser!.id);
  if (!payload) {
    res.status(401).json({ error: 'Account not found' });
    return;
  }
  res.json(payload);
});

authRouter.put('/profile', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const fullName = sanitizeText(req.body?.fullName, 120);
  const countryCode = sanitizeText(req.body?.countryCode, 5).toUpperCase();
  const preferredCurrency = sanitizeText(req.body?.preferredCurrency, 5).toUpperCase();
  const bio = sanitizeText(req.body?.bio, 500);
  const notificationPrefs = req.body?.notificationPrefs;

  if (!fullName) {
    res.status(400).json({ error: 'Full name is required.' });
    return;
  }

  const country = db.prepare('SELECT code FROM countries WHERE code = ? AND is_enabled = 1').get(countryCode);
  if (!country) {
    res.status(400).json({ error: 'Selected country is not enabled.' });
    return;
  }

  const currency = db.prepare('SELECT code FROM currencies WHERE code = ? AND is_enabled = 1').get(preferredCurrency);
  if (!currency) {
    res.status(400).json({ error: 'Selected currency is not enabled.' });
    return;
  }

  // Note: NEVER allow role changes here. Role lives exclusively in user_roles.
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE profiles
    SET full_name = ?, country_code = ?, preferred_currency = ?, bio = ?, notification_prefs_json = ?, updated_at = ?
    WHERE user_id = ?
  `).run(
    fullName,
    countryCode,
    preferredCurrency,
    bio,
    JSON.stringify(notificationPrefs && typeof notificationPrefs === 'object' ? notificationPrefs : { tasks: true, wallet: true, security: true }),
    now,
    uid
  );

  res.json({ ok: true });
});

authRouter.post('/change-password', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUser!.id;
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }

  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(uid) as { password_hash: string };
  if (!verifyPassword(currentPassword, user.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), uid);
  createNotification(uid, 'Password Changed', 'Your account password was updated.', 'security');
  res.json({ ok: true });
});
