import type { Commander } from './scryfall'

type PairKind = 'partner' | 'choose-background' | 'background'

function card(name: string, id: string, oracleId: string, set: 'sld' | 'cmr' | 'c16' | 'clb' | 'pf26', collectorNumber: string, released: string, kind: PairKind): Commander {
  const setName = { sld: 'Secret Lair Drop', cmr: 'Commander Legends', c16: 'Commander 2016', clb: "Commander Legends: Battle for Baldur's Gate", pf26: 'MagicFest 2026' }[set]
  const imagePath = `front/${id[0]}/${id[1]}/${id}.jpg`
  return {
    name, id, oracleId, set, setName, collectorNumber, released,
    imageUrl: `https://cards.scryfall.io/normal/${imagePath}`,
    artUrl: `https://cards.scryfall.io/art_crop/${imagePath}`,
    backImageUrl: null,
    pairings: [{ kind }],
  }
}

// Popular command zones, with Secret Lair printings where available.
export const partnerPairs: [Commander, Commander][] = [
  [
    card('Tymna the Weaver', '144f04ea-6a74-4021-848b-f4bc4dc5ee27', 'd15642e4-e61c-4d29-af48-de837991245e', 'pf26', '16', '2026-10-19', 'partner'),
    card("Kraum, Ludevic's Opus", '557fcd17-6cb3-414a-b2b1-ea9ae32e5aec', '5f694f2d-9349-4988-b2b4-788136d4293e', 'c16', '34', '2016-11-11', 'partner'),
  ],
  [
    card('Krark, the Thumbless', '67574bb4-c443-40fa-b7e6-05e9965c98b8', '18e421c0-2879-4ad8-b027-397f168dfbc2', 'sld', '1543', '2024-02-05', 'partner'),
    card('Sakashima of a Thousand Faces', 'f973a1f3-6dcb-470d-89d2-6ddbf2426999', '8ecdaf4b-4442-42da-9714-4257a83faf50', 'sld', '1541', '2024-02-05', 'partner'),
  ],
  [
    card('Ardenn, Intrepid Archaeologist', '728b802c-969b-4865-b7a0-871c585d097a', '7c521612-21c6-4c4b-b10e-66e70928609b', 'cmr', '10', '2020-11-20', 'partner'),
    card('Rograkh, Son of Rohgahh', 'bb16341a-f793-4b0e-b4ef-3fc56aae3807', '584cee10-f18c-4633-95cc-f2e7a11841ac', 'sld', '9996', '2022-04-12', 'partner'),
  ],
  [
    card('Malcolm, Keen-Eyed Navigator', 'bbc3bbda-a4bc-4302-a3fc-b1c89f0f5461', 'a66f8b44-0163-4456-b152-4acefab896a4', 'cmr', '79', '2020-11-20', 'partner'),
    card('Kediss, Emberclaw Familiar', 'aa1c4ada-a218-4701-a293-ae6cbbe5c4d8', 'd9c87cc2-943e-49b6-becc-748857549617', 'sld', '2364', '2026-03-02', 'partner'),
  ],
  [
    card('Thrasios, Triton Hero', '820e5ad6-a8f7-4f01-bfd0-ff0461b74255', '3d867016-2601-4a37-a73d-308898d3bd37', 'sld', '2742', '2026-11-09', 'partner'),
    card('Yoshimaru, Ever Faithful', 'f15c8803-f33a-4530-9882-bff1bf810c19', '963834c8-42df-4ee6-9b45-b9de88ce2eac', 'sld', '794', '2024-01-22', 'partner'),
  ],
]

export const backgroundPairs: [Commander, Commander][] = [
  [
    card('Karlach, Fury of Avernus', '47a6c502-08ba-4c0d-aee9-98ce40058227', '037355be-71e7-4866-80a6-80352c304970', 'sld', '1802', '2024-08-27', 'choose-background'),
    card('Raised by Giants', '11c93414-935e-462b-ad89-27ca21d01bf9', '1682cf24-17a3-49ad-8b6f-9b7f13ebf53c', 'clb', '250', '2022-06-10', 'background'),
  ],
  [
    card('Baeloth Barrityl, Entertainer', '06c1e006-77bf-4adb-bb65-23262edfaf6d', '33b401b1-cf94-4c7a-8a8a-426ac3d87bd0', 'clb', '627', '2022-06-10', 'choose-background'),
    card('Noble Heritage', '3e49fd5a-6893-4a06-b835-4bf611c9ada1', '2e342aa3-2590-4b59-852a-9adb31bafe5c', 'clb', '35', '2022-06-10', 'background'),
  ],
  [
    card("Lae'zel, Vlaakith's Champion", '1a93f587-ab72-42da-88c4-31af1c9cdf1b', 'c066f921-e349-45d1-8ec3-0955d10bbf19', 'clb', '29', '2022-06-10', 'choose-background'),
    card('Master Chef', 'b534b1cb-0cd7-4b8c-bb25-42207fcba209', '9eab87ff-82a0-4655-b6ea-00b27e882449', 'clb', '241', '2022-06-10', 'background'),
  ],
  [
    card('Wyll, Blade of Frontiers', '5e9d4562-964d-48ce-b03f-7cb491fa040d', '4fb254cf-b60c-4a3e-b753-4213cb572837', 'clb', '208', '2022-06-10', 'choose-background'),
    card('Sword Coast Sailor', '704f8ab7-63fd-4963-bacd-0076fffb34a1', '71248bf6-a6a2-440e-9313-a7abce05a84b', 'clb', '98', '2022-06-10', 'background'),
  ],
  [
    card('Wilson, Refined Grizzly', 'dfe0daf8-43da-484b-baa1-76f8313c5a0c', 'd2766fd7-5cf9-4037-9f34-9ae3982c613a', 'clb', '261', '2022-06-10', 'choose-background'),
    card('Flaming Fist', 'ec122c9f-5513-4ba7-ae04-3c2060121d73', 'cdaefc96-4560-43bb-9514-bf87657bd481', 'clb', '18', '2022-06-10', 'background'),
  ],
]
