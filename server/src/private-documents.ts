import {createCipheriv,createDecipheriv,randomBytes,randomUUID,createHmac} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,existsSync,unlinkSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
// Development key is a local secret; production requires an externally managed key.
const root=resolve(process.env.PRIVATE_DOCUMENT_DIR||'data/private-documents');
const keyPath=resolve(process.env.DOCUMENT_KEY_FILE||'data/document-encryption-key');
mkdirSync(root,{recursive:true,mode:0o700});
let key:Buffer;
if(process.env.DOCUMENT_ENCRYPTION_KEY){key=Buffer.from(process.env.DOCUMENT_ENCRYPTION_KEY,'hex');if(key.length!==32||!/^([a-fA-F0-9]{2}){32}$/.test(process.env.DOCUMENT_ENCRYPTION_KEY))throw new Error('Invalid document encryption key');}
else{if(process.env.NODE_ENV==='production')throw new Error('DOCUMENT_ENCRYPTION_KEY required');if(!existsSync(keyPath)){mkdirSync(dirname(keyPath),{recursive:true});writeFileSync(keyPath,randomBytes(32),{mode:0o600,flag:'wx'});}key=readFileSync(keyPath);if(key.length!==32)throw new Error('Invalid document key');}
function pathFor(id:string){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))throw new Error('Invalid key');return join(root,id)}
export function savePrivate(bytes:Buffer){const id=randomUUID();const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',key,iv);const ciphertext=Buffer.concat([cipher.update(bytes),cipher.final()]);const tag=cipher.getAuthTag();writeFileSync(pathFor(id),Buffer.concat([iv,tag,ciphertext]),{mode:0o600,flag:'wx'});return id}
export function readPrivate(id:string){const file=readFileSync(pathFor(id));if(file.length<29)throw new Error('Invalid encrypted file');const decipher=createDecipheriv('aes-256-gcm',key,file.subarray(0,12));decipher.setAuthTag(file.subarray(12,28));return Buffer.concat([decipher.update(file.subarray(28)),decipher.final()])}
export function removePrivate(id:string){try{unlinkSync(pathFor(id))}catch{/* best effort cleanup */}}
export function sniffMime(bytes:Buffer):string|undefined{if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))return 'image/png';if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return 'image/jpeg';if(bytes.length>=5&&bytes.subarray(0,5).toString()==='%PDF-')return 'application/pdf';return undefined}

/** Encrypts profile JSON before persistence. Do not return the ciphertext or key to clients. */
export function encryptText(text:string){const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',key,iv);const body=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64')}
export function decryptText(encoded:string){const bytes=Buffer.from(encoded,'base64');if(bytes.length<28)throw new Error('Invalid ciphertext');const d=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAuthTag(bytes.subarray(12,28));return Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString('utf8')}
export function privateIndex(namespace:string,value:string){return createHmac('sha256',key).update('finora-private-index-v1:'+namespace+':'+value).digest('hex')}
