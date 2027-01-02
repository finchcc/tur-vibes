import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import type { Feature, LineString, MultiLineString, Position } from 'geojson'
import { getDistanceMeters, samplePointsAlongPath } from '../src/lib/geo'
import { sections } from '../src/tools/where-to-go/areas'
import { catalogSchema, type SkiArea } from '../src/tools/where-to-go/catalog'

type Tour = SkiArea['tours'][number]
type RouteProperties = {
  sourceId: string
  shapeAttributes: Record<string, string | number | null>
  candidates: {
    root: string | null
    start: boolean
    article?: { id: string; title: string; url: string } | null
  }[]
}
type Route = Feature<LineString | MultiLineString, RouteProperties>
type RouteSample = {
  point: SkiArea['weatherPoint']
  line: SkiArea['weatherPoint'][]
  tour: Tour | null
  uphill: boolean
  distance: number
}

function coordinates(position: Position) {
  return { longitude: position[0], latitude: position[1] }
}

function articleTour(route: Route, descriptions: Map<string, string>): Tour | null {
  const { candidates, shapeAttributes: fields, sourceId } = route.properties
  const verified = candidates.filter(({ root, article }) => {
    if (!article?.title || !/^https:\/\/(?:www\.)?friflyt\.no\/topptur\//.test(article.url)) return false
    const [region, mountain] = (root ?? '').split('.').map(Number)
    switch (sourceId) {
      case '120106385':
        return region === fields.OMRÅDE_NR && mountain === fields.FJELL_NR
      case '120142443':
        return region === fields.OMRÅDENUM && mountain === fields.FJELLNUMME
      case '120142728':
        return region === fields.OMRÅDENR && mountain === fields.FJELLNR
      default:
        return true
    }
  })
  const articles = new Map(verified.flatMap(({ article }) => article ? [[article.id, article] as const] : []))
  if (articles.size !== 1) return null

  const [article] = articles.values()
  const name = article.id === '71127952'
    ? 'Kirketaket (Kyrkjetaket)'
    : article.title.replace(/^Turbeskrivelse[:\s]+/i, '').trim()
  return { id: article.id, name, url: article.url, description: descriptions.get(article.id) ?? null }
}

function namedRoute(route: Route): Tour | null {
  const { Name, TUR, TURNUMMER } = route.properties.shapeAttributes
  const label = typeof TURNUMMER === 'string' && TURNUMMER.startsWith('Traverser') ? TURNUMMER : Name ?? TUR
  if (typeof label !== 'string' || !label.trim()) return null

  const name = label.replace(/^Traverser\s*-\s*/i, '').replace(/\s*\([ON]\)\s*$/i, '').trim()
  return { id: name, name, url: null, description: null }
}

function getRouteSample(route: Route, descriptions: Map<string, string>): Omit<RouteSample, 'distance'> | null {
  if (route.properties.shapeAttributes.TYPE === 'Fjellskitur') return null
  const lines = route.geometry.type === 'LineString' ? [route.geometry.coordinates] : route.geometry.coordinates
  const line = lines.reduce<Position[]>((longest, current) => current.length > longest.length ? current : longest, [])
  if (line.length < 2) return null

  const fields = route.properties.shapeAttributes
  const uphill = fields.NEDKØYRIN != null
    ? fields.NEDKØYRIN === 0
    : fields.RETNING === 'OPP' || fields.RETNING === 1 || (!fields.RETNING && route.properties.candidates.some(candidate => candidate.start))
  const elevated = line.filter(position => Number.isFinite(position[2]) && position[2] > 0)
  const point = elevated.length
    ? elevated.reduce((highest, current) => current[2] > highest[2] ? current : highest)
    : line[Math.floor((line.length - 1) * (uphill ? 0.8 : 0.5))]
  return { point: coordinates(point), line: line.map(coordinates), uphill, tour: articleTour(route, descriptions) ?? namedRoute(route) }
}

export function buildSkiCatalog(features: Route[], descriptions: Map<string, string>): SkiArea[] {
  const seeds = sections.flatMap(section => section.areas.map((area, index) => ({
    ...area,
    id: section.id + '-' + index,
    section,
    routes: [] as RouteSample[],
  })))
  for (const route of features) {
    const sample = getRouteSample(route, descriptions)
    if (!sample || !Number.isFinite(sample.point.latitude) || !Number.isFinite(sample.point.longitude)) continue

    const matching = seeds.flatMap(seed => {
      if (seed.section.sourceId !== route.properties.sourceId) return []
      if (seed.section.sourceId === '144604708' && seed.section.region !== (sample.point.latitude >= 65 ? 'north' : 'south')) return []
      const distance = getDistanceMeters(seed.road, sample.point)
      return distance <= seed.radiusKm * 1000 ? [{ seed, distance }] : []
    }).sort((left, right) => left.distance - right.distance)
    const match = matching.find(({ seed }) => sample.tour && sample.tour.id === seed.preferredTour) ?? matching[0]
    if (match) match.seed.routes.push({ ...sample, distance: match.distance })
  }

  return seeds.filter(seed => seed.routes.length > 0).map(seed => {
    const routes = seed.routes.sort((left, right) =>
      Number(right.tour?.id === seed.preferredTour && !!seed.preferredTour) - Number(left.tour?.id === seed.preferredTour && !!seed.preferredTour) ||
      Number(right.uphill) - Number(left.uphill) || left.distance - right.distance,
    )
    const tours = new Map<string, Tour>()
    for (const route of routes) {
      if (route.tour && !tours.has(route.tour.id)) tours.set(route.tour.id, route.tour)
    }
    const representative = routes[0]
    const alternative = routes.find(route => route.uphill && route.tour?.id !== representative.tour?.id) ??
      routes.find(route => getDistanceMeters(route.point, representative.point) >= 750)
    const weatherSamples = samplePointsAlongPath(representative.line, 9)
    return {
      id: seed.id,
      sectionId: seed.section.id,
      name: seed.name,
      road: seed.road,
      weatherPoint: weatherSamples[representative.uphill ? 2 : 4],
      weatherSamples,
      weatherAlternatives: alternative ? samplePointsAlongPath(alternative.line, 9) : undefined,
      routeCount: routes.length,
      tours: [...tours.values()].slice(0, 3),
    }
  })
}

type FriflytIndex = { source?: { properties?: { link?: { id?: string; shortTitle?: string } }[] }[] }

function getDescriptions(index: FriflytIndex): Map<string, string> {
  const descriptions = new Map<string, string>()
  for (const source of index.source ?? []) {
    for (const { link } of source.properties ?? []) {
      if (!link?.id || typeof link.shortTitle !== 'string') continue
      const value = link.shortTitle.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      if (value && !descriptions.has(link.id)) {
        descriptions.set(link.id, value.length > 320 ? value.slice(0, 320).replace(/\s+\S*$/, '') + '…' : value)
      }
    }
  }
  return descriptions
}

function isLocalRequest(request: IncomingMessage) {
  const loopback = /^(?:127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/
  const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i
  return loopback.test(request.socket.remoteAddress ?? '') && localHost.test(request.headers.host ?? '') &&
    (!request.headers['sec-fetch-site'] || request.headers['sec-fetch-site'] === 'same-origin')
}

export function whereToGoCatalogPlugin(): Plugin {
  let root: string
  let catalog: Promise<string> | undefined
  let sharedCatalog: Promise<string> | undefined
  let useExternalCatalog = false
  const asset = 'ski-areas.json'

  async function loadCatalog(includeDescriptions: boolean) {
    const directory = resolve(root, 'private-friflyt')
    const [routes, mapIndex] = await Promise.all([
      readFile(resolve(directory, 'ski-routes.geojson'), 'utf8'),
      !includeDescriptions ? '{}' : readFile(resolve(directory, 'mapdata.json'), 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error
        return '{}'
      }),
    ])
    const collection = JSON.parse(routes.replace(/^\uFEFF/, '')) as { features: Route[] }
    const index = JSON.parse(mapIndex.replace(/^\uFEFF/, '')) as FriflytIndex
    return JSON.stringify(catalogSchema.parse(buildSkiCatalog(collection.features, getDescriptions(index))))
  }

  async function serve(request: IncomingMessage, response: ServerResponse, shared = false) {
    response.setHeader('Cache-Control', 'no-store')
    if (request.method !== 'GET' || (!shared && !isLocalRequest(request))) {
      response.statusCode = 404
      response.end()
      return
    }

    try {
      const body = shared
        ? await (sharedCatalog ??= loadCatalog(false))
        : await (catalog ??= loadCatalog(true))
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.end(body)
    } catch (error) {
      if (shared) sharedCatalog = undefined
      else catalog = undefined
      response.statusCode = (error as { code?: string }).code === 'ENOENT' ? 404 : 500
      response.end()
    }
  }

  return {
    name: 'where-to-go-catalog',
    configResolved(config) {
      root = config.root
      useExternalCatalog = Boolean(config.env.VITE_WHERE_TO_GO_CATALOG_URL)
    },
    async generateBundle() {
      if (useExternalCatalog) return
      try {
        this.emitFile({ type: 'asset', fileName: asset, source: await loadCatalog(false) })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        this.warn('Missing private-friflyt/ski-routes.geojson. Ski search will be unavailable.')
      }
    },
    configureServer(server) {
      if (!useExternalCatalog) {
        server.middlewares.use('/' + asset, (req, res) => serve(req, res, true))
      }
      server.middlewares.use('/api/where-to-go/catalog', (req, res) => serve(req, res))
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/where-to-go/catalog', (req, res) => serve(req, res))
    },
  }
}
