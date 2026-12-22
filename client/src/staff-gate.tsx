import {useEffect,useState,type ReactNode} from 'react';
import {Link} from 'react-router-dom';
import axios from 'axios';
import {LockKeyhole,ArrowRight} from 'lucide-react';
/** Shows its children only to a signed-in staff member. */
export function StaffGate({children}:{children:ReactNode}){const [state,setState]=useState<'loading'|'signedOut'|'ready'>('loading');useEffect(()=>{let live=true;axios.get('/api/staff/me').then(()=>{if(live)setState('ready')}).catch(()=>{if(live)setState('signedOut')});return()=>{live=false}},[]);if(state==='loading')return <div className="app-loading" role="status">Checking staff access…</div>;if(state!=='ready')return <div className="content narrow"><section className="panel unavailable"><div className="empty-icon"><LockKeyhole size={22}/></div><h2>Staff sign-in required</h2><p>This page is for staff only. Sign in with your authorized staff account to continue.</p><Link className="btn-dark-custom" to="/staff">Open staff portal <ArrowRight size={16}/></Link></section></div>;return <>{children}</>}
