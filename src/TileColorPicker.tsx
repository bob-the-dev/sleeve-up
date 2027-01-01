import { useEffect, useState } from 'react'
import { dictionaryColors } from './colorDictionary'
import { artColors, identityColors, nearestDictionaryColor, type ColorSuggestion } from './colorSuggestions'
import type { Commander } from './scryfall'

type Props = {
  playerName: string
  /** The player's own color, or null for the pod palette's color. */
  value: string | null
  /** The pod palette's color for this seat. */
  podColor: string
  commanders: readonly Commander[]
  onChange: (color: string | null) => void
}

/** Choose a player's tile color: the pod's color, suggestions from the commanders' identity and art, or any dictionary color. */
export function TileColorPicker({ playerName, value, podColor, commanders, onChange }: Props) {
  const [art, setArt] = useState<{ key: string; colors: ColorSuggestion[] }>({ key: '', colors: [] })
  const [showAll, setShowAll] = useState(false)
  const artKey = commanders.map((commander) => commander.artUrl).join(' ')

  useEffect(() => {
    if (!artKey) return
    let current = true
    Promise.all(commanders.map((commander) => artColors(commander.artUrl).catch(() => [])))
      .then((found) => {
        // One pick from each card first, so a partner's art is represented too.
        const merged = [...new Set(found.flatMap((colors, card) => colors.map((hex, rank) => ({ hex, order: rank * found.length + card })))
          .sort((a, b) => a.order - b.order)
          .map(({ hex }) => hex))].slice(0, 3)
        if (current) setArt({ key: artKey, colors: merged.map((hex) => ({ hex, name: `Art: ${nearestDictionaryColor(hex).name}` })) })
      })
    return () => {
      current = false
    }
    // The art URLs identify the commanders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artKey])

  const groups: { title: string; colors: ColorSuggestion[] }[] = [
    { title: 'Identity', colors: identityColors(commanders) },
    { title: 'Art', colors: art.key === artKey ? art.colors : [] },
  ]
  const suggested = new Set([podColor, ...groups.flatMap((group) => group.colors.map((color) => color.hex))])
  const custom = value !== null && !suggested.has(value) ? value : null

  const swatch = ({ name, hex }: ColorSuggestion, selected: boolean, onSelect: () => void) => (
    <button
      key={hex}
      className="color-swatch"
      type="button"
      style={{ backgroundColor: hex }}
      aria-label={name}
      aria-pressed={selected}
      onClick={onSelect}
    />
  )

  return (
    <div className="tile-colors" role="group" aria-label={`${playerName}'s tile color`}>
      <div className="tile-color-row">
        <div className="tile-color-group">
          <span aria-hidden="true">Pod</span>
          <div>{swatch({ name: 'Pod color', hex: podColor }, value === null, () => onChange(null))}</div>
        </div>
        {groups.map((group) => group.colors.length > 0 && (
          <div className="tile-color-group" key={group.title}>
            <span aria-hidden="true">{group.title}</span>
            <div>{group.colors.map((color) => swatch(color, value === color.hex, () => onChange(color.hex)))}</div>
          </div>
        ))}
        <div className="tile-color-group">
          <span aria-hidden="true">More</span>
          <div>
            <button
              className={`color-swatch more${custom ? ' custom' : ''}`}
              type="button"
              style={custom ? { backgroundColor: custom } : undefined}
              aria-label={custom ? `All colors, chosen: ${nearestDictionaryColor(custom).name}` : 'All colors'}
              aria-expanded={showAll}
              onClick={() => setShowAll((shown) => !shown)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={showAll ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} /></svg>
            </button>
          </div>
        </div>
      </div>
      {showAll && (
        <div className="tile-color-grid" role="group" aria-label="All colors">
          {dictionaryColors.map((color) => swatch(color, value === color.hex, () => onChange(color.hex)))}
        </div>
      )}
    </div>
  )
}
