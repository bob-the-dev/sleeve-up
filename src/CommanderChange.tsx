import { useEffect, useState } from 'react'
import { CommanderPicker } from './CommanderPicker'
import type { CommandZone } from './commanderHistory'
import type { Player } from './game'
import { paletteColor } from './palettes'
import { canPair, fetchCommander, secondCardLabel, type Commander } from './scryfall'
import { TileColorPicker } from './TileColorPicker'

type Props = {
  players: Player[]
  palette: number
  /** The seat that opens first: the player whose menu was used. */
  initialSeat: number
  history: CommandZone[]
  onSave: (seat: number, commanders: Commander[], color: string | null) => void
  onClose: () => void
}

/** Change a player's commanders and tile color during the game, e.g. when they switch decks. */
export function CommanderChange({ players, palette, initialSeat, history, onSave, onClose }: Props) {
  const [seat, setSeat] = useState(initialSeat)
  const [zone, setZone] = useState<Commander[]>(players[initialSeat].commanders)
  const [color, setColor] = useState(players[initialSeat].color)
  const [slot, setSlot] = useState<0 | 1>(0)
  const player = players[seat]
  const first = zone[0] as Commander | undefined
  const canHaveSecond = (first?.pairings?.length ?? 0) > 0

  const pickSeat = (next: number) => {
    setSeat(next)
    setZone(players[next].commanders)
    setColor(players[next].color)
    setSlot(0)
  }

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [onClose])

  // Commanders remembered before pairings or colors were known get them looked up.
  const incomplete = zone.find((commander) => commander.pairings === undefined || commander.colorIdentity === undefined)
  useEffect(() => {
    if (!incomplete) return
    const controller = new AbortController()
    fetchCommander(incomplete.id, controller.signal)
      .then((card) => {
        if (!card) return
        const update = { pairings: card.pairings ?? [], colorIdentity: card.colorIdentity ?? [] }
        setZone((current) => current.map((commander) => (commander.oracleId === incomplete.oracleId ? { ...commander, ...update } : commander)))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [incomplete])

  return (
    <div className="setup-modal commander-change" role="dialog" aria-modal="true" aria-labelledby="commander-change-title">
      <form
        className="setup-panel"
        onSubmit={(event) => {
          event.preventDefault()
          onSave(seat, zone, color)
        }}
      >
        <div className="setup-top">
          <h1 id="commander-change-title">Change commander</h1>
          <button className="text-button" type="button" onClick={onClose}>Cancel</button>
        </div>
        <div className="change-seats" role="group" aria-label="Player">
          {players.map((option) => (
            <button
              key={option.id}
              className={`change-seat seat-${option.id + 1}`}
              type="button"
              aria-pressed={option.id === seat}
              onClick={() => pickSeat(option.id)}
            >
              {option.name}
            </button>
          ))}
        </div>
        {canHaveSecond && first && (
          <div className="change-slots" role="group" aria-label="Card">
            <button type="button" className="text-button" aria-pressed={slot === 0} onClick={() => setSlot(0)}>Commander</button>
            <button type="button" className="text-button" aria-pressed={slot === 1} onClick={() => setSlot(1)}>{secondCardLabel(first)}</button>
          </div>
        )}
        <CommanderPicker
          key={`${seat}-${slot}`}
          playerName={player.name}
          seat={seat}
          value={zone[slot] ?? null}
          zone={zone}
          history={history}
          partnerOf={slot === 1 ? first : undefined}
          onChange={(commander) => {
            if (slot === 1) return setZone(commander ? [zone[0], commander] : [zone[0]])
            // A second card that doesn't fit the new first one is dropped.
            const second = zone[1]
            setZone(commander ? [commander, ...(second && canPair(commander, second) ? [second] : [])] : [])
          }}
          onPickZone={(picked) => {
            setZone(picked)
            setSlot(0)
          }}
        />
        <TileColorPicker playerName={player.name} value={color} podColor={paletteColor(palette, seat)} commanders={zone} onChange={setColor} />
        <button className="primary-button" type="submit">Save</button>
      </form>
    </div>
  )
}
