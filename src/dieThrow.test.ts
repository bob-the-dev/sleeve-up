import { expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { simulate, STEP } from './dieThrow'

it('throws every die from beyond the tray onto the board and keeps it there', () => {
  const halfW = 4.8
  const halfH = 2.3
  const bleed = 1.8
  const seats = [
    { center: new Vector3(-2, 1, 0), up: new Vector3(0, -1, 0), home: new Vector3() },
    { center: new Vector3(2, 1, 0), up: new Vector3(0, -1, 0), home: new Vector3() },
    { center: new Vector3(2, -1, 0), up: new Vector3(0, 1, 0), home: new Vector3() },
    { center: new Vector3(-2, -1, 0), up: new Vector3(0, 1, 0), home: new Vector3() },
  ]
  let seed = 12
  const random = vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  })
  try {
    for (let trial = 0; trial < 20; trial++) {
      const { frames, pose } = simulate(seats, halfW, halfH, bleed)
      for (let seat = 0; seat < seats.length; seat++) {
        const start = pose(seat, 0)
        expect(Math.abs(start.position.y)).toBeGreaterThan(halfH + bleed)
        expect(start.position.y * seats[seat].up.y).toBeLessThan(0)
        expect(Math.abs(pose(seat, 1).position.y)).toBeLessThan(Math.abs(start.position.y))
        const entryEnd = Math.round(0.32 / STEP)
        expect(pose(seat, entryEnd - 1).position.distanceTo(pose(seat, entryEnd).position)).toBeLessThan(0.3)
        expect(start.quaternion.angleTo(pose(seat, Math.round(entryEnd / 4)).quaternion)).toBeGreaterThan(1)
        const end = pose(seat, frames - 1).position
        expect(Math.abs(end.x)).toBeLessThan(halfW)
        expect(Math.abs(end.y), `trial ${trial}, seat ${seat}: ${JSON.stringify(end)}`).toBeLessThan(halfH)
      }
    }
  } finally {
    random.mockRestore()
  }
})
