// Server side only. The callback selects a public edition *after* the producer
// and independent consumer have verified the exact bytes and current withdrawals.
// This display mapper cannot confer approval or recover a cached edition.
import { areas, type Area, type Board, type Edition, type Meeting, type Source } from '../src/ui/public-edition';
import type { PostGroup } from './reviewed-posts';

type Empty = { status: 'missing' | 'withdrawn' | 'unavailable' };
export type ReadCurrentPublicEdition = () => Promise<Empty | { status: 'available'; edition: unknown }>;
type Row = Record<string, unknown>;

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid public projection');
}

function fields(value: unknown, required: string, optional = ''): Row {
  requireValid(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype);
  const allowed = new Set((required + ' ' + optional).trim().split(' '));
  requireValid(Object.keys(value).every(k => allowed.has(k)));
  requireValid(required.split(' ').every(k => Object.hasOwn(value, k)));
  return value as Row;
}

function list(value: unknown): unknown[] {
  requireValid(Array.isArray(value));
  return value;
}

function text(value: unknown): string {
  requireValid(typeof value === 'string' && value.trim());
  return value;
}

function optionalText(value: unknown) {
  return value === undefined ? undefined : text(value);
}

function id(value: unknown) {
  const name = text(value);
  requireValid(/^[a-z][a-z0-9-]{0,79}$/.test(name));
  return name;
}

function address(value: unknown) {
  const href = text(value);
  requireValid(/^https:\/\/[^/]/i.test(href) && !/[\s\\#\x00-\x1f]/.test(href));
  const url = new URL(href);
  requireValid(!url.username && !url.password && url.hostname.includes('.') &&
    !/\.(localhost|local|\d+)\.?$/i.test(url.hostname));
  return href;
}

function mapVerifiedEdition(value: unknown, groups?: readonly PostGroup[]) {
  const data = fields(value, 'schemaVersion editionId verified areas boards meetings matters sourceVersions');
  requireValid(data.schemaVersion === 3);
  const ids = new Set<string>();
  function register(value: unknown) {
    const key = id(value);
    requireValid(!ids.has(key));
    ids.add(key);
    return key;
  }
  const editionId = register(data.editionId);
  const areaChannels: NonNullable<Edition['channels']> = {};
  const owners = new Map<string, { owner: string; label: string }>();
  function channels(value: unknown, owner: string) {
    return list(value).map(input => {
      const row = fields(input, 'id platform label href period current');
      const label = text(row.label);
      owners.set(register(row.id), { owner, label });
      requireValid(typeof row.current === 'boolean');
      return { platform: text(row.platform), label, href: address(row.href), period: text(row.period), current: row.current };
    });
  }
  for (const input of list(data.areas)) {
    const row = fields(input, 'id name channels');
    const area = register(row.id);
    requireValid(Object.hasOwn(areas, area) && text(row.name));
    areaChannels[area as Area] = channels(row.channels, area);
  }
  function areaOf(input: unknown): Area {
    const area = id(input);
    requireValid(Object.hasOwn(areaChannels, area));
    return area as Area;
  }
  const boards: Board[] = list(data.boards).map(input => {
    const row = fields(input, 'id areaId name channels', 'formerNames coverage gaps');
    const key = register(row.id);
    return { id: key, area: areaOf(row.areaId), name: text(row.name), channels: channels(row.channels, key),
      formerNames: list(row.formerNames ?? []).map(text), gaps: list(row.gaps ?? []).map(text),
      coverage: optionalText(row.coverage) ?? 'Coverage dates unavailable.' };
  });
  const byBoard = new Map(boards.map(board => [board.id, board]));
  const matters = new Map<string, Area>();
  for (const input of list(data.matters)) {
    const row = fields(input, 'id areaId title');
    text(row.title);
    matters.set(register(row.id), areaOf(row.areaId));
  }
  const versions = new Map<string, Row>();
  const postIds = new Map<string, string[]>();
  for (const input of list(data.sourceVersions)) {
    const row = fields(input, 'id sourceId meetingId kind href platform issuer', 'posted channelId');
    register(row.sourceId);
    address(row.href);
    const version = register(row.id);
    versions.set(version, row);
    if (groups && row.kind === 'post') {
      const meeting = id(row.meetingId);
      if (!postIds.has(meeting)) postIds.set(meeting, []);
      postIds.get(meeting)!.push(version);
    }
  }
  const referenced = new Set<string>();
  const matched = new Set<PostGroup>();
  const meetings = list(data.meetings).map(input => {
    const row = fields(input, 'id revisionId boardId date title kind status sources changes gaps items', 'time');
    const meetingId = register(row.id);
    const board = byBoard.get(id(row.boardId));
    requireValid(board);
    const status = text(row.status);
    requireValid(['Announced', 'Scheduled', 'Held', 'Cancelled', 'Postponed'].includes(status));

    function evidence(input: unknown): Source[] {
      const citations = list(input);
      requireValid(citations.length);
      return citations.map(entry => {
        const ref = fields(entry, 'sourceVersionId kind supports', 'page seconds');
        const version = id(ref.sourceVersionId);
        const source = versions.get(version);
        requireValid(source && source.meetingId === meetingId && source.kind === ref.kind);
        referenced.add(version);
        const href = address(source.href);
        let location: Source['location'];
        if (ref.kind === 'post') {
          requireValid(!('page' in ref || 'seconds' in ref));
          location = { kind: 'post', href };
        } else if (ref.kind === 'page') {
          requireValid(!('seconds' in ref) && typeof ref.page === 'number' && Number.isSafeInteger(ref.page) && ref.page > 0);
          location = { kind: 'page', href, page: ref.page };
        } else {
          requireValid(ref.kind === 'recording' && !('page' in ref) && typeof ref.seconds === 'number' &&
            Number.isSafeInteger(ref.seconds) && ref.seconds >= 0);
          location = { kind: 'recording', href, seconds: ref.seconds };
        }
        let account;
        if (source.channelId != null) {
          const channel = owners.get(id(source.channelId));
          requireValid(channel && (channel.owner === board?.id || channel.owner === board?.area));
          account = channel.label;
        }
        return { location, account, version, issuer: text(source.issuer), platform: text(source.platform),
          posted: optionalText(source.posted ?? undefined), supports: text(ref.supports) };
      });
    }

    const items = list(row.items).map(entry => {
      const item = fields(entry, 'id revisionId label title evidence', 'summary matterId outcome');
      const matterId = item.matterId === undefined ? undefined : id(item.matterId);
      if (matterId) requireValid(matters.get(matterId) === board.area);
      const outcome = item.outcome === undefined ? undefined : fields(item.outcome, 'text evidence');
      return { id: register(item.id), revisionId: register(item.revisionId), label: text(item.label),
        title: text(item.title), summary: optionalText(item.summary), matterId, evidence: evidence(item.evidence),
        outcome: outcome && { text: text(outcome.text), evidence: evidence(outcome.evidence) } };
    });
    const changes = list(row.changes).map(entry => {
      const change = fields(entry, 'date text kind evidence', 'correction');
      const sources = evidence(change.evidence);
      let description = text(change.text);
      if (change.kind === 'corrects') {
        const correction = fields(change.correction, 'previousVersionId versionId');
        const prior = id(correction.previousVersionId);
        const next = id(correction.versionId);
        requireValid(!versions.has(prior) && sources.some(source => source.version === next));
        description += ' · Correction from ' + prior + ' to ' + next;
      } else {
        requireValid(change.kind === 'status' && !('correction' in change));
      }
      return { date: text(change.date), text: description, sources };
    });
    const revisionId = register(row.revisionId);
    const notices: Source[] = [];
    const cited = new Map<string, Source>();
    for (const source of evidence(row.sources)) {
      if (source.location.kind === 'post' && source.version) {
        const prior = cited.get(source.version);
        if (prior) {
          if (prior.supports !== source.supports) prior.supports += ' · ' + source.supports;
          continue;
        }
        cited.set(source.version, source);
      }
      notices.push(source);
    }
    const catalog = new Map<string, Source>();
    if (groups) {
      // The segmented catalog can include active posts without a direct
      // citation. Validate them like citations, but never surface them on
      // their own. Only an explicitly grouped copy of a cited notice qualifies.
      for (const version of postIds.get(meetingId) ?? []) {
        const [post] = evidence([{sourceVersionId:version, kind:'post',
          supports:'Another posting of this announcement.'}]);
        catalog.set(version, post);
      }
      for (const group of groups) {
        if (group.meetingId !== meetingId) continue;
        requireValid(group.meetingRevisionId === revisionId);
        requireValid(group.sourceVersionIds.some(version => cited.has(version)));
        matched.add(group);
        for (const version of group.sourceVersionIds) {
          const copy = catalog.get(version);
          requireValid(copy);
          const direct = cited.get(version);
          if (!direct) notices.push(copy);
          (direct ?? copy).crossPost = String(matched.size);
        }
      }
    }
    return { id: meetingId, revisionId, boardId: board.id, title: text(row.title),
      date: text(row.date), time: optionalText(row.time), kind: text(row.kind), status: status as Meeting['status'],
      sources: notices, items, changes, gaps: list(row.gaps).map(text) };
  });
  requireValid(referenced.size === versions.size);
  requireValid(matched.size === (groups?.length ?? 0));
  return { editionId, verified: text(data.verified), channels: areaChannels, boards, meetings };
}

export async function readPublicView(readCurrent: ReadCurrentPublicEdition, groups?: readonly PostGroup[]) {
  try {
    const result = await readCurrent();
    if (result.status === 'available') {
      fields(result, 'status edition');
      return { status: 'available' as const, edition: mapVerifiedEdition(result.edition, groups) };
    }
    fields(result, 'status');
    requireValid(['missing', 'withdrawn', 'unavailable'].includes(result.status));
    return { status: result.status };
  } catch {
    return { status: 'unavailable' as const };
  }
}

// Local Fetch handler for a dedicated public read surface. No writes, routing
// fallback, credentials, D1 access, user-selected snapshots or private API.
export async function publicEditionResponse(request: Request, readCurrent: ReadCurrentPublicEdition) {
  const url = new URL(request.url);
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (url.pathname !== '/public/edition.json' || url.search) return new Response(null, { status: 404, headers });
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
  const view = await readPublicView(readCurrent);
  return Response.json(view, { status: view.status === 'unavailable' ? 503 : 200, headers });
}
