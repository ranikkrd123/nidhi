// Automated test harness only. This is a protocol stub, NOT malware scanning.
// It is never imported by application code and refuses non-test environments.
import net from 'node:net';
export async function createScannerFixture(path){
 if(process.env.NODE_ENV!=='test')throw Error('Scanner fixture requires NODE_ENV=test');
 let state='ERROR';let count=0;
 const server=net.createServer(socket=>{let buffer=Buffer.alloc(0),command=false,done=false;socket.on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);if(!command){const end=buffer.indexOf(0);if(end<0)return;if(buffer.subarray(0,end).toString()!=='zINSTREAM'){socket.destroy();return}buffer=buffer.subarray(end+1);command=true}while(buffer.length>=4){const size=buffer.readUInt32BE(0);if(buffer.length<4+size)return;buffer=buffer.subarray(4+size);if(size===0&&!done){done=true;count++;socket.end(state==='CLEAN'?'stream: OK\0':'stream: fixture ERROR\0');return}}})});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(path,resolve)});
 return {setState(value){if(!['ERROR','CLEAN'].includes(value))throw Error('Invalid fixture state');state=value},get count(){return count},close(){return new Promise(resolve=>server.close(resolve))}};
}
