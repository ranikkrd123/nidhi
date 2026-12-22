// Customer portal calculators (/portal/calculators): loan EMI, fixed deposit and recurring deposit estimates.
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {Link} from 'react-router-dom';
import axios from 'axios';
import {ArrowRight, Calculator, CalendarClock, HandCoins, Landmark} from 'lucide-react';

type Kind = 'emi' | 'fd' | 'rd';
type Line = {label: string; value: string; strong?: boolean};
type Result = {kind: Kind; headline: string; total: string; lines: Line[]; share: number; note: string};
const money = (v: number) => new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR', maximumFractionDigits: 2}).format(v);
type Range = {min: number; max: number; step: number};
const tabs: {kind: Kind; title: string; text: string; icon: typeof HandCoins; amount: string; defaults: {amount: string; rate: string; months: string}; ranges: {amount: Range; rate: Range; months: Range}}[] = [
  {kind: 'emi', title: 'Loan EMI', text: 'Estimate a monthly repayment', icon: HandCoins, amount: 'Loan amount (₹)', defaults: {amount: '100000', rate: '12', months: '12'}, ranges: {amount: {min: 10000, max: 5000000, step: 10000}, rate: {min: 1, max: 36, step: 0.25}, months: {min: 1, max: 120, step: 1}}},
  {kind: 'fd', title: 'Fixed deposit', text: 'See a one-time deposit grow', icon: Landmark, amount: 'Deposit amount (₹)', defaults: {amount: '100000', rate: '7', months: '12'}, ranges: {amount: {min: 1000, max: 5000000, step: 1000}, rate: {min: 1, max: 15, step: 0.1}, months: {min: 1, max: 120, step: 1}}},
  {kind: 'rd', title: 'Recurring deposit', text: 'Plan monthly savings', icon: CalendarClock, amount: 'Monthly deposit (₹)', defaults: {amount: '5000', rate: '7', months: '12'}, ranges: {amount: {min: 500, max: 100000, step: 500}, rate: {min: 1, max: 15, step: 0.1}, months: {min: 1, max: 120, step: 1}}},
];

export function PortalCalculators() {
  const [kind, setKind] = useState<Kind>('emi');
  const [values, setValues] = useState(Object.fromEntries(tabs.map(t => [t.kind, t.defaults])) as Record<Kind, {amount: string; rate: string; months: string}>);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const tab = tabs.find(t => t.kind === kind)!; const v = values[kind];
  const set = (key: 'amount' | 'rate' | 'months') => (e: {target: {value: string}}) => { setValues({...values, [kind]: {...v, [key]: e.target.value}}); setError(''); };
  const choose = (k: Kind) => { if (k === kind) return; setKind(k); setResult(null); setError(''); };

  const latest = useRef(0);
  // The estimate follows the numbers: it is worked out again shortly after any change.
  useEffect(() => { const timer = window.setTimeout(() => { void calculate(true); }, 400); return () => window.clearTimeout(timer); }, [kind, v.amount, v.rate, v.months]);
  function submit(e: FormEvent) { e.preventDefault(); void calculate(false); }
  async function calculate(quiet: boolean) {
    const run = ++latest.current;
    const amount = Number(v.amount), rate = Number(v.rate), months = Number(v.months);
    if (!(amount > 0) || amount > 1000000000) { setError('Enter an amount above 0 and at most 1,00,00,00,000.'); return; }
    if (v.rate.trim() === '' || !(rate >= 0) || rate > 100) { setError('Enter an interest rate from 0 to 100.'); return; }
    if (!Number.isInteger(months) || months < 1 || months > 600) { setError('Enter a term from 1 to 600 whole months.'); return; }
    if (!quiet) setBusy(true); setError('');
    try {
      if (kind === 'emi') {
        const r = (await axios.post('/api/portal/calculators/emi', {principal: amount, annualPercent: rate, months})).data as {monthlyPayment: number; totalPayment: number; totalInterest: number; disclaimer: string};
        if (run !== latest.current) return;
        setResult({kind, headline: 'Estimated monthly payment', total: money(r.monthlyPayment), share: r.totalPayment > 0 ? amount / r.totalPayment * 100 : 100, note: r.disclaimer,
          lines: [{label: 'Loan amount', value: money(amount)}, {label: 'Total interest', value: money(r.totalInterest)}, {label: 'Total repayment', value: money(r.totalPayment), strong: true}]});
      } else {
        const r = (await axios.post(`/api/portal/calculators/${kind}`, {amount, annualPercent: rate, months})).data as {principal: number; interest: number; maturity: number; assumptions: string; disclaimer: string};
        if (run !== latest.current) return;
        setResult({kind, headline: 'Estimated maturity value', total: money(r.maturity), share: r.maturity > 0 ? r.principal / r.maturity * 100 : 100, note: `${r.assumptions} ${r.disclaimer}`,
          lines: [{label: kind === 'fd' ? 'Amount deposited' : 'Total deposited', value: money(r.principal)}, {label: 'Estimated interest', value: '+ ' + money(r.interest)}, {label: 'Maturity value', value: money(r.maturity), strong: true}]});
      }
    } catch (err) { if (run !== latest.current) return; const status = axios.isAxiosError(err) ? err.response?.status : 0; setError(status === 400 ? 'Please check the numbers and try again.' : status === 429 ? 'Too many calculations in a short time. Please wait a moment and try again.' : 'Unable to calculate right now. Please try again.'); }
    finally { if (!quiet) setBusy(false); }
  }

  return <div className="customer-dashboard pp pc">
    <div className="customer-dash-header"><div><div className="public-eyebrow"><span/> CUSTOMER PORTAL</div><h1>Calculators</h1><p>Work out a loan repayment or see how savings could grow. These are estimates to help you plan.</p></div></div>
    <div className="pc-tabs" role="tablist" aria-label="Choose a calculator">{tabs.map(t => { const Icon = t.icon; return <button key={t.kind} type="button" role="tab" id={`pc-tab-${t.kind}`} aria-selected={kind === t.kind} aria-controls="pc-panel" className={'pc-tab' + (kind === t.kind ? ' is-selected' : '')} onClick={() => choose(t.kind)}><span className="pc-tab-icon"><Icon size={18}/></span><span><b>{t.title}</b><small>{t.text}</small></span></button>; })}</div>
    <div className="pc-grid" role="tabpanel" id="pc-panel" aria-labelledby={`pc-tab-${kind}`}>
      <section className="customer-card pp-card" aria-label={`${tab.title} details`}>
        <div className="customer-section-title"><div><div className="portal-label">{tab.title.toUpperCase()}</div><h2>Enter the details</h2></div><div className="customer-round-icon"><Calculator size={20}/></div></div>
        <form className="pp-form pp-single" onSubmit={submit} noValidate>
          {([['amount', tab.amount, 'decimal'], ['rate', 'Annual interest rate (%)', 'decimal'], ['months', 'Term (months)', 'numeric']] as const).map(([key, label, mode]) => { const r = tab.ranges[key]; const n = Number(v[key]); const at = Number.isFinite(n) ? Math.max(r.min, Math.min(r.max, n)) : r.min; const show = (x: number) => key === 'amount' ? money(x).replace(/\.00$/, '') : key === 'rate' ? `${x}%` : `${x} ${x === 1 ? 'month' : 'months'}`;
            return <div className="pc-field" key={key}>
              <label>{label}<input type="number" inputMode={mode} min={key === 'rate' ? 0 : 1} max={key === 'rate' ? 100 : key === 'months' ? 600 : undefined} step={key === 'months' ? 1 : 'any'} value={v[key]} onChange={set(key)}/></label>
              <input className="pc-range" type="range" aria-label={`${label.replace(/ \(.*\)$/, '')} slider`} min={r.min} max={r.max} step={r.step} value={at} style={{'--pc-fill': `${(at - r.min) / (r.max - r.min) * 100}%`} as React.CSSProperties} onChange={set(key)}/>
              <div className="pc-range-ends" aria-hidden="true"><span>{show(r.min)}</span><span>{show(r.max)}</span></div>
            </div>; })}
          {error && <div className="portal-error" role="alert">{error}</div>}
          <div className="pp-actions"><button className="pp-primary" disabled={busy}>{busy ? 'Calculating…' : 'Calculate'}</button></div>
        </form>
      </section>
      <section className="customer-card pp-card pc-result" aria-label="Your estimate" aria-live="polite">
        <div className="portal-label">YOUR ESTIMATE</div>
        {result ? <>
          <p className="pc-headline">{result.headline}</p>
          <p className="pc-total">{result.total}</p>
          <div className="pc-bar" aria-hidden="true"><span style={{width: `${Math.max(0, Math.min(100, result.share))}%`}}/></div>
          <div className="pc-legend" aria-hidden="true"><span><i className="pc-dot-a"/> {result.kind === 'emi' ? 'Loan amount' : 'Deposited'}</span><span><i className="pc-dot-b"/> Interest</span></div>
          <dl className="pc-lines">{result.lines.map(l => <div key={l.label} className={l.strong ? 'is-strong' : ''}><dt>{l.label}</dt><dd>{l.value}</dd></div>)}</dl>
          <p className="pp-hint">{result.note}</p>
          {result.kind === 'emi' && <Link className="pc-apply" to="/portal#loans">Apply for a loan <ArrowRight size={15}/></Link>}
        </> : <p className="pp-empty">{error ? 'Correct the details to see your estimate here.' : 'Working out your estimate…'}</p>}
      </section>
    </div>
  </div>;
}
