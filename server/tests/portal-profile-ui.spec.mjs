// Drives the customer profile page (/portal/profile) in a real browser on a temporary database.
// Fictional data only. Run from the server folder: NIDHI_ROOT=<repo root> npx playwright test tests/portal-profile-ui.spec.mjs
import {test,expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const root=process.env.NIDHI_ROOT||resolve('..'),shots=process.env.SCREENSHOT_DIR;
const tmp=mkdtempSync(join(tmpdir(),'finora-profile-ui-'));
const env={...process.env,NODE_ENV:'development',PORT:'3158',SQLITE_PATH:join(tmp,'t.sqlite'),PRIVATE_DOCUMENT_DIR:join(tmp,'d'),JWT_SECRET:'fictional-only-test-secret'};
const base='http://127.0.0.1:5208';const children=[];
const wait=async url=>{for(let i=0;i<120;i++){try{if((await fetch(url)).ok)return}catch{}await new Promise(r=>setTimeout(r,500))}throw Error('timeout '+url)};
const stop=p=>new Promise(r=>{if(p.exitCode!==null||p.signalCode!==null)return r();p.once('exit',r);p.kill();setTimeout(r,5000)});
test.use({channel:process.env.PW_CHANNEL||undefined,viewport:{width:1440,height:900}});
test.beforeAll(async()=>{children.push(spawn(process.execPath,[join(root,'node_modules/tsx/dist/cli.mjs'),'src/index.ts'],{cwd:join(root,'server'),env,stdio:'ignore'}));await wait('http://127.0.0.1:3158/api/health');children.push(spawn(process.execPath,[join(root,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','5208','--strictPort'],{cwd:join(root,'client'),env:{...env,API_PROXY_TARGET:'http://127.0.0.1:3158'},stdio:'ignore'}));await wait(base)});
test.afterAll(async()=>{await Promise.all(children.map(stop));rmSync(tmp,{recursive:true,force:true})});
test('a customer manages their profile at /portal/profile',async({page})=>{
 test.setTimeout(120000);
 const email='fictional-profile@finora.test',password='FictionalPass!2026',next='AnotherPass!2026';
 // Signed out, the profile address shows the sign-in page.
 await page.goto(`${base}/portal/profile`);await expect(page.getByRole('heading',{name:/peace of mind/})).toBeVisible();
 expect((await page.request.post(`${base}/api/portal/register`,{data:{fullName:'Fictional Customer',email,password}})).status()).toBe(201);
 // The dashboard no longer carries the account details card; it links to the profile instead.
 await page.goto(`${base}/portal`);await page.getByRole('heading',{name:'Welcome, Fictional.'}).waitFor();
 await expect(page.getByRole('heading',{name:'Account details'})).toHaveCount(0);
 const nav=page.getByRole('complementary',{name:'Customer navigation'});
 await nav.getByRole('link',{name:'My profile',exact:true}).click();
 await expect(page).toHaveURL(`${base}/portal/profile`);
 await expect(page.getByRole('heading',{name:'My profile',level:1})).toBeVisible();
 await expect(nav.getByRole('link',{name:'My profile',exact:true})).toHaveAttribute('aria-current','page');
 await expect(nav.getByRole('link',{name:'Dashboard',exact:true})).not.toHaveAttribute('aria-current','page');
 const summary=page.getByRole('region',{name:'Account summary'});
 await expect(summary).toContainText('ACC-000001');await expect(summary).toContainText('0 of 6 details added');
 // Personal details: a wrong PIN code is refused, then everything saves.
 const details=page.getByRole('region',{name:'Personal details'});
 await expect(details.getByRole('button',{name:'Save details'})).toBeDisabled();
 await details.getByLabel('Full name').fill('Fictional Renamed');
 await details.getByLabel('Phone number').fill('+91 98765 43210');
 await details.getByLabel('Date of birth').fill('1990-04-15');
 await details.getByLabel('Address line 1').fill('12 Fictional Street');
 await details.getByLabel('City').fill('Demo City');await details.getByLabel('State').fill('Demo State');
 await details.getByLabel('PIN code').fill('0123');
 await details.getByRole('button',{name:'Save details'}).click();
 await expect(details.getByRole('alert')).toContainText('PIN code');await expect(details.getByLabel('PIN code')).toHaveAttribute('aria-invalid','true');
 await details.getByLabel('PIN code').fill('560001');
 await details.getByRole('button',{name:'Save details'}).click();
 await expect(details.getByRole('status')).toContainText('Your details are saved.');
 await expect(summary).toContainText('Fictional Renamed');await expect(summary).toContainText('Complete');
 await expect(nav.getByText('Fictional Renamed')).toBeVisible();
 const activity=page.getByRole('list',{name:'Account activity'});
 await expect(activity).toContainText('Profile details updated');await expect(activity).toContainText('PIN code');
 if(shots)await page.screenshot({path:join(shots,'portal-profile-desktop.png'),fullPage:true});
 const axe=await new AxeBuilder({page}).analyze();
 expect(axe.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id+' '+v.nodes.slice(0,3).map(n=>n.target.join(' ')).join(' || '))).toEqual([]);
 // Details survive a reload.
 await page.reload();await expect(page.getByRole('region',{name:'Personal details'}).getByLabel('City')).toHaveValue('Demo City');
 // Password: wrong current password refused, mismatch refused, then changed.
 const pw=page.getByRole('region',{name:'Password'});
 await pw.getByLabel('Current password').fill('WrongPassword!1');await pw.getByLabel('New password',{exact:true}).fill(next);await pw.getByLabel('Confirm new password').fill(next);
 await pw.getByRole('button',{name:'Change password'}).click();await expect(pw.getByRole('alert')).toContainText('current password is not correct');
 await pw.getByLabel('Current password').fill(password);await pw.getByLabel('Confirm new password').fill(next+'x');
 await pw.getByRole('button',{name:'Change password'}).click();await expect(pw.getByRole('alert')).toContainText('do not match');
 await pw.getByLabel('Confirm new password').fill(next);
 await pw.getByRole('button',{name:'Change password'}).click();await expect(pw.getByRole('status')).toContainText('Your password is changed');
 await expect(activity).toContainText('Password changed');
 // Email: changed with the new password.
 const em=page.getByRole('region',{name:'Email address'});
 await em.getByLabel('New email address').fill('fictional-moved@finora.test');await em.getByLabel('Current password').fill(next);
 await em.getByRole('button',{name:'Change email'}).click();await expect(em.getByRole('status')).toContainText('Your email address is changed');
 await expect(nav.getByText('fictional-moved@finora.test')).toBeVisible();await expect(activity).toContainText('Email address changed');
 await expect(page.getByRole('region',{name:'Signed-in devices'})).toContainText('this device only');
 // Phone width: no sideways scrolling.
 await page.setViewportSize({width:390,height:844});await page.goto(`${base}/portal/profile`);await page.getByRole('heading',{name:'My profile',level:1}).waitFor();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 if(shots)await page.screenshot({path:join(shots,'portal-profile-mobile.png'),fullPage:true});
 // Sign out, then only the new email and password work.
 await page.getByRole('button',{name:'Open navigation'}).click();await nav.getByRole('button',{name:'Sign out'}).click();
 await expect(page.getByRole('heading',{name:/peace of mind/})).toBeVisible();
 expect((await page.request.post(`${base}/api/portal/login`,{data:{email,password}})).status()).toBe(401);
 expect((await page.request.post(`${base}/api/portal/login`,{data:{email:'fictional-moved@finora.test',password:next}})).status()).toBe(200);
});
