import { fetchSnowDepthForecast, type SnowDepthForecast } from '../../lib/snow'
import type { GeolocationSample } from '../../state/geoLocation/geoLocationSample'
import type { SkiArea } from './catalog'
import { getDriveTimes, getOrigin, type DriveTime } from './driving'
import { getAreaConditions, getTripChart, getWeatherWindow, type Conditions, type Horizon, type WeatherWindow } from './forecast'
import { getVarsomWarnings, type VarsomSummary } from './varsom'
import { resolveUpperWeatherAreas, resolveWeatherAreas } from './weather-points'

type RankedConditions = Conditions & { score: number }

type UpperSnow = {
  elevation: number | null
  depth: SnowDepthForecast | null
  conditions: Conditions | null
  tripChart: ReturnType<typeof getTripChart> | null
}

export type Recommendation = {
  area: SkiArea
  conditions: RankedConditions
  bestWeather: boolean
  depth: SnowDepthForecast | null
  upperSnow: UpperSnow | null
  varsom: VarsomSummary
  drive: DriveTime
  tripChart: ReturnType<typeof getTripChart>
}

export type SearchResults = {
  window: WeatherWindow
  recommendations: Recommendation[]
}

const maxResults = 8

function readSnowDepth(area: SkiArea, now: Date, window: WeatherWindow, signal: AbortSignal) {
  return fetchSnowDepthForecast(
    area.weatherPoint, now, new Date(window.start * 1000),
    AbortSignal.any([signal, AbortSignal.timeout(6000)]),
  ).catch(() => null)
}

async function readUpperSnow(areas: SkiArea[], now: Date, window: WeatherWindow, signal: AbortSignal) {
  const upperAreas = await resolveUpperWeatherAreas(areas, signal)
  const [forecasts, depths] = await Promise.all([
    getAreaConditions(upperAreas, window, signal),
    Promise.all(upperAreas.map(area => readSnowDepth(area, now, window, signal))),
  ])
  return new Map(upperAreas.map((area, index) => {
    const conditions = forecasts.get(area.id) ?? null
    const tripChart = conditions ? getTripChart(conditions, window) : null
    return [area.id, {
      elevation: area.weatherPoint.elevation ?? null,
      depth: depths[index],
      conditions,
      tripChart: tripChart?.chart.hourly.temperature_2m.some(value => value != null) ? tripChart : null,
    }]
  }))
}

export async function searchSkiAreas(
  areas: SkiArea[],
  days: Horizon,
  userPosition: GeolocationSample | null,
  usePosition: boolean,
  signal: AbortSignal,
): Promise<SearchResults> {
  const now = new Date()
  const window = getWeatherWindow(now, days)
  const [weather, origin] = await Promise.all([
    resolveWeatherAreas(areas, signal).then(async resolvedAreas => ({
      areas: resolvedAreas,
      conditions: await getAreaConditions(resolvedAreas, window, signal),
    })),
    getOrigin(userPosition, usePosition),
  ])
  signal.throwIfAborted()

  const candidates: Pick<Recommendation, 'area' | 'conditions'>[] = []
  for (const area of weather.areas) {
    const forecast = weather.conditions.get(area.id)
    if (forecast?.score != null) candidates.push({ area, conditions: { ...forecast, score: forecast.score } })
  }
  candidates.sort((left, right) =>
    right.conditions.score - left.conditions.score || left.area.name.localeCompare(right.area.name, 'nb'),
  )
  // Compare ski conditions before considering the route from the user's origin.
  const shortlist = candidates.slice(0, maxResults)
  const shortlistedAreas = shortlist.map(result => result.area)
  const [driveTimes, snowDepths, upperSnow, varsom] = await Promise.all([
    getDriveTimes(origin.point, shortlistedAreas, signal),
    Promise.all(shortlistedAreas.map(area => readSnowDepth(area, now, window, signal))),
    readUpperSnow(shortlistedAreas, now, window, signal),
    Promise.all(shortlistedAreas.map(area => getVarsomWarnings(area.weatherPoint, now, signal))),
  ])
  signal.throwIfAborted()

  const recommendations = shortlist.map((result, index) => ({
    ...result, bestWeather: index === 0, depth: snowDepths[index], drive: driveTimes[index],
    upperSnow: upperSnow.get(result.area.id) ?? null,
    varsom: varsom[index],
    tripChart: getTripChart(result.conditions, window),
  }))
  recommendations.sort((left, right) => {
    if (left.drive.seconds == null && right.drive.seconds == null) return right.conditions.score - left.conditions.score
    return (left.drive.seconds ?? Infinity) - (right.drive.seconds ?? Infinity) || right.conditions.score - left.conditions.score
  })

  return {
    window,
    recommendations,
  }
}
