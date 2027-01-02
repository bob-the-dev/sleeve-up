import { useEffect, useState } from 'react'
import type { Player } from './game'
import { paletteColor } from './palettes'
import type { Preferences } from './preferences'
import { TileColorPicker } from './TileColorPicker'

type Props = {
  players: Player[]
  palette: number
  preferences: Preferences
  onPreferences: (preferences: Preferences) => void
  onColor: (seat: number, color: string | null) => void
  onCopyDebugLog: () => void
  onClose: () => void
}

/** App settings, apart from the game actions in the active player's menu; changes apply straight away. */
export function Settings({ players, palette, preferences, onPreferences, onColor, onCopyDebugLog, onClose }: Props) {
  const [seat, setSeat] = useState(0)
  const player = players[seat]

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [onClose])

  const nameSwitch = (key: keyof Preferences, title: string, on: string, off: string) => (
    <label className="setup-switch">
      <input type="checkbox" role="switch" checked={preferences[key]} onChange={(event) => onPreferences({ ...preferences, [key]: event.target.checked })} />
      <span className="setup-switch-text">
        <strong>{title}</strong>
        <span>{preferences[key] ? on : off}</span>
      </span>
    </label>
  )

  return (
    <div className="setup-modal settings" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div className="setup-panel">
        <div className="setup-top">
          <h1 id="settings-title">Settings</h1>
          <button className="text-button" type="button" autoFocus onClick={onClose}>Done</button>
        </div>
        <section aria-labelledby="settings-names">
          <h2 id="settings-names">Names</h2>
          {nameSwitch('playerNames', 'Player names', 'Shown on each life total.', 'Hidden on the life totals.')}
          {nameSwitch('commanderNames', 'Commander names', 'Shown next to the player name.', 'Hidden on the life totals.')}
        </section>
        <section aria-labelledby="settings-colors">
          <h2 id="settings-colors">Player colors</h2>
          <div className="change-seats" role="group" aria-label="Player">
            {players.map((option) => (
              <button
                key={option.id}
                className={`change-seat seat-${option.id + 1}`}
                type="button"
                aria-pressed={option.id === seat}
                onClick={() => setSeat(option.id)}
              >
                {option.name}
              </button>
            ))}
          </div>
          <TileColorPicker
            playerName={player.name}
            value={player.color}
            podColor={paletteColor(palette, seat)}
            commanders={player.commanders}
            onChange={(color) => onColor(seat, color)}
          />
        </section>
        <div className="settings-links">
          <button className="secondary-button" type="button" onClick={onCopyDebugLog}>Copy debug log</button>
          <a className="text-button" href="/">Sleeve Up home</a>
        </div>
      </div>
    </div>
  )
}
