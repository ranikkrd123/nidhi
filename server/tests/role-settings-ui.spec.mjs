// Drives the Roles and permissions screen in a real browser against a temporary database.
import {test,expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const root=process.env.NIDHI_ROOT,shots=process.env.SCREENSHOT_DIR;
const tmp=mkdtempSync(join(tmpdir(),'finora-roles-ui-'));
const env={...process.env,NODE_ENV:'development',PORT:'3153',SQLITE_PATH:join(tmp,'t.sqlite'),PRIVATE_DOCUMENT_DIR:join(tmp,'d'),JWT_SECRET:'fictional-only-test-secret'};
const base='http://127.0.0.1:5203';const children=[];
const wait=async url=>{for(let i=0;i<120;i++){try{if((await fetch(url)).ok)return}catch{}await new Promise(r=>setTimeout(r,500))}throw Error('timeout '+url)};
const stop=p=>new Promise(r=>{if(p.exitCode!==null||p.signalCode!==null)return r();p.once('exit',r);p.kill();setTimeout(r,5000)});
test.use({channel:process.env.PW_CHANNEL||undefined,viewport:{width:1440,height:1000}});
test.beforeAll(async()=>{children.push(spawn(process.execPath,[join(root,'node_modules/tsx/dist/cli.mjs'),'src/index.ts'],{cwd:join(root,'server'),env,stdio:'ignore'}));await wait('http://127.0.0.1:3153/api/health');children.push(spawn(process.execPath,[join(root,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','5203','--strictPort'],{cwd:join(root,'client'),env:{...env,API_PROXY_TARGET:'http://127.0.0.1:3153'},stdio:'ignore'}));await wait(base)});
test.afterAll(async()=>{await Promise.all(children.map(stop));rmSync(tmp,{recursive:true,force:true})});
async function login(page,email){await page.goto(`${base}/staff`);await page.getByLabel('Email address').fill(email);await page.getByLabel('Password',{exact:true}).fill('DemoAdmin!2026');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:/Welcome,/}).waitFor()}
test('administrator creates a custom role, assigns it and the staff member gets exactly those permissions',async({page,browser})=>{
 test.setTimeout(120000);
 await login(page,'admin@finora.test');
 await page.getByRole('link',{name:'Roles & permissions'}).click();
 const panel=page.getByRole('region',{name:'Roles and permissions'});
 await expect(panel.getByRole('button',{name:/Admin/})).toBeVisible();
 // Built-in role is read-only.
 await panel.getByRole('button',{name:/Viewer/}).click();
 await expect(panel.getByText('Built-in role.')).toBeVisible();
 await expect(panel.getByLabel('Role name')).toBeDisabled();
 await expect(panel.getByRole('button',{name:'Save changes'})).toHaveCount(0);
 // Create a role.
 await panel.getByRole('button',{name:'New role'}).click();
 await expect(panel.getByRole('button',{name:'Create role'})).toBeDisabled();
 await panel.getByLabel('Role name').fill('Customer Desk');
 await panel.getByLabel('Description').fill('Fictional front office role');
 await panel.getByRole('group',{name:/Customers & KYC/}).getByRole('checkbox',{name:/customers\.read$/}).check();
 await panel.getByRole('group',{name:/Customers & KYC/}).getByRole('checkbox',{name:/customers\.manage$/}).check();
 if(shots)await panel.screenshot({path:join(shots,'roles-new.png')});
 await panel.getByRole('button',{name:'Create role'}).click();
 await expect(panel.getByRole('status')).toContainText('Role “Customer Desk” created.');
 await expect(panel.getByRole('button',{name:/Customer Desk.*Custom.*2 permissions · 0 staff/})).toBeVisible();
 // Duplicate name is refused by the server.
 await panel.getByRole('button',{name:'New role'}).click();await panel.getByLabel('Role name').fill('customer desk');await panel.getByRole('button',{name:'Create role'}).click();
 await expect(panel.getByRole('alert')).toContainText('already exists');
 await panel.getByRole('button',{name:'Cancel'}).click();
 // Assign it to the branch officer in the staff directory.
 const row=page.getByRole('row').filter({hasText:'officer@finora.test'});
 await row.getByRole('button',{name:'Edit access'}).click();
 await page.locator('select[name=\'role\']').selectOption({label:'Customer Desk'});
 await page.getByRole('button',{name:/Save/}).click();
 await expect(row).toContainText('CUSTOMER DESK');
 await page.reload();await page.getByRole('link',{name:'Roles & permissions'}).click();
 await expect(panel.getByRole('button',{name:/Customer Desk.*1 staff/})).toBeVisible();
 // In use: cannot be deleted. Edit: add a permission.
 await panel.getByRole('button',{name:/Customer Desk/}).click();
 await expect(panel.getByRole('button',{name:'Delete role'})).toBeDisabled();
 await panel.getByRole('group',{name:/Staff & access/}).getByRole('checkbox',{name:/roles\.read$/}).check();
 await panel.getByRole('button',{name:'Save changes'}).click();
 await expect(panel.getByRole('status')).toContainText('saved');
 await panel.getByText(/Change history/).click();
 await expect(panel.getByRole('row').filter({hasText:'Added: roles.read'})).toContainText('Demo Administrator');
 if(shots)await page.screenshot({path:join(shots,'roles-edit.png'),fullPage:false});
 const axe=await new AxeBuilder({page}).include('#roles-permissions').analyze();
 expect(axe.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id+" "+v.nodes.slice(0,4).map(n=>n.target.join(" ")+" "+(n.any[0]?.message||"")).join(" || "))).toEqual([]);
 // The officer now sees customers and a read-only roles screen, but no loan products or role editing.
 const ctx=await browser.newContext({viewport:{width:1440,height:1000}});try{const p=await ctx.newPage();await login(p,'officer@finora.test');
  await expect(p.getByRole('link',{name:'Customers & KYC'})).toBeVisible();await expect(p.getByRole('link',{name:'Roles & permissions'})).toBeVisible();await expect(p.getByRole('link',{name:'Loan products'})).toHaveCount(0);
  const own=p.getByRole('region',{name:'Roles and permissions'});await expect(own.getByRole('button',{name:'New role'})).toHaveCount(0);await own.getByRole('button',{name:/Customer Desk/}).click();await expect(own.getByLabel('Role name')).toBeDisabled();await expect(own.getByRole('button',{name:'Save changes'})).toHaveCount(0);
  expect((await p.request.post(`${base}/api/staff/roles`,{data:{name:'Fictional Sneaky',description:'',permissions:[]}})).status()).toBe(403);
  if(shots)await p.screenshot({path:join(shots,'roles-officer.png')});
 }finally{await ctx.close()}
 // Mobile layout.
 await page.setViewportSize({width:390,height:844});await page.reload();await page.locator('#roles-permissions').scrollIntoViewIfNeeded();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 if(shots)await page.screenshot({path:join(shots,'roles-mobile.png')});
});
