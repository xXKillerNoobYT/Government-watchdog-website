import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "verify_public_artifact.py"
COMMIT = "1" * 40
ROW = {
    "statement_id": "synthetic-statement",
    "statement_text": "Synthetic public meeting item.",
    "publication_state": "publishable",
    "ui_status": "source-backed",
    "evidence": [{
        "to_source_id": "synthetic-source",
        "from_node_id": "synthetic-statement",
        "from_node_type": "statement",
        "locator_kind": "page",
        "page": 1,
        "original_url": "https://example.invalid/packet.pdf",
    }],
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def descriptor_names(commit, content_hash):
    identity = f"v2-s1-{commit}-{content_hash}"
    return {
        "tag": f"web-artifact-public-{identity}",
        "asset_name": f"gw-public-web-artifact-{identity}.tar.gz",
    }


def tar_bytes(entries):
    destination = io.BytesIO()
    with tarfile.open(fileobj=destination, mode="w") as archive:
        for name, content, member_type in entries:
            member = tarfile.TarInfo(name)
            member.size = len(content)
            member.type = member_type
            archive.addfile(member, io.BytesIO(content))
    return destination.getvalue()


def make_fixture(rows=None, *, manifest_changes=None, extra=(), gzip_time=0, tar_tail=b""):
    rows = [ROW] if rows is None else rows
    payload = json.dumps(rows, sort_keys=True).encode("utf-8")
    content_hash = digest(b"data/published.json\0" + payload + b"\0")
    manifest = {
        "backend_commit": COMMIT,
        "artifact_profile": "public",
        "artifact_format_version": 2,
        "schema_version": 1,
        "artifact_sha256": content_hash,
        "generated_at_utc": "2000-01-01T00:00:00Z",
        "gate_functions": ["read_api.published_records"],
        "row_counts": {"published": len(rows)},
    }
    manifest_bytes = json.dumps(manifest | (manifest_changes or {}), sort_keys=True).encode()
    raw = tar_bytes([
        ("data/published.json", payload, tarfile.REGTYPE),
        ("manifest.json", manifest_bytes, tarfile.REGTYPE),
        *extra,
    ])
    archive = gzip.compress(raw + tar_tail, mtime=gzip_time)
    expected = {
        "backend_commit": COMMIT,
        "artifact_profile": "public",
        "artifact_format_version": 2,
        "schema_version": 1,
        "artifact_sha256": content_hash,
        "archive_sha256": digest(archive),
        "manifest_sha256": digest(manifest_bytes),
        **descriptor_names(COMMIT, content_hash),
    }
    return expected, archive


class PublicArtifactTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.primary, self.primary_archive = make_fixture()
        self.alternate, self.alternate_archive = make_fixture([
            ROW | {"statement_text": "Another synthetic public item from the same commit."},
        ])

    def run_validator(self, expected, archive, *, name=None, tag=None, raw_expected=None):
        descriptor_path = self.root / "expected.json"
        descriptor_path.write_text(json.dumps(expected) if raw_expected is None else raw_expected,
                                   encoding="utf-8")
        archive_path = self.root / (name or expected.get("asset_name") or "invalid.tar.gz")
        archive_path.write_bytes(archive)
        before = {path.name: path.read_bytes() for path in self.root.iterdir()}
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--expected", str(descriptor_path),
             "--archive", str(archive_path), "--observed-tag", tag or expected.get("tag", "invalid")],
            cwd=self.root, capture_output=True, text=True, check=False,
        )
        self.assertEqual({path.name: path.read_bytes() for path in self.root.iterdir()}, before)
        return result

    def assert_rejected(self, expected, archive, message, **kwargs):
        result = self.run_validator(expected, archive, **kwargs)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn(message, result.stderr)
        self.assertEqual(result.stdout, "")

    def test_independently_named_synthetic_pairs_pass(self):
        for expected, archive in ((self.primary, self.primary_archive),
                                  (self.alternate, self.alternate_archive)):
            with self.subTest(asset=expected["asset_name"]):
                result = self.run_validator(expected, archive)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("matches the expected descriptor", result.stdout)

    def test_same_commit_swaps_fail_even_under_expected_name_and_tag(self):
        self.assertEqual(self.primary["backend_commit"], self.alternate["backend_commit"])
        self.assertNotEqual(self.primary["artifact_sha256"], self.alternate["artifact_sha256"])
        self.assert_rejected(self.primary, self.alternate_archive, "archive_sha256")
        self.assert_rejected(self.alternate, self.primary_archive, "archive_sha256")

    def test_observed_name_and_tag_must_match(self):
        self.assert_rejected(self.primary, self.primary_archive, "basename", name="wrong.tar.gz")
        self.assert_rejected(self.primary, self.primary_archive, "observed tag",
                             tag=self.alternate["tag"])

    def test_each_expected_identity_field_is_checked(self):
        mutations = {
            "backend_commit": "A" * 40,
            "artifact_profile": "private-runtime",
            "artifact_format_version": 3,
            "schema_version": True,
            "artifact_sha256": "x" * 64,
            "archive_sha256": "0" * 64,
            "manifest_sha256": "0" * 64,
            "tag": "wrong-tag",
            "asset_name": "wrong.tar.gz",
        }
        for field, mismatch in mutations.items():
            with self.subTest(field=field):
                self.assert_rejected(self.primary | {field: mismatch}, self.primary_archive, field)

    def test_changed_valid_backend_commit_fails_embedded_identity(self):
        other_commit = "b" * 40
        expected = self.primary | {"backend_commit": other_commit} | descriptor_names(
            other_commit, self.primary["artifact_sha256"],
        )
        self.assert_rejected(expected, self.primary_archive, "manifest backend_commit")

    def test_missing_extra_or_duplicate_descriptor_fields_fail(self):
        for field in self.primary:
            with self.subTest(missing=field):
                incomplete = self.primary.copy()
                del incomplete[field]
                self.assert_rejected(incomplete, self.primary_archive, "nine identity fields")
        self.assert_rejected(self.primary | {"unknown": 1}, self.primary_archive, "nine identity fields")
        raw = json.dumps(self.primary)[:-1] + ', "schema_version": 1}'
        self.assert_rejected(self.primary, self.primary_archive, "unique keys", raw_expected=raw)

    def test_content_hash_recomputed_independently_of_embedded_manifest(self):
        expected, archive = make_fixture(
            [ROW | {"statement_text": "Changed synthetic payload."}],
            manifest_changes={"artifact_sha256": self.primary["artifact_sha256"]},
        )
        expected = self.primary | {
            "archive_sha256": expected["archive_sha256"],
            "manifest_sha256": expected["manifest_sha256"],
        }
        self.assert_rejected(expected, archive, "artifact_sha256 does not match the published")

    def test_rewrapped_archive_and_changed_manifest_fail(self):
        _, rewrapped = make_fixture(gzip_time=1)
        self.assert_rejected(self.primary, rewrapped, "archive_sha256")
        altered, archive = make_fixture(manifest_changes={"generated_at_utc": "2000-01-02T00:00:00Z"})
        self.assert_rejected(self.primary | {"archive_sha256": altered["archive_sha256"]},
                             archive, "manifest_sha256")

    def test_archive_members_fail_closed_even_with_matching_archive_hash(self):
        for member in (
            ("data/unexpected.json", b"{}", tarfile.REGTYPE),
            ("data/reviewer_internal.json", b"[]", tarfile.REGTYPE),
            ("manifest.json", b"{}", tarfile.REGTYPE),
            ("../outside.json", b"{}", tarfile.REGTYPE),
            ("data/extra-symlink", b"", tarfile.SYMTYPE),
        ):
            with self.subTest(member=member[0]):
                expected, archive = make_fixture(extra=(member,))
                self.assert_rejected(expected, archive, "unexpected, duplicate, or non-regular")
        expected, archive = make_fixture(tar_tail=b"synthetic trailing data")
        self.assert_rejected(expected, archive, "trailing data")

    def test_public_manifest_and_row_count_are_bound(self):
        for changes, error in (
            ({"artifact_profile": "private-runtime"}, "manifest artifact_profile"),
            ({"schema_version": 2}, "manifest schema_version"),
            ({"gate_functions": ["read_api.reviewer_internal_records"]}, "gate_functions"),
            ({"row_counts": {"published": 2}}, "match the manifest count"),
            ({"row_counts": {"published": 1, "reviewer_internal": 0}}, "only the published lane"),
        ):
            with self.subTest(changes=changes):
                expected, archive = make_fixture(manifest_changes=changes)
                self.assert_rejected(expected, archive, error)
        expected, archive = make_fixture([])
        self.assert_rejected(expected, archive, "published rows must be nonempty")

    def test_restricted_projection_rows_fail_with_consistent_digests(self):
        for row, error in (
            (ROW | {"publication_state": "not_publishable"}, "ineligible"),
            (ROW | {"ui_status": "disputed"}, "ineligible"),
            (ROW | {"statement_id": ""}, "statement_id"),
            (ROW | {"reviewer_note": "Synthetic reviewer-only note."}, "restricted or unsupported field"),
            (ROW | {"statement_text": "reviewer_internal"}, "restricted or malformed value"),
            (ROW | {"evidence": [{"to_source_id": "source", "private_note": "Synthetic."}]},
             "malformed evidence"),
            (ROW | {"evidence": [{"to_source_id": "source", "original_url": "file:///synthetic.pdf"}]},
             "malformed evidence"),
        ):
            with self.subTest(error=error):
                expected, archive = make_fixture([row])
                self.assert_rejected(expected, archive, error)


if __name__ == "__main__":
    unittest.main()
