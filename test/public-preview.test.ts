import { expect, it, vi } from 'vitest';
import { servePreview, type LocalSelection } from '../server/public-preview';

const request = (path = '/public/edition.json', method = 'GET') =>
  new Request('https://preview.invalid' + path, { method });
const assets = new Map([['/index.html', new TextEncoder().encode('Local reader')]]);
const missing = async () => ({ status: 'missing' } as const);
const read = (selection?: LocalSelection) => servePreview(request(), assets, selection);

it.each(['/', '/index.html'])('serves the public index at %s without a selector', async path => {
  const result = await servePreview(request(path), assets);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(await result.text()).toBe('Local reader');
});

it.each(['/src/main.ts', '/v1/session', '/assets/secret.json', '/public/edition.json?edition=old',
  '/public/edition.json?', '/index.html?test=1', '/assets/missing.js'])('rejects %s before any read', async path => {
  const source = { generation: vi.fn(() => 1), readCurrentPublicEdition: vi.fn(missing) };
  const response = await servePreview(request(path), assets, source);
  expect(response.status).toBe(404);
  expect(await response.text()).toBe('');
  expect(source.generation).not.toHaveBeenCalled();
  expect(source.readCurrentPublicEdition).not.toHaveBeenCalled();
});

it.each(['POST', 'PUT', 'DELETE', 'HEAD'])('rejects %s without selecting a release', async method => {
  const source = { generation: vi.fn(() => 1), readCurrentPublicEdition: vi.fn(missing) };
  const response = await servePreview(request(undefined, method), assets, source);
  expect(response.status).toBe(405);
  expect(response.headers.get('allow')).toBe('GET');
  expect(source.readCurrentPublicEdition).not.toHaveBeenCalled();
});

async function expectUnavailable(result: Response) {
  expect(result.status).toBe(503);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(await result.json()).toEqual({ status: 'unavailable' });
}

it('withholds records when the selector is absent or unreadable', async () => {
  await expectUnavailable(await read());
  await expectUnavailable(await read({ generation() { throw new Error('internal'); }, readCurrentPublicEdition: missing }));
  await expectUnavailable(await read({ generation: () => 1, async readCurrentPublicEdition() { throw new Error('internal'); } }));
});

it.each([-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid generation %s', async value => {
  await expectUnavailable(await read({ generation: () => value, readCurrentPublicEdition: missing }));
});

it('rejects a retreating checkpoint', async () => {
  let counter = 10;
  await expectUnavailable(await read({ generation: () => counter--, readCurrentPublicEdition: missing }));
});

it('limits reselection when the checkpoint keeps moving', async () => {
  let counter = 0;
  const current = vi.fn(missing);
  await expectUnavailable(await read({ generation: () => counter++, readCurrentPublicEdition: current }));
  expect(current).toHaveBeenCalledTimes(2);
});

it('selects again when a withdrawal lands during the pending read', async () => {
  let counter = 0;
  const pending = read({
    generation: () => counter,
    async readCurrentPublicEdition() {
      return counter === 0 ? missing() : { status: 'withdrawn' };
    },
  });
  counter++;
  expect(await (await pending).json()).toEqual({ status: 'withdrawn' });
});
