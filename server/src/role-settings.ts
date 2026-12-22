// Role and permission settings. Built-in roles are shared by every institution and are read-only here;
// an institution defines its own custom roles, each with its own permission set. Every change is
// validated and written inside one immediate transaction together with an immutable audit row.
import type {Router, RequestHandler, Response} from 'express';
import {z} from 'zod';
import {db} from './database.js';
import {staffRepo, type StaffIdentity} from './staff-repository.js';
import type {StaffRequest} from './staff.js';

const MAX_CUSTOM_ROLES = 50;
const groups: [string, RegExp][] = [
  ['Customers & KYC', /^(customers|kyc)\./],
  ['Staff & access', /^(staff|roles)\./],
  ['Loan products', /^loan_products\./],
  ['Loan applications & credit', /^(loan_applications|credit|portal_links|portal_loan_requests)\./],
  ['Sanctions', /^sanctions\./],
  ['Loan accounts', /^loan_accounts\./],
];
export const permissionGroup = (code: string) => groups.find(([, pattern]) => pattern.test(code))?.[0] ?? 'Other';

type RoleRow = {id: number; code: string; name: string | null; description: string | null; companyId: number | null; revision: number};
const roleColumns = 'id,code,name,description,company_id AS companyId,revision';
const titleCase = (code: string) => code.toLowerCase().split('_').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
const permissionsOf = (roleId: number) => (db.prepare('SELECT p.code FROM permissions p JOIN role_permissions rp ON rp.permission_id=p.id WHERE rp.role_id=? ORDER BY p.code').all(roleId) as {code: string}[]).map(row => row.code);

function present(row: RoleRow, companyId: number) {
  const staffCount = (db.prepare('SELECT count(*) n FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.role_id=? AND u.company_id=?').get(row.id, companyId) as {n: number}).n;
  return {id: row.id, code: row.code, name: row.name || titleCase(row.code), description: row.description || '', builtIn: row.companyId === null, revision: row.revision, permissions: permissionsOf(row.id), staffCount};
}
function visibleRoles(companyId: number) {
  return (db.prepare(`SELECT ${roleColumns} FROM roles WHERE company_id IS NULL OR company_id=? ORDER BY company_id IS NOT NULL, COALESCE(name,code) COLLATE NOCASE`).all(companyId) as RoleRow[]).map(row => present(row, companyId));
}

const permissionList = z.array(z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/).max(80)).max(200).refine(list => new Set(list).size === list.length, 'Duplicate permission');
const text = {name: z.string().trim().min(2).max(60).regex(/[A-Za-z0-9]/), description: z.string().trim().max(200).default('')};
const createInput = z.object({...text, permissions: permissionList}).strict();
const updateInput = z.object({...text, permissions: permissionList, expectedRevision: z.number().int().positive()}).strict();
const deleteInput = z.object({expectedRevision: z.number().int().positive()}).strict();

class RoleError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const fail = (status: number, code: string, message: string): never => { throw new RoleError(status, code, message); };

/** Re-read the signed-in staff member inside the write transaction so a concurrent suspension or role change is honoured. */
function writeActor(req: StaffRequest): StaffIdentity {
  const session = db.prepare('SELECT 1 FROM staff_sessions WHERE id_hash=? AND user_id=? AND expires_at>?').get(req.sessionHash, req.staff!.id, Math.floor(Date.now() / 1000));
  const actor = staffRepo.get(req.staff!.id);
  if (!session || !actor || actor.status !== 'ACTIVE') return fail(401, 'AUTH', 'Staff sign-in required.');
  if (!actor.permissions.includes('roles.manage')) return fail(403, 'FORBIDDEN', 'Permission denied.');
  return actor;
}
function knownPermissions(codes: string[]) {
  const find = db.prepare('SELECT id FROM permissions WHERE code=?');
  return codes.map(code => { const row = find.get(code) as {id: number} | undefined; if (!row) return fail(400, 'INVALID', 'Unknown permission.'); return {code, id: row.id}; });
}
function assertName(companyId: number, name: string, exceptId: number | null) {
  const builtIn = (db.prepare(`SELECT ${roleColumns} FROM roles WHERE company_id IS NULL`).all() as RoleRow[]).some(row => (row.name || titleCase(row.code)).toLowerCase() === name.toLowerCase() || row.code.toLowerCase() === name.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  const taken = db.prepare('SELECT 1 FROM roles WHERE company_id=? AND lower(name)=lower(?) AND id IS NOT ?').get(companyId, name, exceptId);
  if (builtIn || taken) fail(409, 'DUPLICATE', 'A role with this name already exists.');
}
function newCode(companyId: number, name: string) {
  const slug = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'ROLE';
  const exists = db.prepare('SELECT 1 FROM roles WHERE code=?');
  for (const candidate of [slug, `${slug}_C${companyId}`]) if (!exists.get(candidate)) return candidate;
  for (let n = 2; n < 1000; n++) { const candidate = `${slug}_C${companyId}_${n}`; if (!exists.get(candidate)) return candidate; }
  return fail(409, 'DUPLICATE', 'A role with this name already exists.');
}
function ownRole(actor: StaffIdentity, id: number): RoleRow {
  const row = db.prepare(`SELECT ${roleColumns} FROM roles WHERE id=?`).get(id) as RoleRow | undefined;
  if (!row || (row.companyId !== null && row.companyId !== actor.companyId)) return fail(404, 'NOT_FOUND', 'Role not found.');
  if (row.companyId === null) return fail(409, 'BUILT_IN', 'Built-in roles cannot be changed. Duplicate the role and change the copy.');
  return row;
}
const audit = (actor: StaffIdentity, role: {id: number; code: string; name: string}, action: string, revision: number, detail: unknown) =>
  db.prepare('INSERT INTO role_change_audit(company_id,actor_user_id,role_id,role_code,role_name,action,revision,detail) VALUES (?,?,?,?,?,?,?,?)').run(actor.companyId, actor.id, role.id, role.code, role.name, action, revision, JSON.stringify(detail));

function send(res: Response, error: unknown, fallback: string) {
  if (error instanceof RoleError) { res.status(error.status).json({error: error.message, code: error.code}); return; }
  res.status(500).json({error: fallback});
}

export function mountRoleSettings(router: Router, requireStaff: RequestHandler, requirePermission: (permission: string) => RequestHandler) {
  router.get('/roles', requireStaff, requirePermission('roles.read'), (req: StaffRequest, res) => {
    const actor = req.staff!;
    const permissions = (/* workspace.* belonged to the removed demo workspace and no longer grants anything, so it is not offered. */ db.prepare("SELECT code,description FROM permissions WHERE code NOT LIKE 'workspace.%' ORDER BY code").all() as {code: string; description: string | null}[]).map(p => ({code: p.code, description: p.description || '', group: permissionGroup(p.code)}));
    res.json({roles: visibleRoles(actor.companyId), permissions, groups: [...groups.map(([title]) => title), 'Other'].filter(title => permissions.some(p => p.group === title)), canManage: actor.permissions.includes('roles.manage'), grantable: actor.permissions, ownRoles: actor.roles});
  });

  router.get('/roles/history', requireStaff, requirePermission('roles.read'), (req: StaffRequest, res) => {
    const actor = req.staff!, names = actor.permissions.includes('staff.read');
    const rows = db.prepare('SELECT a.id,a.role_id AS roleId,a.role_code AS roleCode,a.role_name AS roleName,a.action,a.revision,a.detail,a.actor_user_id AS actorId,p.full_name AS actorName,a.created_at AS createdAt FROM role_change_audit a LEFT JOIN staff_profiles p ON p.user_id=a.actor_user_id WHERE a.company_id=? ORDER BY a.id DESC LIMIT 100').all(actor.companyId) as {detail: string; actorName: string | null; createdAt: string}[];
    res.json({history: rows.map(row => ({...row, detail: JSON.parse(row.detail), actorName: names ? row.actorName : null, createdAt: row.createdAt.replace(' ', 'T') + 'Z'}))});
  });

  router.post('/roles', requireStaff, requirePermission('roles.manage'), (req: StaffRequest, res) => {
    const parsed = createInput.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({error: 'Enter a role name (2 to 60 characters) and choose valid permissions.', code: 'INVALID'}); return; }
    try {
      const role = db.transaction(() => {
        const actor = writeActor(req), {name, description, permissions} = parsed.data;
        const wanted = knownPermissions(permissions);
        if (wanted.some(p => !actor.permissions.includes(p.code))) fail(403, 'ESCALATION', 'You can only grant permissions that you hold yourself.');
        assertName(actor.companyId, name, null);
        if ((db.prepare('SELECT count(*) n FROM roles WHERE company_id=?').get(actor.companyId) as {n: number}).n >= MAX_CUSTOM_ROLES) fail(409, 'LIMIT', `An institution can have at most ${MAX_CUSTOM_ROLES} custom roles.`);
        const code = newCode(actor.companyId, name);
        const id = Number(db.prepare('INSERT INTO roles(code,description,company_id,name,revision) VALUES (?,?,?,?,1)').run(code, description, actor.companyId, name).lastInsertRowid);
        const link = db.prepare('INSERT INTO role_permissions(role_id,permission_id) VALUES (?,?)');
        for (const p of wanted) link.run(id, p.id);
        audit(actor, {id, code, name}, 'role.created', 1, {description, permissions: wanted.map(p => p.code).sort()});
        return present(db.prepare(`SELECT ${roleColumns} FROM roles WHERE id=?`).get(id) as RoleRow, actor.companyId);
      }).immediate();
      res.status(201).json({role});
    } catch (error) { send(res, error, 'Unable to create the role.'); }
  });

  router.put('/roles/:id', requireStaff, requirePermission('roles.manage'), (req: StaffRequest, res) => {
    const id = Number(req.params.id), parsed = updateInput.safeParse(req.body);
    if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) { res.status(400).json({error: 'Enter a role name (2 to 60 characters) and choose valid permissions.', code: 'INVALID'}); return; }
    try {
      const role = db.transaction(() => {
        const actor = writeActor(req), row = ownRole(actor, id), {name, description, permissions, expectedRevision} = parsed.data;
        if (actor.roles.includes(row.code)) fail(409, 'OWN_ROLE', 'You cannot change a role that is assigned to your own account.');
        if (row.revision !== expectedRevision) fail(409, 'STALE', 'This role was changed by someone else. Reload and try again.');
        const before = permissionsOf(id), wanted = knownPermissions(permissions);
        const added = wanted.filter(p => !before.includes(p.code)), removed = before.filter(code => !wanted.some(p => p.code === code));
        if (added.some(p => !actor.permissions.includes(p.code))) fail(403, 'ESCALATION', 'You can only grant permissions that you hold yourself.');
        if (name.toLowerCase() !== (row.name || '').toLowerCase()) assertName(actor.companyId, name, id);
        const changed = name !== row.name || description !== (row.description || '') || added.length > 0 || removed.length > 0;
        if (!changed) return present(row, actor.companyId);
        const revision = row.revision + 1;
        if (db.prepare('UPDATE roles SET name=?,description=?,revision=? WHERE id=? AND revision=?').run(name, description, revision, id, row.revision).changes !== 1) fail(409, 'STALE', 'This role was changed by someone else. Reload and try again.');
        const unlink = db.prepare('DELETE FROM role_permissions WHERE role_id=? AND permission_id=(SELECT id FROM permissions WHERE code=?)'), link = db.prepare('INSERT INTO role_permissions(role_id,permission_id) VALUES (?,?)');
        for (const code of removed) unlink.run(id, code);
        for (const p of added) link.run(id, p.id);
        audit(actor, {id, code: row.code, name}, 'role.updated', revision, {name: name === row.name ? undefined : {from: row.name, to: name}, description: description === (row.description || '') ? undefined : {from: row.description || '', to: description}, added: added.map(p => p.code).sort(), removed: removed.sort()});
        return present(db.prepare(`SELECT ${roleColumns} FROM roles WHERE id=?`).get(id) as RoleRow, actor.companyId);
      }).immediate();
      res.json({role});
    } catch (error) { send(res, error, 'Unable to save the role.'); }
  });

  router.post('/roles/:id/delete', requireStaff, requirePermission('roles.manage'), (req: StaffRequest, res) => {
    const id = Number(req.params.id), parsed = deleteInput.safeParse(req.body);
    if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) { res.status(400).json({error: 'Invalid request.', code: 'INVALID'}); return; }
    try {
      db.transaction(() => {
        const actor = writeActor(req), row = ownRole(actor, id);
        if (row.revision !== parsed.data.expectedRevision) fail(409, 'STALE', 'This role was changed by someone else. Reload and try again.');
        if (db.prepare('SELECT 1 FROM user_roles WHERE role_id=?').get(id)) fail(409, 'IN_USE', 'This role is assigned to staff. Move them to another role first.');
        const permissions = permissionsOf(id);
        db.prepare('DELETE FROM role_permissions WHERE role_id=?').run(id);
        db.prepare('DELETE FROM roles WHERE id=?').run(id);
        audit(actor, {id, code: row.code, name: row.name || row.code}, 'role.deleted', row.revision + 1, {description: row.description || '', permissions});
      }).immediate();
      res.json({ok: true});
    } catch (error) { send(res, error, 'Unable to delete the role.'); }
  });
}
