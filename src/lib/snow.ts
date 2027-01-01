import type { LatLng } from './types'

// ETRS89 / UTM zone 33N, the coordinate system used by seNorge.
function toUtm33({ latitude, longitude }: LatLng) {
  const rad = Math.PI / 180
  const lat = latitude * rad
  const lon = (longitude - 15) * rad
  const a = 6378137
  const e2 = 0.0066943800229
  const ep2 = e2 / (1 - e2)
  const n = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2)
  const t = Math.tan(lat) ** 2
  const c = ep2 * Math.cos(lat) ** 2
  const A = Math.cos(lat) * lon
  const m = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * lat
    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * lat)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * lat)
    - 35 * e2 ** 3 / 3072 * Math.sin(6 * lat))
  return {
    x: Math.round(500000 + 0.9996 * n * (A + (1 - t + c) * A ** 3 / 6 + (5 - 18 * t + t ** 2 + 72 * c - 58 * ep2) * A ** 5 / 120)),
    y: Math.round(0.9996 * (m + n * Math.tan(lat) * (A ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * A ** 4 / 24 + (61 - 58 * t + t ** 2 + 600 * c - 330 * ep2) * A ** 6 / 720))),
  }
}

const osloDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' })

type SnowGrid = {
  ErrorMessage: string | null
  MapGridValue: (number | null)[] | null
  NoDataValue: number
  Unit: string
  TimeResolution?: number
}

export type SnowDepthForecast = {
  today: number | null
  atStart: number | null
}

async function fetchSnowGrid(point: LatLng, startDateTime: string, endDateTime: string, signal: AbortSignal) {
  if (point.latitude < 57 || point.latitude > 72 || point.longitude < 3 || point.longitude > 32) return null
  const request = { ...toUtm33(point), id: 'sd', startDateTime, endDateTime }
  const url = 'https://services.xgeo.no/seNorgeMapAppServices/Services/UIService.svc/GetMapGridInfo?request=' + encodeURIComponent(JSON.stringify(request))
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Snow depth request failed')
  const data = await response.json() as SnowGrid
  if (data.ErrorMessage || data.Unit !== 'cm' || !Array.isArray(data.MapGridValue)) return null
  return {
    values: data.MapGridValue.map(value =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0 && value !== data.NoDataValue ? value : null,
    ),
    resolution: data.TimeResolution,
  }
}

export async function fetchSnowDepth(point: LatLng, signal: AbortSignal): Promise<number | null> {
  const date = osloDate.format(new Date())
  const grid = await fetchSnowGrid(point, date, date, signal)
  return grid?.values[0] ?? null
}

export async function fetchSnowDepthForecast(point: LatLng, now: Date, start: Date, signal: AbortSignal): Promise<SnowDepthForecast | null> {
  const today = osloDate.format(now)
  const target = osloDate.format(start)
  const offset = (Date.parse(target) - Date.parse(today)) / 86400000
  const grid = await fetchSnowGrid(point, today, target, signal)
  if (!grid || (grid.resolution != null && grid.resolution !== 1440)) return null

  return {
    today: grid.values[0] ?? null,
    atStart: grid.values.length === offset + 1 ? grid.values[offset] ?? null : null,
  }
}
