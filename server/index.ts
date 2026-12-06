import 'dotenv/config';
import { createEcosystemServer } from './app';

const port = Number(process.env.PORT || 4000);
const bundle = createEcosystemServer();

bundle.server.listen(port, '0.0.0.0', () => {
  console.log(`[ecosystem-backend] listening on http://0.0.0.0:${port}`);
  console.log(`[ecosystem-backend] WebSocket sync at ws://0.0.0.0:${port}/ws`);
});

const shutdown = async () => {
  await bundle.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
