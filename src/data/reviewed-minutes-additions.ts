import type { MunicodeAgenda } from '../types/municode-agenda';

interface MeetingIdentity {
  municipality: 'Alpine, Wyoming';
  body: 'Town Council';
  date: string;
  agendaUrl: string;
}

interface MinutesEvidence {
  url: string;
  sha256: string;
  pageCount: number;
  captionPage: number;
  additionPages: number[];
  review: {
    status: 'reviewed';
    runId: string;
    reviewer: string;
    scope: 'caption-and-addition-only';
  };
}

export interface ReviewedMinutesAddition {
  id: string;
  sectionNumber: number;
  letter: string;
  caption: string;
  meeting: MeetingIdentity;
  evidence: MinutesEvidence;
}

export type MinutesAdditionsResult =
  | { status: 'accepted'; additions: ReviewedMinutesAddition[] }
  | { status: 'unavailable'; reason: string };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 2000;
}

function calendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function agendaIdentity(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'meetings.municode.com'
      || url.port || url.username || url.password || url.hash
      || url.pathname !== '/adaHtmlDocument/index') return null;
    const identity = new Map<string, string>();
    for (const [name, content] of url.searchParams) {
      const key = name.toLowerCase();
      if (!['cc', 'me', 'ip'].includes(key) || identity.has(key)) return null;
      identity.set(key, content);
    }
    const cc = identity.get('cc');
    const me = identity.get('me');
    if (cc !== 'ALPINEWY' || !me || !/^[a-f0-9]{32}$/.test(me)
      || (identity.has('ip') && identity.get('ip')?.toLowerCase() !== 'true')) return null;
    return `${cc}:${me}`;
  } catch {
    return null;
  }
}

function officialMinutesUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'www.alpinewy.gov'
      && !url.port && !url.username && !url.password && !url.search && !url.hash
      && /^\/media\/\d+$/.test(url.pathname);
  } catch {
    return false;
  }
}

function validPage(value: unknown, count: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= count;
}

/** Validate the complete reviewed record before accepting any additions. */
export function reviewedMinutesAdditions(input: unknown, agenda: MunicodeAgenda): MinutesAdditionsResult {
  const unavailable = (reason: string): MinutesAdditionsResult => ({ status: 'unavailable', reason });
  if (!record(input) || input.schemaVersion !== 1 || !record(input.meeting)
    || !Array.isArray(input.additions)) return unavailable('Malformed minutes additions record.');
  const meeting = input.meeting;
  const agendaKey = agendaIdentity(agenda.sourceUrl);
  if (!agendaKey || agendaIdentity(meeting.agendaUrl) !== agendaKey
    || meeting.municipality !== 'Alpine, Wyoming' || meeting.body !== 'Town Council'
    || !calendarDate(meeting.date) || meeting.date !== agenda.meetingDate) {
    return unavailable('Minutes additions do not match this municipality, body and meeting.');
  }
  const identity: MeetingIdentity = {
    municipality: meeting.municipality,
    body: meeting.body,
    date: meeting.date,
    agendaUrl: meeting.agendaUrl as string,
  };
  const originalSlots = new Set(agenda.sections.flatMap((section) =>
    section.items.map((item) => `${section.number}:${item.letter.toLowerCase()}`)));
  const additions = new Map<string, ReviewedMinutesAddition>();
  for (const item of input.additions) {
    if (!record(item) || typeof item.sectionNumber !== 'number' || !Number.isInteger(item.sectionNumber)
      || !agenda.sections.some((section) => section.number === item.sectionNumber)
      || typeof item.letter !== 'string' || !/^[a-z]$/.test(item.letter)
      || !text(item.caption) || !record(item.evidence)) return unavailable('Malformed minutes addition.');
    if (originalSlots.has(`${item.sectionNumber}:${item.letter}`)) {
      return unavailable('A minutes addition conflicts with a posted agenda item.');
    }
    const source = item.evidence;
    const pageCount = source.pageCount;
    if (!officialMinutesUrl(source.url) || typeof source.sha256 !== 'string'
      || !/^[a-f0-9]{64}$/.test(source.sha256) || typeof pageCount !== 'number'
      || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 10000
      || !validPage(source.captionPage, pageCount) || !Array.isArray(source.additionPages)
      || source.additionPages.length === 0 || !source.additionPages.every((page) => validPage(page, pageCount))
      || new Set(source.additionPages).size !== source.additionPages.length
      || !record(source.review) || source.review.status !== 'reviewed'
      || !text(source.review.runId) || !text(source.review.reviewer)
      || source.review.scope !== 'caption-and-addition-only') {
      return unavailable('Minutes source or scoped source review is unavailable.');
    }
    const addition: ReviewedMinutesAddition = {
      id: `minutes-${agendaKey.replace(':', '-')}-${identity.date}-s${item.sectionNumber}-${item.letter}`,
      sectionNumber: item.sectionNumber,
      letter: item.letter,
      caption: item.caption,
      meeting: identity,
      evidence: {
        url: source.url,
        sha256: source.sha256,
        pageCount,
        captionPage: source.captionPage,
        additionPages: [...source.additionPages].sort((a, b) => a - b),
        review: {
          status: 'reviewed',
          runId: source.review.runId,
          reviewer: source.review.reviewer,
          scope: 'caption-and-addition-only',
        },
      },
    };
    const previous = additions.get(addition.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(addition)) {
      return unavailable('Conflicting minutes additions share the same agenda slot.');
    }
    additions.set(addition.id, addition);
  }
  return { status: 'accepted', additions: [...additions.values()] };
}
