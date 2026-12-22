import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import axios from 'axios';
import {ClipboardList, HandCoins, Landmark, LockKeyhole, RefreshCw} from 'lucide-react';

type Progress = {reference: string; stage: string; step: number; label: string; detail: string; updatedAt: string};
type LoanAccount = {accountNo: string; principal: string; totalInterest: string; disbursedOn: string; status: 'ACTIVE' | 'OVERDUE' | 'CLOSED'; outstanding: string; overdue: string; totalPaid: string; nextDue: {dueDate: string; amount: string} | null;
  schedule: {installment: number; dueDate: string; amount: string; paid: string; status: string}[]; payments: {receiptNo: string; amount: string; receivedOn: string; method: string; reversed: boolean}[]};
type LoanRequest = {id: number; reference: string; productName: string; branchName: string; principal: string; termCount: number; status: string; application: Progress | null; loanAccount: LoanAccount | null};

const amount = (value: string) => { const n = Number(value); return Number.isFinite(n) ? new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR', maximumFractionDigits: 2}).format(n) : value; };
const day = (value: string) => new Date(value.length === 10 ? value + 'T00:00:00' : value).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'});
const steps = ['Request sent', 'Application opened', 'Under review', 'Decision'];
const tone = (stage: string) => (['APPROVED', 'DISBURSED', 'REPAID'].includes(stage) ? 'good' : stage === 'NOT_APPROVED' || stage === 'CLOSED' ? 'ended' : stage === 'DOCUMENTS_NEEDED' ? 'action' : 'open');
const accountLabel = {ACTIVE: 'On schedule', OVERDUE: 'Payment overdue', CLOSED: 'Fully repaid'};
const lineLabel: Record<string, string> = {PAID: 'Paid', OVERDUE: 'Overdue', DUE: 'Due today', PARTIAL: 'Part paid', UPCOMING: 'Upcoming'};
const methodLabel: Record<string, string> = {CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', UPI: 'UPI'};

function Loan({request}: {request: LoanRequest}) {
  const a = request.loanAccount!;
  return <li>
    <div className="finance-head"><div><b>{request.productName}</b><span>Loan {a.accountNo} · {request.branchName}</span></div><span className={`finance-stage is-${a.status === 'OVERDUE' ? 'action' : 'good'}`}>{accountLabel[a.status]}</span></div>
    <dl className="finance-tiles">
      <div><dt>Still to pay</dt><dd>{amount(a.outstanding)}</dd></div>
      <div><dt>{a.nextDue ? `Next payment · ${day(a.nextDue.dueDate)}` : 'Next payment'}</dt><dd>{a.nextDue ? amount(a.nextDue.amount) : 'Nothing due'}</dd></div>
      <div><dt>Paid so far</dt><dd>{amount(a.totalPaid)}</dd></div>
    </dl>
    {a.status === 'OVERDUE' && <p className="finance-overdue" role="note">{amount(a.overdue)} is overdue. Please pay at the branch as soon as you can.</p>}
    <p className="finance-terms">{amount(a.principal)} paid out on {day(a.disbursedOn)} · {a.schedule.length} monthly installments · {amount(a.totalInterest)} interest in total</p>
    <details className="finance-more"><summary>Repayment schedule</summary>
      <div className="finance-scroll"><table><caption className="finance-hidden">Repayment schedule for loan {a.accountNo}</caption><thead><tr><th scope="col">No.</th><th scope="col">Due</th><th scope="col" className="is-num">Amount</th><th scope="col" className="is-num">Paid</th><th scope="col">Status</th></tr></thead>
        <tbody>{a.schedule.map(line => <tr key={line.installment}><td>{line.installment}</td><td>{day(line.dueDate)}</td><td className="is-num">{amount(line.amount)}</td><td className="is-num">{amount(line.paid)}</td><td><span className={`finance-line is-${line.status.toLowerCase()}`}>{lineLabel[line.status] || line.status}</span></td></tr>)}</tbody></table></div>
    </details>
    <details className="finance-more"><summary>Payments received ({a.payments.filter(p => !p.reversed).length})</summary>
      {a.payments.length === 0 ? <p className="finance-muted">No payments have been recorded yet.</p> : <ul className="finance-payments">{a.payments.map(p => <li key={p.receiptNo} className={p.reversed ? 'is-reversed' : ''}><span><b>{amount(p.amount)}</b> on {day(p.receivedOn)} · {methodLabel[p.method] || p.method}</span><small>Receipt {p.receiptNo}{p.reversed ? ' · reversed by the branch, not counted' : ''}</small></li>)}</ul>}
    </details>
  </li>;
}

/** "Your finances": the customer's loans with schedule and payments, progress of open applications, and what is not connected yet. */
export function PortalFinances() {
  const [requests, setRequests] = useState<LoanRequest[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState('');
  const [branches, setBranches] = useState<string[]>([]);

  async function load(announce = false) {
    setBusy(true); setError('');
    try { const r = await axios.get('/api/portal/loan-requests'); setRequests(r.data.requests); if (announce) setChecked(`Updated at ${new Date().toLocaleTimeString('en-IN', {hour: '2-digit', minute: '2-digit'})}.`); }
    catch (e) { if (axios.isAxiosError(e) && e.response?.status === 404) setUnavailable(true); else setError('Could not load your loans. Please try again.'); setRequests(current => current ?? []); }
    finally { setBusy(false); }
  }
  useEffect(() => { load(); axios.get('/api/portal/loan-requests/options').then(r => setBranches((r.data.branches as {branchName: string}[]).map(b => b.branchName))).catch(() => undefined); }, []);

  const loans = (requests ?? []).filter(r => r.loanAccount);
  const applications = (requests ?? []).filter(r => r.application && !r.loanAccount);
  const open = (requests ?? []).filter(r => r.status === 'SUBMITTED'), waiting = open.length;
  // Name the branch whenever there is only one it can be; otherwise say which branch is meant.
  const waitingAt = [...new Set(open.map(r => r.branchName))];
  const waitingBranch = waitingAt.length === 1 ? waitingAt[0] : 'the branches you chose';
  const anyBranch = branches.length === 1 ? branches[0] : 'the branch you apply to';
  return <section className="customer-card finance-card" aria-label="Your finances">
    <div className="customer-section-title"><div><div className="portal-label">YOUR FINANCES</div><h2>My loans</h2><p>Your loans, what is due next, and the progress of your applications.</p></div>
      {!unavailable && <button type="button" className="finance-refresh" onClick={() => load(true)} disabled={busy} aria-label="Refresh my loans"><RefreshCw size={15}/> Refresh</button>}</div>
    {error && <p className="portal-error" role="alert">{error}</p>}
    <p className="finance-checked" role="status">{checked}</p>
    {requests === null ? <p className="finance-muted">Loading your loans…</p>
      : unavailable ? <p className="finance-muted">Loans are not available in this environment.</p>
      : loans.length + applications.length === 0 ? <div className="finance-empty"><HandCoins size={22}/><b>No loans or applications yet</b><span>{waiting > 0 ? `You have ${waiting} loan request${waiting === 1 ? '' : 's'} waiting for ${waitingBranch}. An application appears here once ${waitingAt.length === 1 ? 'it opens' : 'a branch opens'} one.` : `When ${anyBranch} opens an application from your loan request, you can follow it here.`}</span>{waiting === 0 && <Link to="/portal#loans">Apply for a loan</Link>}</div>
      : <>
        {loans.length > 0 && <ul className="finance-list" aria-label="My loans">{loans.map(r => <Loan key={r.id} request={r}/>)}</ul>}
        {applications.length > 0 && <><h3 className="finance-sub">Applications in progress</h3><ul className="finance-list" aria-label="My loan applications">{applications.map(r => { const p = r.application!; return <li key={r.id}>
          <div className="finance-head"><div><b>{r.productName}</b><span>Application {p.reference} · {r.branchName}</span></div><span className={`finance-stage is-${tone(p.stage)}`}>{p.label}</span></div>
          <p className="finance-terms">Requested {amount(r.principal)} over {r.termCount} periods</p>
          <ol className="finance-steps" aria-label={`Progress of application ${p.reference}: step ${p.step} of ${steps.length}, ${p.label}`}>{steps.map((name, i) => <li key={name} className={i + 1 < p.step ? 'is-done' : i + 1 === p.step ? 'is-current' : ''} aria-current={i + 1 === p.step ? 'step' : undefined}><span aria-hidden="true">{i + 1 < p.step ? '✓' : i + 1}</span>{name}</li>)}</ol>
          <p className="finance-detail">{p.detail}</p>
          <small>Last update {day(p.updatedAt)}</small>
        </li>; })}</ul></>}
      </>}
    <div className="finance-pending">
      <h3>Not available yet</h3>
      <p>These need deposit accounts and a ledger, which this system does not record yet. Payments are made at the branch; paying online is not available.</p>
      <div className="feature-row"><Landmark size={19}/><span>Deposits<small>Fixed and recurring deposit accounts</small></span><LockKeyhole size={15}/></div>
      <div className="feature-row"><ClipboardList size={19}/><span>Statements<small>Account statements and downloads</small></span><LockKeyhole size={15}/></div>
    </div>
  </section>;
}
