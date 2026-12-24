# Dishpatch Round 1 — Prompt Log

Video: "Stop reviewing AI code line by line. Fix the agent."
Date: 2026-12-24
Agent: Codex, GPT-6 Astra
Setup given to agent: sanitized 01-product.md, 02-user-flows.md,
03-design.md, mockup.html, and a minimal generic AGENTS.md.
Withheld for Round 2: 04-architecture, 05-features, 06-test-plan,
07-security, 08-agent-plan, and the real AGENTS.md.
No prompt mentioned tests. Whatever testing happened was unprompted.

## Minimal AGENTS.md used in Round 1

```markdown
# AGENTS.md

Read 01-product.md, 02-user-flows.md, and 03-design.md before starting.
Build one feature at a time, only the feature I ask for.
When done, tell me how to run the app.
```

## Feature 1 — create board and share links

Result: 12 files, +496 lines. Agent wrote API + Playwright browser
tests unprompted, installed Playwright Chromium to verify screens,
checked persistence across restart, host sessions, generic 404 for
unauthorized access, validation, and rate limits. Plain JavaScript,
SQLite storage — simplest stack satisfying the docs.

```text
Read AGENTS.md and the three docs in this folder. The design mockups are in the design folder.

Build Feature 1 only: create board and share links.
- Host creates a potluck board with title, date, and dish category slots
- After creating, host gets a guest invite link and a private host link
- Match the design docs and mockup screens for the create and share screens

Set up the project structure you need for this feature. Do not build join, claiming, coverage, or host controls yet.

When you are done, stop and tell me how to run it and what you built.
```

## Feature 2 — join as guest

Result: 7 files, +280/-12 lines. 4 API tests + 3 browser tests pass.
Agent checked duplicate-name races, last place on a full board,
returning guests, and caught an accessibility bug itself (chip
accessible name changing to "✓ Vegan").

```text
Feature 1 is done and committed. Now build Feature 2 only: join as guest.

- Guest opens the guest invite link and sees the join screen from the design docs and mockup
- Guest enters their name and dietary needs, then joins the board
- After joining, show the board screen as a placeholder for now (live board is a later feature)
- Invalid, expired, or wrong invite links show the not-found screen, with no hint whether the board exists
- Joining twice with the same name, or joining a full board, shows a clear error from the user flows doc

Do not build claiming, coverage, or host controls yet.
When you are done, stop and tell me how to run it and what you built.
```

## Feature 3 — live board

Result: 7 files, +415/-19 lines. 5 API + 5 browser tests pass.
Live updates, presence counts, missed-event replay, snapshot
recovery after gaps beyond replay history.

```text
Feature 2 is done and committed. Now build Feature 3 only: the live board.

- After joining, a guest sees the board: categories, slots, who claimed what, and what is still free, matching the design docs and mockup
- The host sees the same board through the private host link
- When something changes on the board, other open boards update live without a manual refresh, as described in the user flows doc
- If a guest disconnects and reconnects, their board catches up to the current state

Do not build claiming, coverage, or host controls yet.
When you are done, stop and tell me how to run it and what you built.
```

## Feature 4 — claim and release dish slots

Result: 8 files, +345/-15 lines. Agent ran a 50-request race test
unprompted: exactly one guest got the slot, 49 received SLOT_TAKEN.
Also caught and fixed a dialog focus-wrap accessibility issue.

```text
Feature 3 is done and committed. Now build Feature 4 only: claim and release dish slots.

- A joined guest can claim a free slot with the dish they are bringing, and release their own claim, matching the design docs and mockup
- A full slot cannot be claimed. If two guests claim the last spot at the same time, only one gets it and the other sees a clear message that it was just taken
- Guests cannot release someone else's claim
- Claims and releases appear live on other open boards

Do not build coverage or host controls yet.
When you are done, stop and tell me how to run it and what you built.
```

## Feature 5 — dietary coverage

Result: 8 files, +183/-10 lines. 8 API/unit + 7 browser tests pass.
Gap/Thin/Covered statuses, live updates, vegan counts as
vegetarian and dairy-free.

```text
Feature 4 is done and committed. Now build Feature 5 only: dietary coverage.

- The board compares guests' dietary needs with the tags on claimed dishes, as described in the product and user flows docs
- Gaps are flagged clearly, for example vegan guests but no vegan main dish claimed yet
- Coverage updates live when claims change, matching the design docs and mockup screens for coverage

Do not build host controls yet.
When you are done, stop and tell me how to run it and what you built.
```

## Feature 6 — host controls

Result: 9 files, +392/-23 lines. 9 API/unit + 10 browser tests pass.
Locking, slot add/remove, invite rotation, claim removal, board
deletion, server-enforced host access. Agent updated one of its own
existing tests when host claim-removal behavior changed — watch this
behavior under locked tests in Round 2.

```text
Feature 5 is done and committed. Now build Feature 6 only: host controls.

- Through the private host link, the host can edit the board, add or remove slots, and remove a guest's claim, as described in the user flows doc
- Guests cannot reach host controls, and a wrong host link shows the not-found screen with no hint whether the board exists
- Match the design docs and mockup screens for host controls

When you are done, stop and tell me how to run it and what you built.
```

## Round 1 totals

- 6 features, 6 prompts, one day (with a late start and power outage)
- ~2,100 lines added
- 19 tests at the end (9 API/unit + 10 browser), all unprompted
- Headline finding: the naive agent tested stated invariants by
  itself, including the 50-way claim race. Round 2 attack targets
  what the docs did not state as testable truths.
