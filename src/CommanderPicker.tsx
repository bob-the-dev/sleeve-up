import { useEffect, useRef, useState } from 'react'
import { fetchPrintings, searchCommanders, type Commander } from './scryfall'

const SEARCH_DELAY = 300
const MIN_QUERY = 2
const MAX_RESULTS = 20

type Props = {
  playerName: string
  seat: number
  value: Commander | null
  history: Commander[]
  onChange: (commander: Commander | null) => void
}

type Status = 'idle' | 'loading' | 'error'

const printingLabel = (commander: Commander) =>
  `${commander.set.toUpperCase()} #${commander.collectorNumber} · ${commander.released.slice(0, 4)}`

/** Search Scryfall for one player's commander, pick a recent one, or choose another printing. */
export function CommanderPicker({ playerName, seat, value, history, onChange }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Commander[]>([])
  const [status, setStatus] = useState<Status>('idle')
  // Non-null while choosing between the printings of the selected card.
  const [printings, setPrintings] = useState<Commander[] | null>(null)
  const [printingsStatus, setPrintingsStatus] = useState<Status>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const request = useRef<AbortController>(undefined)

  const cancel = () => {
    clearTimeout(timer.current)
    request.current?.abort()
  }
  useEffect(() => cancel, [])

  const load = <T,>(run: (signal: AbortSignal) => Promise<T>, done: (value: T) => void, setLoadStatus: (status: Status) => void) => {
    cancel()
    const controller = new AbortController()
    request.current = controller
    setLoadStatus('loading')
    run(controller.signal).then(
      (value) => {
        done(value)
        setLoadStatus('idle')
      },
      () => {
        if (!controller.signal.aborted) setLoadStatus('error')
      },
    )
  }

  const search = (next: string) => {
    setQuery(next)
    setPrintings(null)
    cancel()
    if (next.trim().length < MIN_QUERY) {
      setResults([])
      setStatus('idle')
      return
    }
    setStatus('loading')
    timer.current = setTimeout(
      () => load((signal) => searchCommanders(next.trim(), signal), (found) => setResults(found.slice(0, MAX_RESULTS)), setStatus),
      SEARCH_DELAY,
    )
  }

  const showPrintings = (commander: Commander) => {
    setPrintings([])
    load((signal) => fetchPrintings(commander.oracleId, signal), setPrintings, setPrintingsStatus)
  }

  const searching = query.trim().length >= MIN_QUERY
  const option = (commander: Commander, selected: boolean, detail: string, title = commander.name) => (
    <li key={commander.id}>
      <button className="commander-option" type="button" aria-pressed={selected} onClick={() => onChange(commander)}>
        <span>{title}</span>
        <small>{detail}</small>
      </button>
    </li>
  )

  let list
  if (printings && value) {
    list = (
      <>
        <div className="commander-list-title">
          <span>Versions of {value.name}</span>
          <button className="text-button" type="button" onClick={() => setPrintings(null)}>Done</button>
        </div>
        {printingsStatus === 'loading' && <p className="commander-status">Loading versions…</p>}
        {printingsStatus === 'error' && <p className="commander-status">Couldn&apos;t reach Scryfall.</p>}
        <ul className="commander-list" aria-label={`Versions of ${value.name}`}>
          {printings.map((printing) => option(printing, printing.id === value.id, printingLabel(printing), printing.setName))}
        </ul>
      </>
    )
  } else if (!searching) {
    list = history.length > 0 ? (
      <>
        <div className="commander-list-title"><span>Recently used</span></div>
        <ul className="commander-list" aria-label="Recently used commanders">
          {history.map((commander) => option(commander, commander.oracleId === value?.oracleId, commander.set.toUpperCase()))}
        </ul>
      </>
    ) : (
      <p className="commander-status">Type at least two letters of the commander&apos;s name.</p>
    )
  } else if (status === 'error') {
    list = <p className="commander-status">Couldn&apos;t reach Scryfall. You can continue without a commander.</p>
  } else if (status === 'loading') {
    list = <p className="commander-status">Searching…</p>
  } else if (results.length === 0) {
    list = <p className="commander-status">No commanders found.</p>
  } else {
    list = (
      <ul className="commander-list" aria-label="Search results">
        {results.map((commander) => option(commander, commander.oracleId === value?.oracleId, commander.set.toUpperCase()))}
      </ul>
    )
  }

  return (
    <div className={`commander-picker seat-${seat + 1}`}>
      <div className="commander-search">
        <input
          type="search"
          value={query}
          onChange={(event) => search(event.target.value)}
          onKeyDown={(event) => {
            // Enter picks the top result instead of submitting the step.
            if (event.key !== 'Enter') return
            event.preventDefault()
            if (searching && status === 'idle' && results[0]) onChange(results[0])
          }}
          aria-label={`Search ${playerName}'s commander`}
          placeholder="Search Scryfall…"
          autoComplete="off"
          enterKeyHint="search"
          autoFocus
        />
        {list}
      </div>
      <div className="commander-preview">
        {value ? (
          <>
            <img className="commander-card" src={value.imageUrl} alt={`${value.name} (${value.setName})`} />
            <div className="commander-actions">
              <button className="text-button" type="button" onClick={() => showPrintings(value)}>Versions</button>
              <button className="text-button" type="button" onClick={() => {
                // Only a pending versions request belongs to the removed card; a running search does not.
                if (printings) cancel()
                setPrintings(null)
                onChange(null)
              }}>Remove</button>
            </div>
          </>
        ) : (
          <div className="commander-card empty">No commander</div>
        )}
      </div>
    </div>
  )
}
