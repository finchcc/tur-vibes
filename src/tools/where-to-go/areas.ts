import type { LatLng } from '../../lib/types'

export const regions = [
  { id: 'north', name: 'Nord-Norge' },
  { id: 'south', name: 'Sør-Norge' },
] as const

type Region = (typeof regions)[number]['id']

type AreaSeed = {
  name: string
  road: LatLng & { name: string }
  radiusKm: number
  preferredTour?: string
}

function area(name: string, latitude: number, longitude: number, radiusKm: number, preferredTour?: string, roadName = name): AreaSeed {
  return { name, road: { name: roadName, latitude, longitude }, radiusKm, preferredTour }
}

export const sections: { id: string; sourceId: string; name: string; region: Region; areas: AreaSeed[] }[] = [
  { id: 'troms', sourceId: '120142924', name: 'Troms', region: 'north', areas: [
    area('Kvaløya', 69.675, 18.677, 34, '70053190', 'Eidkjosen'),
    area('Senja', 69.447, 17.297, 38, undefined, 'Skaland'),
    area('Nord-Lyngen', 69.577, 20.215, 28, undefined, 'Lyngseidet'),
    area('Sør-Lyngen', 69.291, 19.954, 23, undefined, 'Furuflaten'),
    area('Tamokdalen', 69.070, 19.681, 29, undefined, 'Øverbygd'),
    area('Kåfjordalpene', 69.495, 20.824, 36, undefined, 'Birtavarre'),
    area('Tromsdalen og Ramfjorden', 69.566, 19.182, 34, undefined, 'Fagernes'),
  ] },
  { id: 'harstad', sourceId: '120106385', name: 'Harstad', region: 'north', areas: [
    area('Harstad og Grytøya', 68.800, 16.541, 42, undefined, 'Harstad'),
    area('Hinnøya vest', 68.661, 15.758, 37, undefined, 'Gullesfjordbotn'),
    area('Tjeldsund og Skånland', 68.581, 16.576, 34, undefined, 'Evenskjer'),
    area('Ibestad og Gratangen', 68.721, 17.168, 35, undefined, 'Hamnvik'),
  ] },
  { id: 'narvik-toppturar', sourceId: '120142351', name: 'Narvik toppturar', region: 'north', areas: [
    area('Narvik og Rombaken', 68.438, 17.429, 29, '71132077', 'Narvik'),
    area('Efjord og Skjomen', 68.311, 17.326, 35, undefined, 'Elvegård'),
    area('Riksgränsen og Bjørnfjell', 68.429, 18.114, 35, undefined, 'Bjørnfjell'),
    area('Bjerkvik og Herjangen', 68.557, 17.519, 26, undefined, 'Bjerkvik'),
  ] },
  { id: 'narvik-traverser', sourceId: '120142374', name: 'Narvik traverser', region: 'north', areas: [
    area('Traverser i Narvikfjellene', 68.438, 17.429, 65, undefined, 'Narvik'),
  ] },
  { id: 'norge-nord', sourceId: '144604708', name: 'Toppturar i Norge', region: 'north', areas: [
    area('Helgeland', 66.021, 12.633, 90, undefined, 'Sandnessjøen'),
    area('Salten', 67.258, 15.390, 75, undefined, 'Fauske'),
    area('Lofoten', 68.233, 14.565, 55, undefined, 'Svolvær'),
    area('Vesterålen', 68.697, 15.414, 58, undefined, 'Sortland'),
    area('Tromsø og omegn', 69.649, 18.956, 43, undefined, 'Tromsø'),
    area('Skjervøy og Nord-Troms', 69.911, 20.974, 55, undefined, 'Skjervøy'),
    area('Alta og Finnmarksalpene', 69.968, 23.271, 85, undefined, 'Alta'),
  ] },
  { id: 'romsdalen', sourceId: '120142443', name: 'Romsdalen', region: 'south', areas: [
    area('Åndalsnes og Isfjorden', 62.571, 7.689, 25, '71127952', 'Åndalsnes'),
    area('Innfjorden og Måndalen', 62.526, 7.488, 25, undefined, 'Innfjorden'),
    area('Rødven og Skorgedalen', 62.651, 7.534, 18, '71132391', 'Rødven'),
    area('Verma og øvre Romsdalen', 62.347, 8.079, 28, undefined, 'Verma'),
  ] },
  { id: 'sunnmore', sourceId: '120142728', name: 'Sunnmøre', region: 'south', areas: [
    area('Hjørundfjorden', 62.226, 6.452, 24, '71137856', 'Sæbø'),
    area('Ørsta og Volda', 62.200, 6.128, 28, undefined, 'Ørsta'),
    area('Sykkylven og Velledalen', 62.351, 6.636, 23, undefined, 'Sykkylven'),
    area('Stranda og Strandafjellet', 62.309, 6.942, 27, undefined, 'Stranda'),
    area('Valldal og Tafjord', 62.298, 7.262, 39, undefined, 'Valldal'),
  ] },
  { id: 'sunnfjord', sourceId: '120142531', name: 'Sunnfjord', region: 'south', areas: [
    area('Dalsfjorden og Førdefjorden', 61.391, 5.658, 31, undefined, 'Bygstad'),
    area('Jølster og Breim', 61.569, 6.472, 39, undefined, 'Skei'),
    area('Naustdal og Gaular', 61.452, 5.842, 37, undefined, 'Førde'),
  ] },
  { id: 'sorvest', sourceId: '120346626', name: 'Sørvest', region: 'south', areas: [
    area('Sirdalsheiane', 58.945, 6.934, 32, undefined, 'Tjørhom'),
    area('Ryfylkeheiane', 59.485, 6.252, 54, undefined, 'Sand i Ryfylke'),
    area('Røldal og Seljestad', 59.833, 6.819, 37, undefined, 'Røldal'),
  ] },
  { id: 'norge-sor', sourceId: '144604708', name: 'Toppturar i Norge', region: 'south', areas: [
    area('Hemsedal', 60.862, 8.553, 43),
    area('Stryn og Nordfjord', 61.904, 6.721, 39, undefined, 'Stryn'),
    area('Sogndalsdalen og Jostedalen', 61.346, 7.208, 43, undefined, 'Gaupne'),
    area('Voss og Bergsdalen', 60.629, 6.418, 43, undefined, 'Voss'),
    area('Jotunheimen', 61.514, 8.348, 48, undefined, 'Røisheim'),
    area('Breheimen', 61.885, 7.852, 36, undefined, 'Grotli'),
    area('Oppdal og Trollheimen', 62.630, 9.691, 43, undefined, 'Oppdal'),
    area('Dovrefjell', 62.224, 9.560, 47, undefined, 'Hjerkinn'),
    area('Rondane', 61.779, 9.537, 47, undefined, 'Otta'),
    area('Sunndalsfjella', 62.675, 8.565, 38, undefined, 'Sunndalsøra'),
    area('Bergensfjellene og Kvamskogen', 60.403, 5.982, 46, undefined, 'Kvamskogen'),
  ] },
]
