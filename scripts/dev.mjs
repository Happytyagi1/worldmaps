// Local development server: http://localhost:5173
// - serves the built pages (index.html home page, companies.html, movies.html, people.html; nothing else on disk is reachable)
// - watches src/, the processed data in data/, assets/ and the build scripts, rebuilds on every change
// - reloads open browser tabs after a successful build; build errors are shown in the terminal
//   and in the page
// Usage: npm run dev   (PORT=8080 npm run dev for another port)
// Listens on 127.0.0.1 only, so other devices on your network cannot reach it.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, watch, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';
let port = Number(process.env.PORT) || 5173;

/* ---------- Live reload: a tiny script added to the page, allowed by its hash ---------- */
const RELOAD_JS = `(()=>{const es=new EventSource('/__events');es.addEventListener('reload',()=>location.reload());` +
  `es.addEventListener('error-msg',(e)=>{let b=document.getElementById('__dev_err');if(!b){b=document.createElement('pre');b.id='__dev_err';` +
  `b.style.cssText='position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;max-height:40vh;overflow:auto;margin:0;padding:12px;` +
  `background:#3b0a0a;color:#fecaca;border:1px solid #f87171;border-radius:8px;font:12px/1.4 monospace;white-space:pre-wrap';` +
  `document.body.append(b)}b.textContent='Build failed (page not updated):\\n'+JSON.parse(e.data)});})();`;
const RELOAD_HASH = `'sha256-${createHash('sha256').update(RELOAD_JS).digest('base64')}'`;

// The same addresses as the live site (deploy/nginx.conf), and the file names.
const PAGES = {
  '/': 'index.html', '/index.html': 'index.html',
  '/companies': 'companies.html', '/companies.html': 'companies.html',
  '/movies': 'movies.html', '/movies.html': 'movies.html',
  '/people': 'people.html', '/people.html': 'people.html'
};
function devPage(file) {
  let html = readFileSync(path.join(root, file), 'utf8');
  // Allow the reload script and its connection back to this server; the rest of the policy is unchanged.
  html = html.replace(/(<meta http-equiv="Content-Security-Policy" content=")([^"]*)"/, (m, a, csp) =>
    `${a}${csp.replace(/script-src ([^;]*)/, (m, v) => `script-src ${v.replace("'none'", '').trim()} ${RELOAD_HASH}`.replace('  ', ' ')).replace(/connect-src [^;]*/, "connect-src 'self'")}"`);
  return html.replace('</body>', `<script>${RELOAD_JS}</script>\n</body>`);
}

/* ---------- Server ---------- */
const clients = new Set();
const send = (event, data = '') => { for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || HOST}`);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  if (url.pathname === '/__events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 1000\n\n');
    clients.add(res);
    if (lastError) res.write(`event: error-msg\ndata: ${JSON.stringify(lastError)}\n\n`);
    req.on('close', () => clients.delete(res));
    return;
  }
  const page = Object.hasOwn(PAGES, url.pathname) ? PAGES[url.pathname] : null;
  if (page) {
    if (!existsSync(path.join(root, page))) { res.writeHead(503).end(`${page} is not built yet`); return; }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY'
    });
    res.end(req.method === 'HEAD' ? undefined : devPage(page));
    return;
  }
  if (url.pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
  res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
});
// Keep-alive pings so the browser's event stream never times out.
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000).unref();

/* ---------- Build on change ---------- */
let building = false, again = false, lastError = null, timer = null;
const changed = new Set();
function build(reason) {
  if (building) { again = true; return; }
  building = true;
  const t0 = Date.now();
  console.log(`\n↻ ${reason} — building…`);
  const p = spawn(process.execPath, [path.join(root, 'scripts', 'build.mjs')], { cwd: root });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => {
    building = false;
    if (code === 0) {
      lastError = null;
      console.log(`✓ built in ${Date.now() - t0} ms — ${out.trim().split('\n')[0]}`);
      send('reload');
    } else {
      lastError = out.trim().slice(-4000) || `build exited with code ${code}`;
      console.error(`✗ build failed:\n${lastError}`);
      send('error-msg', lastError);
    }
    if (again) { again = false; build(`changed: ${[...changed].join(', ')}`); changed.clear(); }
  });
}
const schedule = (what) => {
  changed.add(what);
  clearTimeout(timer);
  timer = setTimeout(() => { if (building) { again = true; return; } build(`changed: ${[...changed].join(', ')}`); changed.clear(); }, 150);
};

const targets = [
  ['src', true], ['assets', true], ['data', true],
  ['scripts/build.mjs', false], ['scripts/pages.mjs', false], ['scripts/data-lib.mjs', false], ['scripts/sectors.mjs', false]
];
for (const [rel, recursive] of targets) {
  const full = path.join(root, rel);
  if (!existsSync(full)) continue;
  watch(full, { recursive }, (_e, name) => {
    const file = recursive ? path.join(rel, String(name || '')) : rel;
    // In data/ only the processed datasets are part of the pages.
    if (file.startsWith('data') && !/(companies|movies|people)\.json$/.test(file)) return;
    if (/(~|\.swp|\.tmp)$/.test(file)) return;
    schedule(file.replace(/\\/g, '/'));
  });
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && !process.env.PORT) { port++; server.listen(port, HOST); return; }
  throw err;
});
server.on('listening', () => {
  console.log(`\n  World maps dev server\n  ➜  Home       http://localhost:${port}\n  ➜  Companies  http://localhost:${port}/companies\n  ➜  Movies     http://localhost:${port}/movies\n  ➜  Billionaires http://localhost:${port}/people\n\n  Watching src/, assets/, data/*.json and the build scripts. Ctrl+C to stop.`);
  build('start');
});
server.listen(port, HOST);
