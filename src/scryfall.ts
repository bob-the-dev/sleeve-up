/** A chosen commander: one specific printing of a card, described by its front face. */
export type Commander = {
  /** Scryfall id of the chosen printing. */
  id: string
  /** Shared by every printing of the same card. */
  oracleId: string
  /** Front-face name, e.g. "Esika, God of the Tree" rather than "Esika, God of the Tree // The Prismatic Bridge". */
  name: string
  set: string
  setName: string
  collectorNumber: string
  released: string
  /** Front-face card image. */
  imageUrl: string
  /** Front-face art crop. */
  artUrl: string
  /** Back-face card image of a double-faced card, null for a single face (missing on entries saved before flipping existed). */
  backImageUrl?: string | null
  /** How this card can share the command zone with a second commander (missing on entries saved before pairings existed). */
  pairings?: Pairing[]
  /** The card's color identity as WUBRG letters (missing on entries saved before colors were suggested). */
  colorIdentity?: string[]
}

/** The abilities that let two cards share the command zone. */
export type Pairing =
  | { kind: 'partner' }
  | { kind: 'partner-with'; name: string }
  /** Partner—<group>, e.g. "Friends forever" or "Survivors": only with the same group. */
  | { kind: 'partner-group'; group: string }
  | { kind: 'choose-background' }
  | { kind: 'background' }
  | { kind: 'doctors-companion' }
  /** A Time Lord Doctor, which can be paired with a Doctor's companion. */
  | { kind: 'doctor' }

type ImageUris = { normal?: string; art_crop?: string }

type ScryfallCard = {
  id: string
  oracle_id?: string
  name: string
  type_line?: string
  oracle_text?: string
  set: string
  set_name: string
  collector_number: string
  released_at: string
  color_identity?: string[]
  image_uris?: ImageUris
  card_faces?: { name: string; oracle_id?: string; type_line?: string; oracle_text?: string; image_uris?: ImageUris }[]
}

/** Reads the pairing abilities from the rules text and type line (Scryfall's keyword lists are not reliable for this). */
export function pairingsOf(card: ScryfallCard): Pairing[] {
  const front = card.card_faces?.[0]
  const typeLine = front?.type_line ?? card.type_line ?? ''
  const lines = (card.oracle_text ?? front?.oracle_text ?? '').split('\n').map((line) => line.replace(/\s*\(.*$/, '').trim())
  const pairings: Pairing[] = []
  for (const line of lines) {
    const partnerWith = /^Partner with (.+)$/.exec(line)
    const group = /^Partner—(.+)$/.exec(line)
    if (partnerWith) pairings.push({ kind: 'partner-with', name: partnerWith[1] })
    else if (group) pairings.push({ kind: 'partner-group', group: group[1] })
    else if (line === 'Partner') pairings.push({ kind: 'partner' })
    else if (/^Choose a Background$/i.test(line)) pairings.push({ kind: 'choose-background' })
    else if (/^Doctor's companion$/i.test(line)) pairings.push({ kind: 'doctors-companion' })
  }
  if (/\bBackground\b/.test(typeLine) && /\bEnchantment\b/.test(typeLine)) pairings.push({ kind: 'background' })
  if (/\bCreature\b/.test(typeLine) && /\bTime Lord Doctor\b/.test(typeLine)) pairings.push({ kind: 'doctor' })
  return pairings
}

const fits = (a: Pairing, b: Commander): boolean => {
  const other = b.pairings ?? []
  switch (a.kind) {
    case 'partner': return other.some((pairing) => pairing.kind === 'partner')
    case 'partner-with': return a.name === b.name
    case 'partner-group': return other.some((pairing) => pairing.kind === 'partner-group' && pairing.group === a.group)
    case 'choose-background': return other.some((pairing) => pairing.kind === 'background')
    case 'background': return other.some((pairing) => pairing.kind === 'choose-background')
    case 'doctors-companion': return other.some((pairing) => pairing.kind === 'doctor')
    case 'doctor': return other.some((pairing) => pairing.kind === 'doctors-companion')
  }
}

/** Whether two different cards may share a command zone. */
export const canPair = (a: Commander, b: Commander) => a.oracleId !== b.oracleId && (a.pairings ?? []).some((pairing) => fits(pairing, b))

/** A Background is an enchantment: it never deals combat (so commander) damage. */
export const isBackground = (commander: Commander) => (commander.pairings ?? []).some((pairing) => pairing.kind === 'background')

/** What the second card is called in the setup step, from the first card's pairing abilities. */
export function secondCardLabel(commander: Commander): string {
  const kinds = new Set((commander.pairings ?? []).map((pairing) => (pairing.kind.startsWith('partner') ? 'partner' : pairing.kind)))
  if (kinds.size !== 1) return 'second commander'
  const labels: Record<string, string> = { partner: 'partner', 'choose-background': 'background', background: 'commander', 'doctors-companion': 'Doctor', doctor: 'companion' }
  return labels[[...kinds][0]]
}

/** A Scryfall query for the cards that fit one pairing ability. */
function partnerQuery(pairing: Pairing): string {
  switch (pairing.kind) {
    case 'partner': return '(keyword:partner -o:"partner with" -o:"partner—")'
    case 'partner-with': return `!"${pairing.name}"`
    case 'partner-group': return `o:"Partner—${pairing.group}"`
    case 'choose-background': return 't:background'
    case 'background': return 'keyword:"choose a background"'
    case 'doctors-companion': return '(t:"time lord" t:doctor)'
    case 'doctor': return 'keyword:"doctor\'s companion"'
  }
}

const API = 'https://api.scryfall.com'

/** Converts a Scryfall card to a Commander, always using the front face for the name and images. */
export function toCommander(card: ScryfallCard): Commander | null {
  const front = card.card_faces?.[0]
  // Single-image layouts (adventure, split, flip) keep image_uris on the card; double-faced cards keep them per face.
  const images = card.image_uris ?? front?.image_uris
  const oracleId = card.oracle_id ?? front?.oracle_id
  if (!images?.normal || !oracleId) return null
  return {
    id: card.id,
    oracleId,
    name: front?.name ?? card.name,
    set: card.set,
    setName: card.set_name,
    collectorNumber: card.collector_number,
    released: card.released_at,
    imageUrl: images.normal,
    artUrl: images.art_crop ?? images.normal,
    // Only double-faced cards have an image per face.
    backImageUrl: card.image_uris ? null : card.card_faces?.[1]?.image_uris?.normal ?? null,
    pairings: pairingsOf(card),
    ...(card.color_identity && { colorIdentity: card.color_identity }),
  }
}

async function search(params: Record<string, string>, signal?: AbortSignal): Promise<Commander[]> {
  const response = await fetch(`${API}/cards/search?${new URLSearchParams(params)}`, {
    headers: { Accept: 'application/json' },
    signal,
  })
  // Scryfall answers a search without matches with 404.
  if (response.status === 404) return []
  if (!response.ok) throw new Error(`Scryfall responded with ${response.status}`)
  const body = (await response.json()) as { data: ScryfallCard[] }
  return body.data.map(toCommander).filter((commander): commander is Commander => commander !== null)
}

/** Cards that can be a commander whose name matches the query, most played first. */
export const searchCommanders = (query: string, signal?: AbortSignal) =>
  search({ q: `${query} is:commander game:paper`, unique: 'cards', order: 'edhrec' }, signal)

/** Cards that may share the command zone with `commander`, optionally filtered by name, most played first. */
export async function searchPartners(commander: Commander, query: string, signal?: AbortSignal): Promise<Commander[]> {
  const options = (commander.pairings ?? []).map(partnerQuery)
  if (options.length === 0) return []
  const found = await search({ q: `(${options.join(' or ')}) ${query} is:commander game:paper`.replace(/\s+/g, ' '), unique: 'cards', order: 'edhrec' }, signal)
  return found.filter((card) => canPair(commander, card))
}

/** One printing by Scryfall id (used to fill in pairings for commanders remembered before they existed). */
export async function fetchCommander(id: string, signal?: AbortSignal): Promise<Commander | null> {
  const response = await fetch(`${API}/cards/${id}`, { headers: { Accept: 'application/json' }, signal })
  if (!response.ok) throw new Error(`Scryfall responded with ${response.status}`)
  return toCommander((await response.json()) as ScryfallCard)
}

const backImages = new Map<string, Promise<string | null>>()

/** The back-face image of a printing, looked up once (for commanders saved before it was stored). */
export function fetchBackImage(id: string): Promise<string | null> {
  let image = backImages.get(id)
  if (!image) {
    image = fetchCommander(id).then((card) => card?.backImageUrl ?? null)
    image.catch(() => backImages.delete(id))
    backImages.set(id, image)
  }
  return image
}

/** Every paper printing of a card, newest first. */
export const fetchPrintings = (oracleId: string, signal?: AbortSignal) =>
  search({ q: `oracleid:${oracleId} game:paper`, unique: 'prints', order: 'released', dir: 'desc' }, signal)
