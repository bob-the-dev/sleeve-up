# Product

## Purpose

Sleeve Up is a single-page app for a group playing Magic: The Gathering Commander. It helps the group have a pregame discussion, randomly choose a starting player, and keep track of life and whose turn it is.

Longer term, it should also help the group revisit the agreed bracket after the game and discuss whether the winner's deck was within that bracket's constraints.

## First-release journey

1. Start a game with four players by default.
2. Name every player. Each seat needs a name, which can be picked from a list of previously used names (the defaults "Player 1"–"Player 4" are never offered) or typed new. Each seat defaults to the name last used at that position. Names must be unique within the pod.
3. Each player optionally picks their commander, one player at a time. Search uses the Scryfall API (commanders legal in paper). The player can switch to another version (printing) of the same card. For double-faced cards, the name and image of the front face are used. Previously used commanders are remembered on the device and offered as a list. For now each player has exactly one commander (no partners or backgrounds yet). The chosen commander's name shows small under the player's name on the board.
4. Discuss the decks and pick one agreed, assumed bracket (1–5) for the whole pod. Selecting a bracket shows a one-line summary and a short list of what to expect at that bracket.
5. Prompt the players to discuss Rule 0 and confirm when they are ready to continue. The app facilitates the discussion; it does not judge the decks or require the players to record their conversation.
6. High roll for the starting player: every seat rolls a d20 on the board, next to their commander's card rendered in 3D (it flips face up and sways gently; players without a commander show the Sleeve Up card back), the results are revealed one seat at a time, and the highest roll goes first. There is never a tie for the highest roll (everyone rerolls). The game starts only when someone taps the Start button.
7. Show all four life totals, initially 40, and clearly highlight the starting player. The game view is landscape-only and meant for a phone lying in the middle of the table: two players sit along each long edge and every life total and its controls face its player.
8. Allow each player to increase and decrease their own life total: a tap changes it by 1; holding the button changes it by 10 after half a second, and by another 10 every half second while still held. A pass-turn button beside the active player advances the turn to the next player clockwise, and a round counter tracks completed rounds (each time the turn returns to the starting player).
   - During the game, each player's commander card peeks in from the screen corner nearest their seat (mostly off screen, in 3D). Tapping it enlarges the card sideways in the middle of the screen so everyone can read it; tapping anywhere (or Escape) puts it back. Players without a commander have no corner card.
9. Record every life gain and loss in a game log while playing. When the game ends, show a play-by-play of who was dealt how much damage (or gained how much life), and when, grouped by round and turn, together with the final totals. For now the game is ended with a temporary debug "End game" button; a proper end-game flow (e.g. declaring a winner) comes with the postgame review.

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
- Releasing a hold never adds the extra 1 of a tap; a hold of 1.2 seconds on minus is exactly −20. Held changes merge into the same log entry as taps.
- Passing the turn advances in a consistent seating order and wraps from the last player to the first.
- The starting-player roll gives each player an equal chance, never ends in a tie for the highest roll, and identifies the result before play begins.
- Life totals and the current player are distinguishable without relying on color alone.
- The round counter starts at 1 and increments only when the turn returns to the starting player.
- Each log entry records the round, whose turn it was, the affected player, the net amount, life before and after, and a timestamp. Consecutive taps on the same player during the same turn form one net entry (seven −1 taps are "took 7 damage"); taps that cancel out leave no entry.
- The log is plain JSON so it can later be exported or used by the postgame bracket review.

## Future: postgame bracket review

After the core life-tracking logic is in place, support a postgame discussion that revisits the pod's agreed bracket and verifies whether the winner's deck complied with its constraints. The details of identifying the winner, performing the verification, and recording the outcome remain to be decided. This is not part of the initial implementation. The life log and play-by-play are the groundwork for this review.

## Out of scope for the first release

Poison, commander damage, partner commanders (planned later), additional counters, card search beyond picking a commander, and multiplayer synchronization. Do not infer more features from the inspiration app.

## Open decisions

- Whether players can change the player count or starting life before a game, rename during a game, or remove names from the history.
- Whether game state should survive a refresh and how a game is reset.
- Whether the bracket summaries should link to the official Commander Brackets reference.
- Whether each seat should default to its previous commander, whether players can go back to a previous player's commander step, and whether commanders (art) should appear on the summary screen.
- Whether players can change the seating order (it is currently fixed clockwise, communicated by the pass button's arrow).
