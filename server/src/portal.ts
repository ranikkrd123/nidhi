import {customerLinkRequests} from './portal-link-requests.js';
import {Router, Request, Response, NextFunction} from 'express';
import rateLimit from 'express-rate-limit';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import {createHash, randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {z} from 'zod';
import {db} from './database.js';
import {portalLoanRequestRouter} from './portal-loan-requests.js';
import {portalProfileRouter} from './portal-profile.js';
import {calculatorRouter} from './calculators.js';

// Local development key, generated once with restricted permissions. Production requires a managed secret.
const secretPath=resolve('data/portal-jwt-secret');
// The data folder only exists by default when the database also lives there, so create it on demand.
if(!process.env.JWT_SECRET&&!existsSync(secretPath)){mkdirSync(dirname(secretPath),{recursive:true});writeFileSync(secretPath,randomBytes(48).toString('hex'),{mode:0o600,flag:'wx'});}
const secret=process.env.JWT_SECRET || readFileSync(secretPath,'utf8');
const cookieName='finora_portal';
const cookieOptions={httpOnly:true,sameSite:'strict' as const,secure:process.env.NODE_ENV==='production',path:'/',maxAge:8*60*60*1000};
const authLimiter=rateLimit({windowMs:15*60*1000,limit:15,standardHeaders:true,legacyHeaders:false,message:{error:'Too many attempts. Please try again later.'}});
const email=z.string().trim().email().max(254).transform(v=>v.toLowerCase());
const pass=z.string().min(10).max(128);
const registration=z.object({fullName:z.string().trim().min(2).max(100),email,password:pass}).strict();
const login=z.object({email,password:z.string().min(1).max(128)}).strict();
const ticketSchema=z.object({subject:z.string().trim().min(3).max(120),message:z.string().trim().min(10).max(2000)}).strict();
export type PortalRequest=Request & {portalUser?:{id:number;accountNo:string|null;fullName:string;email:string};sessionHash?:string};
const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
function createSession(userId:number,res:Response){const id=randomBytes(32).toString('hex');const expires=Math.floor(Date.now()/1000)+8*60*60;db.prepare('INSERT INTO portal_sessions(id_hash,user_id,expires_at) VALUES (?,?,?)').run(hash(id),userId,expires);const token=jwt.sign({sub:String(userId),jti:id},secret,{algorithm:'HS256',expiresIn:'8h',issuer:'finora-dev',audience:'finora-portal'});res.cookie(cookieName,token,cookieOptions);}
/** The automatic Account ID given to every portal account when it is created. */
const accountNo=(userId:number)=>(db.prepare('SELECT account_no AS n FROM portal_account_numbers WHERE portal_user_id=?').get(userId) as {n:string}|undefined)?.n??null;
export function requireUser(req:PortalRequest,res:Response,next:NextFunction){try{const token=req.cookies?.[cookieName];if(typeof token!=='string') throw Error('No session');const payload=jwt.verify(token,secret,{algorithms:['HS256'],issuer:'finora-dev',audience:'finora-portal'}) as jwt.JwtPayload;if(typeof payload.jti!=='string'||typeof payload.sub!=='string') throw Error('Invalid session');const sh=hash(payload.jti);const row=db.prepare('SELECT u.id,(SELECT account_no FROM portal_account_numbers WHERE portal_user_id=u.id) AS accountNo,u.full_name AS fullName,u.email FROM portal_sessions s JOIN portal_users u ON u.id=s.user_id WHERE s.id_hash=? AND s.user_id=? AND s.expires_at>?').get(sh,Number(payload.sub),Math.floor(Date.now()/1000)) as PortalRequest['portalUser'];if(!row) throw Error('Expired');req.portalUser=row;req.sessionHash=sh;next();}catch{res.status(401).json({error:'Please sign in.'});}}
export const portal=Router();
// JSON requests with a same-origin Origin check, together with strict cookies, prevent browser CSRF.
portal.use((req,res,next)=>{if(['POST','PUT','PATCH','DELETE'].includes(req.method)){const origin=req.get('origin');const host=req.get('host');if(!req.is('application/json')){res.status(415).json({error:'JSON required'});return;}if(origin){try{if(new URL(origin).host!==host){res.status(403).json({error:'Origin not allowed'});return;}}catch{res.status(403).json({error:'Origin not allowed'});return;}}}next();});
portal.post('/register',authLimiter,async(req,res)=>{const data=registration.safeParse(req.body);if(!data.success){res.status(400).json({error:'Enter a valid name, email and password of at least 10 characters.'});return;}const {fullName,email,password}=data.data;try{const passwordHash=await argon2.hash(password,{type:argon2.argon2id});const result=db.prepare('INSERT INTO portal_users(full_name,email,password_hash) VALUES (?,?,?)').run(fullName,email,passwordHash);createSession(Number(result.lastInsertRowid),res);res.status(201).json({user:{id:Number(result.lastInsertRowid),accountNo:accountNo(Number(result.lastInsertRowid)),fullName,email}});}catch(e){if((e as {code?:string}).code==='SQLITE_CONSTRAINT_UNIQUE'){res.status(409).json({error:'Unable to register with these details. Try signing in.'});return;}console.error('Registration failed');res.status(500).json({error:'Unable to register right now.'});}});
portal.post('/login',authLimiter,async(req,res)=>{const data=login.safeParse(req.body);if(!data.success){res.status(400).json({error:'Enter a valid email and password.'});return;}const user=db.prepare('SELECT id,full_name AS fullName,email,password_hash AS passwordHash FROM portal_users WHERE email=?').get(data.data.email) as {id:number;fullName:string;email:string;passwordHash:string}|undefined;try{const valid=user&&await argon2.verify(user.passwordHash,data.data.password);if(!valid||!user){res.status(401).json({error:'Invalid email or password.'});return;}createSession(user.id,res);res.json({user:{id:user.id,accountNo:accountNo(user.id),fullName:user.fullName,email:user.email}});}catch{res.status(500).json({error:'Unable to sign in right now.'});}});
portal.get('/me',requireUser,(req:PortalRequest,res)=>{res.set('Cache-Control','no-store');res.json({user:req.portalUser});});
portal.post('/logout',requireUser,(req:PortalRequest,res)=>{db.prepare('DELETE FROM portal_sessions WHERE id_hash=?').run(req.sessionHash);res.clearCookie(cookieName,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/'});res.json({ok:true});});
portal.get('/tickets',requireUser,(req:PortalRequest,res)=>{const tickets=db.prepare('SELECT id,subject,message,status,created_at AS createdAt FROM portal_tickets WHERE user_id=? ORDER BY id DESC LIMIT 100').all(req.portalUser!.id);res.set('Cache-Control','no-store');res.json({tickets});});
portal.post('/tickets',requireUser,(req:PortalRequest,res)=>{const parsed=ticketSchema.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'Subject must be 3–120 characters and message 10–2000 characters.'});return;}const record=db.prepare('INSERT INTO portal_tickets(user_id,subject,message) VALUES (?,?,?)').run(req.portalUser!.id,parsed.data.subject,parsed.data.message);const ticket=db.prepare('SELECT id,subject,message,status,created_at AS createdAt FROM portal_tickets WHERE id=? AND user_id=?').get(record.lastInsertRowid,req.portalUser!.id);res.status(201).json({ticket});});
// Profile management belongs to the portal account itself, so it is available wherever the portal is.
portal.use('/profile',portalProfileRouter(requireUser));
// Planning calculators for signed-in customers. Estimates only; nothing is stored.
portal.use('/calculators',requireUser,calculatorRouter());

if(process.env.NODE_ENV==='development')portal.use('/identity-link-requests',customerLinkRequests(requireUser));
// Loan requests follow the loan application routes, which are development-only.
if(process.env.NODE_ENV==='development')portal.use('/loan-requests',portalLoanRequestRouter(requireUser));
