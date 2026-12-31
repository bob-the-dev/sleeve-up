import type { Commander } from './scryfall'

const STORAGE_KEY = 'sleeve-up:commanders'
const MAX_HISTORY = 30

const isCommander = (value: unknown): value is Commander => {
  const item = value as Record<string, unknown> | null
  return (
    typeof item === 'object' && item !== null &&
    ['id', 'oracleId', 'name', 'set', 'setName', 'collectorNumber', 'released', 'imageUrl', 'artUrl'].every(
      (key) => typeof item[key] === 'string',
    )
  )
}

/** Previously used commanders, most recent first; one entry per card, remembering the last chosen printing. */
export function loadCommanderHistory(): Commander[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(stored) ? unique(stored.filter(isCommander)) : []
  } catch {
    return []
  }
}

export function saveCommanderHistory(used: (Commander | null)[]): void {
  const picked = used.filter((commander): commander is Commander => commander !== null)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(unique([...picked, ...loadCommanderHistory()]).slice(0, MAX_HISTORY)))
  } catch {
    // Storage can be unavailable (e.g. private browsing); commanders then simply aren't remembered.
  }
}

function unique(commanders: Commander[]): Commander[] {
  const seen = new Set<string>()
  return commanders.filter((commander) => {
    if (seen.has(commander.oracleId)) return false
    seen.add(commander.oracleId)
    return true
  })
}
