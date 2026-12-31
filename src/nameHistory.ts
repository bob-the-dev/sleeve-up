import { cleanName, nameKey } from './game'

const STORAGE_KEY = 'sleeve-up:names'
const MAX_HISTORY = 30
/** Default seat names ("Player 1"–"Player 4") are never remembered. */
const DEFAULT_NAME = /^player [1-4]$/i

export type NameHistory = {
  /** Previously used names, most recent first. */
  names: string[]
  /** The name last used at each seat, by seat index ('' when unknown). */
  seats: string[]
}

const isRemembered = (name: string) => cleanName(name) !== '' && !DEFAULT_NAME.test(cleanName(name))

/** Keeps the first (most recent) spelling of each name, ignoring case. */
function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>()
  return names.filter((name) => {
    const key = nameKey(name)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function loadNameHistory(): NameHistory {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<NameHistory> | null
    const strings = (value: unknown) =>
      Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
    return {
      names: uniqueNames(strings(stored?.names).filter(isRemembered).map(cleanName)),
      seats: strings(stored?.seats).map((name) => (isRemembered(name) ? cleanName(name) : '')),
    }
  } catch {
    return { names: [], seats: [] }
  }
}

/** Remembers the pod's names: moves them to the front of the history and stores them per seat. */
export function saveNameHistory(seatNames: string[]): void {
  const used = seatNames.map(cleanName).filter(isRemembered)
  // The pod's spelling replaces any earlier spelling of the same name (e.g. "sanne" replaces "Sanne").
  const history: NameHistory = {
    names: uniqueNames([...used, ...loadNameHistory().names]).slice(0, MAX_HISTORY),
    seats: seatNames.map((name) => (isRemembered(name) ? cleanName(name) : '')),
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history))
  } catch {
    // Storage can be unavailable (e.g. private browsing); names then simply aren't remembered.
  }
}
