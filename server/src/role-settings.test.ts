// Registered tests for role and permission settings. Every case runs through the real HTTP handlers
// against an isolated temporary SQLite database, inside a savepoint that is rolled back afterwards.
// All people and institutions are fictional.
import {beforeAll, beforeEach, afterEach, afterAll, describe, it, expect} from 'vitest';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import request from 'supertest';
import type {Express} from 'express';
import argon2 from 'argon2';

type Agent = ReturnType<typeof request.agent>;
let db: typeof import('./database.js').db, app: Express, dir: string;
let admin: Agent, officer: Agent, foreign: Agent;
let adminId: number, officerId: number, foreignCompany: number;
const password = 'DemoAdmin!2026';
const one = <T,>(sql: string, ...args: unknown[]) => db.prepare(sql).get(...args) as T;
const count = (table: string) => one<{n: number}>(`SELECT count(*) n FROM ${table}`).n;

async function login(email: string) {
  const agent = request.agent(app);
  expect((await agent.post('/api/staff/login').send({email, password})).status).toBe(200);
  return agent;
}
const create = (agent: Agent, name: string, permissions: string[], description = 'Fictional role') => agent.post('/api/staff/roles').send({name, description, permissions});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'finora-roles-'));
  process.env.SQLITE_PATH = join(dir, 'test.sqlite'); process.env.JWT_SECRET = 'fictional-only-test-secret';
  db = (await import('./database.js')).db;
  const seed = await import('./staff-seed.js'); await seed.seedDevelopmentStaff(); seed.assignLegacyDemoScope();
  app = (await import('./app.js')).app;
  // A second institution with its own administrator.
  const hash = await argon2.hash(password, {type: argon2.argon2id});
  foreignCompany = Number(db.prepare('INSERT INTO companies(legal_name) VALUES (?)').run('Fictional Other Institution').lastInsertRowid);
  const branch = Number(db.prepare('INSERT INTO branches(company_id,code,name) VALUES (?,?,?)').run(foreignCompany, 'OTH-1', 'Other Branch').lastInsertRowid);
  const user = Number(db.prepare('INSERT INTO users(company_id,branch_id,email,password_hash,status) VALUES (?,?,?,?,?)').run(foreignCompany, branch, 'foreign-admin@finora.test', hash, 'ACTIVE').lastInsertRowid);
  db.prepare('INSERT INTO staff_profiles(user_id,full_name) VALUES (?,?)').run(user, 'Fictional Foreign Admin');
  db.prepare("INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE code='ADMIN'").run(user);
  admin = await login('admin@finora.test'); officer = await login('officer@finora.test'); foreign = await login('foreign-admin@finora.test');
  adminId = one<{id: number}>("SELECT id FROM users WHERE email='admin@finora.test'").id;
  officerId = one<{id: number}>("SELECT id FROM users WHERE email='officer@finora.test'").id;
}, 60000);
beforeEach(() => db.exec('SAVEPOINT role_case'));
afterEach(() => db.exec('ROLLBACK TO role_case; RELEASE role_case'));
afterAll(() => { db.close(); rmSync(dir, {recursive: true, force: true}); });

describe('role and permission settings', () => {
  it('lists built-in roles with grouped permissions and hides management from staff without roles.manage', async () => {
    const r = await admin.get('/api/staff/roles');
    expect(r.status).toBe(200);
    expect(r.body.roles.map((x: {code: string}) => x.code)).toEqual(['ADMIN', 'BRANCH_OFFICER', 'VIEWER']);
    expect(r.body.roles.every((x: {builtIn: boolean}) => x.builtIn)).toBe(true);
    expect(r.body.canManage).toBe(true);
    expect(r.body.permissions.find((p: {code: string}) => p.code === 'customers.read').group).toBe('Customers & KYC');
    expect(r.body.permissions.find((p: {code: string}) => p.code === 'roles.manage').group).toBe('Staff & access');
    expect(r.body.permissions.every((p: {group: string}) => p.group !== 'Other')).toBe(true);
    // Permissions of the removed demo workspace are no longer offered.
    expect(r.body.permissions.some((p: {code: string}) => p.code.startsWith('workspace.'))).toBe(false);
    // Branch officers do not hold roles.read: the settings are not readable or writable for them.
    expect((await officer.get('/api/staff/roles')).status).toBe(403);
    expect((await create(officer, 'Fictional Sneaky', ['staff.read'])).status).toBe(403);
    expect((await request(app).get('/api/staff/roles')).status).toBe(401);
  });

  it('creates a custom role with its own permissions, audits it and makes it assignable to staff', async () => {
    const auditBefore = count('role_change_audit');
    const r = await create(admin, 'Loan Desk', ['customers.read', 'loan_applications.read', 'loan_applications.create']);
    expect(r.status).toBe(201);
    expect(r.body.role).toMatchObject({code: 'LOAN_DESK', name: 'Loan Desk', builtIn: false, revision: 1, staffCount: 0});
    expect(r.body.role.permissions).toEqual(['customers.read', 'loan_applications.create', 'loan_applications.read']);
    expect(count('role_change_audit')).toBe(auditBefore + 1);
    expect(one<{action: string; actor_user_id: number}>('SELECT action,actor_user_id FROM role_change_audit ORDER BY id DESC LIMIT 1')).toEqual({action: 'role.created', actor_user_id: adminId});
    const config = await admin.get('/api/staff/configuration');
    expect(config.body.roles).toContainEqual({code: 'LOAN_DESK', description: 'Loan Desk'});
    // Assign it: the officer's effective permissions become exactly the role's permissions, immediately.
    const assigned = await admin.patch(`/api/staff/users/${officerId}/access`).send({branchId: 1, status: 'ACTIVE', role: 'LOAN_DESK'});
    expect(assigned.status).toBe(200);
    expect(assigned.body.user.roles).toEqual(['LOAN_DESK']);
    expect(assigned.body.user.permissions).toEqual(['customers.read', 'loan_applications.create', 'loan_applications.read']);
    const again = await login('officer@finora.test');
    expect((await again.get('/api/staff/customers')).status).toBe(200);
    expect((await again.get('/api/staff/users')).status).toBe(403);
  });

  it('applies permission changes to signed-in staff at once and records what was added and removed', async () => {
    const made = (await create(admin, 'Front Office', ['customers.read'])).body.role;
    await admin.patch(`/api/staff/users/${officerId}/access`).send({branchId: 1, status: 'ACTIVE', role: made.code});
    const session = await login('officer@finora.test');
    expect((await session.get('/api/staff/users')).status).toBe(403);
    const r = await admin.put(`/api/staff/roles/${made.id}`).send({name: 'Front Office Team', description: 'Fictional', permissions: ['staff.read'], expectedRevision: 1});
    expect(r.status).toBe(200);
    expect(r.body.role).toMatchObject({name: 'Front Office Team', code: made.code, revision: 2, permissions: ['staff.read'], staffCount: 1});
    expect((await session.get('/api/staff/users')).status).toBe(200);
    expect((await session.get('/api/staff/customers')).status).toBe(403);
    const audit = one<{detail: string; revision: number}>("SELECT detail,revision FROM role_change_audit WHERE action='role.updated' ORDER BY id DESC LIMIT 1");
    expect(audit.revision).toBe(2);
    expect(JSON.parse(audit.detail)).toMatchObject({name: {from: 'Front Office', to: 'Front Office Team'}, added: ['staff.read'], removed: ['customers.read']});
    const history = await admin.get('/api/staff/roles/history');
    expect(history.body.history.slice(0, 2).map((h: {action: string}) => h.action)).toEqual(['role.updated', 'role.created']);
    expect(history.body.history[0].actorName).toBe('Demo Administrator');
  });

  it('rejects a stale revision and writes nothing for an unchanged save', async () => {
    const made = (await create(admin, 'Stale Check', ['customers.read'])).body.role;
    const body = {name: 'Stale Check', description: 'Fictional role', permissions: ['customers.read', 'staff.read']};
    expect((await admin.put(`/api/staff/roles/${made.id}`).send({...body, expectedRevision: 1})).status).toBe(200);
    const auditBefore = count('role_change_audit');
    const stale = await admin.put(`/api/staff/roles/${made.id}`).send({...body, permissions: [], expectedRevision: 1});
    expect(stale.status).toBe(409); expect(stale.body.code).toBe('STALE');
    const same = await admin.put(`/api/staff/roles/${made.id}`).send({...body, expectedRevision: 2});
    expect(same.status).toBe(200); expect(same.body.role.revision).toBe(2);
    expect(count('role_change_audit')).toBe(auditBefore);
    expect((await admin.post(`/api/staff/roles/${made.id}/delete`).send({expectedRevision: 1})).body.code).toBe('STALE');
  });

  it('never lets a manager grant a permission they do not hold', async () => {
    // A custom role that can manage roles but holds only a few permissions.
    const limited = (await create(admin, 'Role Keeper', ['roles.read', 'roles.manage', 'staff.read'])).body.role;
    const target = (await create(admin, 'Target Role', ['staff.read', 'customers.read'])).body.role;
    await admin.patch(`/api/staff/users/${officerId}/access`).send({branchId: 1, status: 'ACTIVE', role: limited.code});
    const keeper = await login('officer@finora.test');
    const escalate = await create(keeper, 'Fictional Power', ['staff.read', 'staff.manage']);
    expect(escalate.status).toBe(403); expect(escalate.body.code).toBe('ESCALATION');
    const add = await keeper.put(`/api/staff/roles/${target.id}`).send({name: 'Target Role', description: '', permissions: ['staff.read', 'customers.read', 'sanctions.approve'], expectedRevision: 1});
    expect(add.status).toBe(403); expect(add.body.code).toBe('ESCALATION');
    // Keeping a permission the manager lacks is allowed; removing one and adding a held one works.
    const ok = await keeper.put(`/api/staff/roles/${target.id}`).send({name: 'Target Role', description: '', permissions: ['customers.read', 'roles.read'], expectedRevision: 1});
    expect(ok.status).toBe(200); expect(ok.body.role.permissions).toEqual(['customers.read', 'roles.read']);
    // A manager cannot change the role assigned to their own account.
    const own = await keeper.put(`/api/staff/roles/${limited.id}`).send({name: 'Role Keeper', description: '', permissions: ['roles.read', 'roles.manage'], expectedRevision: 1});
    expect(own.status).toBe(409); expect(own.body.code).toBe('OWN_ROLE');
    expect(one<{n: number}>("SELECT count(*) n FROM roles WHERE name='Fictional Power'").n).toBe(0);
  });

  it('keeps built-in roles read-only through the API', async () => {
    const viewer = one<{id: number; revision: number}>("SELECT id,revision FROM roles WHERE code='VIEWER'");
    const before = one<{n: number}>('SELECT count(*) n FROM role_permissions WHERE role_id=?', viewer.id).n;
    const put = await admin.put(`/api/staff/roles/${viewer.id}`).send({name: 'Viewer', description: '', permissions: ['staff.manage'], expectedRevision: viewer.revision});
    expect(put.status).toBe(409); expect(put.body.code).toBe('BUILT_IN');
    expect((await admin.post(`/api/staff/roles/${viewer.id}/delete`).send({expectedRevision: viewer.revision})).body.code).toBe('BUILT_IN');
    expect(one<{n: number}>('SELECT count(*) n FROM role_permissions WHERE role_id=?', viewer.id).n).toBe(before);
    expect(() => db.prepare('DELETE FROM roles WHERE id=?').run(viewer.id)).toThrow(/built-in roles cannot be deleted/);
  });

  it('rejects duplicate names, built-in names, unknown permissions and malformed input without writing', async () => {
    expect((await create(admin, 'Collections', ['customers.read'])).status).toBe(201);
    const rolesBefore = count('roles'), auditBefore = count('role_change_audit');
    expect((await create(admin, 'collections', [])).body.code).toBe('DUPLICATE');
    expect((await create(admin, 'Admin', [])).body.code).toBe('DUPLICATE');
    expect((await create(admin, 'Branch Officer', [])).body.code).toBe('DUPLICATE');
    expect((await create(admin, 'Ghost', ['made.up'])).status).toBe(400);
    expect((await create(admin, 'X', [])).status).toBe(400);
    expect((await create(admin, '!!!', [])).status).toBe(400);
    expect((await create(admin, 'Twice', ['staff.read', 'staff.read'])).status).toBe(400);
    expect((await admin.post('/api/staff/roles').send({name: 'Extra', description: '', permissions: [], companyId: 2})).status).toBe(400);
    expect(count('roles')).toBe(rolesBefore); expect(count('role_change_audit')).toBe(auditBefore);
  });

  it('isolates custom roles between institutions', async () => {
    const mine = (await create(admin, 'North Team', ['customers.read'])).body.role;
    const theirs = await foreign.get('/api/staff/roles');
    expect(theirs.body.roles.map((x: {code: string}) => x.code)).toEqual(['ADMIN', 'BRANCH_OFFICER', 'VIEWER']);
    expect((await foreign.put(`/api/staff/roles/${mine.id}`).send({name: 'Taken', description: '', permissions: [], expectedRevision: 1})).status).toBe(404);
    expect((await foreign.post(`/api/staff/roles/${mine.id}/delete`).send({expectedRevision: 1})).status).toBe(404);
    expect((await foreign.get('/api/staff/roles/history')).body.history).toEqual([]);
    expect((await foreign.get('/api/staff/configuration')).body.roles.map((x: {code: string}) => x.code)).toEqual(['ADMIN', 'BRANCH_OFFICER', 'VIEWER']);
    // The other institution can use the same name; it gets its own role and code.
    const same = await create(foreign, 'North Team', ['staff.read']);
    expect(same.status).toBe(201); expect(same.body.role.code).toBe(`NORTH_TEAM_C${foreignCompany}`);
    // Neither the API nor direct SQL can give one institution's role to another institution's staff.
    const foreignUser = one<{id: number}>("SELECT id FROM users WHERE email='foreign-admin@finora.test'").id;
    expect(() => db.prepare('INSERT INTO user_roles(user_id,role_id) VALUES (?,?)').run(foreignUser, mine.id)).toThrow(/another institution/);
    const made = await foreign.post('/api/staff/users').send({fullName: 'Fictional Cross', email: 'cross@finora.test', password, branchId: one<{id: number}>('SELECT id FROM branches WHERE company_id=?', foreignCompany).id, role: mine.code});
    expect(made.status).toBe(400);
    expect(one<{n: number}>("SELECT count(*) n FROM users WHERE email='cross@finora.test'").n).toBe(0);
  });

  it('deletes only unused custom roles and keeps the audit record', async () => {
    const made = (await create(admin, 'Short Lived', ['customers.read'])).body.role;
    await admin.patch(`/api/staff/users/${officerId}/access`).send({branchId: 1, status: 'ACTIVE', role: made.code});
    const inUse = await admin.post(`/api/staff/roles/${made.id}/delete`).send({expectedRevision: 1});
    expect(inUse.status).toBe(409); expect(inUse.body.code).toBe('IN_USE');
    expect(() => db.prepare('DELETE FROM roles WHERE id=?').run(made.id)).toThrow(/assigned to staff/);
    await admin.patch(`/api/staff/users/${officerId}/access`).send({branchId: 1, status: 'ACTIVE', role: 'BRANCH_OFFICER'});
    expect((await admin.post(`/api/staff/roles/${made.id}/delete`).send({expectedRevision: 1})).status).toBe(200);
    expect(one<{n: number}>('SELECT count(*) n FROM roles WHERE id=?', made.id).n).toBe(0);
    expect(one<{n: number}>('SELECT count(*) n FROM role_permissions WHERE role_id=?', made.id).n).toBe(0);
    const last = one<{action: string; role_name: string; detail: string}>('SELECT action,role_name,detail FROM role_change_audit ORDER BY id DESC LIMIT 1');
    expect(last.action).toBe('role.deleted'); expect(last.role_name).toBe('Short Lived');
    expect(JSON.parse(last.detail).permissions).toEqual(['customers.read']);
    expect((await admin.get('/api/staff/roles')).body.roles.some((x: {id: number}) => x.id === made.id)).toBe(false);
  });

  it('keeps the audit trail immutable and role identity fixed under direct SQL', async () => {
    const made = (await create(admin, 'Immutable Check', [])).body.role;
    const audit = one<{id: number}>('SELECT id FROM role_change_audit ORDER BY id DESC LIMIT 1').id;
    expect(() => db.prepare("UPDATE role_change_audit SET action='role.deleted' WHERE id=?").run(audit)).toThrow(/immutable/);
    expect(() => db.prepare('DELETE FROM role_change_audit WHERE id=?').run(audit)).toThrow(/immutable/);
    expect(() => db.prepare("UPDATE roles SET code='OTHER' WHERE id=?").run(made.id)).toThrow(/immutable/);
    expect(() => db.prepare('UPDATE roles SET company_id=? WHERE id=?').run(foreignCompany, made.id)).toThrow(/immutable/);
    expect(() => db.prepare('INSERT INTO role_change_audit(company_id,actor_user_id,role_id,role_code,role_name,action,revision,detail) VALUES (?,?,?,?,?,?,?,?)').run(foreignCompany, adminId, made.id, made.code, 'x', 'role.updated', 2, '{}')).toThrow(/outside the institution/);
  });

  it('rolls back the whole change when the audit write fails', async () => {
    const made = (await create(admin, 'Rollback Check', ['customers.read'])).body.role;
    db.exec("CREATE TEMP TRIGGER fail_role_audit BEFORE INSERT ON role_change_audit BEGIN SELECT RAISE(ABORT,'injected failure'); END");
    try {
      const rolesBefore = count('roles');
      expect((await create(admin, 'Never Saved', ['staff.read'])).status).toBe(500);
      expect(count('roles')).toBe(rolesBefore);
      expect((await admin.put(`/api/staff/roles/${made.id}`).send({name: 'Changed', description: '', permissions: ['staff.read'], expectedRevision: 1})).status).toBe(500);
      expect(one<{name: string; revision: number}>('SELECT name,revision FROM roles WHERE id=?', made.id)).toEqual({name: 'Rollback Check', revision: 1});
      expect((await admin.get('/api/staff/roles')).body.roles.find((x: {id: number}) => x.id === made.id).permissions).toEqual(['customers.read']);
    } finally { db.exec('DROP TRIGGER fail_role_audit'); }
  });
});
