import type { Commander } from './scryfall'

const STORAGE_KEY = 'sleeve-up:commanders'
const MAX_HISTORY = 30

/** One remembered command zone: a single commander, or a pair (partners, a background, a Doctor and companion). */
export type CommandZone = Commander[]

const isCommander = (value: unknown): value is Commander => {
  const item = value as Record<string, unknown> | null
  return (
    typeof item === 'object' && item !== null &&
    ['id', 'oracleId', 'name', 'set', 'setName', 'collectorNumber', 'released', 'imageUrl', 'artUrl'].every(
      (key) => typeof item[key] === 'string',
    ) &&
    (item.pairings === undefined || Array.isArray(item.pairings))
  )
}

/** Entries saved before pairs existed are single commanders; they become one-card zones. */
const toZone = (value: unknown): CommandZone | null => {
  const zone = Array.isArray(value) ? value : [value]
  return zone.length >= 1 && zone.length <= 2 && zone.every(isCommander) ? zone : null
}

/** Previously used command zones, most recent first; one entry per card or pair, remembering the last chosen printings. */
export function loadCommanderHistory(): CommandZone[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(stored) ? unique(stored.map(toZone).filter((zone): zone is CommandZone => zone !== null)) : []
  } catch {
    return []
  }
}

export function saveCommanderHistory(used: CommandZone[]): void {
  const picked = used.filter((zone) => zone.length > 0)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(unique([...picked, ...loadCommanderHistory()]).slice(0, MAX_HISTORY)))
  } catch {
    // Storage can be unavailable (e.g. private browsing); commanders then simply aren't remembered.
  }
}

/** The same cards in either order are the same entry. */
const zoneKey = (zone: CommandZone) => zone.map((commander) => commander.oracleId).sort().join('+')

function unique(zones: CommandZone[]): CommandZone[] {
  const seen = new Set<string>()
  return zones.filter((zone) => {
    if (seen.has(zoneKey(zone))) return false
    seen.add(zoneKey(zone))
    return true
  })
}
