// An isolated candidate only. No Sites operations or changes to the existing Worker.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { assertPublicPackage } from './check-public-bundle.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(process.argv[2] || '.');
if (!relative(root, out).startsWith('..')) throw Error('Supply a fresh output directory outside the project');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function pinned(file, hash) {
  const bytes = readFileSync(join(root,file));
  if (sha(bytes) !== hash) throw Error('Producer SQL drift: ' + file);
  return bytes;
}
const schema = pinned('reader-entry/migrations/0001_history.sql', '88944ea00a4a92b90a68b1cfdc2b97c90752b2b1d8cfbfe488a67e807e479b74');
pinned('server/approved-read.sql', '7954d02b2775a4aacd37dde299937b9f98823a9a4a046b5366f2f77c9e44dde8');
const client = new Set(['reader-entry/index.html','reader-entry/main.ts','src/ui/fonts.ts',
  'src/ui/info-note.ts','src/ui/public-landing.ts','src/ui/tokens.ts','src/ui/public-edition.ts',
  'src/ui/public-sources.ts','src/ui/public-meeting-reader.ts','src/ui/public-reader.css','src/ui/public-discovery.ts']);
const server = new Set(['server/current-history.ts','server/public-edition.ts','server/approved-read.sql',
  'server/public-history-worker.ts','server/reviewed-posts.ts','src/ui/public-edition.ts']);

async function compile(isServer) {
  const allowed = isServer ? server : client;
  const built = await build({
    root: isServer ? root : join(root,'reader-entry'),
    configFile:false, envFile:false, publicDir:false, logLevel:'error',
    plugins:[{
      name:'reader-boundary',
      moduleParsed({id}) {
        if (id.startsWith('\0')) return;
        const name = relative(root,id.split('?')[0]).replaceAll('\\','/');
        if (!isServer && name.startsWith('node_modules/@fontsource/')) return;
        if (!allowed.has(name)) throw Error('Unexpected reader dependency: ' + name);
      },
    }],
    build:{write:false,modulePreload:false,assetsInlineLimit:0,target:'es2022',
      ...(isServer && {lib:{entry:join(root,'server/public-history-worker.ts'),formats:['es']}})},
  });
  const files = [built].flat().flatMap(o => o.output);
  if (isServer && (files.length !== 1 || files[0].type !== 'chunk')) throw Error('Expected one Worker');
  for (const file of files) {
    const bytes = Buffer.from(file.type === 'chunk' ? file.code : file.source);
    for (const marker of ['example.invalid','Synthetic records','appearance-demo','packet-version-1','history_batch_guard']) {
      if (bytes.includes(marker)) throw Error('Unexpected fixture or write statement in artifact');
    }
    const path = join(out,isServer ? 'server/index.js' : 'client/' + file.fileName);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,bytes,{flag:'wx'});
    console.log(sha(bytes),relative(out,path));
  }
}
mkdirSync(out);
await compile(false);
assertPublicPackage(join(out,'client'));
await compile(true);
mkdirSync(join(out,'migrations'));
writeFileSync(join(out,'migrations/0001_history.sql'),schema,{flag:'wx'});
console.log('PASS public reader package and producer SQL pins');
