# Government Watchdog agent instructions (Website)

## Work routing

- Use the existing focused website chat for reader experience, accessibility, frontend integration, and website tests. Keep implementation in its assigned issue and worktree. Coordinate cross-repository contracts through the orchestration chat instead of starting a competing writer.
- One Government Watchdog orchestration chat owns the existing project schedule across backend and website. It assigns bounded work to the existing focused chats, resolves dependencies, and records the consolidated result. Do not create separate polling or delivery schedules in the focused chats. Confirm the incumbent chat before moving an existing schedule.
- [BoardMark GWD](https://app.boardmark.ai/p/GWD) is the feature and priority list. Link feature cards to execution issues; do not duplicate the technical backlog there.
- GitHub Issues are the implementation and defect list: [backend issues](https://github.com/xXKillerNoobYT/Government-watchdog/issues) and [website issues](https://github.com/xXKillerNoobYT/Government-watchdog-website/issues). Link the issue to the feature, tests, and reviewable changes. GitHub remains authoritative for code and reviewed contracts.
- Start project research in the [Government Watchdog planning and evidence notebook](https://app.notion.com/p/3d9a776a198d8103bc8deb1ba719082b), especially “Record routing — detailed Government Watchdog plan.” Use Notion for plans, decisions, evidence and history; do not turn it into another backlog.

## Daily development evidence

The orchestration chat should move one eligible issue toward a tested change or reviewable patch per Mountain calendar day. Compare commit logs on the relevant main and authorized active branches with the previous audit baseline; record the starting and ending SHAs, changed behavior, linked issue, and test evidence. Label an uncommitted patch separately. A status check, repeated unchanged test, or board update alone is not development. If a delivery routine only checks, flag the blocker and either advance the smallest in-scope change or recommend a narrower schedule. Do not count blocked days as completed.

Preserve existing ownership and worktrees, stop/hold decisions, protected usage limits, and independent test, review, and release gates. These instructions do not grant merge, deploy, spending, credential, public release, or schedule-creation authority.
