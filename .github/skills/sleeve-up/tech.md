# Technology

## Stack

- React and TypeScript for the interface and game state, built with Vite (scaffolded from the `react-ts` template).
- A client-only single-page app; no backend or account system.
- Vitest with Testing Library (jsdom) for tests, oxlint for linting.
- Fonts are loaded from Google Fonts in `index.html` (Roboto, BBH Bartle) with local fallbacks.

Commands: `npm run dev`, `npm test`, `npm run build` (type-check plus Vite build), `npm run lint`, `npm run typecheck`.

## Implementation

- `src/game.ts` holds a pure reducer. `GameState` has `phase` (`players` → `commanders` → `bracket` → `rule-zero` → `roll` → `game` → `ended`), the agreed `bracket`, four `players` (id, name, `commander: Commander | null`, life 40), `activePlayer`, `startingPlayer`, `round`, and `log: LifeEvent[]`. Invalid transitions return the state unchanged.
- Select the starting player uniformly at random from the four players and show it before entering the game. If individual dice rolls are added, handle ties explicitly.
- Life adjustments and turn passing are independent actions. Passing wraps to the first seat after the last, and increments `round` when the turn returns to `startingPlayer`. Life may go below zero.
- `LifeEvent` is `{ round, turnPlayer, player, amount, lifeBefore, lifeAfter, at }` (`at` is an ISO timestamp passed with the `adjust-life` action so the reducer stays testable). `adjust-life` is only accepted in the `game` phase with a non-zero amount. Consecutive changes to the same player in the same round and turn merge into the last entry; a net of zero removes it. `end-game` moves `game` → `ended`; `new-game` resets from `ended`.
- `set-names` (only in `players`) validates the names with `namesError` (non-empty, at most 20 characters, unique) and stores them cleaned. All name comparisons go through `nameKey` (`cleanName`: trim and collapse whitespace, then NFC-normalize and lowercase); use it for any new name comparison. `src/nameHistory.ts` keeps `{ names, seats }` in `localStorage` under `sleeve-up:names`: previously used names (most recent first, at most 30, one spelling per `nameKey`, deduplicated on load and save) and the last name per seat. "Player 1"–"Player 4" are never stored. History is saved when the names step is confirmed and reloaded for a new game.
- `set-names` moves to `commanders`. `set-commanders` (only in `commanders`) takes one `Commander | null` per seat and moves to `bracket`.
- `src/scryfall.ts` calls the Scryfall API directly from the browser (CORS allowed; browsers cannot set the User-Agent, so only `Accept: application/json` is sent). Search: `/cards/search?q=<query> is:commander game:paper&unique=cards&order=edhrec`. Versions: `q=oracleid:<id> game:paper&unique=prints&order=released&dir=desc`. A search without matches returns 404, treated as no results. `toCommander` always uses the front face: `card_faces[0].name` and `card.image_uris ?? card_faces[0].image_uris` (double-faced cards have no top-level `image_uris`). A `Commander` stores the printing `id`, `oracleId`, front-face `name`, set info and image URLs.
- `src/commanderHistory.ts` keeps `Commander[]` in `localStorage` under `sleeve-up:commanders` (most recent first, one per `oracleId`, at most 30, validated on load); saved when the last commander sub-step is confirmed.
- `src/CommanderPicker.tsx` debounces searches (300 ms, at least 2 characters, 20 results), aborts stale requests with an `AbortController`, and lets Enter pick the top result instead of submitting the step. Tests stub `fetch`.
- `bracket` is a number from 1 to 5; `src/brackets.ts` holds each bracket's `name`, one-line `summary` and `expectations` list (WotC beta, December 14, 2026), shown in the picker.
- `rollD20s(count, random)` rolls a d20 per seat and rerolls everyone until the highest result is unique. The `roll` action takes the `rolls` array, validates it (length, 1–20, unique highest, only once), stores it in `rolls`, and sets `activePlayer` to the highest seat. `start-game` then makes that seat the starting player.
- `src/App.tsx` renders one board screen for the names, commanders, bracket, Rule 0, roll, and game phases, plus the summary. The setup steps are a `role="dialog"` modal over the board, which is `inert` while it is open. The roll reveal is UI-only: an effect scrambles unrevealed seats every 70 ms with `rollD20s` (kept in state to keep render pure) and reveals each seat on a timer; `prefers-reduced-motion` skips the animation. Tests use fake timers to advance the reveal. `src/styles.css` holds all styling.
- Layout: the board is a fixed 2×2 CSS grid and a size container. The active card's width shrinks to the cell height (`(100cqh - gap) / 2`), pinned toward the board center, and only the width transitions. The pass button lives in a grid item in the active player's cell, filling the space left beside the square. The top seats and their pass zone are rotated 180°. Life totals size from board container units so every total is the same size.
- Landscape and desktop: on portrait touch devices show a rotate prompt; on hover/fine-pointer devices center a 19.5:9 `.app-frame`. `:root` defines `--frame-w`/`--frame-h` (the viewport on touch devices, the 19.5:9 frame on desktop) and sets `font-size: min(var(--frame-h) / 23.4375, var(--frame-w) / 41)`; `.app-frame` has `height: var(--frame-h)` and the game and summary screens fill it with `height: 100%`. Size everything else in `rem`.
- `src/useGameInputLock.ts` is active only in the `roll` and `game` phases. It adds `html.input-locked` (CSS: `touch-action: none`, `user-select: none`, no callouts or overscroll, `overflow: hidden`), sets the viewport meta to `maximum-scale=1, user-scalable=no`, and cancels gesture, touchmove, dblclick, contextmenu, selectstart, dragstart, Ctrl/⌘-wheel, and zoom-key events for iOS Safari, which ignores `user-scalable=no`. Everything is restored on unmount.
- Respect `prefers-reduced-motion` for the card and pass button animations.
- Avoid premature backend, networking (other than Scryfall), persistence, or extra game-counter abstractions.

## Next steps

1. Revisit the open product and design decisions (undo for accidental changes, persistence and reset, player labels).
2. Plan the postgame bracket review once the core life tracking is settled.

## Verification

Use focused automated tests for state transitions and user-visible behavior, plus a production build and type-check. Verify the layout and touch targets on a phone-sized viewport and the complete flow in a browser. Check layout changes in a browser at several landscape sizes (for example 1440×900, 812×375, 667×375, 568×320) across a full round of passes.
