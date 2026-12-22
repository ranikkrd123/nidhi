import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import axios from 'axios';
import {ClipboardList, HandCoins, Landmark, LockKeyhole, RefreshCw, WalletCards} from 'lucide-react';

type Progress = {reference: string; stage: string; step: number; label: string; detail: string; updatedAt: string};
type LoanRequest = {id: number; reference: string; productName: string; branchName: string; principal: string; termCount: number; status: string; application: Progress | null};

const amount = (value: string) => { const n = Number(value); return Number.isFinite(n) ? new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR', maximumFractionDigits: 2}).format(n) : value; };
const steps = ['Request sent', 'Application opened', 'Under review', 'Decision'];
const tone = (stage: string) => (stage === 'APPROVED' ? 'good' : stage === 'NOT_APPROVED' || stage === 'CLOSED' ? 'ended' : stage === 'DOCUMENTS_NEEDED' ? 'action' : 'open');

/** "Your finances": live progress of the customer's loan applications, and an honest list of what is not connected yet. */
export function PortalFinances() {
  const [requests, setRequests] = useState<LoanRequest[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState('');

  async function load(announce = false) {
    setBusy(true); setError('');
    try { const r = await axios.get('/api/portal/loan-requests'); setRequests(r.data.requests); if (announce) setChecked(`Updated at ${new Date().toLocaleTimeString('en-IN', {hour: '2-digit', minute: '2-digit'})}.`); }
    catch (e) { if (axios.isAxiosError(e) && e.response?.status === 404) setUnavailable(true); else setError('Could not load your loan applications. Please try again.'); setRequests(current => current ?? []); }
    finally { setBusy(false); }
  }
  useEffect(() => { load(); }, []);

  const applications = (requests ?? []).filter(r => r.application);
  const waiting = (requests ?? []).filter(r => r.status === 'SUBMITTED').length;
  return <section className="customer-card finance-card" aria-label="Your finances">
    <div className="customer-section-title"><div><div className="portal-label">YOUR FINANCES</div><h2>My loan applications</h2><p>Follow each application from your request to the branch’s decision.</p></div>
      {!unavailable && <button type="button" className="finance-refresh" onClick={() => load(true)} disabled={busy} aria-label="Refresh loan applications"><RefreshCw size={15}/> Refresh</button>}</div>
    {error && <p className="portal-error" role="alert">{error}</p>}
    <p className="finance-checked" role="status">{checked}</p>
    {requests === null ? <p className="finance-muted">Loading your applications…</p>
      : unavailable ? <p className="finance-muted">Loan applications are not available in this environment.</p>
      : applications.length === 0 ? <div className="finance-empty"><HandCoins size={22}/><b>No loan applications yet</b><span>{waiting > 0 ? `You have ${waiting} loan request${waiting === 1 ? '' : 's'} waiting for the branch. An application appears here once the branch opens one.` : 'When a branch opens an application from your loan request, you can follow it here.'}</span>{waiting === 0 && <Link to="/portal#loans">Apply for a loan</Link>}</div>
      : <ul className="finance-list">{applications.map(r => { const p = r.application!; return <li key={r.id}>
        <div className="finance-head"><div><b>{r.productName}</b><span>Application {p.reference} · {r.branchName}</span></div><span className={`finance-stage is-${tone(p.stage)}`}>{p.label}</span></div>
        <p className="finance-terms">Requested {amount(r.principal)} over {r.termCount} periods</p>
        <ol className="finance-steps" aria-label={`Progress of application ${p.reference}: step ${p.step} of ${steps.length}, ${p.label}`}>{steps.map((name, i) => <li key={name} className={i + 1 < p.step ? 'is-done' : i + 1 === p.step ? 'is-current' : ''} aria-current={i + 1 === p.step ? 'step' : undefined}><span aria-hidden="true">{i + 1 < p.step ? '✓' : i + 1}</span>{name}</li>)}</ol>
        <p className="finance-detail">{p.detail}</p>
        <small>Last update {new Date(p.updatedAt).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'})}</small>
      </li>; })}</ul>}
    <div className="finance-pending">
      <h3>Not available yet</h3>
      <p>These need loan and deposit accounts, which this system does not record yet.</p>
      <div className="feature-row"><WalletCards size={19}/><span>Repayments<small>Schedules, dues and payments</small></span><LockKeyhole size={15}/></div>
      <div className="feature-row"><Landmark size={19}/><span>Deposits<small>Fixed and recurring deposit accounts</small></span><LockKeyhole size={15}/></div>
      <div className="feature-row"><ClipboardList size={19}/><span>Statements<small>Account statements and downloads</small></span><LockKeyhole size={15}/></div>
    </div>
  </section>;
}
