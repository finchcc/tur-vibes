import type { LatLng } from '../../lib/types'

const api = 'https://api01.nve.no/hydrology/forecast/avalanche/v6.3.2/api/AvalancheWarningByCoordinates/Simple'
const varsomUrl = 'https://www.varsom.no/snoskred/varsling/'
const osloDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' })
const cache = new Map<string, { fetchedAt: number; result: VarsomSummary }>()

type Warning = { date: string; offset: number; grade: number }

export type VarsomSummary = {
  region: string | null
  warnings: Warning[]
  url: string
  unavailable: boolean
}

type ApiWarning = { RegionName?: string; DangerLevel?: string | number; ValidFrom?: string; PublishTime?: string }

export async function getVarsomWarnings(point: LatLng, now: Date, signal: AbortSignal): Promise<VarsomSummary> {
  const today = new Date(osloDate.format(now) + 'T12:00:00Z')
  const dates = [0, 1, 2].map(offset =>
    new Date(today.getTime() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  )
  const url = [api, point.latitude.toFixed(4), point.longitude.toFixed(4), '1', dates[0], dates[2]].join('/')
  const cached = cache.get(url)
  if (cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000) return cached.result
  const unavailable: VarsomSummary = { region: null, warnings: [], url: varsomUrl, unavailable: true }

  try {
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) })
    if (!response.ok) return unavailable
    const data = await response.json() as ApiWarning[]
    if (!Array.isArray(data)) return unavailable

    const entries = data.filter(row =>
      typeof row?.RegionName === 'string' && !!row.RegionName.trim() &&
      typeof row.ValidFrom === 'string' && dates.includes(row.ValidFrom.slice(0, 10)),
    )
    const region = entries[0]?.RegionName?.trim() ?? null
    const warnings: Warning[] = []
    for (const [offset, date] of dates.entries()) {
      const row = entries.filter(entry => entry.RegionName?.trim() === region && entry.ValidFrom?.startsWith(date))
        .sort((left, right) => (right.PublishTime ?? '').localeCompare(left.PublishTime ?? ''))[0]
      const grade = Number(row?.DangerLevel)
      if (Number.isInteger(grade) && grade >= 1 && grade <= 5) warnings.push({ date, offset, grade })
    }
    const result = {
      region, warnings, unavailable: false,
      url: region ? varsomUrl + 'varsel/' + encodeURIComponent(region) + '/' + (warnings[0]?.date ?? dates[0]) : varsomUrl,
    }
    if (cache.size >= 64) cache.clear()
    cache.set(url, { fetchedAt: Date.now(), result })
    return result
  } catch (error) {
    if (signal.aborted) throw error
    return unavailable
  }
}
