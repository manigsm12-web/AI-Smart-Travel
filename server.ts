import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, {type Request, type Response, type NextFunction} from 'express';
import JSZip from 'jszip';
import {z} from 'zod';
import {
  createSession,
  deleteSession,
  getConfiguredAdminEmail,
  getDb,
  getEnvAdminEmail,
  getUserFromToken,
  hashPassword,
  hashVerificationCode,
  persistDb,
  sanitizeUser,
  verifyPassword,
  verifyVerificationCode,
  type UserRecord,
} from './server/db.ts';
import {generateAiText, getAiStatus, safeJsonParse} from './server/ai.ts';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3000);
app.use(express.json({limit: '2mb'}));

interface AuthedRequest extends Request {
  user?: UserRecord;
  sessionToken?: string;
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim() || undefined;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  const user = getUserFromToken(token);
  if (!user || !token) {
    res.status(401).json({error: 'Authentication required. Please sign in.'});
    return;
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  const user = getUserFromToken(token);
  if (user && token) {
    req.user = user;
    req.sessionToken = token;
  }
  next();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isGmailAddress(email: string): boolean {
  return /^[^@\s]+@gmail\.com$/i.test(email.trim());
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***@gmail.com';
  if (local.length <= 2) return `${local[0] ?? '*'}***@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

function isEmailDeliveryConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() || process.env.SENDGRID_API_KEY?.trim());
}

async function sendEmailNotification(args: {
  to: string;
  subject: string;
  html: string;
}): Promise<{sent: boolean; provider?: string}> {
  const fromEmail = process.env.EMAIL_FROM || 'noreply@example.com';
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const apiRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [args.to],
        subject: args.subject,
        html: args.html,
      }),
    });
    if (!apiRes.ok) {
      const errText = await apiRes.text().catch(() => '');
      throw new Error(`Resend API error: ${errText || apiRes.statusText}`);
    }
    return {sent: true, provider: 'Resend'};
  }

  const sendgridKey = process.env.SENDGRID_API_KEY?.trim();
  if (sendgridKey) {
    const apiRes = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sendgridKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{to: [{email: args.to}]}],
        from: {email: fromEmail},
        subject: args.subject,
        content: [{type: 'text/html', value: args.html}],
      }),
    });
    if (!apiRes.ok) {
      const errText = await apiRes.text().catch(() => '');
      throw new Error(`SendGrid API error: ${errText || apiRes.statusText}`);
    }
    return {sent: true, provider: 'SendGrid'};
  }

  return {sent: false};
}

async function issueVerificationCode(
  user: UserRecord,
  purpose: 'user-verify' | 'admin-verify',
): Promise<{
  emailDeliveryConfigured: boolean;
  message: string;
  verificationCodePreview?: string;
}> {
  const db = getDb();
  const code = String(crypto.randomInt(100000, 999999));
  db.emailVerifications = db.emailVerifications.filter(
    (v) => !(v.userId === user.id && v.purpose === purpose),
  );
  db.emailVerifications.push({
    id: crypto.randomUUID(),
    userId: user.id,
    email: user.email,
    codeHash: hashVerificationCode(code),
    purpose,
    attempts: 0,
    expiresAt: new Date(Date.now() + 1000 * 60 * 15).toISOString(),
    createdAt: new Date().toISOString(),
  });
  persistDb();

  const label = purpose === 'admin-verify' ? 'Admin Gmail' : 'Email';
  try {
    const sent = await sendEmailNotification({
      to: user.email,
      subject: `AI Smart Travel — Your ${label} Verification Code`,
      html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0F172A; max-width: 480px; margin: 0 auto;">
        <h2 style="margin-bottom: 8px;">Verify your ${escapeHtml(label)}</h2>
        <p style="color: #475569;">Use this 6-digit verification code in AI Smart Travel. It expires in 15 minutes.</p>
        <p style="font-family: monospace; font-size: 28px; letter-spacing: 6px; font-weight: 700; background: #F1F5F9; padding: 14px 18px; border-radius: 8px; text-align: center;">${escapeHtml(code)}</p>
        <p style="font-size: 12px; color: #64748B;">If you did not request this code, you can ignore this email.</p>
      </div>`,
    });
    if (sent.sent) {
      return {
        emailDeliveryConfigured: true,
        message: `Verification code sent to ${user.email} via ${sent.provider}. Enter the 6-digit code to finish.`,
      };
    }
  } catch (err) {
    console.error('Verification email send failed:', err);
  }

  return {
    emailDeliveryConfigured: false,
    message: `Email delivery is not configured in this preview (add RESEND_API_KEY or SENDGRID_API_KEY to send live emails). Use this one-time code to verify ${user.email}:`,
    verificationCodePreview: code,
  };
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  const user = getUserFromToken(token);
  if (!user || !token) {
    res.status(401).json({error: 'Admin sign-in required.'});
    return;
  }
  const configuredAdmin = getConfiguredAdminEmail();
  if (
    !configuredAdmin ||
    user.role !== 'admin' ||
    !user.emailVerified ||
    user.email.toLowerCase() !== configuredAdmin
  ) {
    res.status(403).json({error: 'Access denied. Only the verified Admin Gmail account can access this section.'});
    return;
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

// ---------------------------------------------------------------------------
// Health & AI Provider Status
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({status: 'ok'});
});

app.get('/api/ai/status', (_req, res) => {
  res.json(getAiStatus());
});

// ---------------------------------------------------------------------------
// Authentication & Profile
// ---------------------------------------------------------------------------
const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(128),
});

app.post('/api/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please enter a valid name, email, and password (min 6 characters).'});
    return;
  }
  const db = getDb();
  const normalizedEmail = parsed.data.email.toLowerCase();
  const envAdmin = getEnvAdminEmail();
  if (envAdmin && normalizedEmail === envAdmin) {
    res.status(403).json({
      error: 'This Gmail address is reserved for the Admin. Please switch to the Admin Login tab to verify and set up access.',
    });
    return;
  }
  if (db.users.some((u) => u.email === normalizedEmail)) {
    res.status(409).json({error: 'An account with this email already exists.'});
    return;
  }
  const {hash, salt} = hashPassword(parsed.data.password);
  const user: UserRecord = {
    id: crypto.randomUUID(),
    name: parsed.data.name,
    email: normalizedEmail,
    passwordHash: hash,
    passwordSalt: salt,
    role: 'user',
    emailVerified: false,
    preferences: {
      homeCurrency: 'USD',
      transportPreference: 'Flight + Rail',
      accommodationPreference: 'Boutique Hotel',
      foodPreference: 'Local & Vegetarian Options',
      travelStyle: 'Balanced',
    },
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  persistDb();
  const session = createSession(user.id);
  const verification = await issueVerificationCode(user, 'user-verify');
  res.status(201).json({token: session.token, user: sanitizeUser(user), verification});
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please provide a valid email and password.'});
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.email === parsed.data.email.toLowerCase());
  if (!user || !verifyPassword(parsed.data.password, user.passwordSalt, user.passwordHash)) {
    res.status(401).json({error: 'Incorrect email or password.'});
    return;
  }
  const session = createSession(user.id);
  res.json({token: session.token, user: sanitizeUser(user)});
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.sessionToken) deleteSession(req.sessionToken);
  res.json({ok: true});
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({user: sanitizeUser(req.user!)});
});

app.post('/api/auth/forgot-password', (req, res) => {
  const parsed = z.object({email: z.string().trim().email()}).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please enter a valid email address.'});
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.email === parsed.data.email.toLowerCase());
  if (!user) {
    res.json({
      message: 'If an account exists for that email, a password reset code has been prepared.',
    });
    return;
  }
  const resetCode = crypto.randomBytes(4).toString('hex').toUpperCase();
  db.resetTokens = db.resetTokens.filter((t) => t.userId !== user.id);
  db.resetTokens.push({
    token: resetCode,
    userId: user.id,
    expiresAt: new Date(Date.now() + 1000 * 60 * 30).toISOString(),
  });
  persistDb();
  res.json({
    message: 'Reset code generated (expires in 30 minutes). Email delivery requires RESEND_API_KEY or SENDGRID_API_KEY.',
    resetCodePreview: process.env.RESEND_API_KEY || process.env.SENDGRID_API_KEY ? undefined : resetCode,
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const parsed = z
    .object({
      email: z.string().trim().email(),
      code: z.string().trim().min(4),
      newPassword: z.string().min(6).max(128),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please fill in email, reset code, and a new password (min 6 chars).'});
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.email === parsed.data.email.toLowerCase());
  if (!user) {
    res.status(400).json({error: 'Invalid email or reset code.'});
    return;
  }
  const entry = db.resetTokens.find(
    (t) =>
      t.userId === user.id &&
      t.token === parsed.data.code.toUpperCase() &&
      new Date(t.expiresAt).getTime() > Date.now(),
  );
  if (!entry) {
    res.status(400).json({error: 'Invalid or expired reset code.'});
    return;
  }
  const {hash, salt} = hashPassword(parsed.data.newPassword);
  user.passwordHash = hash;
  user.passwordSalt = salt;
  db.resetTokens = db.resetTokens.filter((t) => t.userId !== user.id);
  persistDb();
  res.json({message: 'Password updated. You can now sign in.'});
});

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  preferences: z
    .object({
      homeCurrency: z.string().trim().min(3).max(5),
      transportPreference: z.string().trim().max(80),
      accommodationPreference: z.string().trim().max(80),
      foodPreference: z.string().trim().max(100),
      travelStyle: z.string().trim().max(80),
    })
    .optional(),
});

app.put('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Invalid profile details.'});
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.user!.id);
  if (!user) {
    res.status(404).json({error: 'User not found.'});
    return;
  }
  if (parsed.data.name) user.name = parsed.data.name;
  if (parsed.data.preferences) user.preferences = parsed.data.preferences;
  persistDb();
  res.json({user: sanitizeUser(user)});
});

// ---------------------------------------------------------------------------
// Email Verification & Admin Gmail Access
// ---------------------------------------------------------------------------
app.post('/api/auth/send-verification', optionalAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({email: z.string().trim().email().optional()}).safeParse(req.body ?? {});
  const targetEmail = (req.user?.email || parsed.data?.email || '').toLowerCase();
  if (!targetEmail) {
    res.status(400).json({error: 'Please enter your email address.'});
    return;
  }
  const user = getDb().users.find((u) => u.email === targetEmail);
  if (!user) {
    res.json({
      emailDeliveryConfigured: isEmailDeliveryConfigured(),
      message: 'If an account exists for that email, a verification code has been prepared.',
    });
    return;
  }
  if (user.emailVerified) {
    res.json({alreadyVerified: true, message: 'This email is already verified.'});
    return;
  }
  const verification = await issueVerificationCode(user, 'user-verify');
  res.json(verification);
});

app.post('/api/auth/verify-email', (req, res) => {
  const parsed = z
    .object({
      email: z.string().trim().email(),
      code: z.string().trim().min(6).max(6),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please enter a valid email and 6-digit verification code.'});
    return;
  }
  const db = getDb();
  const normalizedEmail = parsed.data.email.toLowerCase();
  const user = db.users.find((u) => u.email === normalizedEmail);
  if (!user) {
    res.status(400).json({error: 'Invalid verification code or email.'});
    return;
  }
  const entry = db.emailVerifications.find(
    (v) => v.userId === user.id && v.email === normalizedEmail && v.purpose === 'user-verify',
  );
  if (!entry || new Date(entry.expiresAt).getTime() <= Date.now()) {
    res.status(400).json({error: 'Verification code is expired or missing. Request a new code.'});
    return;
  }
  if (entry.attempts >= 5) {
    res.status(429).json({error: 'Too many invalid attempts. Please request a new code.'});
    return;
  }
  if (!verifyVerificationCode(parsed.data.code, entry.codeHash)) {
    entry.attempts += 1;
    persistDb();
    res.status(400).json({error: 'Incorrect verification code. Please check and try again.'});
    return;
  }
  user.emailVerified = true;
  db.emailVerifications = db.emailVerifications.filter((v) => v.id !== entry.id);
  persistDb();
  res.json({user: sanitizeUser(user), message: 'Email verified successfully.'});
});

app.get('/api/auth/admin/status', (_req, res) => {
  const envEmail = getEnvAdminEmail();
  const db = getDb();
  const configuredEmail = getConfiguredAdminEmail();
  const hasAdminAccount = Boolean(
    configuredEmail &&
      db.users.some((u) => u.email === configuredEmail && u.role === 'admin' && u.emailVerified),
  );
  res.json({
    configured: Boolean(configuredEmail),
    hasAdminAccount,
    source: envEmail ? 'env' : db.adminConfig.adminEmail ? 'claimed' : 'unconfigured',
    emailDeliveryConfigured: isEmailDeliveryConfigured(),
    adminHint: configuredEmail ? maskEmail(configuredEmail) : null,
  });
});

const adminSetupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
});

app.post('/api/auth/admin/setup', async (req, res) => {
  const parsed = adminSetupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Enter your name, Gmail address, and a password (min 8 characters).'});
    return;
  }
  const normalizedEmail = parsed.data.email.toLowerCase();
  if (!isGmailAddress(normalizedEmail)) {
    res.status(400).json({error: 'Only a valid @gmail.com address can be registered as Admin.'});
    return;
  }
  const db = getDb();
  const envEmail = getEnvAdminEmail();
  const claimedEmail = db.adminConfig.adminEmail?.trim().toLowerCase() || '';

  if (envEmail && normalizedEmail !== envEmail) {
    res.status(403).json({
      error: 'Admin access is locked to the configured ADMIN_EMAIL Gmail address.',
    });
    return;
  }
  if (!envEmail && claimedEmail && claimedEmail !== normalizedEmail) {
    res.status(403).json({
      error: 'An Admin Gmail address has already been claimed. Use Admin Login with that verified Gmail.',
    });
    return;
  }
  const existingAdmin = db.users.find(
    (u) => u.email === normalizedEmail && u.role === 'admin' && u.emailVerified,
  );
  if (existingAdmin) {
    res.status(409).json({error: 'Admin Gmail is already verified. Please sign in with your password.'});
    return;
  }

  const {hash, salt} = hashPassword(parsed.data.password);
  let user = db.users.find((u) => u.email === normalizedEmail);
  if (user) {
    user.name = parsed.data.name;
    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.role = 'admin';
    user.emailVerified = false;
  } else {
    user = {
      id: crypto.randomUUID(),
      name: parsed.data.name,
      email: normalizedEmail,
      passwordHash: hash,
      passwordSalt: salt,
      role: 'admin',
      emailVerified: false,
      preferences: {
        homeCurrency: 'USD',
        transportPreference: 'Flight + Rail',
        accommodationPreference: 'Boutique Hotel',
        foodPreference: 'Local & Vegetarian Options',
        travelStyle: 'Balanced',
      },
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
  }
  persistDb();

  const verification = await issueVerificationCode(user, 'admin-verify');
  res.json({
    requiresVerification: true,
    email: user.email,
    ...verification,
  });
});

app.post('/api/auth/admin/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please enter your Admin Gmail and password.'});
    return;
  }
  const normalizedEmail = parsed.data.email.toLowerCase();
  if (!isGmailAddress(normalizedEmail)) {
    res.status(403).json({error: 'Only a verified @gmail.com address can access Admin.'});
    return;
  }
  const configuredAdmin = getConfiguredAdminEmail();
  if (!configuredAdmin) {
    res.status(400).json({error: 'Admin Gmail has not been configured yet. Complete Admin Setup first.'});
    return;
  }
  if (normalizedEmail !== configuredAdmin) {
    res.status(403).json({error: 'Access denied. Only the configured Admin Gmail account is permitted.'});
    return;
  }

  const db = getDb();
  const user = db.users.find((u) => u.email === normalizedEmail);
  if (!user || !verifyPassword(parsed.data.password, user.passwordSalt, user.passwordHash)) {
    res.status(401).json({error: 'Incorrect Admin Gmail or password.'});
    return;
  }
  if (user.role !== 'admin') {
    user.role = 'admin';
    persistDb();
  }

  // Always verify Admin Gmail via 6-digit code before granting an Admin session
  const verification = await issueVerificationCode(user, 'admin-verify');
  res.json({
    requiresVerification: true,
    email: user.email,
    ...verification,
  });
});

app.post('/api/auth/admin/verify', (req, res) => {
  const parsed = z
    .object({
      email: z.string().trim().email(),
      code: z.string().trim().min(6).max(6),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please enter your Admin Gmail and 6-digit verification code.'});
    return;
  }
  const normalizedEmail = parsed.data.email.toLowerCase();
  if (!isGmailAddress(normalizedEmail)) {
    res.status(403).json({error: 'Only a valid @gmail.com address can be verified for Admin access.'});
    return;
  }
  const db = getDb();
  const envEmail = getEnvAdminEmail();
  const claimedEmail = db.adminConfig.adminEmail?.trim().toLowerCase() || '';
  if (envEmail && normalizedEmail !== envEmail) {
    res.status(403).json({error: 'Only the configured ADMIN_EMAIL Gmail address is permitted.'});
    return;
  }
  if (!envEmail && claimedEmail && claimedEmail !== normalizedEmail) {
    res.status(403).json({error: 'Admin access is already locked to a different Gmail address.'});
    return;
  }

  const user = db.users.find((u) => u.email === normalizedEmail);
  if (!user) {
    res.status(400).json({error: 'Admin account not found. Please complete setup first.'});
    return;
  }
  const entry = db.emailVerifications.find(
    (v) => v.userId === user.id && v.email === normalizedEmail && v.purpose === 'admin-verify',
  );
  if (!entry || new Date(entry.expiresAt).getTime() <= Date.now()) {
    res.status(400).json({error: 'Verification code expired or missing. Please request a new code.'});
    return;
  }
  if (entry.attempts >= 5) {
    res.status(429).json({error: 'Too many invalid attempts. Please sign in again to get a new code.'});
    return;
  }
  if (!verifyVerificationCode(parsed.data.code, entry.codeHash)) {
    entry.attempts += 1;
    persistDb();
    res.status(400).json({error: 'Incorrect 6-digit verification code.'});
    return;
  }

  user.role = 'admin';
  user.emailVerified = true;
  if (!envEmail && !db.adminConfig.adminEmail) {
    db.adminConfig = {
      adminEmail: normalizedEmail,
      claimedAt: new Date().toISOString(),
    };
  }
  db.emailVerifications = db.emailVerifications.filter((v) => v.id !== entry.id);
  persistDb();

  const session = createSession(user.id);
  res.json({token: session.token, user: sanitizeUser(user)});
});

// ---------------------------------------------------------------------------
// Protected Admin Console Routes (Verified Admin Gmail Only)
// ---------------------------------------------------------------------------
app.get('/api/admin/overview', requireAdmin, (_req: AuthedRequest, res) => {
  const db = getDb();
  const now = Date.now();
  const userMap = new Map(db.users.map((u) => [u.id, u]));
  const tripCountByUser = new Map<string, number>();
  for (const trip of db.savedTrips) {
    tripCountByUser.set(trip.userId, (tripCountByUser.get(trip.userId) ?? 0) + 1);
  }
  const activeSessions = db.sessions.filter((s) => new Date(s.expiresAt).getTime() > now).length;
  const envEmail = getEnvAdminEmail();

  res.json({
    metrics: {
      totalUsers: db.users.length,
      verifiedUsers: db.users.filter((u) => u.emailVerified).length,
      totalTrips: db.savedTrips.length,
      totalBudgets: db.savedBudgets.length,
      activeSessions,
    },
    adminEmail: getConfiguredAdminEmail(),
    adminSource: envEmail ? 'env' : 'claimed',
    emailDeliveryConfigured: isEmailDeliveryConfigured(),
    users: db.users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role === 'admin' ? 'admin' : 'user',
      emailVerified: Boolean(u.emailVerified),
      tripCount: tripCountByUser.get(u.id) ?? 0,
      createdAt: u.createdAt,
    })),
    trips: db.savedTrips.map((t) => {
      const owner = userMap.get(t.userId);
      return {
        id: t.id,
        title: t.title,
        ownerEmail: owner?.email ?? 'Unknown',
        ownerName: owner?.name ?? 'Unknown',
        origin: t.origin,
        destination: t.destination,
        departureDate: t.departureDate,
        returnDate: t.returnDate,
        budget: t.budget,
        currency: t.currency,
        category: t.category,
        createdAt: t.createdAt,
      };
    }),
  });
});

app.patch('/api/admin/users/:id/verify', requireAdmin, (req: AuthedRequest, res) => {
  const parsed = z.object({verified: z.boolean()}).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Invalid verification state.'});
    return;
  }
  const db = getDb();
  const target = db.users.find((u) => u.id === req.params.id);
  if (!target) {
    res.status(404).json({error: 'User not found.'});
    return;
  }
  if (target.id === req.user!.id && !parsed.data.verified) {
    res.status(400).json({error: 'You cannot unverify your active Admin Gmail account.'});
    return;
  }
  target.emailVerified = parsed.data.verified;
  persistDb();
  res.json({user: sanitizeUser(target)});
});

app.delete('/api/admin/users/:id', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const target = db.users.find((u) => u.id === req.params.id);
  if (!target) {
    res.status(404).json({error: 'User not found.'});
    return;
  }
  if (target.id === req.user!.id || target.role === 'admin') {
    res.status(400).json({error: 'The active Admin account cannot be deleted from this console.'});
    return;
  }
  db.users = db.users.filter((u) => u.id !== target.id);
  db.sessions = db.sessions.filter((s) => s.userId !== target.id);
  db.savedDestinations = db.savedDestinations.filter((d) => d.userId !== target.id);
  db.savedTrips = db.savedTrips.filter((t) => t.userId !== target.id);
  db.savedBudgets = db.savedBudgets.filter((b) => b.userId !== target.id);
  db.groupSheets = db.groupSheets.filter((g) => g.userId !== target.id);
  db.calendarActivities = db.calendarActivities.filter((c) => c.userId !== target.id);
  db.chatHistory = db.chatHistory.filter((c) => c.userId !== target.id);
  db.emailVerifications = db.emailVerifications.filter((v) => v.userId !== target.id);
  persistDb();
  res.json({ok: true});
});

app.delete('/api/admin/trips/:id', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const prevLen = db.savedTrips.length;
  db.savedTrips = db.savedTrips.filter((t) => t.id !== req.params.id);
  if (db.savedTrips.length === prevLen) {
    res.status(404).json({error: 'Trip not found.'});
    return;
  }
  persistDb();
  res.json({ok: true});
});

const EXPORT_EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.gmp_cache',
  'data',
  '.aistudio',
  '.vite',
  '.cache',
]);

function shouldIncludeExportFile(fileName: string): boolean {
  if (fileName === '.env.example') return true;
  if (fileName === '.env' || fileName.startsWith('.env.')) return false;
  if (fileName.endsWith('.log') || fileName.endsWith('.tmp') || fileName.endsWith('.zip')) return false;
  return true;
}

function addDirectoryToZip(zip: JSZip, rootDir: string, currentDir: string): void {
  const entries = fs.readdirSync(currentDir, {withFileTypes: true});
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const fullPath = path.resolve(currentDir, entry.name);
    if (!fullPath.startsWith(rootDir + path.sep)) continue;
    const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (EXPORT_EXCLUDED_DIRS.has(entry.name)) continue;
      addDirectoryToZip(zip, rootDir, fullPath);
    } else if (entry.isFile() && shouldIncludeExportFile(entry.name)) {
      zip.file(relPath, fs.readFileSync(fullPath));
    }
  }
}

app.get('/api/admin/export-source', requireAdmin, async (_req: AuthedRequest, res) => {
  try {
    const rootDir = path.resolve(process.cwd());
    const zip = new JSZip();
    addDirectoryToZip(zip, rootDir, rootDir);
    const buffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: {level: 6},
    });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="ai-smart-travel-source.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  } catch (err) {
    console.error('Source export failed:', err);
    res.status(500).json({error: 'Unable to create project ZIP archive right now.'});
  }
});

// ---------------------------------------------------------------------------
// Saved Destinations, Trips, Budgets, Group Splits, Calendar
// ---------------------------------------------------------------------------
app.get('/api/saved-destinations', requireAuth, (req: AuthedRequest, res) => {
  const items = getDb().savedDestinations.filter((d) => d.userId === req.user!.id);
  res.json({destinations: items});
});

app.post('/api/saved-destinations', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(120),
      country: z.string().trim().max(80).default(''),
      notes: z.string().trim().max(500).default(''),
      category: z.string().trim().max(40).default('Solo'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Invalid destination details.'});
    return;
  }
  const db = getDb();
  const item = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    ...parsed.data,
    createdAt: new Date().toISOString(),
  };
  db.savedDestinations.unshift(item);
  persistDb();
  res.status(201).json({destination: item});
});

app.delete('/api/saved-destinations/:id', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  db.savedDestinations = db.savedDestinations.filter(
    (d) => !(d.id === req.params.id && d.userId === req.user!.id),
  );
  persistDb();
  res.json({ok: true});
});

app.get('/api/trips', requireAuth, (req: AuthedRequest, res) => {
  const trips = getDb().savedTrips.filter((t) => t.userId === req.user!.id);
  res.json({trips});
});

app.post('/api/trips', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      title: z.string().trim().min(1).max(120),
      origin: z.string().trim().max(100),
      destination: z.string().trim().min(1).max(100),
      departureDate: z.string().trim().max(30),
      returnDate: z.string().trim().max(30),
      travellers: z.number().int().min(1).max(50),
      days: z.number().int().min(1).max(60),
      budget: z.number().min(0),
      currency: z.string().trim().min(3).max(5),
      category: z.string().trim().max(40),
      transport: z.string().trim().max(80),
      accommodation: z.string().trim().max(80),
      food: z.string().trim().max(80),
      status: z.enum(['planned', 'completed']).default('planned'),
      itinerary: z.unknown().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Invalid trip data.'});
    return;
  }
  const db = getDb();
  const trip = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    ...parsed.data,
    createdAt: new Date().toISOString(),
  };
  db.savedTrips.unshift(trip);
  persistDb();
  res.status(201).json({trip});
});

app.delete('/api/trips/:id', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  db.savedTrips = db.savedTrips.filter(
    (t) => !(t.id === req.params.id && t.userId === req.user!.id),
  );
  persistDb();
  res.json({ok: true});
});

app.get('/api/budgets', requireAuth, (req: AuthedRequest, res) => {
  const budgets = getDb().savedBudgets.filter((b) => b.userId === req.user!.id);
  res.json({budgets});
});

app.post('/api/budgets', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      title: z.string().trim().min(1).max(120),
      destination: z.string().trim().max(100),
      currency: z.string().trim().min(3).max(5),
      travellers: z.number().int().min(1).max(100),
      days: z.number().int().min(1).max(90),
      availableBudget: z.number().min(0),
      categories: z.record(z.string(), z.number().min(0)),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Invalid budget data.'});
    return;
  }
  const db = getDb();
  const budget = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    ...parsed.data,
    createdAt: new Date().toISOString(),
  };
  db.savedBudgets.unshift(budget);
  persistDb();
  res.status(201).json({budget});
});

app.delete('/api/budgets/:id', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  db.savedBudgets = db.savedBudgets.filter(
    (b) => !(b.id === req.params.id && b.userId === req.user!.id),
  );
  persistDb();
  res.json({ok: true});
});

app.get('/api/groups', requireAuth, (req: AuthedRequest, res) => {
  const groups = getDb().groupSheets.filter((g) => g.userId === req.user!.id);
  res.json({groups});
});

app.post('/api/groups', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      title: z.string().trim().min(1).max(120),
      currency: z.string().trim().min(3).max(5),
      tripType: z.string().trim().max(40),
      members: z.array(z.string().trim().min(1).max(60)).min(1),
      expenses: z.array(
        z.object({
          id: z.string(),
          description: z.string().trim().min(1).max(160),
          amount: z.number().positive(),
          category: z.string().max(60),
          paidBy: z.string().max(60),
          participants: z.array(z.string().max(60)).min(1),
          splitType: z.enum(['equal', 'exact', 'percentage']),
          customShares: z.record(z.string(), z.number().min(0)),
          date: z.string().max(30),
        }),
      ),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Invalid group expense data.'});
    return;
  }
  const db = getDb();
  const group = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  };
  db.groupSheets.unshift(group);
  persistDb();
  res.status(201).json({group});
});

app.get('/api/calendar', requireAuth, (req: AuthedRequest, res) => {
  const events = getDb().calendarActivities.filter((e) => e.userId === req.user!.id);
  res.json({events});
});

app.post('/api/calendar', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      title: z.string().trim().min(1).max(140),
      date: z.string().trim().min(8).max(30),
      endDate: z.string().trim().max(30).optional(),
      startTime: z.string().trim().max(15).optional(),
      type: z.enum(['activity', 'check-in', 'check-out', 'reminder', 'transit']),
      location: z.string().trim().max(140).optional(),
      notes: z.string().trim().max(400).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Invalid calendar activity.'});
    return;
  }
  const db = getDb();
  const event = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    ...parsed.data,
  };
  db.calendarActivities.push(event);
  persistDb();
  res.status(201).json({event});
});

app.delete('/api/calendar/:id', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  db.calendarActivities = db.calendarActivities.filter(
    (e) => !(e.id === req.params.id && e.userId === req.user!.id),
  );
  persistDb();
  res.json({ok: true});
});

app.get('/api/chat/history', requireAuth, (req: AuthedRequest, res) => {
  const messages = getDb().chatHistory.filter((m) => m.userId === req.user!.id);
  res.json({messages});
});

app.delete('/api/chat/history', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  db.chatHistory = db.chatHistory.filter((m) => m.userId !== req.user!.id);
  persistDb();
  res.json({ok: true});
});

// ---------------------------------------------------------------------------
// AI Recommendation Engine, Itinerary Generator & Chatbot
// ---------------------------------------------------------------------------
const recommendSchema = z.object({
  origin: z.string().trim().max(100).default(''),
  destination: z.string().trim().max(100).default(''),
  departureDate: z.string().trim().max(30).default(''),
  returnDate: z.string().trim().max(30).default(''),
  travellers: z.number().int().min(1).max(30).default(2),
  days: z.number().int().min(1).max(30).default(5),
  budget: z.number().positive().default(2000),
  currency: z.string().trim().min(3).max(5).default('USD'),
  category: z.enum(['Solo', 'Couple', 'Family', 'Friends', 'Business']).default('Couple'),
  transport: z.string().trim().max(80).default('Flight'),
  accommodation: z.string().trim().max(80).default('Boutique Hotel'),
  food: z.string().trim().max(80).default('Local Cuisine'),
  preferredProvider: z.enum(['gemini', 'ollama']).optional(),
});

app.post('/api/ai/recommend', async (req, res) => {
  const parsed = recommendSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please check your trip planning inputs.'});
    return;
  }
  const input = parsed.data;
  const hasSpecificDestination = Boolean(input.destination.trim());
  const routeLabel = input.origin.trim()
    ? `${input.origin.trim()} to ${input.destination.trim()}`
    : `the approach corridor into ${input.destination.trim()}`;

  const prompt = hasSpecificDestination
    ? `Provide detailed, destination-locked travel information ONLY for the exact destination "${input.destination.trim()}" and the places BETWEEN "${input.origin.trim() || 'the starting point'}" and "${input.destination.trim()}".
- Starting location: ${input.origin.trim() || 'Not specified'}
- Selected destination (EXACT, ONLY THIS ONE): ${input.destination.trim()}
- Dates: ${input.departureDate || 'Flexible'} to ${input.returnDate || 'Flexible'} (${input.days} days)
- Travellers: ${input.travellers} (${input.category} traveller)
- Total available budget: ${input.budget} ${input.currency}
- Transportation preference: ${input.transport}
- Accommodation preference: ${input.accommodation}
- Food preference: ${input.food}

STRICT SCOPE RULES (CRITICAL):
1. Return EXACTLY 1 object in "recommendations" — strictly for "${input.destination.trim()}" ONLY. Do NOT suggest, list, or pitch any other cities or alternative destinations.
2. Always return an EMPTY array [] for "alternativesIfOverBudget". If ${input.budget} ${input.currency} is tight for "${input.destination.trim()}", explain practical cost-saving adjustments inside "${input.destination.trim()}" itself (season, stay area, transit pass, food style) in "budgetAssessment" — never name alternative destinations.
3. Populate "routeCorridorSummary" and 4 to 6 real, specific stops in "routeBetweenPlaces" strictly along the corridor for ${routeLabel} (actual en-route towns, scenic viewpoints, heritage stops, highway/rail junctions, or transit gateways between origin and destination). If the trip is a long-haul flight or no origin is provided, list the real key gateway/corridor stops along the arrival path into "${input.destination.trim()}".
4. Never claim live room availability, real-time flight prices, or live review ratings. Label all costs clearly as planning estimates.
5. Tailor all details specifically for ${input.category} travellers.

Return strict JSON matching the requested schema.`
    : `Plan intelligent travel recommendations for this open trip request:
- Starting location: ${input.origin || 'Not specified'}
- Preferred destination: Open to best AI recommendations
- Dates: ${input.departureDate || 'Flexible'} to ${input.returnDate || 'Flexible'} (${input.days} days)
- Travellers: ${input.travellers} (${input.category} traveller)
- Total available budget: ${input.budget} ${input.currency}
- Transportation preference: ${input.transport}
- Accommodation preference: ${input.accommodation}
- Food preference: ${input.food}

IMPORTANT HONESTY RULES:
1. Never claim live room availability, real-time flight prices, or live review ratings. Label all costs clearly as planning estimates.
2. Tailor suggestions specifically for ${input.category} travellers.
3. If ${input.budget} ${input.currency} is tight, set budgetSufficient=false and recommend practical, lower-cost alternative destinations or cost-saving adjustments.
4. Leave "routeCorridorSummary" as "" and "routeBetweenPlaces" as [] since no specific destination was chosen.

Return strict JSON matching the requested schema.`;

  const schema = {
    type: 'object',
    properties: {
      budgetSufficient: {type: 'boolean'},
      budgetAssessment: {type: 'string'},
      routeCorridorSummary: {type: 'string'},
      routeBetweenPlaces: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: {type: 'string'},
            approxSegment: {type: 'string'},
            stopType: {type: 'string'},
            whyVisit: {type: 'string'},
            recommendedTime: {type: 'string'},
          },
          required: ['name', 'approxSegment', 'stopType', 'whyVisit', 'recommendedTime'],
        },
      },
      recommendations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            destination: {type: 'string'},
            country: {type: 'string'},
            tagline: {type: 'string'},
            description: {type: 'string'},
            whyRecommended: {type: 'string'},
            estimatedTotalCost: {type: 'number'},
            estimatedPerPerson: {type: 'number'},
            bestSeason: {type: 'string'},
            recommendationScore: {type: 'integer'},
            attractions: {type: 'array', items: {type: 'string'}},
            restaurants: {type: 'array', items: {type: 'string'}},
            activities: {type: 'array', items: {type: 'string'}},
            advantages: {type: 'array', items: {type: 'string'}},
            disadvantages: {type: 'array', items: {type: 'string'}},
            suggestedBudgetSplit: {
              type: 'object',
              properties: {
                transportation: {type: 'number'},
                accommodation: {type: 'number'},
                food: {type: 'number'},
                shopping: {type: 'number'},
                attractions: {type: 'number'},
                activities: {type: 'number'},
                emergency: {type: 'number'},
                other: {type: 'number'},
              },
              required: [
                'transportation',
                'accommodation',
                'food',
                'shopping',
                'attractions',
                'activities',
                'emergency',
                'other',
              ],
            },
          },
          required: [
            'destination',
            'country',
            'tagline',
            'description',
            'whyRecommended',
            'estimatedTotalCost',
            'estimatedPerPerson',
            'bestSeason',
            'recommendationScore',
            'attractions',
            'restaurants',
            'activities',
            'advantages',
            'disadvantages',
            'suggestedBudgetSplit',
          ],
        },
      },
      alternativesIfOverBudget: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            destination: {type: 'string'},
            estimatedTotalCost: {type: 'number'},
            reason: {type: 'string'},
          },
          required: ['destination', 'estimatedTotalCost', 'reason'],
        },
      },
    },
    required: [
      'budgetSufficient',
      'budgetAssessment',
      'routeCorridorSummary',
      'routeBetweenPlaces',
      'recommendations',
      'alternativesIfOverBudget',
    ],
  };

  try {
    const result = await generateAiText({
      prompt,
      systemInstruction: hasSpecificDestination
        ? `You are AI Smart Travel, a precise travel route specialist. The user already selected "${input.destination.trim()}". Return strict JSON with EXACTLY 1 recommendation ONLY for "${input.destination.trim()}" (never suggest other destinations), an EMPTY alternativesIfOverBudget array [], and real en-route stops between "${input.origin.trim() || 'the starting point'}" and "${input.destination.trim()}" inside routeBetweenPlaces. Express all monetary values as plain numbers in the user currency.`
        : 'You are AI Smart Travel, an expert global travel architect. Return realistic, well-structured JSON with 3 destination recommendations tailored to the traveller. Express all monetary values as plain numbers in the user currency.',
      thinkingLevel: 'high',
      preferredProvider: input.preferredProvider,
      responseSchema: schema,
      jsonMode: true,
    });
    const rawPayload = safeJsonParse<Record<string, unknown>>(result.text);
    const recs = Array.isArray(rawPayload.recommendations) ? rawPayload.recommendations : [];
    const payload: Record<string, unknown> = {
      ...rawPayload,
      isFocusedDestination: hasSpecificDestination,
      recommendations: hasSpecificDestination ? recs.slice(0, 1) : recs,
      alternativesIfOverBudget: hasSpecificDestination
        ? []
        : Array.isArray(rawPayload.alternativesIfOverBudget)
          ? rawPayload.alternativesIfOverBudget
          : [],
      routeBetweenPlaces: hasSpecificDestination && Array.isArray(rawPayload.routeBetweenPlaces)
        ? rawPayload.routeBetweenPlaces
        : [],
    };
    res.json({
      data: payload,
      thoughtSummary: result.thoughtSummary,
      provider: result.provider,
      model: result.model,
      estimateNotice: 'All costs and recommendation scores are AI planning estimates, not live booking quotes.',
    });
  } catch (err) {
    console.error('AI recommend failed:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to generate recommendations right now.',
    });
  }
});

app.post('/api/ai/itinerary', async (req, res) => {
  const parsed = recommendSchema.safeParse(req.body);
  if (!parsed.success || !parsed.data.destination) {
    res.status(400).json({error: 'Please enter a destination to generate an itinerary.'});
    return;
  }
  const input = parsed.data;
  const clampedDays = Math.min(Math.max(input.days, 1), 10);

  const schema = {
    type: 'object',
    properties: {
      title: {type: 'string'},
      summary: {type: 'string'},
      packingTips: {type: 'array', items: {type: 'string'}},
      transportAdvice: {type: 'string'},
      days: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            dayNumber: {type: 'integer'},
            theme: {type: 'string'},
            morning: {type: 'string'},
            afternoon: {type: 'string'},
            evening: {type: 'string'},
            diningNote: {type: 'string'},
            estimatedDayCost: {type: 'number'},
          },
          required: ['dayNumber', 'theme', 'morning', 'afternoon', 'evening', 'diningNote', 'estimatedDayCost'],
        },
      },
    },
    required: ['title', 'summary', 'packingTips', 'transportAdvice', 'days'],
  };

  try {
    const result = await generateAiText({
      prompt: `Create a realistic ${clampedDays}-day travel itinerary strictly for ${input.destination} starting from ${input.origin || 'home'} for ${input.travellers} ${input.category} traveller(s). Dates: ${input.departureDate || 'Flexible'} to ${input.returnDate || 'Flexible'}. Total budget: ${input.budget} ${input.currency}. Transport: ${input.transport}. Stay: ${input.accommodation}. Food: ${input.food}. On Day 1 transit/arrival (and return day), include real en-route stops or corridor highlights between ${input.origin || 'home'} and ${input.destination}. Do NOT recommend alternative destinations. Make pacing realistic and geographical logistics smart. Express daily cost estimates as plain numbers in ${input.currency}.`,
      systemInstruction:
        'You are AI Smart Travel, an experienced itinerary planner. Stay strictly focused on the selected destination and places along the route between origin and destination. Never suggest alternative destinations. Clearly label costs as planning estimates.',
      thinkingLevel: 'high',
      preferredProvider: input.preferredProvider,
      responseSchema: schema,
      jsonMode: true,
    });
    const itinerary = safeJsonParse<Record<string, unknown>>(result.text);
    res.json({
      itinerary,
      thoughtSummary: result.thoughtSummary,
      provider: result.provider,
      model: result.model,
    });
  } catch (err) {
    console.error('AI itinerary failed:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to generate itinerary right now.',
    });
  }
});

app.post('/api/ai/compare', async (req, res) => {
  const parsed = z
    .object({
      destinations: z.array(z.string().trim().min(1).max(80)).min(2).max(4),
      budget: z.number().positive(),
      currency: z.string().trim().min(3).max(5),
      category: z.string().trim().max(40),
      days: z.number().int().min(1).max(30),
      preferredProvider: z.enum(['gemini', 'ollama']).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please enter at least 2 destinations to compare.'});
    return;
  }
  try {
    const result = await generateAiText({
      prompt: `Compare these destinations for a ${parsed.data.days}-day ${parsed.data.category} trip with a budget of ${parsed.data.budget} ${parsed.data.currency}: ${parsed.data.destinations.join(', ')}. Cover cost estimate, ideal season, transit ease, safety/comfort, food scene, standout highlights, and a clear verdict explaining which suits the traveller best. Keep formatting concise and scannable in plain prose with headings.`,
      systemInstruction:
        'You are AI Smart Travel, a candid travel analyst. Compare options objectively and clearly label prices as AI estimates.',
      thinkingLevel: 'high',
      preferredProvider: parsed.data.preferredProvider,
    });
    res.json({comparison: result.text, provider: result.provider, model: result.model});
  } catch (err) {
    console.error('AI compare failed:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Comparison failed.',
    });
  }
});

app.post('/api/ai/compare-hotels', async (req, res) => {
  const parsed = z
    .object({
      destination: z.string().trim().min(1).max(120),
      hotels: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(160),
            rating: z.number().optional(),
            userRatingCount: z.number().optional(),
            priceTier: z.string().trim().max(80).optional(),
            address: z.string().trim().max(240).optional(),
          }),
        )
        .max(5)
        .default([]),
      budget: z.number().positive(),
      currency: z.string().trim().min(3).max(5),
      category: z.string().trim().max(40),
      accommodation: z.string().trim().max(80).default('Hotel'),
      travellers: z.number().int().min(1).max(30).default(2),
      days: z.number().int().min(1).max(30).default(3),
      preferredProvider: z.enum(['gemini', 'ollama']).optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({error: 'Please enter a valid destination to compare hotels.'});
    return;
  }

  const input = parsed.data;
  const hasNamedHotels = input.hotels.length >= 2;
  const hotelsListText = input.hotels
    .map((h, i) => {
      const details = [
        h.rating !== undefined ? `Google rating: ${h.rating} (${h.userRatingCount ?? 0} reviews)` : null,
        h.priceTier ? `Price tier: ${h.priceTier}` : null,
        h.address ? `Address: ${h.address}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      return `${i + 1}. ${h.name}${details ? ` (${details})` : ''}`;
    })
    .join('\n');

  const schema = {
    type: 'object',
    properties: {
      bestPick: {type: 'string'},
      verdictSummary: {type: 'string'},
      hotels: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: {type: 'string'},
            bestFor: {type: 'string'},
            estimatedTierNote: {type: 'string'},
            pros: {type: 'array', items: {type: 'string'}},
            cons: {type: 'array', items: {type: 'string'}},
            scoreNote: {type: 'string'},
          },
          required: ['name', 'bestFor', 'estimatedTierNote', 'pros', 'cons', 'scoreNote'],
        },
      },
      honestyNote: {type: 'string'},
    },
    required: ['bestPick', 'verdictSummary', 'hotels', 'honestyNote'],
  };

  try {
    const prompt = hasNamedHotels
      ? `Compare these hotels strictly inside "${input.destination}" and tell the traveller clearly which hotel is better for their trip:
${hotelsListText}

Trip details:
- Destination: ${input.destination}
- Travellers: ${input.travellers} (${input.category})
- Duration: ${input.days} days
- Total trip budget: ${input.budget} ${input.currency}
- Accommodation style preference: ${input.accommodation}

RULES:
1. Pick ONE clear winner in "bestPick" (must match one of the provided hotel names) and explain clearly why it is better in "verdictSummary".
2. Compare ONLY the hotels listed above — do NOT suggest other destinations or unrelated cities.
3. Never invent live nightly room prices, live availability, or fake ratings. Only cite Google ratings/review counts if provided above; otherwise mark nightly costs clearly as general tier estimates to verify with the property.
Return strict JSON matching the schema.`
      : `Suggest and compare 3 real, well-known hotel options strictly inside "${input.destination}" suited to a ${input.days}-day ${input.category} trip (${input.travellers} traveller(s), ${input.accommodation} preference, total trip budget ${input.budget} ${input.currency}), and clearly pick which hotel is better overall.

RULES:
1. Stay strictly inside "${input.destination}" — do NOT suggest or compare any other city or destination.
2. Put ONE clear winner in "bestPick" (matching one of the 3 hotels) and explain why it is the better choice in "verdictSummary".
3. Never fabricate live room prices, live availability, or exact live review ratings. Label tier/cost guidance honestly as general planning estimates to verify with the property.
Return strict JSON matching the schema.`;

    const result = await generateAiText({
      prompt,
      systemInstruction:
        'You are AI Smart Travel Hotel Advisor. Compare hotels strictly within the selected destination and clearly recommend which hotel is better for the traveller profile. Never compare other destinations and never fabricate live prices or ratings.',
      thinkingLevel: 'high',
      preferredProvider: input.preferredProvider,
      responseSchema: schema,
      jsonMode: true,
    });
    const data = safeJsonParse<Record<string, unknown>>(result.text);
    res.json({data, provider: result.provider, model: result.model});
  } catch (err) {
    console.error('AI hotel compare failed:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to compare hotels right now.',
    });
  }
});

app.post('/api/ai/chat', optionalAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      message: z.string().trim().min(1).max(2000),
      deepThinking: z.boolean().default(true),
      preferredProvider: z.enum(['gemini', 'ollama']).optional(),
      tripContext: z.string().trim().max(1000).optional(),
      history: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant']),
            content: z.string().max(4000),
          }),
        )
        .max(20)
        .default([]),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please enter a valid message.'});
    return;
  }

  try {
    const systemInstruction = `You are AI Smart Travel, an intelligent, practical travel assistant.
Answer questions about the selected destination, places and stops along the route between the starting location and destination, cheapest transit options, hotels, budgets, packing lists, attractions, local food, best seasons, and multi-day itineraries clearly and concisely.
When the active trip context includes a selected destination, stay strictly focused on that destination and en-route places between origin and destination — do NOT suggest or pitch unrelated alternative destinations unless the user explicitly asks for other destination options.
Never invent live room prices, live flight quotes, or fake review scores; explicitly label costs as planning estimates.
${parsed.data.tripContext ? `Active user trip context:\n${parsed.data.tripContext}` : ''}`;

    const result = await generateAiText({
      prompt: parsed.data.message,
      systemInstruction,
      thinkingLevel: parsed.data.deepThinking ? 'high' : 'low',
      preferredProvider: parsed.data.preferredProvider,
      history: parsed.data.history,
    });

    if (req.user) {
      const db = getDb();
      db.chatHistory.push(
        {
          id: crypto.randomUUID(),
          userId: req.user.id,
          role: 'user',
          content: parsed.data.message,
          createdAt: new Date().toISOString(),
        },
        {
          id: crypto.randomUUID(),
          userId: req.user.id,
          role: 'assistant',
          content: result.text,
          thoughtSummary: result.thoughtSummary,
          provider: result.provider,
          createdAt: new Date().toISOString(),
        },
      );
      if (db.chatHistory.length > 500) {
        db.chatHistory = db.chatHistory.slice(-500);
      }
      persistDb();
    }

    res.json({
      reply: result.text,
      thoughtSummary: result.thoughtSummary,
      provider: result.provider,
      model: result.model,
    });
  } catch (err) {
    console.error('AI chat failed:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to reach AI assistant.',
    });
  }
});

// ---------------------------------------------------------------------------
// Live Currency Exchange Rates Proxy (with 30-min in-memory cache)
// ---------------------------------------------------------------------------
const ratesCache: Record<string, {fetchedAt: number; rates: Record<string, number>; source: string}> = {};

app.get('/api/currency/rates', async (req, res) => {
  const base = String(req.query.base || 'USD').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  if (base.length !== 3) {
    res.status(400).json({error: 'Invalid base currency code.'});
    return;
  }
  const cached = ratesCache[base];
  if (cached && Date.now() - cached.fetchedAt < 1000 * 60 * 30) {
    res.json({base, rates: cached.rates, source: cached.source, cached: true, updatedAt: new Date(cached.fetchedAt).toISOString()});
    return;
  }
  try {
    const response = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`);
    if (!response.ok) throw new Error(`Exchange API status ${response.status}`);
    const data = (await response.json()) as {result?: string; rates?: Record<string, number>};
    if (!data.rates) throw new Error('Malformed exchange rate payload.');
    ratesCache[base] = {fetchedAt: Date.now(), rates: data.rates, source: 'open.er-api.com'};
    res.json({base, rates: data.rates, source: 'open.er-api.com', cached: false, updatedAt: new Date().toISOString()});
  } catch (err) {
    console.error('Currency fetch failed:', err);
    res.status(502).json({error: 'Live exchange rates are temporarily unavailable.'});
  }
});

// ---------------------------------------------------------------------------
// Live Weather Forecast (OpenWeatherMap if key present, else Open-Meteo)
// ---------------------------------------------------------------------------
const WMO_LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Light rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Moderate showers',
  82: 'Violent showers',
  95: 'Thunderstorm',
};

function buildWeatherAdvice(tempC: number, rainProb: number, windKmh: number, condition: string): string[] {
  const tips: string[] = [];
  if (rainProb >= 50 || condition.toLowerCase().includes('rain') || condition.toLowerCase().includes('storm')) {
    tips.push('Prioritize indoor museums, markets, cafes, or covered heritage sites during peak rain windows.');
    tips.push('Carry a compact waterproof shell and water-resistant footwear.');
  } else {
    tips.push('Conditions favor outdoor walking tours, viewpoints, and waterfront promenades.');
  }
  if (tempC >= 30) {
    tips.push('Schedule outdoor sightseeing early morning or after 4:30 PM; stay hydrated.');
  } else if (tempC <= 8) {
    tips.push('Pack insulated thermal layers, gloves, and plan warm dining stops between outdoor landmarks.');
  } else {
    tips.push('Comfortable sightseeing temperatures—light breathable layers work well day to evening.');
  }
  if (windKmh >= 30) {
    tips.push('Elevated winds expected—double-check ferry, cable car, or boat excursion schedules.');
  }
  return tips;
}

app.get('/api/weather', async (req, res) => {
  const location = String(req.query.location || '').trim();
  const latParam = Number(req.query.lat);
  const lngParam = Number(req.query.lng);

  let lat = Number.isFinite(latParam) && latParam !== 0 ? latParam : NaN;
  let lng = Number.isFinite(lngParam) && lngParam !== 0 ? lngParam : NaN;
  let resolvedName = location;

  try {
    if ((Number.isNaN(lat) || Number.isNaN(lng)) && location) {
      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&language=en&format=json`,
      );
      if (!geoRes.ok) throw new Error('Geocoding service failed.');
      const geoData = (await geoRes.json()) as {
        results?: Array<{name: string; country?: string; latitude: number; longitude: number}>;
      };
      const first = geoData.results?.[0];
      if (!first) {
        res.status(404).json({error: `Could not find weather coordinates for "${location}".`});
        return;
      }
      lat = first.latitude;
      lng = first.longitude;
      resolvedName = first.country ? `${first.name}, ${first.country}` : first.name;
    }

    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      res.status(400).json({error: 'Please provide a destination name or coordinates.'});
      return;
    }

    const owmKey = process.env.OPENWEATHER_API_KEY?.trim();
    if (owmKey) {
      const [curRes, fcRes] = await Promise.all([
        fetch(
          `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lng}&units=metric&appid=${encodeURIComponent(owmKey)}`,
        ),
        fetch(
          `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lng}&units=metric&appid=${encodeURIComponent(owmKey)}`,
        ),
      ]);
      if (curRes.ok && fcRes.ok) {
        const cur = (await curRes.json()) as {
          main: {temp: number; feels_like: number; humidity: number};
          weather: Array<{description: string}>;
          wind: {speed: number};
          name?: string;
        };
        const fc = (await fcRes.json()) as {
          list: Array<{
            dt_txt: string;
            main: {temp_min: number; temp_max: number};
            weather: Array<{description: string}>;
            pop?: number;
          }>;
        };
        const dayMap: Record<string, {min: number; max: number; desc: string; pop: number}> = {};
        for (const item of fc.list) {
          const d = item.dt_txt.slice(0, 10);
          const pop = Math.round((item.pop ?? 0) * 100);
          if (!dayMap[d]) {
            dayMap[d] = {min: item.main.temp_min, max: item.main.temp_max, desc: item.weather[0]?.description || 'Clear', pop};
          } else {
            dayMap[d].min = Math.min(dayMap[d].min, item.main.temp_min);
            dayMap[d].max = Math.max(dayMap[d].max, item.main.temp_max);
            dayMap[d].pop = Math.max(dayMap[d].pop, pop);
          }
        }
        const daily = Object.entries(dayMap)
          .slice(0, 5)
          .map(([date, info]) => ({
            date,
            tempMin: Math.round(info.min),
            tempMax: Math.round(info.max),
            condition: info.desc,
            rainProbability: info.pop,
          }));
        const windKmh = Math.round((cur.wind.speed ?? 0) * 3.6);
        const condition = cur.weather[0]?.description || 'Clear';
        const topRain = daily[0]?.rainProbability ?? 0;
        res.json({
          location: resolvedName || cur.name || `${lat.toFixed(2)}, ${lng.toFixed(2)}`,
          source: 'OpenWeatherMap',
          current: {
            temperatureC: Math.round(cur.main.temp),
            feelsLikeC: Math.round(cur.main.feels_like),
            humidity: cur.main.humidity,
            windKmh,
            condition,
            rainProbability: topRain,
          },
          daily,
          alerts: topRain >= 75 ? ['High rain probability forecast today—allow extra transit buffers.'] : [],
          recommendations: buildWeatherAdvice(cur.main.temp, topRain, windKmh, condition),
        });
        return;
      }
    }

    const meteoRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7`,
    );
    if (!meteoRes.ok) throw new Error('Weather API failed.');
    const meteo = (await meteoRes.json()) as {
      current: {
        temperature_2m: number;
        relative_humidity_2m: number;
        apparent_temperature: number;
        weather_code: number;
        wind_speed_10m: number;
      };
      daily: {
        time: string[];
        weather_code: number[];
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        precipitation_probability_max?: number[];
      };
    };

    const daily = meteo.daily.time.map((date, idx) => ({
      date,
      tempMin: Math.round(meteo.daily.temperature_2m_min[idx]),
      tempMax: Math.round(meteo.daily.temperature_2m_max[idx]),
      condition: WMO_LABELS[meteo.daily.weather_code[idx]] ?? 'Variable clouds',
      rainProbability: Math.round(meteo.daily.precipitation_probability_max?.[idx] ?? 0),
    }));
    const condition = WMO_LABELS[meteo.current.weather_code] ?? 'Variable clouds';
    const windKmh = Math.round(meteo.current.wind_speed_10m);
    const rainProb = daily[0]?.rainProbability ?? 0;
    const alerts: string[] = [];
    if (meteo.current.weather_code >= 95) alerts.push('Thunderstorm conditions reported—avoid exposed ridge or water activities.');
    if (rainProb >= 75) alerts.push('High precipitation probability today—keep indoor backups handy.');
    if (windKmh >= 40) alerts.push('Strong winds detected—verify ferry, lift, and outdoor tour operations.');

    res.json({
      location: resolvedName || `${lat.toFixed(2)}, ${lng.toFixed(2)}`,
      source: 'Open-Meteo Live Weather',
      current: {
        temperatureC: Math.round(meteo.current.temperature_2m),
        feelsLikeC: Math.round(meteo.current.apparent_temperature),
        humidity: Math.round(meteo.current.relative_humidity_2m),
        windKmh,
        condition,
        rainProbability: rainProb,
      },
      daily,
      alerts,
      recommendations: buildWeatherAdvice(meteo.current.temperature_2m, rainProb, windKmh, condition),
    });
  } catch (err) {
    console.error('Weather fetch failed:', err);
    res.status(502).json({error: 'Unable to fetch live weather right now.'});
  }
});

// ---------------------------------------------------------------------------
// Autonomous AI Travel Agent (uses free APIs: gemini-helium, Open-Meteo, open.er-api)
// ---------------------------------------------------------------------------
const agentSchema = z.object({
  goal: z.string().trim().min(5).max(1200),
  origin: z.string().trim().max(100).default(''),
  destination: z.string().trim().min(1).max(100),
  departureDate: z.string().trim().max(30).default(''),
  days: z.number().int().min(1).max(14).default(5),
  travellers: z.number().int().min(1).max(20).default(2),
  budget: z.number().positive().default(2500),
  currency: z.string().trim().min(3).max(5).default('USD'),
  targetCurrency: z.string().trim().min(3).max(5).default('INR'),
  category: z.enum(['Solo', 'Couple', 'Family', 'Friends', 'Business']).default('Couple'),
  preferredProvider: z.enum(['gemini', 'ollama']).optional(),
});

app.post('/api/ai/agent', async (req, res) => {
  const parsed = agentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please enter a clear goal and destination for the AI Agent.'});
    return;
  }
  const input = parsed.data;
  const steps: Array<{tool: string; status: 'done' | 'skipped'; summary: string}> = [];

  // Tool 1: Live Weather via Open-Meteo (free, no API key required)
  let weatherSummary = 'Weather lookup skipped or unavailable.';
  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(input.destination)}&count=1&language=en&format=json`,
    );
    const geo = (await geoRes.json()) as {
      results?: Array<{name: string; country?: string; latitude: number; longitude: number}>;
    };
    const place = geo.results?.[0];
    if (place) {
      const mRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=5`,
      );
      const m = (await mRes.json()) as {
        current?: {temperature_2m: number; weather_code: number; wind_speed_10m: number};
        daily?: {precipitation_probability_max?: number[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]};
      };
      if (m.current) {
        const cond = WMO_LABELS[m.current.weather_code] ?? 'Variable clouds';
        const rain = m.daily?.precipitation_probability_max?.[0] ?? 0;
        weatherSummary = `${place.name}${place.country ? `, ${place.country}` : ''}: ${Math.round(m.current.temperature_2m)}°C, ${cond}, wind ${Math.round(m.current.wind_speed_10m)} km/h, peak rain chance ${Math.round(rain)}%.`;
        steps.push({tool: 'Open-Meteo Live Weather', status: 'done', summary: weatherSummary});
      }
    } else {
      steps.push({tool: 'Open-Meteo Live Weather', status: 'skipped', summary: `Location "${input.destination}" was not resolved.`});
    }
  } catch {
    steps.push({tool: 'Open-Meteo Live Weather', status: 'skipped', summary: 'Live weather API temporarily unreachable.'});
  }

  // Tool 2: Live Exchange Rate via open.er-api.com (free, no API key required)
  let fxSummary = 'Exchange rate lookup unavailable.';
  let fxRate = 1;
  try {
    const base = input.currency.toUpperCase();
    const target = input.targetCurrency.toUpperCase();
    const fxRes = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`);
    const fxData = (await fxRes.json()) as {rates?: Record<string, number>};
    if (fxData.rates && typeof fxData.rates[target] === 'number') {
      fxRate = fxData.rates[target];
      const converted = (input.budget * fxRate).toFixed(0);
      fxSummary = `1 ${base} = ${fxRate.toFixed(3)} ${target}. Budget ${input.budget} ${base} ≈ ${converted} ${target}.`;
      steps.push({tool: 'Live Currency Conversion', status: 'done', summary: fxSummary});
    }
  } catch {
    steps.push({tool: 'Live Currency Conversion', status: 'skipped', summary: 'Exchange rate API temporarily unreachable.'});
  }

  // Tool 3: Free-tier AI reasoning & workspace action synthesis (gemini-helium or optional Ollama)
  const schema = {
    type: 'object',
    properties: {
      headline: {type: 'string'},
      executiveSummary: {type: 'string'},
      weatherStrategy: {type: 'string'},
      corridorNote: {type: 'string'},
      routeStopsBetween: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: {type: 'string'},
            approxSegment: {type: 'string'},
            note: {type: 'string'},
          },
          required: ['name', 'approxSegment', 'note'],
        },
      },
      budgetAllocation: {
        type: 'object',
        properties: {
          transportation: {type: 'number'},
          accommodation: {type: 'number'},
          food: {type: 'number'},
          shopping: {type: 'number'},
          attractions: {type: 'number'},
          activities: {type: 'number'},
          emergency: {type: 'number'},
          other: {type: 'number'},
        },
        required: [
          'transportation',
          'accommodation',
          'food',
          'shopping',
          'attractions',
          'activities',
          'emergency',
          'other',
        ],
      },
      calendarEvents: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            dayOffset: {type: 'integer'},
            title: {type: 'string'},
            type: {type: 'string'},
            location: {type: 'string'},
            startTime: {type: 'string'},
            notes: {type: 'string'},
          },
          required: ['dayOffset', 'title', 'type', 'location', 'startTime', 'notes'],
        },
      },
      smartTips: {type: 'array', items: {type: 'string'}},
      packingChecklist: {type: 'array', items: {type: 'string'}},
    },
    required: [
      'headline',
      'executiveSummary',
      'weatherStrategy',
      'corridorNote',
      'routeStopsBetween',
      'budgetAllocation',
      'calendarEvents',
      'smartTips',
      'packingChecklist',
    ],
  };

  try {
    const aiResult = await generateAiText({
      prompt: `You are an autonomous AI Travel Agent executing a user's trip goal using live tool outputs.
User Goal: ${input.goal}
Selected Destination (ONLY focus on this destination): ${input.destination}
Origin: ${input.origin || 'Not specified'}
Duration: ${input.days} days (start date: ${input.departureDate || 'upcoming trip'})
Travellers: ${input.travellers} (${input.category})
Budget: ${input.budget} ${input.currency}
Live Weather Tool Result: ${weatherSummary}
Live FX Tool Result: ${fxSummary}

STRICT SCOPE: Stay ONLY on "${input.destination}" and real en-route stops along the corridor between "${input.origin || 'the starting point'}" and "${input.destination}". Do NOT suggest any unrelated or alternative destinations.

Generate a concrete, actionable workspace plan:
1. A concise executiveSummary addressing the exact user goal for ${input.destination}.
2. A weatherStrategy tailored to the live weather reading above.
3. corridorNote and 4 to 6 routeStopsBetween listing real places/towns/viewpoints/transit stops between "${input.origin || 'starting point'}" and "${input.destination}".
4. A realistic 8-category budgetAllocation in ${input.currency} summing close to ${input.budget}.
5. 5 to 8 calendarEvents (dayOffset starting at 0, type strictly one of: "check-in", "check-out", "activity", "transit", "reminder").
6. Practical smartTips and packingChecklist items.
Label any estimated prices honestly as planning estimates (never fake live hotel quotes).`,
      systemInstruction:
        'You are AI Smart Travel Agent, an autonomous route-focused travel planner. Only plan for the exact selected destination and places between origin and destination. Never suggest unrelated destinations.',
      thinkingLevel: 'high',
      preferredProvider: input.preferredProvider,
      responseSchema: schema,
      jsonMode: true,
    });
    const plan = safeJsonParse<Record<string, unknown>>(aiResult.text);
    steps.push({
      tool: aiResult.provider === 'ollama' ? `Ollama Agent (${aiResult.model})` : `Gemini Reasoning (${aiResult.model})`,
      status: 'done',
      summary: 'Synthesized weather-aware budget, checklist, and calendar schedule.',
    });

    res.json({
      steps,
      plan,
      weatherSummary,
      fxSummary,
      fxRate,
      thoughtSummary: aiResult.thoughtSummary,
      provider: aiResult.provider,
      model: aiResult.model,
    });
  } catch (err) {
    console.error('AI agent failed:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'AI Agent could not finish planning right now.',
      steps,
    });
  }
});

// ---------------------------------------------------------------------------
// Email Report System (Resend or SendGrid)
// ---------------------------------------------------------------------------
const emailReportSchema = z.object({
  recipientEmail: z.string().trim().email(),
  travellerName: z.string().trim().min(1).max(120),
  destination: z.string().trim().min(1).max(120),
  departureDate: z.string().trim().max(40),
  returnDate: z.string().trim().max(40),
  travellers: z.number().int().min(1),
  currency: z.string().trim().min(3).max(5),
  totalBudget: z.number().min(0),
  perPerson: z.number().min(0),
  transport: z.string().trim().max(100),
  breakdown: z.array(z.object({label: z.string(), amount: z.number()})),
  settlements: z.array(z.string()).default([]),
  hotels: z.array(z.string()).default([]),
  itinerarySummary: z.string().max(5000).default(''),
});

app.post('/api/reports/email', async (req, res) => {
  const parsed = emailReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Please enter a valid recipient email and complete trip summary.'});
    return;
  }
  const d = parsed.data;
  const fromEmail = process.env.EMAIL_FROM || 'noreply@example.com';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0F172A; max-width: 640px; margin: 0 auto;">
      <h1 style="font-size: 22px; margin-bottom: 4px;">AI Smart Travel Report: ${escapeHtml(d.destination)}</h1>
      <p style="color: #475569; margin-top: 0;">Prepared for ${escapeHtml(d.travellerName)} · ${escapeHtml(d.departureDate)} to ${escapeHtml(d.returnDate)} · ${d.travellers} traveller(s)</p>
      <hr style="border: none; border-top: 1px solid #E2E8F0; margin: 16px 0;" />
      <h2 style="font-size: 16px;">Budget Summary (${escapeHtml(d.currency)})</h2>
      <p><strong>Total Estimated:</strong> ${escapeHtml(d.currency)} ${d.totalBudget.toFixed(2)}<br/>
      <strong>Per Person:</strong> ${escapeHtml(d.currency)} ${d.perPerson.toFixed(2)}<br/>
      <strong>Transport:</strong> ${escapeHtml(d.transport)}</p>
      <table style="width: 100%; border-collapse: collapse; margin-top: 8px;">
        ${d.breakdown
          .map(
            (b) =>
              `<tr><td style="padding: 6px 0; border-bottom: 1px solid #F1F5F9;">${escapeHtml(b.label)}</td><td style="padding: 6px 0; border-bottom: 1px solid #F1F5F9; text-align: right; font-family: monospace;">${escapeHtml(d.currency)} ${b.amount.toFixed(2)}</td></tr>`,
          )
          .join('')}
      </table>
      ${d.hotels.length ? `<h2 style="font-size: 16px; margin-top: 20px;">Hotels</h2><ul>${d.hotels.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>` : ''}
      ${d.settlements.length ? `<h2 style="font-size: 16px; margin-top: 20px;">Group Settlement</h2><ul>${d.settlements.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>` : ''}
      ${d.itinerarySummary ? `<h2 style="font-size: 16px; margin-top: 20px;">Itinerary Overview</h2><pre style="white-space: pre-wrap; font-family: inherit; color: #334155;">${escapeHtml(d.itinerarySummary)}</pre>` : ''}
      <p style="font-size: 12px; color: #64748B; margin-top: 24px;">All budget values are planning estimates unless explicitly verified with providers.</p>
    </div>
  `;

  try {
    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (resendKey) {
      const apiRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [d.recipientEmail],
          subject: `Travel Report: ${d.destination}`,
          html,
        }),
      });
      if (!apiRes.ok) {
        const errText = await apiRes.text().catch(() => '');
        throw new Error(`Resend API error: ${errText || apiRes.statusText}`);
      }
      res.json({sent: true, provider: 'Resend', message: `Report sent to ${d.recipientEmail}.`});
      return;
    }

    const sendgridKey = process.env.SENDGRID_API_KEY?.trim();
    if (sendgridKey) {
      const apiRes = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sendgridKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{to: [{email: d.recipientEmail}]}],
          from: {email: fromEmail},
          subject: `Travel Report: ${d.destination}`,
          content: [{type: 'text/html', value: html}],
        }),
      });
      if (!apiRes.ok) {
        const errText = await apiRes.text().catch(() => '');
        throw new Error(`SendGrid API error: ${errText || apiRes.statusText}`);
      }
      res.json({sent: true, provider: 'SendGrid', message: `Report sent to ${d.recipientEmail}.`});
      return;
    }

    res.status(503).json({
      sent: false,
      needsConfig: true,
      error:
        'Email delivery provider is not configured on this server (RESEND_API_KEY or SENDGRID_API_KEY). You can still download the complete PDF report right now.',
    });
  } catch (err) {
    console.error('Email report failed:', err);
    res.status(502).json({
      sent: false,
      error: err instanceof Error ? err.message : 'Failed to send email report.',
    });
  }
});

// ---------------------------------------------------------------------------
// Vite Dev Middleware or Static Production Build
// ---------------------------------------------------------------------------
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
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
    console.log(`AI Smart Travel server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
