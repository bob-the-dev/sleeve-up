import { lazy, Suspense, useEffect, useReducer, useState } from 'react'
import { brackets } from './brackets'
import { loadCommanderHistory, saveCommanderHistory } from './commanderHistory'
import { CommanderPicker } from './CommanderPicker'
import { CommanderZoom } from './CommanderZoom'
import { LifeButton } from './LifeButton'
import { gameReducer, MAX_NAME_LENGTH, MISSING_NAME, nameKey, namesError, newGame, rollD20s, type GameState, type LifeEvent } from './game'
import { loadNameHistory, saveNameHistory, type NameHistory } from './nameHistory'
import type { Commander } from './scryfall'
import { useGameInputLock } from './useGameInputLock'

// three.js is only downloaded when the roll starts.
const CommanderCard3D = lazy(() => import('./CommanderCard3D'))

function App() {
  return (
    <div className="app-frame">
      <div className="rotate-prompt" role="status">
        <span aria-hidden="true">↻</span>
        <h1>Turn your device.</h1>
        <p>Sleeve Up is designed for landscape, with two players on each side of the table.</p>
      </div>
      <Game />
    </div>
  )
}

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Delay before the first roll is revealed, then between reveals (ms). */
const FIRST_REVEAL = 1000
const REVEAL_INTERVAL = 600
/** Delay before the first commander card flips face up, then between seats (ms). */
const CARD_FLIP_DELAY = 300
const CARD_FLIP_STAGGER = 150
/** In game, each commander card peeks in from the screen corner nearest its seat, tilted by this many degrees. */
const PEEK_TILT = 8
// Seen from the player, seat 1 and 3's screen corner is on their right, 2 and 4's on their left; seats 1 and 2 face the other way.
const peekSide = (seat: number) => (seat % 2 === 0 ? 'right' : 'left')
const peekAngle = (seat: number) => (seat < 2 ? 180 : 0) + (peekSide(seat) === 'right' ? PEEK_TILT : -PEEK_TILT)
// Enlarged cards lie sideways with their bottom toward the owner's half of the table.
const zoomAngle = (seat: number) => (seat === 0 || seat === 3 ? 90 : -90)

const defaultNames = (history: NameHistory, count: number) =>
  Array.from({ length: count }, (_, seat) => history.seats[seat] ?? '')

function Game() {
  const [game, dispatch] = useReducer(gameReducer, undefined, newGame)
  const [nameHistory, setNameHistory] = useState(loadNameHistory)
  const [names, setNames] = useState(() => defaultNames(nameHistory, game.players.length))
  const [commanderHistory, setCommanderHistory] = useState(loadCommanderHistory)
  const [commanders, setCommanders] = useState<(Commander | null)[]>(() => game.players.map(() => null))
  // The seat currently picking a commander; one sub-step per player.
  const [commanderSeat, setCommanderSeat] = useState(0)
  const [zoom, setZoom] = useState<{ seat: number; origin: HTMLElement; shown: boolean } | null>(null)
  const [bracket, setBracket] = useState<number | null>(null)
  // The pass button remounts next to each new active player; keep keyboard focus on it after a pass.
  const [hasPassed, setHasPassed] = useState(false)
  const [reduceMotion] = useState(prefersReducedMotion)
  const [revealed, setRevealed] = useState(0)
  const [scramble, setScramble] = useState<number[]>([])
  useGameInputLock(game.phase === 'roll' || game.phase === 'game')

  // Scramble every unrevealed d20, then reveal the results one seat at a time.
  useEffect(() => {
    if (!game.rolls || reduceMotion) return
    const scrambler = setInterval(() => setScramble(rollD20s(game.players.length)), 70)
    const reveals = game.rolls.map((_, index, rolls) =>
      setTimeout(() => {
        setRevealed(index + 1)
        if (index === rolls.length - 1) clearInterval(scrambler)
      }, FIRST_REVEAL + index * REVEAL_INTERVAL),
    )
    return () => {
      clearInterval(scrambler)
      reveals.forEach(clearTimeout)
    }
  }, [game.rolls, game.players.length, reduceMotion])

  if (game.phase === 'ended') {
    return <GameSummary game={game} onNewGame={() => {
      setBracket(null)
      setHasPassed(false)
      setRevealed(0)
      const history = loadNameHistory()
      setNameHistory(history)
      setNames(defaultNames(history, game.players.length))
      setCommanderHistory(loadCommanderHistory())
      setCommanders(game.players.map(() => null))
      setCommanderSeat(0)
      dispatch({ type: 'new-game' })
    }} />
  }

  const inGame = game.phase === 'game'
  const inSetup = game.phase === 'players' || game.phase === 'commanders' || game.phase === 'bracket' || game.phase === 'rule-zero'
  const nameProblem = namesError(names, game.players.length)
  // A missing name only disables Continue; duplicates and overlong names are explained.
  const showNameProblem = nameProblem !== null && nameProblem !== MISSING_NAME
  const setupStep = ['players', 'commanders', 'bracket', 'rule-zero'].indexOf(game.phase) + 1
  const commanderPlayer = game.players[commanderSeat]
  const nextCommanderPlayer = game.players[commanderSeat + 1]
  const activePlayer = game.activePlayer === null ? null : game.players[game.activePlayer]
  const shownRolls = reduceMotion ? game.players.length : revealed
  const rollDone = game.phase === 'roll' && game.rolls !== null && shownRolls >= game.rolls.length
  const selectedBracket = brackets.find((option) => option.level === bracket)

  const renderPlayer = (player: (typeof game.players)[number]) => {
    const isActive = inGame && player.id === game.activePlayer
    const isWinner = rollDone && player.id === game.activePlayer
    let className = `player-card player-${player.id + 1}`
    if (isActive) className += ' active'
    if (rollDone) className += isWinner ? ' roll-winner' : ' roll-loser'
    const adjust = (amount: number) => dispatch({ type: 'adjust-life', player: player.id, amount, at: new Date().toISOString() })

    return (
      <article className={className} key={player.id} aria-label={player.name} aria-current={isActive ? 'true' : undefined}>
        <div className="player-body">
          <span className="player-label" aria-hidden="true">
            <span className="player-name">{player.name}</span>
            {player.commander && <span className="player-commander">{player.commander.name}</span>}
          </span>
          {game.phase === 'roll' && game.rolls ? (
            <div className={player.id < shownRolls ? 'roll-reveal revealed' : 'roll-reveal'}>
              <div className="roll-value">
                <span className="life-total" aria-label={`${player.name} roll`}>
                  {player.id < shownRolls ? game.rolls[player.id] : (scramble[player.id] ?? 20)}
                </span>
                {isWinner && <span className="roll-label">Goes first</span>}
              </div>
              <Suspense fallback={<div className="commander-3d" />}>
                <CommanderCard3D playerName={player.name} commander={player.commander} delay={CARD_FLIP_DELAY + player.id * CARD_FLIP_STAGGER} still={reduceMotion} />
              </Suspense>
            </div>
          ) : inGame ? (
            <>
              <LifeButton label={`Decrease ${player.name} life`} direction={-1} onAdjust={adjust}>
                <svg className="life-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
              </LifeButton>
              <div className="life-total" aria-label={`${player.name} life total`}>{player.life}</div>
              <LifeButton label={`Increase ${player.name} life`} direction={1} onAdjust={adjust}>
                <svg className="life-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
              </LifeButton>
            </>
          ) : (
            <div className="life-total">{player.life}</div>
          )}
        </div>
      </article>
    )
  }

  const turnSummary = inGame && activePlayer
    ? `${activePlayer.name}'s turn`
    : rollDone && activePlayer
      ? `${activePlayer.name} goes first`
      : game.phase === 'roll'
        ? 'Rolling for first player…'
        : ''

  return (
    <>
      <main className="game-screen" inert={inSetup}>
        <header className="game-side game-side-start">
          <span className="wordmark">SLEEVE UP <span aria-hidden="true">✦</span></span>
          {game.bracket && <span className="game-meta">Bracket {game.bracket}</span>}
        </header>
        <section className="board" aria-label="Life totals">
          {game.players.map(renderPlayer)}
          {inGame && activePlayer && (
            <div className={`pass-zone seat-${activePlayer.id + 1}`} key={activePlayer.id}>
              <button
                className="pass-turn"
                type="button"
                aria-label={`Pass turn to ${game.players[(activePlayer.id + 1) % game.players.length].name}`}
                autoFocus={hasPassed}
                onClick={() => {
                  setHasPassed(true)
                  dispatch({ type: 'pass-turn' })
                }}
              >
                Pass
                <svg className="pass-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
              </button>
            </div>
          )}
          {rollDone && activePlayer && (
            <button
              className="roll-start"
              type="button"
              aria-label={`Start game, ${activePlayer.name} goes first`}
              autoFocus
              onClick={() => dispatch({ type: 'start-game' })}
            >
              Start
            </button>
          )}
          {inGame && (
            // Temporary debug control: ends the game to show the play-by-play.
            <button className="debug-end-game" type="button" onClick={() => dispatch({ type: 'end-game' })}>
              End game
            </button>
          )}
        </section>
        {inGame && game.players.map((player) => player.commander && (
          <button
            key={player.id}
            className={`commander-peek seat-${player.id + 1}`}
            type="button"
            aria-label={`Show ${player.name}'s commander, ${player.commander.name}`}
            style={{ transform: `rotate(${peekAngle(player.id)}deg)`, visibility: zoom?.seat === player.id && zoom.shown ? 'hidden' : undefined }}
            onClick={(event) => setZoom({ seat: player.id, origin: event.currentTarget, shown: false })}
          >
            <Suspense fallback={null}>
              <CommanderCard3D playerName={player.name} commander={player.commander} still variant="peek" className="commander-peek-card" />
            </Suspense>
          </button>
        ))}
        <footer className="game-side game-side-end">
          <span className="turn-summary" aria-live="polite">{turnSummary}</span>
          <p className="round-counter" aria-hidden={!inGame}>{inGame ? `Round ${game.round}` : '\u00a0'}</p>
        </footer>
      </main>

      {inGame && zoom && game.players[zoom.seat].commander && (
        <CommanderZoom
          playerName={game.players[zoom.seat].name}
          commander={game.players[zoom.seat].commander!}
          origin={zoom.origin}
          originAngle={peekAngle(zoom.seat)}
          endAngle={zoomAngle(zoom.seat)}
          still={reduceMotion}
          onShown={() => setZoom((current) => current && { ...current, shown: true })}
          onClose={() => setZoom(null)}
        />
      )}

      {inSetup && (
        <div className="setup-modal" role="dialog" aria-modal="true" aria-labelledby="setup-title">
          <div className="setup-panel">
            <div className="setup-top">
              <span className="wordmark">SLEEVE UP <span aria-hidden="true">✦</span></span>
              <span className="setup-step">
                Step {setupStep} of 5{game.phase === 'commanders' && ` · Player ${commanderSeat + 1}/${game.players.length}`}
              </span>
            </div>

            {game.phase === 'players' ? (
              <form onSubmit={(event) => {
                event.preventDefault()
                if (nameProblem) return
                saveNameHistory(names)
                setCommanderSeat(0)
                dispatch({ type: 'set-names', names })
              }}>
                <h1 id="setup-title">Who&apos;s playing?</h1>
                <div className="name-fields">
                  {game.players.map((player) => {
                    const takenByOthers = new Set(
                      names.filter((_, seat) => seat !== player.id).map(nameKey),
                    )
                    return (
                      <label className={`name-field seat-${player.id + 1}`} key={player.id}>
                        <span className="visually-hidden">Seat {player.id + 1} name</span>
                        <input
                          value={names[player.id]}
                          onChange={(event) => {
                            const next = [...names]
                            next[player.id] = event.target.value
                            setNames(next)
                          }}
                          list={`name-options-${player.id}`}
                          placeholder={`Seat ${player.id + 1}`}
                          maxLength={MAX_NAME_LENGTH}
                          autoComplete="off"
                          enterKeyHint="next"
                        />
                        <datalist id={`name-options-${player.id}`}>
                          {nameHistory.names
                            .filter((name) => !takenByOthers.has(nameKey(name)))
                            .map((name) => <option value={name} key={name} />)}
                        </datalist>
                      </label>
                    )
                  })}
                </div>
                <p className={`setup-text${showNameProblem ? ' setup-error' : ''}`} aria-live="polite">
                  {showNameProblem
                    ? nameProblem
                    : 'Seats match the table. Pick a previous name or type a new one.'}
                </p>
                <button className="primary-button" type="submit" disabled={nameProblem !== null}>
                  Continue <span aria-hidden="true">→</span>
                </button>
              </form>
            ) : game.phase === 'commanders' ? (
              <form onSubmit={(event) => {
                event.preventDefault()
                if (nextCommanderPlayer) {
                  setCommanderSeat(commanderSeat + 1)
                  return
                }
                saveCommanderHistory(commanders)
                setCommanderHistory(loadCommanderHistory())
                dispatch({ type: 'set-commanders', commanders })
              }}>
                <h1 id="setup-title">{commanderPlayer.name}&apos;s commander</h1>
                <CommanderPicker
                  key={commanderSeat}
                  playerName={commanderPlayer.name}
                  seat={commanderSeat}
                  value={commanders[commanderSeat]}
                  history={commanderHistory}
                  onChange={(commander) => setCommanders(commanders.map((current, seat) => (seat === commanderSeat ? commander : current)))}
                />
                <button className="primary-button" type="submit">
                  {nextCommanderPlayer ? `Next: ${nextCommanderPlayer.name}` : 'Continue'} <span aria-hidden="true">→</span>
                </button>
              </form>
            ) : game.phase === 'bracket' ? (
              <form onSubmit={(event) => {
                event.preventDefault()
                if (bracket) dispatch({ type: 'confirm-bracket', bracket })
              }}>
                <h1 id="setup-title">Pick your bracket</h1>
                <fieldset className="bracket-toggles">
                  <legend className="visually-hidden">Agreed bracket</legend>
                  {brackets.map((option) => (
                    <label className="bracket-toggle" key={option.level}>
                      <input
                        className="visually-hidden"
                        type="radio"
                        name="bracket"
                        value={option.level}
                        checked={bracket === option.level}
                        onChange={() => setBracket(option.level)}
                        aria-label={`Bracket ${option.level}: ${option.name}`}
                      />
                      <span className="bracket-number" aria-hidden="true">{option.level}</span>
                      <span className="bracket-name" aria-hidden="true">{option.name}</span>
                    </label>
                  ))}
                </fieldset>
                <div className="setup-text bracket-info" aria-live="polite">
                  {selectedBracket ? (
                    <>
                      <p>{selectedBracket.summary}</p>
                      <ul aria-label={`What to expect in ${selectedBracket.name}`}>
                        {selectedBracket.expectations.map((expectation) => <li key={expectation}>{expectation}</li>)}
                      </ul>
                    </>
                  ) : (
                    <p>Talk through your decks, then pick the one bracket the whole pod agrees on.</p>
                  )}
                </div>
                <button className="primary-button" type="submit" disabled={!bracket}>
                  Continue <span aria-hidden="true">→</span>
                </button>
              </form>
            ) : (
              <>
                <h1 id="setup-title">Rule 0</h1>
                <p className="setup-text">
                  Agree on the game you want, and flag anything about your deck the table should know.
                </p>
                <button className="primary-button" type="button" autoFocus onClick={() => {
                  dispatch({ type: 'confirm-rule-zero' })
                  dispatch({ type: 'roll', rolls: rollD20s(game.players.length) })
                }}>
                  Roll for first player <span aria-hidden="true">→</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}

type TurnGroup = { round: number; turnPlayer: number; events: LifeEvent[] }

function groupByTurn(log: LifeEvent[]): TurnGroup[] {
  const groups: TurnGroup[] = []
  for (const event of log) {
    const last = groups.at(-1)
    if (last && last.round === event.round && last.turnPlayer === event.turnPlayer) last.events.push(event)
    else groups.push({ round: event.round, turnPlayer: event.turnPlayer, events: [event] })
  }
  return groups
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function GameSummary({ game, onNewGame }: { game: GameState; onNewGame: () => void }) {
  const name = (id: number) => game.players[id].name
  const groups = groupByTurn(game.log)

  return (
    <main className="summary-screen">
      <header className="game-header">
        <div>
          <span className="wordmark">SLEEVE UP <span aria-hidden="true">✦</span></span>
          <span className="game-meta">Bracket {game.bracket}</span>
        </div>
        <span className="turn-summary">Game over · ended in round {game.round}</span>
      </header>
      <div className="summary-content">
        <section className="final-totals" aria-label="Final life totals">
          <h1>Final totals</h1>
          <ul>
            {game.players.map((player) => (
              <li key={player.id} className={`seat-chip seat-${player.id + 1}`}>
                <span>{player.name}</span>
                <strong>{player.life}</strong>
              </li>
            ))}
          </ul>
          <button className="primary-button" type="button" onClick={onNewGame}>
            New game <span aria-hidden="true">→</span>
          </button>
        </section>
        <section className="play-by-play" aria-label="Play by play">
          <h1>Play by play</h1>
          {groups.length === 0 ? (
            <p className="empty-log">No life totals changed this game.</p>
          ) : (
            <ol>
              {groups.map((group, index) => (
                <li key={index}>
                  <h2>Round {group.round} · {name(group.turnPlayer)}&apos;s turn</h2>
                  <ol>
                    {group.events.map((event, eventIndex) => (
                      <li key={eventIndex} className="log-entry">
                        <span className={`seat-dot seat-${event.player + 1}`} aria-hidden="true" />
                        <span>
                          {name(event.player)} {event.amount < 0 ? `took ${-event.amount} damage` : `gained ${event.amount} life`}
                        </span>
                        <span className="log-life">{event.lifeBefore} → {event.lifeAfter}</span>
                        <time dateTime={event.at}>{formatTime(event.at)}</time>
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ol>
          )}
          <details className="raw-log">
            <summary>Raw log (JSON)</summary>
            <pre>{JSON.stringify(game.log, null, 2)}</pre>
          </details>
        </section>
      </div>
    </main>
  )
}

export default App
