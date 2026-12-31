import type { Commander } from './scryfall'

export type Player = {
  id: number
  name: string
  life: number
  /** Optional: a single commander for now (no partners yet). */
  commander: Commander | null
}

/**
 * One life change in the play-by-play. Consecutive changes to the same player during the same
 * turn are merged into a single net entry (e.g. seven −1 taps become one −7).
 */
export type LifeEvent = {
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

export type GameState = {
  phase: 'players' | 'commanders' | 'bracket' | 'rule-zero' | 'roll' | 'game' | 'ended'
  /** The pod's agreed Commander bracket, 1–5. */
  bracket: number | null
  players: Player[]
  activePlayer: number | null
  startingPlayer: number | null
  /** A round completes once every player has taken a turn, i.e. the turn returns to the starting player. */
  round: number
  /** JSON-serializable log of every life change, in order. */
  log: LifeEvent[]
  /** One d20 result per seat for the starting-player roll; the highest is always unique. */
  rolls: number[] | null
}

export type GameAction =
  | { type: 'set-names'; names: string[] }
  | { type: 'set-commanders'; commanders: (Commander | null)[] }
  | { type: 'confirm-bracket'; bracket: number }
  | { type: 'confirm-rule-zero' }
  | { type: 'roll'; rolls: number[] }
  | { type: 'start-game' }
  | { type: 'adjust-life'; player: number; amount: number; at?: string }
  | { type: 'pass-turn' }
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
      return { ...state, phase: 'roll' }
    case 'roll':
      if (state.phase !== 'roll' || state.rolls || !isValidRoll(action.rolls, state.players.length)) return state
      return { ...state, rolls: action.rolls, activePlayer: highestRoll(action.rolls) }
    case 'start-game':
      if (state.phase !== 'roll' || state.activePlayer === null) return state
      return { ...state, phase: 'game', startingPlayer: state.activePlayer, round: 1 }
    case 'adjust-life': {
      const target = state.players[action.player]
      if (state.phase !== 'game' || state.activePlayer === null || !target || action.amount === 0) return state
      return {
        ...state,
        players: state.players.map((player) =>
          player.id === action.player
            ? { ...player, life: player.life + action.amount }
            : player,
        ),
        log: logLifeChange(state.log, {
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
      if (state.phase !== 'game' || state.activePlayer === null) return state
      {
        const next = (state.activePlayer + 1) % state.players.length
        return {
          ...state,
          activePlayer: next,
          round: next === state.startingPlayer ? state.round + 1 : state.round,
        }
      }
    case 'end-game':
      if (state.phase !== 'game') return state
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

function logLifeChange(log: LifeEvent[], change: LifeEvent): LifeEvent[] {
  const last = log.at(-1)
  if (!last || last.player !== change.player || last.round !== change.round || last.turnPlayer !== change.turnPlayer) {
    return [...log, change]
  }
  const amount = last.amount + change.amount
  const rest = log.slice(0, -1)
  return amount === 0 ? rest : [...rest, { ...last, amount, lifeAfter: change.lifeAfter, at: change.at }]
}
