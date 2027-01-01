# Design

## Direction

Take inspiration from [Lotus](https://lifecounter.app/) for a clear, table-friendly life counter, without copying its branding or artwork. Make Sleeve Up's own visual identity. Prioritize readable numbers, quick interactions, and minimal visual noise during a game.

The app is designed for landscape orientation throughout. On mobile devices in portrait, ask the user to rotate the device rather than attempting to force an orientation that the browser may not support. On desktop, center the app in a fixed 19.5:9 landscape viewport resembling a phone, including when the browser window is portrait-shaped.

## Color

- Pick every color from the [Dictionary of Color Combinations](https://www.dictionaryofcolorcombinations.com/) (Sanzo Wada). Do not introduce ad-hoc hex values; define the chosen swatches once as CSS custom properties and reference them (transparency of a palette color is allowed for lines, surfaces, and hover states).
- Default palette: combination #257 for the four seats — Spectrum Red `#e31f26` (seat 1), Orange Yellow `#fcb315` (seat 2), Blue `#006eb8` (seat 3), Aconite Violet `#a36aa5` (seat 4). Neutrals: Black `#111314`, White `#ffffff`, Neutral Gray `#b6bfc1` (muted text and lines), Cream Yellow `#fdbf68` (hover). Orange Yellow doubles as the accent (pass button, focus ring, current step, primary button).
- App background: a deep black (Black) with a repeating pattern of very thin (1px), low-opacity gray diagonal lines, on every screen. On desktop, the area outside the phone frame is Neutral Gray.
- Controls drawn on a seat color use a contrasting foreground (dark icons on light seats such as Orange Yellow, white otherwise).

## Typography

- Use [Roboto](https://fonts.google.com/specimen/Roboto) from Google Fonts as the base font for all text, including headings.
- Use [BBH Bartle](https://fonts.google.com/specimen/BBH+Bartle) from Google Fonts for life totals only. Use one fixed size for every life total, derived from the board (not the card), so a total does not change size when its area shrinks for the active player. It is a wide face: the size must let three digits fit inside the active square. Life totals are white with a soft, semi-transparent Black drop shadow offset slightly below the digits (a text shadow, not an outline), so they stay legible on light seat colors.
- Keep fallback fonts in place so the app remains readable if Google Fonts cannot be loaded.

## Sizing and scaling

- One baseline: the app is a fixed landscape canvas of 41 × 23.4375rem (656 × 375px at 16px) that scales uniformly to the screen, like a scaled image. The root font size is `min(frame height / 23.4375, frame width / 41)`; in portrait (rotate prompt) it is `100vw / 23.4375`.
- Every text size, spacing, icon and button size is `rem` (or `em` relative to its component). Do not use `px` (except hairline borders), viewport units, `clamp()` or breakpoint media queries to size UI. Layout inside the board may use container units (`cqh`) tied to the card size, e.g. the life total.
- So anything that fits the canvas fits on every device: a 568 × 320 phone gets a smaller root size, and a tablet or desktop gets a larger one, with identical proportions.
- Text that depends on user input (names up to 20 characters) must truncate with an ellipsis or wrap inside its container, never push the layout. Long lists (play-by-play) scroll inside their own region.

## Pregame

- The bracket and Rule 0 steps are a minimal, full-screen modal on top of the (blurred, inert) life-total board, not a separate page. Each step shows the wordmark, "Step N of 5" (plus "· Player N/4" on the commander step), a short title, one or two lines of text, and one full-width action. It must fit a 568×320 landscape phone without scrolling.
- Names (step 1 of 5): "Who's playing?" with four inputs laid out like the board (seat 1 top-left, 2 top-right, 3 bottom-right, 4 bottom-left), each with a thick left border in its seat color. Each input offers previously used names as suggestions (a native datalist) and is prefilled with that seat's last name. Duplicate or too-long names show a short message in Cream Yellow; Continue stays disabled until every seat has a valid, unique name.
- Step content is aligned to the top of the overlay (never vertically centered), with 1.5rem padding at the top and bottom, so the wordmark and title sit in the same place on every step. The step's primary button (Continue, Roll for first player) always has `margin-top: auto`, pinning it to the bottom of the overlay, so nothing shifts while choosing.
- Commanders (step 2 of 5): one sub-step per player, titled "<Name>'s commander". Left: a search input with the seat's color as its left border and, below it, a scrolling list (recently used commanders when the query is empty, search results, or the versions of the chosen card with set name, set code, collector number and year). Right: the chosen card's image (front face) with "Versions" and "Remove" text buttons in yellow, or an empty "No commander" placeholder. The primary button reads "Next: <next player>" and "Continue" for the last player. The list scrolls inside the step; the step itself never scrolls.
- Bracket: five toggles in one row (a large BBH Bartle number with the bracket name below). The selected toggle is filled yellow; below it, a one-line summary of the bracket and its expectations as small outlined pills that wrap (e.g. "Up to 3 Game Changers"), or a prompt to talk through the decks before one is chosen. Continue is disabled until a bracket is picked.
- Rule 0: one sentence ("Agree on the game you want, and flag anything about your deck the table should know.") and a "Roll for first player" action.
- Starting player (high roll, inspired by Lotus): the modal closes and every seat's area shows a scrambling d20 number (1–20) facing that player, with that player's commander card in 3D. The card slot is 1.33× the area's height, so the card floats beyond its area (over gaps, header and neighbouring areas). While the d20 scrambles, the card lies on top of the number, centered; when that seat's result is revealed the card slides to the right side of the area (from the player's view) and the result slides to the middle of the space left beside it (0.55 s). Cards start face down, flip face up (staggered per seat, 0.3 s + 0.15 s per seat, once the image has loaded) and then sway and bob slowly, each with a random phase and slightly different speeds so no two cards move in unison; they are not interactive. Card corners are rounded at 3.2 mm (on the 63 × 88 mm card), slightly more than a real card, so the light corner pixels of Scryfall scans never show. Players without a commander keep the Sleeve Up card back: Black with thin diagonal gray lines, an inset yellow frame, a yellow ✦ and "SLEEVE UP" in white (drawn by the app, not the official Magic card back). Losing seats dim their area (a dark inset overlay and border), roll result and name, but never their commander card. With reduced motion the card is still and face up. Without WebGL a flat card image (or a flat back) is shown instead. After about a second the results are revealed one seat at a time (clockwise from Player 1, about 0.6 s apart). Once all are revealed the highest seat is labeled "Goes first", the others dim, and a circular yellow "Start" button appears in the center of the board. Tapping it starts the game with that player active. With reduced motion, results appear immediately.

## Game view

- Lay out the four player areas in a fixed, equal 2×2 grid. The grid itself does not resize when the turn passes (a grid whose tracks reflow around the active player was tried and rejected).
- Seat two players along each long edge of the device. Rotate the upper pair's entire player areas 180 degrees so their life totals and controls face them; the lower pair face the opposite edge. Turns pass clockwise around the table.
- Each player area shows the life total and, small at the top of the area (from that player's point of view), on the side furthest from the board center (top-right for seats 1 and 3, top-left for seats 2 and 4, right-aligned on the right), the player's name in semi-transparent white (70%), with the commander's name smaller and dimmer on a line below it when one was chosen. The label never intercepts taps and is truncated with an ellipsis if it is too long.
- The decrease (left) and increase (right) buttons, from that player's perspective, are borderless tap zones (tap ±1, hold ±10 repeating every 0.5 s) layered absolutely over the player area at full height, with a fixed-size SVG −/+ icon (not text, so it renders identically on every screen) centered in each zone. Each zone takes 25% of the area's width for inactive players and 50% (so the whole square is tappable) for the active player. In the active square, align the −/+ icons to the bottom of their zones so they do not overlap the total, while the zones still cover it.
- Commander peek (in game): each commander card (WebGL, still, face up) sits at the screen corner nearest its seat, 40% of the screen height, tilted 8° and about half off screen. Seen from the player, it is on their right for seats 1 and 3 and on their left for 2 and 4; top seats see it upside down like their area. It is not clipped by the player's area; it paints above the areas (so it may cover a corner of one) and below the edge text. Tapping it grows the card (0.42 s) from the corner to the middle of the screen: sideways (rotated 90°), nearly the full screen height, with its bottom toward the owner's half of the table, swaying a little over a dark blurred backdrop. The corner card hides while enlarged. Tapping anywhere or Escape shrinks it back. The grow starts once the enlarged card is drawn face up, so it never pops in halfway. Reduced motion: no grow, shrink or sway.
- Player areas are at most 2:1 (width up to twice their height); on wide screens they leave empty space toward the outer edges and stay anchored to the corner nearest the center of the board.
- The active player's area shrinks to a square within its own grid cell, anchored to the corner nearest the center of the board. Animate the shrink and grow when the turn passes, respecting reduced-motion preferences.
- Show the pass-turn button only in the open space the active player's square leaves in its grid cell, beside that player's life total and facing them. It moves with the turn, so the board center stays empty and only the current player can conveniently pass.
- Style the pass-turn button as a square, outlined (bordered, transparent) button labeled "Pass" with an arrow pointing toward the next player clockwise (to the player's left for seats 1 and 3, across the table for seats 2 and 4). Its accessible name names the next player.
- The board takes the full screen height. The wordmark and bracket run along the left short edge (reading bottom to top), and the turn summary ("X's turn", roll status) and round counter along the right short edge (reading top to bottom), all rotated 90° and centered between the corner cards.
- Show a round counter ("Round N") on the right edge. A round completes when the turn returns to the starting player; it does not count individual turns.
- Indicate the active player through layout (the shrunken square and the pass button beside it); the active square has no highlight border; do not add a textual "current turn" label on the board. The header's turn summary and `aria-current` on the active area convey the state non-visually.
- Temporarily, a small dashed "End game" debug button sits at the exact center of the board, layered above the life tap zones. Remove or replace it when a real end-game flow exists.
- Design for a shared phone or tablet on a table, while remaining usable on larger screens.

## Game summary

- After the game ends, show a landscape two-column summary on the app background: final totals as seat-colored chips (white BBH Bartle totals) with a "New game" button on the left, and the play-by-play on the right.
- The play-by-play is grouped under "Round N · Player X's turn" headings. Each entry shows a seat-colored dot, "Player N took X damage" or "Player N gained X life", the life change (before → after), and the time. Color is never the only cue.
- The raw JSON log is available in a collapsed details element.
- The summary is not input-locked; it scrolls and can be zoomed.

## Accessibility and interaction

- Provide readable contrast, generous touch targets, visible keyboard focus, and accessible names for controls.
- Never autofocus input fields: the on-screen keyboard should only appear when a player taps an input.
- Ensure that button placement reduces accidental life or turn changes and that totals remain legible at small viewport sizes. Life tap zones span the full height of each area, so they remain large on small screens.
- Do not rely solely on color, gestures, or animation to communicate state.
- Lock input while the life counter is shown: no pinch or double-tap zoom, scrolling, overscroll or pull-to-refresh, text selection, long-press callouts, drag, or browser zoom shortcuts (Ctrl/⌘ + wheel or +/−/0). Rapid taps must register as separate life changes. The lock also applies during the starting-player roll; the bracket and Rule 0 modal and the game summary stay fully zoomable and selectable. This is a deliberate trade-off against pinch-to-zoom accessibility because stray table touches must never disturb the game view.

## Open decisions

- Whether players can pick their own seat colors (from the same dictionary).
- How users correct an accidental turn pass or life change.
