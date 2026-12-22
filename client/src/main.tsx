import {lazy, Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter, Link, useLocation} from 'react-router-dom';
import 'bootstrap/dist/css/bootstrap-reboot.min.css'; import './style.css';
// Each area of the site is loaded only when it is visited, so no visitor downloads the others.
const PublicWebsite=lazy(()=>import('./Public').then(m=>({default:m.PublicWebsite})));
const CustomerPortal=lazy(()=>import('./Portal').then(m=>({default:m.CustomerPortal})));
const StaffPortal=lazy(()=>import('./StaffPortal').then(m=>({default:m.StaffPortal})));
const Tools=lazy(()=>import('./Tools'));
const staffPaths=['/staff','/staff/loan-applications','/staff/loan-accounts'];
const toolPaths=['/tools','/tools/fd','/tools/rd','/calculator'];
function NotFound(){return <main className="content narrow"><section className="panel unavailable"><h1 style={{fontSize:26}}>Page not found</h1><p>The page you are looking for does not exist or has been removed.</p><Link className="btn-dark-custom" to="/">Go to the home page</Link></section></main>}
function App(){const {pathname}=useLocation();
 return <Suspense fallback={<div className="app-loading" role="status">Loading…</div>}>{pathname==='/'?<PublicWebsite/>:['/portal','/portal/profile','/portal/calculators'].includes(pathname)?<CustomerPortal/>:staffPaths.includes(pathname)?<StaffPortal/>:toolPaths.includes(pathname)?<Tools/>:<NotFound/>}</Suspense>}
createRoot(document.getElementById('root')!).render(<BrowserRouter><App/></BrowserRouter>);
