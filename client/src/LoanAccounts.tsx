import {useEffect, useMemo, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import axios from 'axios';
import {ArrowLeft} from 'lucide-react';

type Staff = {id: number; branchId: number | null; permissions: string[]};
type Blocked = {code: string; message: string} | null;
type Plan = {firstDueDate: string; lastDueDate: string; firstInstallment: string; totalInterest: string; totalPayable: string} | null;
type Sanction = {sanctionId: number; sanctionReference: string; applicationId: number; applicationReference: string; customerName: string; customerNo: string; principal: string; termCount: number; rate: string | null; interestMethod: string | null; expiryDate: string; blocked: Blocked; plan: Plan};
type Ready = Sanction & {canRequest: boolean};
type Request = Sanction & {id: number; amount: string; method: string; instrumentReference: string; remarks: string; makerName: string | null; requestedAt: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'; decision: {decision: string; remarks: string; actorName: string | null; decidedAt: string} | null; account: {id: number; accountNo: string} | null; isOwn: boolean; canDecide: boolean; canWithdraw: boolean};
type Summary = {id: number; accountNo: string; applicationReference: string; customerName: string; customerNo: string; principal: string; totalInterest: string; installmentCount: number; disbursedOn: string; status: 'ACTIVE' | 'OVERDUE' | 'CLOSED'; outstanding: string; outstandingPrincipal: string; outstandingInterest: string; overdue: string; dueNow: string; totalPaid: string; nextDue: {installment: number; dueDate: string; amount: string} | null};
type Line = {installment: number; dueDate: string; principalDue: string; interestDue: string; amountDue: string; principalPaid: string; interestPaid: string; amountPaid: string; outstanding: string; status: string};
type Receipt = {id: number; receiptNo: string; amount: string; receivedOn: string; method: string; instrumentReference: string; remarks: string; postedByName: string | null; postedAt: string; isOwn: boolean; allocations: {installment: number; principal: string; interest: string}[]; reversal: {reason: string; actorName: string | null; reversedAt: string} | null; canReverse: boolean};
type Detail = Summary & {method: string; instrumentReference: string; terms: {sanctionReference: string; rate: string | null; interestMethod: string | null; productName: string | null; allocationRule: string}; schedule: Line[]; repayments: Receipt[]; canCollect: boolean};
type Totals = {count: number; open: number; overdueCount: number; outstanding: string; overdue: string};

const api = '/api/staff/loan-applications';
const errorText = (e: unknown) => (axios.isAxiosError(e) && typeof e.response?.data?.error === 'string' ? e.response.data.error : 'Request failed or service unavailable.');
const inr = (value: string) => { const n = Number(value); return Number.isFinite(n) ? new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR'}).format(n) : value; };
const day = (value: string) => new Date(value + 'T00:00:00').toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'});
const paise = (value: string) => Math.round(Number(value) * 100);
const rupees = (value: number) => (value / 100).toFixed(2);
const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `key-${Date.now()}-${Math.random().toString(36).slice(2)}-pad`);
const methodLabel: Record<string, string> = {CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', UPI: 'UPI'};
const statusLabel: Record<string, string> = {ACTIVE: 'Active', OVERDUE: 'Overdue', CLOSED: 'Closed', PENDING: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Rejected', WITHDRAWN: 'Withdrawn', PAID: 'Paid', DUE: 'Due today', PARTIAL: 'Part paid', UPCOMING: 'Upcoming'};
const validAmount = (value: string) => /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(value) && Number(value) > 0;

/** Where a receipt of this size would go: schedule order, interest before principal. Mirrors the server rule, for preview only. */
function previewAllocation(schedule: Line[], amount: string) {
  let left = paise(amount); const parts: {installment: number; principal: number; interest: number}[] = [];
  for (const line of schedule) {
    if (left <= 0) break;
    const interest = Math.min(left, paise(line.interestDue) - paise(line.interestPaid)); left -= interest;
    const principal = Math.min(left, paise(line.principalDue) - paise(line.principalPaid)); left -= principal;
    if (interest + principal > 0) parts.push({installment: line.installment, principal, interest});
  }
  return parts;
}

function SanctionFacts({item}: {item: Sanction}) {
  return <dl className="portal-request-facts">
    <div><dt>Customer</dt><dd>{item.customerName}<small>{item.customerNo}</small></dd></div>
    <div><dt>Sanctioned amount</dt><dd>{inr(item.principal)}<small>{item.termCount} monthly installments{item.rate ? ` · ${item.rate}% ${item.interestMethod === 'FLAT' ? 'flat' : 'reducing'}` : ''}</small></dd></div>
    <div><dt>Application</dt><dd>{item.applicationReference}<small>Sanction {item.sanctionReference}</small></dd></div>
    {item.plan && <div><dt>If paid out today</dt><dd>{inr(item.plan.firstInstallment)} a month<small>First due {day(item.plan.firstDueDate)} · total payable {inr(item.plan.totalPayable)}</small></dd></div>}
  </dl>;
}

function Disbursements({staff, onChanged, openAccount}: {staff: Staff; onChanged: () => void; openAccount: (id: number) => void}) {
  const [ready, setReady] = useState<Ready[]>([]); const [pending, setPending] = useState<Request[]>([]); const [decided, setDecided] = useState<Request[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{sanctionId: number; method: string; reference: string; remarks: string; key: string} | null>(null);
  const [reject, setReject] = useState<{id: number; reason: string} | null>(null);
  const lock = useRef(false);
  const canRequest = staff.permissions.includes('loan_accounts.disburse.request');

  async function load() {
    try { const r = await axios.get(`${api}/disbursements`); setReady(r.data.ready); setPending(r.data.pending); setDecided(r.data.decided); }
    catch (e) { setError(errorText(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  async function run(work: () => Promise<string>) {
    if (lock.current) return; lock.current = true; setBusy(true); setError(''); setNotice('');
    try { setNotice(await work()); setForm(null); setReject(null); onChanged(); }
    catch (e) { setError(errorText(e)); }
    finally { await load(); lock.current = false; setBusy(false); }
  }
  const send = (item: Ready) => run(async () => {
    await axios.post(`${api}/disbursements`, {sanctionId: item.sanctionId, method: form!.method, instrumentReference: form!.reference.trim(), remarks: form!.remarks.trim(), idempotencyKey: form!.key});
    return `Disbursement of ${inr(item.principal)} requested for ${item.customerName}. Another staff member must approve it before any money is paid out.`;
  });
  const decide = (item: Request, decision: 'APPROVE' | 'REJECT' | 'WITHDRAW', remarks = '') => run(async () => {
    const r = await axios.post(`${api}/disbursements/${item.id}/decision`, {decision, remarks});
    return decision === 'APPROVE' ? `Loan account ${r.data.request.account.accountNo} opened for ${item.customerName}. ${inr(item.amount)} is recorded as paid out today.` : decision === 'REJECT' ? `Disbursement request for ${item.customerName} rejected.` : `Disbursement request for ${item.customerName} withdrawn.`;
  });
  const needsReference = form && form.method !== 'CASH' && form.reference.trim().length < 3;

  return <section className="staff-table-card staff-anchor portal-request-queue loan-acc" id="disbursements" aria-label="Disbursements">
    <div className="staff-table-title"><div><div className="staff-eyebrow">MAKER-CHECKER</div><h2>Disbursements <span className="portal-request-count">{pending.length} waiting</span></h2><p>Paying out an approved sanction takes two people: one requests it, a different staff member approves it. Approval opens the loan account and fixes the repayment schedule from that day.</p></div></div>
    {error && <div className="staff-error" role="alert">{error}</div>}
    <div className="portal-request-notice" role="status">{notice}</div>
    {loading ? <div className="staff-empty">Loading disbursements…</div> : <>
      <h3 className="loan-acc-sub">Waiting for approval</h3>
      {pending.length === 0 ? <div className="staff-empty">No disbursement requests are waiting.</div> : <ul className="portal-request-list" aria-label="Disbursement requests waiting for approval">{pending.map(item => <li key={item.id}>
        <div className="portal-request-head"><div><b>{item.customerName} · {inr(item.amount)}</b><span>Requested {new Date(item.requestedAt).toLocaleString()}{item.makerName ? ` by ${item.makerName}` : ''} · {methodLabel[item.method]}{item.instrumentReference ? ` ${item.instrumentReference}` : ''}</span></div><span className="portal-request-status">{statusLabel.PENDING}</span></div>
        <SanctionFacts item={item}/>
        <p className="portal-request-outcome">Remarks: {item.remarks}</p>
        {item.blocked && <p className="loan-acc-blocked" role="note">{item.blocked.message}</p>}
        {item.isOwn && <p className="staff-muted">You made this request, so another staff member must approve or reject it.</p>}
        {!item.isOwn && !item.canDecide && <p className="staff-muted">You can view this request but not decide it.</p>}
        {reject?.id === item.id ? <div className="portal-request-form">
          <label>Reason for rejecting<textarea rows={3} maxLength={500} value={reject.reason} onChange={e => setReject({id: item.id, reason: e.target.value})}/></label>
          <div className="portal-request-actions"><button type="button" className="staff-secondary portal-request-danger" disabled={busy || reject.reason.trim().length < 3} onClick={() => decide(item, 'REJECT', reject.reason.trim())}>Reject request</button><button type="button" className="staff-secondary" disabled={busy} onClick={() => setReject(null)}>Cancel</button></div>
        </div> : <div className="portal-request-actions">
          {item.canDecide && <><button type="button" className="staff-secondary staff-primary" disabled={busy || !!item.blocked} onClick={() => decide(item, 'APPROVE')}>Approve and open loan account for {item.customerName}</button><button type="button" className="staff-secondary" disabled={busy} onClick={() => { setError(''); setReject({id: item.id, reason: ''}); }}>Reject</button></>}
          {item.canWithdraw && <button type="button" className="staff-secondary" disabled={busy} onClick={() => decide(item, 'WITHDRAW')}>Withdraw my request</button>}
        </div>}
      </li>)}</ul>}

      <h3 className="loan-acc-sub">Approved sanctions ready to pay out</h3>
      {ready.length === 0 ? <div className="staff-empty">No approved sanctions are waiting to be paid out.</div> : <ul className="portal-request-list" aria-label="Approved sanctions ready to pay out">{ready.map(item => <li key={item.sanctionId}>
        <div className="portal-request-head"><div><b>{item.customerName} · {inr(item.principal)}</b><span>Sanction {item.sanctionReference} · valid until {day(item.expiryDate)}</span></div></div>
        <SanctionFacts item={item}/>
        {item.blocked && <p className="loan-acc-blocked" role="note">{item.blocked.message}</p>}
        {!item.blocked && form?.sanctionId !== item.sanctionId && (item.canRequest
          ? <div className="portal-request-actions"><button type="button" className="staff-secondary staff-primary" onClick={() => { setError(''); setNotice(''); setForm({sanctionId: item.sanctionId, method: 'CASH', reference: '', remarks: '', key: newKey()}); }}>Request disbursement for {item.customerName}</button></div>
          : <p className="staff-muted">{canRequest ? 'Only staff of this sanction’s branch can request its disbursement.' : 'Requesting a disbursement needs the disbursement request permission.'}</p>)}
        {form?.sanctionId === item.sanctionId && <div className="portal-request-form">
          <p><b>Request disbursement of {inr(item.principal)}.</b> The full sanctioned amount is paid out in one go. Nothing is paid until another staff member approves.</p>
          <div className="loan-acc-fields">
            <label>Pay-out method<select value={form.method} onChange={e => setForm({...form, method: e.target.value})}><option value="CASH">Cash</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CHEQUE">Cheque</option></select></label>
            <label>Transfer or cheque reference{form.method === 'CASH' ? ' (optional)' : ''}<input value={form.reference} maxLength={80} onChange={e => setForm({...form, reference: e.target.value})}/></label>
          </div>
          <label className="loan-acc-wide">Remarks for the approver<textarea rows={2} maxLength={500} value={form.remarks} onChange={e => setForm({...form, remarks: e.target.value})}/></label>
          <div className="portal-request-actions"><button type="button" className="staff-secondary staff-primary" disabled={busy || form.remarks.trim().length < 3 || !!needsReference} onClick={() => send(item)}>Send for approval</button><button type="button" className="staff-secondary" disabled={busy} onClick={() => setForm(null)}>Cancel</button></div>
        </div>}
      </li>)}</ul>}

      {decided.length > 0 && <details className="loan-acc-history"><summary>Recent decisions ({decided.length})</summary><ul>{decided.map(item => <li key={item.id}>
        <b>{item.customerName} · {inr(item.amount)}</b> — {statusLabel[item.status]}{item.decision?.actorName ? ` by ${item.decision.actorName}` : ''} on {new Date(item.decision!.decidedAt).toLocaleDateString()}
        {item.decision?.remarks ? <>: {item.decision.remarks}</> : null}
        {item.account && <> · <button type="button" className="portal-request-link" onClick={() => openAccount(item.account!.id)}>Open {item.account.accountNo}</button></>}
      </li>)}</ul></details>}
    </>}
  </section>;
}

function AccountDetail({id, onChanged, onClose}: {id: number; onChanged: () => void; onClose: () => void}) {
  const [account, setAccount] = useState<Detail | null>(null); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(''); const [method, setMethod] = useState('CASH'); const [reference, setReference] = useState(''); const [remarks, setRemarks] = useState(''); const [key, setKey] = useState(newKey);
  const [reversing, setReversing] = useState<{id: number; reason: string} | null>(null);
  const lock = useRef(false); const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true; setAccount(null); setError(''); setNotice(''); setAmount(''); setReversing(null);
    axios.get(`${api}/accounts/${id}`).then(r => { if (active) { setAccount(r.data.account); window.setTimeout(() => heading.current?.focus(), 0); } }).catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [id]);
  const preview = useMemo(() => (account && validAmount(amount) ? previewAllocation(account.schedule, amount) : []), [account, amount]);
  const tooMuch = !!account && validAmount(amount) && paise(amount) > paise(account.outstanding);
  const amountError = amount && !validAmount(amount) ? 'Enter an amount using digits, with up to 2 decimal places.' : tooMuch ? `The amount is more than the outstanding balance of ${inr(account!.outstanding)}.` : '';
  const referenceMissing = method !== 'CASH' && reference.trim().length < 3;

  async function run(work: () => Promise<{account: Detail; message: string}>) {
    if (lock.current) return; lock.current = true; setBusy(true); setError(''); setNotice('');
    try { const out = await work(); setAccount(out.account); setNotice(out.message); onChanged(); }
    catch (e) { setError(errorText(e)); try { setAccount((await axios.get(`${api}/accounts/${id}`)).data.account); } catch { /* keep the last view */ } }
    finally { lock.current = false; setBusy(false); }
  }
  const post = () => run(async () => {
    const r = await axios.post(`${api}/accounts/${id}/repayments`, {amount, method, instrumentReference: reference.trim(), remarks: remarks.trim(), idempotencyKey: key});
    setAmount(''); setReference(''); setRemarks(''); setKey(newKey());
    return {account: r.data.account, message: `Receipt ${r.data.receiptNo} posted for ${inr(amount)}.`};
  });
  const reverse = (receipt: Receipt) => run(async () => {
    const r = await axios.post(`${api}/accounts/${id}/repayments/${receipt.id}/reverse`, {reason: reversing!.reason.trim()});
    setReversing(null);
    return {account: r.data.account, message: `Receipt ${receipt.receiptNo} reversed. Its amount is owed again.`};
  });

  if (!account) return <section className="staff-table-card loan-acc" aria-label="Loan account"><div className="staff-table-title"><div><h2>Loan account</h2></div><button type="button" className="staff-secondary" onClick={onClose}>Close</button></div>{error ? <div className="staff-error" role="alert">{error}</div> : <div className="staff-empty">Loading account…</div>}</section>;
  return <section className="staff-table-card portal-request-queue loan-acc" id="loan-account-detail" aria-label={`Loan account ${account.accountNo}`}>
    <div className="staff-table-title"><div><div className="staff-eyebrow">LOAN ACCOUNT</div><h2 ref={heading} tabIndex={-1}>{account.accountNo} <span className={`loan-acc-status is-${account.status.toLowerCase()}`}>{statusLabel[account.status]}</span></h2><p>{account.customerName} · {account.customerNo} · application {account.applicationReference}{account.terms.productName ? ` · ${account.terms.productName}` : ''}</p></div><button type="button" className="staff-secondary" onClick={onClose}>Close account view</button></div>
    {error && <div className="staff-error" role="alert">{error}</div>}
    <div className="portal-request-notice" role="status">{notice}</div>
    <dl className="loan-acc-tiles">
      <div><dt>Outstanding</dt><dd>{inr(account.outstanding)}<small>Principal {inr(account.outstandingPrincipal)} · interest {inr(account.outstandingInterest)}</small></dd></div>
      <div className={paise(account.overdue) > 0 ? 'is-alert' : ''}><dt>Overdue</dt><dd>{inr(account.overdue)}<small>Due up to today {inr(account.dueNow)}</small></dd></div>
      <div><dt>Next installment</dt><dd>{account.nextDue ? inr(account.nextDue.amount) : '—'}<small>{account.nextDue ? `No. ${account.nextDue.installment} due ${day(account.nextDue.dueDate)}` : 'Nothing left to pay'}</small></dd></div>
      <div><dt>Paid so far</dt><dd>{inr(account.totalPaid)}<small>Of {inr(rupees(paise(account.principal) + paise(account.totalInterest)))} payable</small></dd></div>
      <div><dt>Paid out</dt><dd>{inr(account.principal)}<small>{day(account.disbursedOn)} · {methodLabel[account.method]}{account.instrumentReference ? ` ${account.instrumentReference}` : ''}</small></dd></div>
    </dl>

    {account.canCollect && <form className="portal-request-form" aria-label="Record a repayment" onSubmit={e => { e.preventDefault(); if (!busy && validAmount(amount) && !tooMuch && !referenceMissing) post(); }}>
      <p><b>Record a repayment.</b> Dated today. {account.terms.allocationRule}</p>
      <div className="loan-acc-fields is-three">
        <label>Amount received (₹)<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.trim())} aria-invalid={!!amountError} aria-describedby="loan-acc-amount-help"/></label>
        <label>Method<select value={method} onChange={e => setMethod(e.target.value)}><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CHEQUE">Cheque</option></select></label>
        <label>Reference{method === 'CASH' ? ' (optional)' : ''}<input value={reference} maxLength={80} onChange={e => setReference(e.target.value)}/></label>
      </div>
      <div className="loan-acc-quick" id="loan-acc-amount-help">
        {amountError ? <span className="loan-acc-field-error" role="alert">{amountError}</span> : <span>Quick fill:</span>}
        {paise(account.dueNow) > 0 && <button type="button" onClick={() => setAmount(account.dueNow)}>Due now {inr(account.dueNow)}</button>}
        {account.nextDue && <button type="button" onClick={() => setAmount(account.nextDue!.amount)}>Next installment {inr(account.nextDue.amount)}</button>}
        <button type="button" onClick={() => setAmount(account.outstanding)}>Full balance {inr(account.outstanding)}</button>
      </div>
      <label className="loan-acc-wide">Note (optional, internal)<input value={remarks} maxLength={300} onChange={e => setRemarks(e.target.value)}/></label>
      {preview.length > 0 && !tooMuch && <p className="loan-acc-preview" aria-live="polite">This will settle {preview.map(part => `installment ${part.installment}: ${inr(rupees(part.interest))} interest + ${inr(rupees(part.principal))} principal`).join('; ')}.</p>}
      <div className="portal-request-actions"><button type="submit" className="staff-secondary staff-primary" disabled={busy || !validAmount(amount) || tooMuch || referenceMissing}>Post receipt</button></div>
    </form>}
    {account.status === 'CLOSED' && <p className="portal-request-outcome">This loan is fully repaid. No further receipts can be posted.</p>}

    <h3 className="loan-acc-sub">Repayment schedule</h3>
    <div className="loan-acc-scroll"><table className="loan-acc-table"><caption className="loan-acc-hidden">Repayment schedule for {account.accountNo}</caption>
      <thead><tr><th scope="col">No.</th><th scope="col">Due date</th><th scope="col" className="is-num">Principal</th><th scope="col" className="is-num">Interest</th><th scope="col" className="is-num">Installment</th><th scope="col" className="is-num">Paid</th><th scope="col" className="is-num">Balance</th><th scope="col">Status</th></tr></thead>
      <tbody>{account.schedule.map(line => <tr key={line.installment}><td>{line.installment}</td><td>{day(line.dueDate)}</td><td className="is-num">{inr(line.principalDue)}</td><td className="is-num">{inr(line.interestDue)}</td><td className="is-num">{inr(line.amountDue)}</td><td className="is-num">{inr(line.amountPaid)}</td><td className="is-num">{inr(line.outstanding)}</td><td><span className={`loan-acc-status is-${line.status.toLowerCase()}`}>{statusLabel[line.status]}</span></td></tr>)}</tbody>
    </table></div>

    <h3 className="loan-acc-sub">Receipts</h3>
    {account.repayments.length === 0 ? <div className="staff-empty">No repayments have been received.</div> : <ul className="portal-request-list" aria-label="Receipts">{account.repayments.map(receipt => <li key={receipt.id} className={receipt.reversal ? 'is-reversed' : ''}>
      <div className="portal-request-head"><div><b>{receipt.receiptNo} · {inr(receipt.amount)}</b><span>{day(receipt.receivedOn)} · {methodLabel[receipt.method]}{receipt.instrumentReference ? ` ${receipt.instrumentReference}` : ''}{receipt.postedByName ? ` · posted by ${receipt.postedByName}` : ''}</span></div><span className={`portal-request-status ${receipt.reversal ? 'is-declined' : 'is-converted'}`}>{receipt.reversal ? 'Reversed' : 'Posted'}</span></div>
      <p className="staff-muted">Settled {receipt.allocations.map(a => `installment ${a.installment} (${inr(a.interest)} interest, ${inr(a.principal)} principal)`).join('; ')}.{receipt.remarks ? ` Note: ${receipt.remarks}` : ''}</p>
      {receipt.reversal && <p className="portal-request-outcome">Reversed{receipt.reversal.actorName ? ` by ${receipt.reversal.actorName}` : ''} on {new Date(receipt.reversal.reversedAt).toLocaleDateString()}: {receipt.reversal.reason}</p>}
      {receipt.canReverse && reversing?.id !== receipt.id && <div className="portal-request-actions"><button type="button" className="staff-secondary portal-request-danger" onClick={() => { setError(''); setReversing({id: receipt.id, reason: ''}); }}>Reverse {receipt.receiptNo}</button></div>}
      {reversing?.id === receipt.id && <div className="portal-request-form">
        <label>Reason for reversing {receipt.receiptNo}<textarea rows={2} maxLength={500} value={reversing.reason} onChange={e => setReversing({id: receipt.id, reason: e.target.value})}/></label>
        <p>The receipt stays on record marked as reversed, and its amount is owed again. This cannot be undone.</p>
        <div className="portal-request-actions"><button type="button" className="staff-secondary portal-request-danger" disabled={busy || reversing.reason.trim().length < 3} onClick={() => reverse(receipt)}>Reverse receipt</button><button type="button" className="staff-secondary" disabled={busy} onClick={() => setReversing(null)}>Keep receipt</button></div>
      </div>}
      {!receipt.reversal && !receipt.canReverse && receipt.isOwn && receipt.id === account.repayments.find(r => !r.reversal)?.id && <p className="staff-muted">You posted this receipt, so only another staff member can reverse it.</p>}
    </li>)}</ul>}
  </section>;
}

/** Staff page: disbursement queue, loan accounts, and one account's schedule and receipts. */
export function LoanAccounts({staff}: {staff: Staff}) {
  const [accounts, setAccounts] = useState<Summary[]>([]); const [totals, setTotals] = useState<Totals | null>(null); const [filter, setFilter] = useState('ALL');
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [selected, setSelected] = useState<number | null>(null);
  const canRead = ['loan_accounts.read', 'loan_applications.read', 'customers.read'].every(p => staff.permissions.includes(p));

  async function load(which = filter) {
    try { const r = await axios.get(`${api}/accounts`, {params: {status: which}}); setAccounts(r.data.accounts); setTotals(r.data.totals); setError(''); }
    catch (e) { setError(axios.isAxiosError(e) && e.response?.status === 404 ? 'Loan accounts are not available in this environment.' : errorText(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { if (canRead) load(filter); else setLoading(false); }, [filter, canRead]);
  const open = (id: number) => { setSelected(id); window.setTimeout(() => document.getElementById('loan-account-detail')?.scrollIntoView({block: 'start'}), 150); };

  return <main className="staff-dashboard applications-page">
    <div className="application-breadcrumb"><Link to="/staff"><ArrowLeft size={16}/> Staff workspace</Link><span>/</span> Loan accounts</div>
    <div className="application-page-head"><div><div className="staff-eyebrow">LENDING OPERATIONS · DEVELOPMENT</div><h1>Loan accounts</h1><p>Pay out approved sanctions, follow each loan’s schedule and record repayments. Fictional data only.</p></div></div>
    {!canRead ? <div className="staff-empty">You do not have permission to view loan accounts.</div> : <>
      {totals && <dl className="loan-acc-tiles is-page" aria-label="Loan account totals">
        <div><dt>Open loans</dt><dd>{totals.open}<small>{totals.count} {totals.count === 1 ? 'account' : 'accounts'} in total</small></dd></div>
        <div><dt>Outstanding</dt><dd>{inr(totals.outstanding)}<small>Principal and interest still to collect</small></dd></div>
        <div className={totals.overdueCount > 0 ? 'is-alert' : ''}><dt>Overdue</dt><dd>{inr(totals.overdue)}<small>{totals.overdueCount} {totals.overdueCount === 1 ? 'loan' : 'loans'} behind schedule</small></dd></div>
      </dl>}
      <Disbursements staff={staff} onChanged={() => load()} openAccount={open}/>
      <section className="staff-table-card staff-anchor portal-request-queue loan-acc" id="accounts" aria-label="Loan accounts">
        <div className="staff-table-title"><div><div className="staff-eyebrow">ACCOUNTS</div><h2>Loan accounts</h2><p>Balances are calculated from the schedule and the receipts on record each time you look.</p></div>
          <label className="portal-request-filter">Show<select value={filter} onChange={e => setFilter(e.target.value)}><option value="ALL">All accounts</option><option value="ACTIVE">Open loans</option><option value="OVERDUE">Overdue only</option><option value="CLOSED">Closed loans</option></select></label></div>
        {error && <div className="staff-error" role="alert">{error}</div>}
        {loading ? <div className="staff-empty">Loading accounts…</div> : accounts.length === 0 ? <div className="staff-empty">{filter === 'ALL' ? 'No loan accounts yet. An account opens when a disbursement is approved.' : 'No loan accounts match this filter.'}</div> : <div className="loan-acc-scroll"><table className="loan-acc-table">
          <thead><tr><th scope="col">Account</th><th scope="col">Customer</th><th scope="col" className="is-num">Paid out</th><th scope="col" className="is-num">Outstanding</th><th scope="col" className="is-num">Overdue</th><th scope="col">Next due</th><th scope="col">Status</th><th scope="col"><span className="loan-acc-hidden">Actions</span></th></tr></thead>
          <tbody>{accounts.map(a => <tr key={a.id} className={selected === a.id ? 'is-selected' : ''}><th scope="row">{a.accountNo}<small>{a.applicationReference}</small></th><td>{a.customerName}<small>{a.customerNo}</small></td><td className="is-num">{inr(a.principal)}<small>{day(a.disbursedOn)}</small></td><td className="is-num">{inr(a.outstanding)}</td><td className="is-num">{inr(a.overdue)}</td><td>{a.nextDue ? <>{inr(a.nextDue.amount)}<small>{day(a.nextDue.dueDate)}</small></> : '—'}</td><td><span className={`loan-acc-status is-${a.status.toLowerCase()}`}>{statusLabel[a.status]}</span></td><td><button type="button" className="staff-secondary" onClick={() => open(a.id)}>Open {a.accountNo}</button></td></tr>)}</tbody>
        </table></div>}
      </section>
      {selected !== null && <AccountDetail id={selected} onChanged={() => load()} onClose={() => setSelected(null)}/>}
    </>}
  </main>;
}
