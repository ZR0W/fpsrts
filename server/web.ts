// Serves the built page and accepts game connections, both only to devices on the same local network.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_MESSAGE } from '../shared/protocol.ts';
import { inSubnet, plainIp } from './lan.ts';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ktx2': 'image/ktx2', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.wasm': 'application/wasm', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg',
};
export interface WebOptions { ip: string; bits: number; port: number; dist: string; onSocket: (ws: WebSocket, ip: string) => void; maxSockets?: number; maxPerIp?: number; /** told about every file sent: its size and how long that took */ onServed?: (bytes: number, ms: number) => void }

function loadFiles(dir: string) { // read once at start-up: requests can only ever name a file in this list
  const files = new Map<string, { body: Buffer; type: string }>();
  const walk = (d: string) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else { const type = MIME[extname(n).toLowerCase()]; if (type) files.set('/' + relative(dir, f).split(sep).join('/'), { body: readFileSync(f), type }); } } };
  walk(dir);
  const index = files.get('/index.html'); if (!index) throw new Error('The page has not been built. Run: npm run build');
  files.set('/', index); return files;
}

export async function startWeb(o: WebOptions): Promise<{ port: number; server: Server; files: { path: string; bytes: number }[]; close: () => Promise<void> }> {
  const files = loadFiles(o.dist); let origin = '', host = '';
  const local = (ip: string) => inSubnet(ip, o);

  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 10_000, headersTimeout: 8_000 }, (req, res) => {
    const deny = (code: number, text: string) => { res.writeHead(code, { 'Content-Type': 'text/plain', Connection: 'close' }); res.end(text); };
    // the Host check stops a website from reaching us by pointing its own domain name at this address
    if (req.headers.host !== host) return deny(421, 'Wrong address');
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(405, 'Not allowed');
    const path = (req.url ?? '/').split('?')[0], f = files.get(path); if (!f) return deny(404, 'Not found');
    if (o.onServed) { const t0 = performance.now(); res.on('finish', () => o.onServed!(req.method === 'HEAD' ? 0 : f.body.length, performance.now() - t0)); }
    res.writeHead(200, {
      'Content-Type': f.type, 'Content-Length': f.body.length, 'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self' ws://${host}; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
    });
    res.end(req.method === 'HEAD' ? undefined : f.body);
  });
  server.maxConnections = 200;
  server.on('connection', s => { if (!local(plainIp(s.remoteAddress))) s.destroy(); }); // anyone outside our subnet gets nothing at all
  server.on('clientError', (_e, s) => s.destroy());

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE, perMessageDeflate: false, clientTracking: true });
  server.on('upgrade', (req, sock, head) => {
    const ip = plainIp(req.socket.remoteAddress), mine = [...wss.clients].filter(c => (c as WebSocket & { ip?: string }).ip === ip).length;
    // the Origin check stops other websites, open in a player's browser, from talking to the game
    const bad = req.url !== '/ws' || req.headers.host !== host || req.headers.origin !== origin || !local(ip) ? '403 Forbidden' : wss.clients.size >= (o.maxSockets ?? 24) || mine >= (o.maxPerIp ?? 12) ? '503 Service Unavailable' : '';
    sock.on('error', () => sock.destroy());
    if (bad) { sock.end(`HTTP/1.1 ${bad}\r\nConnection: close\r\n\r\n`); return; }
    wss.handleUpgrade(req, sock, head, ws => { (ws as WebSocket & { ip?: string }).ip = ip; ws.on('error', () => ws.terminate()); o.onSocket(ws, ip); });
  });

  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen({ host: o.ip, port: o.port }, () => { server.off('error', fail); ok(); }); });
  const a = server.address(), port = typeof a === 'object' && a ? a.port : o.port;
  host = port === 80 ? o.ip : `${o.ip}:${port}`; origin = `http://${host}`;
  return { port, server, files: [...files].filter(([p]) => p !== '/').map(([path, f]) => ({ path, bytes: f.body.length })), close: () => new Promise<void>(ok => { for (const c of wss.clients) c.terminate(); wss.close(); server.closeAllConnections(); server.close(() => ok()); }) };
}
