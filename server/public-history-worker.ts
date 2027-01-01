import { currentHistory, type CurrentApproval, type HistoryDatabase } from './current-history';

interface PublicEnvironment {
  DB?: HistoryDatabase;
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

// The production default intentionally has no qualified issuer yet.
// A trusted host composition can supply its verifier, never request input.
export function createPublicReader(approve?: CurrentApproval) {
  return {
    async fetch(request: Request, env: PublicEnvironment) {
      const url = new URL(request.url);
      const reject = (status: number) => new Response(null, {
        status, headers: { 'Cache-Control': 'no-store', Allow: 'GET' },
      });
      if (request.method !== 'GET') return reject(405);
      if (url.href.includes('?') || url.href.includes('#')) return reject(404);
      if (url.pathname === '/public/edition.json') return currentHistory(env.DB, approve);
      if (!(url.pathname === '/' || url.pathname === '/index.html' ||
        /^\/assets\/[\w.-]+\.(js|css|woff2?)$/.test(url.pathname))) return reject(404);
      if (!env.ASSETS) return reject(503);
      return env.ASSETS.fetch(request);
    },
  };
}

export default createPublicReader();
