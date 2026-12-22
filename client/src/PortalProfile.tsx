// Customer portal profile page (/portal/profile): the signed-in customer manages their own account.
import {useEffect, useState, type FormEvent, type ReactNode} from 'react';
import axios from 'axios';
import {CheckCircle2, History, KeyRound, Mail, MapPin, MonitorSmartphone, ShieldCheck, UserRound} from 'lucide-react';

type Profile = {id: number; accountNo: string | null; fullName: string; email: string; memberSince: string; phone: string | null; dateOfBirth: string | null; addressLine1: string | null; addressLine2: string | null; city: string | null; state: string | null; postalCode: string | null; updatedAt: string | null};
type Activity = {id: number; action: string; detail: Record<string, unknown>; createdAt: string};
type View = {profile: Profile; completeness: {filled: number; total: number}; security: {activeSessions: number; otherSessions: number}; activity: Activity[]};
type PortalUser = {id: number; accountNo?: string | null; fullName: string; email: string};
type Details = {fullName: string; phone: string; dateOfBirth: string; addressLine1: string; addressLine2: string; city: string; state: string; postalCode: string};

const errorText = (e: unknown) => (axios.isAxiosError(e) && e.response?.data?.error) || 'Something went wrong. Please try again.';
const when = (text: string) => new Date(text.replace(' ', 'T') + 'Z');
const day = (text: string) => when(text).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'});
const dayTime = (text: string) => when(text).toLocaleString('en-IN', {day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'});
const toForm = (p: Profile): Details => ({fullName: p.fullName, phone: p.phone ?? '', dateOfBirth: p.dateOfBirth ?? '', addressLine1: p.addressLine1 ?? '', addressLine2: p.addressLine2 ?? '', city: p.city ?? '', state: p.state ?? '', postalCode: p.postalCode ?? ''});
/** The latest date of birth that makes someone 18 today. */
function adultCutoff() { const d = new Date(); d.setFullYear(d.getFullYear() - 18); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

function describe(a: Activity): {title: string; text: string} {
  const d = a.detail; const others = Number(d.otherSessionsSignedOut ?? 0);
  const also = others ? ` ${others} other ${others === 1 ? 'device was' : 'devices were'} signed out.` : '';
  if (a.action === 'DETAILS_UPDATED') return {title: 'Profile details updated', text: Array.isArray(d.fields) ? (d.fields as string[]).join(', ') : ''};
  if (a.action === 'EMAIL_CHANGED') return {title: 'Email address changed', text: `${String(d.from ?? '')} → ${String(d.to ?? '')}.${also}`};
  if (a.action === 'PASSWORD_CHANGED') return {title: 'Password changed', text: also.trim()};
  if (a.action === 'SESSIONS_SIGNED_OUT') { const n = Number(d.count ?? 0); return {title: 'Other devices signed out', text: `${n} ${n === 1 ? 'device' : 'devices'}`}; }
  return {title: a.action, text: ''};
}

function Card({id, label, title, text, icon, children}: {id: string; label: string; title: string; text?: string; icon: ReactNode; children: ReactNode}) {
  return <section className="customer-card pp-card" aria-labelledby={id}>
    <div className="customer-section-title"><div><div className="portal-label">{label}</div><h2 id={id}>{title}</h2>{text && <p>{text}</p>}</div><div className="customer-round-icon">{icon}</div></div>
    {children}
  </section>;
}
function Notice({ok, error}: {ok: string; error: string}) {
  return <>{error && <div className="portal-error" role="alert">{error}</div>}{ok && <div className="pp-ok" role="status"><CheckCircle2 size={16}/> {ok}</div>}</>;
}

export function PortalProfile({onUser}: {onUser: (u: PortalUser) => void}) {
  const [view, setView] = useState<View | null>(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState<Details | null>(null);
  const [invalid, setInvalid] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<Record<string, {ok: string; error: string}>>({});
  const [email, setEmail] = useState({email: '', currentPassword: ''});
  const [pass, setPass] = useState({currentPassword: '', newPassword: '', confirm: ''});

  /** Take a fresh copy from the server and keep the sidebar name and email in step. */
  function apply(v: View, resetForm: boolean) { setView(v); if (resetForm) setForm(toForm(v.profile)); onUser({id: v.profile.id, accountNo: v.profile.accountNo, fullName: v.profile.fullName, email: v.profile.email}); }
  useEffect(() => { axios.get('/api/portal/profile').then(r => apply(r.data, true)).catch(e => setLoadError(errorText(e))); }, []);
  const say = (key: string, ok: string, error = '') => setNote(n => ({...n, [key]: {ok, error}}));
  const noteFor = (key: string) => note[key] ?? {ok: '', error: ''};

  if (loadError) return <div className="customer-dashboard pp"><div className="portal-error" role="alert">{loadError}</div></div>;
  if (!view || !form) return <div className="customer-dashboard pp"><p className="pp-loading">Loading your profile…</p></div>;
  const p = view.profile;
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(p));
  const set = (key: keyof Details) => (e: {target: {value: string}}) => { setForm({...form, [key]: e.target.value}); setInvalid(invalid.filter(f => f !== key)); };
  const field = (key: keyof Details) => ({value: form[key], onChange: set(key), 'aria-invalid': invalid.includes(key) || undefined});

  async function saveDetails(e: FormEvent) {
    e.preventDefault(); setBusy('details'); say('details', '');
    try { const r = await axios.put('/api/portal/profile', form); apply(r.data, true); setInvalid([]); say('details', 'Your details are saved.'); }
    catch (err) { setInvalid(axios.isAxiosError(err) && Array.isArray(err.response?.data?.fields) ? err.response!.data.fields : []); say('details', '', errorText(err)); }
    finally { setBusy(''); }
  }
  async function changeEmail(e: FormEvent) {
    e.preventDefault(); setBusy('email'); say('email', '');
    try { const r = await axios.post('/api/portal/profile/email', email); apply(r.data, false); setEmail({email: '', currentPassword: ''}); say('email', 'Your email address is changed. Use it the next time you sign in.'); }
    catch (err) { say('email', '', errorText(err)); } finally { setBusy(''); }
  }
  async function changePassword(e: FormEvent) {
    e.preventDefault();
    if (pass.newPassword.length < 10) { say('password', '', 'Use at least 10 characters for the new password.'); return; }
    if (pass.newPassword !== pass.confirm) { say('password', '', 'The new password and its confirmation do not match.'); return; }
    setBusy('password'); say('password', '');
    try { const r = await axios.post('/api/portal/profile/password', {currentPassword: pass.currentPassword, newPassword: pass.newPassword}); apply(r.data, false); setPass({currentPassword: '', newPassword: '', confirm: ''}); say('password', 'Your password is changed. Any other devices were signed out.'); }
    catch (err) { say('password', '', errorText(err)); } finally { setBusy(''); }
  }
  async function signOutOthers() {
    setBusy('sessions'); say('sessions', '');
    try { const r = await axios.post('/api/portal/profile/sessions/sign-out-others', {}); apply(r.data, false); say('sessions', 'Other devices are signed out.'); }
    catch (err) { say('sessions', '', errorText(err)); } finally { setBusy(''); }
  }

  const {filled, total} = view.completeness; const others = view.security.otherSessions;
  return <div className="customer-dashboard pp">
    <div className="customer-dash-header"><div><div className="public-eyebrow"><span/> CUSTOMER PORTAL</div><h1>My profile</h1><p>Keep your contact details and sign-in information up to date.</p></div></div>
    <div className="pp-summary customer-card" role="region" aria-label="Account summary">
      <div className="pp-avatar" aria-hidden="true">{p.fullName.slice(0, 1).toUpperCase()}</div>
      <div className="pp-summary-main"><b>{p.fullName}</b><span>{p.email}</span></div>
      <dl className="pp-facts">
        <div><dt>Account ID</dt><dd>{p.accountNo ?? '—'}</dd></div>
        <div><dt>Member since</dt><dd>{day(p.memberSince)}</dd></div>
        <div><dt>Profile</dt><dd>{filled === total ? 'Complete' : `${filled} of ${total} details added`}</dd></div>
      </dl>
      <div className="pp-meter" role="progressbar" aria-label="Profile completeness" aria-valuemin={0} aria-valuemax={total} aria-valuenow={filled}><span style={{width: `${(filled / total) * 100}%`}}/></div>
    </div>
    <div className="pp-grid">
      <div className="pp-col">
        <Card id="pp-details" label="YOUR DETAILS" title="Personal details" text="These details help the branch contact you. They are not identity verification." icon={<UserRound size={20}/>}>
          <form className="pp-form" onSubmit={saveDetails} noValidate>
            <label className="pp-wide">Full name<input autoComplete="name" maxLength={100} required {...field('fullName')}/></label>
            <label>Phone number<input type="tel" autoComplete="tel" inputMode="tel" maxLength={20} placeholder="e.g. +91 98765 43210" {...field('phone')}/></label>
            <label>Date of birth<input type="date" autoComplete="bday" min="1900-01-01" max={adultCutoff()} {...field('dateOfBirth')}/><small>You must be 18 or older.</small></label>
            <h3 className="pp-wide pp-sub"><MapPin size={15}/> Address</h3>
            <label className="pp-wide">Address line 1<input autoComplete="address-line1" maxLength={120} placeholder="House or flat number, street" {...field('addressLine1')}/></label>
            <label className="pp-wide">Address line 2 <i>(optional)</i><input autoComplete="address-line2" maxLength={120} placeholder="Area or landmark" {...field('addressLine2')}/></label>
            <label>City<input autoComplete="address-level2" maxLength={80} {...field('city')}/></label>
            <label>State<input autoComplete="address-level1" maxLength={80} {...field('state')}/></label>
            <label>PIN code<input autoComplete="postal-code" inputMode="numeric" maxLength={6} placeholder="6 digits" {...field('postalCode')}/></label>
            <div className="pp-wide"><Notice {...noteFor('details')}/></div>
            <div className="pp-actions pp-wide"><button className="pp-primary" disabled={!dirty || busy === 'details'}>{busy === 'details' ? 'Saving…' : 'Save details'}</button>{dirty && <button type="button" className="pp-plain" onClick={() => { setForm(toForm(p)); setInvalid([]); say('details', ''); }}>Discard changes</button>}</div>
          </form>
        </Card>
        <Card id="pp-activity" label="HISTORY" title="Recent account activity" text="A permanent record of changes to your account." icon={<History size={20}/>}>
          {view.activity.length === 0 ? <p className="pp-empty">No changes yet. Updates to your details, email or password will be listed here.</p>
            : <ul className="pp-activity" aria-label="Account activity">{view.activity.map(a => { const d = describe(a); return <li key={a.id}><div><b>{d.title}</b>{d.text && <span>{d.text}</span>}</div><time dateTime={when(a.createdAt).toISOString()}>{dayTime(a.createdAt)}</time></li>; })}</ul>}
        </Card>
      </div>
      <div className="pp-col">
        <Card id="pp-email" label="SIGN-IN" title="Email address" text="You sign in with this address." icon={<Mail size={20}/>}>
          <p className="pp-current">Current email <b>{p.email}</b></p>
          <form className="pp-form pp-single" onSubmit={changeEmail}>
            <label>New email address<input type="email" autoComplete="email" required maxLength={254} value={email.email} onChange={e => setEmail({...email, email: e.target.value})}/></label>
            <label>Current password<input type="password" autoComplete="current-password" required maxLength={128} value={email.currentPassword} onChange={e => setEmail({...email, currentPassword: e.target.value})}/></label>
            <Notice {...noteFor('email')}/>
            <div className="pp-actions"><button className="pp-primary" disabled={busy === 'email' || !email.email || !email.currentPassword}>{busy === 'email' ? 'Changing…' : 'Change email'}</button></div>
          </form>
        </Card>
        <Card id="pp-password" label="SIGN-IN" title="Password" text="Use at least 10 characters. Changing it signs out your other devices." icon={<KeyRound size={20}/>}>
          <form className="pp-form pp-single" onSubmit={changePassword}>
            <label>Current password<input type="password" autoComplete="current-password" required maxLength={128} value={pass.currentPassword} onChange={e => setPass({...pass, currentPassword: e.target.value})}/></label>
            <label>New password<input type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={pass.newPassword} onChange={e => setPass({...pass, newPassword: e.target.value})}/></label>
            <label>Confirm new password<input type="password" autoComplete="new-password" required maxLength={128} value={pass.confirm} onChange={e => setPass({...pass, confirm: e.target.value})}/></label>
            <Notice {...noteFor('password')}/>
            <div className="pp-actions"><button className="pp-primary" disabled={busy === 'password' || !pass.currentPassword || !pass.newPassword || !pass.confirm}>{busy === 'password' ? 'Changing…' : 'Change password'}</button></div>
          </form>
        </Card>
        <Card id="pp-security" label="SECURITY" title="Signed-in devices" icon={<MonitorSmartphone size={20}/>}>
          <p className="pp-current"><ShieldCheck size={16}/> {others === 0 ? 'You are signed in on this device only.' : `You are also signed in on ${others} other ${others === 1 ? 'device' : 'devices'}.`}</p>
          <Notice {...noteFor('sessions')}/>
          <div className="pp-actions"><button type="button" className="pp-secondary" disabled={others === 0 || busy === 'sessions'} onClick={signOutOthers}>{busy === 'sessions' ? 'Signing out…' : 'Sign out other devices'}</button></div>
          <p className="pp-hint">Sign-ins end on their own after 8 hours.</p>
        </Card>
      </div>
    </div>
  </div>;
}
