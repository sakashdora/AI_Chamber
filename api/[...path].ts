import 'dotenv/config';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createEcosystemServer, type ServerBundle } from '../server/app';

type VercelIncomingMessage = IncomingMessage & {
  body?: unknown;
  _body?: boolean;
};

let bundlePromise: Promise<ServerBundle> | null = null;

function getBundle(): Promise<ServerBundle> {
  if (!bundlePromise) {
    bundlePromise = createEcosystemServer({
      startLoop: false,
      serverless: true,
      showcaseTickDelayMs: 0,
    }).catch((err) => {
      bundlePromise = null;
      throw err;
    });
  }
  return bundlePromise;
}

export default async function handler(req: VercelIncomingMessage, res: ServerResponse): Promise<void> {
  if (req.url && !req.url.startsWith('/api')) {
    req.url = `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;
  }
  if ('body' in req && req.body !== undefined && req.readableEnded) {
    req._body = true;
  }
  const bundle = await getBundle();
  bundle.app(req as Parameters<typeof bundle.app>[0], res as Parameters<typeof bundle.app>[1]);
}
