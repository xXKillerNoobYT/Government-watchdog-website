// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderMeetingReader } from '../src/ui/public-meeting-reader';
import { type Board, type Edition, type Meeting, type Source } from '../src/ui/public-edition';
import { sourceList } from '../src/ui/public-sources';

const posting: Source = {
  platform: 'Website', issuer: 'Example planning board', supports: 'Meeting time', posted: '2026-03-02',
  location: { kind: 'post', href: 'https://town.example/notice' },
};
const packet: Source = {
  ...posting, platform: 'Packet', version: 'Revision 2', supports: 'Item 8.b',
  location: { kind: 'page', href: 'https://town.example/packet.pdf#page=1', page: 43 },
};
const recording: Source = {
  ...posting, platform: 'Recording', supports: 'Vote',
  location: { kind: 'recording', href: 'https://www.youtube.com/watch?v=example', seconds: 95 },
};
const board: Board = {
  id: 'planning', area: 'alpine', name: 'Planning board', coverage: '2014–2026',
  formerNames: ['Planning committee'], gaps: ['2016 minutes missing'],
  channels: [
    { platform: 'Website', label: 'Town', period: 'Since 2017', current: true, href: 'https://town.example/' },
    { platform: 'X', label: 'Prior account', period: '2015–2017', current: false, href: 'https://x.example/town' },
  ],
};
const meeting: Meeting = {
  id: 'm1', boardId: board.id, title: 'Trail extension hearing', kind: 'Special meeting',
  date: '2014-05-01', status: 'Held', time: '6 pm', sources: [posting], changes: [], gaps: [],
  items: [{ id: 'a', label: '8.b', title: 'River trail', matterId: 'trail', evidence: [packet] }],
};
const edition: Edition = {
  verified: '2026-03-08', boards: [board, { ...board, id: 'council', name: 'Town council' }],
  meetings: [
    { ...meeting, id: 'm2', boardId: 'council', title: 'Council session', date: '2026-03-08',
      items: [{ ...meeting.items[0], title: 'Trail appropriation', label: '2', outcome: { text: 'Adopted', evidence: [recording] } }] },
    { ...meeting, id: 'm3', title: 'Evening session', status: 'Cancelled',
      changes: [{ date: '2014-04-30', text: 'Session cancelled', sources: [posting] }],
      items: [{ ...meeting.items[0], matterId: 'other', title: 'Unrelated trail' }] },
    meeting,
  ],
};
let root: HTMLElement;
beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
});
afterEach(() => {
  root.remove();
  vi.restoreAllMocks();
});
function visit(hash: string, data: Edition | null = edition) {
  renderMeetingReader(root, hash, data);
}
function follow(label: string) {
  const a = [...root.querySelectorAll('a')].find(a => a.textContent === label)!;
  visit(a.hash);
}

describe('Public meeting reader', () => {
  it.each(['simple', 'kanban'])('follows the exact public sources across bodies and years in %s', view => {
    visit('#/meetings/' + view);
    follow('Alpine, Wyoming');
    follow('Planning board');
    expect(root.textContent).toContain('Former official channels');
    expect(root.textContent).toContain('2016 minutes missing');
    expect(root.querySelectorAll('.wd-lane')).toHaveLength(view === 'simple' ? 0 : 2);
    follow('Trail extension hearing');
    follow('River trail');
    expect(document.activeElement).toBe(root.querySelector('h1'));
    expect(root.querySelector('a[href="https://town.example/packet.pdf#page=43"]')).toBeTruthy();
    expect(root.textContent).toContain('Revision 2');
    expect(root.textContent).toContain('No outcome verified');
    expect(root.textContent).not.toContain('Unrelated trail');
    expect(root.querySelectorAll('ol li.wd-story')).toHaveLength(2);
    follow('2 · Trail appropriation');
    expect(root.textContent).toContain('Adopted');
    expect(root.querySelector('a[href="https://www.youtube.com/watch?v=example&t=95s"]')).toBeTruthy();
    follow(view === 'simple' ? 'Kanban' : 'Simple');
    expect(root.querySelector('h1')?.textContent).toBe('Trail appropriation');
  });

  it('keeps every verified posting on a standalone announcement', () => {
    const sources = ['Website', 'Facebook', 'Instagram', 'X', 'YouTube'].map((platform, i): Source => ({
      ...posting, platform, location: { kind: 'post', href: 'https://town.example/' + i },
    }));
    visit('#/meetings/simple/alpine/planning/m1', { ...edition, meetings: [
      { ...meeting, status: 'Announced', items: [], sources },
    ] });
    expect(root.querySelectorAll('.wd-sources a')).toHaveLength(5);
    expect(root.textContent).toContain('Agenda not yet located');
    expect(root.textContent).not.toContain('Held');
  });

  it('separates a same-day cancellation and its cited change', () => {
    visit('#/meetings/simple/alpine/planning/m3');
    expect(root.textContent).toContain('Session cancelled');
    expect(root.textContent).toContain('Notice history');
    expect(root.querySelectorAll('.wd-sources a')).toHaveLength(2);
  });

  it.each(['sandy/planning/m1/a','alpine/planning/m2/a','alpine/planning/m1/b','%zz','constructor','alpine/planning/m1/a/stale'])(
    'does not fall back to a different record for %s', path => {
      visit('#/meetings/simple/' + path);
      expect(root.textContent).toContain('Record unavailable');
      expect(root.querySelector('.wd-sources')).toBeNull();
    });

  it('drops prior details when the record is withdrawn', () => {
    const path = '#/meetings/simple/alpine/planning/m1/a';
    visit(path);
    expect(root.textContent).toContain('River trail');
    visit(path, { ...edition, meetings: [] });
    expect(root.textContent).not.toContain('River trail');
    expect(root.querySelector('.wd-sources')).toBeNull();
  });

  it('does not turn bad locators, unavailable links or supplied markup into active content', () => {
    root.append(sourceList([
      { ...posting, issuer: '<b>no</b>', location: { kind: 'post', href: 'javascript:void(0)' } },
      { ...posting, location: { kind: 'page', href: 'https://town.example/', page: 0 } },
      { ...posting, location: { kind: 'unavailable', archive: 'https://archive.example/copy' } },
    ]));
    expect(root.querySelectorAll('a')).toHaveLength(1);
    expect(root.querySelector('a')?.textContent).toBe('Public archive');
    expect(root.querySelector('b')).toBeNull();
  });

  it('navigates the actual anonymous entry with no data requests and returns to the landing page', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    root.id = 'app';
    await import('../src/public-main');
    const click = async (label: string) => {
      const link = [...root.querySelectorAll('a')].find(a => a.textContent === label)!;
      const done = new Promise<void>(resolve => window.addEventListener('hashchange', () => resolve(), { once: true }));
      link.click();
      await done;
    };
    await click('Browse meetings');
    expect(root.textContent).toContain('Sandy City, Utah');
    await click('Anchorage, Alaska');
    expect(root.textContent).toContain('directory for this area is unavailable');
    await click('Government Watchdog');
    expect(root.querySelector('[data-test="public-honest-gap"]')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});
