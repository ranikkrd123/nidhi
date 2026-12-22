// Registered tests for automatic identifiers: Staff IDs (per institution) and customer portal
// Account IDs. Temporary SQLite database, real HTTP handlers, savepoint per test. Fictional data.
import {beforeAll, beforeEach, afterEach, afterAll, describe, it, expect} from 'vitest';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import request from 'supertest';
import type {Express} from 'express';

let db: typeof import('./database.js').db, app: Express, dir: string;
let admin: ReturnType<typeof request.agent>;
const password = 'DemoAdmin!2026';
const one = <T,>(sql: string, ...args: unknown[]) => db.prepare(sql).get(...args) as T;
const addStaff = (name: string, email: string) => admin.post('/api/staff/users').send({fullName: name, email, password, branchId: 1, role: 'VIEWER'});
const register = (email: string) => request(app).post('/api/portal/register').send({fullName: 'Fictional Customer', email, password: 'FictionalPass!2026'});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'finora-numbers-'));
  process.env.SQLITE_PATH = join(dir, 'test.sqlite'); process.env.JWT_SECRET = 'fictional-only-test-secret';
  db = (await import('./database.js')).db;
  const seed = await import('./staff-seed.js'); await seed.seedDevelopmentStaff(); seed.assignLegacyDemoScope();
  app = (await import('./app.js')).app;
  admin = request.agent(app);
  expect((await admin.post('/api/staff/login').send({email: 'admin@finora.test', password})).status).toBe(200);
}, 120000);
beforeEach(() => db.exec('SAVEPOINT numbers_case'));
afterEach(() => db.exec('ROLLBACK TO numbers_case; RELEASE numbers_case'));
afterAll(() => { db.close(); rmSync(dir, {recursive: true, force: true}); });

describe('automatic identifiers', () => {
  it('gives every staff account a Staff ID when it is created, in sequence', async () => {
    // Seeded staff were numbered by the database too.
    const seeded = db.prepare('SELECT n.staff_no FROM users u JOIN staff_profiles p ON p.user_id=u.id LEFT JOIN staff_numbers n ON n.user_id=u.id ORDER BY u.id').all() as {staff_no: string | null}[];
    expect(seeded.length).toBeGreaterThan(0);
    expect(seeded.map(x => x.staff_no)).toEqual(seeded.map((_, i) => `EMP-${String(i + 1).padStart(4, '0')}`));
    expect((await admin.get('/api/staff/me')).body.staff.staffNo).toBe('EMP-0001');
    const next = (n: number) => `EMP-${String(seeded.length + n).padStart(4, '0')}`;
    const first = await addStaff('Fictional One', 'numbers-one@fictional.test'); expect(first.status).toBe(201);
    expect(first.body.user.staffNo).toBe(next(1));
    expect((await addStaff('Fictional Two', 'numbers-two@fictional.test')).body.user.staffNo).toBe(next(2));
    // A refused creation uses no number.
    expect((await addStaff('Fictional Duplicate', 'numbers-two@fictional.test')).status).toBe(409);
    expect((await addStaff('Fictional Three', 'numbers-three@fictional.test')).body.user.staffNo).toBe(next(3));
    const listed = (await admin.get('/api/staff/users')).body.users as {email: string; staffNo: string}[];
    expect(listed.find(u => u.email === 'numbers-one@fictional.test')?.staffNo).toBe(next(1));
    expect(new Set(listed.map(u => u.staffNo)).size).toBe(listed.length);
  });

  it('numbers each institution separately and never changes or reuses a Staff ID', async () => {
    db.exec("INSERT INTO companies(id,legal_name) VALUES(88,'Fictional other institution'); INSERT INTO branches(id,company_id,code,name) VALUES(88,88,'NUM-OTHER','Fictional other branch')");
    const user = Number(db.prepare("INSERT INTO users(company_id,branch_id,email,password_hash,status) VALUES(88,88,'numbers-other@fictional.test','x','ACTIVE')").run().lastInsertRowid);
    db.prepare("INSERT INTO staff_profiles(user_id,full_name) VALUES(?,'Fictional other staff')").run(user);
    expect(one<{staff_no: string; company_id: number}>('SELECT staff_no,company_id FROM staff_numbers WHERE user_id=?', user)).toEqual({staff_no: 'EMP-0001', company_id: 88});
    expect(() => db.prepare("UPDATE staff_numbers SET staff_no='EMP-9999' WHERE user_id=?").run(user)).toThrow(/immutable/);
    expect(() => db.prepare('DELETE FROM staff_numbers WHERE user_id=?').run(user)).toThrow(/immutable/);
    expect(() => db.prepare("INSERT INTO staff_numbers(user_id,company_id,staff_no) VALUES(?,1,'EMP-9998')").run(user)).toThrow();
    const made = await addStaff('Fictional Four', 'numbers-four@fictional.test');
    expect(() => db.prepare("INSERT INTO staff_numbers(user_id,company_id,staff_no) VALUES(999999,1,?)").run(made.body.user.staffNo)).toThrow();
  });

  it('gives every customer portal account an Account ID at registration and shows it after sign-in', async () => {
    const first = await register('numbers-customer-1@fictional.test'); expect(first.status).toBe(201);
    expect(first.body.user.accountNo).toBe('ACC-000001');
    const second = await register('numbers-customer-2@fictional.test');
    expect(second.body.user.accountNo).toBe('ACC-000002');
    expect((await register('numbers-customer-2@fictional.test')).status).toBe(409);
    expect((await register('numbers-customer-3@fictional.test')).body.user.accountNo).toBe('ACC-000003');
    const agent = request.agent(app);
    const login = await agent.post('/api/portal/login').send({email: 'numbers-customer-2@fictional.test', password: 'FictionalPass!2026'});
    expect(login.status).toBe(200); expect(login.body.user.accountNo).toBe('ACC-000002');
    expect((await agent.get('/api/portal/me')).body.user).toMatchObject({accountNo: 'ACC-000002', email: 'numbers-customer-2@fictional.test'});
    expect(() => db.prepare("UPDATE portal_account_numbers SET account_no='ACC-999999'").run()).toThrow(/immutable/);
    expect(() => db.prepare('DELETE FROM portal_account_numbers').run()).toThrow(/immutable/);
  });
});
