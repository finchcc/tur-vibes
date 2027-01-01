import type { WeatherChartData } from '../../components/WeatherView'
import type { SkiArea } from './catalog'

export const horizons = [
  { days: 0, label: 'Nå' },
  { days: 3, label: 'Om 3 dager' },
  { days: 7, label: 'Om 7 dager' },
] as const
export type Horizon = (typeof horizons)[number]['days']

const endpoint = 'https://api.open-meteo.com/v1/forecast'
const nordic = 'metno_nordic'
const windFields = ['wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m'] as const
const commonFields = ['temperature_2m', 'precipitation', ...windFields] as const
const precipitationFields = ['snowfall', 'precipitation_type'] as const
const extraFields = ['rain', 'snow_depth', 'freezing_level_height', 'is_day'] as const
type Field = (typeof commonFields | typeof precipitationFields | typeof extraFields)[number]

type HourlyData = Partial<Record<Field, (number | null)[]>> & { time: number[] }
type Forecast = {
  elevation?: number
  hourly?: HourlyData
  daily?: { time: number[]; daylight_duration?: (number | null)[] }
}

type PrecipitationAmounts = { snowCm: number; rainMm: number; mixedMm: number }
export type PrecipitationTotal = PrecipitationAmounts & { coveredHours: number; expectedHours: number }
type Hour = { time: number; values: Partial<Record<Field, number>>; gfsGust?: number; precipitation?: PrecipitationAmounts }
const osloDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' })
const osloHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', hour: '2-digit', hour12: false })
const osloTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
})
const hourSeconds = 3600
const daySeconds = 24 * hourSeconds
const tripDays = 3
export const plannedDepartureHour = 8

export type WeatherWindow = {
  days: Horizon
  start: number
  end: number
}

function osloMorning(date: Date, days: number) {
  const morning = new Date(osloDay.format(date) + 'T00:00:00Z')
  morning.setUTCDate(morning.getUTCDate() + days)
  morning.setUTCHours(plannedDepartureHour)
  const offset = Number(osloHour.format(morning)) - plannedDepartureHour
  return morning.getTime() / 1000 - offset * hourSeconds
}

export function getWeatherWindow(now: Date, days: Horizon): WeatherWindow {
  if (days === 0) {
    const start = Math.floor(now.getTime() / 1000)
    return { days, start, end: start + tripDays * daySeconds }
  }
  return { days, start: osloMorning(now, days), end: osloMorning(now, days + tripDays) }
}

export type Conditions = {
  elevation: number | null
  snowDepthAtStart: number | null
  precipitationBefore: PrecipitationTotal | null
  precipitationDuring: PrecipitationTotal | null
  freezing: number | null
  daylightSeconds: number | null
  weather: Hour[]
  partial: boolean
  score: number | null
}

async function requestForecast(
  areas: SkiArea[],
  window: WeatherWindow,
  model: string | null,
  fields: readonly Field[],
  signal: AbortSignal,
): Promise<Forecast[]> {
  const params = new URLSearchParams({
    latitude: areas.map(area => area.weatherPoint.latitude.toFixed(5)).join(','),
    longitude: areas.map(area => area.weatherPoint.longitude.toFixed(5)).join(','),
    hourly: fields.join(','),
    timezone: 'GMT',
    timeformat: 'unixtime',
    wind_speed_unit: 'ms',
    past_days: '2',
    forecast_days: String(model === nordic ? 3 : Math.floor(window.end / daySeconds) - Math.floor(Date.now() / (daySeconds * 1000)) + 1),
  })
  if (model) params.set('models', model)
  if (model !== nordic) params.set('daily', 'daylight_duration')
  if (areas.every(area => area.weatherPoint.elevation != null)) {
    params.set('elevation', areas.map(area => area.weatherPoint.elevation?.toFixed(1)).join(','))
  }
  try {
    const response = await fetch(endpoint + '?' + params, { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) })
    if (!response.ok) return []
    const data = await response.json() as Forecast | Forecast[]
    const forecasts = Array.isArray(data) ? data : [data]
    return forecasts.length === areas.length ? forecasts : []
  } catch (error) {
    if (signal.aborted) throw error
    return []
  }
}

function hourlyPrecipitation(data: HourlyData, index: number): PrecipitationAmounts | undefined {
  const total = data.precipitation?.[index]
  if (total == null || !Number.isFinite(total) || total < 0) return
  if (total === 0) return { snowCm: 0, rainMm: 0, mixedMm: 0 }

  // ECMWF code 7 indicates a rain/snow mix.
  if (data.precipitation_type?.[index] === 7) return { snowCm: 0, rainMm: 0, mixedMm: total }

  const snowCm = data.snowfall?.[index]
  if (snowCm == null || !Number.isFinite(snowCm) || snowCm < 0) return
  // Open-Meteo converts 10 mm of snow water equivalent to 7 cm of snowfall.
  const snowWater = snowCm / 0.7
  const rainMm = Math.max(0, Math.round((total - snowWater) * 10) / 10)
  if (snowWater >= 0.05 && rainMm > 0) return { snowCm: 0, rainMm: 0, mixedMm: total }
  return { snowCm, rainMm, mixedMm: 0 }
}

function forecastHours(primary?: Forecast, extended?: Forecast, gfs?: Forecast): Hour[] {
  const hours = new Map<number, Hour>()
  for (const source of [primary, extended, gfs]) {
    const data = source?.hourly
    if (!Array.isArray(data?.time)) continue

    data.time.forEach((time, index) => {
      if (!Number.isFinite(time)) return
      const hour = hours.get(time) ?? { time, values: {} }
      for (const field of ['temperature_2m', 'precipitation', 'snowfall', ...extraFields] as const) {
        const value = data[field]?.[index]
        if (typeof value === 'number' && Number.isFinite(value)) hour.values[field] ??= value
      }
      hour.precipitation ??= hourlyPrecipitation(data, index)
      const speed = data.wind_speed_10m?.[index]
      const gust = data.wind_gusts_10m?.[index]
      if (hour.values.wind_speed_10m == null && typeof speed === 'number' && Number.isFinite(speed) && speed >= 0) {
        // Keep values from the same model together for this hour.
        for (const field of windFields) {
          const value = data[field]?.[index]
          if (typeof value === 'number' && Number.isFinite(value) && value >= 0) hour.values[field] = value
        }
      } else if (source === gfs && typeof gust === 'number' && Number.isFinite(gust) && gust >= 0) {
        hour.gfsGust = gust
      }
      hours.set(time, hour)
    })
  }
  return Array.from(hours.values()).sort((left, right) => left.time - right.time)
}

function values(hours: Hour[], field: Field) {
  const measurements: number[] = []
  for (const hour of hours) {
    const value = hour.values[field]
    if (value != null) measurements.push(value)
  }
  return measurements
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0)
}

function measure(hours: Hour[], field: Field, required: number, reduce: (measurements: number[]) => number) {
  const measurements = values(hours, field)
  return measurements.length >= required ? reduce(measurements) : null
}

function mean(values: number[]) {
  return sum(values) / values.length
}

function weatherHistoryStart(window: WeatherWindow) {
  return window.days === 0 ? window.start - 2 * daySeconds : osloMorning(new Date(window.start * 1000), -2)
}

function precipitationTotal(hours: Hour[], start: number, end: number): PrecipitationTotal | null {
  const firstFullHourEnd = (Math.ceil(start / hourSeconds) + 1) * hourSeconds
  const total: PrecipitationTotal = {
    snowCm: 0, rainMm: 0, mixedMm: 0, coveredHours: 0,
    expectedHours: Math.floor(end / hourSeconds) - Math.ceil(start / hourSeconds),
  }
  for (const { time, precipitation } of hours) {
    if (time < firstFullHourEnd || time > end || !precipitation) continue
    total.coveredHours++
    total.snowCm += precipitation.snowCm
    total.rainMm += precipitation.rainMm
    total.mixedMm += precipitation.mixedMm
  }
  return total.coveredHours ? total : null
}

function daylightForDate(forecast: Forecast | undefined, date: string): number | null {
  const daily = forecast?.daily
  const index = daily?.time?.findIndex(time =>
    Number.isFinite(time) && new Date(time * 1000).toISOString().slice(0, 10) === date,
  ) ?? -1
  const seconds = daily?.daylight_duration?.[index]
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 && seconds <= 86400 ? seconds : null
}

export function getTripChart(conditions: Conditions, window: WeatherWindow) {
  const start = weatherHistoryStart(window)
  const end = window.end
  const chartHours = conditions.weather.filter(hour => hour.time >= start && hour.time <= end)
  const temperatures = chartHours.filter(hour => hour.values.temperature_2m != null)
  const focus = temperatures.reduce<Hour | undefined>((nearest, hour) =>
    !nearest || Math.abs(hour.time - window.start) < Math.abs(nearest.time - window.start) ? hour : nearest, undefined,
  )
  const first = temperatures[0]?.time
  const last = temperatures[temperatures.length - 1]?.time
  const localTime = (hour: Hour) => osloTime.format(new Date(hour.time * 1000)).replace(' ', 'T')
  const series = (field: Field) => chartHours.map(hour => hour.values[field] ?? null)
  const chart: WeatherChartData = {
    hourly: {
      time: chartHours.map(localTime),
      temperature_2m: series('temperature_2m'),
      precipitation: series('precipitation'),
      wind_speed_10m: series('wind_speed_10m'),
      wind_gusts_10m: series('wind_gusts_10m'),
      wind_direction_10m: series('wind_direction_10m'),
    },
    gfsGusts: chartHours.map(hour => hour.gfsGust ?? null),
  }
  return {
    chart, start, end,
    focusTime: focus && Math.abs(focus.time - window.start) <= hourSeconds ? localTime(focus) : undefined,
    partial: first == null || last == null || first - start > hourSeconds || end - last > hourSeconds,
  }
}

function summarize(
  window: WeatherWindow,
  terrainElevation: number | undefined,
  primary?: Forecast,
  extended?: Forecast,
  fallback?: Forecast,
): Conditions | null {
  const hours = forecastHours(primary, extended, fallback)
  if (!hours.some(hour => Object.keys(hour.values).length)) return null

  const period = hours.filter(hour => hour.time >= window.start && hour.time < window.end)
  const expectedHours = Math.ceil(window.end / hourSeconds) - Math.ceil(window.start / hourSeconds)
  const needed = Math.ceil(expectedHours * 2 / 3)
  const wind = measure(period, 'wind_speed_10m', needed, mean)
  const temperature = measure(period, 'temperature_2m', needed, mean)

  const preceding = hours.filter(hour => hour.time < window.start && hour.time >= window.start - 24 * hourSeconds)
  const snowBefore = measure(preceding, 'snowfall', 24, sum)
  const snowfall = measure(period, 'snowfall', expectedHours, sum)
  const snowDepth = measure(period, 'snow_depth', needed, values => mean(values) * 100)
  const firstHour = Math.ceil(window.start / hourSeconds) * hourSeconds
  const initialDepth = period.find(hour => hour.time === firstHour)?.values.snow_depth

  const gusts = measure(period, 'wind_gusts_10m', needed, values => Math.max(...values))
  const freezing = measure(period, 'freezing_level_height', needed, mean)
  const rain = measure(period, 'rain', expectedHours, sum)
  const daylightInPeriod = measure(period, 'is_day', needed, mean)
  const date = osloDay.format(new Date(window.start * 1000))
  const daylightSeconds = daylightForDate(extended, date) ?? daylightForDate(fallback, date)
  const elevation = terrainElevation ?? primary?.elevation ?? extended?.elevation ?? fallback?.elevation ?? null

  // Snow cover and fresh snow contribute separately. Dampen the fresh-snow bonus
  // for thin cover and deduct for rain, wind and temperatures above freezing.
  const cover = Math.min(1, Math.max(0, (snowDepth ?? (snowBefore ?? 0) + (snowfall ?? 0)) / 60))
  const fresh = Math.min(1, ((snowBefore ?? 0) + (snowfall ?? 0) / tripDays * 0.4) / 25)
  const thawPenalty = freezing != null && elevation != null ? Math.min(8, Math.max(0, freezing - elevation) / 100) : 0
  const score = wind != null && temperature != null && (snowDepth != null || snowBefore != null || snowfall != null)
    ? Math.round(Math.max(0, Math.min(100,
      35 + 35 * cover + 23 * fresh * (0.35 + 0.65 * cover) +
      (daylightInPeriod ?? 0.5) * 7 - Math.max(0, wind - 4) * 2 -
      Math.max(0, (gusts ?? wind) - 12) * 1.2 - Math.max(0, temperature) * 3 -
      Math.min(20, (rain ?? 0) / tripDays * 2.5) - thawPenalty - (snowDepth == null ? 8 : 0)
    )))
    : null
  return {
    elevation, snowDepthAtStart: initialDepth == null ? null : initialDepth * 100,
    precipitationBefore: precipitationTotal(hours, weatherHistoryStart(window), window.start),
    precipitationDuring: precipitationTotal(hours, window.start, window.end),
    freezing, daylightSeconds, score, weather: hours,
    partial: period.filter(hour => hour.values.temperature_2m != null && hour.values.wind_speed_10m != null).length < expectedHours,
  }
}

const cache = new Map<string, { at: number; conditions: Conditions }>()
const cacheTtl = 20 * 60_000
const batchSize = 15

export async function getAreaConditions(areas: SkiArea[], window: WeatherWindow, signal: AbortSignal) {
  const key = (area: SkiArea) => [
    area.weatherPoint.latitude, area.weatherPoint.longitude, area.weatherPoint.elevation,
    window.days, Math.ceil(window.start / hourSeconds),
  ].join('/')
  const results = new Map<string, Conditions>()
  const now = Date.now()
  for (const [id, entry] of cache) {
    if (now - entry.at >= cacheTtl) cache.delete(id)
  }
  const missing = areas.filter(area => {
    const entry = cache.get(key(area))
    if (entry) results.set(area.id, entry.conditions)
    return !entry
  })
  // Keep points using the model's own elevation in separate requests.
  const batches: SkiArea[][] = []
  for (const useTerrainElevation of [true, false]) {
    const group = missing.filter(area => (area.weatherPoint.elevation != null) === useTerrainElevation)
    for (let start = 0; start < group.length; start += batchSize) batches.push(group.slice(start, start + batchSize))
  }
  for (const batch of batches) {
    const [primary, extended] = await Promise.all([
      window.days !== 7 ? requestForecast(batch, window, nordic, [...commonFields, ...precipitationFields], signal) : Promise.resolve([]),
      requestForecast(batch, window, null, [...commonFields, ...precipitationFields, ...extraFields], signal),
    ])
    const preliminary = batch.map((area, index) => summarize(window, area.weatherPoint.elevation, primary[index], extended[index]))
    const needsSupplement = batch.filter((_, index) => {
      const conditions = preliminary[index]
      return !conditions || conditions.partial || conditions.freezing == null ||
        conditions.snowDepthAtStart == null || conditions.daylightSeconds == null ||
        [conditions.precipitationBefore, conditions.precipitationDuring].some(total => !total || total.coveredHours < total.expectedHours) ||
        !conditions.weather.some(hour => hour.time >= window.end - hourSeconds && hour.values.temperature_2m != null)
    })
    const fallback = needsSupplement.length
      ? await requestForecast(needsSupplement, window, 'gfs_seamless', [...commonFields, ...precipitationFields, ...extraFields], signal)
      : []
    const supplements = new Map(needsSupplement.map((area, index) => [area.id, fallback[index]]))

    batch.forEach((area, index) => {
      const supplement = supplements.get(area.id)
      const conditions = supplement
        ? summarize(window, area.weatherPoint.elevation, primary[index], extended[index], supplement)
        : preliminary[index]
      if (conditions) {
        results.set(area.id, conditions)
        cache.set(key(area), { at: Date.now(), conditions })
      }
    })
  }
  return results
}
