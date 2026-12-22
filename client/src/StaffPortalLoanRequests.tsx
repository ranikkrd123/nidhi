import {useEffect, useRef, useState} from 'react';
import axios from 'axios';

type Staff = {id: number; branchId: number | null; permissions: string[]};
type Event = {sequence: number; action: string; reason: string; by: string; staffName: string | null; createdAt: string};
type Item = {id: number; reference: string; branchId: number; branchName: string; productName: string; openRequest: boolean; principal: string; termCount: number; purpose: string; contactPhone: string; status: string; sequence: number; applicant: {fullName: string; email: string; accountNo: string | null; verified: boolean}; application: {id: number; reference: string} | null; events: Event[]; createdAt: string; canAct: boolean};
type Customer = {id: number; customerNo: string; fullName: string; branchId: number; status: string; archived?: number};
type Product = {id: number; code: string; config: {name: string; minAmount: string; maxAmount: string; minTenure: number; maxTenure: number}};
const moneyPattern = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;

const errorText = (e: unknown) => (axios.isAxiosError(e) && typeof e.response?.data?.error === 'string' ? e.response.data.error : 'Request failed or service unavailable.');
const amount = (value: string) => { const n = Number(value); return Number.isFinite(n) ? new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR'}).format(n) : value; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const statusLabel: Record<string, string> = {SUBMITTED: 'Open', WITHDRAWN: 'Withdrawn', DECLINED: 'Declined', CONVERTED: 'Converted'};

/** Queue of loan requests sent from the customer portal, for the staff member's branch. */
export function StaffPortalLoanRequests({staff, onConverted, openDetail}: {staff: Staff; onConverted: () => void; openDetail: (id: number) => void}) {
  const [items, setItems] = useState<Item[]>([]); const [openCount, setOpenCount] = useState(0); const [canManage, setCanManage] = useState(false);
  const [filter, setFilter] = useState<'SUBMITTED' | 'ALL'>('SUBMITTED'); const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [action, setAction] = useState<{id: number; kind: 'convert' | 'decline'} | null>(null);
  const [customerId, setCustomerId] = useState(''); const [date, setDate] = useState(today()); const [reason, setReason] = useState('');
  const [products, setProducts] = useState<Product[] | null>(null); const [productId, setProductId] = useState(''); const [agreedAmount, setAgreedAmount] = useState(''); const [agreedTerm, setAgreedTerm] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const lock = useRef(false);

  async function load(which = filter) {
    try { const r = await axios.get('/api/staff/loan-applications/portal-requests', {params: {status: which}}); setItems(r.data.requests); setOpenCount(r.data.openCount); setCanManage(r.data.canManage); }
    catch (e) { setError(errorText(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(filter); }, [filter]);
  async function begin(item: Item, kind: 'convert' | 'decline') {
    setError(''); setNotice(''); setAction({id: item.id, kind}); setCustomerId(''); setReason(''); setDate(today()); setProductId(''); setAgreedAmount(item.principal); setAgreedTerm(String(item.termCount));
    if (kind === 'convert' && item.openRequest) {
      setProducts(null);
      try { const r = await axios.get('/api/staff/loan-products', {params: {status: 'ACTIVE', branchId: item.branchId, page: 1, pageSize: 100}}); setProducts(r.data.products as Product[]); }
      catch (e) { setProducts([]); setError(errorText(e)); }
    }
    if (kind === 'convert' && customers === null) {
      try { const r = await axios.get('/api/staff/customers'); setCustomers((r.data.customers as Customer[]).filter(c => c.branchId === item.branchId && c.status === 'ACTIVE' && !c.archived)); }
      catch (e) { setCustomers([]); setError(errorText(e)); }
    }
  }
  async function run(item: Item) {
    if (!action || lock.current) return; lock.current = true; setBusy(true); setError(''); setNotice('');
    try {
      if (action.kind === 'convert') {
        const r = await axios.post(`/api/staff/loan-applications/portal-requests/${item.id}/convert`, {expectedSequence: item.sequence, customerId: Number(customerId), applicationDate: date, ...(item.openRequest ? {productId: Number(productId), principal: agreedAmount.trim(), termCount: Number(agreedTerm)} : {})});
        setNotice(`Draft application ${r.data.application.reference} created from ${item.reference}. No loan or financial transaction was created.`); onConverted();
      } else {
        await axios.post(`/api/staff/loan-applications/portal-requests/${item.id}/decline`, {expectedSequence: item.sequence, reason: reason.trim()});
        setNotice(`Request ${item.reference} declined. The applicant can read the reason in the portal.`);
      }
      setAction(null);
    } catch (e) { setError(errorText(e)); }
    finally { await load(); lock.current = false; setBusy(false); }
  }
  const who = (item: Item, kind: string) => { const name = item.events.find(e => e.action === kind)?.staffName; return name ? ` by ${name}` : ''; };

  return <section className="staff-table-card staff-anchor portal-request-queue" id="portal-loan-requests" aria-label="Portal loan requests">
    <div className="staff-table-title"><div><div className="staff-eyebrow">CUSTOMER PORTAL</div><h2>Portal loan requests <span className="portal-request-count">{openCount} open</span></h2><p>Requests sent by portal users to {staff.permissions.includes('loan_applications.read.all') ? 'your institution' : 'your branch'}. Portal accounts are not identity-verified: check the person against the customer record before converting a request.</p></div>
      <label className="portal-request-filter">Show<select value={filter} onChange={e => setFilter(e.target.value as 'SUBMITTED' | 'ALL')}><option value="SUBMITTED">Open requests</option><option value="ALL">All requests</option></select></label></div>
    {error && <div className="staff-error" role="alert">{error}</div>}
    <div className="portal-request-notice" role="status">{notice}</div>
    {loading ? <div className="staff-empty">Loading requests…</div> : items.length === 0 ? <div className="staff-empty">{filter === 'SUBMITTED' ? 'No open portal loan requests.' : 'No portal loan requests yet.'}</div> : <ul className="portal-request-list">{items.map(item => {
      const active = action?.id === item.id ? action.kind : null;
      return <li key={item.id}>
        <div className="portal-request-head"><div><b>{item.reference}</b><span>{new Date(item.createdAt).toLocaleString()} · {item.branchName}</span></div><span className={`portal-request-status is-${item.status.toLowerCase()}`}>{statusLabel[item.status] || item.status}</span></div>
        <dl className="portal-request-facts">
          <div><dt>Applicant</dt><dd>{item.applicant.fullName}<small>{item.applicant.accountNo ? `${item.applicant.accountNo} · ` : ''}{item.applicant.email}{item.contactPhone ? ` · ${item.contactPhone}` : ''}</small><small className="portal-request-unverified">Unverified portal account</small></dd></div>
          <div><dt>Product</dt><dd>{item.productName}</dd></div>
          <div><dt>Amount and term</dt><dd>{amount(item.principal)}<small>{item.termCount} {item.openRequest ? 'months' : 'periods'}</small>{item.openRequest && <small className="portal-request-unverified">No product chosen by the applicant</small>}</dd></div>
          <div><dt>Purpose</dt><dd>{item.purpose}</dd></div>
        </dl>
        {item.status === 'DECLINED' && <p className="portal-request-outcome">Declined{who(item, 'DECLINED')}: {item.events.find(e => e.action === 'DECLINED')?.reason}</p>}
        {item.application && <p className="portal-request-outcome">Converted to <button type="button" className="portal-request-link" onClick={() => openDetail(item.application!.id)}>application {item.application.reference}</button>{who(item, 'CONVERTED')}.</p>}
        {item.status === 'SUBMITTED' && !item.canAct && <p className="staff-muted">{canManage ? 'Only staff of this request’s branch can act on it.' : 'You can view this request but not act on it.'}</p>}
        {item.canAct && canManage && !active && <div className="portal-request-actions"><button type="button" className="staff-secondary staff-primary" onClick={() => begin(item, 'convert')}>Convert {item.reference} to application</button><button type="button" className="staff-secondary" onClick={() => begin(item, 'decline')}>Decline {item.reference}</button></div>}
        {item.canAct && !canManage && <p className="staff-muted">Converting needs permission to create loan applications.</p>}
        {active === 'convert' && <div className="portal-request-form">
          <p><b>Convert to a draft application.</b> Choose the customer record this person matches. The application is created on the product’s current approved terms.{item.openRequest ? ' The applicant did not choose a product: pick one, and enter the amount and term you agreed with them.' : ''}</p>
          {item.openRequest && (() => { const chosen = products?.find(p => String(p.id) === productId); return <div className="portal-request-fields is-open">
            <label>Loan product<select value={productId} onChange={e => setProductId(e.target.value)} disabled={products === null}><option value="">{products === null ? 'Loading products…' : products.length ? 'Select a product' : 'No active products for this branch'}</option>{products?.map(p => <option key={p.id} value={p.id}>{p.config.name} · {p.code}</option>)}</select></label>
            <label>Agreed amount (₹)<input inputMode="decimal" value={agreedAmount} onChange={e => setAgreedAmount(e.target.value)}/></label>
            <label>Agreed term<input inputMode="numeric" value={agreedTerm} onChange={e => setAgreedTerm(e.target.value)}/></label>
            <small className="portal-request-limits">{chosen ? `This product allows ${amount(chosen.config.minAmount)} to ${amount(chosen.config.maxAmount)} over ${chosen.config.minTenure} to ${chosen.config.maxTenure} periods.` : `The applicant asked for ${amount(item.principal)} over ${item.termCount} months.`}</small>
          </div>; })()}
          <div className="portal-request-fields">
            <label>Customer record<select value={customerId} onChange={e => setCustomerId(e.target.value)} disabled={customers === null}><option value="">{customers === null ? 'Loading customers…' : customers.length ? 'Select a customer' : 'No active customers in this branch'}</option>{customers?.map(c => <option key={c.id} value={c.id}>{c.fullName} · {c.customerNo}</option>)}</select></label>
            <label>Application date<input type="date" value={date} onChange={e => setDate(e.target.value)}/></label>
          </div>
          <div className="portal-request-actions"><button type="button" className="staff-secondary staff-primary" disabled={busy || !customerId || !date || (item.openRequest && (!productId || !moneyPattern.test(agreedAmount.trim()) || !/^[1-9]\d{0,2}$/.test(agreedTerm.trim())))} onClick={() => run(item)}>Create draft application</button><button type="button" className="staff-secondary" disabled={busy} onClick={() => setAction(null)}>Cancel</button></div>
        </div>}
        {active === 'decline' && <div className="portal-request-form">
          <label>Reason for declining (shown to the applicant)<textarea rows={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)}/></label>
          <div className="portal-request-actions"><button type="button" className="staff-secondary portal-request-danger" disabled={busy || reason.trim().length < 3} onClick={() => run(item)}>Decline request</button><button type="button" className="staff-secondary" disabled={busy} onClick={() => setAction(null)}>Cancel</button></div>
        </div>}
      </li>;
    })}</ul>}
  </section>;
}
