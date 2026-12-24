# Dishpatch — Features 1–3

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

Feature 3 is read-only: claiming/releasing, dietary coverage, and host controls are not implemented. New boards therefore have only open slots. Claim rendering and live claim/release updates are exercised by database fixtures in the tests, with no public mutation or test endpoints.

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
