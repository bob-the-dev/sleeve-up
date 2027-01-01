# Product

## Purpose

Sleeve Up is a single-page app for a group playing Magic: The Gathering Commander. It helps the group have a pregame discussion, randomly choose a starting player, and keep track of life and whose turn it is.

What sets Sleeve Up apart from Lotus and other life counters is the damage menu: besides quick ± life changes, players record who dealt what kind of damage to whom (commander, combat, non-combat, poison). That detail powers lethal commander damage and poison, and the postgame review.

Longer term, it should also help the group revisit the agreed bracket after the game and discuss whether the winner's deck was within that bracket's constraints.

## First-release journey

1. Start a game with four players by default.
2. Name every player. Each seat needs a name, which can be picked from a list of previously used names (the defaults "Player 1"–"Player 4" are never offered) or typed new. Each seat defaults to the name last used at that position. Names must be unique within the pod.
3. Each player optionally picks their commander, one player at a time. Search uses the Scryfall API (commanders legal in paper). The player can switch to another version (printing) of the same card. For double-faced cards, the name and image of the front face are used. Previously used commanders are remembered on the device and offered as a list. For now each player has exactly one commander (no partners or backgrounds yet). The chosen commander's name shows small under the player's name on the board.
4. Discuss the decks and pick one agreed, assumed bracket (1–5) for the whole pod. Selecting a bracket shows a one-line summary and a short list of what to expect at that bracket.
5. Prompt the players to discuss Rule 0 and confirm when they are ready to continue. This step also has a "Damage tracking" switch (on by default, not remembered between games): with it off, the game has no sword buttons or damage menu and life is tracked with ± only (elimination at 0 life and Undo still work). The app facilitates the discussion; it does not judge the decks or require the players to record their conversation.
6. High roll for the starting player: every seat rolls a d20 on the board, next to their commander's card rendered in 3D (it flips face up and sways gently; players without a commander show the Sleeve Up card back), the results are revealed one seat at a time, and the highest roll goes first. There is never a tie for the highest roll (everyone rerolls). The game starts only when someone taps the Start button.
7. Show all four life totals, initially 40, and clearly highlight the starting player. The game view is landscape-only and meant for a phone lying in the middle of the table: two players sit along each long edge and every life total and its controls face its player.
8. Allow each player to increase and decrease their own life total: a tap changes it by 1; holding the button changes it by 10 after half a second, and by another 10 every half second while still held. A pass-turn button beside the active player advances the turn to the next player clockwise, and a round counter tracks completed rounds (each time the turn returns to the starting player).
   - Life changes are grouped: taps (and holds) on the same player less than 2 seconds apart count as one life change, e.g. −10 then +2 is one "lost 8", and an over-press corrected straight away is one change. While a change is open, its running total (e.g. "−8") shows next to the player's life total. Each player's change is its own game action, even when one effect (a board wipe, damage to every opponent) hits several players at once.
   - An Undo button next to the pass button reverts the last game action in one go: a whole life change, or a turn pass (the previous player becomes active again, and the round goes back if the pass had started a new one). Undo can be repeated back to the start of the game and removes the undone action from the log.
   - During the game, each player's commander card peeks in from the screen corner nearest their seat (mostly off screen, in 3D). Tapping it enlarges the card sideways in the middle of the screen so everyone can read it; tapping anywhere (or Escape) puts it back. Players without a commander have no corner card.
9. Damage menu (the app's defining feature). Quick ± taps always stay available, but every player also has a round sword button on the bottom edge of their area. Tapping it makes that player the damage source, and opens four trackers on every player's area (including the source's own, for self-inflicted damage). Only the active player attacks, so commander and combat damage (A and B) are only offered when the source is the player whose turn it is; any other source gets only non-combat damage and poison (C and D). (Known edge case, accepted: a stolen commander attacking on its thief's turn cannot be recorded as the owner's commander damage.)
   - A: Commander damage. Shows the total commander damage this source has dealt to that player this game. 21 or more from one commander eliminates the player.
   - B: Combat damage. Shows the damage of the current instance only.
   - C: Non-combat damage (spells and effects). Shows the current instance only.
   - D: Poison. Shows the player's total poison counters (from every source). 10 or more eliminates the player.
   Each tracker has + on top, the icon (placeholders A–D for now) and value in the middle, and − at the bottom (tap 1, hold 10; poison holds by 1). Commander, combat and non-combat damage reduce life by the same amount straight away; poison does not. A thin strip below the trackers keeps showing the life total. While the menu is open the active player's square grows back to full size, Pass, Undo and ☰ are hidden, and the source's sword becomes an X in the middle of the screen, in the source's color, with the source's area outlined and "Damage from <name>" on the edge. Tapping the X closes the menu and ends the instance. Any player who is not eliminated can open it at any time.
10. Players are eliminated at 0 or less life, 21+ commander damage from one commander, or 10+ poison. An eliminated player's area dims and shows only a skull with the reason ("Out · poison"), larger and centered: no life total, no ± and no sword. The damage menu shows no trackers for them (a player knocked out while the menu is open keeps their trackers until it closes, so an over-press can be taken back). Passing the turn skips them; corrections go through Undo, which brings them back.
11. Record every life gain and loss in a game log while playing. When the game ends, show a play-by-play of who was dealt how much damage (or gained how much life), and when, grouped by round and turn, together with the final totals. For now the game is ended with "End game" in the game menu (☰), which only the active player has, next to Pass and Undo; a proper end-game flow (e.g. declaring a winner) comes with the postgame review.

## Acceptance criteria

- The names, commanders, bracket, Rule 0, and starting-player steps occur in that order before the game view.
- Choosing a commander is optional: a player can continue without one (for example when Scryfall cannot be reached). The commander history (most recent first, at most 30, one entry per card, remembering the last chosen version) lives in `localStorage` and works offline.
- Every player has a non-empty name of at most 20 characters. Names are case-insensitive everywhere: "Sanne", "sanne" and " SANNE " are the same name, so they can never appear twice in the pod, in the name history, or in the suggestions. Extra spaces are trimmed and collapsed. Previously used names are remembered on the device, most recent first, with one spelling per name (the most recently used spelling wins); a name already chosen at another seat is not offered again. "Player 1"–"Player 4" are never remembered.
- The group picks one bracket from the five Commander Brackets, rather than a separate bracket for each deck.
- Bracket content follows the WotC Commander Brackets beta update of December 14, 2026 (https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026). Brackets are expectations, not strict rules; the table can agree otherwise.
  1. Exhibition: theme first. ~9 turns of setup, no Game Changers, no multiple extra turns, no two-card combos, no mass land denial.
  2. Battlecruiser: incremental games, low early pressure. ~8 turns, no Game Changers, no multiple extra turns, no two-card combos, no mass land denial.
  3. Clash: more disruption, consistency and power. ~7 turns, up to 3 Game Changers, none from the Permanent Fast Mana category, no multiple extra turns, no two-card combos, no mass land denial.
  4. High-Power: explosive, tuned decks. ~5 turns, up to 6 Game Changers with at most 3 fast mana, extra turns and combos allowed, no mass land denial.
  5. Unlimited: strongest possible decks, cEDH included. No restrictions.
- "No multiple extra turns" means not intending to take more than one extra turn (roughly: at most one extra-turn card). "No two-card combos" means none intended in your own deck.
- When WotC updates the brackets again, update `src/brackets.ts` and this list together. Check-ins are planned for March 8, June 21, October 4 and December 13, 2027.
- Every player has independently adjustable life; adjusting one does not change the others.
- Releasing a hold never adds the extra 1 of a tap; a hold of 1.2 seconds on minus is exactly −20. Held changes join the same life change as taps.
- Passing the turn advances in a consistent seating order, wraps from the last player to the first, and skips eliminated players (the round still counts when the starting player is skipped).
- A tap joins the player's open life change if that player's previous tap was less than 2 seconds earlier and no turn was passed since; otherwise it starts a new one. Changes to different players never merge.
- Undo reverts the most recent game action (a life change, a damage instance or a turn pass) completely, restoring life totals, the active player and the round. It is disabled when there is nothing to undo.
- One opening of the damage menu logs one damage entry per player who took anything (source, target, the amount per type, life before and after): each is its own undo step, like life changes. In the menu, − only takes back damage dealt since it was opened (never below 0); older damage is corrected with undo.
- There is always a commander in the game, even if the player didn't pick one at setup (that is only for visuals and stats), so the commander damage tracker is always shown.
- Commander damage is combat damage: postgame stats count it in the combat total too (life is still reduced only once).
- The starting-player roll gives each player an equal chance, never ends in a tie for the highest roll, and identifies the result before play begins.
- Life totals and the current player are distinguishable without relying on color alone.
- The round counter starts at 1 and increments only when the turn returns to the starting player.
- Each log entry records the round, whose turn it was, the affected player, the net amount, life before and after, and a timestamp. Each life change is one net entry (seven quick −1 taps are "took 7 damage"); a change that cancels out leaves no entry. Turn passes are logged too (round, from, to, timestamp), so undo can hand the turn back; the play-by-play shows life changes and damage ("Ann dealt 5 commander damage and 2 combat damage to Bo").
- The log is plain JSON so it can later be exported or used by the postgame bracket review.

## Future: postgame bracket review

After the core life-tracking logic is in place, support a postgame discussion that revisits the pod's agreed bracket and verifies whether the winner's deck complied with its constraints. The details of identifying the winner, performing the verification, and recording the outcome remain to be decided. This is not part of the initial implementation. The life log and play-by-play are the groundwork for this review.

## Out of scope for the first release

Partner commanders (planned later; commander damage then needs to be tracked per commander), additional counters, card search beyond picking a commander, and multiplayer synchronization. Do not infer more features from the inspiration app.

## Open decisions

- Whether players can change the player count or starting life before a game, rename during a game, or remove names from the history.
- Whether game state should survive a refresh and how a game is reset.
- Whether the bracket summaries should link to the official Commander Brackets reference.
- Whether each seat should default to its previous commander, whether players can go back to a previous player's commander step, and whether commanders (art) should appear on the summary screen.
- Whether players can change the seating order (it is currently fixed clockwise, communicated by the pass button's arrow).
