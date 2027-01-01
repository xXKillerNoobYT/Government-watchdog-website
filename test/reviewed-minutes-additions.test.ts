import { describe, expect, it } from 'vitest';
import { reviewedMinutesAdditions } from '../src/data/reviewed-minutes-additions';
import agenda from '../src/fixtures/municode/alpine-town-council-2026-10-06.parsed.json';
import record from '../src/fixtures/municode/alpine-town-council-2026-10-06.minutes-additions.json';

const copy = () => JSON.parse(JSON.stringify(record)) as typeof record;

function expectRejected(input: unknown) {
  const valid = reviewedMinutesAdditions(record, agenda);
  expect(valid.status === 'accepted' && valid.additions[0]?.id).toBe('minutes-ALPINEWY-1bf1656cb32b4ee58f6a3e7d8a496a7f-2026-10-06-s10-d');
  expect(reviewedMinutesAdditions(input, agenda)).toEqual({
    status: 'unavailable', reason: expect.any(String),
  });
}

describe('reviewed minutes additions boundary', () => {
  it('binds the addition to its meeting and scoped document review', () => {
    const result = reviewedMinutesAdditions(record, agenda);
    expect(result.status).toBe('accepted');
    if (result.status !== 'accepted') throw new Error(result.reason);
    expect(result.additions).toHaveLength(1);
    expect(result.additions[0]).toMatchObject({
      id: 'minutes-ALPINEWY-1bf1656cb32b4ee58f6a3e7d8a496a7f-2026-10-06-s10-d', sectionNumber: 10, letter: 'd',
      meeting: { municipality: 'Alpine, Wyoming', body: 'Town Council', date: '2026-10-06' },
      evidence: {
        url: 'https://www.alpinewy.gov/media/13616',
        sha256: '33f8d8be83e336d0f23d2d6278de2417768ecd2fd608925d61574928b8aa4730',
        captionPage: 5, additionPages: [1, 2],
        review: { runId: 'GWD-303-MINUTES-01', scope: 'caption-and-addition-only' },
      },
    });
  });

  it('canonicalizes agenda query order without using title or clock as identity', () => {
    const input = copy();
    input.meeting.agendaUrl = 'https://meetings.municode.com/adaHtmlDocument/index?ip=True&me=1bf1656cb32b4ee58f6a3e7d8a496a7f&cc=ALPINEWY';
    const result = reviewedMinutesAdditions(input, { ...agenda, meetingTitle: 'Updated display title', meetingTime: null });
    expect(result.status === 'accepted' && result.additions[0]?.id).toBe('minutes-ALPINEWY-1bf1656cb32b4ee58f6a3e7d8a496a7f-2026-10-06-s10-d');
  });

  it('keeps same-date and same-slot meetings distinct by canonical Municode identity', () => {
    const first = reviewedMinutesAdditions(record, agenda);
    const other = copy();
    other.meeting.agendaUrl = other.meeting.agendaUrl.replace('1bf1656cb32b4ee58f6a3e7d8a496a7f', '00000000000000000000000000000001');
    const second = reviewedMinutesAdditions(other, { ...agenda, sourceUrl: other.meeting.agendaUrl });
    expect(first.status === 'accepted' && first.additions[0]?.id).toBe('minutes-ALPINEWY-1bf1656cb32b4ee58f6a3e7d8a496a7f-2026-10-06-s10-d');
    expect(second.status === 'accepted' && second.additions[0]?.id).toBe('minutes-ALPINEWY-00000000000000000000000000000001-2026-10-06-s10-d');
  });

  it('deduplicates identical replay and rejects contradictory same-slot records in either order', () => {
    const input = copy();
    input.additions.push(structuredClone(input.additions[0]));
    const result = reviewedMinutesAdditions(input, agenda);
    expect(result.status === 'accepted' && result.additions.map((item) => item.id)).toEqual(['minutes-ALPINEWY-1bf1656cb32b4ee58f6a3e7d8a496a7f-2026-10-06-s10-d']);
    input.additions[1].caption = 'A contradictory caption';
    expectRejected(input);
    input.additions.reverse();
    expectRejected(input);
  });

  it.each(['municipality', 'body', 'date'] as const)('rejects a mismatched meeting %s', (field) => {
    const input = copy();
    input.meeting[field] = field === 'date' ? '2026-10-20' : 'Another body';
    expectRejected(input);
  });

  it.each(['2026-02-30', '2026-13-06', '2026-10-6'])('rejects malformed calendar date %s', (date) => {
    const input = copy();
    input.meeting.date = date;
    expectRejected(input);
  });

  it.each([
    '?cc=ALPINEWY&me=00000000000000000000000000000000',
    '?cc=OTHER&me=1bf1656cb32b4ee58f6a3e7d8a496a7f',
    '?cc=ALPINEWY&cc=ALPINEWY&me=1bf1656cb32b4ee58f6a3e7d8a496a7f',
    '?cc=ALPINEWY&ME=1bf1656cb32b4ee58f6a3e7d8a496a7f&me=1bf1656cb32b4ee58f6a3e7d8a496a7f',
    '?cc=ALPINEWY',
  ])('rejects ambiguous or mismatched agenda identity %s', (query) => {
    const input = copy();
    input.meeting.agendaUrl = `https://meetings.municode.com/adaHtmlDocument/index${query}`;
    expectRejected(input);
  });

  it.each([
    'javascript:alert(1)', 'http://www.alpinewy.gov/media/13616',
    'https://www.alpinewy.gov.evil.example/media/13616',
    'https://www.alpinewy.gov@evil.example/media/13616',
    'https://user:password@www.alpinewy.gov/media/13616',
    'https://www.alpinewy.gov/media/13616?redirect=evil',
    'https://www.alpinewy.gov/media/13616#page=6',
  ])('rejects unsafe or unofficial source %s', (url) => {
    const input = copy(); input.additions[0].evidence.url = url; expectRejected(input);
  });

  it.each([
    null, {}, { ...record, additions: null }, { ...record, schemaVersion: 2 },
    { ...record, additions: [null] }, { ...record, additions: [record.additions[0], {}] },
  ])('rejects the entire malformed batch %j', (input) => expectRejected(input));

  it.each([
    (input: typeof record) => { input.additions[0].letter = 'a'; },
    (input: typeof record) => { input.additions[0].letter = 'D'; },
    (input: typeof record) => { input.additions[0].sectionNumber = 999; },
    (input: typeof record) => { input.additions[0].caption = ' '; },
    (input: typeof record) => { input.additions[0].evidence.sha256 = 'unverified'; },
    (input: typeof record) => { input.additions[0].evidence.captionPage = 14; },
    (input: typeof record) => { input.additions[0].evidence.additionPages = []; },
    (input: typeof record) => { input.additions[0].evidence.additionPages = [1, 1]; },
    (input: typeof record) => { input.additions[0].evidence.review.status = 'unreviewed'; },
    (input: typeof record) => { input.additions[0].evidence.review.runId = ''; },
    (input: typeof record) => { input.additions[0].evidence.review.reviewer = ''; },
    (input: typeof record) => { input.additions[0].evidence.review.scope = 'fully-approved'; },
  ])('rejects an invalid slot or incomplete scoped review %#', (mutate) => {
    const input = copy(); mutate(input); expectRejected(input);
  });
});
