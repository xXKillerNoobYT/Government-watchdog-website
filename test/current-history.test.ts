// @vitest-environment node
import { expect, it } from 'vitest';
import { createPublicReader } from '../server/public-history-worker';
import { currentHistory, type HistoryDatabase } from '../server/current-history';

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const sha = async (bytes: Uint8Array<ArrayBuffer>) => Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2,'0')
).join('');

async function fixture() {
  const citation = {sourceVersionId:'packet-v',kind:'page',page:2,supports:'Listing'};
  const date = '2014-01-02';
  const bytes = encode({
    schemaVersion:3, editionId:'part', verified:'2027-01-01T00:00:00Z',
    areas:[{id:'alpine',name:'Synthetic area',channels:[]}], matters:[],
    boards:[{id:'board',areaId:'alpine',name:'Synthetic board',channels:[]}],
    meetings:[{id:'meeting',revisionId:'rev-m',boardId:'board',date,kind:'Special',status:'Held',
      title:'Synthetic hearing',sources:[citation],gaps:[],changes:[],
      items:[{id:'item',revisionId:'rev-a',title:'Park repairs',label:'2',evidence:[citation]}]}],
    sourceVersions:[{id:'packet-v',sourceId:'packet',meetingId:'meeting',kind:'page',platform:'PDF',
      issuer:'Board',href:'https://example.invalid/packet.pdf'}],
  });
  const sha256 = await sha(bytes);
  const segments = [{ordinal:0,sha256,bytes:bytes.length,editionId:'part',meetings:1,appearances:1,
    oldest:[date,'meeting'],newest:[date,'meeting']}];
  const checkpointSha = await sha(new Uint8Array());
  const index = encode({schemaVersion:1,releaseId:'release',generation:1,suppression:{sequence:0,sha256:checkpointSha},
    byteCount:bytes.length,meetingCount:1,appearanceCount:1,segmentCount:1,segments,
    manifestSha256:await sha(encode(segments))});
  const indexSha = await sha(index);
  const grant = {generation:1,indexSha,sequence:0,checkpointSha};
  const row = {status:'available',generation:1,index_sha:indexSha,index_bytes:[...index],
    ordinal:0,segment_sha:sha256,payload:[...bytes]};
  const target = {sha256,targets:'["appearanceRevision:rev-a","meetingRevision:rev-m","packet-v"]'};
  const rows = [row], targets = [target];
  let count = 0;
  const db: HistoryDatabase = {
    prepare: () => ({bind(){return this;}}),
    batch: async queries => {
      if (queries.length !== 2) throw Error('The two reads must share a snapshot');
      count++;
      return [{success:true,results:rows},{success:true,results:targets}];
    },
  };
  return {row,rows,target,targets,db,grant,count:()=>count};
}

it('maps an approved edition only after two complete snapshots', async () => {
  const f = await fixture();
  const response = await currentHistory(f.db,async()=>f.grant);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toMatchObject({status:'available',edition:{editionId:'release',
    meetings:[{id:'meeting',items:[{title:'Park repairs'}]}]}});
  expect(f.count()).toBe(2);
});

type Fixture = Awaited<ReturnType<typeof fixture>>;
const invalid: [string,(f:Fixture)=>void][] = [
  ['absent segment', f=>f.rows.pop()],
  ['changed bytes', f=>f.row.payload[2]++],
  ['wrong order', f=>f.row.ordinal++],
  ['wrong pointer', f=>f.row.index_sha='0'.repeat(64)],
  ['changed index', f=>f.row.index_bytes[1]++],
  ['stale checkpoint', f=>f.grant.checkpointSha='a'.repeat(64)],
  ['missing target set', f=>f.targets.pop()],
  ['duplicate target set', f=>f.targets.push(f.target)],
  ['lost suppression identifier', f=>f.target.targets='["meetingRevision:rev-m","packet-v"]'],
  ['wrong target binding', f=>f.target.sha256='a'.repeat(64)],
];
it.each(invalid)('withholds the whole edition for %s', async (_,change) => {
  const f = await fixture();
  change(f);
  const response = await currentHistory(f.db,async()=>f.grant);
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({status:'unavailable'});
});

it.each(['withdrawn','missing','unavailable','bytes','targets','approval','sequence'])(
  'does not replay earlier data after a delayed %s change', async kind => {
    const f = await fixture();
    const response = await currentHistory(f.db,async()=>{
      if (f.count() === 1) {
        if (kind === 'approval') return null;
        if (kind === 'sequence') return {...f.grant,sequence:1,checkpointSha:'a'.repeat(64)};
        if (kind === 'bytes') f.row.payload[2]++;
        else if (kind === 'targets') f.target.targets='[]';
        else Object.assign(f.row,{status:kind,payload:null,index_bytes:null,ordinal:null,segment_sha:null});
      }
      return f.grant;
    });
    expect(f.count()).toBe(kind === 'approval'?1:2);
    expect(await response.json()).toEqual({status:['withdrawn','missing'].includes(kind)?kind:'unavailable'});
  }
);

it('rejects absent authority, database failure, query selection, writes and nonpublic routes', async () => {
  const f = await fixture();
  const worker = createPublicReader();
  const url = 'https://example.invalid/public/edition.json';
  const send = (path:string,method='GET') => worker.fetch(new Request(path,{method}),{DB:f.db});
  expect((await send(url)).status).toBe(503);
  expect((await send(url+'?generation=1')).status).toBe(404);
  expect((await send(url,'POST')).status).toBe(405);
  expect((await send('https://example.invalid/v1/session')).status).toBe(404);
  expect(f.count()).toBe(0);
  f.db.batch = async()=>{throw Error('internal failure');};
  expect(await (await currentHistory(f.db,async()=>f.grant)).json()).toEqual({status:'unavailable'});
});
