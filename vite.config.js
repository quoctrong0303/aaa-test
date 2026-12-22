import { defineConfig } from 'vite';
import characters from './tools/character/server.mjs';
import studio from './tools/studio/server.mjs';
export default defineConfig({ base: './', plugins: [characters(), studio()], build: { target: 'es2022', chunkSizeWarningLimit: 1500, copyPublicDir: false /* only studio output lives there */, rolldownOptions: { input: 'index.html' } }, server: { hmr: false, watch: { ignored: ['**/public/characters/**', '**/tools/**', '**/studio-data/**', '**/.env*'] }, fs: { deny: ['.env', '.env.*', '**/studio-data/**', '**/.git/**', '*.{crt,pem}'] } } });
