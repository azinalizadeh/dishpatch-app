# Dishpatch

A live potluck board that helps everyone bring something to the table.

Create an event, share one invite link, and let guests claim dishes without creating an account. Everyone sees the menu update live, while dietary coverage highlights what is still missing.

![Dishpatch live board design](design/screens/board.png)

## Features

- **Plan the menu:** set up slots for mains, sides, salads, desserts, and drinks.
- **Invite without accounts:** guests join with a name and optional dietary needs.
- **Coordinate live:** claims and guest arrivals appear without refreshing; simultaneous claims have one winner.
- **See dietary gaps:** coverage compares guests' needs with dish tags and suggests what would help.
- **Host controls:** lock the board, adjust slots, remove claims, replace the invite link, and delete the event.
- **Responsive design:** light and dark themes, keyboard controls, and locally served fonts.

## Design

Inspired by kitchen sign-up sheets and recipe cards: pale sage backgrounds, basil green controls, saffron accents, and category-coloured dish stickers. These images are design mockups with illustrative content.

| Create a board | Dietary coverage |
| --- | --- |
| ![Create board](design/screens/create.png) | ![Dietary coverage](design/screens/coverage.png) |

| Mobile board | Dark theme |
| --- | --- |
| ![Mobile board](design/screens/board-mobile.png) | ![Dark board](design/screens/board-dark.png) |

Explore the [design folder](design/README.md), [product brief](01-product.md), [user flows](02-user-flows.md), and [design system](03-design.md).

## Run locally

Requires **Node.js 22.13 or newer**.

```sh
npm install
npm run dev
```

Open **http://localhost:3000**. `npm start` runs the same server. No build step or separate database service is needed. SQLite data is created automatically in `data/dishpatch.sqlite` and is excluded from Git.

Create a board, save the private host link, then share the guest invite. To join as another person locally, open the invite in a private browser window. Localhost links only work on your own computer.

## Implementation

Vanilla JavaScript and CSS power the frontend. A Node.js HTTP server serves the application and API, with SQLite persistence, shared Zod validation, cookie-based sessions, and Server-Sent Events for live updates. A durable event journal lets clients catch up after reconnecting. Boards expire 14 days after the event.

```text
apps/api/          HTTP API, SQLite storage, and live event transport
apps/web/          Browser application and styles
packages/shared/   Input validation and dietary coverage rules
design/            Clickable mockup and screen images
tests/             Automated API and browser checks
```

The server runs as a single instance. Set `PORT` to change the listening port and `COOKIE_SECURE=true` when deploying behind HTTPS. Reverse proxies must support unbuffered event streams.

## Development

```sh
npm test
npx playwright install chromium
npx playwright test
```

Browser checks use an isolated database. Generated reports, local databases, and dependencies are excluded from the repository.
