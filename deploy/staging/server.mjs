import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { fileURLToPath } from 'node:url';
import { basename } from 'node:path';
import { verifyPublicBundle } from './bundle-check.mjs';
import { migrateDatabase, seedCatalog } from './db-maintenance.mjs';
import { loadConfig, isApi, isShare, previewDisposition, previewPreflightAllowed, spaNavigation } from './config.mjs';

const localFile = name => fileURLToPath(new URL(name, import.meta.url));
async function main() {
  const cfg = loadConfig();
  // Set before importing application modules; cookie/Origin contract reads this.
  process.env.FRONTEND_ORIGIN = cfg.origin;
  const publicFiles = await verifyPublicBundle(localFile('./public'), process.env);
  await verifyPublicBundle(localFile('./swagger'), process.env);
  console.log(`D08: public bundle check passed (${publicFiles} SPA files; runtime secret literals and forbidden files not detected)`);
  const { db } = await import('../src/config/db.js');
  try {
    await db.raw('SELECT 1');
    const applied = await migrateDatabase(db, cfg.migrationMode);
    console.log(`D08: database connected; migrations checked (${cfg.migrationMode}; applied=${applied})`);
    if (cfg.seed) {
      await seedCatalog(db, cfg);
      console.log('D08: demo seed completed');
    }
    const { createApp } = await import('../src/app.js');
    const core = createApp({ database: db, helmetOptions: false });
    const app = express();
    app.disable('x-powered-by');
    // Do not trust client-provided forwarded IP headers by default; D-09 must
    // verify the proxy topology and per-client rate limits before public integration.
    app.use(helmet({
      strictTransportSecurity: cfg.local ? false : undefined,
      contentSecurityPolicy: { directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'], fontSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"], frameSrc: ['https://www.youtube.com', 'https://www.youtube-nocookie.com'],
        workerSrc: ["'self'", 'blob:'], mediaSrc: ["'self'", 'blob:', 'https:'],
        upgradeInsecureRequests: cfg.local ? null : [],
      } },
    }));
    // Apply CORS to API responses before the preview firewall. Do not let cors
    // answer OPTIONS automatically: only reviewed public-read preflights may pass.
    const previewCors = cors({
      origin: (origin, callback) => callback(null, origin === cfg.origin),
      credentials: true,
      methods: ['GET', 'HEAD'],
      preflightContinue: true,
    });
    app.use((req, res, next) => {
      if (!isApi(req.path)) return next();
      res.set('Cache-Control', 'no-store');
      res.vary('Origin');
      return previewCors(req, res, next);
    });
    app.use((req, res, next) => {
      res.set('Cache-Control', 'no-store');
      if (req.method === 'OPTIONS' && previewPreflightAllowed(
        req.path, req.get('Origin'), req.get('Access-Control-Request-Method'), cfg.origin,
      )) return res.status(204).end();
      const disposition = previewDisposition(req.method, req.path);
      if (disposition === 'not-found') return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Không tìm thấy tài nguyên.', details: null } });
      if (disposition === 'blocked') {
        return res.status(403).json({ error: { code: 'STAGING_PREVIEW_ONLY', message: 'Preview staging: API này chưa mở để kiểm thử tích hợp.', details: null } });
      }
      return next();
    });
    // Dispatch reviewed SSR reads before static files and SPA fallback.
    // Preserve the original URL and existing outer Helmet policy.
    app.use((req, res, next) => {
      if (isShare(req.path) && previewDisposition(req.method, req.path) === 'allow') {
        return core(req, res, next);
      }
      return next();
    });
    app.use((req, res, next) => req.path === '/docs' && ['GET', 'HEAD'].includes(req.method) ? res.redirect(302, '/docs/') : next());
    app.get('/openapi.json', (_req, res) => res.sendFile(localFile('./swagger/openapi.json')));
    app.use('/docs', express.static(localFile('./swagger'), {
      index: 'index.html', cacheControl: false,
      setHeaders: (res, file) => res.setHeader('Cache-Control', /\.(?:js|css)$/i.test(file) ? 'public, max-age=3600' : 'no-store'),
    }));
    // Keep the reviewed custom CSP-compatible index/initializer. Serve only the
    // two required locked Swagger assets through swagger-ui-express; do not expose
    // its default index, initializer or any internal execution configuration.
    const swaggerAssets=express.Router();
    swaggerAssets.use((req,res,next)=>{
      if(!['GET','HEAD'].includes(req.method)||!['/swagger-ui.css','/swagger-ui-bundle.js'].includes(req.path))return next('router');
      res.set('Cache-Control','public, max-age=3600');return next();
    },...swaggerUi.serve);
    app.use('/docs',swaggerAssets);
    const files = express.static(localFile('./public'), {
      index: false, redirect: false, cacheControl: false,
      setHeaders: (res, file) => {
        // Cache only Vite fingerprinted assets; HTML and unversioned files remain no-store.
        const hashed = /[\\/]assets[\\/]/.test(file) && /-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(basename(file));
        res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-store');
      },
    });
    app.use((req, res, next) => isApi(req.path) ? next() : files(req, res, next));
    app.use((req, res, next) => {
      if (isApi(req.path)) return next();
      if (spaNavigation(req.method, req.path, Boolean(req.accepts('html')))) return res.sendFile(localFile('./public/index.html'));
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Không tìm thấy tài nguyên.', details: null } });
    });
    // Mount the existing app at the root so /api/v1 and req.app DB locals remain intact.
    app.use(core);
    const server = app.listen(cfg.port, '0.0.0.0', () => console.log(`D08: ${cfg.mode} staging listening on port ${cfg.port}`));
    server.on('error', async () => { console.error('D08: server startup failed'); await db.destroy(); process.exit(1); });
    let stopping = false;
    const shutdown = () => {
      if (stopping) return;
      stopping = true;
      const deadline = setTimeout(() => process.exit(1), 10000); deadline.unref();
      server.close(async () => { await db.destroy(); clearTimeout(deadline); process.exit(0); });
    };
    process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
  } catch (error) {
    // Avoid dumping connection strings, SMTP secrets or SQL values.
    console.error('D08: database migration, seed or application initialization failed');
    if (error?.code && /^[A-Z0-9_]+$/.test(error.code)) console.error(`D08: error code ${error.code}`);
    await db.destroy().catch(() => {});
    process.exitCode = 1;
  }
}
main().catch(() => { console.error('D08: invalid environment or startup failure; check required staging settings'); process.exitCode = 1; });
