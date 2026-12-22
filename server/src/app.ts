import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import {db} from './database.js';
import cookieParser from 'cookie-parser';
import {portal} from './portal.js';
import {staffRouter, requireStaff} from './staff.js';
import {z} from 'zod';
import {calculatorRouter} from './calculators.js';
import {existsSync} from 'node:fs';
import {join, resolve} from 'node:path';
export const app=express(); app.disable('x-powered-by');
// Behind a hosting reverse proxy, TRUST_PROXY=1 makes rate limiting see the visitor's address instead of the proxy's.
if(process.env.TRUST_PROXY)app.set('trust proxy',Number(process.env.TRUST_PROXY)||1);
 app.use(helmet()); app.use(express.json({limit:'16kb'})); app.use(cookieParser()); app.use('/api',rateLimit({windowMs:60000,limit:process.env.NODE_ENV==='test'?1000:120,standardHeaders:true,legacyHeaders:false}));
app.use('/api/portal',portal);
app.use('/api/staff',staffRouter);
app.get('/api/health',(_req,res)=>{try{db.prepare('SELECT 1').get(); res.json({status:'ok',database:'connected',engine:'sqlite',schemaVersion:db.pragma('user_version',{simple:true})});}catch{res.status(503).json({status:'not_ready',database:'unavailable'});}});
// Calculators need a sign-in: staff use them here, customers through /api/portal/calculators.
app.use('/api/calculators',requireStaff,calculatorRouter());
// Single-process hosting: when the built web client is present, serve it from the same origin as the API.
// CLIENT_DIST is resolved relative to the server workspace, like the other paths.
const clientDist=resolve(process.env.CLIENT_DIST||'../client/dist');
if(process.env.NODE_ENV!=='test'&&existsSync(join(clientDist,'index.html'))){
 app.use(express.static(clientDist,{index:false,maxAge:'1h'}));
 app.get(/^\/(?!api(\/|$)).*/,(_req,res)=>{res.set('Cache-Control','no-cache');res.sendFile(join(clientDist,'index.html'))});
}
