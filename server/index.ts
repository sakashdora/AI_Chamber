import 'dotenv/config';
import { createEcosystemServer } from './app';

async function main() {
  const port = Number(process.env.PORT || 4000);
  const bundle = await createEcosystemServer();

  bundle.server.listen(port, '0.0.0.0', () => {
    const dbStatus = bundle.db.getStatus();
    console.log(`[ecosystem-backend] listening on http://0.0.0.0:${port}`);
    console.log(`[ecosystem-backend] WebSocket sync at ws://0.0.0.0:${port}/ws`);
    console.log(`[ecosystem-backend] database backend=${dbStatus.backend} connected=${dbStatus.connected}`);
  });

  const shutdown = async () => {
    await bundle.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[ecosystem-backend] startup failed:', err);
  process.exit(1);
});
