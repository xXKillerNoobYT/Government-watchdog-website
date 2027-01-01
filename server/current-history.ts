import readSql from './approved-read.sql?raw';
import { readPublicView } from './public-edition';
import { reviewedPosts, type PostReview, type PostGroup } from './reviewed-posts';

// Only a qualified, server-side source may supply these pins. An approval
// attests the exact C1 partitions, including their record and source reviews.
// No request, stored row or timestamp can create an approval.
export type Approval = {
  generation: number; indexSha: string | null;
  sequence: number; checkpointSha: string;
  postReviews?: PostReview[];
};
export type CurrentApproval = () => Promise<Approval | null>;
interface Statement { bind(...values: (number | string | null)[]): Statement }
export interface HistoryDatabase {
  prepare(sql: string): Statement;
  batch(queries: Statement[]): Promise<{success: boolean; results: unknown[]}[]>;
}
type Row = {
  status: string; generation: number; index_sha: string;
  index_bytes: number[]; ordinal: number; segment_sha: string; payload: number[];
};
type Entry = {
  ordinal: number; sha256: string; bytes: number; editionId: string;
  meetings: number; appearances: number; oldest: string[]; newest: string[];
};
type Part = {
  schemaVersion: number; editionId: string; verified: string;
  areas: Named[]; boards: Named[]; matters: Named[]; sourceVersions: (Named & {kind: string})[];
  meetings: (Named & {date: string; revisionId: string; items: (Named & {revisionId: string})[]})[];
};
type Named = {id: string};
const genesis = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const digestPattern = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Incomplete public release');
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const raw = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(raw), x => x.toString(16).padStart(2, '0')).join('');
}

function bytes(data: number[], max: number) {
  check(Array.isArray(data) && data.length > 0 && data.length <= max &&
    data.every(n => Number.isInteger(n) && n >= 0 && n <= 255));
  return new Uint8Array(data);
}

async function pins(get: CurrentApproval) {
  const value = await get();
  check(value);
  const {generation, indexSha, sequence, checkpointSha} = value;
  check(Number.isSafeInteger(generation) && generation >= 0 &&
    (generation === 0 ? indexSha === null : typeof indexSha === 'string' && digestPattern.test(indexSha)));
  check(Number.isSafeInteger(sequence) && sequence >= 0 && typeof checkpointSha === 'string' &&
    (sequence === 0 ? checkpointSha === genesis : digestPattern.test(checkpointSha)));
  // A caller may refresh its approvals in place during an asynchronous read.
  // Capture the initial projection independently of the required second one.
  return { generation, indexSha, sequence, checkpointSha, postReviews: structuredClone(value.postReviews) };
}

async function snapshot(db: HistoryDatabase, pin: Approval) {
  // Both results must describe the same database snapshot.
  const [history, keys] = await db.batch([
    db.prepare(readSql).bind(pin.generation, pin.indexSha, pin.sequence, pin.checkpointSha, genesis),
    db.prepare('SELECT sha256, targets FROM history_segment WHERE sha256 IN ' +
      '(SELECT segment_sha FROM history_member WHERE index_sha = ?)').bind(pin.indexSha),
  ]);
  check(history.success && keys.success && history.results.length > 0 && history.results.length <= 16);
  const rows = history.results as Row[];
  const status = rows[0].status;
  if (status !== 'available') {
    check(rows.length === 1 && rows[0].payload === null && rows[0].index_bytes === null);
    check(status === 'withdrawn' || status === 'missing' || status === 'unavailable');
    return {status} as const;
  }
  check(pin.indexSha && keys.results.length === rows.length);
  const targets = new Map<string, string>();
  for (const row of keys.results as {sha256:string; targets:string}[]) {
    check(!targets.has(row.sha256));
    targets.set(row.sha256, row.targets);
  }
  const index = bytes(rows[0].index_bytes, 16384);
  const parts = rows.map((row, i) => {
    check(row.status === status && row.generation === pin.generation && row.index_sha === pin.indexSha);
    check(row.ordinal === i && row.index_bytes.length === index.length && index.every((b,j) => row.index_bytes[j] === b));
    check(targets.has(row.segment_sha));
    const target = targets.get(row.segment_sha);
    targets.delete(row.segment_sha);
    return {sha:row.segment_sha, target, data:bytes(row.payload, 990000)};
  });
  return {status: 'available' as const, index, parts};
}

function mergeDirectory(sets: Named[][]) {
  const values = new Map<string,Named>();
  for (const row of sets.flat()) {
    const prior = values.get(row.id);
    if (prior) check(JSON.stringify(prior) === JSON.stringify(row));
    else values.set(row.id, row);
  }
  return [...values.values()];
}

type Ready = Extract<Awaited<ReturnType<typeof snapshot>>, {status: 'available'}>;
async function assemble(first: Ready, pin: Approval) {
  check(await digest(first.index) === pin.indexSha);
  const index = JSON.parse(decoder.decode(first.index));
  const entries: Entry[] = index.segments;
  check(index.schemaVersion === 1 && index.generation === pin.generation &&
    Number.isSafeInteger(index.suppression.sequence) && index.suppression.sequence >= 0 &&
    index.suppression.sequence <= pin.sequence && digestPattern.test(index.suppression.sha256) &&
    (index.suppression.sequence !== pin.sequence || index.suppression.sha256 === pin.checkpointSha) &&
    Array.isArray(entries) &&
    entries.length === index.segmentCount && entries.length === first.parts.length);
  check(await digest(encoder.encode(JSON.stringify(entries))) === index.manifestSha256);
  const segments: Part[] = [];
  const reviews = reviewedPosts(pin, first.parts.map(part => part.sha));
  const combinedGroups: PostGroup[] = [];
  let total = 0;
  let count = 0;
  let prior = '';
  for (const [i, part] of first.parts.entries()) {
    const entry = entries[i];
    check(entry.ordinal === i && entry.bytes === part.data.length && entry.sha256 === part.sha);
    check(await digest(part.data) === entry.sha256);
    const wire: Part = JSON.parse(decoder.decode(part.data));
    // Validate within a partition first. A missing reference must never be
    // satisfied by a different partition during assembly.
    const groups = reviews.get(part.sha) ?? [];
    const bindings = pin.postReviews?.find(review => review.partitionSha === part.sha)?.issuers;
    if (bindings?.length) {
      const posts = new Set(wire.sourceVersions.filter(v => v.kind === 'post').map(v => v.id));
      check(bindings.every(binding => posts.has(binding.source_version_id)));
    }
    const local = await readPublicView(async () => ({status:'available',edition:wire}), groups);
    check(local.status === 'available');
    combinedGroups.push(...groups);
    check(wire.editionId === entry.editionId && wire.meetings.length === entry.meetings);
    const tokens = wire.sourceVersions.map(v => v.id);
    const dates: string[][] = [];
    let items = 0;
    for (const m of wire.meetings) {
      const key = m.date + '/' + m.id;
      check(key > prior);
      prior = key;
      dates.push([m.date,m.id]);
      tokens.push('meetingRevision:' + m.revisionId);
      for (const item of m.items) tokens.push('appearanceRevision:' + item.revisionId);
      items += m.items.length;
    }
    check(JSON.stringify(dates[0]) === JSON.stringify(entry.oldest) &&
      JSON.stringify(dates.at(-1)) === JSON.stringify(entry.newest));
    check(items === entry.appearances && JSON.stringify(tokens.sort()) === part.target);
    total += part.data.length;
    count += items;
    segments.push(wire);
  }
  const meetings = segments.flatMap(p => p.meetings);
  check(total === index.byteCount && meetings.length === index.meetingCount && count === index.appearanceCount);
  const combined = {
    schemaVersion:3, editionId:index.releaseId,
    verified:segments.map(p => p.verified).sort()[0],
    areas:mergeDirectory(segments.map(p => p.areas)), boards:mergeDirectory(segments.map(p => p.boards)),
    matters:mergeDirectory(segments.map(p => p.matters)), meetings,
    sourceVersions:segments.flatMap(p => p.sourceVersions),
  };
  return readPublicView(async () => ({status:'available',edition:combined}), combinedGroups);
}

const empty = (status: string) => Response.json({status}, {
  status:status === 'unavailable' ? 503 : 200, headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},
});

export async function currentHistory(db?: HistoryDatabase, approve?: CurrentApproval): Promise<Response> {
  if (!db || !approve) return empty('unavailable');
  try {
    const pin = await pins(approve);
    const first = await snapshot(db,pin);
    if (first.status !== 'available') return empty(first.status);
    const view = await assemble(first,pin);
    if (view.status !== 'available') return empty('unavailable');
    const body = JSON.stringify(view);
    const version = await digest(encoder.encode(body));
    const fresh = await pins(approve);
    const last = await snapshot(db,fresh);
    if (last.status !== 'available') return empty(last.status);
    // No asynchronous work between the last coherent read and delivery.
    check(JSON.stringify(pin) === JSON.stringify(fresh));
    check(first.index.length === last.index.length && first.index.every((n,j) => last.index[j] === n));
    check(last.parts.length === first.parts.length && last.parts.every((part,i) => {
      const before = first.parts[i];
      return part.sha === before.sha && part.target === before.target &&
        before.data.length === part.data.length && before.data.every((n,j) => part.data[j] === n);
    }));
    return new Response(body,{headers:{'Content-Type':'application/json','Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff', ETag:'"' + version + '"'}});
  } catch {
    return empty('unavailable');
  }
}
