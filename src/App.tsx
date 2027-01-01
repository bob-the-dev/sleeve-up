import { lazy, Suspense, useEffect, useReducer, useState, type CSSProperties } from 'react'
import { brackets } from './brackets'
import { loadCommanderHistory, saveCommanderHistory } from './commanderHistory'
import { CommanderPicker } from './CommanderPicker'
import { CommanderZoom } from './CommanderZoom'
import { GameMenu } from './GameMenu'
import { LifeButton } from './LifeButton'
import {
  availableDamageKinds, DAMAGE_KINDS, damageTaken, elimination, gameReducer, LETHAL_COMMANDER_DAMAGE, LETHAL_POISON, LIFE_CHANGE_WINDOW, MAX_NAME_LENGTH, MISSING_NAME,
  nameKey, namesError, newGame, nextTurn, openLifeChange, rollD20s,
  type DamageEvent, type DamageKind, type Elimination, type GameEvent, type GameState, type LifeEvent,
} from './game'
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
  const [damageTracking, setDamageTracking] = useState(true)
  // The pass zone remounts next to each new active player; keep keyboard focus on the button that moved it.
  const [turnControl, setTurnControl] = useState<'pass' | 'undo' | null>(null)
  // Re-renders when an open life change's window closes, so its running delta disappears.
  const [now, setNow] = useState(Date.now)
  const [reduceMotion] = useState(prefersReducedMotion)
  const [revealed, setRevealed] = useState(0)
  const [scramble, setScramble] = useState<number[]>([])
  useGameInputLock(game.phase === 'roll' || game.phase === 'game')

  useEffect(() => {
    const current = Date.now()
    const closes = game.players
      .map((player) => openLifeChange(game.log, player.id, current))
      .filter((change) => change !== null)
      .map((change) => Date.parse(change.at) + LIFE_CHANGE_WINDOW - current)
    if (closes.length === 0) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(...closes)))
    return () => clearTimeout(timer)
  }, [game.log, game.players, now])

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
      setDamageTracking(true)
      setTurnControl(null)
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

  const damage = inGame ? game.damage : null
  const damageSource = damage ? game.players[damage.source] : null

  const renderTrackers = (player: (typeof game.players)[number]) => {
    if (!damage || damage.out[player.id]) return null
    const taken = damageTaken(game, player.id)
    const kinds = availableDamageKinds(game)
    // Commander damage and poison show their running totals; combat and non-combat show this instance.
    const shown: Record<DamageKind, number> = {
      commander: taken.commander[damage.source],
      combat: damage.dealt[player.id].combat,
      nonCombat: damage.dealt[player.id].nonCombat,
      poison: taken.poison,
    }
    // Commander damage and poison fill their panel from the bottom towards lethal.
    const fill = (kind: DamageKind) =>
      kind === 'commander' ? shown.commander / LETHAL_COMMANDER_DAMAGE : kind === 'poison' ? shown.poison / LETHAL_POISON : 0
    return (
      <div className="damage-trackers" style={{ '--kinds': kinds.length } as CSSProperties}>
        {kinds.map((kind) => {
          const adjust = (amount: number) => dispatch({ type: 'adjust-damage', player: player.id, kind, amount })
          return (
            <div className={`damage-tracker tracker-${kind}`} key={kind} style={{ '--fill': `${Math.min(1, fill(kind)) * 100}%` } as CSSProperties}>
              <LifeButton className="tracker-step" label={`Add ${damageLabels[kind]} to ${player.name}`} direction={1} holdStep={kind === 'poison' ? 1 : undefined} onAdjust={adjust}>
                <svg className="life-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
              </LifeButton>
              <span className="tracker-value">
                <span className="tracker-icon" aria-hidden="true">{damageIcons[kind]}</span>
                <span aria-label={`${player.name} ${damageLabels[kind]}`}>{shown[kind]}</span>
              </span>
              <LifeButton className="tracker-step" label={`Remove ${damageLabels[kind]} from ${player.name}`} direction={-1} holdStep={kind === 'poison' ? 1 : undefined} onAdjust={adjust}>
                <svg className="life-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
              </LifeButton>
            </div>
          )
        })}
        <div className="damage-life" aria-label={`${player.name} life total`}>{player.life}</div>
      </div>
    )
  }

  const renderPlayer = (player: (typeof game.players)[number]) => {
    const isActive = inGame && !damage && player.id === game.activePlayer
    const isWinner = rollDone && player.id === game.activePlayer
    const out = inGame ? elimination(game, player.id) : null
    let className = `player-card player-${player.id + 1}`
    if (isActive) className += ' active'
    if (out) className += ' eliminated'
    if (damage?.source === player.id) className += ' damage-source'
    if (rollDone) className += isWinner ? ' roll-winner' : ' roll-loser'
    const adjust = (amount: number) => {
      const at = new Date()
      setNow(at.getTime())
      dispatch({ type: 'adjust-life', player: player.id, amount, at: at.toISOString() })
    }
    const pending = inGame ? openLifeChange(game.log, player.id, now) : null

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
          ) : damage && !damage.out[player.id] ? (
            renderTrackers(player)
          ) : inGame && out ? (
            <span className="player-out">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4.1 3 5.2V18h8v-2.8c1.8-1.1 3-2.8 3-5.2a7 7 0 0 0-7-7Z" /><path d="M10 18v3M14 18v3" /><circle cx="9.5" cy="10.5" r="1.5" /><circle cx="14.5" cy="10.5" r="1.5" /></svg>
              {eliminationLabels[out]}
            </span>
          ) : inGame ? (
            <>
              <LifeButton className="life-zone life-zone-minus" label={`Decrease ${player.name} life`} direction={-1} onAdjust={adjust}>
                <svg className="life-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
              </LifeButton>
              <div className="life-value">
                {pending && (
                  <span className="life-delta" aria-label={`${player.name} life change`}>
                    {pending.amount > 0 ? `+${pending.amount}` : `−${-pending.amount}`}
                  </span>
                )}
                <div className="life-total" aria-label={`${player.name} life total`}>{player.life}</div>
              </div>
              <LifeButton className="life-zone life-zone-plus" label={`Increase ${player.name} life`} direction={1} onAdjust={adjust}>
                <svg className="life-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
              </LifeButton>
              {game.damageTracking && (
                <button className="damage-open" type="button" aria-label={`Deal damage from ${player.name}`} onClick={() => dispatch({ type: 'open-damage', source: player.id })}>
                  <SwordIcon />
                </button>
              )}
            </>
          ) : (
            <div className="life-total">{player.life}</div>
          )}
        </div>
      </article>
    )
  }

  const turnSummary = damageSource
    ? `Damage from ${damageSource.name}`
    : inGame && activePlayer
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
          {damageSource && (
            <button
              className={`damage-close seat-${damageSource.id + 1}`}
              type="button"
              aria-label={`Close damage from ${damageSource.name}`}
              onClick={() => dispatch({ type: 'close-damage', at: new Date().toISOString() })}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          )}
          {inGame && !damage && activePlayer && (
            <div className={`pass-zone seat-${activePlayer.id + 1}`} key={activePlayer.id}>
              <button
                className="pass-turn"
                type="button"
                aria-label={`Pass turn to ${game.players[nextTurn(game, activePlayer.id).next].name}`}
                autoFocus={turnControl === 'pass'}
                onClick={() => {
                  setTurnControl('pass')
                  dispatch({ type: 'pass-turn', at: new Date().toISOString() })
                }}
              >
                Pass
                <svg className="pass-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
              </button>
              <button
                className="undo"
                type="button"
                aria-label={undoLabel(game)}
                disabled={game.log.length === 0}
                autoFocus={turnControl === 'undo'}
                onClick={() => {
                  setTurnControl('undo')
                  setNow(Date.now())
                  dispatch({ type: 'undo' })
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
                Undo
              </button>
              <GameMenu onEndGame={() => dispatch({ type: 'end-game' })} />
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
                <label className="setup-switch">
                  <input type="checkbox" role="switch" checked={damageTracking} onChange={(event) => setDamageTracking(event.target.checked)} />
                  <span className="setup-switch-text">
                    <strong>Damage tracking</strong>
                    <span>{damageTracking ? 'Record commander, combat and non-combat damage and poison per player.' : 'Only + and − on life totals.'}</span>
                  </span>
                </label>
                <button className="primary-button" type="button" autoFocus onClick={() => {
                  dispatch({ type: 'confirm-rule-zero', damageTracking })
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

function undoLabel(game: GameState): string {
  const last = game.log.at(-1)
  if (!last) return 'Undo'
  if (last.type === 'pass') return `Undo pass, back to ${game.players[last.from].name}'s turn`
  if (last.type === 'damage') return `Undo ${describeDamage(game, last)}`
  return `Undo ${describeLifeChange(game.players[last.player].name, last)}`
}

const describeLifeChange = (name: string, event: LifeEvent) =>
  `${name} ${event.amount < 0 ? `took ${-event.amount} damage` : `gained ${event.amount} life`}`

const damageLabels: Record<DamageKind, string> = {
  commander: 'commander damage',
  combat: 'combat damage',
  nonCombat: 'non-combat damage',
  poison: 'poison',
}

// Placeholder icons until the real ones are designed.
const damageIcons: Record<DamageKind, string> = { commander: 'A', combat: 'B', nonCombat: 'C', poison: 'D' }

const eliminationLabels: Record<Elimination, string> = {
  life: 'Out',
  commander: 'Out · commander damage',
  poison: 'Out · poison',
}

function describeDamage(game: GameState, event: DamageEvent): string {
  const parts = DAMAGE_KINDS.filter((kind) => event.dealt[kind] > 0).map((kind) => `${event.dealt[kind]} ${damageLabels[kind]}`)
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
  const target = event.player === event.source ? 'themselves' : game.players[event.player].name
  return `${game.players[event.source].name} dealt ${list} to ${target}`
}

/** Damage each player took this game; commander damage is combat damage, so it is also counted in `combat`. */
function damageStats(log: GameEvent[], player: number) {
  const stats = { combat: 0, nonCombat: 0, poison: 0 }
  for (const event of log) {
    if (event.type !== 'damage' || event.player !== player) continue
    stats.combat += event.dealt.combat + event.dealt.commander
    stats.nonCombat += event.dealt.nonCombat
    stats.poison += event.dealt.poison
  }
  return stats
}

function SwordIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20.5 3.5 20 7.5 10.5 17 7 13.5 16.5 4Z" />
      <path d="M5 12l7 7" />
      <path d="M8.5 15.5 4.5 19.5" />
      <circle cx="3.75" cy="20.25" r="1" />
    </svg>
  )
}

type TurnGroup = { round: number; turnPlayer: number; events: (LifeEvent | DamageEvent)[] }

function groupByTurn(log: GameEvent[]): TurnGroup[] {
  const groups: TurnGroup[] = []
  for (const event of log) {
    if (event.type === 'pass') continue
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
                <DamageStatsLine stats={damageStats(game.log, player.id)} />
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
                        <span>{event.type === 'life' ? describeLifeChange(name(event.player), event) : describeDamage(game, event)}</span>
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

function DamageStatsLine({ stats }: { stats: ReturnType<typeof damageStats> }) {
  const parts = [
    stats.combat > 0 && `${stats.combat} combat`,
    stats.nonCombat > 0 && `${stats.nonCombat} non-combat`,
    stats.poison > 0 && `${stats.poison} poison`,
  ].filter(Boolean)
  return parts.length > 0 ? <small className="damage-stats">Took {parts.join(' · ')}</small> : null
}

export default App
