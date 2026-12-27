// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import minutesRecord from '../src/fixtures/municode/alpine-town-council-2026-10-06.minutes-additions.json';
import { renderAlpineAgendaMunicode } from '../src/ui/alpine-agenda-municode';
import {
  SOURCE_SNAPSHOT_BINDING,
  SOURCE_SNAPSHOT_CARD_LABEL,
  SOURCE_SNAPSHOT_INFORMATION_CLASS,
} from '../src/ui/source-snapshot';
import { ALPINE_OCT6_2026_MUNICODE_URL } from '../src/data/municode-alpine-fixture';
import parsedAgenda from '../src/fixtures/municode/alpine-town-council-2026-10-06.parsed.json';
import type { MunicodeAgenda } from '../src/types/municode-agenda';

let root: HTMLElement;

beforeEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
  root = document.createElement('div');
  document.body.append(root);
});

describe('Alpine agenda Municode source snapshot (SS)', () => {
  it('fails closed without reviewer access and source=municode', () => {
    renderAlpineAgendaMunicode(root, { access: 'public', source: 'municode' });
    expect(root.querySelector('[data-test="alpine-agenda-kanban-unavailable"]')).not.toBeNull();
  });

  it('renders SS binding stamps and does not use the synthetic fixture banner', () => {
    renderAlpineAgendaMunicode(root, { access: 'reviewer_internal', source: 'municode' });

    const page = root.querySelector('[data-test="alpine-agenda-kanban-page"]');
    expect(page?.getAttribute('data-binding')).toBe('source_snapshot_and_reviewed_minutes_additions');
    expect(page?.getAttribute('data-information-class')).toBe('mixed-source');
    expect(root.querySelector('[data-test="alpine-agenda-kanban-banner"]')).toBeNull();

    const banner = root.querySelector('[data-test="alpine-agenda-municode-banner"]');
    expect(banner?.textContent).toContain('SOURCE SNAPSHOT');
    expect(banner?.textContent).not.toContain('SYNTHETIC DESIGN FIXTURE');
  });

  it('stamps every card with SS rules: label, source URL, snapshot date/time, parser-only copy', () => {
    renderAlpineAgendaMunicode(root, { access: 'reviewer_internal', source: 'municode' });

    const cards = [...root.querySelectorAll('[data-test="kanban-card"][data-origin="municode-snapshot"]')];
    expect(cards.length).toBe(14);
    const agenda = parsedAgenda as MunicodeAgenda;
    const described = new Map(
      agenda.sections.flatMap((section) => section.items)
        .filter((item) => item.description)
        .map((item) => [item.title, item.description]),
    );
    expect(described.size).toBe(4);

    for (const card of cards) {
      expect(card.getAttribute('data-binding')).toBe(SOURCE_SNAPSHOT_BINDING);
      expect(card.getAttribute('data-information-class')).toBe(SOURCE_SNAPSHOT_INFORMATION_CLASS);
      expect(card.getAttribute('data-origin')).toBe('municode-snapshot');
      expect(card.textContent).toContain(SOURCE_SNAPSHOT_CARD_LABEL);
      expect(card.textContent).not.toContain('Listed on the published agenda');
      const href = card.querySelector('[data-test="kanban-card-source"]')?.getAttribute('href');
      expect(href).toBe(ALPINE_OCT6_2026_MUNICODE_URL);
      expect(href).not.toContain('#');
      const when = card.querySelector('[data-test="kanban-card-snapshot-when"]')?.textContent;
      if (card.getAttribute('data-card-id') === 'alpine-2026-10-06-s2-a') {
        expect(when).toBe('Snapshot: Tue, Oct 6, 2026 · 6:00 PM');
      } else {
        expect(when).toBe('Snapshot: Tue, Oct 6, 2026 · 7:00 PM');
      }
      expect(card.querySelector('.gw-kanban-track')).toBeNull();
      const title = card.querySelector('h4')?.textContent ?? '';
      const detail = card.querySelector('[data-test="kanban-card-detail"]')?.textContent;
      if (described.has(title)) {
        expect(detail).toBe(described.get(title));
      } else {
        expect(detail).toBeUndefined();
      }
    }
  });
});


afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const admitted = { access: 'reviewer_internal', source: 'municode' };
const additionSelector = '[data-card-id="minutes-ALPINEWY-1bf1656cb32b4ee58f6a3e7d8a496a7f-2026-10-06-s10-d"]';

it('renders the default reviewed minutes addition while preserving all original agenda cards exactly', () => {
  renderAlpineAgendaMunicode(root, { ...admitted, minutesAdditions: { ...minutesRecord, additions: [] } });
  const original = [...root.querySelectorAll('[data-test="kanban-card"]')].map((card) => card.outerHTML);
  expect(original).toHaveLength(14);
  renderAlpineAgendaMunicode(root, admitted);
  const snapshotCards = [...root.querySelectorAll('[data-origin="municode-snapshot"][data-test="kanban-card"]')];
  expect(snapshotCards.map((card) => card.outerHTML)).toEqual(original);
  expect(root.querySelectorAll('[data-test="kanban-card"]')).toHaveLength(15);
  const addition = root.querySelector(additionSelector)!;
  expect(addition.querySelector('h4')?.textContent).toBe('Resolution No. 2026-037 – A Resolution Requesting That Lincoln County Table Or Continue Consideration Of File 408 Ss 26, Alpine Gravel Pit Simple Subdivision, Pending Additional Review');
  expect(addition.textContent).toContain('Added at meeting');
  expect(addition.textContent).not.toMatch(/motion carried|voting yea|approved|7:00 PM/i);
  expect(addition.querySelector('[data-test="kanban-card-detail"]')).toBeNull();
  expect(addition.closest('[data-lane-id]')?.getAttribute('data-lane-id')).toBe('hearing');
  expect(root.querySelector('[data-lane-id="voted"] [data-test="kanban-card"]')).toBeNull();
  expect(addition.getAttribute('data-origin')).toBe('official-minutes-addition');
  expect(addition.getAttribute('data-information-class')).toBe('source-reviewed-minutes');
  expect(addition.getAttribute('data-source-sha256')).toBe('33f8d8be83e336d0f23d2d6278de2417768ecd2fd608925d61574928b8aa4730');
  expect(addition.getAttribute('data-caption-page')).toBe('5');
  expect(addition.getAttribute('data-addition-pages')).toBe('1,2');
  expect(addition.getAttribute('data-review-run')).toBe('GWD-303-MINUTES-01');
  expect(addition.getAttribute('data-reviewer')).toBe('website-owner-01a0c75c-cb6a-7a93-a7fe-4a5106e23189');
  expect(addition.getAttribute('data-review-scope')).toBe('caption-and-addition-only');
  expect([...addition.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
    'https://www.alpinewy.gov/media/13616#page=5',
    'https://www.alpinewy.gov/media/13616#page=1',
    'https://www.alpinewy.gov/media/13616#page=2',
  ]);
  expect(root.textContent).toContain('separately source-reviewed');
  expect(root.textContent).not.toContain('HTML capture only');
});

it('replays to one addition and rejects contradictory input with an explicit gap and unchanged baseline', () => {
  const input = structuredClone(minutesRecord);
  input.additions.push(structuredClone(input.additions[0]));
  renderAlpineAgendaMunicode(root, { ...admitted, minutesAdditions: input });
  renderAlpineAgendaMunicode(root, { ...admitted, minutesAdditions: input });
  expect(root.querySelectorAll(additionSelector)).toHaveLength(1);
  expect(root.querySelectorAll('[data-test="kanban-card"]')).toHaveLength(15);
  input.additions[1].caption = 'Contradictory caption';
  renderAlpineAgendaMunicode(root, { ...admitted, minutesAdditions: input });
  expect(root.querySelectorAll('[data-test="kanban-card"]')).toHaveLength(14);
  expect(root.querySelector(additionSelector)).toBeNull();
  expect(root.querySelector('[data-test="alpine-agenda-minutes-gap"]')?.textContent).toContain('Conflicting minutes additions');
  expect(root.querySelector('[data-test="alpine-agenda-kanban-page"]')?.getAttribute('data-information-class')).toBe('SS');
});

it.each([null, {}, { ...minutesRecord, meeting: { ...minutesRecord.meeting, date: '2026-10-20' } }])('keeps the baseline and a gap for rejected renderer input %j', (input) => {
  renderAlpineAgendaMunicode(root, admitted);
  expect(root.querySelectorAll('[data-test="kanban-card"]')).toHaveLength(15);
  renderAlpineAgendaMunicode(root, { ...admitted, minutesAdditions: input });
  expect(root.querySelectorAll('[data-test="kanban-card"]')).toHaveLength(14);
  expect(root.querySelector('[data-test="alpine-agenda-minutes-gap"]')?.textContent).toContain('Minutes additions unavailable.');
});

it('renders hostile caption and review identity text without interpreting markup', () => {
  const input = structuredClone(minutesRecord);
  input.additions[0].caption = '<img src=x onerror=alert(1)> Official caption';
  input.additions[0].evidence.review.reviewer = '\"><script>alert(1)</script>';
  renderAlpineAgendaMunicode(root, { ...admitted, minutesAdditions: input });
  expect(root.querySelector(`${additionSelector} h4`)?.textContent).toBe('<img src=x onerror=alert(1)> Official caption');
  expect(root.querySelector(`${additionSelector} img, ${additionSelector} script`)).toBeNull();
});

it.each([{}, { access: 'public', source: 'municode' }, { access: 'denied', source: 'municode' }, { access: 'reviewer_internal' }])('keeps source data behind both renderer gates %j', (options) => {
  renderAlpineAgendaMunicode(root, admitted);
  expect(root.querySelectorAll(additionSelector)).toHaveLength(1);
  renderAlpineAgendaMunicode(root, options);
  expect(root.querySelectorAll('[data-test="kanban-card"]')).toHaveLength(0);
  expect(root.querySelector('[data-test="alpine-agenda-kanban-unavailable"]')?.textContent).toContain('Reviewer-internal access');
});

it('uses the existing application route and keeps explicit source ahead of sticky design preview', async () => {
  vi.resetModules();
  root.id = 'app';
  const storage = () => {
    const values = new Map<string, string>();
    return { get length() { return values.size; }, clear: () => values.clear(),
      getItem: (key: string) => values.get(key) ?? null,
      key: (index: number) => [...values.keys()][index] ?? null,
      removeItem: (key: string) => { values.delete(key); },
      setItem: (key: string, value: string) => { values.set(key, String(value)); } };
  };
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('No live transport in this test'))));
  const changeRoute = (route: string) => {
    window.history.replaceState(null, '', `/#${route}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  window.history.replaceState(null, '', '/#/alpine-agenda?reviewer=1&source=municode&demo=design');
  await import('../src/main');
  expect(root.querySelectorAll('[data-test="kanban-card"]')).toHaveLength(15);
  expect(root.querySelector(additionSelector)?.textContent).toContain('Added at meeting');
  expect(root.querySelector('[data-test="alpine-agenda-kanban-banner"]')).toBeNull();
  changeRoute('/alpine-agenda?reviewer=1&source=municode&access=public&demo=design');
  expect(root.querySelectorAll('[data-test="kanban-card"]')).toHaveLength(0);
  changeRoute('/alpine-agenda?reviewer=1');
  expect(root.querySelector(additionSelector)).toBeNull();
  sessionStorage.clear();
  changeRoute('/alpine-agenda?source=municode');
  expect(root.querySelectorAll('[data-test="kanban-card"]')).toHaveLength(0);
});
