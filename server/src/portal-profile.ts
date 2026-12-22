// Customer portal profile management: the signed-in customer reads and updates their own account.
// Every route works only on req.portalUser, so one customer can never read or change another's profile.
// Email and password changes need the current password. Every change is written to an immutable history.
import {Router, type RequestHandler, type Response} from 'express';
import rateLimit from 'express-rate-limit';
import argon2 from 'argon2';
import {z} from 'zod';
import {db} from './database.js';
import type {PortalRequest} from './portal.js';

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optional = (max: number) => z.preprocess(blank, z.string().trim().min(1).max(max).nullable());
const isDate = (v: string) => { const d = new Date(v + 'T00:00:00Z'); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; };
/** Whole years between a date of birth and today (UTC). */
function age(dob: string, today = new Date()) {
  const [y, m, d] = dob.split('-').map(Number);
  let years = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d)) years--;
  return years;
}
const detailsInput = z.object({
  fullName: z.string().trim().min(2).max(100),
  phone: z.preprocess(blank, z.string().trim().regex(/^\+?[0-9][0-9 -]{5,17}[0-9]$/).nullable()),
  dateOfBirth: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isDate).refine(v => v >= '1900-01-01' && age(v) >= 18).nullable()),
  addressLine1: optional(120), addressLine2: optional(120), city: optional(80), state: optional(80),
  postalCode: z.preprocess(blank, z.string().trim().regex(/^[1-9][0-9]{5}$/).nullable()),
}).strict();
const passwordInput = z.object({currentPassword: z.string().min(1).max(128), newPassword: z.string().min(10).max(128)}).strict();
const emailInput = z.object({currentPassword: z.string().min(1).max(128), email: z.string().trim().email().max(254).transform(v => v.toLowerCase())}).strict();

type Details = z.infer<typeof detailsInput>;
type Row = {id: number; fullName: string; email: string; passwordHash: string; memberSince: string; accountNo: string | null; phone: string | null; dateOfBirth: string | null; addressLine1: string | null; addressLine2: string | null; city: string | null; state: string | null; postalCode: string | null; updatedAt: string | null};
const LABELS: Record<keyof Details, string> = {fullName: 'Full name', phone: 'Phone number', dateOfBirth: 'Date of birth', addressLine1: 'Address line 1', addressLine2: 'Address line 2', city: 'City', state: 'State', postalCode: 'PIN code'};

function load(userId: number) {
  return db.prepare(`SELECT u.id,u.full_name AS fullName,u.email,u.password_hash AS passwordHash,u.created_at AS memberSince,
    (SELECT account_no FROM portal_account_numbers WHERE portal_user_id=u.id) AS accountNo,
    p.phone,p.date_of_birth AS dateOfBirth,p.address_line1 AS addressLine1,p.address_line2 AS addressLine2,p.city,p.state,p.postal_code AS postalCode,p.updated_at AS updatedAt
    FROM portal_users u LEFT JOIN portal_profiles p ON p.portal_user_id=u.id WHERE u.id=?`).get(userId) as Row | undefined;
}
const record = (userId: number, action: string, detail: object = {}) => db.prepare('INSERT INTO portal_profile_events(portal_user_id,action,detail_json) VALUES (?,?,?)').run(userId, action, JSON.stringify(detail));
/** Hide most of an email address in the history, e.g. fi•••@example.test. */
const maskEmail = (email: string) => { const [name, domain] = email.split('@'); return `${name.slice(0, 2)}•••@${domain}`; };

function view(userId: number, sessionHash: string | undefined) {
  const row = load(userId)!;
  const {passwordHash: _hidden, ...profile} = row;
  const now = Math.floor(Date.now() / 1000);
  const sessions = (db.prepare('SELECT count(*) AS n FROM portal_sessions WHERE user_id=? AND expires_at>?').get(userId, now) as {n: number}).n;
  const events = db.prepare('SELECT id,action,detail_json AS detail,created_at AS createdAt FROM portal_profile_events WHERE portal_user_id=? ORDER BY id DESC LIMIT 20').all(userId) as {id: number; action: string; detail: string; createdAt: string}[];
  const filled = [profile.phone, profile.dateOfBirth, profile.addressLine1, profile.city, profile.state, profile.postalCode].filter(Boolean).length;
  return {
    profile, completeness: {filled, total: 6},
    security: {activeSessions: sessions, otherSessions: Math.max(0, sessions - (sessionHash ? 1 : 0))},
    activity: events.map(e => ({id: e.id, action: e.action, detail: JSON.parse(e.detail) as Record<string, unknown>, createdAt: e.createdAt})),
  };
}

export function portalProfileRouter(requireUser: RequestHandler) {
  const r = Router();
  // Password checks are slow on purpose and guessable, so they are limited separately from ordinary reads.
  const secretLimiter = rateLimit({windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false, message: {error: 'Too many attempts. Please try again later.'}});
  const send = (req: PortalRequest, res: Response, status = 200) => { res.set('Cache-Control', 'no-store'); res.status(status).json(view(req.portalUser!.id, req.sessionHash)); };

  r.get('/', requireUser, (req: PortalRequest, res) => send(req, res));

  r.put('/', requireUser, (req: PortalRequest, res) => {
    const parsed = detailsInput.safeParse(req.body);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map(i => String(i.path[0] ?? '')))].filter(f => f in LABELS) as (keyof Details)[];
      res.status(400).json({error: fields.length ? `Please check: ${fields.map(f => LABELS[f]).join(', ')}.` : 'Please check the details and try again.', code: 'INVALID', fields});
      return;
    }
    const next = parsed.data; const userId = req.portalUser!.id;
    db.transaction(() => {
      const before = load(userId)!;
      const changed = (Object.keys(LABELS) as (keyof Details)[]).filter(k => (before[k] ?? null) !== (next[k] ?? null));
      if (!changed.length) return;
      if (changed.includes('fullName')) db.prepare('UPDATE portal_users SET full_name=? WHERE id=?').run(next.fullName, userId);
      db.prepare(`INSERT INTO portal_profiles(portal_user_id,phone,date_of_birth,address_line1,address_line2,city,state,postal_code) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(portal_user_id) DO UPDATE SET phone=excluded.phone,date_of_birth=excluded.date_of_birth,address_line1=excluded.address_line1,address_line2=excluded.address_line2,city=excluded.city,state=excluded.state,postal_code=excluded.postal_code,updated_at=CURRENT_TIMESTAMP`)
        .run(userId, next.phone, next.dateOfBirth, next.addressLine1, next.addressLine2, next.city, next.state, next.postalCode);
      // The history names the fields that changed. Only a name change keeps the old and new value.
      record(userId, 'DETAILS_UPDATED', {fields: changed.map(k => LABELS[k]), ...(changed.includes('fullName') ? {nameFrom: before.fullName, nameTo: next.fullName} : {})});
    }).immediate();
    send(req, res);
  });

  r.post('/password', secretLimiter, requireUser, async (req: PortalRequest, res) => {
    const parsed = passwordInput.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({error: 'Enter your current password and a new password of at least 10 characters.', code: 'INVALID'}); return; }
    const userId = req.portalUser!.id; const row = load(userId)!;
    try {
      if (!await argon2.verify(row.passwordHash, parsed.data.currentPassword)) { res.status(403).json({error: 'Your current password is not correct.', code: 'PASSWORD'}); return; }
      if (parsed.data.newPassword === parsed.data.currentPassword) { res.status(400).json({error: 'Choose a new password that is different from the current one.', code: 'SAME'}); return; }
      const hash = await argon2.hash(parsed.data.newPassword, {type: argon2.argon2id});
      db.transaction(() => {
        // The password may have been changed from another device while the new one was being prepared.
        if (load(userId)!.passwordHash !== row.passwordHash) throw Object.assign(Error('changed'), {code: 'STALE'});
        db.prepare('UPDATE portal_users SET password_hash=? WHERE id=?').run(hash, userId);
        const out = db.prepare('DELETE FROM portal_sessions WHERE user_id=? AND id_hash<>?').run(userId, req.sessionHash);
        record(userId, 'PASSWORD_CHANGED', {otherSessionsSignedOut: out.changes});
      }).immediate();
      send(req, res);
    } catch (e) {
      if ((e as {code?: string}).code === 'STALE') { res.status(409).json({error: 'Your password was just changed elsewhere. Please sign in again.', code: 'STALE'}); return; }
      console.error('Portal password change failed'); res.status(500).json({error: 'Unable to change your password right now.'});
    }
  });

  r.post('/email', secretLimiter, requireUser, async (req: PortalRequest, res) => {
    const parsed = emailInput.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({error: 'Enter a valid email address and your current password.', code: 'INVALID'}); return; }
    const userId = req.portalUser!.id; const row = load(userId)!;
    try {
      if (!await argon2.verify(row.passwordHash, parsed.data.currentPassword)) { res.status(403).json({error: 'Your current password is not correct.', code: 'PASSWORD'}); return; }
      if (parsed.data.email === row.email.toLowerCase()) { res.status(400).json({error: 'That is already your email address.', code: 'SAME'}); return; }
      db.transaction(() => {
        db.prepare('UPDATE portal_users SET email=? WHERE id=?').run(parsed.data.email, userId);
        const out = db.prepare('DELETE FROM portal_sessions WHERE user_id=? AND id_hash<>?').run(userId, req.sessionHash);
        record(userId, 'EMAIL_CHANGED', {from: maskEmail(row.email), to: maskEmail(parsed.data.email), otherSessionsSignedOut: out.changes});
      }).immediate();
      send(req, res);
    } catch (e) {
      if ((e as {code?: string}).code === 'SQLITE_CONSTRAINT_UNIQUE') { res.status(409).json({error: 'That email address cannot be used. Please choose another.', code: 'EMAIL_TAKEN'}); return; }
      console.error('Portal email change failed'); res.status(500).json({error: 'Unable to change your email right now.'});
    }
  });

  r.post('/sessions/sign-out-others', requireUser, (req: PortalRequest, res) => {
    const userId = req.portalUser!.id;
    db.transaction(() => {
      const out = db.prepare('DELETE FROM portal_sessions WHERE user_id=? AND id_hash<>?').run(userId, req.sessionHash);
      if (out.changes) record(userId, 'SESSIONS_SIGNED_OUT', {count: out.changes});
    }).immediate();
    send(req, res);
  });

  return r;
}
