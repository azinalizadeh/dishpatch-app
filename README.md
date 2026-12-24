# Dishpatch — Features 1–6

Create a potluck board and get separate guest and private host links. The create and share screens follow the supplied root `mockup.html` and design specification (the referenced `design/` folder was not present).

## Run

Requires Node.js 22.13 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:3000. `npm start` runs the same server. No build, database service, or environment file is required. Set `PORT` to change the port. For an HTTPS deployment, set `COOKIE_SECURE=true`. Links use the browser's current origin; localhost links only work on your computer, so use a reachable deployed address when sharing across devices.

## Included

- Responsive create/share screens, system dark mode, locally served fonts.
- Title, future date/time, optional location, host name, and five category counts (0–12 each, 1–40 total).
- Shared Zod validation, accessible inline errors, keyboard steppers, submitting and retry states.
- SQLite persistence in `data/dishpatch.sqlite`, actual slot records, and a five-boards-per-hour/IP limit.
- Separate random guest and host links. Only a hash of the private host token is stored. The host link is shown once, held only in page memory, and protected by a leave warning until copied.
- Clipboard copy with a manual selection fallback; host authentication via HttpOnly cookies, including another browser through the saved private link.
- Host-token removal from the address bar, authenticated share-screen reloads without redisplaying the private link, generic not-found behavior.
- Expired records are cleaned up on startup and hourly, 14 days after the event.

Guest invite links show the event preview and a name/dietary-needs form matching the mockup. Guests join without an account, and their name and optional needs are saved in SQLite with an HttpOnly session cookie. Returning guests go straight to the live board. Existing databases are migrated automatically, preserving sessions and saved links.

Names are trimmed and unique per board without regard to case (including the host's name). The 100-person limit includes the host; simultaneous joins cannot exceed it. Duplicate names show an inline error, and full boards show a clear banner. Invalid, wrong, rotated, or expired invites return the same 404 `INVITE_INVALID` response and generic not-found screen. Expiry follows the existing retention period: 14 days after the event.

After joining, guests see the same live board hosts open through their private link: event details, category counts, dashed open slots, claimed sticker cards (dish, owner and tags), and a guest list. The layout follows the mockup with three columns of slots on desktop and two on mobile, dark mode, loading/retry states, and throttled screen-reader announcements. The guest list sits below the slots on smaller screens.

To try live updates, create a board, save your host link, and choose "Go to the board". Open the guest invite link in a different browser or private window and join. Both boards update their guest list and "Live · N here" connection count automatically. Disconnect one browser, join another guest, and reconnect to see catch-up without refreshing.

Joined guests can click an open slot, enter a dish name (1–60 characters), choose dietary tags, and claim it. Each guest can bring up to three dishes. Their cards have a release button with a confirmation dialog. Both actions update other open boards live, including the category and overall counts. The claim dialog is a centered modal on desktop and a bottom sheet on mobile, with keyboard focus handling, optimistic cards, rollback and retry errors. Claims pause while disconnected.

To try the race, open the same free slot's dialog in two joined browsers, then claim it in one. The other dialog names the guest who just took it. Simultaneous submissions also produce exactly one winner. Guests can only release their own claims; hosts can remove any claim on an unlocked board.

Open the saved private host link, then choose **Host settings** on the board (also available on mobile). The settings screen follows the supplied mockup, with system dark mode and responsive cards. Hosts can lock/unlock the board, add or remove empty slots in all five categories, rotate the guest invite, and delete the board. Slot counts stay within 0–12 per category and 1–40 overall. Claimed slots must have their claim removed first, using the × button on the board and its confirmation dialog.

Locking broadcasts to every viewer: open slots become Closed, release buttons disappear, open claim dialogs close, and the API rejects claims/releases and slot edits with `423 BOARD_LOCKED`. Unlock before adjusting slots or removing a claim. New invites invalidate the old invite immediately while existing participant sessions keep working. The new link appears inline with Copy and a manual clipboard fallback. Delete requires typing the exact event name; it removes the board, slots, claims, participants, sessions and durable event history. The deleting host returns to the create screen with a confirmation toast, and other connected viewers see the generic not-found screen.

Host actions are authorized on the server with the board's host session. Guest requests receive `403 HOST_ONLY`; guest visits to `/events/:eventId/host` show the same generic not-found screen as unknown routes and invalid private host links. Private host tokens are exchanged for a session and removed from the address bar. The existing database is migrated automatically to add the persistent lock state.

Host API: `PATCH /api/events/:id` with `{locked}`, `POST /api/events/:id/invite/rotate`, `POST /api/events/:id/slots` with `{category}`, `DELETE /api/events/:id/slots` with `{category}` (removes an empty slot), or `DELETE /api/events/:id/slots/:slotId` for a particular empty slot. `DELETE /api/events/:id` requires `{title}` matching exactly. Host claim removal uses the existing claim DELETE endpoint. Slot edits and lock events use the existing durable live journal and transactional checks.

Dietary coverage compares each listed need with claimed dish tags. Vegan dishes also count as Vegetarian and Dairy-free; guest needs are counted as selected. A need is Gap when no dishes fit, Thin when there is no compatible main or only one compatible dish, and Covered when there is a compatible main plus another compatible dish. Rows sort by Gap, Thin, then Covered, with guest count breaking ties. Coverage does not estimate serving quantities or infer any other dietary suitability.

Desktop boards show a coverage card with a Details link. Mobile boards show a coverage summary with a See coverage link. The full `/events/:eventId/coverage` screen shows guest/dish counts, status text, bars and the rules, with an empty state when nobody lists needs. Both screens update from the existing live stream as guests join and claims change, including reconnect catch-up and optimistic rollback. Open slots suggest the highest-priority unmet need; Thin needs missing a main only suggest main slots. Selecting compatible tags in the claim dialog previews the gap that dish would help fill.

To try coverage, join in another browser with Vegan selected, then claim a Vegan side: coverage changes from Gap to Thin ("No vegan main yet"). Claim a Vegan main to make it Covered, then release it to see Thin return live on the board and coverage screen.

`POST /api/events/:id/slots/:slotId/claim` accepts `{dish,tags}` and `DELETE` on the same route releases the current participant's claim. Both require the board's session cookie. Capacity checks and mutations run in a SQLite transaction; the unique slot key prevents double claims, and existing triggers publish the durable live events in that transaction. Errors include `409 SLOT_TAKEN`, `409 CLAIM_LIMIT`, and `403 NOT_OWNER`.

## Live transport

The authenticated snapshot (`GET /api/events/:id`) includes participants, individual slots/claims, the current participant ID, and a per-board sequence cursor. `GET /api/events/:id/stream?since=:seq` uses Server-Sent Events with a 3-second retry. Browser retries use `Last-Event-ID` ahead of the original query cursor. Database triggers record mutations and their sequence in the same transaction; the single-instance broadcaster checks the durable journal every 100 ms. Presence is sent on connection changes and every 4 seconds.

The last 500 events per board are retained, including across server restarts. The client ignores duplicates, applies ordered changes, and reloads its snapshot on a sequence gap or `resync`. Subscription replays changes made between fetching the snapshot and opening the stream. After a 2-second disconnect, the banner says "Connection lost. Reconnecting…" and open slots say "Paused"; existing cards stay visible. A heartbeat watchdog handles silent connection loss. Authentication is checked on connection and while streaming; removed access or expired/deleted boards go to the generic not-found screen. Reverse proxies must allow streaming without response buffering.

## Structure and checks

`apps/api/server.js` serves the API and static app. `apps/web/` holds the frontend. `packages/shared/` holds validation. `tests/` holds API and browser checks.

```sh
npm test
npx playwright test
```

Browser tests require a Playwright Chromium installation (`npx playwright install chromium`). The browser tests start an isolated test server and use a temporary database. The server is intended for a single instance; rate limiting uses the direct socket IP, not untrusted forwarding headers.

To use an already installed Google Chrome in PowerShell, run `$env:PLAYWRIGHT_CHANNEL='chrome'` before `npx playwright test`. This is the browser used to verify this feature.
