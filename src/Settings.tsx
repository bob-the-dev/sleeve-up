import { useEffect, useState } from 'react'
import type { Player } from './game'
import { paletteColor } from './palettes'
import { MM_MAX, MM_MIN } from './preferences'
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

  // The per-device guess, measured from CSS, so the slider starts there until the card has been matched.
  const [estimate] = useState(() => {
    const probe = document.createElement('div')
    probe.style.cssText = 'position:absolute;visibility:hidden;width:calc(100 * var(--mm-estimate))'
    document.body.append(probe)
    const width = probe.getBoundingClientRect().width / 100
    probe.remove()
    return width || 96 / 25.4
  })
  const mm = preferences.mm ?? estimate
  const setMm = (value: number | null) => onPreferences({ ...preferences, mm: value === null ? null : Math.min(MM_MAX, Math.max(MM_MIN, Math.round(value * 100) / 100)) })

  const nameSwitch = (key: 'playerNames' | 'commanderNames', title: string, on: string, off: string) => (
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
        <section aria-labelledby="settings-display">
          <h2 id="settings-display">Display</h2>
          <label className="setup-switch">
            <input type="checkbox" role="switch" checked={preferences.use3D} onChange={(event) => onPreferences({ ...preferences, use3D: event.target.checked })} />
            <span className="setup-switch-text">
              <strong>3D visuals</strong>
              <span>{preferences.use3D ? '3D slabs, cards and dice.' : 'Flat slabs and cards, with immediate dice results.'}</span>
            </span>
          </label>
        </section>
        <section className="settings-calibrate" aria-labelledby="settings-card-size">
          <h2 id="settings-card-size">Card size</h2>
          <p>Screens don't tell their real size. Hold a Magic card against the outline and adjust until they're equally wide, so cards show life-size.</p>
          <div className="settings-card" aria-hidden="true">63 mm</div>
          <div className="settings-calibrate-row">
            <button className="secondary-button" type="button" aria-label="Smaller" onClick={() => setMm(mm - 0.02)}>−</button>
            <input type="range" min={MM_MIN} max={MM_MAX} step={0.01} value={mm} aria-label="Card width on this screen" onChange={(event) => setMm(Number(event.target.value))} />
            <button className="secondary-button" type="button" aria-label="Larger" onClick={() => setMm(mm + 0.02)}>+</button>
            <button className="text-button" type="button" disabled={preferences.mm === null} onClick={() => setMm(null)}>Reset</button>
          </div>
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
