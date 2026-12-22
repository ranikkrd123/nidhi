// The calculators need a sign-in (staff routes for staff, portal routes for customers): their API must refuse anonymous callers and
// customer portal sessions, and work for any signed-in active staff member. Fictional data only.
import {beforeAll, afterAll, describe, it, expect} from 'vitest';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import request from 'supertest';
import type {Express} from 'express';

let db: typeof import('./database.js').db, app: Express, dir: string;
const emi = {principal: 100000, annualPercent: 12, months: 12}, deposit = {amount: 1000, annualPercent: 7, months: 12};
const calls: [string, object][] = [['/api/calculators/emi', emi], ['/api/calculators/fd', deposit], ['/api/calculators/rd', deposit]];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'finora-calculators-'));
  process.env.SQLITE_PATH = join(dir, 'test.sqlite'); process.env.JWT_SECRET = 'fictional-only-test-secret';
  db = (await import('./database.js')).db;
  const seed = await import('./staff-seed.js'); await seed.seedDevelopmentStaff();
  app = (await import('./app.js')).app;
}, 60000);
afterAll(() => { db.close(); rmSync(dir, {recursive: true, force: true}); });

describe('calculator access', () => {
  it('refuses anonymous callers', async () => {
    for (const [path, body] of calls) expect((await request(app).post(path).send(body)).status).toBe(401);
    expect((await request(app).post('/api/calculators/unknown').send(deposit)).status).toBe(401);
  });

  it('keeps the staff routes closed to customers, who use their own portal routes', async () => {
    const customer = request.agent(app);
    expect([200, 201]).toContain((await customer.post('/api/portal/register').send({fullName: 'Fictional Customer', email: 'calc-customer@fictional.test', password: 'FictionalPass!2026'})).status);
    expect((await customer.get('/api/portal/me')).status).toBe(200);
    for (const [path, body] of calls) expect((await customer.post(path).send(body)).status).toBe(401);
    // The portal routes need a customer sign-in.
    const portalPath = (path: string) => path.replace('/api/calculators', '/api/portal/calculators');
    for (const [path, body] of calls) expect((await request(app).post(portalPath(path)).send(body)).status).toBe(401);
    const estimate = await customer.post('/api/portal/calculators/emi').send(emi);
    expect(estimate.status).toBe(200); expect(estimate.body.monthlyPayment).toBeGreaterThan(0);
    for (const kind of ['fd', 'rd']) { const r = await customer.post(`/api/portal/calculators/${kind}`).send(deposit); expect(r.status).toBe(200); expect(r.body.maturity).toBeGreaterThan(0); }
    expect((await customer.post('/api/portal/calculators/emi').send({principal: -1, annualPercent: 12, months: 12})).status).toBe(400);
    expect((await customer.post('/api/portal/calculators/unknown').send(deposit)).status).toBe(404);
    // Customer and staff results come from the same calculation.
    const staff = request.agent(app);
    expect((await staff.post('/api/staff/login').send({email: 'admin@finora.test', password: 'DemoAdmin!2026'})).status).toBe(200);
    expect((await staff.post('/api/calculators/emi').send(emi)).body).toEqual(estimate.body);
    // A staff session is not a customer session.
    expect((await staff.post('/api/portal/calculators/emi').send(emi)).status).toBe(401);
    // Signing out of the portal ends access.
    expect((await customer.post('/api/portal/logout').send({})).status).toBe(200);
    expect((await customer.post('/api/portal/calculators/emi').send(emi)).status).toBe(401);
  });

  it('works for signed-in staff of any role and stops when the account is suspended', async () => {
    const admin = request.agent(app);
    expect((await admin.post('/api/staff/login').send({email: 'admin@finora.test', password: 'DemoAdmin!2026'})).status).toBe(200);
    const result = await admin.post('/api/calculators/emi').send(emi);
    expect(result.status).toBe(200); expect(result.body.monthlyPayment).toBeGreaterThan(0);
    expect((await admin.post('/api/calculators/fd').send(deposit)).status).toBe(200);
    expect((await admin.post('/api/calculators/rd').send(deposit)).status).toBe(200);
    expect((await admin.post('/api/calculators/emi').send({principal: -1, annualPercent: 12, months: 12})).status).toBe(400);
    // A read-only viewer is still staff.
    expect((await admin.post('/api/staff/users').send({fullName: 'Fictional Viewer', email: 'calc-viewer@fictional.test', password: 'DemoAdmin!2026', branchId: 1, role: 'VIEWER'})).status).toBe(201);
    const viewer = request.agent(app);
    expect((await viewer.post('/api/staff/login').send({email: 'calc-viewer@fictional.test', password: 'DemoAdmin!2026'})).status).toBe(200);
    expect((await viewer.post('/api/calculators/emi').send(emi)).status).toBe(200);
    const viewerId = (db.prepare("SELECT id FROM users WHERE email='calc-viewer@fictional.test'").get() as {id: number}).id;
    db.prepare("UPDATE users SET status='SUSPENDED' WHERE id=?").run(viewerId);
    expect((await viewer.post('/api/calculators/emi').send(emi)).status).toBe(401);
    // Signing out ends access.
    expect((await admin.post('/api/staff/logout').send({})).status).toBe(200);
    expect((await admin.post('/api/calculators/emi').send(emi)).status).toBe(401);
  });
});
