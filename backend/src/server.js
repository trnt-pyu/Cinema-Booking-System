import { createApp } from './app.js';
import { db } from './config/db.js';

const app = createApp({ database: db });
const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`Cinema Backend (foundation) listening at http://localhost:${port}`);
});

async function shutdown(signal) {
  console.log(`${signal}: shutting down`);
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}
process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
