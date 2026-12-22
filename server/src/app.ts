import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import {db} from './database.js';
import cookieParser from 'cookie-parser';
import {portal} from './portal.js';
import {demo} from './demo.js';
import {staffRouter, requireStaff} from './staff.js';
import {z} from 'zod';
import {indicativeEmi, indicativeFd, indicativeRd} from './calculations.js';
import {existsSync} from 'node:fs';
import {join, resolve} from 'node:path';
export const app=express(); app.disable('x-powered-by');
// Behind a hosting reverse proxy, TRUST_PROXY=1 makes rate limiting see the visitor's address instead of the proxy's.
if(process.env.TRUST_PROXY)app.set('trust proxy',Number(process.env.TRUST_PROXY)||1);
 app.use(helmet()); app.use(express.json({limit:'16kb'})); app.use(cookieParser()); app.use('/api',rateLimit({windowMs:60000,limit:process.env.NODE_ENV==='test'?1000:120,standardHeaders:true,legacyHeaders:false}));
app.use('/api/portal',portal);
app.use('/api/staff',staffRouter);
app.use('/api/demo',demo);
app.get('/api/health',(_req,res)=>{try{db.prepare('SELECT 1').get(); res.json({status:'ok',database:'connected',engine:'sqlite',schemaVersion:db.pragma('user_version',{simple:true})});}catch{res.status(503).json({status:'not_ready',database:'unavailable'});}});
// Calculators are internal staff tools: every calculator endpoint requires a staff session.
app.use('/api/calculators',requireStaff);
app.post('/api/calculators/emi',(req,res)=>{const schema=z.object({principal:z.number().positive().max(1000000000),annualPercent:z.number().min(0).max(100),months:z.number().int().min(1).max(600)}).strict(); const result=schema.safeParse(req.body); if(!result.success){res.status(400).json({error:'Invalid calculator inputs'});return;} const {principal,annualPercent,months}=result.data; const emi=indicativeEmi(principal,annualPercent,months); res.json({monthlyPayment:Math.round(emi*100)/100,totalPayment:Math.round(emi*months*100)/100,totalInterest:Math.round((emi*months-principal)*100)/100,disclaimer:'Indicative estimate only; actual schedule depends on product rules and rounding.'});});
const depositSchema=z.object({amount:z.number().positive().max(1000000000),annualPercent:z.number().min(0).max(100),months:z.number().int().min(1).max(600)}).strict();
app.post('/api/calculators/:kind',(req,res)=>{
 const kind=req.params.kind;
 if(kind!=='fd' && kind!=='rd'){res.status(404).json({error:'Calculator not found'});return;}
 const parsed=depositSchema.safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:'Invalid calculator inputs'});return;}
 const {amount,annualPercent,months}=parsed.data;
 const principal=kind==='fd'?amount:amount*months;
 const maturity=kind==='fd'?indicativeFd(amount,annualPercent,months):indicativeRd(amount,annualPercent,months);
 const round=(value:number)=>Math.round(value*100)/100;
 res.json({principal:round(principal),interest:round(maturity-principal),maturity:round(maturity),assumptions:kind==='fd'?'Monthly compounding; no withdrawals, tax or fees.':'Equal deposits at the end of each month; monthly compounding; no missed payments, tax or fees.',disclaimer:'Indicative estimate only, not a product quote or posted schedule. Actual terms, dates, taxes and rounding may change the result.'});
});
// Single-process hosting: when the built web client is present, serve it from the same origin as the API.
// CLIENT_DIST is resolved relative to the server workspace, like the other paths.
const clientDist=resolve(process.env.CLIENT_DIST||'../client/dist');
if(process.env.NODE_ENV!=='test'&&existsSync(join(clientDist,'index.html'))){
 app.use(express.static(clientDist,{index:false,maxAge:'1h'}));
 app.get(/^\/(?!api(\/|$)).*/,(_req,res)=>{res.set('Cache-Control','no-cache');res.sendFile(join(clientDist,'index.html'))});
}
