// Drives the signed-in customer portal layout (left sidebar) in a real browser on a temporary database.
// Fictional data only. Run from the server folder: NIDHI_ROOT=<repo root> npx playwright test tests/portal-sidebar-ui.spec.mjs
import {test,expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const root=process.env.NIDHI_ROOT||resolve('..'),shots=process.env.SCREENSHOT_DIR;
const tmp=mkdtempSync(join(tmpdir(),'finora-portal-ui-'));
const env={...process.env,NODE_ENV:'development',PORT:'3154',SQLITE_PATH:join(tmp,'t.sqlite'),PRIVATE_DOCUMENT_DIR:join(tmp,'d'),JWT_SECRET:'fictional-only-test-secret'};
const base='http://127.0.0.1:5204';const children=[];
const wait=async url=>{for(let i=0;i<120;i++){try{if((await fetch(url)).ok)return}catch{}await new Promise(r=>setTimeout(r,500))}throw Error('timeout '+url)};
const stop=p=>new Promise(r=>{if(p.exitCode!==null||p.signalCode!==null)return r();p.once('exit',r);p.kill();setTimeout(r,5000)});
test.use({channel:process.env.PW_CHANNEL||undefined,viewport:{width:1440,height:900}});
test.beforeAll(async()=>{children.push(spawn(process.execPath,[join(root,'node_modules/tsx/dist/cli.mjs'),'src/index.ts'],{cwd:join(root,'server'),env,stdio:'ignore'}));await wait('http://127.0.0.1:3154/api/health');children.push(spawn(process.execPath,[join(root,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','5204','--strictPort'],{cwd:join(root,'client'),env:{...env,API_PROXY_TARGET:'http://127.0.0.1:3154'},stdio:'ignore'}));await wait(base)});
test.afterAll(async()=>{await Promise.all(children.map(stop));rmSync(tmp,{recursive:true,force:true})});
test('signed-in customer portal has a working left sidebar on desktop and mobile',async({page})=>{
 test.setTimeout(90000);
 // Signed out: the public sign-in page, no sidebar.
 await page.goto(`${base}/portal`);await expect(page.getByRole('heading',{name:/peace of mind/})).toBeVisible();await expect(page.getByRole('complementary',{name:'Customer navigation'})).toHaveCount(0);
 const r=await page.request.post(`${base}/api/portal/register`,{data:{fullName:'Fictional Customer',email:'fictional-customer@finora.test',password:'FictionalPass!2026'}});expect([200,201]).toContain(r.status());
 await page.goto(`${base}/portal`);await page.getByRole('heading',{name:'Welcome, Fictional.'}).waitFor();
 const nav=page.getByRole('complementary',{name:'Customer navigation'});
 for(const name of ['Dashboard','Apply for a loan','My loan applications','Support tickets','Account link','Public website'])await expect(nav.getByRole('link',{name,exact:true})).toBeVisible();
 await expect(nav.getByText('fictional-customer@finora.test')).toBeVisible();
 await expect(nav.getByRole('link',{name:'Dashboard'})).toHaveAttribute('aria-current','page');
 await expect(page.getByRole('button',{name:'Sign out'})).toHaveCount(1);
 if(shots)await page.screenshot({path:join(shots,'portal-sidebar-desktop.png')});
 // Navigation scrolls to the section and marks it current.
 await nav.getByRole('link',{name:'Account link'}).click();
 await expect(page.getByRole('region',{name:'Unverified link requests'})).toBeInViewport();
 await expect(nav.getByRole('link',{name:'Account link'})).toHaveAttribute('aria-current','page');
 await nav.getByRole('link',{name:'Support tickets'}).click();await expect(page.getByRole('heading',{name:'Support tickets'})).toBeInViewport();
 // A ticket can still be created inside the new layout.
 await page.getByRole('button',{name:'New ticket'}).click();await page.getByLabel('Subject').fill('Fictional question');await page.getByLabel('Message').fill('This is a fictional support question.');await page.getByRole('button',{name:'Submit ticket'}).click();await expect(page.getByText('Fictional question')).toBeVisible();
 const axe=await new AxeBuilder({page}).include('#portal-sidebar').analyze();
 expect(axe.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id+' '+v.nodes.slice(0,3).map(n=>n.target.join(' ')).join(' || '))).toEqual([]);
 // Mobile: sidebar is off-canvas behind a menu button.
 await page.setViewportSize({width:390,height:844});await page.goto(`${base}/portal`);await page.getByRole('heading',{name:'Welcome, Fictional.'}).waitFor();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 await expect(nav).not.toBeInViewport();
 if(shots)await page.screenshot({path:join(shots,'portal-sidebar-mobile.png')});
 await page.getByRole('button',{name:'Open navigation'}).click();await expect(nav).toBeInViewport();
 if(shots)await page.screenshot({path:join(shots,'portal-sidebar-mobile-open.png')});
 await nav.getByRole('link',{name:'My loan applications'}).click();await expect(nav).not.toBeInViewport();await expect(page.getByRole('heading',{name:'My loan applications'})).toBeInViewport();
 // Sign out from the sidebar returns to the public sign-in page.
 await page.getByRole('button',{name:'Open navigation'}).click();await nav.getByRole('button',{name:'Sign out'}).click();
 await expect(page.getByRole('heading',{name:/peace of mind/})).toBeVisible();
 expect((await page.request.get(`${base}/api/portal/me`)).status()).toBe(401);
});
