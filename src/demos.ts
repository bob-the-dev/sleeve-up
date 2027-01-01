import { gameReducer, newGame, type GameState } from './game'
import { isBackground, type Commander } from './scryfall'
import { backgroundPairs, partnerPairs } from './demoCards'

export type DemoFrame = { game: GameState; zoomSeat?: number; highlight?: 'undo' }
export type Demo = { id: string; title: string; frames: DemoFrame[] }

function board(commanders: Commander[] = []): GameState {
  const game = newGame()
  return {
    ...game, phase: 'game', activePlayer: 0, startingPlayer: 0, bracket: 3,
    players: game.players.map((player, index) => ({
      ...player, name: ['Alex', 'Blake', 'Casey', 'Drew'][index], commanders: index === 0 ? commanders : [],
    })),
  }
}

function damageDemo(kind: 'commander' | 'poison'): DemoFrame[] {
  const initial = board(kind === 'commander' ? [partnerPairs[0][0]] : [])
  const opened = gameReducer(initial, { type: 'open-damage', source: 0 })
  const near = gameReducer(opened, { type: 'adjust-damage', player: 2, kind, amount: kind === 'commander' ? 18 : 7 })
  const lethal = gameReducer(near, { type: 'adjust-damage', player: 2, kind, amount: 3 })
  const closed = gameReducer(lethal, { type: 'close-damage', at: '2027-01-01T00:00:00.000Z' })
  return [initial, near, lethal, closed].map((game) => ({ game }))
}

function pairedDemo(id: 'partners' | 'background', pair: [Commander, Commander]): Demo {
  const game = board(pair)
  const swapped = gameReducer(game, { type: 'swap-commanders', player: 0 })
  const isBackground = id === 'background'
  return {
    id, title: isBackground ? 'Backgrounds' : 'Partners',
    frames: [
      { game },
      { game, zoomSeat: 0 },
      { game: swapped, zoomSeat: 0 },
      { game: swapped },
    ],
  }
}

function undoDemo(): DemoFrame[] {
  const initial = board()
  const changed = gameReducer(initial, { type: 'adjust-life', player: 2, amount: -8, at: '2000-01-01T00:00:00.000Z' })
  const passed = gameReducer(changed, { type: 'pass-turn', at: '2000-01-01T00:00:01.000Z' })
  const undonePass = gameReducer(passed, { type: 'undo' })
  const undoneLife = gameReducer(undonePass, { type: 'undo' })
  return [{ game: initial }, { game: changed }, { game: passed }, { game: undonePass, highlight: 'undo' }, { game: undoneLife, highlight: 'undo' }]
}

export const demoVariants: Record<string, Demo[]> = {
  partners: partnerPairs.map((pair) => pairedDemo('partners', pair)),
  background: backgroundPairs.map((pair) => pairedDemo('background', pair)),
}

export const demos: Demo[] = [
  {
    id: 'colors', title: 'Color schemes',
    frames: [257, 281, 284, 312].map((palette) => ({ game: { ...board(), palette } })),
  },
  demoVariants.partners[0],
  demoVariants.background[0],
  { id: 'commander-damage', title: 'Commander damage', frames: damageDemo('commander') },
  { id: 'poison', title: 'Poison', frames: damageDemo('poison') },
  { id: 'undo', title: 'Undo', frames: undoDemo() },
]

export function getDemo(id: string, variant: number): Demo | undefined {
  if (!Number.isInteger(variant) || variant < 0) return undefined
  return demoVariants[id] ? demoVariants[id][variant] : variant === 0 ? demos.find((demo) => demo.id === id) : undefined
}

/** Fill empty command zones from Scryfall's EDHREC-ranked first 100, without duplicate cards. */
export function withDemoCommanders(demo: Demo, ranked: Commander[]): Demo {
  const used = new Set(demo.frames.flatMap((frame) => frame.game.players.flatMap((player) => player.commanders.map((card) => card.oracleId))))
  const pool = ranked.slice(0, 100).filter((card) => !isBackground(card) && !used.has(card.oracleId))
  const needed = demo.frames[0].game.players.filter((player) => player.commanders.length === 0).length
  const selected: Commander[] = []
  while (selected.length < needed && pool.length > 0) {
    const index = Math.floor(Math.random() * pool.length)
    const [card] = pool.splice(index, 1)
    if (!used.has(card.oracleId)) {
      used.add(card.oracleId)
      selected.push(card)
    }
  }
  if (selected.length < needed) throw new Error('Not enough ranked commanders are available for the walkthrough.')
  const bySeat = new Map<number, Commander>()
  demo.frames[0].game.players.filter((player) => player.commanders.length === 0).forEach((player, index) => bySeat.set(player.id, selected[index]))
  return {
    ...demo,
    frames: demo.frames.map((frame) => ({
      ...frame,
      game: {
        ...frame.game,
        players: frame.game.players.map((player) => {
          const card = bySeat.get(player.id)
          return card ? { ...player, commanders: [card] } : player
        }),
      },
    })),
  }
}
