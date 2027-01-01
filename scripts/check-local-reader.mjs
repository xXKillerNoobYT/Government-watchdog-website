// Offline only. Build first, load the five external synthetic examples afterward.
// No HTTP listener, deployment, account, database, or runtime fixture loader.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SourceTextModule } from 'node:vm';
import { JSDOM } from 'jsdom';
import { build } from 'vite';
import { assertPublicPackage } from './check-public-bundle.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const [run, output] = process.argv.slice(2);
assert(run && output, 'Supply the sealed #95 run directory and a new external output folder');
assert(relative(repo, resolve(output)).startsWith('..'), 'Keep test outputs outside the checkout');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const clientModules = new Set([
  'local-reader/index.html', 'local-reader/main.ts', 'reader-entry/main.ts', 'src/ui/fonts.ts',
  'src/ui/public-landing.ts', 'src/ui/info-note.ts', 'src/ui/tokens.ts',
  'src/ui/public-edition.ts', 'src/ui/public-meeting-reader.ts',
  'src/ui/public-reader.css', 'src/ui/public-discovery.ts', 'src/ui/public-sources.ts',
]);
const serverModules = new Set(['server/public-preview.ts', 'server/public-edition.ts', 'src/ui/public-edition.ts']);

async function bundle(server) {
  const allowed = server ? serverModules : clientModules;
  const result = await build({
    root: server ? repo : join(repo, 'local-reader'),
    configFile: false, envFile: false, publicDir: false, logLevel: 'error',
    plugins: [{
      name: 'check-local-reader-imports',
      moduleParsed({ id }) {
        if (id.startsWith('\0')) return;
        const path = relative(repo, id.split('?')[0]).replaceAll('\\', '/');
        if (!server && path.startsWith('node_modules/@fontsource/')) return;
        assert(allowed.has(path), 'Unexpected reader dependency: ' + path);
      },
    }],
    build: {
      write: false, modulePreload: false, assetsInlineLimit: 0,
      ...(server && { lib: { entry: join(repo, 'server/public-preview.ts'), formats: ['es'] } }),
    },
  });
  const files = new Map();
  const outputs = Array.isArray(result) ? result : [result];
  assert.equal(outputs.length, 1);
  for (const file of outputs[0].output) {
    const bytes = Buffer.from(file.type === 'chunk' ? file.code : file.source);
    assert(!bytes.includes('example.invalid') && !bytes.includes('appearance-demo'));
    files.set('/' + file.fileName, bytes);
  }
  return files;
}

const client = await bundle(false);
const server = await bundle(true);
assert.equal(server.size, 1);
const [moduleBytes] = server.values();
const { servePreview } = await import('data:text/javascript;base64,' + moduleBytes.toString('base64'));
const origin = 'https://preview.invalid';
const request = path => new Request(origin + path);
mkdirSync(output);
for (const [path, bytes] of client) {
  const response = await servePreview(request(path), client);
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  const dest = join(output, 'client', path.slice(1));
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, bytes, { flag: 'wx' });
}
assertPublicPackage(join(output, 'client'));
writeFileSync(join(output, 'local-handler.mjs'), moduleBytes, { flag: 'wx' });
const html = await (await servePreview(request('/'), client)).text();
assert.equal(html, client.get('/index.html').toString());
assert.match(html, /Local preview · Synthetic records/);
console.log('PASS assets and public package', client.size, 'handler SHA256', hash(moduleBytes));

const results = readFileSync(join(run, 'results.json'));
assert.equal(hash(results), 'f510d6ddb60a7f80db8d6c3c543ed8aab5ba34defaa9394bf9f090cb1d0c5707');
const { checks, producer_commit } = JSON.parse(results);
assert.equal(producer_commit, 'fd15e2f1f7dc51f848f1685e7c3b58f0bbd2d719');
function verifiedCopy(name) {
  const bytes = readFileSync(join(run, 'wire', name + '.json'));
  const edition = JSON.parse(bytes);
  assert(checks.some(row => row.sha256 === hash(bytes) && row.returned_edition === edition.editionId));
  return { status: 'available', edition };
}
const [notice, listing, corrected, shared, replacement] =
  ['notice', 'listing', 'corrected', 'sharedPdf', 'sharedPdfReplacement'].map(verifiedCopy);
console.log('PASS five exact synthetic wire payloads', producer_commit);

let generation = 1;
let current = notice;
function select(value) {
  generation++;
  current = value;
}
const selector = {
  generation: () => generation,
  readCurrentPublicEdition: async () => current,
};

const dom = new JSDOM(html, { url: origin, runScripts: 'outside-only', pretendToBeVisual: true });
const { window } = dom;
const { document } = window;
const app = document.querySelector('#app');
const refresh = document.querySelector('#refresh');
const js = client.get(document.querySelector('script[type=module]').getAttribute('src'));
const css = client.get(document.querySelector('link[rel=stylesheet]').getAttribute('href'));
assert(js && css);
const fonts = [...client.keys()].filter(name => /\.woff2?$/.test(name));
assert(fonts.length > 0 && fonts.every(name => css.includes(name)));
for (const [, url] of css.toString().matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
  assert(client.has(url), 'Unknown stylesheet URL: ' + url);
}
assert.equal([...client.keys()].filter(name => name.endsWith('.js')).length, 1);
const entry = new SourceTextModule(js.toString(), { context: dom.getInternalVMContext() });
await entry.link(() => { throw new Error('Unexpected import'); });
let requests = 0;
let transport = req => servePreview(req, client, selector);
const errors = [];
window.fetch = async (path, options) => {
  requests++;
  try {
    assert.equal(path, '/public/edition.json');
    assert.equal(options.method, 'GET');
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.body, undefined);
    return await transport(request(path));
  } catch (error) {
    errors.push(error);
    throw error;
  }
};
const text = () => app.textContent;
const href = url => app.querySelector('a[href="' + url + '"]');
async function until(predicate) {
  for (let n = 0; n < 120; n++) {
    if (errors.length) throw errors[0];
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(window.location.hash + ' ' + text().slice(0, 240));
}
async function click(target) {
  const link = href(target);
  assert(link, 'Missing link ' + target);
  const old = app.querySelector('h1');
  const start = requests;
  link.click();
  await until(() => requests > start && !old.isConnected && !text().includes('Checking for a current'));
  assert.equal(window.location.hash, target);
  assert.equal(document.activeElement, app.querySelector('h1'));
}
async function update(value, expected) {
  select(value);
  refresh.click();
  assert.match(text(), /^Checking for a current/);
  await until(() => text().includes(expected));
}
try {
  await entry.evaluate();
  assert.equal(requests, 0);
  const index = '#/meetings/simple';
  const area = index + '/alpine';
  const board = area + '/board-demo';
  const meeting = board + '/meeting-demo';
  const item = meeting + '/appearance-demo';
  const sibling = meeting + '/appearance-sibling';
  const pdf = page => 'https://example.invalid/packet-' + (page === 2 ? 'old' : 'new') + '.pdf#page=' + page;
  await click(index);
  for (const town of ['sandy', 'anchorage']) {
    await click(index + '/' + town);
    assert.match(text(), /board directory for this area is unavailable/);
    await click(index);
  }
  await click(area);
  assert(href('https://example.invalid/notices'));
  await click(board);
  assert(href('https://example.invalid/packets'));
  await click(meeting);
  assert(href('https://example.invalid/notice'));
  assert.match(text(), /Agenda not yet located/);
  assert(!href(item));
  console.log('PASS landing, three town destinations, explicit gaps, board, notice without agenda');
  await update(listing, 'Synthetic listing');
  await click(item);
  assert(href(pdf(2)));
  assert.match(text(), /Synthetic outcome/);
  assert.match(text(), /Matter history/);
  await click(item.replace('/simple/', '/kanban/'));
  assert(href(pdf(2)));
  await update(corrected, 'Synthetic listing');
  assert(href(pdf(7)) && !href(pdf(2)));
  await click(item);
  await click(meeting);
  assert.match(text(), /Correction from v-packet-old to v-packet-new/);
  assert.match(text(), /2027-01-04T12:00:00Z/);
  assert(href(pdf(7)));
  console.log('PASS both modes, outcome, history, exact p2 and corrected p7');
  await update(shared, 'Synthetic café listing');
  assert(href(item) && href(sibling));
  await click(item);

  // Hold the server read while A is withdrawn. No obsolete response can
  // escape even though the first read returns the old edition.
  let release;
  const selectCurrent = selector.readCurrentPublicEdition;
  selector.readCurrentPublicEdition = () => {
    selector.readCurrentPublicEdition = selectCurrent;
    return new Promise(resolve => { release = resolve; });
  };
  refresh.click();
  assert(!href(pdf(7)) && !text().includes('Synthetic listing'));
  select(replacement);
  release(shared);
  await until(() => text().includes('Record unavailable'));
  assert(!href(pdf(7)));
  await click(index);
  await click(area);
  await click(board);
  await click(meeting);
  assert(!href(item) && href(sibling));
  await click(sibling);
  assert(href(pdf(8)) && !href(pdf(7)));
  assert.match(text(), /Synthetic café listing/);
  console.log('PASS pending server read, A retired, approved B preserved on p8');

  // Now hold an already transmitted response past a newer client request.
  const normal = transport;
  let finish;
  transport = async req => {
    transport = normal;
    const response = await normal(req);
    return new Promise(resolve => { finish = () => resolve(response); });
  };
  refresh.click();
  await until(() => finish);
  await update({ status: 'withdrawn' }, 'Edition withdrawn');
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert(!href(pdf(8)) && !text().includes('Synthetic café listing'));
  assert.match(text(), /Edition withdrawn/);
  window.dispatchEvent(new window.Event('pagehide'));
  assert.equal(text(), '');
  const before = requests;
  window.dispatchEvent(new window.Event('pageshow'));
  document.dispatchEvent(new window.Event('visibilitychange'));
  await until(() => text().includes('Edition withdrawn'));
  assert.equal(requests, before + 1);
  console.log('PASS final withdrawal, late client response ignored, fresh resume');
  await update({ status: 'missing' }, 'No edition published');
  await update({ status: 'unavailable' }, 'Edition unavailable');
  transport = req => servePreview(req, client);
  await update(notice, 'Edition unavailable');
  transport = normal;
  const invalid = structuredClone(notice);
  invalid.edition.sourceVersions[0].href = 'javascript:void(0)';
  await update(invalid, 'Edition unavailable');
  assert(!text().includes('Synthetic board') && !app.querySelector('a[href^="https:"]'));
  assert.deepEqual(errors, []);
  console.log('PASS no edition, unavailable, missing selector and malformed source');
  console.log('PASS emitted module SHA256', hash(js), 'fixed GETs', requests);
} finally {
  window.close();
}
