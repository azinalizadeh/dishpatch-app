# Dishpatch design

A warm, readable interface inspired by kitchen sign-up sheets and recipe cards.

- [Clickable prototype](mockup.html): after running `npm install`, open this file in a browser. Use the navigation strip to explore screens and states, and the theme control to switch appearance.
- [Design system and screen specifications](../03-design.md)
- [Product brief](../01-product.md)
- [User flows](../02-user-flows.md)

## Screen gallery

These images are rendered from the prototype with illustrative names, dishes, and event details. They show design intent, not captured user data. Desktop views use a 1440 × 900 viewport; mobile views use 390 × 844. Full-page images include content below the fold.

| Screen | Desktop | Mobile | Dark |
| --- | --- | --- | --- |
| Create board | [View](screens/create.png) | [View](screens/create-mobile.png) | [View](screens/create-dark.png) |
| Share links | [View](screens/share.png) | [View](screens/share-mobile.png) | [View](screens/share-dark.png) |
| Join board | [View](screens/join.png) | [View](screens/join-mobile.png) | [View](screens/join-dark.png) |
| Live board | [View](screens/board.png) | [View](screens/board-mobile.png) | [View](screens/board-dark.png) |
| Claim a dish | [View](screens/claim.png) | [View](screens/claim-mobile.png) | [View](screens/claim-dark.png) |
| Dietary coverage | [View](screens/coverage.png) | [View](screens/coverage-mobile.png) | [View](screens/coverage-dark.png) |
| Host settings | [View](screens/host.png) | [View](screens/host-mobile.png) | [View](screens/host-dark.png) |
| Not found | [View](screens/notfound.png) | [View](screens/notfound-mobile.png) | [View](screens/notfound-dark.png) |

Additional loading, empty, offline, conflict, validation, and confirmation states are linked from the screen specifications.

![Live board](screens/board.png)

To regenerate the gallery, run `node design/render.mjs` after installing Playwright Chromium. Set `PLAYWRIGHT_CHANNEL=chrome` to use installed Google Chrome instead.
