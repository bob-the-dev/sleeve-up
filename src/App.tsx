import { lazy, Suspense, useEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { brackets } from './brackets'
import { loadCommanderHistory, saveCommanderHistory } from './commanderHistory'
import { CommanderChange } from './CommanderChange'
import { CommanderPicker } from './CommanderPicker'
import { CommanderCard2D } from './CommanderCard2D'
import { CommanderZoom } from './CommanderZoom'
import { GameMenu } from './GameMenu'
import { LifeButton } from './LifeButton'
import {
  availableDamageKinds, commanderKey, DAMAGE_KINDS, damageTaken, elimination, eliminationDetails, gameReducer, LETHAL_COMMANDER_DAMAGE, LETHAL_POISON, LIFE_CHANGE_WINDOW, MAX_NAME_LENGTH, MISSING_NAME,
  nameKey, namesError, newGame, nextTurn, openLifeChange, rollD20s,
  type DamageEvent, type DamageKind, type Elimination, type GameAction, type GameEvent, type GameState, type LifeEvent, type ScoopEvent,
} from './game'
import { clickedControlLabel, copyDebugLog, downloadDebugLog, installDebugConsole, logDebugEvent } from './debugLog'
import { lastPodSeat, loadLastPod, loadSavedGame, saveGame, saveLastPod } from './savedGame'
import { loadNameHistory, saveNameHistory, type NameHistory } from './nameHistory'
import { colorDistance, identityColors } from './colorSuggestions'
import { hasWebGL } from './webgl'
import { paletteColor, palettes, paletteStyle, seatColors } from './palettes'
import { canPair, fetchCommander, isBackground, secondCardLabel, type Commander } from './scryfall'
import { TileColorPicker } from './TileColorPicker'
import { Settings } from './Settings'
import { defaultPreferences, loadPreferences, savePreferences } from './preferences'
import type { Preferences } from './preferences'

/** The landing page's demos show no player or commander names on the life totals. */
const demoPreferences: Preferences = { ...defaultPreferences, playerNames: false, commanderNames: false }
import { useGameInputLock } from './useGameInputLock'
import type { DemoFrame } from './demos'

// three.js is only downloaded when the roll starts.
const CommanderCard3D = lazy(() => import('./CommanderCard3D'))
const LifeSlabs3D = lazy(() => import('./LifeSlabs3D'))
const DiceTray3D = lazy(() => import('./DiceTray3D'))
/** Fetches the 3D code ahead of the roll, so nothing is still downloading when the dice are thrown. */
const load3D = () => Promise.all([import('./CommanderCard3D'), import('./LifeSlabs3D'), import('./DiceTray3D')])

/**
 * Two damage trackers fit between the chevrons; each press moves to the next pair (no scrolling).
 */
const TRACKER_ORDER: readonly DamageKind[] = ['combat', 'nonCombat', 'commander', 'poison']

function TrackerCarousel({ count, children }: { count: number; children: ReactNode }) {
  const [offset, setOffset] = useState(0)
  const maxOffset = Math.max(0, count - 2)
  const shown = Math.min(offset, maxOffset)
  return (
    <div className="damage-tracker-list" style={{ '--offset': shown } as CSSProperties}>
      <div className="damage-tracker-viewport">
        <div className="damage-tracker-track">{children}</div>
      </div>
      {shown > 0 && (
        <button type="button" className="tracker-chevron tracker-chevron-prev" aria-label="Previous damage types" onClick={() => setOffset(Math.max(0, shown - 2))}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
      )}
      {shown < maxOffset && (
        <button type="button" className="tracker-chevron tracker-chevron-next" aria-label="More damage types" onClick={() => setOffset(Math.min(maxOffset, shown + 2))}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      )}
    </div>
  )
}

function DamageTarget({ isSource, name, life, children }: { isSource: boolean; name: string; life: number; children: ReactNode }) {
  const [selfConfirmed, setSelfConfirmed] = useState(false)
  if (!isSource || selfConfirmed) return children
  return (
    <div className="damage-trackers self-damage">
      <button type="button" className="self-damage-prompt" onClick={() => setSelfConfirmed(true)}><span>Hit yourself?</span></button>
      <div className="damage-life" aria-label={`${name} life total`}>{life}</div>
    </div>
  )
}

function App() {
  return (
    <div className="app-frame">
      <Game />
    </div>
  )
}

export function DemoApp({ frame, onCardReady }: { frame: DemoFrame; onCardReady: (id: string) => void }) {
  return <div className="app-frame demo-frame" inert><Game demoFrame={frame} onDemoCardReady={onCardReady} /></div>
}

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Without 3D dice: delay before the first roll is revealed, then between reveals (ms). */
const FIRST_REVEAL = 1000
const REVEAL_INTERVAL = 600
/** With 3D dice: once every die has come to rest, a short pause, then one seat's die is placed every interval (ms). */
const DICE_REVEAL_PAUSE = 300
const DICE_REVEAL_INTERVAL = 450
/** If the dice never report that they settled (e.g. a lost WebGL context), reveal anyway after this long (ms). */
const DICE_TIMEOUT = 5000
/** Without a drawn tray by then, the roll falls back to the plain numbers (ms). */
const TRAY_TIMEOUT = 4000
/** The dice are thrown this long after the tray is drawn, even if a card or the slabs aren't yet (ms). */
const TABLE_GRACE = 2500
/** The roll button waits this long at most for the 3D code (ms). */
const LOAD_TIMEOUT = 10000
const TOAST_DURATION = 2500
/** How far each seat's commander card strays from its target spot, at most this far either way on each axis (vmin). */
const CARD_NUDGE = 2
const cardNudges = (count: number) =>
  Array.from({ length: count }, () => ({ '--nudge-x': `${((Math.random() * 2 - 1) * CARD_NUDGE).toFixed(2)}vmin`, '--nudge-y': `${((Math.random() * 2 - 1) * CARD_NUDGE).toFixed(2)}vmin` }) as CSSProperties)
/** The side of a seat's area nearest the board's center, from that player's view (the top seats are turned round). */
const centerSide = (seat: number) => (seat % 2 === 0 ? 'left' : 'right')
/** The on-screen rotation of a seat's area: the top seats are turned round. */
const seatAngle = (seat: number) => (seat < 2 ? 180 : 0)
const defaultNames = (history: NameHistory, count: number) =>
  Array.from({ length: count }, (_, seat) => history.seats[seat] ?? '')

function Game({ demoFrame, onDemoCardReady }: { demoFrame?: DemoFrame; onDemoCardReady?: (id: string) => void }) {
  // A game in progress resumes after a reload or a later visit.
  const [storedGame, dispatchGame] = useReducer(gameReducer, undefined, () => {
    if (demoFrame) return newGame()
    const saved = loadSavedGame()
    if (saved) logDebugEvent({ kind: 'system', label: 'Resumed saved game' }, saved)
    return saved ?? newGame()
  })
  const game = demoFrame?.game ?? storedGame
  // Every dispatched action also lands in the debug log, with the state it acted on.
  const dispatch = (action: GameAction) => {
    if (demoFrame) return
    logDebugEvent({ kind: 'action', action, ...(action.type === 'undo' && { reverted: describeUndo(game) ?? undefined }) }, game)
    dispatchGame(action)
  }
  const gameRef = useRef(game)
  useEffect(() => {
    gameRef.current = game
  }, [game])
  const [nameHistory, setNameHistory] = useState(() => demoFrame ? { names: [], seats: [] } : loadNameHistory())
  const [choosingPalette, setChoosingPalette] = useState(() => game.phase === 'players')
  const [names, setNames] = useState(() => defaultNames(nameHistory, game.players.length))
  const [commanderHistory, setCommanderHistory] = useState(() => demoFrame ? [] : loadCommanderHistory())
  const [lastPod, setLastPod] = useState(() => demoFrame ? null : loadLastPod())
  const [commanders, setCommanders] = useState<Commander[][]>(() => game.players.map(() => []))
  // The seat currently picking a commander; one sub-step per player, plus one for a partner or background when it fits.
  const [commanderSeat, setCommanderSeat] = useState(0)
  const [commanderSlot, setCommanderSlot] = useState<0 | 1>(0)
  const [zoom, setZoom] = useState<{ seat: number; closing: boolean } | null>(null)
  // Back faces looked up for older saves, and how much the lifted cards are scaled up on screen (drawn that much sharper).
  const [backLookups, setBackLookups] = useState<Record<string, string | null>>({})
  const [liftScale, setLiftScale] = useState(1)
  const [bracket, setBracket] = useState<number | null>(null)
  const [damageTracking, setDamageTracking] = useState(true)
  // The pass zone remounts next to each new active player; keep keyboard focus on the button that moved it.
  const [turnControl, setTurnControl] = useState<'pass' | 'undo' | null>(null)
  // What the last undo reverted (or another short notice); the id restarts the toast when a new one replaces it.
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  // Re-renders when an open life change's window closes, so its running delta disappears.
  const [now, setNow] = useState(Date.now)
  const [reduceMotion] = useState(prefersReducedMotion)
  const [preferences, setPreferences] = useState(() => {
    const saved = loadPreferences()
    return demoFrame ? { ...demoPreferences, use3D: saved.use3D } : saved
  })
  const [webgl, setWebgl] = useState(() => preferences.use3D && hasWebGL())
  const [slabStatus, setSlabStatus] = useState<'loading' | 'ready' | 'fallback'>(() => preferences.use3D && webgl ? 'loading' : 'fallback')
  const slabs = preferences.use3D && slabStatus === 'ready'
  const [revealed, setRevealed] = useState(0)
  // Bumped on every reroll, so each die is thrown again even when its result is the same.
  const [throwCount, setThrowCount] = useState(0)
  const [trayAvailable, setDiceTray] = useState(webgl)
  const diceTray = preferences.use3D && trayAvailable
  const [diceSettled, setDiceSettled] = useState(false)
  // The order the thrown dice are placed (and their seats revealed) in; seat order without the tray.
  const [revealOrder, setRevealOrder] = useState<number[] | null>(null)
  const [loaded3D, setLoaded3D] = useState(false)
  const [threeReady, setThreeReady] = useState(false)
  // The throw (by throwCount) whose tray has drawn its first frame, or whose grace period for the rest has passed.
  const [trayReady, setTrayReady] = useState<number | null>(null)
  const [graceOver, setGraceOver] = useState<number | null>(null)
  // Roll cards drawn face up, by seat and slot ("0:0").
  const [readyCards, setReadyCards] = useState<ReadonlySet<string>>(() => new Set())
  // Laid down with each new roll (not a reroll, so the cards don't jump).
  const [nudges, setNudges] = useState<CSSProperties[]>([])
  const [scramble, setScramble] = useState<number[]>([])
  // The seat whose menu opened the commander change dialog, while it is open.
  const [changingSeat, setChangingSeat] = useState<number | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // The dialogs need typing and scrolling, which the lock blocks.
  useEffect(() => {
    if (demoFrame) return
    const root = document.documentElement.style
    if (preferences.mm === null) root.removeProperty('--mm-calibrated')
    else root.setProperty('--mm-calibrated', `${preferences.mm}px`)
  }, [demoFrame, preferences.mm])
  useGameInputLock(!demoFrame && changingSeat === null && !settingsOpen && (game.phase === 'roll' || game.phase === 'game'))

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

  // Commanders remembered before partners or colors were supported lack pairing info and color identity; look them up so a
  // partner step can follow and colors can be suggested.
  const incompleteCommander = game.phase === 'commanders'
    ? (commanders[commanderSeat] ?? []).find((commander) => commander.pairings === undefined || commander.colorIdentity === undefined || commander.backImageUrl === undefined) ?? null
    : null
  useEffect(() => {
    if (!incompleteCommander) return
    const controller = new AbortController()
    fetchCommander(incompleteCommander.id, controller.signal)
      .then((card) => {
        if (!card) return
        const update = { pairings: card.pairings ?? [], colorIdentity: card.colorIdentity ?? [], backImageUrl: card.backImageUrl ?? null }
        setCommanders((current) =>
          current.map((zone) => zone.map((commander) => (commander.oracleId === incompleteCommander.oracleId ? { ...commander, ...update } : commander))),
        )
      })
      .catch(() => {})
    return () => controller.abort()
  }, [incompleteCommander])

  useEffect(() => {
    if (!preferences.use3D || !webgl || loaded3D) return
    let done = false
    const finish = (success: boolean) => {
      if (done) return
      done = true
      clearTimeout(timeout)
      setLoaded3D(true)
      setThreeReady(success)
      if (!success) {
        setDiceTray(false)
        setSlabStatus('fallback')
      }
    }
    const timeout = setTimeout(() => {
      console.warn('3D assets timed out; using the flat display.')
      finish(false)
    }, LOAD_TIMEOUT)
    load3D().then(() => finish(true), (error: unknown) => {
      if (done) return
      console.error('Could not load 3D assets; using the flat display.', error)
      finish(false)
    })
    return () => {
      done = true
      clearTimeout(timeout)
    }
  }, [preferences.use3D, webgl, loaded3D])

  useEffect(() => {
    if (slabStatus !== 'loading') return
    const timeout = setTimeout(() => {
      console.warn('3D slabs did not render; using the flat display.')
      setSlabStatus('fallback')
    }, LOAD_TIMEOUT)
    return () => clearTimeout(timeout)
  }, [slabStatus, threeReady])

  // The dice are only thrown once the table is drawn: the tray, every roll card face up and the life slabs.
  const rollCards = game.phase === 'roll' ? game.players.flatMap((player) => (player.commanders.length > 1 ? [0, 1] : [0]).map((slot) => `${player.id}:${slot}`)) : []
  const tableDrawn = slabs && rollCards.every((card) => readyCards.has(card))
  const trayDrawn = trayReady === throwCount
  const throwing = diceTray && trayDrawn && (tableDrawn || graceOver === throwCount)
  const rolling = game.phase === 'roll' && game.rolls !== null
  useEffect(() => {
    if (!rolling || !diceTray || reduceMotion) return
    if (!trayDrawn) {
      const timeout = setTimeout(() => setDiceTray(false), TRAY_TIMEOUT)
      return () => clearTimeout(timeout)
    }
    const timeout = setTimeout(() => setGraceOver(throwCount), TABLE_GRACE)
    return () => clearTimeout(timeout)
  }, [rolling, diceTray, reduceMotion, trayDrawn, throwCount])

  // Scramble every unrevealed d20, then reveal the results one seat at a time.
  // Thrown 3D dice are revealed only once they have all come to rest.
  useEffect(() => {
    if (!game.rolls || reduceMotion || !preferences.use3D || game.phase !== 'roll') return
    if (diceTray && !diceSettled) {
      if (!throwing) return
      const timeout = setTimeout(() => setDiceSettled(true), DICE_TIMEOUT)
      return () => clearTimeout(timeout)
    }
    const scrambler = diceTray ? undefined : setInterval(() => setScramble(rollD20s(game.players.length)), 70)
    const reveals = game.rolls.map((_, index, rolls) =>
      setTimeout(() => {
        setRevealed(index + 1)
        if (index === rolls.length - 1) clearInterval(scrambler)
      }, diceTray ? DICE_REVEAL_PAUSE + index * DICE_REVEAL_INTERVAL : FIRST_REVEAL + index * REVEAL_INTERVAL),
    )
    return () => {
      clearInterval(scrambler)
      reveals.forEach(clearTimeout)
    }
  }, [game.rolls, game.phase, game.players.length, reduceMotion, preferences.use3D, diceTray, diceSettled, throwing])

  useEffect(() => {
    if (demoFrame) return
    saveGame(game)
    saveLastPod(game)
  }, [game, demoFrame])

  // Record every press on a control, before and during the game, for debugging.
  useEffect(() => {
    if (demoFrame) return
    installDebugConsole()
    const record = (event: MouseEvent) => {
      const label = clickedControlLabel(event.target)
      if (label) logDebugEvent({ kind: 'click', label }, gameRef.current)
    }
    document.addEventListener('click', record, true)
    return () => document.removeEventListener('click', record, true)
  }, [demoFrame])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), TOAST_DURATION)
    return () => clearTimeout(timer)
  }, [toast])

  const markCardReady = (card: string) => setReadyCards((ready) => (ready.has(card) ? ready : new Set(ready).add(card)))
  const showToast = (text: string) => setToast((current) => ({ id: (current?.id ?? 0) + 1, text }))
  const withBacks = (commanders: Commander[]) =>
    commanders.map((commander) => (commander.backImageUrl === undefined && commander.id in backLookups ? { ...commander, backImageUrl: backLookups[commander.id] } : commander))
  const openCommander = (seat: number) => {
    // iOS only delivers device tilt after permission, which must be requested from this tap.
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      const sensor = window.DeviceOrientationEvent as (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<PermissionState> }) | undefined
      try {
        sensor?.requestPermission?.().catch(() => {})
      } catch {
        // Without permission the card keeps its default orientation.
      }
    }
    setZoom({ seat, closing: false })
  }

  if (game.phase === 'ended') {
    const resetRoll = () => {
      setTurnControl(null)
      setRevealed(0)
      setDiceSettled(false)
      setRevealOrder(null)
      setReadyCards(new Set())
      setSlabStatus(preferences.use3D && webgl && (!loaded3D || threeReady) ? 'loading' : 'fallback')
    }
    return <GameSummary game={game} onRematch={() => {
      resetRoll()
      setThrowCount((count) => count + 1)
      dispatch({ type: 'rematch', rolls: rollD20s(game.players.length) })
      setNudges(cardNudges(game.players.length))
    }} onNewGame={() => {
      setBracket(null)
      setChoosingPalette(true)
      setDamageTracking(true)
      resetRoll()
      const history = loadNameHistory()
      setNameHistory(history)
      setNames(defaultNames(history, game.players.length))
      setCommanderHistory(loadCommanderHistory())
      setLastPod(loadLastPod())
      setCommanders(game.players.map(() => []))
      setCommanderSeat(0)
      setCommanderSlot(0)
      dispatch({ type: 'new-game' })
    }} />
  }

  const inGame = game.phase === 'game'
  const inSetup = game.phase === 'players' || game.phase === 'commanders' || game.phase === 'bracket' || game.phase === 'rule-zero'
  const nameProblem = namesError(names, game.players.length)
  // A missing name only disables Continue; duplicates and overlong names are explained.
  const showNameProblem = nameProblem !== null && nameProblem !== MISSING_NAME
  const setupStep = choosingPalette ? 1 : ['players', 'commanders', 'bracket', 'rule-zero'].indexOf(game.phase) + 2
  const commanderPlayer = game.players[commanderSeat]
  const nextCommanderPlayer = game.players[commanderSeat + 1]
  const commandZone = commanders[commanderSeat] ?? []
  const firstCommander = commandZone[0] as Commander | undefined
  const canHaveSecond = commanderSlot === 0 && (firstCommander?.pairings?.length ?? 0) > 0
  const setCommandZone = (zone: Commander[]) => setCommanders((current) => current.map((cards, seat) => (seat === commanderSeat ? zone : cards)))
  const activePlayer = game.activePlayer === null ? null : game.players[game.activePlayer]
  const shownRolls = reduceMotion || !preferences.use3D ? game.players.length : revealed
  const isRevealed = (seat: number) => (revealOrder ? revealOrder.indexOf(seat) : seat) < shownRolls
  const rollDone = game.phase === 'roll' && game.rolls !== null && shownRolls >= game.rolls.length
  const selectedBracket = brackets.find((option) => option.level === bracket)

  const damage = inGame ? game.damage : null
  const damageSource = damage ? game.players[damage.source] : null

  const renderTrackers = (player: (typeof game.players)[number]) => {
    if (!damage || damage.out[player.id]) return null
    const taken = damageTaken(game, player.id)
    const available = availableDamageKinds(game)
    const kinds = TRACKER_ORDER.filter((kind) => available.includes(kind))
    // Commander damage and poison show their running totals; combat and non-combat show this instance.
    const shown: Record<DamageKind, number> = {
      commander: taken.commander[commanderKey(damage.source, damage.commander)] ?? 0,
      combat: damage.dealt[player.id].combat,
      nonCombat: damage.dealt[player.id].nonCombat,
      poison: taken.poison,
    }
    // Commander damage and poison meters fill towards their lethal thresholds.
    const fill = (kind: DamageKind) =>
      kind === 'commander' ? shown.commander / LETHAL_COMMANDER_DAMAGE : kind === 'poison' ? shown.poison / LETHAL_POISON : 0
    return (
      <div className="damage-trackers">
        <TrackerCarousel count={kinds.length}>
        {kinds.map((kind) => {
          const adjust = (amount: number) => dispatch({ type: 'adjust-damage', player: player.id, kind, amount })
          return (
            <div className={`damage-tracker tracker-${kind}`} key={kind} style={{ '--fill': `${Math.min(1, fill(kind)) * 100}%` } as CSSProperties}>
              <LifeButton className="tracker-step" label={`Add ${damageLabels[kind]} to ${player.name}`} direction={1} holdStep={kind === 'poison' ? 1 : undefined} onAdjust={adjust}>
                <svg className="life-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
              </LifeButton>
              <span className="tracker-display">
                <span className="tracker-value">
                  <span className="tracker-kind"><DamageIcon kind={kind} /></span>
                  <span className="tracker-count" aria-label={`${player.name} ${damageLabels[kind]}`}>{shown[kind]}</span>
                </span>
                {(kind === 'commander' || kind === 'poison') && <span className="tracker-meter" aria-hidden="true"><span className="tracker-meter-fill" /></span>}
              </span>
              <LifeButton className="tracker-step" label={`Remove ${damageLabels[kind]} from ${player.name}`} direction={-1} holdStep={kind === 'poison' ? 1 : undefined} onAdjust={adjust}>
                <svg className="life-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
              </LifeButton>
            </div>
          )
        })}
        </TrackerCarousel>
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
    if (rollDone) className += isWinner ? ' roll-winner' : ' roll-loser'
    const adjust = (amount: number) => {
      const at = new Date()
      setNow(at.getTime())
      dispatch({ type: 'adjust-life', player: player.id, amount, at: at.toISOString() })
    }
    const pending = inGame ? openLifeChange(game.log, player.id, now) : null
    const relevantCommander = player.commanders.find((commander) => !isBackground(commander))

    return (
      <article className={className} key={player.id} aria-label={player.name} aria-current={isActive ? 'true' : undefined}>
        <div className="player-body">
          <span className="player-label" aria-hidden="true">
            <span className="player-name">{player.name}</span>
            {relevantCommander && <span className="player-commander">{relevantCommander.name}</span>}
          </span>
          {game.phase === 'roll' && game.rolls ? (
            <div className={`roll-reveal center-${centerSide(player.id)}${isRevealed(player.id) ? ' revealed' : ''}`}>
              {/* Where the die ends up once revealed (the tray plans around it while the slot still slides). */}
              {diceTray && <span className="roll-die-home" data-die-home={player.id} aria-hidden="true" />}
              <div className="roll-value">
                <span className="life-total" aria-label={`${player.name} roll`}>
                  {isRevealed(player.id) ? game.rolls[player.id] : (scramble[player.id] ?? 20)}
                </span>
                {diceTray && (
                  // Where this seat's die is placed (the dice are drawn by the tray); the marker is its player's "up".
                  <div className="roll-die" data-die-seat={player.id} aria-hidden="true">
                    <span className="roll-die-up" />
                  </div>
                )}
                {isWinner && !diceTray && <span className="roll-label">Goes first</span>}
              </div>
            </div>
          ) : damage && !damage.out[player.id] ? (
            <DamageTarget key={damage.source} isSource={damage.source === player.id} name={player.name} life={player.life}>
              {renderTrackers(player)}
            </DamageTarget>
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

  const turnSummary = inGame && activePlayer
    ? `${activePlayer.name}'s turn`
    : rollDone && activePlayer
      ? `${activePlayer.name} goes first`
      : game.phase === 'roll'
        ? 'Rolling for first player…'
        : ''
  const Card = preferences.use3D && webgl && threeReady ? CommanderCard3D : CommanderCard2D
  const cardsLoading = preferences.use3D && webgl && !loaded3D

  return (
    <div className="game-root" style={paletteStyle(game.palette, game.players.map((player) => player.color))}>
      <div className="game-stage">
      <main className="game-screen" inert={inSetup}>
        <section className={`board${slabs ? ' has-slabs' : ''}${game.phase === 'roll' ? ' tiles-away' : ''}${throwing || !diceTray || reduceMotion ? ' throwing' : ''}${zoom || demoFrame?.zoomSeat !== undefined ? ' zooming' : ''}${preferences.playerNames ? '' : ' hide-player-names'}${preferences.commanderNames ? '' : ' hide-commander-names'}`} aria-label="Life totals">
          {preferences.use3D && webgl && threeReady && (
            <Suspense fallback={null}>
              <LifeSlabs3D lives={game.players.map((player) => player.life)} colors={seatColors(game.palette, game.players.map((player) => player.color)).join(' ')} still={reduceMotion} away={game.phase === 'roll'} onActive={(active) => setSlabStatus(active ? 'ready' : 'fallback')} />
            </Suspense>
          )}
          {!cardsLoading && (inGame || (game.phase === 'roll' && game.rolls)) && game.players.map((player) => {
            // Each command zone lies on the table under its seat's slab, where it landed during the roll: the same
            // canvases stay on from the roll into the game, so the cards never reload. Enlarging lifts these very cards.
            const zoomed = demoFrame?.zoomSeat === player.id || zoom?.seat === player.id
            const lifted = demoFrame?.zoomSeat === player.id || (zoom?.seat === player.id && !zoom.closing)
            const commanders = withBacks(player.commanders)
            return (
              <div
                key={player.id}
                className={`table-seat seat-${player.id + 1} center-${centerSide(player.id)}${inGame ? ' in-game' : ''}${lifted ? ' lifted' : ''}`}
                style={nudges[player.id]}
              >
                <Suspense fallback={null}>
                  {commanders.length === 0 ? (
                    <Card
                      playerName={player.name}
                      commander={null}
                      still={reduceMotion}
                      resting={inGame}
                      onReady={() => !inGame && markCardReady(`${player.id}:0`)}
                    />
                  ) : (
                    // A stable order keeps each canvas in place when the cards swap; the classes move them, so it animates.
                    [...commanders].sort((one, other) => one.id.localeCompare(other.id)).map((commander) => {
                      const index = commanders.indexOf(commander)
                      return (
                        <Card
                          key={commander.id}
                          playerName={player.name}
                          commander={commander}
                          className={`commander-3d${index > 0 ? ' second' : ''}`}
                          still={reduceMotion}
                          resting={inGame && !lifted}
                          showBack={player.flipped?.includes(commander.id) ?? false}
                          resolution={zoomed ? Math.max(1, liftScale) : 1}
                          onClick={lifted && index > 0 && !demoFrame ? () => dispatch({ type: 'swap-commanders', player: player.id }) : undefined}
                          onReady={() => (inGame ? onDemoCardReady?.(commander.id) : markCardReady(`${player.id}:${index}`))}
                        />
                      )
                    })
                  )}
                </Suspense>
                {inGame && !zoomed && player.commanders.length > 0 && (
                  <button
                    className="table-card-open"
                    type="button"
                    inert={!!damage}
                    aria-label={`Show ${player.name}'s ${player.commanders.length > 1 ? 'commanders' : 'commander'}, ${player.commanders.map((commander) => commander.name).join(' and ')}`}
                    onClick={() => openCommander(player.id)}
                  />
                )}
              </div>
            )
          })}
          {game.players.map(renderPlayer)}
          {game.phase === 'roll' && game.rolls && diceTray && (
            <Suspense fallback={null}>
              <DiceTray3D
                key={throwCount}
                rolls={game.rolls}
                colors={game.players.map((player) => {
                  const tile = seatColors(game.palette, game.players.map((seat) => seat.color))[player.id]
                  // The tile color, blotted with the command zone's color identity (colors too close to the tile are left out).
                  return [tile, ...identityColors(player.commanders).map((color) => color.hex).filter((hex) => colorDistance(hex, tile) > 90)]
                })}
                revealed={shownRolls}
                onSettled={(order) => {
                  setRevealOrder(order)
                  setDiceSettled(true)
                }}
                onReady={() => setTrayReady(throwCount)}
                onFail={() => setDiceTray(false)}
                go={throwing}
                still={reduceMotion}
                dimmed={game.players.map((player) => rollDone && player.id !== game.activePlayer)}
              />
            </Suspense>
          )}
          {rollDone && diceTray && activePlayer && (
            // Laid over the winning die: it sits in the winner's area like the die's slot, above the dice canvas.
            <div className={`roll-callout seat-${activePlayer.id + 1} center-${centerSide(activePlayer.id)}`} aria-hidden="true">
              <span className="roll-callout-label">Goes first</span>
            </div>
          )}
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
                disabled={game.players.every((player) => elimination(game, player.id) !== null)}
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
                className={`undo${demoFrame?.highlight === 'undo' ? ' demo-undo' : ''}`}
                type="button"
                aria-label={undoLabel(game)}
                disabled={game.log.length === 0}
                autoFocus={turnControl === 'undo'}
                onClick={() => {
                  setTurnControl('undo')
                  setNow(Date.now())
                  const text = describeUndo(game)
                  if (text) showToast(text)
                  dispatch({ type: 'undo' })
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
                Undo
              </button>
              <GameMenu
                onEndGame={() => dispatch({ type: 'end-game' })}
                playerName={activePlayer.name}
                canScoop={!elimination(game, activePlayer.id)}
                onChangeCommander={() => setChangingSeat(activePlayer.id)}
                onScoop={() => {
                  setTurnControl('pass')
                  dispatch({ type: 'scoop', at: new Date().toISOString() })
                }}
              />
            </div>
          )}
          {rollDone && activePlayer && (
            <button
              className="roll-again"
              type="button"
              aria-label="Reroll for first player"
              onClick={() => {
                setRevealed(0)
                setDiceSettled(false)
                setRevealOrder(null)
                setThrowCount((count) => count + 1)
                dispatch({ type: 'reroll', rolls: rollD20s(game.players.length) })
              }}
            >
              <RerollIcon />
            </button>
          )}
          {rollDone && activePlayer && (
            <button
              className="roll-start"
              type="button"
              aria-label={`Start game, ${activePlayer.name} goes first`}
              autoFocus
              onClick={() => dispatch({ type: 'start-game' })}
            >
              <SwordIcon />
            </button>
          )}
          {inGame && demoFrame?.zoomSeat !== undefined && (
            <CommanderZoom
              playerName={game.players[demoFrame.zoomSeat].name}
              commanders={withBacks(game.players[demoFrame.zoomSeat].commanders)}
              onSwap={() => {}}
              seat={demoFrame.zoomSeat}
              originAngle={seatAngle(demoFrame.zoomSeat)}
              still
              trackMotion={false}
              autoFocus={false}
              onScale={setLiftScale}
              onClose={() => {}}
            />
          )}
          {inGame && !demoFrame && zoom && game.players[zoom.seat].commanders.length > 0 && (
            <CommanderZoom
              playerName={game.players[zoom.seat].name}
              commanders={withBacks(game.players[zoom.seat].commanders)}
              onSwap={() => dispatch({ type: 'swap-commanders', player: zoom.seat })}
              seat={zoom.seat}
              originAngle={seatAngle(zoom.seat)}
              still={reduceMotion}
              backShown={game.players[zoom.seat].flipped}
              onFlip={(id) => dispatch({ type: 'flip-commander', player: zoom.seat, commander: id })}
              onBackFound={(id, url) => setBackLookups((known) => ({ ...known, [id]: url }))}
              onScale={setLiftScale}
              onClosing={() => setZoom((current) => current && { ...current, closing: true })}
              onClose={() => setZoom(null)}
            />
          )}
          {preferences.use3D && slabStatus === 'loading' && (
            <div className="board-loading" role="status">Loading 3D table…</div>
          )}
          {preferences.use3D && slabStatus === 'fallback' && (
            <div className="board-fallback" role="status">3D unavailable; showing 2D.</div>
          )}
        </section>
        {inGame && (
          <div className="undo-toast-region" role="status">
            {toast && <p className="undo-toast" key={toast.id}>{toast.text}</p>}
          </div>
        )}
      </main>

      </div>
      <div className="side-stage">
        <header className="game-side game-side-start">
          {inGame && !demoFrame ? (
            <button className="wordmark settings-open" type="button" aria-label="Settings" inert={!!zoom || settingsOpen || changingSeat !== null} onClick={() => setSettingsOpen(true)}>
              SLEEVE UP <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></svg>
            </button>
          ) : (
            <span className="wordmark">SLEEVE UP <span aria-hidden="true">✦</span></span>
          )}
          {game.bracket && <span className="game-meta">Bracket {game.bracket}</span>}
        </header>
        <footer className="game-side game-side-end">
          <span className="turn-summary" aria-live="polite">{turnSummary}</span>
          {damageSource && <span className="damage-summary">Damage from {damageSource.name}</span>}
          <p className="round-counter" aria-hidden={!inGame}>{inGame ? `Round ${game.round}` : '\u00a0'}</p>
        </footer>
      </div>

      {inGame && !demoFrame && settingsOpen && (
        <Settings
          players={game.players}
          palette={game.palette}
          preferences={preferences}
          onPreferences={(next) => {
            setPreferences(next)
            savePreferences(next)
            if (next.use3D !== preferences.use3D) {
              const supported = next.use3D && hasWebGL()
              setWebgl(supported)
              setSlabStatus(supported && (!loaded3D || threeReady) ? 'loading' : 'fallback')
              if (next.use3D) setDiceTray(supported && (!loaded3D || threeReady))
            }
          }}
          onColor={(seat, color) => dispatch({ type: 'set-player-color', player: seat, color })}
          onCopyDebugLog={() => {
            copyDebugLog().then(
              () => showToast('Debug log copied'),
              () => showToast('Could not copy the debug log'),
            )
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {inGame && !demoFrame && changingSeat !== null && (
        <CommanderChange
          players={game.players}
          palette={game.palette}
          initialSeat={changingSeat}
          history={commanderHistory}
          onClose={() => setChangingSeat(null)}
          onSave={(seat, zone, color) => {
            const player = game.players[seat]
            if (zone.map((commander) => commander.id).join() !== player.commanders.map((commander) => commander.id).join()) {
              dispatch({ type: 'change-commanders', player: seat, commanders: zone })
              saveCommanderHistory([zone])
              setCommanderHistory(loadCommanderHistory())
            }
            if (color !== player.color) dispatch({ type: 'set-player-color', player: seat, color })
            setChangingSeat(null)
          }}
        />
      )}
      {inSetup && (
        <div className="setup-modal" role="dialog" aria-modal="true" aria-labelledby="setup-title">
          <div className="setup-panel">
            <div className="setup-top">
              <span className="wordmark">SLEEVE UP <span aria-hidden="true">✦</span></span>
              <span className="setup-step">
                Step {setupStep} of 6{game.phase === 'commanders' && ` · Player ${commanderSeat + 1}/${game.players.length}${commanderSlot === 1 ? ' · 2nd card' : ''}`}
              </span>
            </div>

            {choosingPalette ? (
              <form onSubmit={(event) => { event.preventDefault(); setChoosingPalette(false) }}>
                <h1 id="setup-title">Choose your pod colors</h1>
                <fieldset className="palette-options">
                  <legend className="visually-hidden">Color combination</legend>
                  {palettes.map((palette) => (
                    <label className="palette-option" key={palette.id}>
                      <input className="visually-hidden" type="radio" name="palette" aria-label={`Combination ${palette.id}`} checked={game.palette === palette.id} onChange={() => dispatch({ type: 'set-palette', palette: palette.id })} />
                      <span className="palette-swatches" aria-hidden="true">{palette.colors.map((color, index) => <span key={index} style={{ backgroundColor: color }} />)}</span>
                      <span>#{palette.id}</span>
                    </label>
                  ))}
                </fieldset>
                <div className="summary-actions">
                  <button className="primary-button" type="submit">Continue <span aria-hidden="true">→</span></button>
                  {lastPod && (
                    <button className="secondary-button pod-button" type="button" onClick={() => {
                      const podNames = lastPod.players.map((player) => player.name)
                      saveNameHistory(podNames)
                      setNames(podNames)
                      setCommanders(lastPod.players.map((player) => player.commanders))
                      setBracket(lastPod.bracket)
                      setDamageTracking(lastPod.damageTracking)
                      setChoosingPalette(false)
                      dispatch({ type: 'load-pod', pod: lastPod })
                    }}>
                      <span className="pod-button-text">
                        Play with previous pod
                        <span className="pod-button-names">{lastPod.players.map((player) => player.name).join(' · ')}</span>
                      </span>
                      <span aria-hidden="true">↻</span>
                    </button>
                  )}
                </div>
              </form>
            ) : game.phase === 'players' ? (
              <form onSubmit={(event) => {
                event.preventDefault()
                if (nameProblem) return
                saveNameHistory(names)
                setCommanderSeat(0)
                // Players from the last game start with the commanders and tile color they played.
                const returning = names.map((name) => lastPodSeat(lastPod, name))
                setCommanders(returning.map((seat) => seat?.commanders ?? []))
                dispatch({ type: 'set-names', names })
                returning.forEach((seat, player) => {
                  if (seat?.color) dispatch({ type: 'set-player-color', player, color: seat.color })
                })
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
                if (canHaveSecond) {
                  setCommanderSlot(1)
                  return
                }
                if (nextCommanderPlayer) {
                  setCommanderSeat(commanderSeat + 1)
                  setCommanderSlot(0)
                  return
                }
                saveCommanderHistory(commanders)
                setCommanderHistory(loadCommanderHistory())
                dispatch({ type: 'set-commanders', commanders })
              }}>
                <h1 id="setup-title">
                  {commanderPlayer.name}&apos;s {commanderSlot === 1 && firstCommander ? secondCardLabel(firstCommander) : 'commander'}
                </h1>
                <CommanderPicker
                  key={`${commanderSeat}-${commanderSlot}`}
                  playerName={commanderPlayer.name}
                  seat={commanderSeat}
                  value={commandZone[commanderSlot] ?? null}
                  zone={commandZone}
                  history={commanderHistory}
                  partnerOf={commanderSlot === 1 ? firstCommander : undefined}
                  onChange={(commander) => {
                    if (commanderSlot === 1) return setCommandZone(commander ? [commandZone[0], commander] : [commandZone[0]])
                    // A second card that doesn't fit the new first one is dropped.
                    const second = commandZone[1]
                    setCommandZone(commander ? [commander, ...(second && canPair(commander, second) ? [second] : [])] : [])
                  }}
                  onPickZone={setCommandZone}
                />
                <TileColorPicker
                  playerName={commanderPlayer.name}
                  value={commanderPlayer.color}
                  podColor={paletteColor(game.palette, commanderSeat)}
                  commanders={commandZone}
                  onChange={(color) => dispatch({ type: 'set-player-color', player: commanderSeat, color })}
                />
                <button className="primary-button" type="submit">
                  {canHaveSecond && firstCommander
                    ? `Next: ${commanderPlayer.name}'s ${secondCardLabel(firstCommander)}`
                    : nextCommanderPlayer ? `Next: ${nextCommanderPlayer.name}` : 'Continue'}{' '}
                  <span aria-hidden="true">→</span>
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
                <button className="primary-button" type="button" autoFocus disabled={preferences.use3D && webgl && !loaded3D} onClick={() => {
                  dispatch({ type: 'confirm-rule-zero', damageTracking })
                  dispatch({ type: 'roll', rolls: rollD20s(game.players.length) })
                  setNudges(cardNudges(game.players.length))
                }}>
                  {!preferences.use3D || !webgl || loaded3D ? <>Roll for first player <span aria-hidden="true">→</span></> : 'Setting the table…'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function undoLabel(game: GameState): string {
  const last = game.log.at(-1)
  if (!last) return 'Undo'
  if (last.type === 'pass') return `Undo pass, back to ${game.players[last.from].name}'s turn`
  if (last.type === 'scoop') return `Undo ${game.players[last.player].name} scooping`
  if (last.type === 'damage') return `Undo ${describeDamage(game, last)}`
  return `Undo ${describeLifeChange(game.players[last.player].name, last)}`
}

/** The toast after an undo, e.g. "Ann undid 3 poison to Bo" or "Bo undid 3 life gain"; null when there is nothing to undo. */
function describeUndo(game: GameState): string | null {
  const last = game.log.at(-1)
  if (!last) return null
  if (last.type === 'pass') return `${game.players[last.from].name} undid passing the turn to ${game.players[last.to].name}`
  if (last.type === 'scoop') return `${game.players[last.player].name} undid scooping`
  if (last.type === 'damage') return describeDamage(game, last, 'undid')
  const amount = Math.abs(last.amount)
  return `${game.players[last.player].name} undid ${amount} life ${last.amount < 0 ? 'loss' : 'gain'}`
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

const eliminationLabels: Record<Elimination, string> = {
  life: 'Out',
  commander: 'Out · commander damage',
  poison: 'Out · poison',
  scoop: 'Out · scooped',
}

function describeDamage(game: GameState, event: DamageEvent, verb = 'dealt'): string {
  const commanders = game.players[event.source].commanders
  // With two commanders, say which one dealt the commander damage.
  const by = commanders.length > 1 ? commanders.find((commander) => commander.oracleId === event.commander)?.name : undefined
  const parts = DAMAGE_KINDS.filter((kind) => event.dealt[kind] > 0).map(
    (kind) => `${event.dealt[kind]} ${damageLabels[kind]}${kind === 'commander' && by ? ` (${by})` : ''}`,
  )
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
  const target = event.player === event.source ? 'themselves' : game.players[event.player].name
  return `${game.players[event.source].name} ${verb} ${list} to ${target}`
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

function RerollIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5" />
    </svg>
  )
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

function DamageIcon({ kind }: { kind: DamageKind }) {
  if (kind === 'combat') return <SwordIcon />
  const paths: Record<Exclude<DamageKind, 'combat'>, string> = {
    commander: 'M3 7l4 4 5-7 5 7 4-4-2 12H5L3 7Zm2 14h14',
    nonCombat: 'M13 2 5 13h6l-1 9 9-12h-6l1-8Z',
    poison: 'M9 3h6M10 3v6l-5 8a3 3 0 0 0 2.5 4h9a3 3 0 0 0 2.5-4l-5-8V3M7 16h10',
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[kind]} /></svg>
}

type TurnGroup = { round: number; turnPlayer: number; events: (LifeEvent | DamageEvent | ScoopEvent)[] }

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

function GameSummary({ game, onNewGame, onRematch }: { game: GameState; onNewGame: () => void; onRematch: () => void }) {
  const name = (id: number) => game.players[id].name
  const groups = groupByTurn(game.log)
  const losses = eliminationDetails(game)
  const survivors = game.players.filter((player) => !elimination(game, player.id))
  const winner = survivors.length === 1 ? survivors[0].id : null

  return (
    <main className="summary-screen" style={paletteStyle(game.palette, game.players.map((player) => player.color))}>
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
            {game.players.map((player) => {
              const loss = losses[player.id]
              const cause = loss?.cause === 'scoop' ? 'Scooped' : loss?.source === player.id ? 'Eliminated themselves' : loss?.source !== null && loss?.source !== undefined ? `Eliminated by ${name(loss.source)}` : 'Cause unknown'
              return <li key={player.id} className={`seat-chip seat-${player.id + 1}${elimination(game, player.id) ? ' lost' : ''}`}>
                <span>{player.name}</span>
                <strong>{player.life}</strong>
                {winner === player.id && <small className="result-label">Winner</small>}
                {elimination(game, player.id) && loss && <small className="result-label">Round {loss.round} · {cause}</small>}
                <DamageStatsLine stats={damageStats(game.log, player.id)} />
              </li>
            })}
          </ul>
          <div className="summary-actions">
            <button className="primary-button" type="button" onClick={onRematch}>
              Rematch <span aria-hidden="true">↻</span>
            </button>
            <button className="secondary-button" type="button" onClick={onNewGame}>
              New game <span aria-hidden="true">→</span>
            </button>
          </div>
          <button className="debug-download" type="button" onClick={downloadDebugLog}>
            Download debug log (JSON)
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
                        <span>{event.type === 'life' ? describeLifeChange(name(event.player), event) : event.type === 'damage' ? describeDamage(game, event) : `${name(event.player)} scooped`}</span>
                        <span className="log-life">{event.type !== 'scoop' && `${event.lifeBefore} → ${event.lifeAfter}`}</span>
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
