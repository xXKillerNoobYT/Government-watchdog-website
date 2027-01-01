import { areas, anchor, el, link, type Area, type Appearance, type Board, type Edition,
  type Meeting, type Selection, type View } from './public-edition';
import { renderDiscovery } from './public-discovery';
import { sourceList } from './public-sources';
import './public-reader.css';

function unique<T extends { id: string }>(rows: readonly T[], id: string) {
  const matches = rows.filter(row => row.id === id);
  return matches.length === 1 ? matches[0] : undefined;
}

function resolve(hash: string, edition: Edition | null): Selection | null {
  let parts: string[];
  try {
    parts = hash.split('/').slice(2).map(decodeURIComponent);
  } catch {
    return null;
  }
  if (parts.some(part => !part) || parts.length > 5) return null;
  const [view = 'simple', town, body, dateId, appearance] = parts;
  if (view !== 'simple' && view !== 'kanban') return null;
  if (!town) return { view };
  if (!Object.hasOwn(areas, town)) return null;
  const area = town as Area;
  if (!body) return { view, area };
  if (!edition) return null;
  const board = unique(edition.boards, body);
  if (!board || board.area !== area) return null;
  if (!dateId) return { view, area, board };
  const meeting = unique(edition.meetings, dateId);
  if (!meeting || meeting.boardId !== board.id) return null;
  if (!appearance) return { view, area, board, meeting };
  const item = unique(meeting.items, appearance);
  return item ? { view, area, board, meeting, item } : null;
}

function navigation({ view, area, board, meeting, item }: Selection): HTMLElement {
  const bar = el('header');
  const nav = el('nav');
  nav.setAttribute('aria-label', 'Meeting navigation');
  nav.append(anchor('Government Watchdog', '#app'), anchor('All towns', link(view)));
  if (area) nav.append(anchor(areas[area], link(view, area)));
  if (board) nav.append(anchor(board.name, link(view, area, board.id)));
  if (meeting && item) nav.append(anchor(meeting.date, link(view, area, board?.id, meeting.id)));
  const modes = el('nav');
  modes.setAttribute('aria-label', 'Display');
  for (const mode of ['simple', 'kanban'] as const) {
    const a = anchor(mode === 'simple' ? 'Simple' : 'Kanban', link(mode, area, board?.id, meeting?.id, item?.id));
    if (mode === view) a.setAttribute('aria-current', 'page');
    modes.append(a);
  }
  bar.append(nav, modes);
  return bar;
}

function action(item: Appearance): HTMLElement {
  const section = el('section', undefined, 'wd-outcome');
  if (!item.outcome?.evidence.length) {
    section.append(el('p', 'No outcome verified. An agenda listing does not establish a decision.', 'wd-gap'));
  } else {
    section.append(el('h2', 'Recorded action'), el('p', item.outcome.text), sourceList(item.outcome.evidence));
  }
  return section;
}

function meetingPage(main: HTMLElement, view: View, board: Board, meeting: Meeting) {
  main.append(el('p', [meeting.kind, meeting.status, meeting.date, meeting.time].filter(Boolean).join(' · '), 'wd-kicker'),
    el('h1', meeting.title), sourceList(meeting.sources));
  for (const gap of meeting.gaps) main.append(el('p', gap, 'wd-gap'));
  if (meeting.changes.length) main.append(el('h2', 'Notice history'));
  for (const change of meeting.changes) {
    const section = el('article', undefined, 'wd-story');
    section.append(el('strong', change.date), el('p', change.text), sourceList(change.sources));
    main.append(section);
  }
  main.append(el('h2', 'Agenda'));
  if (!meeting.items.length) {
    if (meeting.status === 'Announced') {
      if (!meeting.gaps.includes('Agenda not yet located')) main.append(el('p', 'Agenda not yet located', 'wd-gap'));
    } else if (meeting.status !== 'Cancelled') {
      main.append(el('p', 'No reviewed agenda items available.', 'wd-gap'));
    }
    return;
  }
  const entries = el('div', undefined, view === 'kanban' ? 'wd-grid' : 'wd-rows');
  for (const item of meeting.items) {
    const story = el('article', undefined, 'wd-story');
    const title = el('h3');
    title.append(anchor(item.title, link(view, board.area, board.id, meeting.id, item.id)));
    story.append(el('p', item.label, 'wd-kicker'), title);
    if (item.summary) story.append(el('p', item.summary));
    entries.append(story);
  }
  main.append(entries);
}

function history(edition: Edition, view: View, current: Appearance) {
  const section = el('section');
  section.append(el('h2', 'Matter history'));
  if (!current.matterId) {
    section.append(el('p', 'No link to another appearance has been verified.', 'wd-gap'));
    return section;
  }
  const list = el('ol', undefined, view === 'kanban' ? 'wd-grid' : 'wd-rows');
  const meetings = [...edition.meetings].sort((a, b) => a.date.localeCompare(b.date));
  for (const meeting of meetings) {
    const board = unique(edition.boards, meeting.boardId);
    if (!board) continue;
    for (const entry of meeting.items) {
      if (entry.matterId !== current.matterId) continue;
      const row = el('li', undefined, 'wd-story');
      const label = entry.label + ' · ' + entry.title;
      row.append(el('p', [meeting.date, meeting.time, board.name, areas[board.area]].filter(Boolean).join(' · '), 'wd-kicker'),
        entry === current ? el('strong', label + ' (current item)') :
          anchor(label, link(view, board.area, board.id, meeting.id, entry.id)),
        sourceList(entry.evidence));
      if (entry.outcome?.evidence.length) row.append(action(entry));
      list.append(row);
    }
  }
  section.append(list);
  return section;
}

export function renderMeetingReader(root: HTMLElement, hash: string, edition: Edition | null): void {
  const result = resolve(hash, edition);
  const main = el('main');
  const selection: Selection = result ?? { view: 'simple' };
  const { board, meeting, item, view } = selection;
  root.className = 'wd-reader';
  document.documentElement.setAttribute('data-theme', 'light');
  if (edition) main.append(el('p', 'Last verified · ' + edition.verified, 'wd-stamp'));
  if (!result) {
    main.append(el('h1', 'Record unavailable'), el('p', 'This address does not match the current public edition.'),
      anchor('Browse all towns', link(view)));
  } else if (edition && board && meeting && item) {
    main.append(el('p', meeting.date + ' · ' + meeting.status + ' · ' + item.label, 'wd-kicker'),
      el('h1', item.title), anchor(meeting.title, link(view, board.area, board.id, meeting.id)));
    if (item.summary) main.append(el('p', item.summary, 'wd-lead'));
    main.append(sourceList(item.evidence), action(item), history(edition, view, item));
  } else if (board && meeting) {
    meetingPage(main, view, board, meeting);
  } else {
    renderDiscovery(main, edition, selection);
  }
  root.replaceChildren(navigation(selection), main);
  const title = main.querySelector('h1');
  if (title) {
    document.title = title.textContent + ' | Government Watchdog';
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }
}
