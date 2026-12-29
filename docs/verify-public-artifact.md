# Verify a public artifact offline

Use Python 3.11 or later. Obtain the reviewed public v2/schema 1 descriptor
separately from the archive. The descriptor fixes the backend commit, profile,
format, schema, tag, asset name, and three SHA-256 hashes. Keep the archive's
original filename and record its observed tag when you receive it.

```sh
python scripts/verify_public_artifact.py --expected reviewed.json --archive "$archive_path" --observed-tag "$observed_tag"
```

Exit 0 confirms the exact compressed bytes, embedded manifest, and public
projection match the expected descriptor. Exit 1 reports a verification
failure. The verifier reads both files and creates no extracted files.

The descriptor and observed tag must come from your review and delivery
records. A synthetic descriptor is suitable for a local test. A passing
comparison does not establish descriptor approval, snapshot review, or a
release. This command is separate from the website's build and artifact staging.

Run the synthetic checks with the standard library.

```sh
python -m unittest discover -s tests -p test_verify_public_artifact.py -v
```
