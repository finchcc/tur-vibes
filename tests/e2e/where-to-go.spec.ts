import { expect, test } from '@playwright/test'
import type { SkiArea } from '../../src/tools/where-to-go/catalog'

const catalog: SkiArea[] = [
  {
    id: 'isfjorden', sectionId: 'romsdalen', name: 'Åndalsnes og Isfjorden',
    road: { name: 'Åndalsnes', latitude: 62.571, longitude: 7.689 },
    weatherPoint: { latitude: 62.611, longitude: 7.907 },
    weatherSamples: [
      { latitude: 62.590, longitude: 7.840 },
      { latitude: 62.600, longitude: 7.865 },
      { latitude: 62.611, longitude: 7.907 },
    ],
    routeCount: 19,
    tours: [{
      id: '71127952', name: 'Kirketaket (Kyrkjetaket)',
      url: 'https://www.friflyt.no/topptur/skiturer-romsdalen/turbeskrivelse-kirketaket',
      description: 'En toppturklassiker ved Isfjorden.',
    }],
  },
  {
    id: 'innfjorden', sectionId: 'romsdalen', name: 'Innfjorden og Måndalen',
    road: { name: 'Innfjorden', latitude: 62.526, longitude: 7.488 },
    weatherPoint: { latitude: 62.51, longitude: 7.48 },
    weatherSamples: [{ latitude: 62.51, longitude: 7.48 }],
    weatherAlternatives: [{ latitude: 62.505, longitude: 7.482 }],
    routeCount: 10,
    tours: [],
  },
  {
    id: 'senja', sectionId: 'troms', name: 'Senja',
    road: { name: 'Skaland', latitude: 69.447, longitude: 17.297 },
    weatherPoint: { latitude: 69.43, longitude: 17.3 },
    routeCount: 24,
    tours: [],
  },
]

test('selects Friflyt areas, compares weather and sorts the shortlist by road time', async ({ page, context }) => {
  const today = new Date('2027-01-05T12:00:00Z')
  const arrival = Date.parse('2027-01-08T07:00:00Z') / 1000
  const firstSkiDayEndsAt = Date.parse('2027-01-09T07:00:00Z') / 1000
  await page.clock.setFixedTime(today)
  await context.clearPermissions()
  await page.route('**/api/where-to-go/catalog', route => route.fulfill({ json: catalog }))
  await page.route('https://ws.geonorge.no/hoydedata/v1/punkt?*', route => {
    const coordinates = JSON.parse(new URL(route.request().url()).searchParams.get('punkter') ?? '[]') as [number, number][]
    const heights = new Map([[62.590, 235], [62.600, 560], [62.611, 1169], [62.51, 815], [62.505, 610]])
    return route.fulfill({ json: { punkter: coordinates.map(([x, y]) => ({ x, y, z: heights.get(y) ?? null })) } })
  })
  await page.route('https://services.xgeo.no/**', route => {
    const request = JSON.parse(new URL(route.request().url()).searchParams.get('request') ?? '{}') as {
      x: number; startDateTime: string; endDateTime: string
    }
    expect(request.startDateTime).toBe('2027-01-05')
    const days = (Date.parse(request.endDateTime) - Date.parse(request.startDateTime)) / 86400000 + 1
    const upper = request.x === 136487
    const values = Array.from({ length: days }, (_, index) => {
      if (index === 0) return upper ? 150 : 96
      if (request.x === 113400) return -9999
      return upper ? 142 : 92
    })
    return route.fulfill({
      json: { ErrorMessage: null, MapGridValue: values, MASL: upper ? 1030 : 550, TimeResolution: 1440, NoDataValue: -9999, Unit: 'cm' },
    })
  })
  await page.route('https://api01.nve.no/**/AvalancheWarningByCoordinates/Simple/**', route => {
    const path = new URL(route.request().url()).pathname
    expect(path).toMatch(/\/1\/2027-01-05\/2027-01-07$/)
    if (path.includes('/69.4300/')) return route.fulfill({ json: [] })
    const grades = path.includes('/62.6000/') ? [2, 3, 4] : [2, 0, 0]
    const warnings = grades.map((grade, index) => ({
      RegionName: 'Romsdal',
      DangerLevel: String(grade),
      ValidFrom: '2027-01-0' + (5 + index) + 'T00:00:00',
      PublishTime: '2027-01-04T15:00:00',
    }))
    return route.fulfill({ json: warnings })
  })
  await page.route('https://api.open-meteo.com/v1/forecast?*', route => {
    const params = new URL(route.request().url()).searchParams
    const pastDays = Number(params.get('past_days'))
    const days = pastDays + Number(params.get('forecast_days'))
    const start = (Math.floor(today.getTime() / 86400000) - pastDays) * 86400
    const time = Array.from({ length: days * 24 }, (_, index) => start + index * 3600)
    const dates = Array.from({ length: days }, (_, index) => start + index * 86400)
    const locations = (params.get('latitude') ?? '').split(',')
    const response = locations.map(latitude => {
      const best = Number(latitude) === 62.600
      const upper = Number(latitude) === 62.611
      const values = (value: number) => time.map(() => value)
      return {
        elevation: 1100,
        hourly: {
          time,
          temperature_2m: values(upper ? -11 : best ? -4 : 0),
          precipitation: time.map(hour => upper ? 2 : best && hour === arrival + 3600 ? 4 : best && hour === arrival + 7200 ? 2 : 1),
          snowfall: time.map(hour => upper ? 1.4 : best && hour === arrival + 3600 ? 0 : best ? 0.7 : 0.1),
          precipitation_type: time.map(hour => best && hour === arrival + 7200 ? 7 : null),
          rain: values(0),
          snow_depth: time.map(hour => upper ? 1.2 : best ? (hour < firstSkiDayEndsAt ? 0.6 : 1.2) : 0.5),
          freezing_level_height: params.get('models') === 'gfs_seamless'
            ? time.map((_, index) => index % 2 === 0 ? 600 : 680)
            : time.map(() => null),
          wind_speed_10m: values(best ? 4 : 8),
          wind_gusts_10m: values(best ? (params.get('models') === 'gfs_seamless' ? 7.7 : 19.2) : 14),
          wind_direction_10m: values(30),
          is_day: values(0),
        },
        daily: { time: dates, daylight_duration: dates.map(() => best ? 18420 : 0) },
      }
    })
    return route.fulfill({ json: response.length === 1 ? response[0] : response })
  })
  let attemptsForAndalsnes = 0
  await page.route('https://www.vegvesen.no/**/api/Route/best?*', route => {
    const [origin, destination] = new URL(route.request().url()).searchParams.get('Stops')?.split(';') ?? []
    expect(origin).toBe('6.155,62.473')
    if (destination === '7.689,62.571' && ++attemptsForAndalsnes === 1) {
      return route.fulfill({ status: 429, headers: { 'Retry-After': '0' }, json: { code: 9008 } })
    }
    if (destination === '17.297,69.447') return route.fulfill({ status: 404, json: { code: 9005 } })
    const totalTime = destination === '7.488,62.526' ? 60 : 26 * 60
    return route.fulfill({ json: { routes: [{ statistic: { totalTime } }] } })
  })

  await page.goto('/')
  await page.getByTestId('menu-button').click()
  await page.getByRole('button', { name: 'Where to go' }).click()
  const dialog = page.getByRole('dialog', { name: 'Where to go' })
  await expect(dialog).toBeVisible()

  const all = dialog.getByRole('checkbox', { name: /Velg alle områder/ })
  const north = dialog.getByRole('checkbox', { name: 'Nord-Norge' })
  const south = dialog.getByRole('checkbox', { name: 'Sør-Norge' })
  const romsdalen = dialog.getByRole('checkbox', { name: 'Romsdalen', exact: true })
  await all.check()
  await expect(south).toBeChecked()
  await expect(north).toBeChecked()
  await north.uncheck()
  await expect(all).toHaveAttribute('aria-checked', 'mixed')
  await dialog.getByLabel('Vis områder i Romsdalen').click()
  const innfjorden = dialog.getByRole('checkbox', { name: 'Innfjorden og Måndalen' })
  await innfjorden.uncheck()
  await expect(romsdalen).toHaveAttribute('aria-checked', 'mixed')
  await innfjorden.check()

  await dialog.getByText('Om 3 dager', { exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Bruk posisjonen min til kjøretid' }).uncheck()
  const forecast = page.waitForRequest(request =>
    request.url().includes('open-meteo.com/v1/forecast') && !new URL(request.url()).searchParams.has('models'),
  )
  await dialog.getByRole('button', { name: 'Finn skiturer' }).click()
  const forecastParams = new URL((await forecast).url()).searchParams
  expect(forecastParams.get('forecast_days')).toBe('7')
  expect(forecastParams.get('latitude')).toBe('62.60000,62.50500')
  expect(forecastParams.get('elevation')).toBe('560.0,610.0')

  const results = dialog.getByRole('article')
  await expect(results).toHaveCount(2)
  await expect(results.first()).toContainText('Innfjorden og Måndalen')
  await expect(results.first()).toContainText('1 t')
  await expect(results.first()).toContainText('Værpunkt ca. 610 moh.')
  await expect(results.last()).toContainText('Best forventet føre')
  await expect(results.last()).toContainText('Kirketaket (Kyrkjetaket)')
  await expect(results.last()).toContainText('En toppturklassiker ved Isfjorden.')
  await expect(results.last()).toContainText('26 t')
  expect(attemptsForAndalsnes).toBe(2)
  await expect(results.last()).toContainText('640 moh.')
  await expect(results.last()).toContainText('Værpunkt ca. 560 moh.')
  await expect(results.last()).toContainText('96 cm')
  const snowSummary = results.last().getByRole('region', { name: 'Snødybde og nedbør' })
  await expect(snowSummary).toContainText('Lavt værpunkt · 560 moh.')
  await expect(snowSummary).toContainText('Snødybde i dag 96 cm · Ankomstdagen 92 cm')
  await expect(results.first()).toContainText('Snødybde i dag 96 cm · Ankomstdagen Ukjent')
  await expect(snowSummary).toContainText('To døgn før · 33,6 cm snø')
  await expect(snowSummary).toContainText('Ankomst + 2 døgn · 49 cm snø · 4 mm regn · 2 mm mulig sludd')
  await expect(snowSummary).toContainText(/Høyt værpunkt · 1\s?169 moh\./)
  await expect(snowSummary).toContainText('Snødybde i dag 150 cm · Ankomstdagen 142 cm')
  await expect(snowSummary).not.toContainText('Modellterreng i seNorge')
  await expect(snowSummary).toContainText('Ankomst + 2 døgn · 100,8 cm snø')
  await expect(results.last()).toContainText('På ankomstdagen er det 5 t 7 min dagslys.')
  await expect(results.first()).toContainText('0 min dagslys')
  await expect(dialog.getByRole('slider', { name: /Temperatur, nedbør og vind/ })).toHaveCount(2)
  await expect(results.first().getByRole('slider')).toHaveAttribute('aria-valuemax', '240')
  await expect(results.last().getByRole('slider')).toHaveAttribute('aria-valuemax', '240')
  await expect(results.first()).toContainText('Ankomst 8. jan. kl. 08:00')
  await expect(results.last()).toContainText('Ankomst 8. jan. kl. 08:00')
  await expect(results.last()).toContainText('6. jan. kl. 08:00 – 11. jan. kl. 08:00')
  const graph = results.last().getByRole('region', { name: 'Værgraf for Åndalsnes og Isfjorden' })
  const low = graph.getByRole('button', { name: '560 moh.' })
  const high = graph.getByRole('button', { name: /1\s?169 moh\./ })
  await expect(low).toHaveAttribute('aria-pressed', 'true')
  await high.click()
  await expect(high).toHaveAttribute('aria-pressed', 'true')
  await expect(graph.getByRole('slider')).toHaveAttribute('aria-valuetext', /-11 degrees/)
  await low.click()
  await expect(graph.getByRole('slider')).toHaveAttribute('aria-valuetext', /-4 degrees/)
  await results.last().getByRole('slider').press('ArrowRight')
  await expect(results.last()).toContainText('Vind 4.0 (19.2) m/s')
  await expect(results.last()).toContainText('GFS 7.7 m/s')
  const varsom = results.last().getByRole('region', { name: 'Skredvarsel for Romsdal' })
  await expect(varsom.getByRole('listitem')).toHaveCount(3)
  await expect(varsom.getByRole('listitem').nth(1).locator('img')).toHaveAttribute('src', /level-3\.svg$/)
  await expect(varsom.getByRole('link', { name: 'Åpne i Varsom' })).toHaveAttribute('href', /\/Romsdal\/2027-01-05$/)
  await expect(varsom.locator('img').first()).toHaveCSS('width', '36px')
  await expect(results.first().getByRole('region', { name: 'Skredvarsel for Romsdal' }).getByRole('listitem')).toHaveCount(1)
  await expect(dialog.locator('.wtg-results-heading p')).toHaveText('8. jan. kl. 08:00 – 11. jan. kl. 08:00')
  await expect(dialog.getByText('Slik leser du vær, dagslys og snødybde')).toHaveCount(0)
  await expect(dialog.getByText('Sjekk skredvarselet på Varsom')).toHaveCount(0)

  await page.setViewportSize({ width: 320, height: 800 })
  await expect(varsom.locator('img').first()).toHaveCSS('width', '29px')
  expect(await varsom.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.setViewportSize({ width: 1280, height: 720 })

  await south.uncheck()
  await north.check()
  await dialog.getByText('Nå', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Finn skiturer' }).click()
  await expect(results).toHaveCount(1)
  await expect(results.first()).toContainText('Oppstart 5. jan. kl. 13:00')
  await expect(results.first()).toContainText('Ingen faregrad publisert')
  await expect(results.first()).toContainText('Ingen tilgjengelige rutepunkter ved 800–1200 moh.')
  await expect(results.first().getByRole('slider')).toHaveAttribute('aria-valuemax', '240')

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})
