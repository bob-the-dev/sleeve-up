import { expect, it } from 'vitest'
import { planPlacement, type Point } from './diePlacement'

const homes: Point[] = [{ x: -5, y: 3 }, { x: 5, y: 3 }, { x: 5, y: -3 }, { x: -5, y: -3 }]
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

it('places dice in seat order when no die lies on another home', () => {
  const rests = [{ x: 0, y: 0 }, { x: 0, y: 3 }, { x: 0, y: -3 }, { x: 2, y: 0 }]
  expect(planPlacement(rests, homes, 2, 8, 5)).toEqual({ order: [0, 1, 2, 3], shoves: [] })
})

it('waits to place a die until the die lying on its home has been picked up', () => {
  // Seat 1's die came to rest on seat 0's home.
  const rests = [{ x: 0, y: 0 }, { x: -5, y: 3.5 }, { x: 0, y: -3 }, { x: 2, y: 0 }]
  expect(planPlacement(rests, homes, 2, 8, 5)).toEqual({ order: [1, 0, 2, 3], shoves: [] })
})

it('slides a die aside when every remaining home is covered', () => {
  // Seats 0 and 1 each lie on the other's home.
  const rests = [{ x: 5, y: 3 }, { x: -5, y: 3 }, { x: 0, y: -3 }, { x: 2, y: 0 }]
  const { order, shoves } = planPlacement(rests, homes, 2, 8, 5)
  expect(order).toEqual([2, 3, 0, 1])
  expect(shoves).toHaveLength(1)
  expect(shoves[0]).toMatchObject({ step: 2, seat: 1 })
  const to = shoves[0].to
  expect(distance(to, homes[0])).toBeGreaterThanOrEqual(2)
  expect(distance(to, homes[2])).toBeGreaterThanOrEqual(2)
  expect(distance(to, homes[3])).toBeGreaterThanOrEqual(2)
  expect(Math.abs(to.x)).toBeLessThanOrEqual(7)
  expect(Math.abs(to.y)).toBeLessThanOrEqual(4)
})
