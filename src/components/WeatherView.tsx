import { useEffect, useState } from 'react'
import type { PointerEvent } from 'react'
import { fetchSnowDepth } from '../lib/snow'

export type WeatherChartData = {
  hourly: {
    time: string[]
    temperature_2m: (number | null)[]
    precipitation: (number | null)[]
    wind_speed_10m: (number | null)[]
    wind_gusts_10m: (number | null)[]
    wind_direction_10m: (number | null)[]
  }
  gfsGusts?: (number | null)[]
}
const cache = new Map<string, { data: WeatherChartData; at: number }>()

function weekday(time: string) {
  return new Intl.DateTimeFormat('nb-NO', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${time.slice(0, 10)}T12:00:00Z`))
}

async function loadForecast(params: URLSearchParams, forecastDays: number, signal: AbortSignal): Promise<WeatherChartData> {
  const request = async (query: URLSearchParams) => {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, { signal })
    if (!response.ok) throw new Error('Weather request failed')
    const result = await response.json() as WeatherChartData
    if (!result.hourly?.time || !result.hourly?.temperature_2m) throw new Error('Missing data')
    return result
  }
  if (forecastDays === 3) return request(params)
  const extendedParams = new URLSearchParams(params)
  extendedParams.delete('models')
  extendedParams.set('forecast_days', '8')
  const [nordic, extended] = await Promise.all([
    request(params),
    request(extendedParams).catch(error => { if (signal.aborted) throw error; return null }),
  ])
  if (!extended) return nordic
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).replace(' ', 'T')
  const nordicIndex = new Map(nordic.hourly.time.map((time, i) => [time, i]))
  const fields = ['temperature_2m', 'precipitation', 'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m'] as const
  const hourly: WeatherChartData['hourly'] = { time: extended.hourly.time, temperature_2m: [], precipitation: [], wind_speed_10m: [], wind_gusts_10m: [], wind_direction_10m: [] }
  for (const field of fields) {
    hourly[field] = extended.hourly.time.map((time, i) => {
      const index = nordicIndex.get(time)
      const primary = index == null ? null : nordic.hourly[field]?.[index]
      return primary != null && Number.isFinite(primary) ? primary : time > now ? extended.hourly[field]?.[i] ?? null : null
    })
  }
  return { hourly }
}

export function WeatherView({ latitude, longitude, elevation }: { latitude: number; longitude: number; elevation: number | null }) {
  const isMobile = typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  const [data, setData] = useState<WeatherChartData | null>(null)
  const [error, setError] = useState('')
  const [days, setDays] = useState(3)
  const [forecastDays, setForecastDays] = useState(3)
  const [snowDepth, setSnowDepth] = useState<number | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), models: 'metno_nordic', hourly: 'temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m,wind_direction_10m', wind_speed_unit: 'ms', past_days: '7', forecast_days: '3', timezone: 'Europe/Oslo' })
    if (elevation != null && Number.isFinite(elevation)) params.set('elevation', String(Math.round(elevation)))
    const key = params.toString() + `&display_forecast=${forecastDays}`
    setData(null); setError('')
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) setData(hit.data)
    else loadForecast(params, forecastDays, controller.signal)
      .then(result => { cache.set(key, { data: result, at: Date.now() }); setData(result) })
      .catch(e => { if (e.name !== 'AbortError') setError('Could not load weather. Check your connection and try again.') })
    return () => controller.abort()
  }, [latitude, longitude, elevation, forecastDays])

  useEffect(() => {
    const controller = new AbortController()
    setSnowDepth(null)
    fetchSnowDepth({ latitude, longitude }, controller.signal)
      .then(setSnowDepth)
      .catch(() => { /* Snow depth is optional; the weather chart remains available. */ })
    return () => controller.abort()
  }, [latitude, longitude])

  const controls = <div className="flex flex-wrap items-center gap-2 text-base">
    <span className="text-gray-400">Mode:</span>
    {[
      { label: 'Short (3–3)', history: 3, forecast: 3 },
      { label: 'Balanced (7–3)', history: 7, forecast: 3 },
      { label: 'Full (7–7)', history: 7, forecast: 7 },
    ].map(mode => <button key={mode.label} onClick={() => { setDays(mode.history); setForecastDays(mode.forecast) }} aria-pressed={days === mode.history && forecastDays === mode.forecast} className={`rounded px-3 py-1 ${days === mode.history && forecastDays === mode.forecast ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-200'}`}>{mode.label}</button>)}
  </div>
  if (error) return <div className="space-y-3">{controls}<p role="alert" className="text-red-300 text-sm">{error}</p></div>
  if (!data) return <div className="space-y-3">{controls}<p className="text-sm text-gray-400">Loading weather…</p></div>
  return <div className="space-y-3 text-base">
    {controls}
    <WeatherChart key={days + '-' + forecastDays} data={data} days={days} forecastDays={forecastDays} snowDepth={snowDepth} />
    <div className="flex flex-wrap gap-2">
      <a href={`https://www.yr.no/nb/værvarsel/daglig-tabell/${latitude},${longitude}`} target={isMobile ? undefined : "_blank"} rel="noopener noreferrer" className="inline-flex rounded-lg border border-blue-500/40 bg-blue-500/15 px-4 py-2 font-semibold text-blue-300 hover:bg-blue-500/25">Yr ↗</a>
      <a href={`https://www.meteoblue.com/en/weather/week/${latitude.toFixed(4)}N${longitude.toFixed(4)}E`} target={isMobile ? undefined : "_blank"} rel="noopener noreferrer" className="inline-flex rounded-lg border border-blue-500/40 bg-blue-500/15 px-4 py-2 font-semibold text-blue-300 hover:bg-blue-500/25">Meteoblue ↗</a>
    </div>
  </div>
}

type WeatherChartProps = {
  data: WeatherChartData
  days?: number
  forecastDays?: number
  snowDepth?: number | null
  compact?: boolean
  focusTime?: string
  focusLabel?: string
}

export function WeatherChart({ data, days = 3, forecastDays = 3, snowDepth = null, compact = false, focusTime, focusLabel }: WeatherChartProps) {
  const wideQuery = '(min-width: 900px) and (hover: hover) and (pointer: fine)'
  const [wideGraph, setWideGraph] = useState(() => !compact && typeof window !== 'undefined' && window.matchMedia(wideQuery).matches)
  const [selected, setSelected] = useState<number | null>(null)
  useEffect(() => {
    if (compact) return
    const media = window.matchMedia(wideQuery)
    const update = () => setWideGraph(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [compact])
  // API timestamps are local to Oslo; compare them as local wall-clock strings.
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).replace(' ', 'T')
  const nowIndex = data.hourly.time.findIndex(t => t > now)
  const split = nowIndex < 0 ? data.hourly.time.length : nowIndex
  const start = compact ? 0 : Math.max(0, split - days * 24)
  // The API can return timestamps beyond the model's last temperature value.
  let end = Math.min(data.hourly.time.length, data.hourly.temperature_2m.length, forecastDays === 7 ? split + 7 * 24 : data.hourly.time.length)
  while (end > start && (data.hourly.temperature_2m[end - 1] == null || !Number.isFinite(data.hourly.temperature_2m[end - 1]))) end--
  const values = data.hourly.temperature_2m.slice(start, end)
  const times = data.hourly.time.slice(start, end)
  const precipitation = data.hourly.precipitation?.slice(start, end) ?? []
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  if (!valid.length) return <p className="text-sm">No temperature data available for this point.</p>
  const past = values.slice(0, split - start)
  const warmHours = past.filter(v => v != null && v > 0).length
  const min = Math.min(0, ...valid) - 1
  const max = Math.max(1, Math.max(...valid) + 1, -min * 0.6)
  const chartWidth = wideGraph ? 1050 : 590
  const chartEnd = chartWidth - 12
  const chartSpan = chartEnd - 42
  const x = (i: number) => 42 + i * chartSpan / Math.max(1, values.length - 1)
  const y = (v: number) => 15 + (max - v) * 190 / (max - min)
  const precipBase = y(0)
  const precipHeight = precipBase - 15
  const segments: string[] = []; let segment = ''
  values.forEach((v, i) => { if (v == null || !Number.isFinite(v)) { if (segment) segments.push(segment); segment = '' } else segment += `${segment ? ' ' : ''}${x(i)},${y(v)}` })
  if (segment) segments.push(segment)
  const currentX = x(Math.max(0, Math.min(values.length - 1, split - start - 1)))
  const maxStep = Math.max(0, (values.length - 1) * 2)
  const showNow = !compact || (times[0] <= now && now <= times[times.length - 1])
  const focusIndex = focusTime ? times.indexOf(focusTime) : -1
  const initialIndex = focusIndex >= 0 ? focusIndex : Math.max(0, Math.min(values.length - 1, split - start - 1))
  const selectedStep = selected == null ? initialIndex * 2 : Math.min(selected, maxStep)
  const selectedIndex = selectedStep / 2
  const hourIndex = Math.floor(selectedIndex)
  const isHalfHour = selectedStep % 2 === 1
  const baseTime = times[hourIndex] ?? ''
  const selectedTime = isHalfHour ? baseTime.slice(0, 14) + '30' : baseTime
  // The source is hourly; interpolate values, but retain the preceding-hour precipitation sum.
  function atSelectedHour(series: (number | null)[], circular = false): number | null {
    const first = series[hourIndex]
    if (first == null || !Number.isFinite(first)) return null
    if (!isHalfHour) return first
    const second = series[hourIndex + 1]
    if (second == null || !Number.isFinite(second)) return null
    if (circular) return (first + ((second - first + 540) % 360 - 180) / 2 + 360) % 360
    return (first + second) / 2
  }
  const selectedValue = atSelectedHour(values)
  const selectedPrecip = precipitation[Math.ceil(selectedIndex)]
  const windSpeed = data.hourly.wind_speed_10m?.slice(start, end) ?? []
  const windDirection = data.hourly.wind_direction_10m?.slice(start, end) ?? []
  const selectedWind = atSelectedHour(windSpeed)
  // Each gust value is the maximum for the hour ending at its API timestamp.
  const gustIndex = start + Math.ceil(selectedIndex)
  const gust = data.hourly.wind_gusts_10m?.[gustIndex]
  const selectedGust = gust != null && Number.isFinite(gust) && gust >= 0 ? gust : null
  const gustStart = data.hourly.time[gustIndex - 1]?.slice(11, 16)
  const gustEnd = data.hourly.time[gustIndex].slice(11, 16)
  const gfsGust = data.gfsGusts?.[gustIndex]
  const showGfsGust = selectedGust != null && gfsGust != null &&
    Number.isFinite(gfsGust) && Math.abs(selectedGust - gfsGust) >= 5
  const selectedDirection = atSelectedHour(windDirection, true)
  const validWind = windSpeed.filter((v): v is number => v != null && Number.isFinite(v) && v >= 0)
  const averageWind = validWind.length ? validWind.reduce((sum, speed) => sum + speed, 0) / validWind.length : null
  const windMax = Math.max(1, Math.ceil(Math.max(0, ...validWind)))
  const windY = (speed: number) => 205 - speed / windMax * 190
  const windSegments: string[] = []; let windSegment = ''
  windSpeed.forEach((speed, i) => { if (speed == null || !Number.isFinite(speed) || speed < 0) { if (windSegment) windSegments.push(windSegment); windSegment = '' } else windSegment += `${windSegment ? ' ' : ''}${x(i)},${windY(speed)}` })
  if (windSegment) windSegments.push(windSegment)
  function precipType(temp: number | null | undefined) {
    if (temp == null || !Number.isFinite(temp)) return { label: 'Ukjent type', color: '#9ca3af' }
    if (temp < -1) return { label: 'Snø', color: '#f1f5f9' }
    if (temp <= 1) return { label: 'Sludd', color: '#38bdf8' }
    return { label: 'Regn', color: '#fb923c' }
  }
  const precipMax = Math.max(1, ...precipitation.filter((v): v is number => v != null && Number.isFinite(v)))
  const boundary = split - start
  function snowSum(from: number, to: number) {
    if (from < 0 || to > times.length || from >= to) return '–'
    let sum = 0
    for (let i = from; i < to; i++) {
      const amount = precipitation[i], temp = values[i]
      if (amount == null || !Number.isFinite(amount) || (amount > 0 && (temp == null || !Number.isFinite(temp)))) return '–'
      if (amount > 0 && temp != null && temp < -1) sum += amount
    }
    return sum.toFixed(1) + ' mm'
  }
  const tickCount = Math.min(wideGraph ? 12 : 6, times.length)
  const ticks = Array.from({ length: tickCount }, (_, i) => Math.round(i * (times.length - 1) / Math.max(1, tickCount - 1)))
  const windTicks: number[] = []
  ticks.forEach((index, i) => {
    windTicks.push(index)
    const next = ticks[i + 1]
    if (next != null && next - index > 1) windTicks.push(Math.round((index + next) / 2))
  })
  function selectAt(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const svgX = (event.clientX - rect.left) * chartWidth / rect.width
    setSelected(Math.max(0, Math.min(maxStep, Math.round((svgX - 42) / chartSpan * maxStep))))
  }
  return <div className="space-y-3 text-base">
    {!compact && forecastDays === 7 && end - split < 7 * 24 && <p className="text-sm text-amber-300">Fullt 7-døgnsvarsel er ikke tilgjengelig akkurat nå.</p>}
    {!compact && forecastDays === 7 && end - split >= 7 * 24 && <p className="text-sm text-gray-400">Langtidsvarsel supplerer MET Nordic med andre modeller.</p>}
    {!compact && <p><strong>{warmHours} timer</strong> over 0 °C siste {days} døgn</p>}
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-gray-700/50 px-3 py-2" aria-live="polite">
      <span className="text-white capitalize">{weekday(selectedTime)} - {selectedTime.slice(11, 16)}</span>
      <span><span aria-hidden="true" className="mr-2 text-yellow-400">━</span>{selectedValue == null ? '–' : `${selectedValue.toFixed(1)} °C`}</span>
      <span className="inline-flex items-center gap-1 text-white" title="Pilen viser retningen vinden blåser mot">
        <span aria-hidden="true" className="text-blue-400">━</span>
        {selectedDirection != null && Number.isFinite(selectedDirection) && selectedWind != null && selectedWind > 0 && <span aria-hidden="true" className="inline-block leading-none" style={{ transform: `rotate(${selectedDirection + 180}deg)` }}>↑</span>}
        <span>
          Vind {selectedWind == null ? '–' : selectedWind.toFixed(1)}{' '}
          <span title={selectedGust == null ? undefined : `Maks vindkast ${gustStart ? `kl. ${gustStart}–${gustEnd}` : `fram til kl. ${gustEnd}`}`}>
            ({selectedGust == null ? '–' : selectedGust.toFixed(1)})
          </span> m/s
        </span>
        {showGfsGust && <small> · GFS {gfsGust.toFixed(1)} m/s</small>}
      </span>
    </div>
    <svg viewBox={`0 0 ${chartWidth} 305`} preserveAspectRatio="none" className="weather-chart w-full touch-none select-none" role="slider" tabIndex={0} aria-valuemin={0} aria-valuemax={maxStep} aria-valuenow={selectedStep} aria-valuetext={`${selectedTime.replace('T', ' ')}: ${selectedValue == null ? 'no data' : `${selectedValue} degrees`}`} aria-label={`Temperatur, nedbør og vind per time. Vindpilene peker i retningen vinden blåser. Dra for å velge tidspunkt.`}
      onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setSelected(Math.max(0, Math.min(maxStep, selectedStep + (event.key === 'ArrowLeft' ? -1 : 1)))) } }}
      onPointerUp={() => setSelected(null)}
      onPointerCancel={() => setSelected(null)}
      onLostPointerCapture={() => setSelected(null)}
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); selectAt(event) }}
      onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) selectAt(event) }}>
      {precipitation.map((amount, i) => amount != null && amount > 0 && Number.isFinite(amount) ? <rect key={i} x={x(i) - Math.max(1, chartSpan / values.length / 2)} y={precipBase - amount / precipMax * precipHeight} width={Math.max(2, chartSpan / values.length)} height={amount / precipMax * precipHeight} fill={precipType(values[i]).color} opacity="0.7"/> : null)}
      <line x1={chartEnd} x2={chartEnd} y1="15" y2="205" stroke="#6b7280" opacity="0.7"/>
      <text x={chartEnd - 73} textAnchor="end" y="18" fill="#d1d5db" fontSize="18">Nedbør</text>
      <text x={chartEnd - 73} textAnchor="end" y="39" fill="#f3f4f6" fontSize="20">{precipMax.toFixed(1)}<tspan fontSize="16"> mm</tspan></text>
      <text x={chartEnd - 73} textAnchor="end" y={precipBase - 3} fill="#f3f4f6" fontSize="20">0</text>
      <text x={chartEnd - 3} textAnchor="end" y="12" fill="#93c5fd" fontSize="18">Vind</text>
      <text x={chartEnd - 3} textAnchor="end" y="29" fill="#60a5fa" fontSize="20">{windMax}<tspan fontSize="16"> m/s</tspan></text>
      <text x={chartEnd - 3} textAnchor="end" y="205" fill="#60a5fa" fontSize="20">0</text>
      <line x1="42" x2={chartEnd} y1={y(0)} y2={y(0)} stroke="#facc15" strokeDasharray="4 4"/><text x="4" y={y(0) + 4} fill="#f3f4f6" fontSize="20">0°C</text>
      {showNow && <line x1={currentX} x2={currentX} y1="15" y2="205" stroke="#9ca3af" strokeDasharray="3 3"/>}
      {focusLabel && focusIndex >= 0 && (
        <line x1={x(focusIndex)} x2={x(focusIndex)} y1="15" y2="205" stroke="#80dcca" strokeDasharray="4 4" />
      )}
      {averageWind != null && <line x1="42" x2={chartEnd} y1={windY(averageWind)} y2={windY(averageWind)} stroke="#93c5fd" strokeWidth="1.5" strokeDasharray="7 5" opacity="0.9"/>}
      {windSegments.map((points, i) => <polyline key={i} points={points} fill="none" stroke="#60a5fa" strokeWidth="3"/>)}
      {segments.map((s, i) => <polyline key={i} points={s} fill="none" stroke="#facc15" strokeWidth="3"/>)}
      <line x1={x(selectedIndex)} x2={x(selectedIndex)} y1="15" y2="205" stroke="#fff" strokeWidth="1.5"/>
      {selectedWind != null && Number.isFinite(selectedWind) && selectedWind >= 0 && <circle cx={x(selectedIndex)} cy={windY(selectedWind)} r="4" fill="#fff" stroke="#60a5fa" strokeWidth="2"/>}
      {selectedValue != null && <circle cx={x(selectedIndex)} cy={y(selectedValue)} r="4" fill="#fff" stroke="#eab308" strokeWidth="2"/>}
      {showNow && <text x={Math.min(currentX + 4, chartEnd - 125)} y="33" fill="#e5e7eb" fontSize="18">Nå</text>}
      {focusLabel && focusIndex >= 0 && (
        <text x={Math.min(x(focusIndex) + 5, chartEnd - 78)} y="59" fill="#a3eddb" fontSize="18">{focusLabel}</text>
      )}
      {ticks.map(index => <line key={index} x1={x(index)} x2={x(index)} y1="15" y2="205" stroke="#9ca3af" opacity="0.2"/>)}
      {averageWind != null && <g pointerEvents="none">
        <rect x={chartEnd - 85} y={Math.max(42, Math.min(184, windY(averageWind) - 20))} width="83" height="20" rx="4" fill="#111827" fillOpacity="0.85"/>
        <text x={chartEnd - 6} y={Math.max(42, Math.min(184, windY(averageWind) - 20)) + 15} textAnchor="end" fill="#bfdbfe" fontSize="14">Snitt {averageWind.toFixed(1)}</text>
      </g>}
      {selected != null && <g pointerEvents="none">
        <rect x={Math.max(42, Math.min(chartEnd - 70, x(selectedIndex) - 35))} y="179" width="70" height="26" rx="5" fill="#111827" stroke="#9ca3af"/>
        <text x={Math.max(77, Math.min(chartEnd - 35, x(selectedIndex)))} y="198" textAnchor="middle" fill="#fff" fontSize="18">{selectedTime.slice(11, 16)}</text>
      </g>}
      {windTicks.map(index => {
        const direction = windDirection[index]
        const speed = windSpeed[index]
        return direction != null && Number.isFinite(direction) && speed != null && speed > 0 ? <g key={index} transform={`translate(${x(index)} 222) rotate(${direction + 180})`}><path d="M 0 7 L 0 -7 M -4 -3 L 0 -7 L 4 -3" stroke="#a5f3fc" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"/></g> : null
      })}
      {ticks.map((index, i) => <g key={index}>
        <line x1={x(index)} x2={x(index)} y1="205" y2="210" stroke="#9ca3af"/>
        <text x={x(index)} y="258" textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'} fill="#e5e7eb" fontSize="18">
          {compact ? times[index].slice(8, 10) + '.' + times[index].slice(5, 7) : weekday(times[index]).slice(0, 3)}
        </text>
        <text x={x(index)} y="282" textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'} fill="#d1d5db" fontSize="20">{times[index]?.slice(11, 16)}</text>
      </g>)}
      <text x="4" y="19" fill="#f3f4f6" fontSize="20">{Math.round(max)}°</text><text x="4" y="205" fill="#f3f4f6" fontSize="20">{Math.round(min)}°</text>
    </svg>

    <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
      <strong>Nedbør · <span style={{ color: selectedPrecip != null && selectedPrecip > 0 ? precipType(selectedValue).color : undefined }}>{selectedPrecip == null ? '–' : `${selectedPrecip.toFixed(1)} mm`}</span></strong>
      <span className="text-gray-300"><span className="text-orange-400">■</span> Regn <span className="text-sky-400">■</span> Sludd <span className="text-slate-100">■</span> Snø</span>
    </div>
    {!compact && <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-indigo-200"><span>Snø siste {days === 7 ? '72 t' : '24 t'}: <strong className="text-slate-100">{snowSum(boundary - (days === 7 ? 72 : 24), boundary)}</strong></span><span>neste {forecastDays === 7 ? 72 : 24} t: <strong className="text-slate-100">{snowSum(boundary, boundary + (forecastDays === 7 ? 72 : 24))}</strong></span><span>Snødybde: <strong>{snowDepth == null ? '–' : `${snowDepth.toFixed(1)} cm`}</strong></span></div>}
  </div>
}






