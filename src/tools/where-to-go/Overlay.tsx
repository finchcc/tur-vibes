import { useEffect, useRef, useState, type FormEvent } from 'react'
import { PiArrowLeft, PiMountains } from 'react-icons/pi'
import { useActiveTool } from '../../lib/ActiveToolContext'
import { useNetworkConnection } from '../../lib/useNetworkConnection'
import { useGeoLocation } from '../../state/geoLocation/useGeoLocation'
import { AreaFilters } from './AreaFilters'
import { fetchSkiCatalog, type SkiArea } from './catalog'
import { horizons, plannedDepartureHour, type Horizon } from './forecast'
import { Results } from './Results'
import { searchSkiAreas, type SearchResults } from './search'
import './where-to-go.css'

export function WhereToGoOverlay() {
  const { deactivateTool } = useActiveTool()
  const online = useNetworkConnection()
  const position = useGeoLocation(state => state.userPosition)
  const dialog = useRef<HTMLDialogElement | null>(null)
  const search = useRef<AbortController | null>(null)

  const [catalog, setCatalog] = useState<SkiArea[] | null>(null)
  const [catalogError, setCatalogError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [selection, setSelection] = useState<Set<string>>(() => new Set())
  const [days, setDays] = useState<Horizon>(0)
  const [usePosition, setUsePosition] = useState(true)
  const [results, setResults] = useState<SearchResults | null>(null)
  const [busy, setBusy] = useState(false)
  const [searchError, setSearchError] = useState(false)

  useEffect(() => {
    const page = dialog.current
    page?.showModal()
    return () => {
      page?.close()
      search.current?.abort()
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchSkiCatalog(AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]))
      .then(areas => { if (!controller.signal.aborted) setCatalog(areas) })
      .catch(() => { if (!controller.signal.aborted) setCatalogError(true) })
    return () => controller.abort()
  }, [attempt])

  function select(areas: SkiArea[]) {
    setResults(null)
    setSearchError(false)
    setSelection(previous => {
      const checked = areas.every(area => previous.has(area.id))
      const next = new Set(previous)
      for (const { id } of areas) {
        if (checked) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!catalog || !selection.size || !online || busy) return

    const controller = new AbortController()
    search.current?.abort()
    search.current = controller
    setResults(null)
    setBusy(true)
    setSearchError(false)
    try {
      const areas = catalog.filter(area => selection.has(area.id))
      const data = await searchSkiAreas(areas, days, position, usePosition, controller.signal)
      if (!controller.signal.aborted) setResults(data)
    } catch {
      if (!controller.signal.aborted) setSearchError(true)
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="where-to-go"
      aria-labelledby="wtg-title"
      onCancel={event => { event.preventDefault(); deactivateTool() }}
    >
      <header className="wtg-header">
        <div className="wtg-width">
          <button type="button" className="wtg-back" onClick={deactivateTool} autoFocus><PiArrowLeft aria-hidden="true" /> Til kartet</button>
          <h1 id="wtg-title">Where to go</h1>
          <p>Finn skiturer etter snøforhold, vær og kjøretid.</p>
        </div>
      </header>
      <main className="wtg-width wtg-layout">
        <form className="wtg-form" onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend>Når vil du dra?</legend>
            <div className="wtg-horizons">
              {horizons.map(horizon => (
                <label key={horizon.days}>
                  <input
                    type="radio"
                    name="ski-horizon"
                    checked={days === horizon.days}
                    onChange={() => { setDays(horizon.days); setResults(null); setSearchError(false) }}
                  />
                  <span>{horizon.label}</span>
                </label>
              ))}
            </div>
            {days > 0 && <p className="wtg-meta">Været vurderes fra kl. {String(plannedDepartureHour).padStart(2, '0')}:00 norsk tid på valgt dato.</p>}
          </fieldset>

          {catalog ? (
            <fieldset disabled={busy} className="wtg-selection">
              <AreaFilters areas={catalog} selected={selection} onSelect={select} />
            </fieldset>
          ) : catalogError ? (
            <div className="wtg-catalog-error" role="status">
              <p>Kunne ikke laste skiturene. Sjekk forbindelsen og prøv igjen.</p>
              <button type="button" onClick={() => { setCatalogError(false); setAttempt(value => value + 1) }}>Last inn på nytt</button>
            </div>
          ) : <p role="status" className="wtg-meta">Laster Friflyt-områder …</p>}

          <label className="wtg-origin">
            <input type="checkbox" checked={usePosition} disabled={busy} onChange={event => {
              setUsePosition(event.target.checked)
              setResults(null)
              setSearchError(false)
            }} />
            <span>Bruk posisjonen min til kjøretid</span>
          </label>
          <small className="wtg-origin-note">Ålesund brukes når posisjon er av eller utilgjengelig.</small>
          {!online && <p role="status" className="wtg-meta">Koble til nett for å hente vær og kjøretid.</p>}
          <button className="wtg-submit" type="submit" disabled={!selection.size || !catalog || !online || busy}>
            {busy ? 'Sammenligner områdene …' : 'Finn skiturer'}
          </button>
        </form>

        <section className="wtg-results" aria-label="Søkeresultater" aria-busy={busy}>
          {results ? <Results results={results} /> : (
            <div role={searchError ? 'alert' : 'status'} className="wtg-empty">
              <PiMountains size={32} aria-hidden="true" />
              <h2>{busy ? 'Henter vær og beregner kjøretid' : searchError ? 'Søket kunne ikke fullføres' : 'Hvor frister det å dra?'}</h2>
              <p>{busy ? 'Vi sammenligner snø, vind og temperatur i valgte områder.' : searchError ? 'Prøv igjen for å hente oppdaterte data.' : 'Velg områder og tidspunkt for å se hvor forholdene ser best ut.'}</p>
            </div>
          )}
        </section>
      </main>
    </dialog>
  )
}
