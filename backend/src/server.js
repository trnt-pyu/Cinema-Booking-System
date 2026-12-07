import { loadServiceIdentity } from './security/service-token.js';
import { createApp } from './app.js';
import { db } from './config/db.js';
import { logger, safeErrorMetadata } from './config/security-logger.js';

const serviceIdentity = loadServiceIdentity('core-service');
const app = createApp({ database: db });
app.locals.serviceIdentity = serviceIdentity;
const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, '0.0.0.0', () => {
  logger.info({ event: 'server_started', port });
});

server.on('error', async (error) => {
  logger.error({ event: 'server_startup_failed', ...safeErrorMetadata(error) });
  await db.destroy().catch(() => {});
  process.exitCode = 1;
});

async function shutdown(signal) {
  logger.info({ event: 'server_shutdown', signal });
  server.close(async () => {
    try { await app.locals.issuedTicketDelivery.drain(); await db.destroy(); process.exitCode = 0; } catch { logger.error({ event: 'server_shutdown_failed' }); process.exitCode = 1; }
  });
}
process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
