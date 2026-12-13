// Servidor local só para testar: node dev-server.js  →  http://localhost:8090
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, 'public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
http.createServer((req, res) => {
  // Só para desenvolvimento: grava os ícones PNG gerados no navegador.
  if (req.method === 'POST' && req.url.startsWith('/__icon/')) {
    const name = req.url.slice(8);
    if (!/^icon-\d+\.png$/.test(name)) { res.writeHead(400); return res.end(); }
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', () => { fs.writeFileSync(path.join(root, name), Buffer.concat(chunks)); res.end('ok'); });
    return;
  }
  // DEMO=1 → config vazio = modo demo (dados de exemplo no navegador).
  if (process.env.DEMO && req.url.startsWith('/config.js')) { res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }); return res.end("export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = '';"); }
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, p);
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}).listen(+process.env.PORT || 8090, () => console.log('http://localhost:' + (+process.env.PORT || 8090)));
