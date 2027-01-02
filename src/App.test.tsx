// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App, { DemoApp } from './App'
import Site from './Site'
import { commanderKey, damageTaken, elimination, eliminationDetails, gameReducer, nextTurn, newGame, rollD20s, type GameState } from './game'
import { loadLastPod, loadSavedGame, saveGame, saveLastPod, SAVE_VERSION } from './savedGame'
import { clearDebugLog, DEBUG_LOG_LIMIT, loadDebugLog, logDebugEvent } from './debugLog'
import { canPair, pairingsOf, toCommander } from './scryfall'
import { loadNameHistory, saveNameHistory } from './nameHistory'
import { CARD_H, CARD_W, SLEEVE_H, SLEEVE_W, sleeveSlip } from './sleeve'
import { demos, demoVariants, withDemoCommanders } from './demos'
import { backgroundPairs, partnerPairs } from './demoCards'
import { CommanderZoom } from './CommanderZoom'
import { prominentColors } from './colorSuggestions'
import { paletteStyle } from './palettes'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  clearDebugLog()
  window.history.replaceState({}, '', '/')
})

const FULL_REVEAL = 1000 + 3 * 600

function demoStatus(scenario: string, status: 'ready' | 'error') {
  const iframe = document.querySelector('iframe')
  fireEvent(window, new MessageEvent('message', {
    origin: window.location.origin, source: iframe?.contentWindow,
    data: { type: 'sleeve-up-demo-status', scenario, status },
  }))
}

it('opens the life counter from the landing page without clearing a saved game', async () => {
  const saved: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  saveGame(saved)
  window.history.replaceState({}, '', '/')
  render(<Site />)
  expect(screen.getByRole('link', { name: /open life counter/i })).toHaveAttribute('href', '/play')
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Poison' }))
  expect(document.querySelector('iframe')).toHaveAttribute('src', '/demo-preview?scenario=poison')
  expect(document.querySelector('iframe')).toHaveAttribute('inert')
  expect(loadSavedGame()).toEqual(saved)
  cleanup()
  window.history.replaceState({}, '', '/play')
  render(<Site />)
  expect(screen.getByText("Player 1's turn")).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: /good games/i })).not.toBeInTheDocument()
})

it('switches, pauses, advances and replays walkthroughs', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<Site />)
  await user.click(screen.getByRole('button', { name: 'Poison' }))
  expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled()
  await act(() => vi.advanceTimersByTimeAsync(6000))
  expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
  fireEvent(window, new MessageEvent('message', {
    origin: 'https://other.example', source: document.querySelector('iframe')?.contentWindow,
    data: { type: 'sleeve-up-demo-status', scenario: 'poison', status: 'ready' },
  }))
  expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled()
  demoStatus('poison', 'ready')
  await user.click(screen.getByRole('button', { name: 'Pause' }))
  await act(() => vi.advanceTimersByTimeAsync(6000))
  expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Next step' }))
  expect(screen.getByText('Step 2 of 4')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Commander damage' }))
  expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
  demoStatus('commander-damage', 'ready')
  await act(() => vi.advanceTimersByTimeAsync(5000))
  await act(() => vi.advanceTimersByTimeAsync(5000))
  await act(() => vi.advanceTimersByTimeAsync(5000))
  expect(screen.getByText('Step 4 of 4')).toBeInTheDocument()
  await act(() => vi.advanceTimersByTimeAsync(5000))
  await act(() => vi.advanceTimersByTimeAsync(250))
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Next step' }))
  await user.click(screen.getByRole('button', { name: 'Replay' }))
  expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Commander damage' }))
  expect(document.querySelector('iframe')).not.toBeInTheDocument()
})

it('uses the game rules for both lethal walkthroughs', () => {
  const commander = demos.find((demo) => demo.id === 'commander-damage')!
  const poison = demos.find((demo) => demo.id === 'poison')!
  expect(elimination(commander.frames.at(-1)!.game, 2)).toBe('commander')
  expect(commander.frames.at(-1)!.game.players[2].life).toBe(19)
  expect(elimination(poison.frames.at(-1)!.game, 2)).toBe('poison')
  expect(poison.frames.at(-1)!.game.players[2].life).toBe(40)
})

it('demonstrates undoing a turn pass and then a life change', () => {
  const frames = demos.find((demo) => demo.id === 'undo')!.frames
  expect(frames[1].game.players[2].life).toBe(32)
  expect(frames[2].game.activePlayer).toBe(1)
  expect(frames[3].game.activePlayer).toBe(0)
  expect(frames[4].game.players[2].life).toBe(40)
  expect(frames[4].game.log).toHaveLength(0)
})

it('offers distinct legal partner and Background pairs and avoids immediate repeats', async () => {
  for (const pairs of [partnerPairs, backgroundPairs]) {
    expect(pairs).toHaveLength(5)
    expect(new Set(pairs.flat().map((card) => card.oracleId)).size).toBe(10)
    for (const [first, second] of pairs) expect(canPair(first, second)).toBe(true)
  }
  expect(partnerPairs[0][0].id).toBe('144f04ea-6a74-4021-848b-f4bc4dc5ee27')
  expect(demoVariants.background[1].frames.at(-1)!.game.players[0].commanders[0].name).toBe('Noble Heritage')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<Site />)
  await user.click(screen.getByRole('button', { name: 'Partners' }))
  expect(document.querySelector('iframe')).toHaveAttribute('src', '/demo-preview?scenario=partners&pair=0')
  await user.click(screen.getByRole('button', { name: 'Partners' }))
  await user.click(screen.getByRole('button', { name: 'Partners' }))
  expect(document.querySelector('iframe')).toHaveAttribute('src', '/demo-preview?scenario=partners&pair=1')
  expect(demoVariants.partners[1].frames[0].game.players[0].commanders[0].name).toBe('Krark, the Thumbless')
})

it('fills empty seats from the first 100 ranked commanders without duplicates', () => {
  const ranked = Array.from({ length: 110 }, (_, index) => ({
    ...partnerPairs[0][0], id: `printing-${index}`, oracleId: `card-${index}`, name: `Commander ${index}`,
  }))
  vi.spyOn(Math, 'random').mockReturnValue(0.999)
  const result = withDemoCommanders(demoVariants.partners[0], ranked)
  const zones = result.frames[0].game.players.map((player) => player.commanders)
  expect(zones.every((zone) => zone.length > 0)).toBe(true)
  expect(new Set(zones.flat().map((card) => card.oracleId)).size).toBe(5)
  for (const zone of zones.slice(1)) expect(Number(zone[0].oracleId.replace('card-', ''))).toBeLessThan(100)
  expect(result.frames[3].game.players.slice(1).map((player) => player.commanders)).toEqual(zones.slice(1))
})

it('shows a loading failure and lets the user retry', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<Site />)
  await user.click(screen.getByRole('button', { name: 'Poison' }))
  const first = document.querySelector('iframe')
  demoStatus('poison', 'error')
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load')
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  expect(document.querySelector('iframe')).not.toBe(first)
})

it('starts walkthroughs paused for reduced motion', async () => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }))
  render(<Site />)
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Poison' }))
  demoStatus('poison', 'ready')
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
  await act(() => vi.advanceTimersByTimeAsync(6000))
  expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
})

it('points enlarged commanders toward the lower short edge, with a desktop right-edge default', () => {
  vi.stubGlobal('innerWidth', 844)
  vi.stubGlobal('innerHeight', 390)
  const { container, rerender } = render(<CommanderZoom playerName="Alex" commanders={[]} onSwap={() => {}} originAngle={0} still onClose={() => {}} />)
  const box = container.querySelector('.commander-zoom-box')
  expect(box).toHaveStyle({ transform: 'translate(-50%, -50%) rotate(-90deg)' })
  vi.stubGlobal('innerWidth', 390)
  vi.stubGlobal('innerHeight', 844)
  fireEvent.resize(window)
  expect(box).toHaveStyle({ transform: 'translate(-50%, -50%) rotate(-90deg)' })
  for (const originAngle of [188, 172, 8, -8]) {
    rerender(<CommanderZoom playerName="Alex" commanders={[]} onSwap={() => {}} originAngle={originAngle} still onClose={() => {}} />)
    const angle = Number(/rotate\((-?\d+)deg\)/.exec(box!.getAttribute('style') ?? '')?.[1])
    expect(((angle % 360) + 360) % 360).toBe(270)
  }
  vi.stubGlobal('innerHeight', 390)
  fireEvent.resize(window)
  const squareAngle = Number(/rotate\((-?\d+)deg\)/.exec(box!.getAttribute('style') ?? '')?.[1])
  expect(((squareAngle % 360) + 360) % 360).toBe(270)
})

it('follows device tilt and retains the last edge when nearly sideways', () => {
  const orientation = Object.assign(new EventTarget(), { angle: 90 })
  vi.stubGlobal('screen', { orientation })
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }))
  vi.stubGlobal('innerWidth', 844)
  vi.stubGlobal('innerHeight', 390)
  const { container } = render(<CommanderZoom playerName="Alex" commanders={[]} onSwap={() => {}} originAngle={0} still onClose={() => {}} />)
  const box = container.querySelector('.commander-zoom-box')
  expect(box).toHaveStyle({ transform: 'translate(-50%, -50%) rotate(-90deg)' })
  const tilt = (beta: number) => {
    const event = new Event('deviceorientation')
    Object.defineProperty(event, 'beta', { value: beta })
    fireEvent(window, event)
  }
  tilt(-45)
  expect(box).toHaveStyle({ transform: 'translate(-50%, -50%) rotate(90deg)' })
  tilt(1)
  expect(box).toHaveStyle({ transform: 'translate(-50%, -50%) rotate(90deg)' })
  tilt(45)
  expect(box).toHaveStyle({ transform: 'translate(-50%, -50%) rotate(-90deg)' })
  orientation.angle = 270
  act(() => { orientation.dispatchEvent(new Event('change')) })
  expect(box).toHaveStyle({ transform: 'translate(-50%, -50%) rotate(90deg)' })
})

it('waits for images and keeps demo previews isolated from saved game, histories, debug log and input lock', async () => {
  const saved: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  saveGame(saved)
  saveNameHistory(['Alex', 'Blake', 'Casey', 'Drew'])
  logDebugEvent({ kind: 'system', label: 'Original' }, saved)
  const original = JSON.stringify(localStorage)
  const cards = partnerPairs.flat().map((card) => ({
    id: card.id, oracle_id: card.oracleId, name: card.name, set: card.set, set_name: card.setName,
    collector_number: card.collectorNumber, released_at: card.released, oracle_text: 'Partner',
    type_line: 'Legendary Creature', image_uris: { normal: card.imageUrl, art_crop: card.artUrl },
  }))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: cards }) }))
  const pending: { onload: (() => void) | null }[] = []
  vi.stubGlobal('Image', class {
    crossOrigin = ''
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(_url: string) { pending.push(this) }
  })
  window.history.replaceState({}, '', '/demo-preview?scenario=poison')
  render(<Site />)
  await waitFor(() => expect(pending).toHaveLength(4))
  expect(screen.queryByLabelText('Casey life total')).not.toBeInTheDocument()
  await act(async () => { pending.slice(0, 3).forEach((image) => image.onload?.()) })
  expect(screen.queryByLabelText('Casey life total')).not.toBeInTheDocument()
  await act(async () => { pending[3].onload?.() })
  await waitFor(() => expect(screen.getByLabelText('Casey life total')).toHaveTextContent('40'))
  expect(screen.getByLabelText('Casey life total')).toHaveTextContent('40')
  expect(document.documentElement).not.toHaveClass('input-locked')
  expect(JSON.stringify(localStorage)).toBe(original)
  fireEvent(window, new MessageEvent('message', {
    origin: 'https://other.example', source: window.parent,
    data: { type: 'sleeve-up-demo-step', scenario: 'poison', step: 3 },
  }))
  expect(screen.getByLabelText('Casey life total')).toHaveTextContent('40')
  fireEvent(window, new MessageEvent('message', {
    origin: window.location.origin, source: window.parent,
    data: { type: 'sleeve-up-demo-step', scenario: 'poison', step: 3 },
  }))
  expect(screen.getByText('Out · poison')).toBeInTheDocument()
  expect(JSON.stringify(localStorage)).toBe(original)
})

it('reports a ranked commander loading failure instead of starting the preview', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))
  const postMessage = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  window.history.replaceState({}, '', '/demo-preview?scenario=poison')
  render(<Site />)
  await waitFor(() => expect(postMessage).toHaveBeenCalledWith(
    { type: 'sleeve-up-demo-status', scenario: 'poison', status: 'error' }, window.location.origin,
  ))
  expect(screen.queryByLabelText('Casey life total')).not.toBeInTheDocument()
})

// d20 results 3, 5, 19 and 7: Player 3 rolls highest.
const mockRolls = () =>
  vi.spyOn(Math, 'random').mockReturnValueOnce(0.1).mockReturnValueOnce(0.2).mockReturnValueOnce(0.9).mockReturnValueOnce(0.3)

async function enterNames(user: ReturnType<typeof userEvent.setup>, names: string[]) {
  if (screen.queryByRole('heading', { name: 'Choose your pod colors' })) {
    await user.click(screen.getByRole('button', { name: /continue/i }))
  }
  for (const [seat, name] of names.entries()) {
    const input = screen.getByLabelText(`Seat ${seat + 1} name`)
    await user.clear(input)
    await user.type(input, name)
  }
}

const seatNames = ['Player 1', 'Player 2', 'Player 3', 'Player 4']

async function skipCommanders(user: ReturnType<typeof userEvent.setup>, names = seatNames) {
  for (const name of names.slice(1)) await user.click(screen.getByRole('button', { name: `Next: ${name}` }))
  await user.click(screen.getByRole('button', { name: /continue/i }))
}

async function startGame(user: ReturnType<typeof userEvent.setup>, { damageTracking = true } = {}) {
  await enterNames(user, seatNames)
  await user.click(screen.getByRole('button', { name: /continue/i }))
  await skipCommanders(user)
  await user.click(screen.getByRole('radio', { name: /bracket 2/i }))
  await user.click(screen.getByRole('button', { name: /continue/i }))
  const damageSwitch = screen.getByRole('switch', { name: /damage tracking/i })
  expect(damageSwitch).toBeChecked()
  if (!damageTracking) await user.click(damageSwitch)
  await user.click(screen.getByRole('button', { name: /roll for first player/i }))
  await act(() => vi.advanceTimersByTimeAsync(FULL_REVEAL))
  await user.click(screen.getByRole('button', { name: /start game/i }))
}

async function endGame(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Game menu' }))
  await user.click(screen.getByRole('menuitem', { name: 'End game' }))
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

it('lets the pod reroll for the first player before starting', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<App />)
  await enterNames(user, seatNames)
  await user.click(screen.getByRole('button', { name: /continue/i }))
  await skipCommanders(user)
  await user.click(screen.getByRole('radio', { name: 'Bracket 3: Clash' }))
  await user.click(screen.getByRole('button', { name: /continue/i }))
  await user.click(screen.getByRole('button', { name: /roll for first player/i }))
  await act(() => vi.advanceTimersByTimeAsync(FULL_REVEAL))
  expect(screen.getByRole('button', { name: /^Start game/ })).toBeInTheDocument()

  vi.spyOn(Math, 'random').mockReturnValueOnce(0.2).mockReturnValueOnce(0.95).mockReturnValueOnce(0.5).mockReturnValueOnce(0.3)
  await user.click(screen.getByRole('button', { name: 'Reroll for first player' }))
  expect(screen.queryByRole('button', { name: /start game/i })).not.toBeInTheDocument()
  await act(() => vi.advanceTimersByTimeAsync(FULL_REVEAL))
  expect(screen.getByLabelText('Player 2 roll')).toHaveTextContent('20')
  await user.click(screen.getByRole('button', { name: 'Start game, Player 2 goes first' }))
  expect(screen.getByRole('article', { name: 'Player 2' })).toHaveAttribute('aria-current', 'true')
})

it('switches display modes in settings and remembers the choice without changing the game', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  saveGame({ ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 })
  const { unmount } = render(<App />)
  await user.click(screen.getByRole('button', { name: 'Game menu' }))
  expect(screen.queryByRole('menuitem', { name: /Switch to/ })).not.toBeInTheDocument()
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(screen.getByRole('switch', { name: /3D visuals/ }))
  expect(JSON.parse(localStorage.getItem('sleeve-up:preferences') ?? '{}')).toMatchObject({ use3D: false })
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.getByLabelText('Player 1 life total')).toHaveTextContent('40')
  expect(document.querySelector('.life-slabs')).not.toBeInTheDocument()
  unmount()

  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  expect(screen.getByRole('switch', { name: /3D visuals/ })).not.toBeChecked()
  await user.click(screen.getByRole('switch', { name: /3D visuals/ }))
  expect(JSON.parse(localStorage.getItem('sleeve-up:preferences') ?? '{}')).toMatchObject({ use3D: true })
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.getByLabelText('Player 1 life total')).toHaveTextContent('40')
})

it('shows immediate random results without dice or scrambling in 2D, including on reroll', async () => {
  localStorage.setItem('sleeve-up:preferences', JSON.stringify({ use3D: false }))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<App />)
  await enterNames(user, seatNames)
  await user.click(screen.getByRole('button', { name: /continue/i }))
  await skipCommanders(user)
  await user.click(screen.getByRole('radio', { name: 'Bracket 3: Clash' }))
  await user.click(screen.getByRole('button', { name: /continue/i }))
  mockRolls()
  await user.click(screen.getByRole('button', { name: /roll for first player/i }))
  expect(screen.getByLabelText('Player 1 roll')).toHaveTextContent('3')
  expect(screen.getByLabelText('Player 3 roll')).toHaveTextContent('19')
  expect(screen.getByRole('button', { name: 'Start game, Player 3 goes first' })).toBeInTheDocument()
  expect(document.querySelector('.dice-tray')).not.toBeInTheDocument()
  expect(document.querySelector('.roll-die')).not.toBeInTheDocument()

  vi.spyOn(Math, 'random').mockReturnValueOnce(0.2).mockReturnValueOnce(0.95).mockReturnValueOnce(0.5).mockReturnValueOnce(0.3)
  await user.click(screen.getByRole('button', { name: 'Reroll for first player' }))
  expect(screen.getByLabelText('Player 2 roll')).toHaveTextContent('20')
  expect(screen.getByRole('button', { name: 'Start game, Player 2 goes first' })).toBeInTheDocument()
})

it('guides the pod through setup and tracks life and turns', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />'
  render(<App />)

  expect(screen.getByRole('main', { hidden: true })).toHaveAttribute('inert')
  expect(screen.getByRole('radio', { name: 'Combination 257' })).toBeChecked()
  await user.click(screen.getByRole('button', { name: /continue/i }))
  expect(screen.getByRole('button', { name: /continue/i })).toBeDisabled()
  await enterNames(user, ['Player 1', 'Player 2', 'player 1', 'Player 4'])
  expect(screen.getByText('Each player needs a different name.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /continue/i })).toBeDisabled()
  await enterNames(user, seatNames)
  await user.click(screen.getByRole('button', { name: /continue/i }))
  expect(screen.getByRole('heading', { name: "Player 1's commander" })).toBeInTheDocument()
  expect(screen.getByLabelText("Search Player 1's commander")).not.toHaveFocus()
  await skipCommanders(user)
  const continueButton = screen.getByRole('button', { name: /continue/i })
  expect(continueButton).toBeDisabled()
  await user.click(screen.getByRole('radio', { name: 'Bracket 3: Clash' }))
  const expectations = screen.getByRole('list', { name: 'What to expect in Clash' })
  expect(within(expectations).getByText('Up to 3 Game Changers')).toBeInTheDocument()
  expect(within(expectations).getByText('No fast-mana Game Changers')).toBeInTheDocument()
  await user.click(continueButton)
  expect(screen.getByRole('heading', { name: 'Rule 0' })).toBeInTheDocument()
  expect(document.documentElement).not.toHaveClass('input-locked')
  // Simulate a scroll left behind by the on-screen keyboard or a rotation.
  Object.defineProperty(window, 'scrollY', { value: 120, configurable: true })
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  await user.click(screen.getByRole('button', { name: /roll for first player/i }))
  expect(scrollTo).toHaveBeenCalledWith(0, 0)
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /start game/i })).not.toBeInTheDocument()
  await act(() => vi.advanceTimersByTimeAsync(FULL_REVEAL))
  expect(screen.getByLabelText('Player 1 roll')).toHaveTextContent('3')
  expect(screen.getByLabelText('Player 3 roll')).toHaveTextContent('19')
  expect(screen.getByText("Player 3 goes first")).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /pass turn/i })).not.toBeInTheDocument()
  const start = screen.getByRole('button', { name: 'Start game, Player 3 goes first' })
  expect(start.querySelector('svg')).toBeInTheDocument()
  expect(start.textContent).toBe('')
  await user.click(start)

  expect(document.documentElement).toHaveClass('input-locked')
  expect(document.querySelector('meta[name="viewport"]')?.getAttribute('content')).toContain('user-scalable=no')
  for (const event of [
    new Event('gesturestart', { bubbles: true, cancelable: true }),
    new Event('touchmove', { bubbles: true, cancelable: true }),
    new MouseEvent('dblclick', { bubbles: true, cancelable: true }),
    new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true }),
  ]) {
    document.body.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  }

  const first = screen.getByRole('article', { name: 'Player 1' })
  const third = screen.getByRole('article', { name: 'Player 3' })
  expect(within(first).getByLabelText('Player 1 life total')).toHaveTextContent('40')
  expect(third).toHaveAttribute('aria-current', 'true')
  await user.click(within(first).getByRole('button', { name: /decrease player 1 life/i }))
  expect(within(first).getByLabelText('Player 1 life total')).toHaveTextContent('39')
  expect(within(third).getByLabelText('Player 3 life total')).toHaveTextContent('40')
  await user.click(within(first).getByRole('button', { name: /increase player 1 life/i }))
  expect(within(first).getByLabelText('Player 1 life total')).toHaveTextContent('40')

  expect(screen.getByText('Round 1')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Pass turn to Player 4' }))
  expect(screen.getByText("Player 4's turn")).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /pass turn/i }))
  expect(screen.getByText("Player 1's turn")).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /pass turn/i }))
  expect(screen.getByText('Round 1')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /pass turn/i }))
  expect(screen.getByText("Player 3's turn")).toBeInTheDocument()
  expect(screen.getByText('Round 2')).toBeInTheDocument()
})

it('requires valid setup transitions and a starting player', () => {
  const initial: GameState = { ...newGame(), phase: 'bracket' }
  expect(gameReducer(initial, { type: 'confirm-rule-zero' })).toEqual(initial)
  expect(gameReducer(initial, { type: 'start-game' })).toEqual(initial)
  for (const bracket of [0, 6, 2.5]) expect(gameReducer(initial, { type: 'confirm-bracket', bracket })).toEqual(initial)
  const ruleZero = gameReducer(initial, { type: 'confirm-bracket', bracket: 3 })
  expect(ruleZero.bracket).toBe(3)
  const roll = gameReducer(ruleZero, { type: 'confirm-rule-zero' })
  expect(gameReducer(roll, { type: 'start-game' })).toEqual(roll)
  for (const rolls of [[20, 20, 1, 2], [1, 2, 3], [0, 4, 5, 6], [21, 4, 5, 6]]) {
    expect(gameReducer(roll, { type: 'roll', rolls })).toEqual(roll)
  }
  const rolled = gameReducer(roll, { type: 'roll', rolls: [4, 4, 12, 9] })
  expect(rolled.activePlayer).toBe(2)
  expect(gameReducer(rolled, { type: 'roll', rolls: [20, 1, 2, 3] })).toEqual(rolled)
  expect(gameReducer(rolled, { type: 'start-game' })).toMatchObject({ phase: 'game', startingPlayer: 2 })
})

it('rerolls d20s until the highest result is unique', () => {
  const results = [0.95, 0.95, 0.1, 0.2, 0.95, 0.5, 0.1, 0.2]
  const rolls = rollD20s(4, () => results.shift()!)
  expect(rolls).toEqual([20, 11, 3, 5])
})

it('allows life totals below zero without changing other players', () => {
  const initial = newGame()
  const playing = { ...initial, phase: 'game' as const, activePlayer: 0 }
  const result = gameReducer(playing, { type: 'adjust-life', player: 0, amount: -41 })
  expect(result.players.map((player) => player.life)).toEqual([-1, 40, 40, 40])
})

it('automatically passes on lethal life loss and undo restores the turn, round and merged change', () => {
  const at = '2026-12-31T12:00:00.000Z'
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 3, startingPlayer: 0, round: 2 }
  state.players[0].life = 0
  state = gameReducer(state, { type: 'adjust-life', player: 3, amount: -39, at })
  state = gameReducer(state, { type: 'adjust-life', player: 3, amount: -1, at })
  expect(state).toMatchObject({ activePlayer: 1, round: 3 })
  expect(state.log).toHaveLength(1)
  saveGame(state)
  state = loadSavedGame()!
  state = gameReducer(state, { type: 'undo' })
  expect(state).toMatchObject({ activePlayer: 3, round: 2 })
  expect(state.players[3].life).toBe(40)
})

it.each([
  ['combat', 40],
  ['nonCombat', 40],
  ['commander', 21],
  ['poison', 10],
] as const)('passes after closing lethal %s damage, but not while it can be corrected', (kind, amount) => {
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 3, startingPlayer: 0, round: 2 }
  state.players[0].life = 0
  state = gameReducer(state, { type: 'open-damage', source: 3 })
  state = gameReducer(state, { type: 'adjust-damage', player: 3, kind, amount })
  expect(elimination(state, 3)).not.toBeNull()
  expect(state).toMatchObject({ activePlayer: 3, round: 2 })
  state = gameReducer(state, { type: 'adjust-damage', player: 3, kind, amount: -1 })
  expect(elimination(state, 3)).toBeNull()
  state = gameReducer(state, { type: 'close-damage' })
  expect(state).toMatchObject({ activePlayer: 3, round: 2 })
  state = gameReducer(state, { type: 'open-damage', source: 3 })
  state = gameReducer(state, { type: 'adjust-damage', player: 3, kind, amount: 1 })
  state = gameReducer(state, { type: 'close-damage' })
  expect(state).toMatchObject({ activePlayer: 1, round: 3 })
  saveGame(state)
  state = loadSavedGame()!
  state = gameReducer(state, { type: 'undo' })
  expect(state).toMatchObject({ activePlayer: 3, round: 2 })
  expect(elimination(state, 3)).toBeNull()
})

it('does not pass when the last remaining player is eliminated', () => {
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 3, startingPlayer: 0, round: 2 }
  state.players.slice(0, 3).forEach((player) => { player.life = 0 })
  state = gameReducer(state, { type: 'adjust-life', player: 3, amount: -40 })
  expect(state).toMatchObject({ activePlayer: 3, round: 2 })
  expect(gameReducer(state, { type: 'pass-turn' })).toBe(state)
  state = gameReducer(state, { type: 'undo' })
  expect(state.players[3].life).toBe(40)
  state = gameReducer(state, { type: 'open-damage', source: 3 })
  state = gameReducer(state, { type: 'adjust-damage', player: 3, kind: 'poison', amount: 10 })
  state = gameReducer(state, { type: 'close-damage' })
  expect(state).toMatchObject({ activePlayer: 3, round: 2 })
  state = gameReducer(state, { type: 'undo' })
  expect(elimination(state, 3)).toBeNull()
})

it('keeps an automatic pass as a boundary between life changes', () => {
  const at = '2026-12-31T12:00:00.000Z'
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  state = gameReducer(state, { type: 'adjust-life', player: 2, amount: -1, at })
  state = gameReducer(state, { type: 'adjust-life', player: 0, amount: -40, at })
  state = gameReducer(state, { type: 'adjust-life', player: 2, amount: -1, at })
  expect(state.log).toHaveLength(3)
  state = gameReducer(state, { type: 'undo' })
  state = gameReducer(state, { type: 'undo' })
  expect(state.activePlayer).toBe(0)
  expect(state.players[2].life).toBe(39)
})

it('restores a lethal off-turn damage session after reload and undoes its automatic pass', () => {
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 1, startingPlayer: 0 }
  state = gameReducer(state, { type: 'open-damage', source: 0 })
  state = gameReducer(state, { type: 'adjust-damage', player: 1, kind: 'poison', amount: 10 })
  state = gameReducer(state, { type: 'adjust-damage', player: 2, kind: 'nonCombat', amount: 2 })
  saveGame(state)
  state = loadSavedGame()!
  expect(state.activePlayer).toBe(1)
  state = gameReducer(state, { type: 'close-damage' })
  expect(state.activePlayer).toBe(2)
  state = gameReducer(state, { type: 'undo' })
  expect(state.activePlayer).toBe(2)
  state = gameReducer(state, { type: 'undo' })
  expect(state.activePlayer).toBe(1)
  expect(elimination(state, 1)).toBeNull()
})

it('shows the automatic pass and restores the turn with undo', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const game: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  game.players[0].life = 1
  saveGame(game)
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Decrease Player 1 life' }))
  expect(screen.getByText("Player 2's turn")).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Undo Player 1 took 1 damage' }))
  expect(screen.getByText("Player 1's turn")).toBeInTheDocument()
  expect(screen.getByLabelText('Player 1 life total')).toHaveTextContent('1')
})

it('merges taps on a player less than 2 seconds apart into one life change', () => {
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 31, 12) + ms).toISOString()
  state = gameReducer(state, { type: 'adjust-life', player: 2, amount: -10, at: at(0) })
  state = gameReducer(state, { type: 'adjust-life', player: 1, amount: 3, at: at(500) })
  state = gameReducer(state, { type: 'adjust-life', player: 2, amount: 1, at: at(1900) })
  state = gameReducer(state, { type: 'adjust-life', player: 2, amount: 1, at: at(3800) })
  state = gameReducer(state, { type: 'adjust-life', player: 1, amount: -3, at: at(3900) })
  state = gameReducer(state, { type: 'adjust-life', player: 2, amount: -1, at: at(5800) })
  state = gameReducer(state, { type: 'pass-turn', at: at(6000) })
  state = gameReducer(state, { type: 'adjust-life', player: 2, amount: -2, at: at(6100) })

  expect(state.log).toEqual([
    { type: 'life', round: 1, turnPlayer: 0, player: 1, amount: 3, lifeBefore: 40, lifeAfter: 43, at: at(500) },
    { type: 'life', round: 1, turnPlayer: 0, player: 2, amount: -8, lifeBefore: 40, lifeAfter: 32, at: at(3800) },
    { type: 'life', round: 1, turnPlayer: 0, player: 1, amount: -3, lifeBefore: 43, lifeAfter: 40, at: at(3900) },
    { type: 'life', round: 1, turnPlayer: 0, player: 2, amount: -1, lifeBefore: 32, lifeAfter: 31, at: at(5800) },
    { type: 'pass', round: 1, from: 0, to: 1, at: at(6000) },
    { type: 'life', round: 1, turnPlayer: 1, player: 2, amount: -2, lifeBefore: 31, lifeAfter: 29, at: at(6100) },
  ])
  expect(JSON.parse(JSON.stringify(state.log))).toEqual(state.log)
})

it('undoes the last life change or turn pass, one action at a time', () => {
  const at = '2026-12-31T12:00:00.000Z'
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 3, startingPlayer: 0, round: 1 }
  expect(gameReducer(state, { type: 'undo' })).toEqual(state)
  state = gameReducer(state, { type: 'adjust-life', player: 0, amount: -7, at })
  state = gameReducer(state, { type: 'pass-turn', at })
  expect(state).toMatchObject({ activePlayer: 0, round: 2 })
  state = gameReducer(state, { type: 'adjust-life', player: 0, amount: 4, at })
  state = gameReducer(state, { type: 'adjust-life', player: 1, amount: -2, at })

  state = gameReducer(state, { type: 'undo' })
  expect(state.players.map((player) => player.life)).toEqual([37, 40, 40, 40])
  state = gameReducer(state, { type: 'undo' })
  expect(state.players[0].life).toBe(33)
  state = gameReducer(state, { type: 'undo' })
  expect(state).toMatchObject({ activePlayer: 3, round: 1 })
  state = gameReducer(state, { type: 'undo' })
  expect(state.players[0].life).toBe(40)
  expect(state.log).toEqual([])
})

it('shows the running change and undoes it from next to the pass button', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  render(<App />)
  await startGame(user)
  const undo = screen.getByRole('button', { name: 'Undo' })
  expect(undo).toBeDisabled()
  const decrease = screen.getByRole('button', { name: 'Decrease Player 2 life' })
  for (let i = 0; i < 3; i++) await user.click(decrease)
  await user.click(screen.getByRole('button', { name: 'Increase Player 2 life' }))
  expect(screen.getByLabelText('Player 2 life change')).toHaveTextContent('−2')
  await act(() => vi.advanceTimersByTimeAsync(2100))
  expect(screen.queryByLabelText('Player 2 life change')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Pass turn to Player 4' }))
  await user.click(screen.getByRole('button', { name: "Undo pass, back to Player 3's turn" }))
  expect(screen.getByText("Player 3's turn")).toBeInTheDocument()
  // A toast in the middle of the screen says what was undone, and replaces the previous one.
  expect(screen.getByText('Player 3 undid passing the turn to Player 4')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Undo Player 2 took 2 damage' }))
  expect(screen.getByLabelText('Player 2 life total')).toHaveTextContent('40')
  expect(screen.getByText('Player 2 undid 2 life loss')).toBeInTheDocument()
  expect(screen.queryByText(/undid passing the turn/)).not.toBeInTheDocument()
  await act(() => vi.advanceTimersByTimeAsync(2600))
  expect(screen.queryByText('Player 2 undid 2 life loss')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()

  await user.click(screen.getByRole('button', { name: 'Game menu' }))
  expect(screen.getByRole('menuitem', { name: 'End game' })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Game menu' })).toHaveFocus()
})

it('tracks damage per source and type, with lethal commander damage, poison and life', () => {
  const at = '2026-12-31T12:00:00.000Z'
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  const deal = (player: number, kind: 'commander' | 'combat' | 'nonCombat' | 'poison', amount: number) => {
    state = gameReducer(state, { type: 'adjust-damage', player, kind, amount })
  }
  state = gameReducer(state, { type: 'open-damage', source: 0 })
  expect(gameReducer(state, { type: 'pass-turn', at })).toBe(state)
  deal(1, 'commander', 15)
  deal(1, 'combat', 4)
  deal(2, 'poison', 3)
  deal(2, 'nonCombat', 2)
  deal(2, 'nonCombat', -5)
  deal(0, 'nonCombat', 1)
  expect(state.players.map((player) => player.life)).toEqual([39, 21, 40, 40])
  state = gameReducer(state, { type: 'close-damage', at })
  expect(state.damage).toBeNull()
  expect(state.log).toEqual([
    { type: 'damage', round: 1, turnPlayer: 0, source: 0, player: 0, commander: null, dealt: { commander: 0, combat: 0, nonCombat: 1, poison: 0 }, lifeBefore: 40, lifeAfter: 39, at },
    { type: 'damage', round: 1, turnPlayer: 0, source: 0, player: 1, commander: null, dealt: { commander: 15, combat: 4, nonCombat: 0, poison: 0 }, lifeBefore: 40, lifeAfter: 21, at },
    { type: 'damage', round: 1, turnPlayer: 0, source: 0, player: 2, commander: null, dealt: { commander: 0, combat: 0, nonCombat: 0, poison: 3 }, lifeBefore: 40, lifeAfter: 40, at },
  ])

  // A new opening can't take back logged damage; commander damage adds up per source.
  state = gameReducer(state, { type: 'open-damage', source: 0 })
  deal(1, 'commander', -2)
  expect(state.players[1].life).toBe(21)
  deal(1, 'commander', 6)
  expect(elimination(state, 1)).toBe('commander')
  deal(2, 'poison', 7)
  expect(elimination(state, 2)).toBe('poison')
  state = gameReducer(state, { type: 'close-damage', at })
  state = gameReducer(state, { type: 'open-damage', source: 3 })
  // Off turn there is no combat: commander and combat damage are rejected.
  const offTurn = state
  deal(0, 'commander', 1)
  deal(0, 'combat', 1)
  expect(state).toBe(offTurn)
  deal(0, 'nonCombat', 1)
  state = gameReducer(state, { type: 'close-damage', at })
  expect(gameReducer(state, { type: 'open-damage', source: 1 })).toBe(state)
  const withOut = gameReducer(state, { type: 'open-damage', source: 0 })
  expect(withOut.damage?.out).toEqual([false, true, true, false])
  expect(gameReducer(withOut, { type: 'adjust-damage', player: 1, kind: 'combat', amount: 1 })).toBe(withOut)

  // Eliminated players are skipped when passing; passing over the starting seat starts a new round.
  expect(nextTurn(state, 0).next).toBe(3)
  state = gameReducer(state, { type: 'pass-turn', at })
  expect(state).toMatchObject({ activePlayer: 3, round: 1 })
  state = gameReducer(state, { type: 'pass-turn', at })
  expect(state).toMatchObject({ activePlayer: 0, round: 2 })

  state = gameReducer(state, { type: 'undo' })
  state = gameReducer(state, { type: 'undo' })
  state = gameReducer(state, { type: 'undo' })
  expect(state.players[0].life).toBe(39)
  state = gameReducer(state, { type: 'undo' })
  expect(elimination(state, 2)).toBeNull()
  expect(elimination(state, 1)).toBe('commander')
  state = gameReducer(state, { type: 'undo' })
  expect(state.players[1].life).toBe(21)
  expect(elimination(state, 1)).toBeNull()

  state = gameReducer(state, { type: 'adjust-life', player: 3, amount: -40, at })
  expect(elimination(state, 3)).toBe('life')
})

it('opens the damage menu from a sword and logs it in the play by play', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  // Player 1 goes first, so their damage can be combat damage.
  vi.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValueOnce(0.2).mockReturnValueOnce(0.1).mockReturnValueOnce(0.3)
  render(<App />)
  await startGame(user)
  await user.click(screen.getByRole('button', { name: 'Deal damage from Player 1' }))
  expect(screen.getByText('Damage from Player 1')).toBeInTheDocument()
  expect(screen.getByText("Player 1's turn")).toBeInTheDocument()
  expect(within(screen.getByRole('article', { name: 'Player 1' })).getByRole('button', { name: 'Hit yourself?' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add combat damage to Player 1' })).not.toBeInTheDocument()
  const second = screen.getByRole('article', { name: 'Player 2' })
  expect([...second.querySelectorAll('.damage-tracker')].map((tracker) => tracker.classList[1]))
    .toEqual(['tracker-combat', 'tracker-nonCombat', 'tracker-commander', 'tracker-poison'])
  const carousel = second.querySelector<HTMLElement>('.damage-tracker-list')!
  await user.click(within(second).getByRole('button', { name: 'More damage types' }))
  expect(carousel.style.getPropertyValue('--offset')).toBe('2')
  expect(within(second).queryByRole('button', { name: 'More damage types' })).not.toBeInTheDocument()
  expect(within(second).getByLabelText('Player 2 life total')).toHaveTextContent('40')
  await user.click(within(second).getByRole('button', { name: 'Previous damage types' }))
  expect(carousel.style.getPropertyValue('--offset')).toBe('0')
  expect(screen.queryByRole('button', { name: /pass turn/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /deal damage/i })).not.toBeInTheDocument()
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Add combat damage to Player 2' }))
  await user.click(screen.getByRole('button', { name: 'Add commander damage to Player 2' }))
  expect(screen.getByLabelText('Player 2 combat damage')).toHaveTextContent('3')
  expect(screen.getByLabelText('Player 2 life total')).toHaveTextContent('36')
  await user.click(screen.getByRole('button', { name: 'Close damage from Player 1' }))

  expect(screen.getByLabelText('Player 2 life total')).toHaveTextContent('36')
  await user.click(screen.getByRole('button', { name: 'Deal damage from Player 1' }))
  expect(screen.getByLabelText('Player 2 combat damage')).toHaveTextContent('0')
  expect(screen.getByLabelText('Player 2 commander damage')).toHaveTextContent('1')
  await user.click(screen.getByRole('button', { name: 'Close damage from Player 1' }))
  expect(screen.getByRole('button', { name: 'Undo Player 1 dealt 1 commander damage and 3 combat damage to Player 2' })).toBeEnabled()

  // Off turn there is no combat, so only non-combat damage and poison can be dealt.
  await user.click(screen.getByRole('button', { name: 'Deal damage from Player 2' }))
  expect(screen.queryByRole('button', { name: 'Add commander damage to Player 1' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add combat damage to Player 1' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add non-combat damage to Player 1' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add poison to Player 1' })).toBeInTheDocument()
  const first = screen.getByRole('article', { name: 'Player 1' })
  expect([...first.querySelectorAll('.damage-tracker')].map((tracker) => tracker.classList[1]))
    .toEqual(['tracker-nonCombat', 'tracker-poison'])
  expect(within(first).queryByRole('button', { name: /damage types/i })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Close damage from Player 2' }))

  // An eliminated player only shows why they are out, and gets no trackers.
  const decrease = screen.getByRole('button', { name: 'Decrease Player 4 life' })
  await user.pointer({ keys: '[MouseLeft>]', target: decrease })
  await act(() => vi.advanceTimersByTimeAsync(2100))
  await user.pointer({ keys: '[/MouseLeft]', target: decrease })
  const fourth = screen.getByRole('article', { name: 'Player 4' })
  expect(within(fourth).getByText('Out')).toBeInTheDocument()
  expect(within(fourth).queryByRole('button')).not.toBeInTheDocument()
  expect(within(fourth).queryByLabelText('Player 4 life total')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Deal damage from Player 1' }))
  expect(within(fourth).queryByRole('button')).not.toBeInTheDocument()
  expect(within(fourth).getByText('Out')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Close damage from Player 1' }))
  await endGame(user)
  expect(screen.getByText('Player 1 dealt 1 commander damage and 3 combat damage to Player 2')).toBeInTheDocument()
  expect(screen.getByText('Took 4 combat')).toBeInTheDocument()
})

it('fills commander damage and poison meters proportionally, capped at lethal', () => {
  let game: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  game = gameReducer(game, { type: 'open-damage', source: 0 })
  const { container, rerender } = render(<DemoApp frame={{ game }} onCardReady={() => {}} />)
  const fill = (kind: string) => container.querySelector<HTMLElement>(`.player-2 .tracker-${kind}`)!.style.getPropertyValue('--fill')
  expect(container.querySelectorAll('.player-2 .tracker-meter-fill')).toHaveLength(2)
  expect(container.querySelector('.player-2 .tracker-combat .tracker-meter, .player-2 .tracker-nonCombat .tracker-meter')).not.toBeInTheDocument()
  expect([fill('commander'), fill('poison')]).toEqual(['0%', '0%'])

  game = gameReducer(game, { type: 'adjust-damage', player: 1, kind: 'commander', amount: 7 })
  game = gameReducer(game, { type: 'adjust-damage', player: 1, kind: 'poison', amount: 5 })
  rerender(<DemoApp frame={{ game }} onCardReady={() => {}} />)
  expect(parseFloat(fill('commander'))).toBeCloseTo(100 / 3)
  expect(fill('poison')).toBe('50%')

  game = gameReducer(game, { type: 'adjust-damage', player: 1, kind: 'commander', amount: 20 })
  game = gameReducer(game, { type: 'adjust-damage', player: 1, kind: 'poison', amount: 10 })
  rerender(<DemoApp frame={{ game }} onCardReady={() => {}} />)
  expect([fill('commander'), fill('poison')]).toEqual(['100%', '100%'])
  expect(container.querySelector('.player-2')).toHaveClass('eliminated')

  game = gameReducer(game, { type: 'adjust-damage', player: 1, kind: 'commander', amount: -10 })
  game = gameReducer(game, { type: 'adjust-damage', player: 1, kind: 'poison', amount: -10 })
  rerender(<DemoApp frame={{ game }} onCardReady={() => {}} />)
  expect(container.querySelector('.player-2')).not.toHaveClass('eliminated')
})

it('names the source, amounts and target in the toast when undoing damage', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  render(<App />)
  await startGame(user)
  await user.click(screen.getByRole('button', { name: 'Deal damage from Player 3' }))
  expect(screen.queryByRole('button', { name: 'Add non-combat damage to Player 3' })).not.toBeInTheDocument()
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Add poison to Player 1' }))
  await user.click(screen.getByRole('button', { name: 'Hit yourself?' }))
  await user.click(screen.getByRole('button', { name: 'Add non-combat damage to Player 3' }))
  await user.click(screen.getByRole('button', { name: 'Close damage from Player 3' }))
  await user.click(screen.getByRole('button', { name: 'Deal damage from Player 3' }))
  expect(screen.getByRole('button', { name: 'Hit yourself?' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add non-combat damage to Player 3' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Close damage from Player 3' }))
  await user.click(screen.getByRole('button', { name: 'Undo Player 3 dealt 1 non-combat damage to themselves' }))
  expect(screen.getByText('Player 3 undid 1 non-combat damage to themselves')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Undo Player 3 dealt 3 poison to Player 1' }))
  expect(screen.getByText('Player 3 undid 3 poison to Player 1')).toBeInTheDocument()
})

it('hides player and commander names and changes tile colors from the settings, remembering the names choice', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  const { unmount } = render(<App />)
  await startGame(user)
  const board = screen.getByRole('region', { name: 'Life totals' })
  const settings = screen.getByRole('button', { name: 'Settings' })
  await user.click(settings)
  expect(settings).toHaveAttribute('inert')
  expect(settings.closest('.side-stage')).toContainElement(screen.getByText('Round 1'))
  await user.click(screen.getByRole('switch', { name: /Player names/ }))
  await user.click(screen.getByRole('button', { name: 'Player 2' }))
  await user.click(screen.getByRole('button', { name: 'All colors' }))
  const swatch = within(screen.getByRole('group', { name: 'All colors' })).getAllByRole('button')[0]
  await user.click(swatch)
  expect(swatch).toHaveAttribute('aria-pressed', 'true')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument()
  expect(settings).not.toHaveAttribute('inert')
  expect(board).toHaveClass('hide-player-names')
  expect(board).not.toHaveClass('hide-commander-names')
  unmount()
  render(<App />)
  expect(screen.getByRole('region', { name: 'Life totals' })).toHaveClass('hide-player-names')
})

it('keeps a debug log of presses and actions, including what undo reverted, outside the game', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  render(<App />)
  await startGame(user)
  await user.click(screen.getByRole('button', { name: 'Decrease Player 1 life' }))
  await user.click(screen.getByRole('button', { name: /^Undo / }))

  const events = window.sleeveUpLog!.events()
  expect(events).toContainEqual(expect.objectContaining({ kind: 'click', label: 'Seat 1 name', state: expect.objectContaining({ phase: 'players' }) }))
  expect(events).toContainEqual(expect.objectContaining({ kind: 'action', action: { type: 'start-game' } }))
  expect(events.at(-2)).toMatchObject({ kind: 'click', label: 'Undo Player 1 took 1 damage' })
  expect(events.at(-1)).toMatchObject({ kind: 'action', action: { type: 'undo' }, reverted: 'Player 1 undid 1 life loss', state: { life: [39, 40, 40, 40] } })
  expect(JSON.parse(localStorage.getItem('sleeve-up:debug-log')!)).toHaveLength(events.length)

  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(screen.getByRole('button', { name: 'Copy debug log' }))
  expect(await screen.findByText('Debug log copied')).toBeInTheDocument()
  expect(JSON.parse(await navigator.clipboard.readText()).at(-1)).toMatchObject({ kind: 'click', label: 'Copy debug log' })
  await user.click(screen.getByRole('button', { name: 'Done' }))

  await endGame(user)
  expect(screen.getByRole('button', { name: 'Download debug log (JSON)' })).toBeInTheDocument()
  expect(window.sleeveUpLog!.events().at(-1)).toMatchObject({ action: { type: 'end-game' } })

  for (let i = 0; i < DEBUG_LOG_LIMIT + 5; i++) logDebugEvent({ kind: 'system', label: `event ${i}` })
  expect(loadDebugLog()).toHaveLength(DEBUG_LOG_LIMIT)
  expect(loadDebugLog().at(-1)?.label).toBe(`event ${DEBUG_LOG_LIMIT + 4}`)
})

it('can turn damage tracking off before the game, leaving only + and −', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  render(<App />)
  await startGame(user, { damageTracking: false })
  expect(screen.queryByRole('button', { name: /deal damage/i })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Decrease Player 1 life' })).toBeInTheDocument()

  const state: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0, damageTracking: false }
  expect(gameReducer(state, { type: 'open-damage', source: 0 })).toBe(state)
})

it('ends the game and shows the play by play', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  vi.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValueOnce(0.2).mockReturnValueOnce(0.1).mockReturnValueOnce(0.3)
  render(<App />)
  await startGame(user)
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: /decrease player 2 life/i }))
  await endGame(user)

  const playByPlay = screen.getByRole('region', { name: 'Play by play' })
  expect(screen.queryByText('Winner')).not.toBeInTheDocument()
  expect(within(playByPlay).getByText("Round 1 · Player 1's turn")).toBeInTheDocument()
  expect(within(playByPlay).getByText('Player 2 took 3 damage')).toBeInTheDocument()
  expect(within(playByPlay).getByText('40 → 37')).toBeInTheDocument()
  expect(document.documentElement).not.toHaveClass('input-locked')

  await user.click(screen.getByRole('button', { name: /new game/i }))
  expect(screen.getByRole('heading', { name: 'Choose your pod colors' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /continue/i }))
  expect(screen.getByRole('heading', { name: "Who's playing?" })).toBeInTheDocument()
  expect(screen.getByLabelText('Seat 1 name')).toHaveValue('')
})

it('starts a rematch with the same pod and settings, straight to the roll', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  vi.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValueOnce(0.2).mockReturnValueOnce(0.1).mockReturnValueOnce(0.3)
  render(<App />)
  await startGame(user)
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: /decrease player 2 life/i }))
  await endGame(user)

  await user.click(screen.getByRole('button', { name: /rematch/i }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Bracket 2')).toBeInTheDocument()
  await act(async () => vi.advanceTimersByTime(FULL_REVEAL))
  await user.click(screen.getByRole('button', { name: /start game/i }))
  expect(screen.getByLabelText('Player 2 life total')).toHaveTextContent('40')
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()

  const ended: GameState = { ...newGame(), phase: 'ended', bracket: 3, palette: 5, damageTracking: false, players: newGame().players.map((player) => ({ ...player, name: `P${player.id}`, life: 12, color: '#123456' })) }
  const rematch = gameReducer(ended, { type: 'rematch', rolls: [3, 20, 5, 7] })
  expect(rematch).toMatchObject({ phase: 'roll', bracket: 3, palette: 5, damageTracking: false, activePlayer: 1, log: [] })
  expect(rematch.players.map((player) => [player.name, player.life, player.color])).toEqual(ended.players.map((player) => [player.name, 40, '#123456']))
  expect(gameReducer({ ...ended, phase: 'game' }, { type: 'rematch', rolls: [3, 20, 5, 7] }).phase).toBe('game')
})

it('remembers the last pod: a one-tap restart, or commanders and colors prefilled for returning players', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const esika = toCommander(card('esika-khm', 'khm', '2021-02-05'))!
  const names = ['Sanne', 'Mark', 'Bo', 'Ray']
  const played: GameState = {
    ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0, bracket: 3, palette: 257, damageTracking: false,
    players: newGame().players.map((player) => ({ ...player, name: names[player.id], commanders: player.id === 1 ? [esika] : [], color: player.id === 1 ? '#123456' : null })),
  }
  saveLastPod(played)
  expect(loadLastPod()?.players[1]).toEqual({ name: 'Mark', commanders: [esika], color: '#123456' })

  render(<App />)
  await user.click(screen.getByRole('button', { name: /play with previous pod/i }))
  expect(screen.getByRole('heading', { name: 'Pick your bracket' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /bracket 3/i })).toBeChecked()
  await user.click(screen.getByRole('button', { name: /continue/i }))
  expect(screen.getByRole('switch', { name: /damage tracking/i })).not.toBeChecked()
  cleanup()
  localStorage.removeItem('sleeve-up:game')

  // Mark moved seats; Sanne's and Bo's seats are taken by new players.
  render(<App />)
  await enterNames(user, ['Alex', 'Bo', 'mark', 'Kim'])
  await user.click(screen.getByRole('button', { name: /continue/i }))
  expect(screen.queryByRole('img', { name: /esika/i })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Next: Bo' }))
  await user.click(screen.getByRole('button', { name: 'Next: mark' }))
  expect(screen.getByRole('img', { name: /esika/i })).toBeInTheDocument()
  cleanup()
})

it('resumes a game in progress after a reload, until it ends', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  vi.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValueOnce(0.2).mockReturnValueOnce(0.1).mockReturnValueOnce(0.3)
  render(<App />)
  await startGame(user)
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: /decrease player 2 life/i }))
  await user.click(screen.getByRole('button', { name: 'Pass turn to Player 2' }))
  cleanup()

  render(<App />)
  expect(screen.getByLabelText('Player 2 life total')).toHaveTextContent('37')
  expect(screen.getByText("Player 2's turn")).toBeInTheDocument()
  // Undo history survives too.
  await user.click(screen.getByRole('button', { name: "Undo pass, back to Player 1's turn" }))
  expect(screen.getByText("Player 1's turn")).toBeInTheDocument()
  await endGame(user)
  cleanup()

  render(<App />)
  expect(screen.getByRole('heading', { name: 'Choose your pod colors' })).toBeInTheDocument()
  cleanup()
})

it('discards saved games that the current version cannot resume', () => {
  const started: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0, bracket: 2 }
  saveGame(started)
  expect(loadSavedGame()).toEqual(started)
  const store = (value: unknown) => localStorage.setItem('sleeve-up:game', JSON.stringify(value))
  const incompatible = [
    started, // Saved before saves had a version.
    { version: SAVE_VERSION - 1, game: started },
    { version: SAVE_VERSION, game: { ...started, players: started.players.slice(1) } },
    { version: SAVE_VERSION, game: { ...started, palette: 9999 } },
    { version: SAVE_VERSION, game: { ...started, log: [{ type: 'scoop', round: 1, turnPlayer: 0, player: 1, at: '2027-01-01T00:00:00.000Z' }] } },
    { version: SAVE_VERSION, game: { ...started, log: [{ type: 'mana', at: '2027-01-01T00:00:00.000Z' }] } },
    { version: SAVE_VERSION, game: { ...started, players: started.players.map((player) => ({ ...player, commander: null, commanders: undefined })) } },
  ]
  for (const saved of incompatible) {
    store(saved)
    expect(loadSavedGame()).toBeNull()
    expect(localStorage.getItem('sleeve-up:game')).toBeNull()
  }
  localStorage.setItem('sleeve-up:game', '{not json')
  expect(loadSavedGame()).toBeNull()
})

it('remembers names per seat and offers previous names, except the defaults', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<App />)
  await enterNames(user, ['Ann', 'Bo', 'Player 3', 'Di'])
  await user.click(screen.getByRole('button', { name: /continue/i }))
  expect(screen.getByRole('article', { name: 'Ann', hidden: true })).toHaveTextContent('Ann')
  cleanup()

  render(<App />)
  await user.click(screen.getByRole('button', { name: /continue/i }))
  expect(screen.getByLabelText('Seat 1 name')).toHaveValue('Ann')
  expect(screen.getByLabelText('Seat 3 name')).toHaveValue('')
  const options = (seat: number) =>
    [...document.querySelectorAll(`#name-options-${seat} option`)].map((option) => option.getAttribute('value'))
  expect(options(2)).toEqual([])
  await user.clear(screen.getByLabelText('Seat 1 name'))
  expect(options(2)).toEqual(['Ann'])
  expect(options(0)).toEqual(['Ann'])
})

it('requires unique, non-empty names before the commander step', () => {
  const initial = newGame()
  for (const names of [['A', 'B', 'C'], ['A', 'B', 'C', ' '], ['A', 'B', 'c', 'C'], ['Mark', ' MARK ', 'Bo', 'Di'], ['Sanne de Vries', 'sanne  DE vries', 'Bo', 'Di']]) {
    expect(gameReducer(initial, { type: 'set-names', names })).toEqual(initial)
  }
  const named = gameReducer(initial, { type: 'set-names', names: [' Ann ', 'Bo', 'Cy', 'Sanne   de Vries'] })
  expect(named.phase).toBe('commanders')
  expect(named.players.map((player) => player.name)).toEqual(['Ann', 'Bo', 'Cy', 'Sanne de Vries'])
})

it('keeps one spelling per name in the history, ignoring case', () => {
  localStorage.setItem('sleeve-up:names', JSON.stringify({ names: ['Sanne', 'SANNE', 'Mark', 'PLAYER 2'], seats: [] }))
  expect(loadNameHistory().names).toEqual(['Sanne', 'Mark'])
  saveNameHistory(['mark', 'Bo', 'player 3', ' sanne '])
  expect(loadNameHistory()).toEqual({ names: ['mark', 'Bo', 'sanne'], seats: ['mark', 'Bo', '', 'sanne'] })
})

const card = (id: string, set: string, released: string, extra: object = {}) => ({
  id,
  oracle_id: 'oracle-esika',
  name: 'Esika, God of the Tree // The Prismatic Bridge',
  set,
  set_name: set === 'khm' ? 'Kaldheim' : 'Secret Lair Drop',
  collector_number: '168',
  released_at: released,
  color_identity: ['G'],
  card_faces: [
    { name: 'Esika, God of the Tree', image_uris: { normal: `${id}-front.jpg`, art_crop: `${id}-art.jpg` } },
    { name: 'The Prismatic Bridge', image_uris: { normal: `${id}-back.jpg`, art_crop: `${id}-back-art.jpg` } },
  ],
  ...extra,
})

it('keeps 2D commander cards zoomable and shows their other face when turned', async () => {
  const commander = toCommander(card('khm', 'khm', '2021-02-05'))!
  const game = newGame()
  game.players[0].commanders = [commander]
  saveGame({ ...game, phase: 'game', activePlayer: 0, startingPlayer: 0 })
  localStorage.setItem('sleeve-up:preferences', JSON.stringify({ use3D: false }))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<App />)
  const image = screen.getByRole('img', { name: "Player 1's commander: Esika, God of the Tree" })
  expect(image.querySelector('img')).toHaveAttribute('src', 'khm-front.jpg')
  await user.click(screen.getByRole('button', { name: "Show Player 1's commander, Esika, God of the Tree" }))
  await user.click(screen.getByRole('button', { name: 'Turn Esika, God of the Tree to its other face' }))
  expect(image.querySelector('img')).toHaveAttribute('src', 'khm-back.jpg')
})

it('picks a commander from Scryfall by its front face, with another version, and remembers it', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const fetchMock = vi.fn(async (url: string) => {
    const query = new URL(url).searchParams.get('q') ?? ''
    const data = query.startsWith('oracleid:')
      ? [card('sld', 'sld', '2023-01-01'), card('khm', 'khm', '2021-02-05')]
      : [card('khm', 'khm', '2021-02-05')]
    return new Response(JSON.stringify({ data }), { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  await enterNames(user, seatNames)
  await user.click(screen.getByRole('button', { name: /continue/i }))

  await user.type(screen.getByLabelText("Search Player 1's commander"), 'esika')
  await act(() => vi.advanceTimersByTimeAsync(300))
  await user.click(await screen.findByRole('button', { name: /^Esika, God of the Tree/ }))
  expect(screen.getByRole('img', { name: 'Esika, God of the Tree (Kaldheim)' })).toHaveAttribute('src', 'khm-front.jpg')
  await user.click(screen.getByRole('button', { name: 'Versions' }))
  const versions = await screen.findByRole('list', { name: 'Versions of Esika, God of the Tree' })
  await user.click(within(versions).getByRole('button', { name: /Secret Lair Drop/ }))
  expect(screen.getByRole('img', { name: 'Esika, God of the Tree (Secret Lair Drop)' })).toHaveAttribute('src', 'sld-front.jpg')

  await skipCommanders(user)
  expect(within(screen.getByRole('article', { name: 'Player 1', hidden: true })).getByText('Esika, God of the Tree')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: /bracket 2/i }))
  await user.click(screen.getByRole('button', { name: /continue/i }))
  await user.click(screen.getByRole('button', { name: /roll for first player/i }))
  // Without WebGL (as in jsdom) the card falls back to its flat image.
  const commanderCard = await screen.findByRole('img', { name: "Player 1's commander: Esika, God of the Tree" })
  expect(commanderCard.querySelector('img')).toHaveAttribute('src', 'sld-front.jpg')
  expect(screen.getByRole('img', { name: 'Player 2 has no commander' })).toBeInTheDocument()

  // In game the card peeks out of its corner (only for players with a commander) and enlarges on a tap.
  await act(() => vi.advanceTimersByTimeAsync(FULL_REVEAL))
  await user.click(screen.getByRole('button', { name: /^Start game/ }))
  expect(screen.getAllByRole('button', { name: /^Show .+'s commander/ })).toHaveLength(1)
  await user.click(await screen.findByRole('button', { name: "Show Player 1's commander, Esika, God of the Tree" }))
  const settings = document.querySelector('.settings-open')
  expect(settings).toHaveAttribute('inert')
  expect(await screen.findByRole('button', { name: "Close Player 1's commander, Esika, God of the Tree" })).toHaveFocus()
  // The corner card hides while its enlarged copy is shown.
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Show Player 1's commander/ })).not.toBeInTheDocument())
  const enlarged = screen.getByRole('img', { name: "Player 1's commander: Esika, God of the Tree" }).querySelector('img')
  expect(enlarged).toHaveAttribute('src', 'sld-front.jpg')
  // A double-faced card can be turned to its back face and back again.
  const flip = screen.getByRole('button', { name: 'Turn Esika, God of the Tree to its other face' })
  await user.click(flip)
  expect(flip).toHaveAttribute('aria-pressed', 'true')
  expect(enlarged).toHaveAttribute('src', 'sld-back.jpg')
  await user.click(flip)
  expect(enlarged).toHaveAttribute('src', 'sld-front.jpg')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('button', { name: /^Close Player 1's commander/ })).not.toBeInTheDocument()
  expect(settings).not.toHaveAttribute('inert')
  expect(screen.getByRole('button', { name: /^Show Player 1's commander/ })).toBeVisible()
  cleanup()
  // Leave the unfinished game behind, as if it was never played.
  localStorage.removeItem('sleeve-up:game')

  render(<App />)
  await enterNames(user, seatNames)
  await user.click(screen.getByRole('button', { name: /continue/i }))
  const recent = screen.getByRole('list', { name: 'Recently used commanders' })
  await user.click(within(recent).getByRole('button', { name: /Esika, God of the Tree/ }))
  expect(screen.getByRole('img', { name: 'Esika, God of the Tree (Secret Lair Drop)' })).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('changes a commander and tile color during the game, suggesting colors from the color identity', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [card('khm', 'khm', '2021-02-05')] }), { status: 200 })))
  render(<App />)
  await startGame(user)
  await user.click(screen.getByRole('button', { name: 'Game menu' }))
  await user.click(screen.getByRole('menuitem', { name: 'Change commander' }))
  const dialog = screen.getByRole('dialog', { name: 'Change commander' })
  // Searching needs typing, which the in-game input lock would block.
  expect(document.documentElement).not.toHaveClass('input-locked')
  expect(within(dialog).getByRole('button', { name: 'Player 3' })).toHaveAttribute('aria-pressed', 'true')
  await user.click(within(dialog).getByRole('button', { name: 'Player 2' }))
  await user.type(within(dialog).getByLabelText("Search Player 2's commander"), 'esika')
  await act(() => vi.advanceTimersByTimeAsync(300))
  await user.click(await within(dialog).findByRole('button', { name: /^Esika, God of the Tree/ }))
  const colors = within(dialog).getByRole('group', { name: "Player 2's tile color" })
  expect(within(colors).getByRole('button', { name: 'Pod color' })).toHaveAttribute('aria-pressed', 'true')
  await user.click(within(colors).getByRole('button', { name: 'Green: Diamine Green' }))
  await user.click(within(dialog).getByRole('button', { name: 'Save' }))

  expect(screen.queryByRole('dialog', { name: 'Change commander' })).not.toBeInTheDocument()
  expect(document.documentElement).toHaveClass('input-locked')
  expect(screen.getByRole('button', { name: "Show Player 2's commander, Esika, God of the Tree" })).toBeInTheDocument()
  expect(document.querySelector<HTMLElement>('.game-root')?.style.getPropertyValue('--seat-2')).toBe('#1a7444')
  expect(loadSavedGame()?.players[1]).toMatchObject({ color: '#1a7444', commanders: [{ name: 'Esika, God of the Tree', colorIdentity: ['G'] }] })
  // Nothing changed for the player whose menu was used, and the change is not an undoable game action.
  expect(loadSavedGame()?.players[2]).toMatchObject({ color: null, commanders: [] })
  expect(screen.getByRole('button', { name: /^Undo/ })).toBeDisabled()
})

it('only changes commanders in game outside the damage menu, and only accepts hex tile colors', () => {
  const esika = toCommander(card('khm', 'khm', '2021-02-05'))!
  const game: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  expect(gameReducer(game, { type: 'change-commanders', player: 1, commanders: [esika] }).players[1].commanders).toEqual([esika])
  const damaging = gameReducer(game, { type: 'open-damage', source: 0 })
  expect(gameReducer(damaging, { type: 'change-commanders', player: 1, commanders: [esika] })).toBe(damaging)
  expect(gameReducer(newGame(), { type: 'change-commanders', player: 1, commanders: [esika] }).players[1].commanders).toEqual([])
  expect(gameReducer(game, { type: 'set-player-color', player: 1, color: 'red' })).toBe(game)
  const colored = gameReducer(game, { type: 'set-player-color', player: 1, color: '#1a7444' })
  expect(paletteStyle(colored.palette, colored.players.map((player) => player.color))).toMatchObject({ '--seat-1': '#e31f26', '--seat-2': '#1a7444' })
})

it('keeps seat styling independent of light or dark foreground selection', () => {
  expect(paletteStyle(257, ['#ffffff', '#000000', '#ffff00', '#000080'])).toEqual({
    '--seat-1': '#ffffff',
    '--seat-2': '#000000',
    '--seat-3': '#ffff00',
    '--seat-4': '#000080',
  })
})

it('picks vivid, distinct prominent colors from art over dark and muddy tones', () => {
  const pixels = (color: number[], count: number) => Array.from({ length: count }, () => [...color, 255]).flat()
  const art = new Uint8ClampedArray([
    ...pixels([20, 20, 20], 500),
    ...pixels([30, 90, 200], 300),
    ...pixels([32, 92, 198], 100),
    ...pixels([220, 40, 30], 200),
  ])
  expect(prominentColors(art, 2)).toEqual(['#1e5ac8', '#dc281e'])
})

it('changes life by 1 on a tap and by 10 per half second while held', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  render(<App />)
  await startGame(user)
  const total = screen.getByLabelText('Player 2 life total')
  const decrease = screen.getByRole('button', { name: 'Decrease Player 2 life' })

  await user.click(decrease)
  expect(total).toHaveTextContent('39')
  await user.pointer({ keys: '[MouseLeft>]', target: decrease })
  await act(() => vi.advanceTimersByTimeAsync(300))
  expect(total).toHaveTextContent('39')
  await act(() => vi.advanceTimersByTimeAsync(300))
  expect(total).toHaveTextContent('29')
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(total).toHaveTextContent('19')
  await user.pointer({ keys: '[/MouseLeft]', target: decrease })
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(total).toHaveTextContent('19')

  await endGame(user)
  expect(screen.getByText('Player 2 took 21 damage')).toBeInTheDocument()
})

const scryfallCard = (name: string, typeLine: string, oracleText: string) => ({
  id: `${name}-id`,
  oracle_id: `${name}-oracle`,
  name,
  type_line: typeLine,
  oracle_text: oracleText,
  set: 'cmr',
  set_name: 'Commander Legends',
  collector_number: '1',
  released_at: '2020-11-20',
  image_uris: { normal: `${name}.jpg`, art_crop: `${name}-art.jpg` },
})
const tymna = scryfallCard('Tymna the Weaver', 'Legendary Creature — Human Cleric', 'Lifelink\nPartner (You can have two commanders if both have partner.)')
const kraum = scryfallCard("Kraum, Ludevic's Opus", 'Legendary Creature — Zombie Horror', 'Flying, haste\nPartner (You can have two commanders if both have partner.)')
const abdel = scryfallCard('Abdel Adrian, Gorion\'s Ward', 'Legendary Creature — Human Warrior', 'Choose a Background (You can have a Background as a second commander.)')
const noble = scryfallCard('Noble Heritage', 'Legendary Enchantment — Background', 'Commander creatures you own have "…"')

it('preserves the selected palette when a game resumes', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  render(<App />)
  await user.click(screen.getByRole('radio', { name: 'Combination 281' }))
  await startGame(user)
  expect(loadSavedGame()?.palette).toBe(281)
  cleanup()
  render(<App />)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('main').closest('.game-root')).toHaveStyle('--seat-1: #ffefae')
})

it('shows only the relevant commander and excludes Backgrounds from the board label', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const [t, k, a, n] = [tymna, kraum, abdel, noble].map((card) => toCommander(card)!)
  const state: GameState = {
    ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0,
    players: newGame().players.map((player) => ({ ...player, commanders: player.id === 0 ? [k, t] : player.id === 1 ? [n, a] : [] })),
  }
  saveGame(state)
  render(<App />)
  expect(within(screen.getByRole('article', { name: 'Player 1' })).getByText(k.name)).toBeInTheDocument()
  const second = screen.getByRole('article', { name: 'Player 2' })
  expect(within(second).getByText(a.name)).toBeInTheDocument()
  expect(within(second).queryByText(n.name)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Deal damage from Player 1' }))
  expect(within(second).getByLabelText('Player 2 commander damage')).toHaveTextContent('0')
  expect(document.querySelector('.tracker-name')).not.toBeInTheDocument()
})

it('reports elimination causes and the sole winner, respecting undo and each damage type', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  state = gameReducer(state, { type: 'adjust-life', player: 1, amount: -40 })
  state = gameReducer(state, { type: 'pass-turn' })
  state = gameReducer(state, { type: 'open-damage', source: 2 })
  state = gameReducer(state, { type: 'adjust-damage', player: 2, kind: 'poison', amount: 10 })
  state = gameReducer(state, { type: 'close-damage' })
  expect(eliminationDetails(state)[2]).toEqual({ round: 1, cause: 'damage', source: 2 })
  state = gameReducer(state, { type: 'undo' })
  expect(eliminationDetails(state)[2]).toBeNull()
  state = gameReducer(state, { type: 'open-damage', source: 2 })
  state = gameReducer(state, { type: 'adjust-damage', player: 2, kind: 'poison', amount: 10 })
  state = gameReducer(state, { type: 'close-damage' })
  state = gameReducer(state, { type: 'open-damage', source: 3 })
  state = gameReducer(state, { type: 'adjust-damage', player: 3, kind: 'commander', amount: 21 })
  state = gameReducer(state, { type: 'close-damage' })
  saveGame(state)
  render(<App />)
  await endGame(user)
  const totals = screen.getByRole('region', { name: 'Final life totals' })
  expect(within(totals).getByText('Winner').closest('li')).toHaveTextContent('Player 1')
  expect(within(totals).getByText('Round 1 · Cause unknown').closest('li')).toHaveClass('lost')
  expect(within(totals).getAllByText('Round 1 · Eliminated themselves')).toHaveLength(2)
})

it('attributes lethal damage to its source, not the active player', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 1, startingPlayer: 0 }
  state = gameReducer(state, { type: 'open-damage', source: 0 })
  expect(gameReducer(state, { type: 'scoop' })).toBe(state)
  state = gameReducer(state, { type: 'adjust-damage', player: 2, kind: 'poison', amount: 6 })
  state = gameReducer(state, { type: 'close-damage' })
  state = gameReducer(state, { type: 'open-damage', source: 3 })
  state = gameReducer(state, { type: 'adjust-damage', player: 2, kind: 'poison', amount: 4 })
  state = gameReducer(state, { type: 'close-damage' })
  expect(eliminationDetails(state)[2]).toEqual({ round: 1, cause: 'damage', source: 3 })
  state = gameReducer(state, { type: 'undo' })
  expect(eliminationDetails(state)[2]).toBeNull()
  state = gameReducer(state, { type: 'open-damage', source: 0 })
  state = gameReducer(state, { type: 'adjust-damage', player: 2, kind: 'poison', amount: 4 })
  state = gameReducer(state, { type: 'close-damage' })
  expect(eliminationDetails(state)[2]).toEqual({ round: 1, cause: 'damage', source: 0 })
  saveGame(state)
  render(<App />)
  await endGame(user)
  expect(within(screen.getByRole('region', { name: 'Final life totals' })).getByText('Round 1 · Eliminated by Player 1')).toBeInTheDocument()
})

it('lets the active player scoop, resume the game, and undo the scoop', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  render(<App />)
  await startGame(user)
  await user.click(screen.getByRole('button', { name: 'Game menu' }))
  await user.click(screen.getByRole('menuitem', { name: 'Scoop Player 3' }))
  expect(screen.getByText('Out · scooped')).toBeInTheDocument()
  expect(screen.getByText("Player 4's turn")).toBeInTheDocument()
  expect(loadSavedGame()?.log.at(-1)).toMatchObject({ type: 'scoop', player: 2 })
  cleanup()
  render(<App />)
  expect(screen.getByText('Out · scooped')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Undo Player 3 scooping' }))
  expect(screen.getByText('Player 3 undid scooping')).toBeInTheDocument()
  expect(screen.getByText("Player 3's turn")).toBeInTheDocument()
  expect(screen.getByLabelText('Player 3 life total')).toHaveTextContent('40')
  await user.click(screen.getByRole('button', { name: 'Game menu' }))
  await user.click(screen.getByRole('menuitem', { name: 'Scoop Player 3' }))
  await endGame(user)
  expect(screen.getByText('Round 1 · Scooped')).toBeInTheDocument()
  expect(screen.getByText('Player 3 scooped')).toBeInTheDocument()
})

it('restores the turn and round when undoing a scoop and handles the final player', () => {
  let state: GameState = { ...newGame(), phase: 'game', activePlayer: 3, startingPlayer: 0, round: 2 }
  state = gameReducer(state, { type: 'scoop' })
  expect(state).toMatchObject({ activePlayer: 0, round: 3 })
  expect(elimination(state, 3)).toBe('scoop')
  state = gameReducer(state, { type: 'undo' })
  expect(state).toMatchObject({ activePlayer: 3, round: 2 })
  expect(elimination(state, 3)).toBeNull()
  state = { ...state, players: state.players.map((player) => player.id === 3 ? player : { ...player, life: 0 }) }
  state = gameReducer(state, { type: 'scoop' })
  expect(state).toMatchObject({ activePlayer: 3, round: 2 })
  expect(gameReducer(state, { type: 'scoop' })).toBe(state)
  expect(gameReducer(state, { type: 'pass-turn' })).toBe(state)
  expect(gameReducer(state, { type: 'adjust-life', player: 3, amount: 1 })).toBe(state)
  expect(gameReducer(state, { type: 'undo' }).activePlayer).toBe(3)
})

it('reads pairing abilities from the rules text and type line', () => {
  const pir = scryfallCard("Pir, Imaginative Rascal", 'Legendary Creature — Human', 'Partner with Toothy, Imaginary Friend (When this creature enters, …)\nIf one or more counters …')
  const will = scryfallCard('Will, the Wise', 'Legendary Creature — Human', 'Partner—Friends forever (You can have two commanders if both have this ability.)')
  expect(pairingsOf(pir)).toEqual([{ kind: 'partner-with', name: 'Toothy, Imaginary Friend' }])
  expect(pairingsOf(will)).toEqual([{ kind: 'partner-group', group: 'Friends forever' }])
  expect(pairingsOf(noble)).toEqual([{ kind: 'background' }])
  const [t, k, a, n, w] = [tymna, kraum, abdel, noble, will].map((found) => toCommander(found)!)
  expect(canPair(t, k)).toBe(true)
  expect(canPair(t, t)).toBe(false)
  expect(canPair(a, n) && canPair(n, a)).toBe(true)
  expect(canPair(t, n) || canPair(t, w) || canPair(a, k)).toBe(false)
})

it('keeps a commander turned to its back face until it is turned back or replaced', () => {
  const [t, k] = [tymna, kraum].map((found) => toCommander(found)!)
  let state: GameState = { ...newGame(), phase: 'commanders' }
  state = gameReducer(state, { type: 'set-commanders', commanders: [[t, k], [], [], []] })
  state = { ...state, phase: 'game', activePlayer: 0, startingPlayer: 0 }
  expect(gameReducer(state, { type: 'flip-commander', player: 1, commander: t.id })).toBe(state)
  state = gameReducer(state, { type: 'flip-commander', player: 0, commander: k.id })
  expect(state.players[0].flipped).toEqual([k.id])
  state = gameReducer(state, { type: 'swap-commanders', player: 0 })
  expect(state.players[0].flipped).toEqual([k.id])
  expect(gameReducer(state, { type: 'flip-commander', player: 0, commander: k.id }).players[0].flipped).toEqual([])
  state = gameReducer(state, { type: 'change-commanders', player: 0, commanders: [t] })
  expect(state.players[0].flipped).toEqual([])
})

it('deals commander damage from the front commander, counted per partner; a background deals none', () => {
  const [t, k, a, n] = [tymna, kraum, abdel, noble].map((found) => toCommander(found)!)
  let state: GameState = { ...newGame(), phase: 'commanders' }
  state = gameReducer(state, { type: 'set-commanders', commanders: [[t, k], [n, a], [], []] })
  state = { ...state, phase: 'game', activePlayer: 0, startingPlayer: 0 }
  expect(gameReducer(state, { type: 'swap-commanders', player: 2 })).toBe(state)

  state = gameReducer(state, { type: 'open-damage', source: 0 })
  expect(gameReducer(state, { type: 'swap-commanders', player: 0 })).toBe(state)
  state = gameReducer(state, { type: 'adjust-damage', player: 2, kind: 'commander', amount: 15 })
  state = gameReducer(state, { type: 'close-damage' })
  state = gameReducer(state, { type: 'swap-commanders', player: 0 })
  expect(state.players[0].commanders.map((commander) => commander.name)).toEqual([k.name, t.name])
  state = gameReducer(state, { type: 'open-damage', source: 0 })
  state = gameReducer(state, { type: 'adjust-damage', player: 2, kind: 'commander', amount: 15 })
  state = gameReducer(state, { type: 'close-damage' })
  // 30 in total, but 15 from each partner: not lethal.
  expect(damageTaken(state, 2).commander).toEqual({ [commanderKey(0, t.oracleId)]: 15, [commanderKey(0, k.oracleId)]: 15 })
  expect(elimination(state, 2)).toBeNull()
  state = gameReducer(state, { type: 'open-damage', source: 0 })
  state = gameReducer(state, { type: 'adjust-damage', player: 2, kind: 'commander', amount: 6 })
  expect(elimination(state, 2)).toBe('commander')

  // Abdel deals commander damage even with the background in front.
  state = gameReducer(gameReducer(state, { type: 'close-damage' }), { type: 'pass-turn' })
  expect(state.activePlayer).toBe(1)
  state = gameReducer(state, { type: 'open-damage', source: 1 })
  expect(state.damage?.commander).toBe(a.oracleId)
})

it('picks a partner as a second card, swaps it to the front and remembers the pair', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const query = new URL(url).searchParams.get('q') ?? ''
    const data = query.includes('keyword:partner') ? [tymna, kraum] : [tymna]
    return new Response(JSON.stringify({ data }), { status: 200 })
  }))
  render(<App />)
  await enterNames(user, seatNames)
  await user.click(screen.getByRole('button', { name: /continue/i }))
  await user.type(screen.getByLabelText("Search Player 1's commander"), 'tymna')
  await act(() => vi.advanceTimersByTimeAsync(300))
  await user.click(await screen.findByRole('button', { name: /^Tymna the Weaver/ }))
  await user.click(screen.getByRole('button', { name: "Next: Player 1's partner" }))
  expect(screen.getByRole('heading', { name: "Player 1's partner" })).toBeInTheDocument()
  expect(screen.getByText(/Player 1\/4 · 2nd card/)).toBeInTheDocument()
  expect(screen.getByText('No partner')).toBeInTheDocument()
  // The list of legal partners loads without typing, and never offers the first card again.
  await user.click(await screen.findByRole('button', { name: /^Kraum, Ludevic's Opus/ }))
  expect(screen.queryByRole('button', { name: /^Tymna the Weaver/ })).not.toBeInTheDocument()
  await skipCommanders(user)
  await user.click(screen.getByRole('radio', { name: /bracket 2/i }))
  await user.click(screen.getByRole('button', { name: /continue/i }))
  await user.click(screen.getByRole('button', { name: /roll for first player/i }))
  await act(() => vi.advanceTimersByTimeAsync(FULL_REVEAL + 2000))
  await user.click(screen.getByRole('button', { name: /^Start game/ }))

  const player1 = screen.getByRole('article', { name: 'Player 1' })
  expect(within(player1).getByText('Tymna the Weaver')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: "Show Player 1's commanders, Tymna the Weaver and Kraum, Ludevic's Opus" }))
  await user.click(await screen.findByRole('button', { name: "Bring Kraum, Ludevic's Opus to the front" }))
  // Swapping keeps the enlarged view open and changes the order everywhere.
  expect(screen.getByRole('button', { name: "Bring Tymna the Weaver to the front" })).toBeInTheDocument()
  expect(within(player1).getByText("Kraum, Ludevic's Opus")).toBeInTheDocument()
  cleanup()
  // Leave the unfinished game behind, as if it was never played.
  localStorage.removeItem('sleeve-up:game')

  render(<App />)
  await enterNames(user, seatNames)
  await user.click(screen.getByRole('button', { name: /continue/i }))
  const recent = screen.getByRole('list', { name: 'Recently used commanders' })
  await user.click(within(recent).getByRole('button', { name: /Tymna the Weaver \+ Kraum, Ludevic's Opus/ }))
  expect(screen.getByRole('button', { name: "Next: Player 1's partner" })).toBeInTheDocument()
})

it('requests motion permission on opening, without a manual rotation fallback', async () => {
  const requestPermission = vi.fn().mockResolvedValue('denied')
  vi.stubGlobal('DeviceOrientationEvent', { requestPermission })
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(pointer: coarse)' })))
  const game = newGame()
  game.players[0].commanders = [partnerPairs[0][0]]
  saveGame({ ...game, phase: 'game', activePlayer: 0, startingPlayer: 0 })
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: "Show Player 1's commander, Tymna the Weaver" }))
  expect(requestPermission).toHaveBeenCalledOnce()
  expect(await screen.findByRole('button', { name: /^Close Player 1's commander/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Rotate commander view/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/Motion unavailable/)).not.toBeInTheDocument()
  // Demo cards are known to be single-faced, so nothing is looked up and there is no flip button.
  expect(screen.queryByRole('button', { name: /to its other face/ })).not.toBeInTheDocument()
})

it('slips a card inside its sleeve without any corner sticking out', () => {
  for (const values of [[0, 0, 0], [1, 1, 1], [0, 1, 0], [1, 0, 1], [0.5, 0, 1]]) {
    let i = 0
    const { angle, x, y } = sleeveSlip(() => values[i++ % 3] * 0.999999)
    for (const [cx, cy] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const px = (cx * CARD_W) / 2
      const py = (cy * CARD_H) / 2
      const rx = x + px * Math.cos(angle) - py * Math.sin(angle)
      const ry = y + px * Math.sin(angle) + py * Math.cos(angle)
      expect(Math.abs(rx)).toBeLessThanOrEqual(SLEEVE_W / 2)
      expect(Math.abs(ry)).toBeLessThanOrEqual(SLEEVE_H / 2)
    }
  }
})
