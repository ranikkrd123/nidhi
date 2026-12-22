// Hosting entry file. The server resolves its migrations and data folder relative to the
// server workspace, so switch into it before loading the compiled server.
// Build first with: npm run build
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const serverDir=path.join(__dirname,'server');
// Startup problems are also written to startup-error.log next to this file, because
// some hosts show only a generic 503 page when the app fails to start.
const logFile=path.join(__dirname,'startup-error.log');
const record=(...parts)=>{try{fs.appendFileSync(logFile,`[${new Date().toISOString()}] ${parts.map(p=>p instanceof Error?(p.stack||p.message):String(p)).join(' ')}\n`)}catch{}};
const consoleError=console.error.bind(console);
console.error=(...parts)=>{record(...parts);consoleError(...parts)};
process.on('uncaughtException',error=>{console.error('Uncaught exception',error);process.exit(1)});
process.on('unhandledRejection',error=>{console.error('Unhandled rejection',error);process.exit(1)});
const entry=path.join(serverDir,'dist','index.js');
if(!fs.existsSync(entry)){console.error('Server build is missing ('+entry+'). Run "npm run build" as the build command; it needs devDependencies installed.');process.exit(1)}
if(!fs.existsSync(path.join(__dirname,'client','dist','index.html')))console.error('Web client build is missing (client/dist). The API will start but the website will not be served.');
record('Starting: node',process.version,'PORT='+(process.env.PORT||'(unset)'),'NODE_ENV='+(process.env.NODE_ENV||'(unset)'));
process.chdir(serverDir);
if(!process.env.API_HOST)process.env.API_HOST='0.0.0.0';
import(pathToFileURL(entry).href).catch(error=>{console.error('Server failed to start',error);process.exit(1)});
