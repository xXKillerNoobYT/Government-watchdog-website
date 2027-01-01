WITH need(generation, index_sha, sequence, checkpoint_sha) AS (VALUES (?, ?, ?, ?)),
        current AS (
            SELECT need.*, COALESCE(p.generation, 0) AS actual_generation, p.index_sha AS actual_sha
            FROM need LEFT JOIN history_pointer p ON p.slot = 1
        ), decision AS (
            SELECT actual_generation AS generation, actual_sha AS index_sha, CASE
                WHEN actual_generation < generation OR COALESCE(
                    (SELECT w.checkpoint_sha FROM history_withdrawal w WHERE w.sequence = current.sequence),
                    CASE WHEN current.sequence = 0 THEN ? END, '') != current.checkpoint_sha THEN 'unavailable'
                WHEN actual_sha IS NULL AND index_sha IS NULL THEN 'missing'
                WHEN actual_sha IS NOT index_sha OR NOT EXISTS
                    (SELECT 1 FROM history_index i WHERE i.sha256 = actual_sha) THEN 'unavailable'
                WHEN EXISTS (
    SELECT 1 FROM history_member m JOIN history_segment s ON s.sha256 = m.segment_sha
    JOIN json_each(s.targets) t JOIN history_withdrawal w ON w.target = t.value
    WHERE m.index_sha = actual_sha
) THEN 'withdrawn'
                WHEN (SELECT count(*) FROM history_member m JOIN history_segment s ON s.sha256 = m.segment_sha
                      WHERE m.index_sha = actual_sha) !=
                     (SELECT json_extract(CAST(i.payload AS TEXT), '$.segmentCount')
                      FROM history_index i WHERE i.sha256 = actual_sha) OR EXISTS (
                    SELECT 1 FROM history_index i, json_each(CAST(i.payload AS TEXT), '$.segments') entry
                    LEFT JOIN history_member m ON m.index_sha = i.sha256 AND m.ordinal = entry.key
                    WHERE i.sha256 = actual_sha AND m.segment_sha IS NOT json_extract(entry.value, '$.sha256')
                ) THEN 'unavailable'
                ELSE 'available' END AS status
            FROM current
        )
        SELECT d.status, d.generation, d.index_sha, i.payload AS index_bytes,
               m.ordinal, m.segment_sha, s.payload
        FROM decision d
        LEFT JOIN history_index i ON d.status = 'available' AND i.sha256 = d.index_sha
        LEFT JOIN history_member m ON m.index_sha = i.sha256
        LEFT JOIN history_segment s ON s.sha256 = m.segment_sha
        ORDER BY m.ordinal