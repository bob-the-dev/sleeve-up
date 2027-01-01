import type { CSSProperties } from 'react'

// Four-color combinations from the Dictionary of Color Combinations.
export const palettes = [
  { id: 257, colors: ['#e31f26', '#fcb315', '#006eb8', '#a36aa5'] },
  { id: 278, colors: ['#fdbf68', '#d6b43e', '#437742', '#004f46'] },
  { id: 281, colors: ['#ffefae', '#00978d', '#96d1aa', '#007190'] },
  { id: 282, colors: ['#da525d', '#c59f6b', '#96d1aa', '#b984af'] },
  { id: 284, colors: ['#e2625e', '#ffdd00', '#00b49b', '#004f46'] },
  { id: 286, colors: ['#ae5224', '#fcb315', '#00939b', '#40456a'] },
  { id: 294, colors: ['#f5ecc2', '#fdbf68', '#437742', '#97acc8'] },
  { id: 299, colors: ['#c53c69', '#eea78c', '#819238', '#007190'] },
  { id: 301, colors: ['#e31f26', '#ebd3a2', '#8fa071', '#a36aa5'] },
  { id: 312, colors: ['#ae5224', '#f99d1b', '#709390', '#005b8d'] },
] as const

export const defaultPalette = palettes[0].id
export const isPalette = (value: unknown): value is number => palettes.some((palette) => palette.id === value)

function foreground(hex: string): string {
  const channels = [1, 3, 5].map((index) => {
    const channel = parseInt(hex.slice(index, index + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
  return luminance > 0.179 ? 'var(--black)' : 'var(--white)'
}

export function paletteStyle(id: number): CSSProperties {
  const palette = palettes.find((option) => option.id === id) ?? palettes[0]
  return Object.fromEntries(palette.colors.flatMap((color, index) => [
    [`--seat-${index + 1}`, color],
    [`--seat-ink-${index + 1}`, foreground(color)],
  ])) as CSSProperties
}
