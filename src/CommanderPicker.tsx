import { useEffect, useRef, useState } from 'react'
import type { CommandZone } from './commanderHistory'
import { fetchPrintings, searchCommanders, searchPartners, secondCardLabel, type Commander } from './scryfall'

const SEARCH_DELAY = 300
const MIN_QUERY = 2
const MAX_RESULTS = 20

type Props = {
  playerName: string
  seat: number
  value: Commander | null
  /** The player's whole command zone, to mark the matching recently used entry. */
  zone: Commander[]
  /** Recently used command zones (first card only; the partner step shows legal matches instead). */
  history: CommandZone[]
  /** Set on the partner step: only cards that may share the command zone with this one are offered. */
  partnerOf?: Commander
  onChange: (commander: Commander | null) => void
  /** Picking a recently used pair fills both cards. */
  onPickZone: (zone: CommandZone) => void
}

type Status = 'idle' | 'loading' | 'error'

const printingLabel = (commander: Commander) =>
  `${commander.set.toUpperCase()} #${commander.collectorNumber} · ${commander.released.slice(0, 4)}`

/** Search Scryfall for one player's commander, pick a recent one, or choose another printing. */
export function CommanderPicker({ playerName, seat, value, zone, history, partnerOf, onChange, onPickZone }: Props) {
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

  // The partner step lists every legal match straight away.
  useEffect(() => {
    if (partnerOf) load((signal) => searchPartners(partnerOf, '', signal), (found) => setResults(found.slice(0, MAX_RESULTS)), setStatus)
    // Only on mount: the step is remounted per player and card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const search = (next: string) => {
    setQuery(next)
    setPrintings(null)
    cancel()
    if (!partnerOf && next.trim().length < MIN_QUERY) {
      setResults([])
      setStatus('idle')
      return
    }
    setStatus('loading')
    timer.current = setTimeout(
      () => load(
        (signal) => (partnerOf ? searchPartners(partnerOf, next.trim(), signal) : searchCommanders(next.trim(), signal)),
        (found) => setResults(found.slice(0, MAX_RESULTS)),
        setStatus,
      ),
      SEARCH_DELAY,
    )
  }

  const showPrintings = (commander: Commander) => {
    setPrintings([])
    load((signal) => fetchPrintings(commander.oracleId, signal), setPrintings, setPrintingsStatus)
  }

  const searching = partnerOf !== undefined || query.trim().length >= MIN_QUERY
  const zoneKey = (cards: Commander[]) => cards.map((card) => card.oracleId).join('+')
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
          {history.map((entry) => (
            <li key={zoneKey(entry)}>
              <button className="commander-option" type="button" aria-pressed={zoneKey(entry) === zoneKey(zone)} onClick={() => onPickZone(entry)}>
                <span>{entry.map((card) => card.name).join(' + ')}</span>
                <small>{entry.map((card) => card.set.toUpperCase()).join(' + ')}</small>
              </button>
            </li>
          ))}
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
    list = <p className="commander-status">{partnerOf ? 'No matching cards found.' : 'No commanders found.'}</p>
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
          aria-label={partnerOf ? `Filter ${playerName}'s ${secondCardLabel(partnerOf)}` : `Search ${playerName}'s commander`}
          placeholder={partnerOf ? "Filter by name…" : "Search Scryfall…"}
          autoComplete="off"
          enterKeyHint="search"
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
          <div className="commander-card empty">{partnerOf ? `No ${secondCardLabel(partnerOf)}` : 'No commander'}</div>
        )}
      </div>
    </div>
  )
}
