import type { Commander } from './scryfall'

export type Player = {
  id: number
  name: string
  life: number
  /** Optional: a single commander for now (no partners yet). */
  commander: Commander | null
}

/** Taps on the same player within this many milliseconds of the previous tap form one life change. */
export const LIFE_CHANGE_WINDOW = 2000

/**
 * One life change: a single game action for one player. Taps on that player less than
 * LIFE_CHANGE_WINDOW apart (and without a turn pass in between) are merged into one net entry,
 * e.g. −10 then +2 becomes one −8, and a net zero disappears. Undo reverts it in one go.
 */
export type LifeEvent = {
  type: 'life'
  round: number
  /** The player whose turn it was. */
  turnPlayer: number
  player: number
  /** Net change: negative is damage or life loss, positive is life gain. */
  amount: number
  lifeBefore: number
  lifeAfter: number
  /** ISO timestamp of the most recent change in this entry. */
  at: string
}

/** A turn pass, logged so undo can hand the turn back. */
export type PassEvent = {
  type: 'pass'
  /** The round the pass was made in; passing to the starting player starts the next round. */
  round: number
  from: number
  to: number
  at: string
}

export const DAMAGE_KINDS = ['commander', 'combat', 'nonCombat', 'poison'] as const
export type DamageKind = (typeof DAMAGE_KINDS)[number]
export type DamageAmounts = Record<DamageKind, number>
/** Commander damage from a single commander, and poison counters, that make a player lose. */
export const LETHAL_COMMANDER_DAMAGE = 21
export const LETHAL_POISON = 10

/** Only the active player attacks, so commander and combat damage can only come from the player whose turn it is. */
export function availableDamageKinds(state: GameState): readonly DamageKind[] {
  if (!state.damage) return []
  return state.damage.source === state.activePlayer ? DAMAGE_KINDS : DAMAGE_KINDS.filter((kind) => kind === 'nonCombat' || kind === 'poison')
}

/**
 * Everything one source dealt to one player during one opening of the damage menu: a single game action.
 * Commander, combat and non-combat damage reduced life; poison did not.
 */
export type DamageEvent = {
  type: 'damage'
  round: number
  turnPlayer: number
  source: number
  player: number
  dealt: DamageAmounts
  lifeBefore: number
  lifeAfter: number
  at: string
}

export type GameEvent = LifeEvent | PassEvent | DamageEvent

/** The open damage menu: what `source` has dealt to each player (by seat) since it was opened. */
export type DamageSession = {
  source: number
  dealt: DamageAmounts[]
  lifeBefore: number[]
  /** Players already eliminated when the menu opened get no trackers (and can't take damage). */
  out: boolean[]
}

export type GameState = {
  phase: 'players' | 'commanders' | 'bracket' | 'rule-zero' | 'roll' | 'game' | 'ended'
  /** The pod's agreed Commander bracket, 1–5. */
  bracket: number | null
  players: Player[]
  activePlayer: number | null
  startingPlayer: number | null
  /** A round completes once every player has taken a turn, i.e. the turn returns to the starting player. */
  round: number
  /** JSON-serializable log of every game action (life changes and turn passes), in order. Undo pops the last one. */
  log: GameEvent[]
  /** Whether the damage menu (commander, combat, non-combat, poison) is used; off means life is tracked with ± only. */
  damageTracking: boolean
  /** The open damage menu, if any; its damage is logged when it closes. */
  damage: DamageSession | null
  /** One d20 result per seat for the starting-player roll; the highest is always unique. */
  rolls: number[] | null
}

export type GameAction =
  | { type: 'set-names'; names: string[] }
  | { type: 'set-commanders'; commanders: (Commander | null)[] }
  | { type: 'confirm-bracket'; bracket: number }
  | { type: 'confirm-rule-zero'; damageTracking?: boolean }
  | { type: 'roll'; rolls: number[] }
  | { type: 'start-game' }
  | { type: 'adjust-life'; player: number; amount: number; at?: string }
  | { type: 'pass-turn'; at?: string }
  | { type: 'undo' }
  | { type: 'open-damage'; source: number }
  | { type: 'adjust-damage'; player: number; kind: DamageKind; amount: number }
  | { type: 'close-damage'; at?: string }
  | { type: 'end-game' }
  | { type: 'new-game' }

export function newGame(): GameState {
  return {
    phase: 'players',
    bracket: null,
    players: Array.from({ length: 4 }, (_, id) => ({
      id,
      name: `Player ${id + 1}`,
      life: 40,
      commander: null,
    })),
    activePlayer: null,
    startingPlayer: null,
    round: 1,
    log: [],
    damageTracking: true,
    damage: null,
    rolls: null,
  }
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'set-names': {
      if (state.phase !== 'players' || namesError(action.names, state.players.length)) return state
      return {
        ...state,
        phase: 'commanders',
        players: state.players.map((player) => ({ ...player, name: cleanName(action.names[player.id]) })),
      }
    }
    case 'set-commanders':
      if (state.phase !== 'commanders' || action.commanders.length !== state.players.length) return state
      return {
        ...state,
        phase: 'bracket',
        players: state.players.map((player) => ({ ...player, commander: action.commanders[player.id] ?? null })),
      }
    case 'confirm-bracket':
      if (state.phase !== 'bracket' || !Number.isInteger(action.bracket) || action.bracket < 1 || action.bracket > 5) return state
      return { ...state, bracket: action.bracket, phase: 'rule-zero' }
    case 'confirm-rule-zero':
      if (state.phase !== 'rule-zero') return state
      return { ...state, phase: 'roll', damageTracking: action.damageTracking ?? true }
    case 'roll':
      if (state.phase !== 'roll' || state.rolls || !isValidRoll(action.rolls, state.players.length)) return state
      return { ...state, rolls: action.rolls, activePlayer: highestRoll(action.rolls) }
    case 'start-game':
      if (state.phase !== 'roll' || state.activePlayer === null) return state
      return { ...state, phase: 'game', startingPlayer: state.activePlayer, round: 1 }
    case 'adjust-life': {
      const target = state.players[action.player]
      if (state.phase !== 'game' || state.damage || state.activePlayer === null || !target || action.amount === 0) return state
      return {
        ...state,
        players: state.players.map((player) =>
          player.id === action.player
            ? { ...player, life: player.life + action.amount }
            : player,
        ),
        log: logLifeChange(state.log, {
          type: 'life',
          round: state.round,
          turnPlayer: state.activePlayer,
          player: target.id,
          amount: action.amount,
          lifeBefore: target.life,
          lifeAfter: target.life + action.amount,
          at: action.at ?? new Date().toISOString(),
        }),
      }
    }
    case 'pass-turn':
      if (state.phase !== 'game' || state.damage || state.activePlayer === null) return state
      {
        const { next, round } = nextTurn(state, state.activePlayer)
        return {
          ...state,
          activePlayer: next,
          round,
          log: [...state.log, { type: 'pass', round: state.round, from: state.activePlayer, to: next, at: action.at ?? new Date().toISOString() }],
        }
      }
    case 'undo': {
      const last = state.log.at(-1)
      if (state.phase !== 'game' || state.damage || !last) return state
      const log = state.log.slice(0, -1)
      if (last.type === 'pass') return { ...state, log, activePlayer: last.from, round: last.round }
      // Life and damage events both restore the player's life from before the action.
      return {
        ...state,
        log,
        players: state.players.map((player) => (player.id === last.player ? { ...player, life: last.lifeBefore } : player)),
      }
    }
    case 'open-damage':
      if (state.phase !== 'game' || !state.damageTracking || state.damage || !state.players[action.source] || isEliminated(state, action.source)) return state
      return {
        ...state,
        damage: {
          source: action.source,
          dealt: state.players.map(() => ({ commander: 0, combat: 0, nonCombat: 0, poison: 0 })),
          lifeBefore: state.players.map((player) => player.life),
          out: state.players.map((player) => isEliminated(state, player.id)),
        },
      }
    case 'adjust-damage': {
      const damage = state.damage
      const dealt = damage?.dealt[action.player]
      if (!damage || !dealt || damage.out[action.player] || !availableDamageKinds(state).includes(action.kind)) return state
      // The menu can only take back what it dealt itself; older damage is corrected with undo.
      const change = Math.max(0, dealt[action.kind] + action.amount) - dealt[action.kind]
      if (change === 0) return state
      return {
        ...state,
        damage: { ...damage, dealt: damage.dealt.map((amounts, id) => (id === action.player ? { ...amounts, [action.kind]: amounts[action.kind] + change } : amounts)) },
        players: action.kind === 'poison'
          ? state.players
          : state.players.map((player) => (player.id === action.player ? { ...player, life: player.life - change } : player)),
      }
    }
    case 'close-damage': {
      const damage = state.damage
      if (!damage || state.activePlayer === null) return state
      const at = action.at ?? new Date().toISOString()
      const events: DamageEvent[] = damage.dealt.flatMap((dealt, player) =>
        DAMAGE_KINDS.some((kind) => dealt[kind] > 0)
          ? [{
              type: 'damage' as const,
              round: state.round,
              turnPlayer: state.activePlayer!,
              source: damage.source,
              player,
              dealt,
              lifeBefore: damage.lifeBefore[player],
              lifeAfter: state.players[player].life,
              at,
            }]
          : [],
      )
      return { ...state, damage: null, log: [...state.log, ...events] }
    }
    case 'end-game':
      if (state.phase !== 'game' || state.damage) return state
      return { ...state, phase: 'ended' }
    case 'new-game':
      if (state.phase !== 'ended') return state
      return newGame()
  }
}

export const MAX_NAME_LENGTH = 20
export const MISSING_NAME = 'Every player needs a name.'

/** Trims a name and collapses inner whitespace, so "  Sanne  de  Vries " becomes "Sanne de Vries". */
export const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ')

/** Names are compared case-insensitively: "Sanne", "sanne" and "SANNE " are the same name. */
export const nameKey = (name: string) => cleanName(name).normalize('NFC').toLocaleLowerCase()

/** Returns why the pod's names are invalid, or null when every seat has a unique, non-empty name. */
export function namesError(names: string[], count: number): string | null {
  const trimmed = names.map(cleanName)
  if (trimmed.some((name) => name.length > MAX_NAME_LENGTH)) return `Names can be at most ${MAX_NAME_LENGTH} characters.`
  const keys = trimmed.filter(Boolean).map(nameKey)
  if (new Set(keys).size !== keys.length) return 'Each player needs a different name.'
  if (trimmed.length !== count || trimmed.some((name) => !name)) return MISSING_NAME
  return null
}

/** Rolls a d20 for each seat, rerolling everyone until the highest result is unique. */
export function rollD20s(count: number, random: () => number = Math.random): number[] {
  for (;;) {
    const rolls = Array.from({ length: count }, () => Math.floor(random() * 20) + 1)
    if (rolls.filter((roll) => roll === Math.max(...rolls)).length === 1) return rolls
  }
}

function highestRoll(rolls: number[]): number {
  return rolls.indexOf(Math.max(...rolls))
}

function isValidRoll(rolls: number[], count: number): boolean {
  return (
    rolls.length === count &&
    rolls.every((roll) => Number.isInteger(roll) && roll >= 1 && roll <= 20) &&
    rolls.filter((roll) => roll === Math.max(...rolls)).length === 1
  )
}

/** The player's life change that is still open for more taps at `now`, if any. */
export function openLifeChange(log: GameEvent[], player: number, now: number): LifeEvent | null {
  for (let index = log.length - 1; index >= 0; index--) {
    const event = log[index]
    if (event.type === 'pass') return null
    if (event.type === 'damage' && event.player === player) return null
    if (event.type === 'life' && event.player === player) return now - Date.parse(event.at) < LIFE_CHANGE_WINDOW ? event : null
  }
  return null
}

function logLifeChange(log: GameEvent[], change: LifeEvent): GameEvent[] {
  const open = openLifeChange(log, change.player, Date.parse(change.at))
  if (!open) return [...log, change]
  // The merged change moves to the end: it is now the most recent action, so undo reverts it first.
  const rest = log.filter((event) => event !== open)
  const amount = open.amount + change.amount
  return amount === 0 ? rest : [...rest, { ...open, amount, lifeAfter: change.lifeAfter, at: change.at }]
}

/** Damage a player has taken this game, including the open damage menu: poison from everyone, commander damage per source. */
export function damageTaken(state: GameState, player: number): { poison: number; commander: number[] } {
  const commander = state.players.map(() => 0)
  let poison = 0
  const add = (source: number, dealt: DamageAmounts) => {
    commander[source] += dealt.commander
    poison += dealt.poison
  }
  for (const event of state.log) if (event.type === 'damage' && event.player === player) add(event.source, event.dealt)
  if (state.damage) add(state.damage.source, state.damage.dealt[player])
  return { poison, commander }
}

export type Elimination = 'life' | 'commander' | 'poison'

/** Why a player has lost: 0 or less life, 21+ commander damage from one commander, or 10+ poison. */
export function elimination(state: GameState, player: number): Elimination | null {
  const taken = damageTaken(state, player)
  if (taken.commander.some((amount) => amount >= LETHAL_COMMANDER_DAMAGE)) return 'commander'
  if (taken.poison >= LETHAL_POISON) return 'poison'
  if (state.players[player].life <= 0) return 'life'
  return null
}

export const isEliminated = (state: GameState, player: number) => elimination(state, player) !== null

/** Who plays after `from`: eliminated players are skipped; passing over (or onto) the starting seat starts a new round. */
export function nextTurn(state: GameState, from: number): { next: number; round: number } {
  let next = from
  let round = state.round
  do {
    next = (next + 1) % state.players.length
    if (next === state.startingPlayer) round++
  } while (next !== from && isEliminated(state, next))
  return { next, round }
}
