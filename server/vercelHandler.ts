import 'dotenv/config';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createEcosystemServer, type ServerBundle } from './app';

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

function normalizeVercelApiUrl(rawUrl: string | undefined): string {
  const parsed = new URL(rawUrl || '/api', 'http://localhost');
  const rewrittenPath = parsed.searchParams.get('__vercel_path');
  if (rewrittenPath !== null) {
    parsed.searchParams.delete('__vercel_path');
    const cleanPath = rewrittenPath.replace(/^\/+/, '');
    const qs = parsed.searchParams.toString();
    return `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
  }
  if (!parsed.pathname.startsWith('/api')) {
    const cleanPath = parsed.pathname.replace(/^\/+/, '');
    const qs = parsed.searchParams.toString();
    return `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
  }
  return `${parsed.pathname}${parsed.search}`;
}

export default async function handler(req: VercelIncomingMessage, res: ServerResponse): Promise<void> {
  req.url = normalizeVercelApiUrl(req.url);
  if ('body' in req && req.body !== undefined && req.readableEnded) {
    req._body = true;
  }
  const bundle = await getBundle();
  bundle.app(req as Parameters<typeof bundle.app>[0], res as Parameters<typeof bundle.app>[1]);
}
