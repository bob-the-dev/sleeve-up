import type { GameAction, GameState } from './game'

// A device-local trail of what was pressed and dispatched, for debugging; separate from the game's own log.
const STORAGE_KEY = 'sleeve-up:debug-log'
export const DEBUG_LOG_LIMIT = 1000

export type DebugSnapshot = {
  phase: GameState['phase']
  round: number
  activePlayer: number | null
  life: number[]
  damageSource: number | null
}

export type DebugEvent = {
  at: string
  /** `click`: a button or control was pressed; `action`: a game action was dispatched; `system`: something the app did by itself. */
  kind: 'click' | 'action' | 'system'
  /** The pressed control's accessible name, or a description of a system event. */
  label?: string
  action?: GameAction
  /** What an undo reverted, in the words of the undo toast. */
  reverted?: string
  /** The game right before the event. */
  state?: DebugSnapshot
}

let cache: DebugEvent[] | null = null

export function loadDebugLog(): DebugEvent[] {
  if (cache) return cache
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    cache = Array.isArray(stored) ? (stored as DebugEvent[]) : []
  } catch {
    cache = []
  }
  return cache
}

export function snapshot(game: GameState): DebugSnapshot {
  return {
    phase: game.phase,
    round: game.round,
    activePlayer: game.activePlayer,
    life: game.players.map((player) => player.life),
    damageSource: game.damage?.source ?? null,
  }
}

export function logDebugEvent(event: Omit<DebugEvent, 'at'>, game?: GameState) {
  const entry: DebugEvent = { at: new Date().toISOString(), ...event, ...(game && { state: snapshot(game) }) }
  cache = [...loadDebugLog(), entry].slice(-DEBUG_LOG_LIMIT)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
  } catch {
    // Storage full or unavailable; the log still lives in memory for this visit.
  }
}

export function clearDebugLog() {
  cache = []
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage unavailable.
  }
}

export const debugLogJson = () => JSON.stringify(loadDebugLog(), null, 2)

export function copyDebugLog(): Promise<void> {
  return navigator.clipboard.writeText(debugLogJson())
}

export function downloadDebugLog() {
  const url = URL.createObjectURL(new Blob([debugLogJson()], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `sleeve-up-debug-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/** The accessible name of the control a click landed on, or null when it wasn't on a control. */
export function clickedControlLabel(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  const control = target.closest('button, a, input, select, summary, [role="button"], [role="menuitem"], [role="radio"], [role="option"]')
  if (!control) return null
  const labelledBy = control.getAttribute('aria-labelledby')
  const label =
    control.getAttribute('aria-label') ??
    (labelledBy ? document.getElementById(labelledBy)?.textContent : null) ??
    (control instanceof HTMLInputElement ? (control.labels?.[0]?.textContent ?? control.value) : control.textContent)
  const text = (label ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
  return text || control.tagName.toLowerCase()
}

declare global {
  interface Window {
    sleeveUpLog?: { events: () => DebugEvent[]; json: () => string; copy: () => Promise<void>; download: () => void; clear: () => void }
  }
}

/** Exposes the log in the browser console as `sleeveUpLog`. */
export function installDebugConsole() {
  window.sleeveUpLog = { events: () => [...loadDebugLog()], json: debugLogJson, copy: copyDebugLog, download: downloadDebugLog, clear: clearDebugLog }
}
