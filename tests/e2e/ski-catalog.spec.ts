import { expect, test } from '@playwright/test'
import { catalogSchema } from '../../src/tools/where-to-go/catalog'

test('shared ski catalog provides areas without private descriptions or raw features', async ({ request }) => {
  const response = await request.get('/ski-areas.json')
  expect(response.ok()).toBeTruthy()
  const data = await response.json()
  const areas = catalogSchema.parse(data)
  expect(data).toEqual(areas)
  expect(areas.some(area => area.sectionId === 'romsdalen')).toBeTruthy()
  expect(areas.flatMap(area => area.tours).every(tour => tour.description === null)).toBeTruthy()
})
