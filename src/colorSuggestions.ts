import { dictionaryColors } from './colorDictionary'
import type { Commander } from './scryfall'

export type ColorSuggestion = { name: string; hex: string }

// The dictionary colors closest to each color of Magic; black avoids the app's own near-black background.
const IDENTITY_COLORS: Record<string, ColorSuggestion> = {
  W: { name: 'White: Sulpher Yellow', hex: '#f5ecc2' },
  U: { name: 'Blue: Blue', hex: '#006eb8' },
  B: { name: 'Black: Slate Color', hex: '#34454c' },
  R: { name: 'Red: Spectrum Red', hex: '#e31f26' },
  G: { name: 'Green: Diamine Green', hex: '#1a7444' },
}
const COLORLESS: ColorSuggestion = { name: 'Colorless: Mineral Gray', hex: '#a2b0ad' }

/** One color per color in the combined identity of the command zone, in WUBRG order. */
export function identityColors(commanders: readonly Commander[]): ColorSuggestion[] {
  if (commanders.length === 0 || commanders.some((commander) => !commander.colorIdentity)) return []
  const identity = new Set(commanders.flatMap((commander) => commander.colorIdentity ?? []))
  const colors = 'WUBRG'.split('').filter((color) => identity.has(color)).map((color) => IDENTITY_COLORS[color])
  return colors.length > 0 ? colors : [COLORLESS]
}

const toHex = (channels: number[]) => `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`
const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const rgbOf = (hex: string) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16))

/** Distance between two #rrggbb colors in RGB (0–441). */
export const colorDistance = (a: string, b: string) => distance(rgbOf(a), rgbOf(b))

/** The dictionary color nearest to a color, to name it. */
export function nearestDictionaryColor(hex: string): ColorSuggestion {
  const rgb = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16))
  let best = dictionaryColors[0]
  let bestDistance = Infinity
  for (const color of dictionaryColors) {
    const d = distance(rgb, [1, 3, 5].map((index) => parseInt(color.hex.slice(index, index + 2), 16)))
    if (d < bestDistance) {
      best = color
      bestDistance = d
    }
  }
  return best
}

const SAMPLE_SIZE = 48
const MAX_ART_COLORS = 3
const MIN_DIFFERENCE = 70

/**
 * The most prominent colors of an image: pixels are grouped into coarse color buckets, and buckets are ranked by size,
 * favouring vivid colors over the muddy and dark tones most art is full of. Picks are kept visibly different.
 */
export function prominentColors(pixels: Uint8ClampedArray, count = MAX_ART_COLORS): string[] {
  const buckets = new Map<number, { sum: number[]; size: number }>()
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] < 128) continue
    const [r, g, b] = [pixels[index], pixels[index + 1], pixels[index + 2]]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bucket = buckets.get(key) ?? { sum: [0, 0, 0], size: 0 }
    bucket.sum[0] += r
    bucket.sum[1] += g
    bucket.sum[2] += b
    bucket.size += 1
    buckets.set(key, bucket)
  }
  const ranked = [...buckets.values()]
    .map(({ sum, size }) => {
      const color = sum.map((channel) => channel / size)
      const max = Math.max(...color)
      const min = Math.min(...color)
      const saturation = max === 0 ? 0 : (max - min) / max
      const brightness = max / 255
      return { color, score: size * (0.3 + saturation) * (brightness < 0.2 ? 0.3 : 1) }
    })
    .sort((a, b) => b.score - a.score)
  const picked: number[][] = []
  for (const { color } of ranked) {
    if (picked.every((other) => distance(color, other) >= MIN_DIFFERENCE)) picked.push(color)
    if (picked.length === count) break
  }
  return picked.map(toHex)
}

const artCache = new Map<string, Promise<string[]>>()

/** Prominent colors of a card's art, sampled from a downscaled copy (Scryfall serves images with CORS headers). */
export function artColors(url: string): Promise<string[]> {
  const cached = artCache.get(url)
  if (cached) return cached
  const colors = new Promise<string[]>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = SAMPLE_SIZE
        canvas.height = SAMPLE_SIZE
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) throw new Error('No canvas')
        context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
        resolve(prominentColors(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data))
      } catch (error) {
        reject(error)
      }
    }
    image.onerror = () => reject(new Error(`Could not load ${url}`))
    image.src = url
  })
  // A failed load may succeed later (e.g. once back online).
  colors.catch(() => artCache.delete(url))
  artCache.set(url, colors)
  return colors
}
