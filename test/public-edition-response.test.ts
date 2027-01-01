// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { publicEditionResponse, readPublicView } from '../server/public-edition';
import { renderMeetingReader } from '../src/ui/public-meeting-reader';

const origin = 'https://reader.example.invalid';
const page = '/public/edition.json';
function sample(area = 'alpine') {
  const href = 'https://example.invalid/packet.pdf';
  const citation = { sourceVersionId: 'pdf-v2', kind: 'page', page: 7, supports: 'Agenda' };
  const post = { sourceVersionId: 'notice', kind: 'post', supports: 'Notice' };
  const item = { id: 'a', revisionId: 'rev-a', label: '1', title: 'Greenway hearing',
    evidence: [citation], matterId: 'greenway' };
  return {
    schemaVersion: 3, editionId: 'ed-a', verified: '2027-01-01T01:00:00Z',
    areas: [{ id: area, name: 'Synthetic area', channels: [] }],
    boards: [{ id: 'board', name: 'Public works', areaId: area, channels: [
      { id: 'news', current: false, period: '2015', platform: 'Website', label: 'News', href: origin },
    ] }],
    matters: [{ id: 'greenway', areaId: area, title: 'Greenway' }],
    meetings: [{ id: 'm', revisionId: 'rev-m', boardId: 'board', title: 'Greenway public meeting',
      date: '2015-04-06', kind: 'Special', status: 'Held', sources: [post], gaps: ['Minutes unavailable'],
      changes: [{ kind: 'corrects', date: '2015-04-06', text: 'Revised packet',
        correction: { previousVersionId: 'pdf-v1', versionId: 'pdf-v2' }, evidence: [citation] }],
      items: [item, { ...item, id: 'b', revisionId: 'rev-b', title: 'Greenway funding', label: '2',
        evidence: [{ ...citation, page: 12 }] }] }],
    sourceVersions: [
      { id: 'notice', sourceId: 'post', kind: 'post', href: origin + '/notice', platform: 'Website',
        meetingId: 'm', issuer: 'Public works', channelId: 'news' },
      { id: 'pdf-v2', sourceId: 'packet', kind: 'page', href, platform: 'PDF', meetingId: 'm', issuer: 'Public works' },
    ],
  };
}
function send(edition: unknown) {
  return publicEditionResponse(new Request(origin + page), async () => ({ status: 'available', edition }));
}

describe('Public read surface with a synthetic verified-selector stub', () => {
  it.each(['alpine', 'sandy', 'anchorage'])('carries the exact %s revision and locator through both views', async area => {
    const response = await send(sample(area));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const { status, edition } = await response.json();
    expect(status).toBe('available');
    expect(edition.meetings[0]).toMatchObject({ id: 'm', revisionId: 'rev-m' });
    expect(edition.meetings[0].items[0]).toMatchObject({ id: 'a', revisionId: 'rev-a' });
    const root = document.createElement('div');
    for (const mode of ['simple', 'kanban']) {
      const base = '#/meetings/' + mode + '/' + area + '/board/m';
      renderMeetingReader(root, base, edition);
      expect(root.textContent).toContain('Correction from pdf-v1 to pdf-v2');
      expect(root.textContent).toContain('Minutes unavailable');
      renderMeetingReader(root, base + '/a', edition);
      expect(root.querySelector('a[href="https://example.invalid/packet.pdf#page=7"]')).toBeTruthy();
      expect(root.textContent).toContain('Greenway funding');
    }
  });

  it('uses an independently supplied replacement without caching a withdrawn sibling on the same PDF', async () => {
    const prior = sample();
    const replacement = sample();
    replacement.editionId = 'ed-b';
    replacement.meetings[0].items.shift();
    const root = document.createElement('div');
    const path = '#/meetings/simple/alpine/board/m/';
    renderMeetingReader(root, path + 'a', (await (await send(prior)).json()).edition);
    expect(root.textContent).toContain('Greenway hearing');
    const { edition } = await (await send(replacement)).json();
    renderMeetingReader(root, path + 'a', edition);
    expect(root.textContent).toContain('Record unavailable');
    renderMeetingReader(root, path + 'b', edition);
    expect(root.textContent).not.toContain('Greenway hearing');
    expect(root.querySelector('a[href="https://example.invalid/packet.pdf#page=12"]')).toBeTruthy();
  });

  it.each(['missing', 'withdrawn', 'unavailable'] as const)('returns %s without rows', async status => {
    const response = await publicEditionResponse(new Request(origin + page), async () => ({ status }));
    expect(response.status).toBe(status === 'unavailable' ? 503 : 200);
    expect(await response.json()).toEqual({ status });
  });

  it('does not leak a failed read or reuse a prior view', async () => {
    expect((await send(sample())).status).toBe(200);
    const result = await readPublicView(async () => { throw Error('offline details'); });
    expect(result).toEqual({ status: 'unavailable' });
  });

  it('keeps each posting distinct on an announcement before an agenda arrives', async () => {
    const data = sample();
    const meeting = data.meetings[0];
    meeting.status = 'Announced';
    meeting.items = [];
    meeting.changes = [];
    meeting.gaps = [];
    const platforms = ['Website', 'Facebook', 'Instagram', 'X', 'YouTube'];
    data.sourceVersions = platforms.map((platform, i) => ({
      ...data.sourceVersions[0], platform, id: 'notice-' + i, sourceId: 'post-' + i,
      href: origin + '/notice/' + i, channelId: undefined,
    }));
    meeting.sources = data.sourceVersions.map(source => ({
      sourceVersionId: source.id, kind: 'post', supports: 'Special meeting time',
    }));
    const { edition } = await (await send(data)).json();
    const root = document.createElement('div');
    renderMeetingReader(root, '#/meetings/simple/alpine/board/m', edition);
    expect(root.textContent).toContain('Agenda not yet located');
    expect([...root.querySelectorAll<HTMLAnchorElement>('.wd-sources a')].map(a => [a.textContent, a.href]))
      .toEqual(platforms.map((platform, i) => [platform, origin + '/notice/' + i]));
  });

  it.each([0, 95])('keeps a recording offset of %s seconds on the cited outcome', async seconds => {
    const data = sample();
    Object.assign(data.meetings[0].items[0], {
      outcome: { text: 'Referred to council', evidence: [
        { sourceVersionId: 'video', kind: 'recording', seconds, supports: 'Recommendation' },
      ] },
    });
    data.sourceVersions.push({ id: 'video', sourceId: 'recording', meetingId: 'm', kind: 'recording',
      href: origin + '/meeting.mp4', platform: 'Recording', issuer: 'Public works' });
    const { edition } = await (await send(data)).json();
    const root = document.createElement('div');
    renderMeetingReader(root, '#/meetings/kanban/alpine/board/m/a', edition);
    expect(root.querySelector('.wd-outcome a')?.getAttribute('href')).toBe(origin + '/meeting.mp4#t=' + seconds);
  });

  it.each([
    ['POST', page, 405], ['GET', '/v1/session', 404], ['GET', page + '?revision=old', 404],
  ] as const)('rejects %s %s before consulting a selection', async (method, route, code) => {
    const read = vi.fn();
    const response = await publicEditionResponse(new Request(origin + route, { method }), read);
    expect(response.status).toBe(code);
    expect(read).not.toHaveBeenCalled();
  });

  const invalid: Record<string, (value: ReturnType<typeof sample>) => void> = {
    'a private extra key': v => Object.assign(v.meetings[0].items[0], { privateNote: 'never publish' }),
    'a crossed meeting': v => { v.sourceVersions[0].meetingId = 'other'; },
    'a lost revision': v => { v.meetings[0].revisionId = ''; },
    'a repeated revision': v => { v.meetings[0].items[0].revisionId = 'rev-b'; },
    'an unbound matter': v => { v.matters.length = 0; },
    'an unsafe URL': v => { v.sourceVersions[1].href = 'data:text/plain,abc'; },
    'a forged locator': v => { v.sourceVersions[1].href += '#page=1'; },
    'a fractional page': v => { v.meetings[0].items[0].evidence[0].page = 1.1; },
    'a correction with no cited replacement': v => { v.meetings[0].changes[0].correction.versionId = 'other'; },
    'an empty citation list': v => { v.meetings[0].items[1].evidence.length = 0; },
    'an old schema': v => { v.schemaVersion = 2; },
  };
  it.each(Object.keys(invalid))('rejects the entire response for %s', async problem => {
    const edition = sample();
    invalid[problem](edition);
    const response = await send(edition);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'unavailable' });
  });
});
