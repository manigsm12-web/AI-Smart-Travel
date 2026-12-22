import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface UserPreferences {
  homeCurrency: string;
  transportPreference: string;
  accommodationPreference: string;
  foodPreference: string;
  travelStyle: string;
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
  preferences: UserPreferences;
  createdAt: string;
}

export interface SessionRecord {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface ResetTokenRecord {
  token: string;
  userId: string;
  expiresAt: string;
}

export interface EmailVerificationRecord {
  id: string;
  userId: string;
  email: string;
  codeHash: string;
  purpose: 'user-verify' | 'admin-verify';
  attempts: number;
  expiresAt: string;
  createdAt: string;
}

export interface AdminConfig {
  adminEmail: string;
  claimedAt?: string;
}

export interface SavedDestination {
  id: string;
  userId: string;
  name: string;
  country: string;
  notes: string;
  category: string;
  createdAt: string;
}

export interface SavedTrip {
  id: string;
  userId: string;
  title: string;
  origin: string;
  destination: string;
  departureDate: string;
  returnDate: string;
  travellers: number;
  days: number;
  budget: number;
  currency: string;
  category: string;
  transport: string;
  accommodation: string;
  food: string;
  status: 'planned' | 'completed';
  itinerary?: unknown;
  createdAt: string;
}

export interface SavedBudget {
  id: string;
  userId: string;
  title: string;
  destination: string;
  currency: string;
  travellers: number;
  days: number;
  availableBudget: number;
  categories: Record<string, number>;
  createdAt: string;
}

export interface GroupExpenseItem {
  id: string;
  description: string;
  amount: number;
  category: string;
  paidBy: string;
  participants: string[];
  splitType: 'equal' | 'exact' | 'percentage';
  customShares: Record<string, number>;
  date: string;
}

export interface GroupSheet {
  id: string;
  userId: string;
  title: string;
  currency: string;
  tripType: string;
  members: string[];
  expenses: GroupExpenseItem[];
  updatedAt: string;
}

export interface CalendarActivity {
  id: string;
  userId: string;
  title: string;
  date: string;
  endDate?: string;
  startTime?: string;
  type: 'activity' | 'check-in' | 'check-out' | 'reminder' | 'transit';
  location?: string;
  notes?: string;
}

export interface ChatEntry {
  id: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  thoughtSummary?: string;
  provider?: string;
  createdAt: string;
}

interface DatabaseSchema {
  users: UserRecord[];
  sessions: SessionRecord[];
  resetTokens: ResetTokenRecord[];
  emailVerifications: EmailVerificationRecord[];
  adminConfig: AdminConfig;
  savedDestinations: SavedDestination[];
  savedTrips: SavedTrip[];
  savedBudgets: SavedBudget[];
  groupSheets: GroupSheet[];
  calendarActivities: CalendarActivity[];
  chatHistory: ChatEntry[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'meridian_store.json');

const EMPTY_DB: DatabaseSchema = {
  users: [],
  sessions: [],
  resetTokens: [],
  emailVerifications: [],
  adminConfig: {adminEmail: ''},
  savedDestinations: [],
  savedTrips: [],
  savedBudgets: [],
  groupSheets: [],
  calendarActivities: [],
  chatHistory: [],
};

let dbCache: DatabaseSchema | null = null;

function ensureDb(): DatabaseSchema {
  if (dbCache) return dbCache;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(DB_FILE)) {
    dbCache = structuredClone(EMPTY_DB);
    fs.writeFileSync(DB_FILE, JSON.stringify(dbCache, null, 2), 'utf8');
    return dbCache;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    dbCache = {
      users: Array.isArray(parsed.users)
        ? parsed.users.map((u) => ({
            ...u,
            role: u.role === 'admin' ? 'admin' : 'user',
            emailVerified: Boolean(u.emailVerified),
          }))
        : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      resetTokens: Array.isArray(parsed.resetTokens) ? parsed.resetTokens : [],
      emailVerifications: Array.isArray(parsed.emailVerifications) ? parsed.emailVerifications : [],
      adminConfig:
        parsed.adminConfig && typeof parsed.adminConfig.adminEmail === 'string'
          ? parsed.adminConfig
          : {adminEmail: ''},
      savedDestinations: Array.isArray(parsed.savedDestinations) ? parsed.savedDestinations : [],
      savedTrips: Array.isArray(parsed.savedTrips) ? parsed.savedTrips : [],
      savedBudgets: Array.isArray(parsed.savedBudgets) ? parsed.savedBudgets : [],
      groupSheets: Array.isArray(parsed.groupSheets) ? parsed.groupSheets : [],
      calendarActivities: Array.isArray(parsed.calendarActivities) ? parsed.calendarActivities : [],
      chatHistory: Array.isArray(parsed.chatHistory) ? parsed.chatHistory : [],
    };
  } catch {
    dbCache = structuredClone(EMPTY_DB);
  }
  return dbCache;
}

export function persistDb(): void {
  const db = ensureDb();
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function getDb(): DatabaseSchema {
  return ensureDb();
}

export function hashPassword(password: string, existingSalt?: string): {hash: string; salt: string} {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return {hash: derived, salt};
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const candidate = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (candidate.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(candidate, storedBuf);
}

export function hashVerificationCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim()).digest('hex');
}

export function verifyVerificationCode(code: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashVerificationCode(code), 'hex');
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (candidate.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(candidate, storedBuf);
}

export function getEnvAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
}

export function getConfiguredAdminEmail(): string {
  const envEmail = getEnvAdminEmail();
  if (envEmail) return envEmail;
  return (getDb().adminConfig.adminEmail || '').trim().toLowerCase();
}

export function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role === 'admin' ? 'admin' : 'user',
    emailVerified: Boolean(user.emailVerified),
    preferences: user.preferences,
    createdAt: user.createdAt,
  };
}

export function createSession(userId: string): SessionRecord {
  const db = getDb();
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7);
  const session: SessionRecord = {
    token: crypto.randomBytes(32).toString('hex'),
    userId,
    createdAt: now.toISOString(),
    expiresAt: expires.toISOString(),
  };
  db.sessions = db.sessions.filter((s) => new Date(s.expiresAt).getTime() > now.getTime());
  db.sessions.push(session);
  persistDb();
  return session;
}

export function getUserFromToken(token: string | undefined): UserRecord | null {
  if (!token) return null;
  const db = getDb();
  const now = Date.now();
  const session = db.sessions.find(
    (s) => s.token === token && new Date(s.expiresAt).getTime() > now,
  );
  if (!session) return null;
  return db.users.find((u) => u.id === session.userId) ?? null;
}

export function deleteSession(token: string): void {
  const db = getDb();
  db.sessions = db.sessions.filter((s) => s.token !== token);
  persistDb();
}
