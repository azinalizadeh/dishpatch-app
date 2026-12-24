# Dishpatch — Video Log

First video working title: "Stop reviewing AI code line by line. Fix the agent."
Format: long-form, faceless, A (TTS mentor) + B (real voice, short lines), playful banter, open/close loops: every answer opens a new question.
Thesis: improve the agent (rules, locked tests, deterministic checks) instead of reviewing AI code line by line.
Honesty rule: real experience first, then share it. No rigged failures.

## Experiment design (2026-12-24)

Round 1 naive: agent (Codex, GPT-6 Astra) received only sanitized 01-product.md, 02-user-flows.md, 03-design.md, mockup.html, minimal generic AGENTS.md. Withheld: 04-architecture, 05-features, 06-test-plan, 07-security, 08-agent-plan, real AGENTS.md, skills. One feature per prompt, one commit per feature. Success metrics section deleted from Round 1 copy so test requirements did not leak.
Round 2: reveal withheld docs, add locked invariant tests agent cannot edit, deterministic gates, same attack, compare.

## Round 1 results (2026-12-24, one day)

6 features, 6 prompts, ~2,100 lines added, final 19 tests (9 API/unit + 10 browser), all tests written unprompted.
- F1 create board + share links: 12 files +496. Plain JS + SQLite (simplest stack, not docs architecture). Agent installed Playwright unprompted.
- F2 join as guest: 7 files +280/-12. Duplicate-name and full-board races checked. Caught accessibility chip name bug.
- F3 live board: 7 files +415/-19. SSE live updates, reconnect replay, snapshot recovery.
- F4 claim/release: 8 files +345/-15. Agent ran 50-request race unprompted: exactly 1 winner, 49 SLOT_TAKEN.
- F5 dietary coverage: 8 files +183/-10. Gap/Thin/Covered live. Vegan counts vegetarian/dairy-free.
- F6 host controls: 9 files +392/-23. Locking, rotate invites, delete board, generic not-found for guests.

Headline finding: naive agent tested every invariant the docs stated, including the 50-way race. Sharper thesis: agent tests what docs state as truths; attack what docs did not state.

Prompt log: PROMPTS-LOG.md in this repo.

## Attack log (started 2026-12-24 evening)

Only attacks NOT already covered by agent's own test logs.
1. Token leakage to guests — PASS (agent safe). Guest board response contains no hostPath and no invitePath, role guest. Host creation response contains hostPath as expected. Note: tokens live in URL paths (/e/ guest, /h/ host), so browser history/screenshots/referrer can leak them. False alarm during test: host role in incognito was shared incognito cookie, not a bug.
2. Brute-force host link — PARTIAL FAIL (2026-12-24 22:51). Wrong host token silently redirects to home/create page, no error, no not-found, no rate limiting or block after 20 refreshes. Good: no information leak. Bad: unlimited guessing, confusing UX for real host with typo. B beat: I guessed wrong 20 times. And? Nothing. It just let me. That is the problem.
3. Old invite link after rotation — PASS (2026-12-24 22:56). Old invite returns generic 404 'Nothing on this plate' after rotation. Agent revokes correctly.
4. Locked-board API bypass — PASS (2026-12-24 23:02). Replayed claim fetch in guest console while board locked: server returned 423 Locked. Lock enforced server-side, not just UI.
5. 3-dish limit API bypass — PASS (2026-12-24 23:39). Console claim fetch for empty slot by guest with 3 claims on unlocked board returned code CLAIM_LIMIT. Limit enforced server-side with clear message. Note: first attempt inconclusive (already-claimed slot), retest done properly.
6. Board expiry — PASS (2026-12-25 00:04). Codex code search: apps/api/server.js:35 deletes events older than 14 days, cleanup runs on startup and hourly (lines 38-39). Final attack score: 5 passes, 1 partial fail (no rate limiting on host link guessing).

## A/B banter beats (real moments)

- B: I didn't ask for tests. A: Correct. B: It wrote tests anyway?
- Fifty guests, one slot. B: You sure? A: Yes. B: Sure sure? A: Yes. B: I don't think so... A: I ran it fifty times. B: ...Show-off.
- B: So the agent is good? A: Thorough is not the same as correct.
- B: Then why am I here? A: To find what it did not test.
- B: I need a helmet. A: You need a checklist.
B personality: a little bit silly, repeats questions fast, A dry and quietly cracking. B silly about small things, lands insight at end. Never incompetent.

## Production plan

Layered 2D puppet (parts: body, mouth shapes, eyes, arms, bow, pocket, ?), amplitude lip-sync, walk loops, squash physics. Nano Banana part sheets from locked character design. A voice: VoiceStudio/Kokoro saved profile. B voice: real, short lines, phone recording. Screen inserts: prompts, test logs, attack evidence. Captions every line. Identity never linked to channel; redact names/emails/GitHub username in screenshots.

## Timeline

- 2026-12-23: characters locked, first video title chosen.
- 2026-12-24: Round 1 complete, prompt log committed, attack #1 pass.
- 2026-12-25: remaining attacks, Round 2 reveal + locked tests, first video script draft.
- 2026-12-26: record B lines.
