import { useState } from 'react'
import { PiArrowSquareOut, PiCar, PiSnowflake, PiWind } from 'react-icons/pi'
import { WeatherChart } from '../../components/WeatherView'
import type { SnowDepthForecast } from '../../lib/snow'
import type { Recommendation, SearchResults } from './search'
import type { Conditions, PrecipitationTotal, WeatherWindow } from './forecast'
import { preferredWeatherElevation, upperWeatherElevation } from './weather-points'
import type { VarsomSummary } from './varsom'

const norwegianDate = new Intl.DateTimeFormat('nb-NO', { month: 'short', day: 'numeric', timeZone: 'Europe/Oslo' })
const norwegianTime = new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' })
const norwegianNumber = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 1 })

function formatMoment(seconds: number) {
  const date = new Date(seconds * 1000)
  return norwegianDate.format(date) + ' kl. ' + norwegianTime.format(date)
}

function displayNumber(value: number | null, unit: string, precision = 1) {
  if (value == null) return 'Ukjent'
  return norwegianNumber.format(Math.round(value / precision) * precision) + ' ' + unit
}

function durationText(seconds: number) {
  const minutes = Math.round(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  return hours ? hours + ' t' + (remainder ? ' ' + remainder + ' min' : '') : minutes + ' min'
}

function precipitationText(total: PrecipitationTotal | null) {
  if (!total) return 'Ukjent'
  const amounts = [
    total.snowCm > 0 ? displayNumber(total.snowCm, 'cm snø', 0.1) : '',
    total.rainMm > 0 ? displayNumber(total.rainMm, 'mm regn', 0.1) : '',
    total.mixedMm > 0 ? displayNumber(total.mixedMm, 'mm mulig sludd', 0.1) : '',
  ].filter(Boolean)
  if (total.coveredHours === total.expectedHours) return amounts.join(' · ') || 'Ingen nedbør'
  const hours = total.coveredHours + ' av ' + total.expectedHours + ' timer'
  return amounts.length ? amounts.join(' · ') + ' (' + hours + ')' : 'Ingen nedbør i ' + hours + ' med data'
}

function SnowPoint({ name, elevation, depth, conditions, days }: {
  name: string
  elevation: number | null
  depth: SnowDepthForecast | null
  conditions: Conditions | null
  days: WeatherWindow['days']
}) {
  return (
    <div className="wtg-snow-point">
      <h4>{name}{elevation != null && ' · ' + displayNumber(elevation, 'moh.')}</h4>
      <p>
        Snødybde i dag <strong>{displayNumber(depth?.today ?? null, 'cm')}</strong>
        {days > 0 && <> · Ankomstdagen <strong>{displayNumber(depth?.atStart ?? null, 'cm')}</strong></>}
      </p>
      <p>To døgn før · {precipitationText(conditions?.precipitationBefore ?? null)}</p>
      <p>Ankomst + 2 døgn · {precipitationText(conditions?.precipitationDuring ?? null)}</p>
    </div>
  )
}

function VarsomRow({ summary }: { summary: VarsomSummary }) {
  const days = ['I dag', 'I morgen', 'Om 2 d.']
  return (
    <section className="wtg-varsom" aria-label={summary.region ? 'Skredvarsel for ' + summary.region : 'Skredvarsel fra Varsom'}>
      {summary.warnings.length ? (
        <ul className="wtg-varsom-days">
          {summary.warnings.map(warning => (
            <li key={warning.date} title={warning.date + ' · Faregrad ' + warning.grade}>
              <span>{days[warning.offset]}</span>
              <strong>
                <img src={'https://www.varsom.no/Content/Images/AvalancheDangerLevels/level-' + warning.grade + '.svg'} alt="" width="36" height="34" />
                <span><span className="sr-only">Faregrad </span>{warning.grade}</span>
              </strong>
            </li>
          ))}
        </ul>
      ) : <p className="wtg-varsom-status">{summary.unavailable ? 'Skredvarsel utilgjengelig' : 'Ingen faregrad publisert'}</p>}
      <a href={summary.url} target="_blank" rel="noreferrer">Åpne i Varsom <PiArrowSquareOut aria-hidden="true" /></a>
    </section>
  )
}

function ResultCard({ result, window }: { result: Recommendation; window: WeatherWindow }) {
  const { area, conditions, depth, upperSnow, varsom, drive, tripChart } = result
  const [height, setHeight] = useState<'low' | 'high'>('low')
  const upperChart = upperSnow?.tripChart
  const chart = (height === 'high' ? upperChart : null) ?? tripChart
  const elevation = conditions.elevation
  const outsidePreferredRange = elevation != null &&
    (elevation < preferredWeatherElevation.min || elevation > preferredWeatherElevation.max)
  const daylight = conditions.daylightSeconds

  return (
    <article className="wtg-result">
      <header className="wtg-result-heading">
        <div>
          {result.bestWeather && (
            <p className="wtg-best"><PiSnowflake aria-hidden="true" /> {conditions.score >= 50 ? 'Best forventet føre' : 'Best av de vurderte · svakt føre'}</p>
          )}
          <h3>{area.name}</h3>
          <p className="wtg-meta">
            {area.routeCount} kartlagte rutelinjer
            {elevation != null && ' · Værpunkt ca. ' + displayNumber(elevation, 'moh.', 1)}
            {outsidePreferredRange && ' · utenfor 300–800 moh.'}
          </p>
        </div>
        <div className="wtg-drive">
          <strong><PiCar aria-hidden="true" /> {drive.seconds == null ? 'Kjøretid ukjent' : durationText(drive.seconds)}</strong>
          <small>til {area.road.name}</small>
        </div>
      </header>

      {drive.issue && <p className="wtg-meta">
        {drive.issue === 'no-route' ? 'Vegvesenet fant ingen kjørbar rute.' : 'Kjøretiden kunne ikke hentes fra rutetjenesten.'}
      </p>}
      <div className="wtg-summary">
        <section className="wtg-snow-summary" aria-label="Snødybde og nedbør">
          <SnowPoint name="Lavt værpunkt" elevation={elevation} depth={depth} conditions={conditions} days={window.days} />
          {upperSnow ? (
            <SnowPoint name="Høyt værpunkt" elevation={upperSnow.elevation} depth={upperSnow.depth} conditions={upperSnow.conditions} days={window.days} />
          ) : (
            <div className="wtg-snow-point">
              <h4>Høyt værpunkt</h4>
              <p>Ingen tilgjengelige rutepunkter ved {upperWeatherElevation.min}–{upperWeatherElevation.max} moh.</p>
            </div>
          )}
        </section>
        <p>
          {daylight == null ? 'Dagslys på ankomstdagen er ukjent.' : <>På ankomstdagen er det <strong>{durationText(daylight)}</strong> dagslys.</>}
          {' '}
          {conditions.freezing == null
            ? 'Frysegrensa er ukjent.'
            : <>Frysegrensa ligger i snitt på <strong>{displayNumber(conditions.freezing, 'moh.', 10)}</strong></>}
        </p>
        {conditions.partial && <p className="wtg-meta">Værdataene dekker deler av vurderingsperioden.</p>}
      </div>
      <section className="wtg-weather-chart" aria-label={'Værgraf for ' + area.name}>
        {upperSnow?.elevation != null && (
          <div className="wtg-chart-heights" role="group" aria-label="Høyde i værgrafen">
            <button type="button" aria-pressed={chart === tripChart} onClick={() => setHeight('low')}>
              {elevation == null ? 'Lavt punkt' : displayNumber(elevation, 'moh.')}
            </button>
            <button type="button" aria-pressed={chart === upperChart} disabled={!upperChart} onClick={() => setHeight('high')}>
              {displayNumber(upperSnow.elevation, 'moh.')}
            </button>
          </div>
        )}
        <div className="wtg-chart-period">
          <p>{formatMoment(chart.start)} – {formatMoment(chart.end)}</p>
          <p>{window.days === 0 ? 'Oppstart' : 'Ankomst'} {formatMoment(window.start)}</p>
          {chart.partial && <p>Grafen viser tilgjengelige værdata for tidsrommet.</p>}
        </div>
        <WeatherChart
          key={chart === tripChart ? 'low' : 'high'}
          data={chart.chart}
          focusTime={chart.focusTime}
          focusLabel={window.days === 0 ? 'Oppstart' : 'Ankomst'}
          compact
        />
      </section>

      <VarsomRow summary={varsom} />

      {area.tours.length > 0 ? (
        <section className="wtg-tours" aria-label={'Turer i ' + area.name}>
          <h4>Turer å se nærmere på</h4>
          <ul>
            {area.tours.map(tour => (
              <li key={tour.id}>
                <strong>{tour.name}</strong>
                {tour.description && <p>{tour.description}</p>}
                {tour.url && <a href={tour.url} target="_blank" rel="noreferrer">Turbeskrivelse hos Friflyt <PiArrowSquareOut aria-hidden="true" /></a>}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="wtg-meta">Friflyt har kartlagte linjer her. Turbeskrivelser mangler i katalogen.</p>
      )}
    </article>
  )
}

export function Results({ results }: { results: SearchResults }) {
  const { recommendations, window } = results
  if (!recommendations.length) {
    return (
      <div role="status" className="wtg-empty">
        <PiWind size={28} aria-hidden="true" />
        <h2>For lite værdata til å sammenligne</h2>
        <p>Vi fikk ikke nok snø-, vind- eller temperaturdata for områdene i perioden. Prøv en annen dato eller søk igjen.</p>
      </div>
    )
  }

  return (
    <>
      <div className="wtg-results-heading" aria-live="polite">
        <h2>Turmuligheter</h2>
        <p>{formatMoment(window.start)} – {formatMoment(window.end)}</p>
      </div>

      {recommendations.map(result => <ResultCard key={result.area.id} result={result} window={window} />)}

      <p className="wtg-sources">
        Nedbør er summert for hele timer. Mulig sludd er oppgitt i mm vann.
        {window.days === 7 && ' Langtidsvarselet har større usikkerhet.'}
        {' '}Kjøretiden gjelder til oppgitt sted og kan variere med trafikk, ferger og vinterstengte veier.
        Vær fra <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>.
        Snødybde er døgnverdier fra <a href="https://www.senorge.no/" target="_blank" rel="noreferrer">seNorge</a>.
        Høydedata fra <a href="https://www.kartverket.no/api-og-data/terrengdata" target="_blank" rel="noreferrer">Kartverket</a>.
        Kjøretid fra <a href="https://dataut.vegvesen.no/dataservice/ruteplanlegger-for-bil-og-tungbil" target="_blank" rel="noreferrer">Statens vegvesen</a>.
        Varsler fra Snøskredvarslingen i Norge og <a href="https://www.varsom.no/snoskred/varsling/" target="_blank" rel="noreferrer">Varsom.no</a>.
      </p>
    </>
  )
}
