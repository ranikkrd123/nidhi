// Registered tests for customer portal profile management.
// Temporary SQLite database, real HTTP handlers, savepoint per test. Fictional data only.
import {beforeAll, beforeEach, afterEach, afterAll, describe, it, expect} from 'vitest';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import request from 'supertest';
import type {Express} from 'express';

let db: typeof import('./database.js').db, app: Express, dir: string;
const password = 'FictionalPass!2026';
const details = {fullName: 'Fictional Customer', phone: '+91 98765 43210', dateOfBirth: '1990-04-15', addressLine1: '12 Fictional Street', addressLine2: '', city: 'Demo City', state: 'Demo State', postalCode: '560001'};
async function customer(email: string, name = 'Fictional Customer') {
  const agent = request.agent(app);
  expect((await agent.post('/api/portal/register').send({fullName: name, email, password})).status).toBe(201);
  return agent;
}
const signIn = async (email: string, pass = password) => { const agent = request.agent(app); const r = await agent.post('/api/portal/login').send({email, password: pass}); return {agent, status: r.status}; };

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'finora-profile-'));
  process.env.SQLITE_PATH = join(dir, 'test.sqlite'); process.env.JWT_SECRET = 'fictional-only-test-secret';
  db = (await import('./database.js')).db;
  app = (await import('./app.js')).app;
}, 120000);
beforeEach(() => db.exec('SAVEPOINT profile_case'));
afterEach(() => db.exec('ROLLBACK TO profile_case; RELEASE profile_case'));
afterAll(() => { db.close(); rmSync(dir, {recursive: true, force: true}); });

describe('portal profile', () => {
  it('requires a signed-in customer', async () => {
    expect((await request(app).get('/api/portal/profile')).status).toBe(401);
    expect((await request(app).put('/api/portal/profile').send(details)).status).toBe(401);
    expect((await request(app).post('/api/portal/profile/password').send({currentPassword: password, newPassword: 'AnotherPass!2026'})).status).toBe(401);
  });

  it('shows a new customer an empty profile with their Account ID', async () => {
    const a = await customer('profile-new@fictional.test');
    const r = await a.get('/api/portal/profile');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.profile).toMatchObject({fullName: 'Fictional Customer', email: 'profile-new@fictional.test', phone: null, dateOfBirth: null, postalCode: null});
    expect(r.body.profile.accountNo).toMatch(/^ACC-\d{6}$/);
    expect(r.body.profile.passwordHash).toBeUndefined();
    expect(JSON.stringify(r.body)).not.toContain('argon2');
    expect(r.body.completeness).toEqual({filled: 0, total: 6});
    expect(r.body.security).toEqual({activeSessions: 1, otherSessions: 0});
    expect(r.body.activity).toEqual([]);
  });

  it('saves details, records what changed, and writes no history when nothing changed', async () => {
    const a = await customer('profile-save@fictional.test');
    const saved = await a.put('/api/portal/profile').send({...details, fullName: 'Fictional Renamed'});
    expect(saved.status).toBe(200);
    expect(saved.body.profile).toMatchObject({fullName: 'Fictional Renamed', phone: '+91 98765 43210', dateOfBirth: '1990-04-15', addressLine1: '12 Fictional Street', addressLine2: null, city: 'Demo City', state: 'Demo State', postalCode: '560001'});
    expect(saved.body.completeness).toEqual({filled: 6, total: 6});
    expect(saved.body.activity).toHaveLength(1);
    expect(saved.body.activity[0]).toMatchObject({action: 'DETAILS_UPDATED', detail: {nameFrom: 'Fictional Customer', nameTo: 'Fictional Renamed'}});
    expect(saved.body.activity[0].detail.fields).toEqual(['Full name', 'Phone number', 'Date of birth', 'Address line 1', 'City', 'State', 'PIN code']);
    // The rest of the portal sees the new name straight away.
    expect((await a.get('/api/portal/me')).body.user.fullName).toBe('Fictional Renamed');
    // Saving the same details again changes nothing.
    const again = await a.put('/api/portal/profile').send({...details, fullName: 'Fictional Renamed'});
    expect(again.status).toBe(200); expect(again.body.activity).toHaveLength(1);
    // Clearing a field is a change, and only that field is named.
    const cleared = await a.put('/api/portal/profile').send({...details, fullName: 'Fictional Renamed', phone: ''});
    expect(cleared.body.profile.phone).toBeNull();
    expect(cleared.body.activity[0].detail).toEqual({fields: ['Phone number']});
  });

  it('refuses invalid details and names the fields', async () => {
    const a = await customer('profile-invalid@fictional.test');
    const under18 = new Date(); under18.setUTCFullYear(under18.getUTCFullYear() - 17);
    const cases: [object, string][] = [
      [{phone: 'call me'}, 'phone'], [{postalCode: '012345'}, 'postalCode'], [{postalCode: '5600'}, 'postalCode'],
      [{dateOfBirth: '1990-02-31'}, 'dateOfBirth'], [{dateOfBirth: under18.toISOString().slice(0, 10)}, 'dateOfBirth'], [{dateOfBirth: '1800-01-01'}, 'dateOfBirth'],
      [{fullName: 'A'}, 'fullName'], [{city: 'x'.repeat(81)}, 'city'],
    ];
    for (const [patch, field] of cases) {
      const r = await a.put('/api/portal/profile').send({...details, ...patch});
      expect(r.status, JSON.stringify(patch)).toBe(400); expect(r.body.fields).toEqual([field]);
    }
    expect((await a.put('/api/portal/profile').send({...details, email: 'other@fictional.test'})).status).toBe(400);
    expect((await a.put('/api/portal/profile').send({...details, accountNo: 'ACC-999999'})).status).toBe(400);
    const r = await a.get('/api/portal/profile');
    expect(r.body.profile.phone).toBeNull(); expect(r.body.activity).toEqual([]);
  });

  it('keeps each customer to their own profile', async () => {
    const a = await customer('profile-a@fictional.test', 'Fictional Alpha');
    const b = await customer('profile-b@fictional.test', 'Fictional Beta');
    await a.put('/api/portal/profile').send({...details, fullName: 'Fictional Alpha'});
    const seen = await b.get('/api/portal/profile');
    expect(seen.body.profile).toMatchObject({fullName: 'Fictional Beta', email: 'profile-b@fictional.test', phone: null, addressLine1: null});
    expect(seen.body.activity).toEqual([]);
    expect(seen.body.profile.accountNo).not.toBe((await a.get('/api/portal/profile')).body.profile.accountNo);
  });

  it('changes the password only with the current one, and signs out other devices', async () => {
    const email = 'profile-pass@fictional.test';
    const a = await customer(email);
    const other = (await signIn(email)).agent;
    expect((await a.get('/api/portal/profile')).body.security).toEqual({activeSessions: 2, otherSessions: 1});
    expect((await a.post('/api/portal/profile/password').send({currentPassword: 'WrongPassword!1', newPassword: 'AnotherPass!2026'})).status).toBe(403);
    expect((await a.post('/api/portal/profile/password').send({currentPassword: password, newPassword: 'short'})).status).toBe(400);
    expect((await a.post('/api/portal/profile/password').send({currentPassword: password, newPassword: password})).body.code).toBe('SAME');
    const done = await a.post('/api/portal/profile/password').send({currentPassword: password, newPassword: 'AnotherPass!2026'});
    expect(done.status).toBe(200);
    expect(done.body.security).toEqual({activeSessions: 1, otherSessions: 0});
    expect(done.body.activity[0]).toMatchObject({action: 'PASSWORD_CHANGED', detail: {otherSessionsSignedOut: 1}});
    expect(JSON.stringify(done.body)).not.toContain('AnotherPass');
    expect((await other.get('/api/portal/me')).status).toBe(401);
    expect((await a.get('/api/portal/me')).status).toBe(200);
    expect((await signIn(email)).status).toBe(401);
    expect((await signIn(email, 'AnotherPass!2026')).status).toBe(200);
  });

  it('changes the email only with the current password and never to one already in use', async () => {
    const a = await customer('profile-mail@fictional.test');
    await customer('profile-taken@fictional.test');
    expect((await a.post('/api/portal/profile/email').send({currentPassword: 'WrongPassword!1', email: 'profile-moved@fictional.test'})).status).toBe(403);
    expect((await a.post('/api/portal/profile/email').send({currentPassword: password, email: 'not-an-email'})).status).toBe(400);
    expect((await a.post('/api/portal/profile/email').send({currentPassword: password, email: 'PROFILE-MAIL@fictional.test'})).body.code).toBe('SAME');
    const taken = await a.post('/api/portal/profile/email').send({currentPassword: password, email: 'Profile-Taken@fictional.test'});
    expect(taken.status).toBe(409); expect(taken.body.code).toBe('EMAIL_TAKEN');
    const moved = await a.post('/api/portal/profile/email').send({currentPassword: password, email: 'Profile-Moved@fictional.test'});
    expect(moved.status).toBe(200);
    expect(moved.body.profile.email).toBe('profile-moved@fictional.test');
    expect(moved.body.activity[0]).toMatchObject({action: 'EMAIL_CHANGED', detail: {from: 'pr•••@fictional.test', to: 'pr•••@fictional.test'}});
    expect((await signIn('profile-mail@fictional.test')).status).toBe(401);
    expect((await signIn('profile-moved@fictional.test')).status).toBe(200);
  });

  it('signs out other devices on request and keeps this one', async () => {
    const email = 'profile-devices@fictional.test';
    const a = await customer(email);
    const other = (await signIn(email)).agent;
    const r = await a.post('/api/portal/profile/sessions/sign-out-others').send({});
    expect(r.status).toBe(200);
    expect(r.body.security).toEqual({activeSessions: 1, otherSessions: 0});
    expect(r.body.activity[0]).toMatchObject({action: 'SESSIONS_SIGNED_OUT', detail: {count: 1}});
    expect((await other.get('/api/portal/me')).status).toBe(401);
    expect((await a.get('/api/portal/me')).status).toBe(200);
    // Nothing to sign out: no new history row.
    expect((await a.post('/api/portal/profile/sessions/sign-out-others').send({})).body.activity).toHaveLength(1);
  });

  it('keeps the profile history permanent', async () => {
    // Written directly: sign-in and registration attempts are rate limited, and this test is about the database rules.
    const id = Number(db.prepare("INSERT INTO portal_users(full_name,email,password_hash) VALUES ('Fictional History','profile-history@fictional.test','not-a-real-hash')").run().lastInsertRowid);
    db.prepare("INSERT INTO portal_profiles(portal_user_id,city) VALUES (?,'Demo City')").run(id);
    db.prepare("INSERT INTO portal_profile_events(portal_user_id,action) VALUES (?,'DETAILS_UPDATED')").run(id);
    expect(() => db.prepare("INSERT INTO portal_profile_events(portal_user_id,action) VALUES (?,'SOMETHING_ELSE')").run(id)).toThrow(/CHECK/);
    expect(() => db.prepare("UPDATE portal_profile_events SET action='PASSWORD_CHANGED'").run()).toThrow(/immutable/);
    expect(() => db.prepare('DELETE FROM portal_profile_events').run()).toThrow(/immutable/);
    expect(() => db.prepare('DELETE FROM portal_profiles').run()).toThrow(/cannot be deleted/);
    expect(() => db.prepare('UPDATE portal_profiles SET portal_user_id=portal_user_id+1000').run()).toThrow(/immutable/);
    expect(() => db.prepare("UPDATE portal_profiles SET postal_code='abc'").run()).toThrow(/CHECK/);
  });
});
