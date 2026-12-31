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
}

type ImageUris = { normal?: string; art_crop?: string }

type ScryfallCard = {
  id: string
  oracle_id?: string
  name: string
  set: string
  set_name: string
  collector_number: string
  released_at: string
  image_uris?: ImageUris
  card_faces?: { name: string; oracle_id?: string; image_uris?: ImageUris }[]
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

/** Every paper printing of a card, newest first. */
export const fetchPrintings = (oracleId: string, signal?: AbortSignal) =>
  search({ q: `oracleid:${oracleId} game:paper`, unique: 'prints', order: 'released', dir: 'desc' }, signal)
