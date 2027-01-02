import { isBackground, type Commander } from './scryfall'
import { defaultPalette, isHexColor, isPalette } from './palettes'

export type Player = {
  id: number
  name: string
  life: number
  /** The command zone: none, one, or two (partners, a background, a Doctor and companion). The first is in front. */
  commanders: Commander[]
  /** The player's own tile color, overriding the pod palette; null uses the palette's color for their seat. */
  color: string | null
  /** Ids of this player's double-faced commanders turned to their back face; shown on the table and enlarged. */
  flipped?: string[]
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
  /** This action eliminated the active player and automatically passed their turn. */
  autoPass?: true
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

export type ScoopEvent = {
  type: 'scoop'
  round: number
  turnPlayer: number
  player: number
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
  /** Which of the source's commanders dealt the commander damage (oracle id); null when none was picked. */
  commander: string | null
  player: number
  dealt: DamageAmounts
  lifeBefore: number
  lifeAfter: number
  /** This action eliminated the active player and automatically passed their turn. */
  autoPass?: true
  at: string
}

export type GameEvent = LifeEvent | PassEvent | DamageEvent | ScoopEvent

/** The open damage menu: what `source` has dealt to each player (by seat) since it was opened. */
export type DamageSession = {
  source: number
  /** The source's commander that deals commander damage in this session (see `damagingCommander`). */
  commander: string | null
  dealt: DamageAmounts[]
  lifeBefore: number[]
  /** Players already eliminated when the menu opened get no trackers (and can't take damage). */
  out: boolean[]
}

export type GameState = {
  phase: 'players' | 'commanders' | 'bracket' | 'rule-zero' | 'roll' | 'game' | 'ended'
  palette: number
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

/** The pod of the last game played: who sat where, with which commanders and tile colors, and its pre-game choices. */
export type Pod = {
  palette: number
  bracket: number | null
  damageTracking: boolean
  players: Pick<Player, 'name' | 'commanders' | 'color'>[]
}

export type GameAction =
  | { type: 'set-palette'; palette: number }
  | { type: 'set-names'; names: string[] }
  /** Skips names and commanders: the previous pod sits down again, straight to the bracket discussion. */
  | { type: 'load-pod'; pod: Pod }
  | { type: 'set-commanders'; commanders: Commander[][] }
  | { type: 'swap-commanders'; player: number }
  /** Turns a double-faced commander to its other face; it stays that way, on the table too. */
  | { type: 'flip-commander'; player: number; commander: string }
  /** Replaces one player's command zone during the game, e.g. after switching decks. */
  | { type: 'change-commanders'; player: number; commanders: Commander[] }
  | { type: 'set-player-color'; player: number; color: string | null }
  | { type: 'confirm-bracket'; bracket: number }
  | { type: 'confirm-rule-zero'; damageTracking?: boolean }
  | { type: 'roll'; rolls: number[] }
  /** The pod doesn't accept the roll: everyone rolls again, before the game starts. */
  | { type: 'reroll'; rolls: number[] }
  | { type: 'start-game' }
  | { type: 'adjust-life'; player: number; amount: number; at?: string }
  | { type: 'pass-turn'; at?: string }
  | { type: 'scoop'; at?: string }
  | { type: 'undo' }
  | { type: 'open-damage'; source: number }
  | { type: 'adjust-damage'; player: number; kind: DamageKind; amount: number }
  | { type: 'close-damage'; at?: string }
  | { type: 'end-game' }
  | { type: 'new-game' }
  /** Play again with the same pod, commanders, colors, bracket and Rule 0: straight to a fresh roll for the first player. */
  | { type: 'rematch'; rolls: number[] }

export function newGame(): GameState {
  return {
    phase: 'players',
    palette: defaultPalette,
    bracket: null,
    players: Array.from({ length: 4 }, (_, id) => ({
      id,
      name: `Player ${id + 1}`,
      life: 40,
      commanders: [],
      color: null,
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
    case 'set-palette':
      return state.phase === 'players' && isPalette(action.palette) ? { ...state, palette: action.palette } : state
    case 'set-names': {
      if (state.phase !== 'players' || namesError(action.names, state.players.length)) return state
      return {
        ...state,
        phase: 'commanders',
        players: state.players.map((player) => ({ ...player, name: cleanName(action.names[player.id]) })),
      }
    }
    case 'load-pod': {
      const { pod } = action
      const names = pod.players.map((player) => player.name)
      if (state.phase !== 'players' || !isPalette(pod.palette) || pod.players.length !== state.players.length || namesError(names, names.length) || pod.players.some((player) => player.commanders.length > 2)) return state
      return {
        ...state,
        phase: 'bracket',
        palette: pod.palette,
        players: state.players.map((player) => ({ ...player, name: cleanName(names[player.id]), commanders: pod.players[player.id].commanders, color: pod.players[player.id].color })),
      }
    }
    case 'set-commanders':
      if (state.phase !== 'commanders' || action.commanders.length !== state.players.length || action.commanders.some((zone) => zone.length > 2)) return state
      return {
        ...state,
        phase: 'bracket',
        players: state.players.map((player) => ({ ...player, commanders: action.commanders[player.id] ?? [] })),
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
    case 'reroll':
      if (state.phase !== 'roll' || !state.rolls || !isValidRoll(action.rolls, state.players.length)) return state
      return { ...state, rolls: action.rolls, activePlayer: highestRoll(action.rolls) }
    case 'start-game':
      if (state.phase !== 'roll' || state.activePlayer === null) return state
      return { ...state, phase: 'game', startingPlayer: state.activePlayer, round: 1 }
    case 'adjust-life': {
      const target = state.players[action.player]
      if (state.phase !== 'game' || state.damage || state.activePlayer === null || !target || action.amount === 0 || elimination(state, target.id) === 'scoop') return state
      const updated = {
        ...state,
        players: state.players.map((player) =>
          player.id === action.player
            ? { ...player, life: player.life + action.amount }
            : player,
        ),
      }
      const pass = !isEliminated(state, state.activePlayer) && isEliminated(updated, state.activePlayer) &&
        updated.players.some((player) => !isEliminated(updated, player.id))
      const turn = pass ? nextTurn(updated, state.activePlayer) : { next: state.activePlayer, round: state.round }
      return {
        ...updated,
        activePlayer: turn.next,
        round: turn.round,
        log: logLifeChange(state.log, {
          type: 'life',
          round: state.round,
          turnPlayer: state.activePlayer,
          player: target.id,
          amount: action.amount,
          lifeBefore: target.life,
          lifeAfter: target.life + action.amount,
          at: action.at ?? new Date().toISOString(),
          ...(pass ? { autoPass: true as const } : {}),
        }),
      }
    }
    case 'pass-turn':
      if (state.phase !== 'game' || state.damage || state.activePlayer === null || state.players.every((player) => isEliminated(state, player.id))) return state
      {
        const { next, round } = nextTurn(state, state.activePlayer)
        return {
          ...state,
          activePlayer: next,
          round,
          log: [...state.log, { type: 'pass', round: state.round, from: state.activePlayer, to: next, at: action.at ?? new Date().toISOString() }],
        }
      }
    case 'scoop': {
      if (state.phase !== 'game' || state.damage || state.activePlayer === null || isEliminated(state, state.activePlayer)) return state
      const player = state.activePlayer
      const othersRemain = state.players.some((seat) => seat.id !== player && !isEliminated(state, seat.id))
      const turn = othersRemain ? nextTurn(state, player) : { next: player, round: state.round }
      return {
        ...state,
        activePlayer: turn.next,
        round: turn.round,
        log: [...state.log, { type: 'scoop', round: state.round, turnPlayer: player, player, at: action.at ?? new Date().toISOString() }],
      }
    }
    case 'undo': {
      const last = state.log.at(-1)
      if (state.phase !== 'game' || state.damage || !last) return state
      const log = state.log.slice(0, -1)
      if (last.type === 'pass') return { ...state, log, activePlayer: last.from, round: last.round }
      if (last.type === 'scoop') return { ...state, log, activePlayer: last.player, round: last.round }
      // Life and damage events both restore the player's life from before the action.
      return {
        ...state,
        log,
        ...(last.autoPass ? { activePlayer: last.turnPlayer, round: last.round } : {}),
        players: state.players.map((player) => (player.id === last.player ? { ...player, life: last.lifeBefore } : player)),
      }
    }
    case 'open-damage':
      if (state.phase !== 'game' || !state.damageTracking || state.damage || !state.players[action.source] || isEliminated(state, action.source)) return state
      return {
        ...state,
        damage: {
          source: action.source,
          commander: damagingCommander(state.players[action.source]),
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
              commander: damage.commander,
              player,
              dealt,
              lifeBefore: damage.lifeBefore[player],
              lifeAfter: state.players[player].life,
              at,
            }]
          : [],
      )
      const pass = !damage.out[state.activePlayer] && isEliminated(state, state.activePlayer) &&
        state.players.some((player) => !isEliminated(state, player.id))
      const turn = pass ? nextTurn(state, state.activePlayer) : { next: state.activePlayer, round: state.round }
      const logged = events.map((event) => pass && event.player === state.activePlayer ? { ...event, autoPass: true as const } : event)
      return { ...state, damage: null, activePlayer: turn.next, round: turn.round, log: [...state.log, ...logged] }
    }
    case 'swap-commanders': {
      // The damage menu fixes which commander deals commander damage, so the order can't change while it is open.
      const player = state.players[action.player]
      if (!player || player.commanders.length < 2 || state.damage) return state
      return { ...state, players: state.players.map((current) => (current === player ? { ...current, commanders: [...current.commanders].reverse() } : current)) }
    }
    case 'flip-commander': {
      const player = state.players[action.player]
      if (state.phase !== 'game' || state.damage || !player?.commanders.some((commander) => commander.id === action.commander)) return state
      const flipped = player.flipped ?? []
      const next = flipped.includes(action.commander) ? flipped.filter((id) => id !== action.commander) : [...flipped, action.commander]
      return { ...state, players: state.players.map((current) => (current === player ? { ...current, flipped: next } : current)) }
    }
    case 'change-commanders': {
      // Like swapping, not while the damage menu has fixed which commander deals damage.
      if (state.phase !== 'game' || state.damage || !state.players[action.player] || action.commanders.length > 2) return state
      return {
        ...state,
        players: state.players.map((player) =>
          player.id === action.player
            ? { ...player, commanders: action.commanders, flipped: player.flipped?.filter((id) => action.commanders.some((commander) => commander.id === id)) }
            : player,
        ),
      }
    }
    case 'set-player-color':
      if ((state.phase !== 'commanders' && state.phase !== 'game') || !state.players[action.player] || (action.color !== null && !isHexColor(action.color))) return state
      return { ...state, players: state.players.map((player) => (player.id === action.player ? { ...player, color: action.color } : player)) }
    case 'end-game':
      if (state.phase !== 'game' || state.damage) return state
      return { ...state, phase: 'ended' }
    case 'new-game':
      if (state.phase !== 'ended') return state
      return newGame()
    case 'rematch': {
      if (state.phase !== 'ended' || !isValidRoll(action.rolls, state.players.length)) return state
      const fresh = newGame()
      return {
        ...fresh,
        phase: 'roll',
        palette: state.palette,
        bracket: state.bracket,
        damageTracking: state.damageTracking,
        players: state.players.map((player) => ({ ...player, life: fresh.players[player.id]?.life ?? 40, flipped: undefined })),
        rolls: action.rolls,
        activePlayer: highestRoll(action.rolls),
      }
    }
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
    if (event.type === 'pass' || event.type === 'scoop' || event.autoPass) return null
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
  return amount === 0 ? rest : [...rest, { ...open, amount, lifeAfter: change.lifeAfter, at: change.at, ...(change.autoPass ? { autoPass: true as const } : {}) }]
}

/**
 * The commander whose damage counts as commander damage from this player: the front one, unless it is a Background
 * (an enchantment never deals combat damage), then the other. Null when the player picked no commander.
 */
export function damagingCommander(player: Player): string | null {
  return (player.commanders.find((commander) => !isBackground(commander)) ?? player.commanders[0])?.oracleId ?? null
}

/** Key for commander damage from one commander: the source seat plus the commander's oracle id. */
export const commanderKey = (source: number, commander: string | null) => `${source}:${commander ?? ''}`

/** Damage a player has taken this game, including the open damage menu: poison from everyone, commander damage per commander (see `commanderKey`). */
export function damageTaken(state: GameState, player: number): { poison: number; commander: Record<string, number> } {
  const commander: Record<string, number> = {}
  let poison = 0
  const add = (source: number, from: string | null, dealt: DamageAmounts) => {
    const key = commanderKey(source, from)
    commander[key] = (commander[key] ?? 0) + dealt.commander
    poison += dealt.poison
  }
  for (const event of state.log) if (event.type === 'damage' && event.player === player) add(event.source, event.commander, event.dealt)
  if (state.damage) add(state.damage.source, state.damage.commander, state.damage.dealt[player])
  return { poison, commander }
}

export type Elimination = 'life' | 'commander' | 'poison' | 'scoop'

/** Why a player has lost: 0 or less life, 21+ commander damage from one commander, or 10+ poison. */
export function elimination(state: GameState, player: number): Elimination | null {
  if (state.log.some((event) => event.type === 'scoop' && event.player === player)) return 'scoop'
  const taken = damageTaken(state, player)
  if (Object.values(taken.commander).some((amount) => amount >= LETHAL_COMMANDER_DAMAGE)) return 'commander'
  if (taken.poison >= LETHAL_POISON) return 'poison'
  if (state.players[player].life <= 0) return 'life'
  return null
}

export const isEliminated = (state: GameState, player: number) => elimination(state, player) !== null

type EliminationDetail = { round: number; cause: 'damage' | 'unknown' | 'scoop'; source: number | null }

/** Reconstruct the latest elimination and its recorded cause from the undoable log. */
export function eliminationDetails(state: GameState): (EliminationDetail | null)[] {
  const life = state.players.map(() => 40)
  const poison = state.players.map(() => 0)
  const commander = state.players.map(() => new Map<string, number>())
  const details: (EliminationDetail | null)[] = state.players.map(() => null)
  for (const event of state.log) {
    if (event.type === 'pass') continue
    const player = event.player
    if (event.type === 'scoop') {
      details[player] = { round: event.round, cause: 'scoop', source: null }
      continue
    }
    life[player] = event.lifeAfter
    if (event.type === 'damage') {
      poison[player] += event.dealt.poison
      const key = commanderKey(event.source, event.commander)
      commander[player].set(key, (commander[player].get(key) ?? 0) + event.dealt.commander)
    }
    const out = life[player] <= 0 || poison[player] >= LETHAL_POISON ||
      [...commander[player].values()].some((amount) => amount >= LETHAL_COMMANDER_DAMAGE)
    if (!out) details[player] = null
    else if (!details[player]) details[player] = { round: event.round, cause: event.type === 'damage' ? 'damage' : 'unknown', source: event.type === 'damage' ? event.source : null }
  }
  return details
}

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
