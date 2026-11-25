import { createPaymentApp } from './payment-app.js';
import { db } from './config/db.js';
import { createCorePaymentClient } from './modules/payment/core-client.js';

const app = createPaymentApp({
  database: db,
  coreClient: createCorePaymentClient(),
});
const port = Number(process.env.PORT) || 3001;
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`Cinema Payment Service listening at http://localhost:${port}`);
});

async function shutdown(signal) {
  console.log(`${signal}: shutting down Payment Service`);
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}

process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
