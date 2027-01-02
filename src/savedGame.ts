import { logDebugEvent } from './debugLog'
import { DAMAGE_KINDS, nameKey, namesError, newGame, type GameState, type Pod } from './game'
import { isHexColor, isPalette } from './palettes'

const STORAGE_KEY = 'sleeve-up:game'
const POD_KEY = 'sleeve-up:pod'
/**
 * Bump whenever `GameState` (or anything in it) changes shape or meaning, so games saved by an older version of the
 * app are discarded instead of resumed with data the current game can't handle.
 */
export const SAVE_VERSION = 5

type Check = (value: unknown) => boolean

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isString: Check = (value) => typeof value === 'string'
const isNumber: Check = (value) => typeof value === 'number' && Number.isFinite(value)
const isCount: Check = (value) => Number.isInteger(value) && (value as number) >= 0
const isTimestamp: Check = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isNullable = (check: Check): Check => (value) => value === null || check(value)
const isArrayOf = (check: Check, length?: number): Check => (value) =>
  Array.isArray(value) && (length === undefined || value.length === length) && value.every(check)
/** An object with at least these fields, each passing its check. */
const isShape = (shape: Record<string, Check>): Check => (value) =>
  isObject(value) && Object.entries(shape).every(([key, check]) => check(value[key]))

const PAIRING_KINDS = ['partner', 'partner-with', 'partner-group', 'choose-background', 'background', 'doctors-companion', 'doctor']
const isPairing: Check = (value) =>
  isObject(value) &&
  PAIRING_KINDS.includes(value.kind as string) &&
  (value.kind !== 'partner-with' || isString(value.name)) &&
  (value.kind !== 'partner-group' || isString(value.group))
const isCommander = isShape({
  id: isString,
  oracleId: isString,
  name: isString,
  set: isString,
  setName: isString,
  collectorNumber: isString,
  released: isString,
  imageUrl: isString,
  artUrl: isString,
  backImageUrl: (value) => value === undefined || value === null || isString(value),
  pairings: (value) => value === undefined || isArrayOf(isPairing)(value),
  colorIdentity: (value) => value === undefined || isArrayOf((color) => ['W', 'U', 'B', 'R', 'G'].includes(color as string))(value),
})
const isDamageAmounts = isShape(Object.fromEntries(DAMAGE_KINDS.map((kind) => [kind, isCount])))

/** Whether a stored game matches everything the current game understands; anything else is not resumed. */
function isCompatibleGame(value: unknown): value is GameState {
  const seats = newGame().players.length
  const isSeat: Check = (seat) => Number.isInteger(seat) && (seat as number) >= 0 && (seat as number) < seats
  const isEvent: Check = (event) => {
    if (!isObject(event)) return false
    switch (event.type) {
      case 'life':
        return isShape({ round: isCount, turnPlayer: isSeat, player: isSeat, amount: isNumber, lifeBefore: isNumber, lifeAfter: isNumber, at: isTimestamp, autoPass: (value) => value === undefined || value === true })(event)
      case 'pass':
        return isShape({ round: isCount, from: isSeat, to: isSeat, at: isTimestamp })(event)
      case 'scoop':
        return isShape({ round: isCount, turnPlayer: isSeat, player: isSeat, at: isTimestamp })(event) && event.turnPlayer === event.player
      case 'damage':
        return isShape({
          round: isCount,
          turnPlayer: isSeat,
          source: isSeat,
          commander: isNullable(isString),
          player: isSeat,
          dealt: isDamageAmounts,
          lifeBefore: isNumber,
          lifeAfter: isNumber,
          at: isTimestamp,
          autoPass: (value) => value === undefined || value === true,
        })(event)
      default:
        return false
    }
  }
  return isShape({
    phase: (phase) => phase === 'game',
    palette: isPalette,
    bracket: isNullable((bracket) => Number.isInteger(bracket) && (bracket as number) >= 1 && (bracket as number) <= 5),
    players: (players) =>
      Array.isArray(players) &&
      players.length === seats &&
      players.every(
        (player, id) =>
          isShape({ name: isString, life: isNumber, commanders: isArrayOf(isCommander), color: isNullable(isHexColor), flipped: (value) => value === undefined || isArrayOf(isString)(value) })(player) &&
          (player as { id: unknown }).id === id &&
          (player as { commanders: unknown[] }).commanders.length <= 2,
      ),
    activePlayer: isSeat,
    startingPlayer: isSeat,
    round: (round) => Number.isInteger(round) && (round as number) >= 1,
    log: isArrayOf(isEvent),
    damageTracking: (tracking) => typeof tracking === 'boolean',
    damage: isNullable(
      isShape({
        source: isSeat,
        commander: isNullable(isString),
        dealt: isArrayOf(isDamageAmounts, seats),
        lifeBefore: isArrayOf(isNumber, seats),
        out: isArrayOf((out) => typeof out === 'boolean', seats),
      }),
    ),
    rolls: isNullable(isArrayOf(isCount, seats)),
  })(value)
}

/** The game in progress, if one was stored by this version of the app and has not ended. */
export function loadSavedGame(): GameState | null {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
    const stored: unknown = JSON.parse(raw ?? 'null')
    if (isObject(stored) && stored.version === SAVE_VERSION && isCompatibleGame(stored.game)) return stored.game
  } catch {
    // Unreadable JSON is treated like an incompatible save.
  }
  if (raw === null) return null
  // Discard anything that can't be resumed, so it is never tried again.
  logDebugEvent({ kind: 'system', label: 'Discarded incompatible saved game' })
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage unavailable.
  }
  return null
}

/** Stores a game in progress after every change; any other phase clears it, so ended games are never resumed. */
export function saveGame(game: GameState) {
  try {
    if (game.phase === 'game') localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: SAVE_VERSION, game }))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage can be full or unavailable (private mode); the game simply won't resume.
  }
}

const isPod = (value: unknown): value is Pod =>
  isShape({
    palette: isPalette,
    bracket: isNullable((bracket) => Number.isInteger(bracket) && (bracket as number) >= 1 && (bracket as number) <= 5),
    damageTracking: (tracking) => typeof tracking === 'boolean',
    players: isArrayOf(
      (player) => isShape({ name: isString, commanders: isArrayOf(isCommander), color: isNullable(isHexColor) })(player) && (player as Pod['players'][number]).commanders.length <= 2,
      newGame().players.length,
    ),
  })(value) && namesError((value as Pod).players.map((player) => player.name), (value as Pod).players.length) === null

/** The pod of the last game played, if any was stored and is still understood. */
export function loadLastPod(): Pod | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(POD_KEY) ?? 'null')
    return isPod(stored) ? stored : null
  } catch {
    return null
  }
}

/** Remembers a game's pod once it is being played, including commanders and colors changed during the game. */
export function saveLastPod(game: GameState) {
  if (game.phase !== 'game') return
  const pod: Pod = {
    palette: game.palette,
    bracket: game.bracket,
    damageTracking: game.damageTracking,
    players: game.players.map(({ name, commanders, color }) => ({ name, commanders, color })),
  }
  try {
    localStorage.setItem(POD_KEY, JSON.stringify(pod))
  } catch {
    // Storage unavailable; the pod simply isn't remembered.
  }
}

/** The command zone and tile color a player used in the last game, matched by name (case-insensitive). */
export function lastPodSeat(pod: Pod | null, name: string): Pod['players'][number] | null {
  return pod?.players.find((player) => nameKey(player.name) === nameKey(name)) ?? null
}
