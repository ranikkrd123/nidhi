import 'dotenv/config';
import {app} from './app.js';
import {seedDevelopmentStaff,assignLegacyDemoScope} from './staff-seed.js';
// Some hosts pass a socket path instead of a port number in PORT.
const rawPort=process.env.PORT||'3001';const port=/^\d+$/.test(rawPort)?Number(rawPort):rawPort;
seedDevelopmentStaff().then(()=>{assignLegacyDemoScope();const ready=()=>console.log(`API listening on ${port}`);return typeof port==='number'?app.listen(port,process.env.API_HOST || '127.0.0.1',ready):app.listen(port,ready)}).catch((error:unknown)=>{console.error('Staff initialization failed',error instanceof Error?error.message:'');process.exit(1)});
