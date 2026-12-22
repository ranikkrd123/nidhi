// Hosting entry file. The server resolves its migrations and data folder relative to the
// server workspace, so switch into it before loading the compiled server.
// Build first with: npm run build
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const serverDir=path.join(__dirname,'server');
process.chdir(serverDir);
if(!process.env.API_HOST)process.env.API_HOST='0.0.0.0';
import(pathToFileURL(path.join(serverDir,'dist','index.js')).href).catch(error=>{console.error(error);process.exit(1)});
