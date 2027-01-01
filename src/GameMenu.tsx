import { useEffect, useRef, useState } from 'react'

/** The active player's overflow menu, below Pass and Undo; holds the less common game actions. */
export function GameMenu({ onEndGame, onCopyDebugLog, onScoop, onChangeCommander, playerName, canScoop }: { onEndGame: () => void; onCopyDebugLog: () => void; onScoop: () => void; onChangeCommander: () => void; playerName: string; canScoop: boolean }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const firstItem = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    firstItem.current?.focus()
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      toggle.current?.focus()
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return (
    <div className="game-menu" ref={root}>
      {open && (
        <div className="game-menu-list" role="menu" aria-label="Game menu">
          <button ref={firstItem} type="button" role="menuitem" onClick={onEndGame}>
            End game
          </button>
          <button type="button" role="menuitem" aria-label={`Scoop ${playerName}`} disabled={!canScoop} onClick={() => { setOpen(false); onScoop() }}>
            Scoop
          </button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onChangeCommander() }}>
            Change commander
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onCopyDebugLog()
            }}
          >
            Copy debug log
          </button>
        </div>
      )}
      <button
        ref={toggle}
        className="game-menu-toggle"
        type="button"
        aria-label="Game menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14" /></svg>
      </button>
    </div>
  )
}
