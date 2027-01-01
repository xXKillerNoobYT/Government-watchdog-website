# Test a dated public edition in isolation

GWD-4 · W02 · Local engineering check only

Use the website checkout with matching installed dependencies. Supply the external #95
`run` directory containing the sealed `results.json` and its five `wire/*.json`
files, plus a new sibling output directory. Example from the repository root on Windows

```powershell
node --experimental-vm-modules scripts/check-local-reader.mjs ../c1-wire/run ../local-reader-check
node scripts/check-no-direct-exposure.mjs --emitted ../local-reader-check/client
```

The check builds a separate, visibly labeled local entry and a read handler in memory.
It checks the public module list, serves every emitted asset by its exact name, and runs
the package guard. Only then does it read the synthetic inputs from producer
`fd15e2f1f7dc51f848f1685e7c3b58f0bbd2d719`. It executes the emitted JavaScript
in jsdom with an injected Fetch transport. No network listener or fixture import is
needed. The output is test evidence only. Do not publish either output.

## What to inspect

- Browse meetings opens all three towns. The Alpine example has a board and a notice
  before the agenda arrives. The other directories show gaps.
- In Simple or Kanban, the first listing points to page 2. Its corrected version
  points to page 7. A second item on the same PDF retains page 8 when the first
  item is withdrawn and a separately approved replacement is selected.
- Check for updates clears the old view and reads the fixed edition route again.
  Navigation and resuming a suspended page also require fresh reads. The check
  delays both a server read and a client response. Neither may bring back retired
  rows after the newer selection is known.
- A withdrawn edition, a missing edition and an unavailable service have distinct
  messages. There is no client copy to fall back to. An already displayed page
  learns about changes on the next read. There is no background update channel.

## Boundary for the next integration

The [W01 adapter](public-edition-response.md) expects a qualified server-side selector.
In this exercise its monotonic counter changes on **every** selected revision or
suppression change. An unstable counter allows one fresh read. A second change
or invalid checkpoint fails closed. This counter exists only in the test process.
The backend must serialize the final decision with the current pointer and durable
withdrawals, including after a restart or rollback. Pointer generation alone cannot
stand in for a withdrawal checkpoint.

The production entry, reviewer Worker, release package and Sites bindings remain unchanged.
A release still needs independent exact-version review, a qualified selection service,
approved records, a schema-only D1 rehearsal with rollback, anonymous route and
isolation checks on the actual package, and visual and live acceptance.
