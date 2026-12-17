import {Desk} from '../../../packages/services/src/desk.ts'
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { toDayIst } from '../../../packages/core/src/index.ts';
import { PursuitSqliteConnection, runMigrations, seedCurriculumFromJson } from '../../../packages/db/src/index.ts';
import { DisabledPermissionCollector, PursuitApplicationService } from '../../../packages/services/src/index.ts';

const DIST_DIR = process.env.PURSUIT_DIST_DIR || path.resolve(import.meta.dirname, '..', 'dist');
const SCHEMA_DIR = process.env.PURSUIT_SCHEMA_DIR || path.resolve(import.meta.dirname, '..', '..', '..', 'docs', 'schema');
const LIB_JSON = process.env.PURSUIT_LIB_JSON || path.resolve(import.meta.dirname, '..', '..', '..', 'docs', 'RESOURCE-LIBRARY.json');
const DB_PATH = process.env.PURSUIT_DB_PATH || ':memory:';
const IPC_TOKEN = process.env.PURSUIT_IPC_TOKEN || '';
const REQUESTED_PORT = Number(process.env.PURSUIT_PORT || '0');

if (!IPC_TOKEN || IPC_TOKEN.length < 32) {
  console.error('FATAL: Missing high-entropy PURSUIT_IPC_TOKEN');
  process.exit(2);
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const conn = new PursuitSqliteConnection(DB_PATH);
runMigrations(conn, SCHEMA_DIR);
if (fs.existsSync(LIB_JSON)) {
  seedCurriculumFromJson(conn, LIB_JSON);
}
conn.db.prepare("INSERT OR IGNORE INTO devices (id, device_name, platform, hardware_model) VALUES ('dev-loq-poc', 'Lenovo LOQ PoC', 'windows', 'LENOVO 83GS')").run();
conn.db.exec(`
  CREATE TABLE IF NOT EXISTS poc_probe_writes (
    id TEXT PRIMARY KEY,
    marker TEXT NOT NULL,
    pid INTEGER NOT NULL,
    written_at_utc TEXT NOT NULL
  );
`);

const appService = new PursuitApplicationService(conn, 'dev-loq-poc', [
  new DisabledPermissionCollector('win32_foreground', 'Paused until OS monitoring authorization'),
  new DisabledPermissionCollector('chromium_mv3_browser', 'Paused until browser extension install approved'),
]);

function readProbeCount(): number {
  const row = conn.db.prepare('SELECT COUNT(*) AS c FROM poc_probe_writes').get() as { c: number };
  return row.c;
}

function timingSafeTokenCheck(provided: string | string[] | undefined): boolean {
  if (typeof provided !== 'string' || provided.length !== IPC_TOKEN.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided, 'utf8'), Buffer.from(IPC_TOKEN, 'utf8'));
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const desk=new Desk(conn,appService,'dev-loq-poc');
const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
  const urlPath = urlObj.pathname;

  if (urlPath.startsWith('/api/')) {
    const preview = process.env.DESK_PREVIEW==='1' && DB_PATH===':memory:' && urlPath==='/api/desk' && req.headers.host==='127.0.0.1:'+REQUESTED_PORT && req.headers['x-preview']==='local' && (!req.headers.origin||req.headers.origin==='http://'+req.headers.host)
    if (!preview && !timingSafeTokenCheck(req.headers['x-pursuit-token'])) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized_loopback_caller' }));
      return;
    }

    if(urlPath==='/api/desk'){
      res.setHeader('Cache-Control','no-store')
      res.setHeader('Content-Type','application/json')
      try{
        if(req.method==='POST'){
          const body=await readJsonBody(req)
          const created=desk.apply(body)
          res.end(JSON.stringify({created}))
        }else res.end(JSON.stringify(desk.snapshot()))
      }catch{res.writeHead(400);res.end(JSON.stringify({error:'Invalid request'}))}
      return
    }
    if (req.method === 'GET' && urlPath === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        pid: process.pid,
        integrityCheck: conn.integrityCheck(),
        probeWrites: readProbeCount(),
        disciplineCount: appService.repo.listDisciplines(false).length,
        uptimeSec: Number(process.uptime().toFixed(2)),
      }));
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/workspace') {
      const now = new Date();
      const dayIst = urlObj.searchParams.get('day_ist') || toDayIst(now);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(appService.getDashboardWorkspaceSnapshot(dayIst, now)));
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/library') {
      const q = urlObj.searchParams.get('q') || '';
      const incArch = urlObj.searchParams.get('includeArchived') === 'true';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(appService.getLearnLibrarySnapshot(q, incArch)));
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/disciplines') {
      const body = await readJsonBody(req);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'missing_discipline_name' }));
        return;
      }
      const created = appService.createDiscipline({
        name,
        allocation_family: 'technical_lab',
        nowUtc: new Date(),
      });
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(created));
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/protection/evaluate') {
      const body = await readJsonBody(req);
      const target = typeof body.url_or_domain === 'string' ? body.url_or_domain : '';
      const pl = typeof body.youtube_playlist_id === 'string' ? body.youtube_playlist_id : null;
      const result = appService.evaluateWebsiteAccess(target, pl, 'windows', new Date());
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/db-probe') {
      const parsed = await readJsonBody(req);
      const marker = typeof parsed.marker === 'string' ? parsed.marker.slice(0, 64) : 'probe';
      conn.db
        .prepare('INSERT INTO poc_probe_writes (id, marker, pid, written_at_utc) VALUES (?, ?, ?, ?)')
        .run(crypto.randomUUID(), marker, process.pid, new Date().toISOString());
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        pid: process.pid,
        integrityCheck: conn.integrityCheck(),
        probeWrites: readProbeCount(),
        disciplineCount: appService.repo.listDisciplines(false).length,
        uptimeSec: Number(process.uptime().toFixed(2)),
      }));
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/simulate-crash') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ exiting: true }));
      setTimeout(() => process.exit(1), 20);
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/shutdown') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ stopping: true, probeWrites: readProbeCount() }));
      setTimeout(() => {
        try { conn.db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); conn.close(); } catch {}
        server.close(() => process.exit(0));
      }, 20);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
    return;
  }

  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, rel);
  if (!resolved.startsWith(path.resolve(DIST_DIR)) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'self'",
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(resolved).pipe(res);
});

server.listen(REQUESTED_PORT, '127.0.0.1', () => {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : REQUESTED_PORT;
  process.stdout.write(`DAEMON_READY port=${port} pid=${process.pid}\n`);
});

process.on('SIGTERM', () => {
  try { conn.db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); conn.close(); } catch {}
  server.close(() => process.exit(0));
});
