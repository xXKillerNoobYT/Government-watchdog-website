import { publicEditionResponse, type ReadCurrentPublicEdition } from './public-edition';

export interface LocalSelection {
  // The selector advances this counter for every publication and withdrawal.
  generation(): number;
  readCurrentPublicEdition: ReadCurrentPublicEdition;
}

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const types = new Map([
  ['js', 'text/javascript; charset=utf-8'],
  ['css', 'text/css; charset=utf-8'],
  ['woff', 'font/woff'],
  ['woff2', 'font/woff2'],
]);

export async function servePreview(
  request: Request,
  assets: ReadonlyMap<string, Uint8Array>,
  selection?: LocalSelection,
): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
  }
  const url = new URL(request.url);
  if (url.href.includes('?') || url.href.includes('#')) {
    return new Response(null, { status: 404, headers });
  }
  if (url.pathname === '/public/edition.json') {
    const unavailable = () => publicEditionResponse(request, async () => ({ status: 'unavailable' }));
    if (!selection) return unavailable();
    try {
      let before = selection.generation();
      if (!Number.isSafeInteger(before) || before < 0) return unavailable();
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await publicEditionResponse(request, () => selection.readCurrentPublicEdition());
        const after = selection.generation();
        if (!Number.isSafeInteger(after) || after < before) return unavailable();
        if (!response.ok || before === after) return response;
        before = after;
      }
      return unavailable();
    } catch {
      return unavailable();
    }
  }

  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = /^\/assets\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.([a-z0-9]+)$/.exec(path);
  const type = path === '/index.html' ? 'text/html; charset=utf-8' : types.get(file?.[1] ?? '');
  const bytes = type && assets.get(path);
  if (!type || !bytes) return new Response(null, { status: 404, headers });
  return new Response(new Uint8Array(bytes), { headers: { ...headers, 'Content-Type': type } });
}
