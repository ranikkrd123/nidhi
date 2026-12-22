import {useEffect, useMemo, useState} from 'react';
import axios from 'axios';
import {Copy, Plus, ShieldCheck, Trash2} from 'lucide-react';

type Role = {id: number; code: string; name: string; description: string; builtIn: boolean; revision: number; permissions: string[]; staffCount: number};
type Permission = {code: string; description: string; group: string};
type HistoryItem = {id: number; roleName: string; action: string; revision: number; actorName: string | null; createdAt: string; detail: {name?: {from: string; to: string}; added?: string[]; removed?: string[]; permissions?: string[]}};
type Settings = {roles: Role[]; permissions: Permission[]; groups: string[]; canManage: boolean; grantable: string[]; ownRoles: string[]};
type Draft = {id: number | null; name: string; description: string; permissions: string[]; revision: number};

const message = (e: unknown) => (axios.isAxiosError(e) && typeof e.response?.data?.error === 'string' ? e.response.data.error : 'Request failed or service unavailable.');
const actionLabel: Record<string, string> = {'role.created': 'Created', 'role.updated': 'Changed', 'role.deleted': 'Deleted'};

export function RolePermissions({onChanged}: {onChanged?: () => void}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [selected, setSelected] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function load(select?: number | null) {
    try {
      const [r, h] = await Promise.all([axios.get('/api/staff/roles'), axios.get('/api/staff/roles/history')]);
      const data = r.data as Settings;
      setSettings(data); setHistory(h.data.history);
      const id = select === undefined ? (typeof selected === 'number' && data.roles.some(x => x.id === selected) ? selected : data.roles[0]?.id ?? null) : select ?? data.roles[0]?.id ?? null;
      open(data, id);
    } catch (e) { setError(message(e)); }
  }
  function open(data: Settings, id: number | null) {
    const role = data.roles.find(x => x.id === id);
    setSelected(role ? role.id : null); setConfirmDelete(false);
    setDraft(role ? {id: role.id, name: role.name, description: role.description, permissions: [...role.permissions], revision: role.revision} : null);
  }
  function startNew(from?: Role) {
    if (!settings) return;
    setError(''); setNotice(''); setSelected('new'); setConfirmDelete(false);
    setDraft({id: null, name: from ? `${from.name} copy` : '', description: from ? from.description : '', permissions: from ? from.permissions.filter(p => settings.grantable.includes(p)) : [], revision: 0});
  }
  useEffect(() => { load(); }, []);

  const role = settings && typeof selected === 'number' ? settings.roles.find(x => x.id === selected) : undefined;
  const isNew = selected === 'new';
  const ownRole = Boolean(role && settings?.ownRoles.includes(role.code));
  const editable = Boolean(settings?.canManage && draft && (isNew || (role && !role.builtIn && !ownRole)));
  const original = role?.permissions ?? [];
  const dirty = useMemo(() => Boolean(draft && (isNew || !role || draft.name !== role.name || draft.description !== role.description || draft.permissions.length !== role.permissions.length || draft.permissions.some(p => !role.permissions.includes(p)))), [draft, role, isNew]);

  if (!settings) return <section className="staff-table-card staff-anchor" id="roles-permissions"><div className="staff-table-title"><div><div className="staff-eyebrow">ACCESS SETTINGS</div><h2>Roles and permissions</h2></div></div>{error ? <div className="staff-error" role="alert">{error}</div> : <div className="staff-empty">Loading roles…</div>}</section>;

  const canToggle = (code: string) => editable && (settings.grantable.includes(code) || original.includes(code));
  const toggle = (code: string) => setDraft(d => d && {...d, permissions: d.permissions.includes(code) ? d.permissions.filter(p => p !== code) : [...d.permissions, code]});
  const setGroup = (codes: string[], on: boolean) => setDraft(d => d && {...d, permissions: on ? [...new Set([...d.permissions, ...codes.filter(c => settings.grantable.includes(c))])] : d.permissions.filter(p => !codes.includes(p) || !canToggle(p))});

  async function save() {
    if (!draft) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const body = {name: draft.name.trim(), description: draft.description.trim(), permissions: draft.permissions};
      const r = draft.id === null ? await axios.post('/api/staff/roles', body) : await axios.put(`/api/staff/roles/${draft.id}`, {...body, expectedRevision: draft.revision});
      setNotice(draft.id === null ? `Role “${r.data.role.name}” created.` : `Role “${r.data.role.name}” saved. Changes apply to its staff immediately.`);
      await load(r.data.role.id); onChanged?.();
    } catch (e) { setError(message(e)); if (axios.isAxiosError(e) && e.response?.data?.code === 'STALE') await load(draft.id); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!role) return;
    setBusy(true); setError(''); setNotice('');
    try { await axios.post(`/api/staff/roles/${role.id}/delete`, {expectedRevision: role.revision}); setNotice(`Role “${role.name}” deleted.`); await load(null); onChanged?.(); }
    catch (e) { setError(message(e)); setConfirmDelete(false); }
    finally { setBusy(false); }
  }

  return <section className="staff-table-card staff-anchor" id="roles-permissions" aria-label="Roles and permissions">
    <div className="staff-table-title"><div><div className="staff-eyebrow">ACCESS SETTINGS</div><h2>Roles and permissions</h2><p>Each role has its own set of permissions. Built-in roles are fixed; create your own roles for anything else, then assign them in the staff directory.</p></div>{settings.canManage && <button className="staff-primary" onClick={() => startNew()}><Plus size={16}/> New role</button>}</div>
    {error && <div className="staff-error" role="alert">{error}</div>}
    <div className="role-notice" role="status" aria-live="polite">{notice}</div>
    <div className="role-layout">
      <ul className="role-list" aria-label="Roles">
        {settings.roles.map(r => <li key={r.id}><button type="button" className={'role-item' + (selected === r.id ? ' is-active' : '')} aria-current={selected === r.id ? 'true' : undefined} onClick={() => { setError(''); setNotice(''); open(settings, r.id); }}><span className="role-item-name">{r.name}</span><span className={'role-badge' + (r.builtIn ? '' : ' custom')}>{r.builtIn ? 'Built-in' : 'Custom'}</span><small>{r.permissions.length} permissions · {r.staffCount} staff</small></button></li>)}
        {isNew && <li><div className="role-item is-active" aria-current="true"><span className="role-item-name">{draft?.name.trim() || 'New role'}</span><span className="role-badge custom">New</span><small>Not saved yet</small></div></li>}
      </ul>
      {draft ? <div className="role-editor">
        {role?.builtIn && <div className="role-hint"><ShieldCheck size={18}/><span><b>Built-in role.</b> Its permissions are fixed and shared by every institution.{settings.canManage ? ' Duplicate it to make a version you can change.' : ''}</span>{settings.canManage && <button type="button" className="staff-edit" onClick={() => startNew(role)}><Copy size={15}/> Duplicate</button>}</div>}
        {role && !role.builtIn && ownRole && <div className="role-hint"><ShieldCheck size={18}/><span><b>Your own role.</b> You cannot change a role that is assigned to your account.</span></div>}
        {role && !role.builtIn && !settings.canManage && <div className="role-hint"><ShieldCheck size={18}/><span><b>Read only.</b> You can view roles but not change them.</span></div>}
        <div className="role-fields">
          <label>Role name<input value={draft.name} maxLength={60} disabled={!editable} onChange={e => setDraft({...draft, name: e.target.value})} placeholder="For example, Loan desk"/></label>
          <label>Description<input value={draft.description} maxLength={200} disabled={!editable} onChange={e => setDraft({...draft, description: e.target.value})} placeholder="What this role is for"/></label>
        </div>
        {settings.groups.map(group => {
          const items = settings.permissions.filter(p => p.group === group), codes = items.map(p => p.code);
          const on = codes.filter(c => draft.permissions.includes(c)).length;
          const groupEditable = editable && codes.some(canToggle);
          return <fieldset className="role-group" key={group}>
            <legend>{group} <span className="staff-muted">{on} of {codes.length}</span></legend>
            {groupEditable && <div className="role-group-actions"><button type="button" className="role-link" onClick={() => setGroup(codes, true)}>Select all</button><button type="button" className="role-link" onClick={() => setGroup(codes, false)}>Clear</button></div>}
            <div className="role-permissions">{items.map(p => { const allowed = canToggle(p.code); return <label key={p.code} className={'role-permission' + (allowed ? '' : ' is-locked')} title={editable && !allowed ? 'You do not hold this permission, so you cannot grant it.' : undefined}><input type="checkbox" checked={draft.permissions.includes(p.code)} disabled={!allowed} onChange={() => toggle(p.code)}/><span><b>{p.description || p.code}</b><small>{p.code}</small></span></label>; })}</div>
          </fieldset>;
        })}
        {editable && <div className="role-actions">
          <button type="button" className="staff-primary" disabled={busy || !dirty || draft.name.trim().length < 2} onClick={save}>{isNew ? 'Create role' : 'Save changes'}</button>
          {isNew ? <button type="button" className="staff-edit" disabled={busy} onClick={() => open(settings, settings.roles[0]?.id ?? null)}>Cancel</button> : dirty && <button type="button" className="staff-edit" disabled={busy} onClick={() => open(settings, role!.id)}>Discard changes</button>}
          {role && !isNew && (confirmDelete
            ? <span className="role-confirm">Delete “{role.name}” permanently? <button type="button" className="role-danger" disabled={busy} onClick={remove}>Yes, delete</button><button type="button" className="staff-edit" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep</button></span>
            : <button type="button" className="role-danger" disabled={busy || role.staffCount > 0} title={role.staffCount > 0 ? 'Move its staff to another role first.' : undefined} onClick={() => setConfirmDelete(true)}><Trash2 size={15}/> Delete role</button>)}
          {role && role.staffCount > 0 && <small className="staff-muted">Assigned to {role.staffCount} staff, so it cannot be deleted.</small>}
        </div>}
      </div> : <div className="staff-empty">Select a role to see its permissions.</div>}
    </div>
    <details className="role-history"><summary>Change history ({history.length})</summary>
      {history.length === 0 ? <div className="staff-empty">No role changes have been made yet.</div> : <div className="staff-table-wrap"><table><thead><tr><th>WHEN</th><th>ROLE</th><th>ACTION</th><th>BY</th><th>DETAILS</th></tr></thead><tbody>{history.map(h => <tr key={h.id}><td>{new Date(h.createdAt).toLocaleString()}</td><td><strong>{h.roleName}</strong><small>Revision {h.revision}</small></td><td>{actionLabel[h.action] || h.action}</td><td>{h.actorName || 'Staff member'}</td><td><small>{[h.detail.name ? `Renamed from “${h.detail.name.from}”` : '', h.detail.added?.length ? `Added: ${h.detail.added.join(', ')}` : '', h.detail.removed?.length ? `Removed: ${h.detail.removed.join(', ')}` : '', h.detail.permissions ? `${h.detail.permissions.length} permissions` : ''].filter(Boolean).join(' · ') || 'Description changed'}</small></td></tr>)}</tbody></table></div>}
    </details>
  </section>;
}
