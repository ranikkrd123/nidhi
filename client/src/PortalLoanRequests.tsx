import {useEffect, useMemo, useRef, useState} from 'react';
import axios from 'axios';
import {HandCoins, Send} from 'lucide-react';

type Product = {productId: number; revisionId: number; name: string; category: string; description: string; currency: string; minAmount: string; maxAmount: string; minTenure: number; maxTenure: number; termKind: string; annualRate: string | null; interestMethod: string | null};
type Branch = {branchId: number; branchName: string; institution: string; products: Product[]};
type LoanRequest = {id: number; reference: string; branchName: string; institution: string; productName: string; principal: string; termCount: number; purpose: string; status: string; sequence: number; declineReason: string | null; applicationReference: string | null; createdAt: string};

const errorText = (e: unknown) => (axios.isAxiosError(e) && typeof e.response?.data?.error === 'string' ? e.response.data.error : 'Request failed or network unavailable.');
const amount = (value: string, currency = 'INR') => { const n = Number(value); return Number.isFinite(n) ? new Intl.NumberFormat('en-IN', {style: 'currency', currency, maximumFractionDigits: 2}).format(n) : value; };
const statusLabel: Record<string, string> = {SUBMITTED: 'Under review', WITHDRAWN: 'Withdrawn', DECLINED: 'Declined', CONVERTED: 'Accepted for processing'};
const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `key-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);
const moneyPattern = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
/** Select value for a request that names no product: any amount, the branch picks the product. */
const OPEN = 'open';

export function PortalLoanRequests() {
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [requests, setRequests] = useState<LoanRequest[]>([]);
  const [maxOpen, setMaxOpen] = useState(3);
  const [unavailable, setUnavailable] = useState(false);
  const [branchId, setBranchId] = useState(''); const [productId, setProductId] = useState('');
  const [principal, setPrincipal] = useState(''); const [term, setTerm] = useState(''); const [purpose, setPurpose] = useState(''); const [phone, setPhone] = useState(''); const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [withdrawing, setWithdrawing] = useState<number | null>(null);
  const key = useRef(newKey()); const lock = useRef(false);

  async function load() {
    try {
      const [o, r] = await Promise.all([axios.get('/api/portal/loan-requests/options'), axios.get('/api/portal/loan-requests')]);
      const list = o.data.branches as Branch[];
      setBranches(list); setMaxOpen(o.data.maxOpenRequests); setRequests(r.data.requests);
      setBranchId(current => (list.some(b => String(b.branchId) === current) ? current : list.length === 1 ? String(list[0].branchId) : ''));
    } catch (e) { if (axios.isAxiosError(e) && e.response?.status === 404) setUnavailable(true); else setError(errorText(e)); setBranches(current => current ?? []); }
  }
  useEffect(() => { load(); }, []);

  const branch = branches?.find(b => String(b.branchId) === branchId);
  const product = branch?.products.find(p => String(p.productId) === productId);
  const openRequest = !!branch && productId === OPEN;
  useEffect(() => { if (branch && productId !== OPEN && !branch.products.some(p => String(p.productId) === productId)) setProductId(branch.products.length === 0 ? OPEN : branch.products.length === 1 ? String(branch.products[0].productId) : ''); }, [branchId, branches]);
  // A new attempt gets a new key; an identical retry after a lost response reuses it and is not duplicated.
  useEffect(() => { key.current = newKey(); }, [branchId, productId, principal, term, purpose, phone]);

  const open = requests.filter(r => r.status === 'SUBMITTED').length;
  const problems = useMemo(() => {
    const p: Record<string, string> = {};
    if (!branch) p.branch = 'Choose a branch.';
    if (!product && !openRequest) p.product = 'Choose a loan product, or ask for any amount.';
    if (!moneyPattern.test(principal.trim())) p.principal = 'Enter an amount using digits, with up to 2 decimal places.';
    else if (Number(principal) <= 0) p.principal = 'Enter an amount greater than zero.';
    else if (product && (Number(principal) < Number(product.minAmount) || Number(principal) > Number(product.maxAmount))) p.principal = `Enter an amount between ${amount(product.minAmount, product.currency)} and ${amount(product.maxAmount, product.currency)}.`;
    if (!/^\d{1,3}$/.test(term.trim())) p.term = 'Enter the term as a whole number.';
    else if (product && (Number(term) < product.minTenure || Number(term) > product.maxTenure)) p.term = `Enter a term between ${product.minTenure} and ${product.maxTenure}.`;
    else if (!product && (Number(term) < 1 || Number(term) > 360)) p.term = 'Enter a term between 1 and 360 months.';
    if (purpose.trim().length < 3) p.purpose = 'Tell us what the loan is for (at least 3 characters).';
    if (!/^[0-9+() -]{0,20}$/.test(phone.trim())) p.phone = 'Use digits, spaces, +, ( ) or - only (up to 20 characters).';
    if (!consent) p.consent = 'Please confirm the declaration.';
    return p;
  }, [branch, product, openRequest, principal, term, purpose, phone, consent]);
  const show = (field: string) => (touched && problems[field] ? <small className="loan-field-error" id={`loan-${field}-error`}>{problems[field]}</small> : null);
  const invalid = (field: string) => (touched && problems[field] ? {'aria-invalid': true as const, 'aria-describedby': `loan-${field}-error`} : {});

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setTouched(true); setNotice(''); setError('');
    if (Object.keys(problems).length || !branch || (!product && !openRequest) || lock.current) return;
    lock.current = true; setBusy(true);
    try {
      const r = await axios.post('/api/portal/loan-requests', {branchId: branch.branchId, ...(product ? {productId: product.productId, revisionId: product.revisionId} : {}), principal: principal.trim(), termCount: Number(term), purpose: purpose.trim(), contactPhone: phone.trim(), consent: true, idempotencyKey: key.current});
      setNotice(`Request ${r.data.request.reference} received. This is not a loan approval or offer; the branch will review it.`);
      setPrincipal(''); setTerm(''); setPurpose(''); setPhone(''); setConsent(false); setTouched(false);
      await load();
    } catch (err) { setError(errorText(err)); if (axios.isAxiosError(err) && [404, 409].includes(err.response?.status ?? 0)) await load(); }
    finally { lock.current = false; setBusy(false); }
  }
  async function withdraw(r: LoanRequest) {
    if (lock.current) return; lock.current = true; setBusy(true); setError(''); setNotice('');
    try { await axios.post(`/api/portal/loan-requests/${r.id}/withdraw`, {expectedSequence: r.sequence}); setNotice(`Request ${r.reference} withdrawn.`); }
    catch (err) { setError(errorText(err)); }
    finally { setWithdrawing(null); await load(); lock.current = false; setBusy(false); }
  }

  const termWord = product?.termKind === 'INSTALLMENTS' ? 'installments' : 'months';
  return <section className="customer-card loan-card" aria-label="Apply for a loan">
    <div className="customer-section-title"><div><div className="portal-label">LOANS</div><h2>Apply for a loan</h2><p>Send a loan request to a branch. Staff will review it and contact you. A request is not an approval or an offer.</p></div><div className="customer-round-icon"><HandCoins size={20}/></div></div>
    {error && <p className="portal-error" role="alert">{error}</p>}
    <p className="link-notice" role="status">{notice}</p>
    {branches === null ? <p className="loan-muted">Loading loan products…</p>
      : unavailable ? <p className="loan-muted">Loan requests are not available in this environment.</p>
      : branches.length === 0 ? <p className="loan-muted">No branch is accepting loan requests right now. Please check again later.</p>
      : open >= maxOpen ? <p className="loan-muted">You have {open} open requests, which is the maximum. Withdraw one or wait for a decision before sending another.</p>
      : <form className="loan-form" onSubmit={submit} noValidate>
        <div className="loan-grid">
          <label>Branch<select value={branchId} onChange={e => setBranchId(e.target.value)} {...invalid('branch')}><option value="">Select a branch</option>{branches.map(b => <option key={b.branchId} value={b.branchId}>{b.branchName} — {b.institution}</option>)}</select>{show('branch')}</label>
          <label>Loan product<select value={productId} onChange={e => setProductId(e.target.value)} disabled={!branch} {...invalid('product')}><option value="">{branch ? 'Select a product' : 'Choose a branch first'}</option>{branch?.products.map(p => <option key={p.productId} value={p.productId}>{p.name}</option>)}{branch && <option value={OPEN}>Not sure — any amount, let the branch advise</option>}</select>{show('product')}</label>
        </div>
        {product && <dl className="loan-terms" aria-label="Product limits"><div><dt>Amount</dt><dd>{amount(product.minAmount, product.currency)} to {amount(product.maxAmount, product.currency)}</dd></div><div><dt>Term</dt><dd>{product.minTenure} to {product.maxTenure} {termWord}</dd></div>{product.annualRate && <div><dt>Indicative rate</dt><dd>{product.annualRate}% a year{product.interestMethod ? ` (${product.interestMethod.toLowerCase().replace(/_/g, ' ')})` : ''}</dd></div>}{product.category && <div><dt>Type</dt><dd>{product.category}</dd></div>}</dl>}
        {openRequest && <p className="loan-open-note" role="note">Ask for any amount and term. The branch will choose a suitable loan product and may agree a different amount or term with you.</p>}
        <div className="loan-grid">
          <label>Amount requested<input inputMode="decimal" autoComplete="off" value={principal} onChange={e => setPrincipal(e.target.value)} placeholder={product ? `For example ${Number(product.minAmount)}` : 'Amount'} {...invalid('principal')}/>{show('principal')}</label>
          <label>Term ({termWord})<input inputMode="numeric" autoComplete="off" value={term} onChange={e => setTerm(e.target.value)} placeholder={product ? `${product.minTenure} to ${product.maxTenure}` : openRequest ? '1 to 360' : 'Term'} {...invalid('term')}/>{show('term')}</label>
        </div>
        <label>Purpose of the loan<textarea rows={3} maxLength={500} value={purpose} onChange={e => setPurpose(e.target.value)} placeholder="What will you use the loan for?" {...invalid('purpose')}/>{show('purpose')}</label>
        <label>Contact phone (optional)<input type="tel" autoComplete="tel" maxLength={20} value={phone} onChange={e => setPhone(e.target.value)} {...invalid('phone')}/>{show('phone')}</label>
        <div><label className="loan-consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} {...invalid('consent')}/><span>I confirm these details are correct and I understand this is a request for review, not a loan approval.</span></label>{show('consent')}</div>
        <div className="link-actions"><button type="submit" className="portal-link-primary" disabled={busy}><Send size={15}/> {busy ? 'Sending…' : 'Send loan request'}</button></div>
      </form>}
    {requests.length > 0 && <div className="loan-requests"><h3>My loan requests</h3><ul className="loan-request-list">{requests.map(r => <li key={r.id}>
      <div className="loan-request-head"><div><b>{r.productName}</b><span>{r.reference} · {new Date(r.createdAt).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'})} · {r.branchName}</span></div><span className={`loan-status loan-status-${r.status.toLowerCase()}`}>{statusLabel[r.status] || r.status}</span></div>
      <p>{amount(r.principal)} over {r.termCount} periods · {r.purpose}</p>
      {r.status === 'DECLINED' && r.declineReason && <p className="loan-outcome"><b>Reason:</b> {r.declineReason}</p>}
      {r.status === 'CONVERTED' && <p className="loan-outcome">The branch opened application <b>{r.applicationReference}</b> for review. This is not an approval.</p>}
      {r.status === 'SUBMITTED' && (withdrawing === r.id
        ? <div className="link-actions"><span className="loan-confirm">Withdraw this request?</span><button type="button" className="portal-link-primary" disabled={busy} onClick={() => withdraw(r)}>Yes, withdraw {r.reference}</button><button type="button" className="portal-link-secondary" disabled={busy} onClick={() => setWithdrawing(null)}>Keep it</button></div>
        : <div className="link-actions"><button type="button" className="portal-link-secondary" disabled={busy} onClick={() => setWithdrawing(r.id)}>Withdraw {r.reference}</button></div>)}
    </li>)}</ul></div>}
  </section>;
}
