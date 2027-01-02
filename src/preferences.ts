/** App preferences for this device, kept across games (not part of the game state). */
export type Preferences = {
  playerNames: boolean
  commanderNames: boolean
}

const STORAGE_KEY = 'sleeve-up:preferences'
export const defaultPreferences: Preferences = { playerNames: true, commanderNames: true }

export function loadPreferences(): Preferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (typeof stored !== 'object' || stored === null) return defaultPreferences
    const { playerNames, commanderNames } = stored as Record<string, unknown>
    return {
      playerNames: typeof playerNames === 'boolean' ? playerNames : defaultPreferences.playerNames,
      commanderNames: typeof commanderNames === 'boolean' ? commanderNames : defaultPreferences.commanderNames,
    }
  } catch {
    return defaultPreferences
  }
}

export function savePreferences(preferences: Preferences) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // Storage unavailable; the preferences last until the page closes.
  }
}
