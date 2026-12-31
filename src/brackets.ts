/**
 * Commander Brackets (beta), as updated by Wizards of the Coast on December 14, 2026:
 * https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026
 * Brackets describe expectations, not strict rules; the table can always agree otherwise.
 */
export type Bracket = {
  level: number
  name: string
  /** The bracket's philosophy in one line. */
  summary: string
  /** What to expect, unless the table agrees otherwise. */
  expectations: string[]
}

export const brackets: Bracket[] = [
  {
    level: 1,
    name: 'Exhibition',
    summary: 'Theme first: flavor, novelty and the rule of cool over power.',
    expectations: ['~9 turns of setup', 'No Game Changers', 'No multiple extra turns', 'No two-card combos', 'No mass land denial'],
  },
  {
    level: 2,
    name: 'Battlecruiser',
    summary: 'Longer, incremental games with low early pressure and a focused plan.',
    expectations: ['~8 turns of setup', 'No Game Changers', 'No multiple extra turns', 'No two-card combos', 'No mass land denial'],
  },
  {
    level: 3,
    name: 'Clash',
    summary: 'More disruption, consistency and power. Game Changers show up.',
    expectations: [
      '~7 turns of setup',
      'Up to 3 Game Changers',
      'No fast-mana Game Changers',
      'No multiple extra turns',
      'No two-card combos',
      'No mass land denial',
    ],
  },
  {
    level: 4,
    name: 'High-Power',
    summary: 'Explosive, well-tuned decks. Extra turns and combos are allowed.',
    expectations: ['~5 turns of setup', 'Up to 6 Game Changers, max 3 fast mana', 'No mass land denial'],
  },
  {
    level: 5,
    name: 'Unlimited',
    summary: 'The strongest decks you can build, cEDH included. Winning comes first.',
    expectations: ['No restrictions'],
  },
]
