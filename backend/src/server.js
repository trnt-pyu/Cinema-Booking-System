import { loadServiceIdentity } from './security/service-token.js';
import { createApp } from './app.js';
import { createCoreShutdown } from './core-shutdown.js';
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

const shutdown = createCoreShutdown({
  server,
  delivery: app.locals.issuedTicketDelivery,
  database: db,
  logger,
});
function handleShutdown(signal) {
  void shutdown(signal).then(() => {
    process.exitCode = 0;
  }, () => {
    process.exitCode = 1;
  });
}
process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));
