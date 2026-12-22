import 'dotenv/config';
import {app} from './app.js';
import {seedDevelopmentStaff,assignLegacyDemoScope} from './staff-seed.js';
const port=Number(process.env.PORT||3001);
seedDevelopmentStaff().then(()=>{assignLegacyDemoScope();return app.listen(port,process.env.API_HOST || '127.0.0.1',()=>console.log(`API listening on ${port}`))}).catch(()=>{console.error('Staff initialization failed');process.exit(1)});
