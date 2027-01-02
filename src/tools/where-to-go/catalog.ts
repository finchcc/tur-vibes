import { z } from 'zod'

export const pointSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
})

const tourSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.url({ protocol: /^https$/, hostname: /^(www\.)?friflyt\.no$/ }).nullable(),
  description: z.string().nullable(),
})

export const skiAreaSchema = z.object({
  id: z.string(),
  sectionId: z.string(),
  name: z.string(),
  road: pointSchema.extend({ name: z.string() }),
  weatherPoint: pointSchema.extend({ elevation: z.number().optional() }),
  weatherSamples: z.array(pointSchema).optional(),
  weatherAlternatives: z.array(pointSchema).optional(),
  routeCount: z.number().int().positive(),
  tours: z.array(tourSchema),
})

export const catalogSchema = z.array(skiAreaSchema).min(1)
export type SkiArea = z.infer<typeof skiAreaSchema>

export async function fetchSkiCatalog(signal: AbortSignal): Promise<SkiArea[]> {
  const localDev = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const url = import.meta.env.VITE_WHERE_TO_GO_CATALOG_URL ||
    (localDev ? '/api/where-to-go/catalog' : import.meta.env.BASE_URL + 'ski-areas.json')
  const response = await fetch(url, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('Could not load the ski catalog')
  return catalogSchema.parse(await response.json())
}
