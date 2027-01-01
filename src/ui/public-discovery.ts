import {
  anchor, areas, el, link,
  type Area, type Board, type Edition, type Meeting, type Selection, type View,
} from './public-edition';
import { external, sourceList } from './public-sources';

function areaIndex(main: HTMLElement, edition: Edition | null, view: View): void {
  main.append(el('h1', 'Find a public meeting'));
  if (!edition) {
    main.append(el('p', 'Board directories and meeting records are unavailable.', 'wd-gap'));
  }
  const grid = el('div', undefined, 'wd-grid');
  for (const area of Object.keys(areas) as Area[]) {
    const town = el('article', undefined, 'wd-story');
    const heading = el('h2');
    heading.append(anchor(areas[area], link(view, area)));
    town.append(heading);
    if (edition) {
      const count = edition.boards.filter(board => board.area === area).length;
      town.append(count
        ? el('p', count === 1 ? '1 board listed' : `${count} boards listed`)
        : el('p', 'Board directory unavailable.', 'wd-gap'));
    }
    grid.append(town);
  }
  main.append(grid);
}

function boardCoverage(parent: HTMLElement, board: Board, heading: 'h2' | 'h3'): void {
  if (board.formerNames.length) {
    parent.append(el('p', 'Formerly ' + board.formerNames.join(' · ')));
  }
  parent.append(el('p', board.coverage));
  for (const gap of board.gaps) parent.append(el('p', gap, 'wd-gap'));
  officialChannels(parent, board.channels, heading);
}

function officialChannels(parent: HTMLElement, directory: Board['channels'], heading: 'h2' | 'h3'): void {
  if (!directory.length) {
    parent.append(el('p', 'No verified official channels listed.', 'wd-gap'));
  }
  for (const current of [true, false]) {
    const channels = directory.filter(channel => channel.current === current);
    if (!channels.length) continue;
    const list = el('ul');
    for (const channel of channels) {
      const item = el('li');
      item.append(external(`${channel.platform} · ${channel.label}`, channel.href));
      if (channel.period) item.append(' · ' + channel.period);
      list.append(item);
    }
    parent.append(el(heading,
      current ? 'Current official channels' : 'Former official channels (historical)'), list);
  }
}

function notice(meeting: Meeting, area: Area, view: View): HTMLElement {
  const article = el('article', undefined, 'wd-story');
  const heading = el(view === 'kanban' ? 'h3' : 'h2');
  heading.append(anchor(meeting.title, link(view, area, meeting.boardId, meeting.id)));
  article.append(
    el('p', [meeting.status, meeting.kind].join(' · '), 'wd-kicker'),
    heading,
    el('p', [meeting.date, meeting.time].filter(Boolean).join(' · ')),
  );
  if (!meeting.items.length && !meeting.gaps.length) {
    article.append(el('p', 'No agenda items available here.', 'wd-gap'));
  }
  for (const gap of meeting.gaps) article.append(el('p', gap, 'wd-gap'));
  if (meeting.changes.length) {
    const count = meeting.changes.length;
    article.append(anchor(count === 1 ? 'View 1 change' : `View ${count} changes`,
      link(view, area, meeting.boardId, meeting.id)));
  }
  article.append(sourceList(meeting.sources));
  return article;
}

function schedule(main: HTMLElement, board: Board, meetings: readonly Meeting[], view: View): void {
  main.append(el('h1', board.name));
  boardCoverage(main, board, 'h2');
  if (!meetings.length) {
    main.append(el('p', 'No reviewed meeting records are available for this board.', 'wd-gap'));
    return;
  }
  if (view === 'simple') {
    const rows = el('div', undefined, 'wd-rows');
    for (const meeting of meetings) rows.append(notice(meeting, board.area, view));
    main.append(rows);
    return;
  }
  const lanes = el('div', undefined, 'wd-lanes');
  const statuses: Meeting['status'][] = ['Announced', 'Scheduled', 'Postponed', 'Cancelled', 'Held'];
  for (const status of statuses) {
    const matches = meetings.filter(meeting => meeting.status === status);
    if (!matches.length) continue;
    const lane = el('section', undefined, 'wd-lane');
    lane.append(el('h2', status));
    for (const meeting of matches) lane.append(notice(meeting, board.area, view));
    lanes.append(lane);
  }
  main.append(lanes);
}

export function renderDiscovery(main: HTMLElement, edition: Edition | null, selection: Selection): void {
  const { area, view } = selection;
  if (!area) return areaIndex(main, edition, view);

  const boards = edition?.boards.filter(board => board.area === area) ?? [];
  if (edition && selection.board) {
    const board = boards.find(candidate => candidate.id === selection.board?.id);
    if (!board) {
      main.append(el('h1', areas[area]), el('p', 'This board is unavailable.', 'wd-gap'));
      return;
    }
    const meetings = edition.meetings
      .filter(meeting => meeting.boardId === board.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    return schedule(main, board, meetings, view);
  }

  main.append(el('h1', areas[area]));
  if (edition) officialChannels(main, edition.channels?.[area] ?? [], 'h2');
  if (!boards.length) {
    main.append(el('p', 'The board directory for this area is unavailable.', 'wd-gap'));
    return;
  }
  const rows = el('div', undefined, 'wd-rows');
  for (const board of boards) {
    const story = el('article', undefined, 'wd-story');
    const heading = el('h2');
    heading.append(anchor(board.name, link(view, area, board.id)));
    story.append(heading);
    boardCoverage(story, board, 'h3');
    rows.append(story);
  }
  main.append(rows);
}
