import {Router} from 'express';
import {z} from 'zod';
import {demoRepository,demoKinds,DemoKind} from './demo-repository.js';
import {requireStaff,requirePermission,StaffRequest} from './staff.js';
export const demo=Router();
const payload=z.object({name:z.string().trim().min(2).max(100),reference:z.string().trim().max(60),status:z.string().trim().min(1).max(40),note:z.string().trim().max(500)}).strict();
const kind=(value:string):DemoKind|undefined=>demoKinds.find(k=>k===value);
// This sandbox is disabled in production, and staff authentication is mandatory even in development.
demo.use((_req,res,next)=>{res.set('Cache-Control','no-store');if(process.env.NODE_ENV==='production'){res.status(404).json({error:'Unavailable'});return}next()});
demo.use(requireStaff);
demo.use((req,res,next)=>{if(['POST','PUT','PATCH','DELETE'].includes(req.method)){if(!req.is('application/json')){res.status(415).json({error:'JSON required.'});return}const origin=req.get('origin');if(origin){try{if(new URL(origin).host!==req.get('host')){res.status(403).json({error:'Origin not allowed.'});return}}catch{res.status(403).json({error:'Origin not allowed.'});return}}}next()});
demo.get('/summary',requirePermission('workspace.read'),(req:StaffRequest,res)=>{const counts=Object.fromEntries(demoKinds.map(k=>[k,demoRepository.list(k,req.staff!).length]));res.json({counts,audit:demoRepository.audit(req.staff!)});});
demo.get('/:kind',requirePermission('workspace.read'),(req:StaffRequest,res)=>{const k=kind(req.params.kind as string);if(!k){res.status(404).json({error:'Unknown demo module'});return}res.json({records:demoRepository.list(k,req.staff!)});});
demo.post('/:kind',requirePermission('workspace.write'),(req:StaffRequest,res)=>{const k=kind(req.params.kind as string);const p=payload.safeParse(req.body);if(!k){res.status(404).json({error:'Unknown demo module'});return}if(!p.success){res.status(400).json({error:'Please check the record fields.'});return}if(!req.staff!.branchId){res.status(403).json({error:'Branch assignment required.'});return}res.status(201).json({record:demoRepository.create(k,p.data,req.staff!)});});
demo.put('/:kind/:id',requirePermission('workspace.write'),(req:StaffRequest,res)=>{const k=kind(req.params.kind as string);const id=Number(req.params.id);const p=payload.safeParse(req.body);if(!k||!Number.isSafeInteger(id)||id<1){res.status(404).json({error:'Record not found'});return}if(!p.success){res.status(400).json({error:'Please check the record fields.'});return}const record=demoRepository.update(k,id,p.data,req.staff!);if(!record){res.status(404).json({error:'Record not found'});return}res.json({record});});
demo.delete('/:kind/:id',requirePermission('workspace.write'),(req:StaffRequest,res)=>{const k=kind(req.params.kind as string);const id=Number(req.params.id);if(!k||!Number.isSafeInteger(id)||id<1||!demoRepository.remove(k,id,req.staff!)){res.status(404).json({error:'Record not found'});return}res.json({ok:true});});
