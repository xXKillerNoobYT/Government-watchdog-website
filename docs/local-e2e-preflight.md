# Local E2E source-pair preflight

Run `bash scripts/local_e2e.sh --preflight-only` from a clean website checkout,
with `GW_BACKEND_CHECKOUT` selecting a clean backend repository root exactly at
the full commit in the website's `BACKEND_REF` file. This command does not build,
install dependencies, access a registry database or start services.

The preflight rejects malformed pins, missing repositories, repository
subdirectories, backend commit drift, and tracked, staged or untracked source
changes. Ignored runtime outputs are outside Git's release-source check. Output
identifies the full website and backend commits without paths or source content.
`PREFLIGHT_PASS ... integration=NOT_RUN` proves only this clean source pair.
It is not a same-origin E2E pass, public artifact identity or staging clearance.

The normal `npm run e2e:local` entry runs the same mandatory preflight first.
Only then does it inspect the configured database and continue the existing
private-runtime flow. The pin, hosted workflow, artifact profile and service
behavior are unchanged. Existing hosted missing-checkout/database skip
classifiers remain, with database paths omitted. A hosted green skip still
means NOT_RUN; read the authored result and leg summary before accepting it.

For offline regression coverage run:
`node node_modules/vitest/vitest.mjs run test/local-e2e-preflight.test.ts`.
The tests commit synthetic website/backend sources and invoke the actual Bash
entry point with dependency/build/service sentinels. They never use a real
backend database or service. Real pair/runtime acceptance remains separate.

The adjacent public artifact contract is producer-first and separately reviewed:
full backend SHA, public profile, format/schema and canonical public content
SHA256, with the exact canonical tar.gz archive SHA256 recorded separately.
This preflight does not change that consumer, its tag/assets, or `BACKEND_REF`.
