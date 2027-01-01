import type { LatLng } from '../../lib/types'
import type { GeolocationSample } from '../../state/geoLocation/geoLocationSample'
import type { SkiArea } from './catalog'

const alesund = { latitude: 62.473, longitude: 6.155 }
const endpoint = 'https://www.vegvesen.no/ws/no/vegvesen/ruteplan/routingservice_v3_0/open/routingservice/api/Route/best'
const routeCache = new Map<string, { at: number; duration: number }>()

export type Origin = { point: LatLng; name: string }
export type DriveTime = { seconds: number | null; issue?: 'no-route' | 'service' }

export async function getOrigin(userPosition: GeolocationSample | null, usePosition: boolean): Promise<Origin> {
  const fallback = { point: alesund, name: 'Ålesund' }
  if (!usePosition || !navigator.geolocation) return fallback
  const permission = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null)
  if (permission?.state === 'denied') return fallback

  // Use a recent position already obtained for the map, otherwise ask for one fix.
  const position = userPosition && Date.now() - userPosition.timestamp <= 60_000
    ? userPosition
    : await new Promise<LatLng | null>(resolve => {
      const timer = setTimeout(() => resolve(null), 5500)
      const finish = (point: LatLng | null) => {
        clearTimeout(timer)
        resolve(point)
      }
      navigator.geolocation.getCurrentPosition(
        result => finish(result.coords),
        () => finish(null),
        { maximumAge: 60_000, timeout: 5000 },
      )
    })
  return position ? { point: position, name: 'Din posisjon' } : fallback
}

export async function getDriveTimes(origin: LatLng, areas: SkiArea[], signal: AbortSignal): Promise<DriveTime[]> {
  const coordinate = (point: LatLng) => point.longitude.toFixed(3) + ',' + point.latitude.toFixed(3)
  const from = coordinate(origin)
  const durations: DriveTime[] = []
  const workers = Math.min(3, areas.length)
  await Promise.all(Array.from({ length: workers }, async (_, worker) => {
    for (let index = worker; index < areas.length; index += workers) {
      durations[index] = await getDriveTime(from, coordinate(areas[index].road), signal)
    }
  }))
  return durations
}

type RouteResponse = {
  code?: number
  routes?: { isObstructed?: boolean; statistic?: { totalTime?: number }; features?: { properties?: { time?: number } }[] }[]
}

function durationForRoute(route: NonNullable<RouteResponse['routes']>[number]) {
  if (route.isObstructed) return null
  const minutes = route.statistic?.totalTime
  // The route summary is in minutes, segment travel times are in seconds.
  if (typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0) return minutes * 60
  const segments = route.features?.map(segment => segment.properties?.time) ?? []
  if (!segments.length || !segments.every((seconds): seconds is number =>
    typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0,
  )) return null
  const total = segments.reduce((sum, seconds) => sum + seconds, 0)
  return total > 0 ? total : null
}

function retryDelay(headers: Headers) {
  const retryAfter = headers.get('Retry-After')
  if (retryAfter == null) return 650
  const seconds = Number(retryAfter)
  const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now()
  return Number.isFinite(milliseconds) ? Math.max(650, milliseconds) : 650
}

async function getDriveTime(origin: string, destination: string, signal: AbortSignal): Promise<DriveTime> {
  if (origin === destination) return { seconds: 0 }
  const params = new URLSearchParams({
    InputSRS: 'EPSG_4326',
    Stops: origin + ';' + destination,
  })
  const url = endpoint + '?' + params
  const cached = routeCache.get(url)
  if (cached && Date.now() - cached.at < 15 * 60_000) return { seconds: cached.duration }

  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted()
    let delay = 650
    try {
      const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(attempt === 0 ? 18000 : 14000)]) })
      const data = await response.json().catch(() => null) as RouteResponse | null
      signal.throwIfAborted()
      if (response.ok && Array.isArray(data?.routes)) {
        const times = data.routes.map(durationForRoute).filter((time): time is number => time != null)
        if (!times.length) return { seconds: null, issue: 'no-route' }
        const duration = Math.min(...times)
        if (routeCache.size >= 64) routeCache.clear()
        routeCache.set(url, { at: Date.now(), duration })
        return { seconds: duration }
      }
      const code = data?.code ?? 0
      if (code === 9005 || (code >= 9200 && code < 9300)) return { seconds: null, issue: 'no-route' }
      const retryable = response.ok || response.status === 408 || response.status === 429 ||
        response.status >= 500 || code === 9008 || code === 9009
      if (!retryable) {
        return { seconds: null, issue: 'service' }
      }
      delay = retryDelay(response.headers)
    } catch (error) {
      if (signal.aborted) throw error
    }
    if (attempt === 0 && delay <= 4000) await new Promise(resolve => setTimeout(resolve, delay))
    else break
  }
  return { seconds: null, issue: 'service' }
}
