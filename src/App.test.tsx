// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import Site from './Site'
import { commanderKey, damageTaken, elimination, eliminationDetails, gameReducer, nextTurn, newGame, rollD20s, type GameState } from './game'
import { loadSavedGame, saveGame, SAVE_VERSION } from './savedGame'
import { clearDebugLog, DEBUG_LOG_LIMIT, loadDebugLog, logDebugEvent } from './debugLog'
import { canPair, pairingsOf, toCommander } from './scryfall'
import { loadNameHistory, saveNameHistory } from './nameHistory'
import { CARD_H, CARD_W, SLEEVE_H, SLEEVE_W, sleeveSlip } from './sleeve'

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

it('opens the life counter from the landing page without clearing a saved game', async () => {
  const saved: GameState = { ...newGame(), phase: 'game', activePlayer: 0, startingPlayer: 0 }
  saveGame(saved)
  window.history.replaceState({}, '', '/')
  render(<Site />)
  expect(screen.getByRole('link', { name: /open life counter/i })).toHaveAttribute('href', '/play')
  const video = screen.getByLabelText('Sleeve Up walkthrough')
  expect(video).toHaveAttribute('autoplay')
  expect(video.querySelector('source')).toHaveAttribute('src', '/demo/sleeve-up-walkthrough.mp4')
  expect(video.querySelector('track[kind="captions"]')).toHaveAttribute('src', '/demo/sleeve-up-walkthrough.vtt')
  const fullscreen = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(video.parentElement, 'requestFullscreen', { value: fullscreen })
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: /watch full screen/i }))
  expect(fullscreen).toHaveBeenCalledOnce()
  fireEvent.error(video)
  expect(screen.getByRole('status')).toHaveTextContent('The walkthrough could not be loaded')
  expect(loadSavedGame()).toEqual(saved)
  cleanup()
  window.history.replaceState({}, '', '/play')
  render(<Site />)
  expect(screen.getByText("Player 1's turn")).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: /good games/i })).not.toBeInTheDocument()
})

it('reports when full-screen playback is rejected', async () => {
  render(<Site />)
  const video = screen.getByLabelText('Sleeve Up walkthrough')
  Object.defineProperty(video.parentElement, 'requestFullscreen', { value: vi.fn().mockRejectedValue(new Error('Denied')) })
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: /watch full screen/i }))
  expect(screen.getByRole('status')).toHaveTextContent('Could not open full screen')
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

it('names the source, amounts and target in the toast when undoing damage', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  mockRolls()
  render(<App />)
  await startGame(user)
  await user.click(screen.getByRole('button', { name: 'Deal damage from Player 3' }))
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Add poison to Player 1' }))
  await user.click(screen.getByRole('button', { name: 'Add non-combat damage to Player 3' }))
  await user.click(screen.getByRole('button', { name: 'Close damage from Player 3' }))
  await user.click(screen.getByRole('button', { name: 'Undo Player 3 dealt 1 non-combat damage to themselves' }))
  expect(screen.getByText('Player 3 undid 1 non-combat damage to themselves')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Undo Player 3 dealt 3 poison to Player 1' }))
  expect(screen.getByText('Player 3 undid 3 poison to Player 1')).toBeInTheDocument()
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

  await user.click(screen.getByRole('button', { name: 'Game menu' }))
  await user.click(screen.getByRole('menuitem', { name: 'Copy debug log' }))
  expect(await screen.findByText('Debug log copied')).toBeInTheDocument()
  expect(JSON.parse(await navigator.clipboard.readText()).at(-1)).toMatchObject({ kind: 'click', label: 'Copy debug log' })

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
  card_faces: [
    { name: 'Esika, God of the Tree', image_uris: { normal: `${id}-front.jpg`, art_crop: `${id}-art.jpg` } },
    { name: 'The Prismatic Bridge', image_uris: { normal: `${id}-back.jpg`, art_crop: `${id}-back-art.jpg` } },
  ],
  ...extra,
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
  await act(() => vi.advanceTimersByTimeAsync(3000))
  await user.click(screen.getByRole('button', { name: /^Start game/ }))
  expect(screen.getAllByRole('button', { name: /^Show .+'s commander/ })).toHaveLength(1)
  await user.click(await screen.findByRole('button', { name: "Show Player 1's commander, Esika, God of the Tree" }))
  expect(await screen.findByRole('button', { name: "Close Player 1's commander, Esika, God of the Tree" })).toHaveFocus()
  // The corner card hides while its enlarged copy is shown.
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Show Player 1's commander/ })).not.toBeInTheDocument())
  expect(screen.getByRole('img', { name: "Player 1's commander: Esika, God of the Tree" }).querySelector('img')).toHaveAttribute('src', 'sld-front.jpg')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('button', { name: /^Close Player 1's commander/ })).not.toBeInTheDocument()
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
  state = gameReducer(state, { type: 'pass-turn' })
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
