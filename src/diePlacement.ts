export type Point = { x: number; y: number };

/** A die still lying on the table slides aside to `to` when the die revealed at `step` is placed. */
export type Shove = { step: number; seat: number; to: Point };

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The order in which thrown dice are picked up and placed at their homes, so that no die is put down on one still lying
 * on the table: each seat goes once its home is clear of the dice that haven't been placed yet (the lowest such seat
 * first). If every remaining home is covered, the seat with the fewest dice in the way goes, and those dice slide aside
 * first, to the nearest spot that is clear of every other die and home and still on the board.
 *
 * `rests` are where the dice came to rest, `homes` where each is placed (null: not placed, so never in the way) and
 * `clearance` how far apart two dice's centers must be not to touch. The board spans ±halfW × ±halfH.
 */
export function planPlacement(rests: readonly Point[], homes: readonly (Point | null)[], clearance: number, halfW: number, halfH: number) {
  const at = rests.map((point) => ({ ...point }));
  const left = rests.map((_, seat) => seat);
  const order: number[] = [];
  const shoves: Shove[] = [];
  const blocking = (seat: number) => {
    const home = homes[seat];
    return home ? left.filter((other) => other !== seat && distance(at[other], home) < clearance) : [];
  };
  const isClear = (spot: Point, mover: number, shoved: number) => {
    const limitX = halfW - clearance / 2;
    const limitY = halfH - clearance / 2;
    if (Math.abs(spot.x) > limitX || Math.abs(spot.y) > limitY) return false;
    const taken = [...order, mover].map((seat) => homes[seat]).filter((home): home is Point => home !== null);
    const lying = left.filter((seat) => seat !== mover && seat !== shoved).map((seat) => at[seat]);
    return [...taken, ...lying].every((point) => distance(point, spot) >= clearance);
  };
  const aside = (shoved: number, mover: number, home: Point) => {
    const from = at[shoved];
    const away = Math.atan2(from.y - home.y, from.x - home.x);
    // Straight away from the home first, then turning either way and further out.
    for (const reach of [1.05, 1.4, 1.8, 2.4]) {
      for (let turn = 0; turn <= 12; turn++) {
        for (const sign of turn === 0 ? [1] : [1, -1]) {
          const angle = away + sign * turn * (Math.PI / 12);
          const spot = { x: home.x + Math.cos(angle) * clearance * reach, y: home.y + Math.sin(angle) * clearance * reach };
          if (isClear(spot, mover, shoved)) return spot;
        }
      }
    }
    return { x: home.x + Math.cos(away) * clearance * 1.05, y: home.y + Math.sin(away) * clearance * 1.05 };
  };

  while (left.length > 0) {
    let seat = left.find((candidate) => blocking(candidate).length === 0);
    if (seat === undefined) {
      seat = left.reduce((best, candidate) => (blocking(candidate).length < blocking(best).length ? candidate : best));
      const home = homes[seat] as Point;
      for (const shoved of blocking(seat)) {
        at[shoved] = aside(shoved, seat, home);
        shoves.push({ step: order.length, seat: shoved, to: at[shoved] });
      }
    }
    order.push(seat);
    left.splice(left.indexOf(seat), 1);
  }
  return { order, shoves };
}
