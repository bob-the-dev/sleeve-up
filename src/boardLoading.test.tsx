// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App, { DemoApp } from './App'
import { newGame } from './game'
import { saveGame } from './savedGame'

const slab = vi.hoisted(() => ({ onActive: null as ((active: boolean) => void) | null }))
vi.mock('./webgl', () => ({ hasWebGL: () => true }))
vi.mock('./CommanderCard3D', () => ({ default: () => null }))
vi.mock('./DiceTray3D', () => ({ default: () => null }))
vi.mock('./LifeSlabs3D', () => ({
  default: ({ onActive }: { onActive: (active: boolean) => void }) => {
    slab.onActive = onActive
    return <div className="life-slabs" />
  },
}))

afterEach(() => {
  cleanup()
  localStorage.clear()
  slab.onActive = null
})

it('covers the flat table until the first 3D frame and reports a rendering failure', async () => {
  render(<App />)
  expect(screen.getByText('Loading 3D table…')).toBeInTheDocument()
  expect(document.querySelector('.board')).not.toHaveClass('has-slabs')
  await waitFor(() => expect(slab.onActive).not.toBeNull())
  expect(screen.getByText('Loading 3D table…')).toBeInTheDocument()
  act(() => slab.onActive?.(true))
  expect(screen.queryByText('Loading 3D table…')).not.toBeInTheDocument()
  expect(document.querySelector('.board')).toHaveClass('has-slabs')
  act(() => slab.onActive?.(false))
  expect(document.querySelector('.board')).not.toHaveClass('has-slabs')
  expect(screen.getByText('3D unavailable; showing 2D.')).toBeInTheDocument()
})

it('uses the saved 2D choice in demos without showing names', () => {
  localStorage.setItem('sleeve-up:preferences', JSON.stringify({ use3D: false }))
  const game = { ...newGame(), phase: 'game' as const, activePlayer: 0, startingPlayer: 0 }
  render(<DemoApp frame={{ game }} onCardReady={() => {}} />)
  expect(document.querySelector('.board')).toHaveClass('hide-player-names', 'hide-commander-names')
  expect(document.querySelector('.life-slabs, .board-loading')).not.toBeInTheDocument()
})

it('waits for new slabs to draw after a rematch', async () => {
  const game = { ...newGame(), phase: 'game' as const, activePlayer: 0, startingPlayer: 0 }
  saveGame(game)
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(slab.onActive).not.toBeNull())
  act(() => slab.onActive?.(true))
  await user.click(screen.getByRole('button', { name: 'Game menu' }))
  await user.click(screen.getByRole('menuitem', { name: 'End game' }))
  await user.click(screen.getByRole('button', { name: /rematch/i }))
  expect(screen.getByText('Loading 3D table…')).toBeInTheDocument()
  expect(document.querySelector('.board')).not.toHaveClass('has-slabs')
  act(() => slab.onActive?.(true))
  expect(screen.queryByText('Loading 3D table…')).not.toBeInTheDocument()
})

it('waits for a new frame when 3D is re-enabled in settings', async () => {
  const game = { ...newGame(), phase: 'game' as const, activePlayer: 0, startingPlayer: 0 }
  saveGame(game)
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(slab.onActive).not.toBeNull())
  act(() => slab.onActive?.(true))
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(screen.getByRole('switch', { name: /3D visuals/ }))
  expect(document.querySelector('.life-slabs, .board-loading')).not.toBeInTheDocument()
  await user.click(screen.getByRole('switch', { name: /3D visuals/ }))
  expect(screen.getByText('Loading 3D table…')).toBeInTheDocument()
  act(() => slab.onActive?.(true))
  expect(screen.queryByText('Loading 3D table…')).not.toBeInTheDocument()
  expect(document.querySelector('.board')).toHaveClass('has-slabs')
})
