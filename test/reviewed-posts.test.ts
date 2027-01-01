// @vitest-environment node
import { it, expect } from 'vitest';
import { currentHistory, type HistoryDatabase, type Approval } from '../server/current-history';
import type { PostReview } from '../server/reviewed-posts';

const encode = (row: unknown) => new TextEncoder().encode(JSON.stringify(row));
const sha = async (data: Uint8Array<ArrayBuffer>) => Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256', data)), x => x.toString(16).padStart(2, '0')
).join('');

async function notice(replacement = false) {
  const date = '2012-02-01';
  const revisionId = replacement ? 'updated' : 'initial';
  const versions = ['web','facebook','instagram','x','other'].filter(id => !replacement || id !== 'facebook');
  const sources = versions.map(id => ({ id, sourceId:'source-' + id, kind:'post', platform:id,
    issuer:'Same name', meetingId:'notice', href:'https://example.invalid/' + id }));
  const editionId = replacement ? 'edition-b' : 'edition-a';
  const payload = encode({schemaVersion:3, editionId, verified:'2027-01-01T00:00:00Z',
    areas:[{id:'alpine',name:'Synthetic town',channels:[]}], matters:[],
    boards:[{id:'board',areaId:'alpine',name:'Planning',channels:[]}],
    meetings:[{id:'notice',revisionId,boardId:'board',title:'Special session',date,kind:'Special',
      status:'Announced',sources:[{kind:'post',sourceVersionId:'web',supports:'Original notice'},
        {kind:'post',sourceVersionId:'web',supports:'Original notice'},
        {kind:'post',sourceVersionId:'x',supports:'A different time'}],items:[],gaps:[],changes:[]}],
    sourceVersions:sources});
  const partitionSha = await sha(payload);
  const segments = [{ordinal:0,bytes:payload.length,editionId,sha256:partitionSha,meetings:1,appearances:0,
    oldest:[date,'notice'],newest:[date,'notice']}];
  const generation = replacement ? 2 : 1;
  const checkpointSha = await sha(new Uint8Array());
  const index = encode({schemaVersion:1,generation,releaseId:'release',segments,segmentCount:1,
    manifestSha256:await sha(encode(segments)),meetingCount:1,appearanceCount:0,byteCount:payload.length,
    suppression:{sequence:0,sha256:checkpointSha}});
  const indexSha = await sha(index);
  const group = {groupId:'group',meetingId:'notice',meetingRevisionId:revisionId,
    issuerId:'qualified-issuer',sourceVersionIds:versions.filter(id=>id!=='other').sort()};
  const review: PostReview = {indexSha,generation,partitionSha,groups:[group],
    issuers:versions.map(source_version_id=>({edition_sha256:partitionSha,source_version_id,issuer_id:group.issuerId}))};
  const pin: Approval = {generation,indexSha,sequence:0,checkpointSha,postReviews:[review]};
  let reads = 0;
  const db: HistoryDatabase = {
    prepare:()=>({bind(){return this;}}),
    batch:async()=>{
      reads++;
      return [
        {success:true,results:[{status:'available',generation,index_sha:indexSha,ordinal:0,segment_sha:partitionSha,
          index_bytes:[...index],payload:[...payload]}]},
        {success:true,results:[{sha256:partitionSha,targets:JSON.stringify([...versions,'meetingRevision:'+revisionId].sort())}]},
      ];
    },
  };
  const read = (refresh?:()=>void) => currentHistory(db,async()=>{
    if (reads===1) refresh?.();
    return pin;
  });
  return {review,pin,group,read};
}

it('retains both cited details, groups only reviewed copies and omits an unrelated active post',async()=>{
  const {read} = await notice();
  const result = await (await read()).json();
  const posts = result.edition.meetings[0].sources;
  expect(posts).toHaveLength(4);
  expect(posts[0].supports).toBe('Original notice');
  expect(posts[1].supports).toBe('A different time');
  expect(posts[2].supports).toBe('Another posting of this announcement.');
  expect(posts[2].location.href).toBe('https://example.invalid/facebook');
  expect(JSON.stringify(result)).not.toMatch(/qualified-issuer|example.invalid\/other|partitionSha|postReviews/);
});

it.each(['absent','empty'])('keeps just the separate citations when reviews are %s',async status=>{
  const {read,review,pin} = await notice();
  if(status==='absent') delete pin.postReviews;
  else review.groups=[];
  const posts=(await (await read()).json()).edition.meetings[0].sources;
  expect(posts).toHaveLength(2);
  expect(posts[0].crossPost).toBeUndefined();
});

it('retains the other postings only through an independently approved replacement',async()=>{
  const old=await notice(), fresh=await notice(true);
  const newer=await (await fresh.read()).json();
  expect(newer.edition.meetings[0].sources).toHaveLength(3);
  expect(JSON.stringify(newer)).not.toContain('facebook');
  fresh.pin.postReviews=[old.review];
  expect(await (await fresh.read()).json()).toEqual({status:'unavailable'});
});

type Case = Awaited<ReturnType<typeof notice>>;
const mismatches: [string, (input:Case)=>void][] = [
  ['index', f=>f.review.indexSha='f'.repeat(64)],
  ['generation', f=>f.review.generation++],
  ['partition', f=>f.review.partitionSha='a'.repeat(64)],
  ['issuer approval SHA', f=>f.review.issuers[0].edition_sha256='0'.repeat(64)],
  ['issuer identity despite matching name', f=>f.review.issuers[0].issuer_id='other'],
  ['absent issuer', f=>f.review.issuers.shift()],
  ['duplicate issuer', f=>f.review.issuers.push(f.review.issuers[0])],
  ['inactive issuer binding', f=>f.review.issuers.at(-1)!.source_version_id='retired'],
  ['meeting', f=>f.group.meetingId='same-title'],
  ['meeting revision', f=>f.group.meetingRevisionId='later'],
  ['one post', f=>f.group.sourceVersionIds=['web']],
  ['inactive post', f=>f.group.sourceVersionIds.push('retired')],
  ['no cited anchor', f=>f.group.sourceVersionIds=['instagram','facebook']],
  ['overlap', f=>f.review.groups.push({...f.group,groupId:'second'})],
  ['duplicate version', f=>f.group.sourceVersionIds.push('web')],
  ['extra field', f=>Object.assign(f.group,{unsupported:true})],
];
it.each(mismatches)('refuses a supplied mismatch in %s',async(_,change)=>{
  const f=await notice();
  change(f);
  const response=await f.read();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({status:'unavailable'});
});

it('discards groups changed in-place during the second approval lookup',async()=>{
  const f=await notice();
  const response=await f.read(()=>{f.review.groups.length=0;});
  expect(await response.json()).toEqual({status:'unavailable'});
});
