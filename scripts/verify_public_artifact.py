"""Verify a local public artifact against a separately reviewed descriptor."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import tarfile
from urllib.parse import urlsplit
import zlib


PUBLIC_IDENTITY = {
    "artifact_profile": "public",
    "artifact_format_version": 2,
    "schema_version": 1,
}
HASH_LENGTHS = {
    "backend_commit": 40,
    "artifact_sha256": 64,
    "archive_sha256": 64,
    "manifest_sha256": 64,
}
MANIFEST = "manifest.json"
PUBLISHED = "data/published.json"
MEMBERS = {MANIFEST, PUBLISHED}
MANIFEST_FIELDS = {
    *PUBLIC_IDENTITY, "backend_commit", "artifact_sha256",
    "gate_functions", "generated_at_utc", "row_counts",
}
ROW_FIELDS = {
    "agenda_item_id", "confidence", "confidence_label", "correction_status",
    "evidence", "is_verbatim", "layer", "produced_by", "publication_state",
    "source_changed", "speaker_label", "statement_id", "statement_text",
    "ui_status", "updates_statement_id", "verification_status",
}
EVIDENCE_FIELDS = {
    "agenda_item_id", "archive_status", "archive_url", "confidence",
    "correction_status", "final_url", "from_node_id", "from_node_type",
    "is_verbatim", "layer", "locator_kind",
    "original_url", "page", "paragraph", "relation", "scan_date", "section",
    "timestamp_human", "timestamp_seconds", "to_source_id", "verification_status",
}
PUBLIC_URL_FIELDS = {"original_url", "final_url", "archive_url"}
ELIGIBLE_UI_STATUSES = {"source-backed", "archived-source-backed", "corrected"}
PRIVATE_TEXT = re.compile(
    r"reviewer[_-]internal|service/run\.py|file://|[a-z]:\\|"
    r"/(?:users|home|var|private)/|obsidian vault|townofalpine",
    re.IGNORECASE,
)
EMAIL = re.compile(r"[a-z0-9._%+\-]{1,64}@[a-z0-9.\-]{1,253}\.[a-z]{2,}", re.IGNORECASE)
MAX_DESCRIPTOR_BYTES = 16 * 1024
MAX_ARCHIVE_BYTES = 128 * 1024 * 1024
MAX_MEMBER_BYTES = 64 * 1024 * 1024
MAX_TAR_BYTES = 2 * MAX_MEMBER_BYTES + 2 * tarfile.RECORDSIZE


class VerificationError(ValueError):
    pass


def read_bounded(path, limit, label):
    try:
        with path.open("rb") as stream:
            data = stream.read(limit + 1)
    except OSError:
        raise VerificationError(f"{label} cannot be opened") from None
    if len(data) > limit:
        raise VerificationError(f"{label} exceeds the size limit")
    return data


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def read_json(data, label):
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=unique_object)
    except (ValueError, RecursionError):
        raise VerificationError(f"{label} is not valid UTF-8 JSON with unique keys") from None


def matches(value, expected):
    return type(value) is type(expected) and value == expected


def read_expected(path):
    expected = read_json(
        read_bounded(path, MAX_DESCRIPTOR_BYTES, "expected descriptor"), "expected descriptor",
    )
    if not isinstance(expected, dict) or set(expected) != {
        *PUBLIC_IDENTITY, *HASH_LENGTHS, "tag", "asset_name",
    }:
        raise VerificationError("expected descriptor must contain exactly the nine identity fields")
    for field, value in PUBLIC_IDENTITY.items():
        if not matches(expected[field], value):
            raise VerificationError(f"expected descriptor has unsupported {field}")
    for field, length in HASH_LENGTHS.items():
        value = expected[field]
        if not isinstance(value, str) or not re.fullmatch(rf"[0-9a-f]{{{length}}}", value):
            raise VerificationError(f"expected descriptor has malformed {field}")

    identity = f"v2-s1-{expected['backend_commit']}-{expected['artifact_sha256']}"
    if expected["tag"] != f"web-artifact-public-{identity}":
        raise VerificationError("expected descriptor tag does not match the public identity")
    if expected["asset_name"] != f"gw-public-web-artifact-{identity}.tar.gz":
        raise VerificationError("expected descriptor asset_name does not match the public identity")
    return expected


def read_public_members(compressed):
    if len(compressed) < 10 or compressed[3] != 0:
        raise VerificationError("archive must be gzip without optional header data")
    try:
        inflater = zlib.decompressobj(wbits=31)
        raw = inflater.decompress(compressed, MAX_TAR_BYTES + 1)
    except zlib.error:
        raise VerificationError("archive gzip stream is invalid") from None
    if len(raw) > MAX_TAR_BYTES or not inflater.eof or inflater.unused_data:
        raise VerificationError("archive must contain one complete bounded gzip stream")

    members = {}
    offset = 0
    block_size = tarfile.BLOCKSIZE
    while len(raw) - offset >= block_size:
        header = raw[offset:offset + block_size]
        if not header.strip(b"\0"):
            break
        try:
            member = tarfile.TarInfo.frombuf(header, "utf-8", "strict")
        except (tarfile.HeaderError, UnicodeError, ValueError):
            raise VerificationError("archive contains an invalid tar header") from None
        if member.name not in MEMBERS or member.name in members or member.type != tarfile.REGTYPE:
            raise VerificationError("archive contains an unexpected, duplicate, or non-regular member")
        if not 0 <= member.size <= MAX_MEMBER_BYTES:
            raise VerificationError("archive member exceeds the size limit")
        canonical = tarfile.TarInfo(member.name)
        canonical.size = member.size
        if header != canonical.tobuf(format=tarfile.USTAR_FORMAT):
            raise VerificationError("archive member metadata is not in public v2 form")

        start = offset + block_size
        end = start + member.size
        offset = end + (-member.size % block_size)
        if offset > len(raw) or raw[end:offset].strip(b"\0"):
            raise VerificationError("archive member is truncated or has nonzero padding")
        members[member.name] = raw[start:end]

    if set(members) != MEMBERS:
        raise VerificationError("archive must contain manifest.json and data/published.json")
    if len(raw) - offset < 2 * block_size or raw[offset:].strip(b"\0"):
        raise VerificationError("archive has missing end markers or trailing data")
    return members


def public_scalar(value):
    if isinstance(value, str):
        return not PRIVATE_TEXT.search(value) and not ("@" in value and EMAIL.search(value))
    if type(value) is float:
        return math.isfinite(value)
    return value is None or type(value) in {int, bool}


def public_evidence(item):
    if not isinstance(item, dict) or item.keys() - EVIDENCE_FIELDS:
        return False
    source_id = item.get("to_source_id")
    if not isinstance(source_id, str) or not source_id.strip():
        return False
    if not all(public_scalar(value) for value in item.values()):
        return False
    for field in item.keys() & PUBLIC_URL_FIELDS:
        if item[field] is None:
            continue
        if not isinstance(item[field], str):
            return False
        try:
            url = urlsplit(item[field])
            if url.scheme not in {"http", "https"} or not url.hostname or url.username is not None:
                return False
        except ValueError:
            return False
    return True


def verify_projection(manifest, payload):
    counts = manifest["row_counts"]
    if not isinstance(counts, dict) or set(counts) != {"published"}:
        raise VerificationError("manifest row_counts must describe only the published lane")
    if not isinstance(payload, list) or not payload or not matches(counts["published"], len(payload)):
        raise VerificationError("published rows must be nonempty and match the manifest count")

    for row in payload:
        if not isinstance(row, dict) or row.keys() - ROW_FIELDS:
            raise VerificationError("published row contains a restricted or unsupported field")
        status = row.get("ui_status")
        if (row.get("publication_state") != "publishable" or not isinstance(status, str)
                or status not in ELIGIBLE_UI_STATUSES):
            raise VerificationError("published row is ineligible for the public projection")
        statement_id = row.get("statement_id")
        if not isinstance(statement_id, str) or not statement_id.strip():
            raise VerificationError("published row has no valid statement_id")
        if not all(public_scalar(value) for key, value in row.items() if key != "evidence"):
            raise VerificationError("published row contains a restricted or malformed value")
        evidence = row.get("evidence")
        if not isinstance(evidence, list) or not all(public_evidence(item) for item in evidence):
            raise VerificationError("published row contains restricted or malformed evidence")


def verify(expected_path, archive_path, observed_tag):
    expected = read_expected(expected_path)
    if observed_tag != expected["tag"]:
        raise VerificationError("observed tag does not match expected tag")
    if archive_path.name != expected["asset_name"]:
        raise VerificationError("archive basename does not match expected asset_name")

    compressed = read_bounded(archive_path, MAX_ARCHIVE_BYTES, "archive")
    if hashlib.sha256(compressed).hexdigest() != expected["archive_sha256"]:
        raise VerificationError("archive_sha256 does not match expected compressed bytes")
    members = read_public_members(compressed)
    if hashlib.sha256(members[MANIFEST]).hexdigest() != expected["manifest_sha256"]:
        raise VerificationError("manifest_sha256 does not match expected manifest bytes")
    manifest = read_json(members[MANIFEST], MANIFEST)
    if not isinstance(manifest, dict) or set(manifest) != MANIFEST_FIELDS:
        raise VerificationError("manifest does not contain exactly the public v2 fields")
    for field in (*PUBLIC_IDENTITY, "backend_commit", "artifact_sha256"):
        if not matches(manifest[field], expected[field]):
            raise VerificationError(f"manifest {field} does not match expected identity")
    if manifest["gate_functions"] != ["read_api.published_records"]:
        raise VerificationError("manifest gate_functions does not name the public projection")
    generated = manifest["generated_at_utc"]
    if not isinstance(generated, str) or not generated.strip() or not public_scalar(generated):
        raise VerificationError("manifest generated_at_utc is invalid")

    content = hashlib.sha256()
    content.update(PUBLISHED.encode("utf-8") + b"\0")
    content.update(members[PUBLISHED])
    content.update(b"\0")
    if content.hexdigest() != expected["artifact_sha256"]:
        raise VerificationError("artifact_sha256 does not match the published member bytes")
    verify_projection(manifest, read_json(members[PUBLISHED], PUBLISHED))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--observed-tag", required=True)
    args = parser.parse_args()
    try:
        verify(args.expected, args.archive, args.observed_tag)
    except VerificationError as error:
        parser.exit(1, f"Public artifact rejected: {error}\n")
    print("Public artifact matches the expected descriptor.")


if __name__ == "__main__":
    main()
