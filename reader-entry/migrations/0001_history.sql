CREATE TABLE history_segment (
    sha256 TEXT PRIMARY KEY,
    payload BLOB NOT NULL CHECK(typeof(payload) = 'blob' AND length(payload) BETWEEN 1 AND 990000),
    targets TEXT NOT NULL CHECK(length(targets) <= 65536 AND json_valid(targets))
);
CREATE TABLE history_index (
    sha256 TEXT PRIMARY KEY,
    payload BLOB NOT NULL CHECK(typeof(payload) = 'blob' AND length(payload) BETWEEN 1 AND 16384)
);
CREATE TABLE history_member (
    index_sha TEXT NOT NULL REFERENCES history_index(sha256),
    ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 0 AND 15),
    segment_sha TEXT NOT NULL REFERENCES history_segment(sha256),
    PRIMARY KEY(index_sha, ordinal),
    UNIQUE(index_sha, segment_sha)
);
CREATE TABLE history_pointer (
    slot INTEGER PRIMARY KEY CHECK(slot = 1),
    generation INTEGER NOT NULL CHECK(generation BETWEEN 1 AND 9007199254740991),
    index_sha TEXT NOT NULL REFERENCES history_index(sha256)
);
CREATE TABLE history_withdrawal (
    sequence INTEGER PRIMARY KEY CHECK(sequence >= 1),
    target TEXT NOT NULL UNIQUE,
    checkpoint_sha TEXT NOT NULL CHECK(length(checkpoint_sha) = 64)
);
CREATE TABLE history_batch_guard (
    slot INTEGER PRIMARY KEY CHECK(slot = 1),
    ok INTEGER NOT NULL CHECK(ok = 1)
);
