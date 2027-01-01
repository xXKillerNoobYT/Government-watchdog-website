// Server-only projection of the producer's separately reviewed post relationships.
// The trusted selector supplies these alongside its pin. Nothing in a URL, a
// display label, the browser or the stored release grants this authority.
export type PostGroup = {
  groupId: string;
  meetingId: string;
  meetingRevisionId: string;
  issuerId: string;
  sourceVersionIds: string[];
};

export interface PostReview {
  generation: number;
  indexSha: string;
  partitionSha: string;
  groups: PostGroup[];
  issuers: { edition_sha256: string; source_version_id: string; issuer_id: string }[];
}

type Pin = {generation: number; indexSha: string | null; postReviews?: PostReview[]};

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Unverified post relationship');
}

function exact(row: object, keys: string) {
  check(Object.keys(row).sort().join(' ') === keys);
}

function valid(value: string) {
  return typeof value === 'string' && /^[a-z][a-z0-9-]{0,79}$/.test(value);
}

// Each partition digest already attests every byte, including the exact URL,
// stable source ID, version, active membership and meeting. Never join across
// partitions even if the same identifier appears elsewhere in the release.
export function reviewedPosts(pin: Pin, partitions: string[]) {
  const result = new Map<string, PostGroup[]>();
  if (pin.postReviews === undefined) return result;
  check(Array.isArray(pin.postReviews) && pin.postReviews.length <= partitions.length);
  const usedGroups = new Set<string>();
  const usedPosts = new Set<string>();
  for (const review of pin.postReviews) {
    exact(review, 'generation groups indexSha issuers partitionSha');
    check(review.generation === pin.generation && review.indexSha === pin.indexSha);
    check(partitions.includes(review.partitionSha) && !result.has(review.partitionSha));
    check(Array.isArray(review.issuers) && Array.isArray(review.groups));
    const issuers = new Map<string, string>();
    for (const binding of review.issuers) {
      exact(binding, 'edition_sha256 issuer_id source_version_id');
      check(binding.edition_sha256 === review.partitionSha && valid(binding.issuer_id));
      check(valid(binding.source_version_id) && !issuers.has(binding.source_version_id));
      issuers.set(binding.source_version_id, binding.issuer_id);
    }
    for (const group of review.groups) {
      exact(group, 'groupId issuerId meetingId meetingRevisionId sourceVersionIds');
      check(valid(group.groupId) && !usedGroups.has(group.groupId));
      usedGroups.add(group.groupId);
      check(valid(group.issuerId) && valid(group.meetingId) && valid(group.meetingRevisionId));
      check(Array.isArray(group.sourceVersionIds) && group.sourceVersionIds.length >= 2);
      for (const version of group.sourceVersionIds) {
        check(!usedPosts.has(version) && issuers.get(version) === group.issuerId);
        usedPosts.add(version);
      }
    }
    result.set(review.partitionSha, review.groups);
  }
  return result;
}
