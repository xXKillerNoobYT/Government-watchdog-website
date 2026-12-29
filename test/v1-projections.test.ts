/**
 * Served `/v1` projection responses are simulated against the backend envelope
 * at 1bfa963b. The fixtures exercise the client without a running bridge.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  PROJECTION_ORIGINS,
  PROJECTION_SCOPE,
  fetchAgendaBoard,
  fetchCardFeed,
  fetchNewsletterDigest,
  hasSourceFreshness,
  useServedProjections,
  v1Base,
  type ProjectionEnvelope,
} from '../src/data/v1-projections';
import { ReviewerRequestError } from '../src/data/api';
import cardFeedData from '../src/fixtures/alpine-card-feed.json';
import agendaBoardData from '../src/fixtures/agenda-board-projection.json';
import newsletterDigestData from '../src/fixtures/alpine-newsletter-digest.json';

/** Envelope-wrap a projection `data` body the way `view_api.py` does on the wire. */
function envelope(
  projection: string,
  data: unknown,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    scope: PROJECTION_SCOPE,
    access: 'approved',
    origin: 'live',
    generatedAt: '2026-08-21T00:00:00+00:00',
    sourceFreshness: {},
    projection,
    data,
    ...overrides,
  };
}

/** Fetch stub returning one JSON response. */
function stubFetch(
  status: number,
  body: unknown,
  headers: Record<string, string> = { 'content-type': 'application/json' },
): typeof fetch {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return (async () => ({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 403 ? 'Forbidden' : 'OK',
    headers: new Headers(headers),
    text: async () => text,
    json: async () => JSON.parse(text) as unknown,
  })) as unknown as typeof fetch;
}

function agendaWithCards(cards: unknown[]): Record<string, unknown> {
  const [firstLane, ...otherLanes] = agendaBoardData.lanes;
  return envelope('agenda-board', {
    ...agendaBoardData,
    lanes: [{ ...firstLane, cards }, ...otherLanes],
  });
}

describe('GOV-2180 served /v1 projection client', () => {
  describe('reviewed shapes are accepted verbatim (fixture <-> served equivalence)', () => {
    it('card-feed: served envelope yields the same body the fixture carries', async () => {
      const res = await fetchCardFeed({
        fetchImpl: stubFetch(200, envelope('card-feed', cardFeedData)),
      });
      expect(res.data).toEqual(cardFeedData);
      expect(res.envelope.origin).toBe('live');
      expect(res.envelope.scope).toBe('alpine');
      expect(res.envelope.access).toBe('approved');
    });

    it('agenda-board: served envelope yields the same body the fixture carries', async () => {
      const res = await fetchAgendaBoard({
        fetchImpl: stubFetch(200, envelope('agenda-board', agendaBoardData, { origin: 'reviewed_snapshot' })),
      });
      expect(res.data).toEqual(agendaBoardData);
      expect(res.envelope.origin).toBe('reviewed_snapshot');
    });

    it('newsletter-digest: served envelope yields the same body the fixture carries', async () => {
      const res = await fetchNewsletterDigest({
        fetchImpl: stubFetch(200, envelope('newsletter-digest', newsletterDigestData)),
      });
      expect(res.data).toEqual(newsletterDigestData);
    });
  });

  describe('envelope contract is enforced (fail closed as invalid)', () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['wrong scope', envelope('card-feed', cardFeedData, { scope: 'wyoming' })],
      ['unknown origin', envelope('card-feed', cardFeedData, { origin: 'made_up' })],
      ['synthetic provenance', envelope('card-feed', cardFeedData, { origin: 'synthetic_design_fixture' })],
      ['test-seed provenance', envelope('card-feed', cardFeedData, { origin: 'backend_test_seed' })],
      ['missing access tier', envelope('card-feed', cardFeedData, { access: undefined })],
      ['unapproved access', envelope('card-feed', cardFeedData, { access: 'reviewer_internal' })],
      ['padded access', envelope('card-feed', cardFeedData, { access: ' approved ' })],
      ['missing generatedAt', envelope('card-feed', cardFeedData, { generatedAt: '' })],
      ['wrong projection name', envelope('agenda-board', cardFeedData)],
      ['non-object sourceFreshness', envelope('card-feed', cardFeedData, { sourceFreshness: [] })],
    ];
    for (const [label, body] of cases) {
      it(`rejects ${label}`, async () => {
        await expect(
          fetchCardFeed({ fetchImpl: stubFetch(200, body) }),
        ).rejects.toMatchObject({ kind: 'invalid' });
      });
    }

    it('rejects a missing data body', async () => {
      const body = envelope('card-feed', null);
      delete body.data;
      await expect(fetchCardFeed({ fetchImpl: stubFetch(200, body) })).rejects.toBeInstanceOf(
        ReviewerRequestError,
      );
    });
  });

  describe('agenda order at the projection boundary', () => {
    it('leaves unnumbered cards without a label and preserves order values and card positions', async () => {
      const body = agendaWithCards([
        { cardId: 'item-z', itemOrder: 0 },
        { cardId: 'item-u', itemOrder: null },
        { cardId: 'item-b', itemOrder: -1 },
        { cardId: 'item-a', itemOrder: -1 },
        { cardId: 'item-m' },
        { cardId: 'item-last', itemOrder: Number.MAX_SAFE_INTEGER },
      ]);
      const { data } = await fetchAgendaBoard({ fetchImpl: stubFetch(200, body) });

      expect(data.lanes[0].cards).toStrictEqual([
        { cardId: 'item-z', itemOrder: 0 },
        { cardId: 'item-u' },
        { cardId: 'item-b', itemOrder: -1 },
        { cardId: 'item-a', itemOrder: -1 },
        { cardId: 'item-m' },
        { cardId: 'item-last', itemOrder: Number.MAX_SAFE_INTEGER },
      ]);
    });

    it.each(['1', 1.5, Number.MAX_SAFE_INTEGER + 1, true, {}])('rejects invalid itemOrder %j', async (order) => {
      await expect(fetchAgendaBoard({
        fetchImpl: stubFetch(200, agendaWithCards([{ cardId: 'item-a', itemOrder: order }])),
      })).rejects.toMatchObject({ kind: 'invalid' });
    });

    it.each(['1e400', '-1e400', 'NaN'])('rejects nonfinite wire order %s', async (numberText) => {
      const body = JSON.stringify(agendaWithCards([{ cardId: 'item-a', itemOrder: 0 }]));
      const wire = body.replace('"itemOrder":0', `"itemOrder":${numberText}`);
      await expect(fetchAgendaBoard({ fetchImpl: stubFetch(200, wire) })).rejects.toMatchObject({ kind: 'invalid' });
    });

    it('rejects a malformed lane before passing data to the route', async () => {
      const body = envelope('agenda-board', { ...agendaBoardData, lanes: [{ cards: null }] });
      await expect(fetchAgendaBoard({ fetchImpl: stubFetch(200, body) })).rejects.toMatchObject({ kind: 'invalid' });
    });
  });

  describe('transport fails closed', () => {
    it.each([401, 403])('maps %s gate denial to denied', async (status) => {
      await expect(
        fetchCardFeed({ fetchImpl: stubFetch(status, { error: 'access_denied' }) }),
      ).rejects.toMatchObject({ kind: 'denied', status });
    });

    it.each(['https://other.example/v1', '//other.example/v1', '/%2fother.example'])(
      'keeps credentialed requests on-origin for base %s', async (base) => {
        const fetchImpl = vi.fn(stubFetch(200, envelope('card-feed', cardFeedData)));
        await fetchCardFeed({ fetchImpl, base, token: 'synthetic-reviewer-token' });
        expect(fetchImpl).toHaveBeenCalledExactlyOnceWith('/v1/card-feed', expect.objectContaining({
          credentials: 'same-origin',
          headers: { accept: 'application/json', authorization: 'Bearer synthetic-reviewer-token' },
          mode: 'same-origin',
          redirect: 'error',
        }));
      },
    );

    it.each([302, 206])('rejects HTTP %s even when the body resembles reviewed data', async (status) => {
      const fetchImpl = vi.fn(stubFetch(status, envelope('card-feed', cardFeedData)));
      await expect(fetchCardFeed({ fetchImpl })).rejects.toMatchObject({ kind: 'unavailable', status });
      expect(fetchImpl).toHaveBeenCalledOnce();
    });

    it('maps 500 to unavailable', async () => {
      await expect(
        fetchCardFeed({ fetchImpl: stubFetch(500, { error: 'boom' }) }),
      ).rejects.toMatchObject({ kind: 'unavailable' });
    });

    it('rejects a non-JSON content-type', async () => {
      await expect(
        fetchCardFeed({
          fetchImpl: stubFetch(200, '<html>nope</html>', { 'content-type': 'text/html' }),
        }),
      ).rejects.toMatchObject({ kind: 'invalid' });
    });

    it('rejects a raw-path leak in the wire text before parsing', async () => {
      const leaky = JSON.stringify(envelope('card-feed', cardFeedData)).replace(
        '"data":',
        '"leak":"/Users/isaac/vault/x.md","data":',
      );
      await expect(
        fetchCardFeed({ fetchImpl: stubFetch(200, leaky) }),
      ).rejects.toMatchObject({ kind: 'invalid' });
    });

    it('rejects invalid JSON', async () => {
      await expect(
        fetchCardFeed({ fetchImpl: stubFetch(200, '{not json') }),
      ).rejects.toMatchObject({ kind: 'invalid' });
    });
  });

  describe('request lifetime', () => {
    it('makes no request for an aborted admission', async () => {
      const fetchImpl = vi.fn(stubFetch(200, envelope('card-feed', cardFeedData)));
      await expect(fetchCardFeed({ fetchImpl, signal: AbortSignal.abort() })).rejects.toMatchObject({
        kind: 'unavailable', message: 'projection request cancelled',
      });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('cancels an in-flight fetch that ignores abort and never reads its late response', async () => {
      const admission = new AbortController();
      let resolveFetch!: (response: Response) => void;
      const fetchImpl = vi.fn<typeof fetch>(() => new Promise((resolve) => { resolveFetch = resolve; }));
      const request = fetchCardFeed({ fetchImpl, signal: admission.signal });
      const rejected = expect(request).rejects.toMatchObject({ kind: 'unavailable', message: 'projection request cancelled' });
      admission.abort();
      await rejected;
      expect(fetchImpl.mock.calls[0][1]?.signal?.aborted).toBe(true);

      const response = Response.json(envelope('card-feed', cardFeedData));
      const read = vi.spyOn(response, 'text');
      resolveFetch(response);
      await Promise.resolve();
      expect(read).not.toHaveBeenCalled();
    });

    it('rejects cancellation while a fetch implementation is reading the response body', async () => {
      const admission = new AbortController();
      const response = Response.json(envelope('card-feed', cardFeedData));
      let resolveBody!: (body: string) => void;
      const read = vi.spyOn(response, 'text').mockImplementation(() => new Promise((resolve) => { resolveBody = resolve; }));
      const request = fetchCardFeed({ fetchImpl: async () => response, signal: admission.signal });
      const rejected = expect(request).rejects.toMatchObject({ kind: 'unavailable', message: 'projection request cancelled' });
      await Promise.resolve();
      expect(read).toHaveBeenCalledOnce();
      admission.abort();
      await rejected;
      resolveBody(JSON.stringify(envelope('card-feed', cardFeedData)));
    });

    it('clears the timer and caller listener after a successful request', async () => {
      vi.useFakeTimers();
      try {
        const admission = new AbortController();
        const fetchImpl = vi.fn(stubFetch(200, envelope('card-feed', cardFeedData)));
        const remove = vi.spyOn(admission.signal, 'removeEventListener');
        await expect(fetchCardFeed({ fetchImpl, signal: admission.signal })).resolves.toMatchObject({ data: cardFeedData });
        expect(remove).toHaveBeenCalledExactlyOnceWith('abort', expect.any(Function));
        expect(vi.getTimerCount()).toBe(0);
        admission.abort();
        expect(fetchImpl.mock.calls[0][1]?.signal?.aborted).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('times out a fetch that ignores abort and detaches the caller listener', async () => {
      vi.useFakeTimers();
      try {
        const admission = new AbortController();
        const fetchImpl = vi.fn<typeof fetch>(() => new Promise(() => {}));
        const remove = vi.spyOn(admission.signal, 'removeEventListener');
        const request = fetchCardFeed({ fetchImpl, signal: admission.signal, timeoutMs: 20 });
        const rejected = expect(request).rejects.toMatchObject({ kind: 'unavailable', message: 'projection request timed out after 20ms' });
        await vi.advanceTimersByTimeAsync(20);
        await rejected;
        expect(fetchImpl.mock.calls[0][1]?.signal?.aborted).toBe(true);
        expect(remove).toHaveBeenCalledExactlyOnceWith('abort', expect.any(Function));
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('sourceFreshness Designed-Gap signal', () => {
    it('reports an empty freshness map as absent (do not invent freshness)', () => {
      const env: ProjectionEnvelope = {
        scope: 'alpine',
        access: 'approved',
        origin: 'live',
        generatedAt: '2026-08-21T00:00:00Z',
        sourceFreshness: {},
      };
      expect(hasSourceFreshness(env)).toBe(false);
    });

    it('reports a populated freshness map as present', () => {
      const env: ProjectionEnvelope = {
        scope: 'alpine',
        access: 'approved',
        origin: 'live',
        generatedAt: '2026-08-21T00:00:00Z',
        sourceFreshness: { 'src:1': '2026-08-20T00:00:00Z' },
      };
      expect(hasSourceFreshness(env)).toBe(true);
    });
  });

  describe('reversible flip + base', () => {
    it('defaults to the fixture path this slice', () => {
      expect(useServedProjections({})).toBe(false);
      expect(useServedProjections({ VITE_SERVED_PROJECTIONS: 'false' })).toBe(false);
    });

    it('selects the served path when explicitly enabled', () => {
      for (const on of ['1', 'true', 'yes', 'TRUE']) {
        expect(useServedProjections({ VITE_SERVED_PROJECTIONS: on })).toBe(true);
      }
    });

    it('defaults the base to same-origin /v1 and rejects a non-root-relative override', () => {
      expect(v1Base({})).toBe('/v1');
      expect(v1Base({ VITE_V1_BASE: 'https://evil.example/v1' })).toBe('/v1');
      expect(v1Base({ VITE_V1_BASE: '//evil.example' })).toBe('/v1');
      expect(v1Base({ VITE_V1_BASE: '/v1/beta' })).toBe('/v1/beta');
    });

    it('origins mirror the backend closed set', () => {
      expect([...PROJECTION_ORIGINS]).toEqual([
        'live',
        'reviewed_snapshot',
        'backend_test_seed',
        'synthetic_design_fixture',
      ]);
    });
  });
});
