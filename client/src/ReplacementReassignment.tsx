import {useRef, useState} from 'react';
import axios from 'axios';

export type Assignment = {
  revision: number;
  reassignmentId: number | null;
  previousApplicationId: number | null;
  previousApplicationReference: string | null;
  applicationId: number;
  applicationReference: string | null;
  actorId: number;
  actorName: string | null;
  reason: string;
  createdAt: string;
  status: 'ACTIVE' | 'SUPERSEDED' | 'WITHDRAWN' | 'COMPLETED';
};
export type AssignmentHistory = {
  currentRevision: number;
  activeApplicationId: number | null;
  activeApplicationReference: string | null;
  state: 'ACTIVE' | 'WITHDRAWN' | 'COMPLETED' | 'UNKNOWN';
  assignments: Assignment[];
};
type Candidate = {id: number; reference: string; status: string; principal: string; termCount: number; termKind: string; applicationDate: string};

const base = '/api/staff/loan-applications';
const message = (e: unknown) => axios.isAxiosError(e) ? e.response?.data?.error || 'Request failed or service unavailable.' : 'Request failed.';
const statusText: Record<Assignment['status'], string> = {ACTIVE: 'Active target', SUPERSEDED: 'Superseded', WITHDRAWN: 'Withdrawn', COMPLETED: 'Approved replacement'};
const who = (a: Assignment) => a.actorName ? `${a.actorName} (staff #${a.actorId})` : `Staff #${a.actorId}`;

/**
 * Assignment history of one replacement request, plus the reassign action for staff who may
 * manage replacements. `applicationId` is the application that holds the cancelled sanction.
 */
export function ReplacementReassignment({applicationId, requestId, history, canManage, onChanged}: {applicationId: number; requestId: number; history: AssignmentHistory; canManage: boolean; onChanged: (notice: string) => Promise<void>}) {
  const [open, setOpen] = useState(false), [candidates, setCandidates] = useState<Candidate[]>([]), [target, setTarget] = useState(''), [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [touched, setTouched] = useState(false), [note, setNote] = useState('');
  const lock = useRef(false);
  const selected = candidates.find(c => String(c.id) === target);
  const reasonValid = reason.trim().length >= 3 && reason.trim().length <= 500;
  const invalid = !selected ? 'Choose the new target application.' : !reasonValid ? 'Give a reassignment reason of at least 3 characters.' : '';

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await action(); } catch (e) { setError(message(e)); } finally { lock.current = false; setBusy(false); }
  }
  async function start() {
    const r = await axios.get(`${base}/${applicationId}/approved-sanction/replacement/${requestId}/reassignment-candidates`);
    setCandidates(r.data.candidates); setNote(r.data.truncated ? 'Only the 200 most recent applications are listed.' : ''); setTarget(''); setReason(''); setTouched(false); setOpen(true);
  }
  async function confirm() {
    setTouched(true);
    if (invalid || !selected) return;
    if (!window.confirm(`Reassign this replacement from ${history.activeApplicationReference} to ${selected.reference}?\n\nDrafts and approval workflows on ${history.activeApplicationReference} can no longer be approved. This is recorded permanently as revision ${history.currentRevision + 1}.`)) return;
    const r = await axios.post(`${base}/${applicationId}/approved-sanction/replacement/reassign`, {requestId, expectedRevision: history.currentRevision, newApplicationId: selected.id, reason: reason.trim()});
    setOpen(false);
    await onChanged(`Replacement reassigned to ${r.data.reassignment.newApplicationReference} (revision ${r.data.reassignment.revision}). Create a new draft and complete approval on the new target.`);
  }

  return <section className="reassignment-panel" aria-label={`Assignment history for replacement request ${requestId}`}>
    <h5>Replacement target and assignment history</h5>
    <p className="reassignment-current"><b>Current target:</b> {history.activeApplicationReference ?? '—'} · revision {history.currentRevision} · <span className={`reassignment-status ${history.state.toLowerCase()}`}>{history.state === 'ACTIVE' ? 'Active' : history.state === 'COMPLETED' ? 'Approved replacement' : history.state === 'WITHDRAWN' ? 'Withdrawn' : 'Unknown'}</span></p>
    <div className="reassignment-table-wrap"><table className="reassignment-table">
      <thead><tr><th scope="col">Revision</th><th scope="col">Previous target</th><th scope="col">Target</th><th scope="col">Reason</th><th scope="col">Performed by</th><th scope="col">When (UTC)</th><th scope="col">Status</th></tr></thead>
      <tbody>{history.assignments.map(a => <tr key={a.revision} className={a.status === 'SUPERSEDED' ? 'superseded' : ''}>
        <td>{a.revision === 0 ? '0 (original)' : a.revision}</td>
        <td>{a.previousApplicationReference ?? '—'}</td>
        <td>{a.applicationReference ?? `#${a.applicationId}`}</td>
        <td>{a.reason}</td>
        <td>{who(a)}</td>
        <td>{a.createdAt}</td>
        <td><span className={`reassignment-status ${a.status.toLowerCase()}`}>{statusText[a.status]}</span></td>
      </tr>)}</tbody>
    </table></div>
    <p className="reassignment-note">History is permanent: earlier targets are never changed or removed.</p>
    {error && <p role="alert" className="staff-error">{error}</p>}
    {canManage && history.state === 'ACTIVE' && !open && <button type="button" className="staff-secondary" disabled={busy} onClick={() => run(start)}>Reassign target</button>}
    {canManage && history.state === 'ACTIVE' && open && <form className="reassignment-form" noValidate onSubmit={e => { e.preventDefault(); run(confirm); }}>
      <h5>Reassign to another application</h5>
      {candidates.length === 0
        ? <p>No eligible application is available. Create another open application for the same customer and branch that has no sanction draft, then try again.</p>
        : <>
          <label>New target application<select value={target} onChange={e => setTarget(e.target.value)} required aria-invalid={touched && !selected}>
            <option value="">Select an application…</option>
            {candidates.map(c => <option key={c.id} value={c.id}>{c.reference} · {c.status.replace(/_/g, ' ')} · ₹{c.principal} · {c.termCount} {c.termKind.toLowerCase()} · {c.applicationDate}</option>)}
          </select></label>
          <label>Reassignment reason (required)<textarea maxLength={500} value={reason} onChange={e => setReason(e.target.value)} required aria-invalid={touched && !reasonValid}/></label>
          {note && <p>{note}</p>}
          {touched && invalid && <p role="alert" className="staff-error">{invalid}</p>}
        </>}
      <div className="reassignment-actions">
        {candidates.length > 0 && <button type="submit" className="staff-primary" disabled={busy}>Confirm reassignment</button>}
        <button type="button" className="staff-secondary" disabled={busy} onClick={() => { setOpen(false); setError(''); }}>Cancel</button>
      </div>
    </form>}
  </section>;
}
