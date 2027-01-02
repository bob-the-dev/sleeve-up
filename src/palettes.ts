import type { CSSProperties } from 'react'
import { fourColorCombinations } from './colorDictionary'

// Pod palettes: every four-color combination from the Dictionary of Color Combinations.
export const palettes = fourColorCombinations

export const defaultPalette = 257
export const isPalette = (value: unknown): value is number => palettes.some((palette) => palette.id === value)
export const isHexColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)

/** The pod palette's color for a seat. */
export const paletteColor = (id: number, seat: number): string =>
  (palettes.find((option) => option.id === id) ?? palettes.find((option) => option.id === defaultPalette)!).colors[seat % 4]

/** Each seat's tile color: the player's own choice, or the pod palette's color for that seat. */
export const seatColors = (id: number, overrides: readonly (string | null | undefined)[] = []): string[] =>
  [0, 1, 2, 3].map((seat) => overrides[seat] ?? paletteColor(id, seat))

export function paletteStyle(id: number, overrides?: readonly (string | null | undefined)[]): CSSProperties {
  return Object.fromEntries(seatColors(id, overrides).map((color, index) => [`--seat-${index + 1}`, color])) as CSSProperties
}
