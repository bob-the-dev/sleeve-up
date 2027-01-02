# Sleeve Up

A four-player Commander life counter with a short pregame discussion flow.

## Get started

Requires a Node.js version supported by Vite. Install dependencies with `npm install`, then run `npm run dev` and open the local address printed by Vite.

The home page links to the life counter at `/play` and offers looping, read-only walkthroughs for color schemes, partners, Backgrounds, commander damage, poison and undo. The partner and Background walkthroughs randomly choose from five distinct popular pairs each, favoring Secret Lair printings where available. Other seats use random cards from Scryfall's first 100 EDHREC-ranked commanders; images must load before playback. Choose a walkthrough, pause or replay it, or advance one step at a time; reduced-motion users start paused. The portrait phone preview rotates the landscape board and the page remains scrollable. Its illustration is a placeholder. You can also open or refresh `/play` directly to resume a saved game.

Choose one of ten four-seat color combinations from the Dictionary of Color Combinations, then name each player (previous names are remembered on this device and each seat defaults to its last name), optionally pick each player's commander via Scryfall (search, choose a version, or reuse a recent one; a commander with Partner, Partner with, Friends forever and the like, Choose a Background, or Doctor's companion gets a follow-up step to add its partner, background or Doctor), pick the pod's agreed bracket (1–5), have the Rule 0 conversation (where you can also switch damage tracking off to use only + and −), and roll a d20 for every seat as the dice enter from off screen and each 3D commander card slides in from its seat’s outer screen edge; the highest roll starts once you tap Start. Each player starts at 40 life; tap the leftmost quarter (minus) or rightmost quarter (plus) of a player's area to adjust their life by 1, or hold it to adjust by 10 (repeating every half second). The plus and minus icons are always white. The current player's area shrinks to a square toward the center of the board, and the pass-turn button appears in the space beside it; its arrow points to the next player clockwise. The round counter on the right edge of the screen goes up each time the turn returns to the starting player. During the game each commander card peeks in from the screen corner nearest its seat; tap it to show it large in the middle of the screen, and tap anywhere to put it back. On phones the enlarged card points toward the lower short edge, using motion permission when needed; the rotate button is a manual fallback. In desktop landscape it points right. A second commander is fanned out behind the first; tap it (or the round switch button) in the large view to bring it to the front (the order changes everywhere). The life-counter label shows the frontmost commander, excluding Backgrounds. Quick taps on the same player (less than 2 seconds apart) count as one life change, with the running total shown above their life; Undo, below the pass button, reverts the last life change, damage or turn pass, as far back as the start of the game, and a short message in the middle of the screen says what was undone (e.g. "Ann undid 3 poison to Bo").

What sets Sleeve Up apart is the damage menu: tap the sword on your area to deal damage, and each other area shows a carousel of trackers in order: combat (sword), non-combat (lightning), commander damage (crown), and poison (flask). Tap "Hit yourself?" on your own area to reveal your trackers for that damage session. The chevrons move between pairs of trackers; embedded red and green meters show progress toward lethal commander damage and poison, turning gray if the player is knocked out. The life total stays visible beneath the trackers without blocking their controls. Commander and combat damage can only be dealt on your own turn (only the active player attacks); off turn you get non-combat damage and poison. Commander, combat and non-combat damage lower life; 21 commander damage from one commander (partners count separately; commander damage is dealt by the front card, and a Background never deals it), 10 poison, or 0 life knocks a player out (their area then only shows why they are out, and they are skipped when passing). Tap the X in the middle to close it.

The edge indicators remain visible above cards and dialogs; during damage mode, the current turn and damage source are both shown.

The starting roll is confirmed with the sword-icon button. When the active player is eliminated, the turn automatically advances to the next surviving player. For damage entered in the damage menu, the pass waits until the menu closes, so lethal over-presses can be corrected. The active player can also choose Scoop from ☰. Undo restores the eliminated player and their turn; if nobody survives, the turn stays put.

Open Settings from the Sleeve Up wordmark and turn off 3D visuals for flat life areas and commander cards. Starting-player results then appear immediately as random numbers from 1 to 20, without animated dice. Switch 3D back on in Settings; the choice is remembered on this device and also applies to the walkthroughs. Settings contains device preferences; ☰ contains game actions. While 3D loads, the board shows a loading screen instead of flashing the flat design.

Text and controls on player colors stay white, with dark shadows for contrast.

Every life change, damage instance, scoop and turn pass is logged. Ending the game (for now via "End game" in the ☰ menu below the active player's Pass and Undo buttons) shows the final totals and a play-by-play, plus the raw JSON log. Eliminated players appear in gray with the round and who eliminated them. Unattributed life loss shows "Cause unknown", while a scoop is labeled "Scooped". The sole surviving player is marked as the winner; if there is no sole survivor, no winner is inferred.

For debugging, every button press, game action and undo (with what it reverted) is also recorded in a separate debug log on the device (the last 1000 events). Copy it from Settings → Copy debug log, download it as JSON from the game summary, or use `sleeveUpLog.events()` / `sleeveUpLog.download()` in the browser console.

The board is always landscape, with two players on each long side of the device. In portrait, it rotates 90° to fill the screen; the setup and postgame summary stay upright and adapt to the screen. Life totals and damage tracker values use Blinker SemiBold. Commander cards are rendered in 3D inside square-cornered, matte, subtly scuffed sleeves with a Sleeve Up back, each card sitting slightly askew in its sleeve. The top two player areas face the players on the opposite side. Desktop browsers show a centered 19.5:9 landscape view on the app's pinstriped background, with commander cards free to extend past it. On desktop the inactive areas are no taller than the width of the active player's square.

A game in progress is saved in `localStorage` after every change and resumes automatically when you return to `/play`; the isolated walkthroughs never change it. Ending the game clears it. A saved game that no longer matches what the current version supports is discarded and a new game starts. Player names and used commanders are remembered there too. Player and commander names share one line and stay white regardless of the seat color. Postgame bracket review and additional counters are not implemented yet.

## Checks

- `npm test` runs the focused tests.
- `npm run typecheck` checks TypeScript.
- `npm run lint` runs the linter.
- `npm run build` checks TypeScript and creates a production build.

## Deploy

The app is a static site: `npm run build` outputs `dist/`. It is hosted on Cloudflare (Workers & Pages, free tier) connected to the GitHub repo:

- Build command: `npm run build`
- Output directory: `dist`
- Node version: from `.node-version`

Cloudflare Pages' SPA fallback serves `index.html` for `/play` without changing the address. Do not redirect or proxy `/play` to `/index.html`: Cloudflare canonicalizes that URL to `/`. Other static hosts need an equivalent SPA fallback. `public/_headers` makes the HTML routes revalidate on every visit and caches the hashed files in `assets/` for a year.
