import {defineConfig} from 'vite'; import react from '@vitejs/plugin-react';
// Preserve the browser-facing Host so the API's same-origin CSRF check works through the proxy.
export default defineConfig({plugins:[react()],server:{host:'0.0.0.0',allowedHosts:true,proxy:{'/api':{target:process.env.API_PROXY_TARGET || 'http://127.0.0.1:3001',changeOrigin:false}}}});
