/** App preferences for this device, kept across games (not part of the game state). */
export type Preferences = {
  playerNames: boolean
  commanderNames: boolean
  /** Use 3D graphics instead of the flat board, cards and number-only roll. */
  use3D: boolean
  /** CSS px per real millimeter, measured with a card in Settings; null uses the per-device estimate. */
  mm: number | null
}

/** The calibration's range in CSS px per mm (96 dpi monitors are 3.78; phones reach about 7). */
export const MM_MIN = 2.5
export const MM_MAX = 9

const STORAGE_KEY = 'sleeve-up:preferences'
export const defaultPreferences: Preferences = { playerNames: true, commanderNames: true, use3D: true, mm: null }

export function loadPreferences(): Preferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (typeof stored !== 'object' || stored === null) return defaultPreferences
    const { playerNames, commanderNames, use3D, mm } = stored as Record<string, unknown>
    return {
      playerNames: typeof playerNames === 'boolean' ? playerNames : defaultPreferences.playerNames,
      commanderNames: typeof commanderNames === 'boolean' ? commanderNames : defaultPreferences.commanderNames,
      use3D: typeof use3D === 'boolean' ? use3D : defaultPreferences.use3D,
      mm: typeof mm === 'number' && mm >= MM_MIN && mm <= MM_MAX ? mm : null,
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
