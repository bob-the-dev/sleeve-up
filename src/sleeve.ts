// A Magic card is 63 × 88 mm; the card is 1 unit tall.
export const CARD_H = 1
export const CARD_W = 63 / 88
// A standard sleeve is 66 × 91 mm: 1.5 mm of sleeve around the card on every side.
export const SLEEVE_W = 66 / 88
export const SLEEVE_H = 91 / 88
/** Largest tilt of a card inside its sleeve (radians). */
const MAX_SLIP = 0.014

/**
 * A random slip of the card inside its sleeve: a small tilt plus an offset, chosen so the tilted
 * card's corners always stay within the sleeve edges.
 */
export function sleeveSlip(random = Math.random) {
  const angle = (random() * 2 - 1) * MAX_SLIP
  const cos = Math.cos(angle)
  const sin = Math.abs(Math.sin(angle))
  const slackX = SLEEVE_W / 2 - ((CARD_W / 2) * cos + (CARD_H / 2) * sin)
  const slackY = SLEEVE_H / 2 - ((CARD_W / 2) * sin + (CARD_H / 2) * cos)
  return {
    angle,
    x: (random() * 2 - 1) * Math.max(0, slackX) * 0.9,
    y: (random() * 2 - 1) * Math.max(0, slackY) * 0.9,
  }
}
