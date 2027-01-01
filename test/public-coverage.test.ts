// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderMeetingReader } from '../src/ui/public-meeting-reader';
import type { Board, Edition, Meeting } from '../src/ui/public-edition';

const board: Board = {
  id: 'parks', area: 'alpine', name: 'Example parks commission',
  formerNames: [], coverage: 'Park notices', gaps: ['Minutes missing for 2013'], channels: [],
};
const oldest: Meeting = {
  id: 'old', boardId: 'parks', date: '2001-05-10', kind: 'Special meeting', status: 'Cancelled',
  title: 'Special hearing on the proposed ' + 'NorthFork'.repeat(20) + ' trail extension',
  items: [], gaps: [], changes: [],
  sources: [{ platform: 'Website', issuer: 'Example parks commission', supports: 'Cancellation',
    location: { kind: 'post', href: 'https://parks.example/cancellation' } }],
};
const edition: Edition = {
  verified: '2027-01-01',
  boards: [board, { ...board, id: 'water', name: 'Water board' },
    { ...board, id: 'roads', area: 'sandy', name: 'Roads committee' }],
  meetings: [
    { ...oldest, id: 'mid', date: '2014-07-07', title: 'Trail hearing', status: 'Held' },
    { ...oldest, id: 'other', date: '1990-04-10', boardId: 'roads', title: 'Road closure' },
    oldest,
    { ...oldest, id: 'next', date: '2027-02-02', title: 'Park expansion', status: 'Announced' },
    { ...oldest, id: 'water1', date: '1999-09-09', boardId: 'water', title: 'Water district' },
  ],
};

let root: HTMLElement;
beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
});
afterEach(() => { root.remove(); });

describe('Meeting dates in the public directory', () => {
  it('separates observed dates by town and board and keeps gaps visible', () => {
    renderMeetingReader(root, '#/meetings/simple', edition);
    const towns = root.querySelectorAll('main article');
    expect(towns[0].textContent).toContain('4 meeting records · 1999-09-09 to 2027-02-02');
    expect(towns[1].textContent).toContain('1 meeting record · 1990-04-10');
    expect(towns[2].textContent).toContain('Board directory unavailable');
    renderMeetingReader(root, '#/meetings/simple/alpine', edition);
    expect(root.textContent).toContain('Other meetings may be missing');
    expect(root.textContent).not.toContain('1990-04-10');
    const boards = root.querySelectorAll('main article');
    expect(boards[0].textContent).toContain('3 meeting records · 2001-05-10 to 2027-02-02');
    expect(boards[0].textContent).toContain('Minutes missing for 2013');
    expect(boards[1].textContent).toContain('1 meeting record · 1999-09-09');
  });

  it.each(['simple', 'kanban'])('links to the exact first and last records in %s', view => {
    const path = '#/meetings/' + view + '/alpine/parks';
    renderMeetingReader(root, path, edition);
    expect(root.textContent).toContain('Earliest listed · 2001-05-10');
    expect(root.textContent).toContain('Latest listed · 2027-02-02');
    expect(root.textContent).toContain('Other meetings may be missing');
    expect(root.textContent).toContain('Trail hearing');
    const shortcuts = [...root.querySelectorAll<HTMLAnchorElement>('.wd-bookends a')];
    expect(shortcuts.map(a => a.hash)).toEqual([path + '/old', path + '/next']);
    expect(shortcuts[0].textContent).toBe('Cancelled · ' + oldest.title);
    expect(shortcuts[1].textContent).toBe('Announced · Park expansion');
    shortcuts[0].focus();
    expect(document.activeElement).toBe(shortcuts[0]);
    renderMeetingReader(root, shortcuts[0].hash, edition);
    expect(document.activeElement?.textContent).toBe(oldest.title);
    expect(root.querySelector('.wd-sources a')?.getAttribute('href')).toBe('https://parks.example/cancellation');
    renderMeetingReader(root, shortcuts[1].hash, edition);
    expect(root.querySelector('h1')?.textContent).toBe('Park expansion');
    expect(root.textContent).toContain('Agenda not yet located');
  });

  it('keeps two sessions on the same date distinct without guessing their time order', () => {
    renderMeetingReader(root, '#/meetings/kanban/alpine/parks', {
      ...edition, meetings: [oldest, { ...oldest, id: 'second', title: 'Replacement notice', status: 'Scheduled' }],
    });
    expect(root.textContent).toContain('2 meeting records · 2001-05-10');
    expect(root.textContent).not.toContain('Earliest listed');
    expect([...root.querySelectorAll<HTMLAnchorElement>('.wd-bookends a')].map(a => a.hash))
      .toEqual(['#/meetings/kanban/alpine/parks/old', '#/meetings/kanban/alpine/parks/second']);
  });

  it('removes date links and counts when records disappear or the directory is unavailable', () => {
    const path = '#/meetings/simple/alpine/parks';
    renderMeetingReader(root, path, edition);
    expect(root.textContent).toContain('Earliest listed · 2001-05-10');
    renderMeetingReader(root, path, { ...edition, meetings: [] });
    expect(root.textContent).toContain('No reviewed meeting records are available');
    expect(root.textContent).not.toContain('2001-05-10');
    expect(root.querySelector('.wd-bookends')).toBeNull();
    renderMeetingReader(root, '#/meetings/simple', null);
    expect(root.textContent).toContain('Board directories and meeting records are unavailable');
    expect(root.querySelector('.wd-dates')).toBeNull();
  });
});
