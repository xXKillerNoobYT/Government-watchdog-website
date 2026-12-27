/** Alpine agenda board from a committed Municode HTML snapshot (issue #295). */
import parsedAgenda from '../fixtures/municode/alpine-town-council-2026-10-06.parsed.json';
import minutesRecord from '../fixtures/municode/alpine-town-council-2026-10-06.minutes-additions.json';
import { reviewedMinutesAdditions } from '../data/reviewed-minutes-additions';
import type { ReviewedMinutesAddition } from '../data/reviewed-minutes-additions';
import type { MunicodeAgenda } from '../types/municode-agenda';
import { safeExternalHref } from '../data/web-safe';
import { kanbanBoard } from './kanban';
import { mapMunicodeAgendaToKanbanLanes } from './map-municode-agenda-kanban';
import {
  SOURCE_SNAPSHOT_BINDING,
  SOURCE_SNAPSHOT_INFORMATION_CLASS,
} from './source-snapshot';
import { GW_TOKENS } from './tokens';

export const MUNICODE_SNAPSHOT_PAGE_NOTICE =
  'SOURCE SNAPSHOT — parser-extracted official agenda items; not reviewed (class SS)';

export interface AlpineAgendaMunicodeOptions {
  access?: string;
  source?: string;
  minutesAdditions?: unknown;
}

const STYLE = `${GW_TOKENS}
.gw-alpine-agenda{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--gw-space-4);max-width:1200px;margin:0 auto;padding:var(--gw-space-5) var(--gw-space-4);color:var(--gw-text);font-family:var(--gw-font)}
.gw-alpine-agenda-banner{margin:0;border:var(--gw-border-w) solid var(--gw-tone-caution-line);border-radius:var(--gw-radius-sm);background:var(--gw-tone-caution-well);color:var(--gw-caution-text);padding:var(--gw-space-2) var(--gw-space-3);font:700 var(--gw-text-badge)/1.4 var(--gw-font-mono)}
.gw-alpine-agenda-head{display:grid;gap:var(--gw-space-2)}
.gw-alpine-agenda-head h1,.gw-alpine-agenda-head p{margin:0}
.gw-alpine-agenda-head p{max-width:68ch;color:var(--gw-text-secondary)}
.gw-alpine-agenda-gate{max-width:52rem;margin:var(--gw-space-6) auto;padding:var(--gw-space-6);border:var(--gw-border-w) solid var(--gw-border);border-radius:var(--gw-radius-lg);color:var(--gw-text);font-family:var(--gw-font)}
.gw-alpine-agenda-meta{font-size:var(--gw-text-sm);color:var(--gw-text-secondary)}
`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([key, value]) => {
    if (key === 'href' && safeExternalHref(value) === null) {
      node.setAttribute('data-href-refused', 'unsafe-scheme');
      return;
    }
    node.setAttribute(key, value);
  });
  children.forEach((child) => node.append(typeof child === 'string' ? document.createTextNode(child) : child));
  return node;
}

function ensureStyle(): void {
  if (document.getElementById('gw-alpine-agenda-style')) return;
  document.head.append(el('style', { id: 'gw-alpine-agenda-style' }, [STYLE]));
}

function minutesSourceAction(addition: ReviewedMinutesAddition, page: number, label: string): HTMLElement {
  return el('a', {
    class: 'gw-kanban-open',
    'data-test': 'kanban-card-minutes-source',
    href: `${addition.evidence.url}#page=${page}`,
    target: '_blank',
    rel: 'noopener noreferrer',
  }, [label]);
}

function buildLanes(input: unknown) {
  const agenda = parsedAgenda as MunicodeAgenda;
  const lanes = mapMunicodeAgendaToKanbanLanes(agenda);
  const result = reviewedMinutesAdditions(input, agenda);
  const additions = result.status === 'accepted' ? result.additions : [];
  const hearing = lanes.find((lane) => lane.id === 'hearing')!;
  for (const addition of additions) {
    hearing.cards.push({
      id: addition.id,
      title: addition.caption,
      level: 'town',
      board: `${addition.meeting.municipality} ${addition.meeting.body}`,
      area: `${addition.sectionNumber}(${addition.letter})`,
      when: addition.meeting.date,
      flags: ['Added at meeting', 'Official minutes: caption and addition source-reviewed only'],
      actions: [
        minutesSourceAction(addition, addition.evidence.captionPage, `Official minutes, page ${addition.evidence.captionPage}`),
        ...addition.evidence.additionPages.map((page) =>
          minutesSourceAction(addition, page, `Addition record, page ${page}`)),
      ],
    });
  }
  return { agenda, lanes, additions, result };
}

export function renderAlpineAgendaMunicode(
  root: HTMLElement,
  options: AlpineAgendaMunicodeOptions = {},
): void {
  ensureStyle();
  root.replaceChildren();

  if (options.access !== 'reviewer_internal' || options.source !== 'municode') {
    root.className = 'gw-alpine-agenda-gate';
    root.append(el('section', { 'data-test': 'alpine-agenda-kanban-unavailable' }, [
      el('h1', {}, ['Alpine agenda snapshot unavailable']),
      el('p', {}, ['Reviewer-internal access and `?source=municode` are required.']),
    ]));
    return;
  }

  const { agenda, lanes, additions, result } = buildLanes(
    options.minutesAdditions === undefined ? minutesRecord : options.minutesAdditions,
  );
  const mixed = additions.length > 0;
  root.className = 'gw-alpine-agenda';
  const page = el('section', {
    'data-test': 'alpine-agenda-kanban-page',
    'data-origin': mixed ? 'agenda-and-minutes' : 'municode-snapshot',
    'data-binding': mixed ? 'source_snapshot_and_reviewed_minutes_additions' : SOURCE_SNAPSHOT_BINDING,
    'data-information-class': mixed ? 'mixed-source' : SOURCE_SNAPSHOT_INFORMATION_CLASS,
  });

  const metaParts = [
    agenda.meetingTitle,
    agenda.meetingDate ?? 'Date not parseable from capture',
    agenda.location ?? 'Location missing from capture',
  ];

  page.append(
    el('p', {
      class: 'gw-alpine-agenda-banner',
      role: 'status',
      'data-test': 'alpine-agenda-municode-banner',
    }, [mixed
      ? `${MUNICODE_SNAPSHOT_PAGE_NOTICE}. Added-at-meeting cards are separately source-reviewed from official minutes for caption and addition only; not a live or publication-approved projection.`
      : MUNICODE_SNAPSHOT_PAGE_NOTICE]),
    el('header', { class: 'gw-alpine-agenda-head' }, [
      el('h1', {}, ['Alpine agenda lifecycle']),
      el('p', {}, [
        'Posted → Packet → Hearing → Voted. Posted and packet cards retain the unreviewed Municode agenda snapshot. Separately labeled additions use source-reviewed official minutes. No vote or outcome is inferred; the voted stage stays empty.',
      ]),
      el('p', { class: 'gw-alpine-agenda-meta', 'data-test': 'alpine-agenda-municode-meta' }, [metaParts.join(' · ')]),
    ]),
  );

  if (agenda.gaps.length) {
    page.append(el('p', {
      class: 'gw-alpine-agenda-meta',
      'data-test': 'alpine-agenda-municode-gaps',
    }, [agenda.gaps.join(' ')]));
  }

  if (result.status === 'unavailable') {
    page.append(el('p', {
      role: 'status',
      'data-test': 'alpine-agenda-minutes-gap',
    }, [`Minutes additions unavailable. ${result.reason} The posted agenda is unchanged.`]));
  }

  const additionsById = new Map(additions.map((addition) => [addition.id, addition]));
  const board = kanbanBoard(lanes, 'Alpine agenda lifecycle');
  board.querySelectorAll('[data-test="kanban-card"]')
    .forEach((card) => {
      const addition = additionsById.get(card.getAttribute('data-card-id') ?? '');
      if (addition) {
        card.setAttribute('data-origin', 'official-minutes-addition');
        card.setAttribute('data-binding', 'reviewed_minutes_addition');
        card.setAttribute('data-information-class', 'source-reviewed-minutes');
        card.setAttribute('data-source-url', addition.evidence.url);
        card.setAttribute('data-source-sha256', addition.evidence.sha256);
        card.setAttribute('data-caption-page', String(addition.evidence.captionPage));
        card.setAttribute('data-addition-pages', addition.evidence.additionPages.join(','));
        card.setAttribute('data-review-run', addition.evidence.review.runId);
        card.setAttribute('data-reviewer', addition.evidence.review.reviewer);
        card.setAttribute('data-review-scope', addition.evidence.review.scope);
        return;
      }
      card.setAttribute('data-origin', 'municode-snapshot');
      card.setAttribute('data-binding', SOURCE_SNAPSHOT_BINDING);
      card.setAttribute('data-information-class', SOURCE_SNAPSHOT_INFORMATION_CLASS);
    });
  page.append(board);
  root.append(page);
}
