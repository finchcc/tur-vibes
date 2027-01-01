import { fetchElevations } from '../../lib/elevation'
import type { LatLng } from '../../lib/types'
import type { SkiArea } from './catalog'

export const preferredWeatherElevation = { min: 300, target: 550, max: 800 }
export const upperWeatherElevation = { min: 800, target: 1000, max: 1200 }
const terrainCache = new Map<string, number>()
const batchSize = 36
const maxConcurrentBatches = 4

function key(point: LatLng) {
  return point.latitude.toFixed(5) + ',' + point.longitude.toFixed(5)
}

async function loadElevations(points: LatLng[], signal: AbortSignal) {
  const missing = new Map<string, LatLng>()
  for (const point of points) {
    const id = key(point)
    if (!terrainCache.has(id)) missing.set(id, point)
  }

  const entries = Array.from(missing)
  const batches: Promise<void>[] = []
  for (let index = 0; index < entries.length; index += batchSize) {
    signal.throwIfAborted()
    const batch = entries.slice(index, index + batchSize)
    batches.push(fetchElevations(
      batch.map(([, point]) => point),
      AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    ).then(elevations => {
      if (elevations.length !== batch.length) return
      batch.forEach(([id], position) => {
        const elevation = elevations[position]
        if (elevation != null) terrainCache.set(id, elevation)
      })
    }).catch(() => {
      // Forecasts can still use the route's default point and the model's elevation.
    }))
    if (batches.length === maxConcurrentBatches) {
      await Promise.all(batches)
      batches.length = 0
    }
  }
  await Promise.all(batches)
  signal.throwIfAborted()
}

function closestPoint(
  points: LatLng[],
  target: number,
  best?: SkiArea['weatherPoint'],
  min = 0,
  max = Infinity,
) {
  for (const point of points) {
    const elevation = terrainCache.get(key(point))
    if (elevation == null || elevation < min || elevation > max) continue
    if (best?.elevation == null || Math.abs(elevation - target) < Math.abs(best.elevation - target)) {
      best = { ...point, elevation }
    }
  }
  return best
}

export async function resolveWeatherAreas(areas: SkiArea[], signal: AbortSignal): Promise<SkiArea[]> {
  await loadElevations(areas.reduce<LatLng[]>((points, area) => points.concat(area.weatherSamples ?? []), []), signal)
  const primary = areas.map(area => closestPoint(area.weatherSamples ?? [], preferredWeatherElevation.target, area.weatherPoint))
  const alternatives = areas.map((area, index) => {
    const elevation = primary[index]?.elevation
    const { min, max } = preferredWeatherElevation
    return elevation == null || elevation < min || elevation > max ? area.weatherAlternatives ?? [] : []
  })
  await loadElevations(alternatives.reduce<LatLng[]>((points, group) => points.concat(group), []), signal)
  return areas.map((area, index) => ({
    ...area,
    weatherPoint: closestPoint(alternatives[index], preferredWeatherElevation.target, primary[index]) ?? area.weatherPoint,
  }))
}

export async function resolveUpperWeatherAreas(areas: SkiArea[], signal: AbortSignal): Promise<SkiArea[]> {
  const pointsFor = (area: SkiArea) => {
    const primary = area.weatherSamples ?? []
    const alternative = area.weatherAlternatives ?? []
    return alternative.some(point => key(point) === key(area.weatherPoint))
      ? [alternative, primary]
      : [primary, alternative]
  }
  const candidates = areas.map(area => pointsFor(area))
  const select = (area: SkiArea, points: LatLng[]) => {
    const { min, target, max } = upperWeatherElevation
    return closestPoint(points, target, undefined, Math.max(min, (area.weatherPoint.elevation ?? 0) + 1), max)
  }

  await loadElevations(candidates.reduce<LatLng[]>((points, [primary]) => points.concat(primary), []), signal)
  const primary = areas.map((area, index) => select(area, candidates[index][0]))
  await loadElevations(candidates.reduce<LatLng[]>((points, [, alternative], index) =>
    primary[index] ? points : points.concat(alternative), []), signal)

  const upper: SkiArea[] = []
  areas.forEach((area, index) => {
    const weatherPoint = primary[index] ?? select(area, candidates[index][1])
    if (weatherPoint) upper.push({ ...area, weatherPoint })
  })
  return upper
}
