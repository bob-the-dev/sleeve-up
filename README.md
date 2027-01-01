# Sleeve Up

A four-player Commander life counter with a short pregame discussion flow.

## Get started

Requires a Node.js version supported by Vite. Install dependencies with `npm install`, then run `npm run dev` and open the local address printed by Vite.

Name each player (previous names are remembered on this device and each seat defaults to its last name), optionally pick each player's commander via Scryfall (search, choose a version, or reuse a recent one), pick the pod's agreed bracket (1–5), have the Rule 0 conversation, and roll a d20 for every seat while each commander is shown as a 3D card; the highest roll starts once you tap Start. Each player starts at 40 life; tap the left (minus) or right (plus) side of a player's area to adjust their life by 1, or hold it to adjust by 10 (repeating every half second). The current player's area shrinks to a square toward the center of the board, and the pass-turn button appears in the space beside it; its arrow points to the next player clockwise. The round counter on the right edge of the screen goes up each time the turn returns to the starting player. During the game each commander card peeks in from the screen corner nearest its seat; tap it to show it large (sideways) in the middle of the screen, and tap anywhere to put it back.

Every life change is logged. Ending the game (for now with the debug "End game" button in the center of the board) shows the final totals and a play-by-play of who took how much damage or gained life in each turn, plus the raw JSON log.

Use the app in landscape, with two players on each long side of the device. The top two player areas face the players on the opposite side. On touch devices in portrait, a prompt asks you to rotate the device; the browser is not forced to change orientation. Desktop browsers show a centered 19.5:9 landscape view.

Game state is kept in memory and is lost on refresh; only player names and used commanders are remembered (in `localStorage`). Postgame bracket review and additional counters are not implemented yet.

## Checks

- `npm test` runs the focused tests.
- `npm run typecheck` checks TypeScript.
- `npm run lint` runs the linter.
- `npm run build` checks TypeScript and creates a production build.

## Deploy

The app is a static site: `npm run build` outputs `dist/`, with no server or routing rules needed. It is hosted on Cloudflare (Workers & Pages, free tier) connected to the GitHub repo:

- Build command: `npm run build`
- Output directory: `dist`
- Node version: from `.node-version`

`public/_headers` makes `index.html` revalidate on every visit and caches the hashed files in `assets/` for a year.
