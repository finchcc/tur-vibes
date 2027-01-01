import type { ComponentProps } from 'react'
import { PiCaretDown } from 'react-icons/pi'
import { regions, sections } from './areas'
import type { SkiArea } from './catalog'

function Check({ mixed, ...props }: ComponentProps<'input'> & { mixed?: boolean }) {
  return (
    <input
      {...props}
      ref={element => { if (element) element.indeterminate = !!mixed }}
      type="checkbox"
      aria-checked={mixed ? 'mixed' : props.checked}
    />
  )
}

export function AreaFilters({ areas, selected, onSelect }: {
  areas: SkiArea[]
  selected: Set<string>
  onSelect: (areas: SkiArea[]) => void
}) {
  const hasAll = (items: SkiArea[]) => items.length > 0 && items.every(area => selected.has(area.id))
  const hasSome = (items: SkiArea[]) => items.some(area => selected.has(area.id)) && !hasAll(items)
  return (
    <fieldset className="wtg-areas">
      <legend>Områder</legend>
      <label className="wtg-select-all">
        <Check checked={hasAll(areas)} mixed={hasSome(areas)} onChange={() => onSelect(areas)} />
        <span>Velg alle områder</span>
        <small>{selected.size} av {areas.length} valgt</small>
      </label>

      {regions.map(region => {
        const regionSections = sections.filter(section => section.region === region.id)
        const regionAreas = areas.filter(area => regionSections.some(section => section.id === area.sectionId))
        if (!regionAreas.length) return null

        return (
          <div className="wtg-region" key={region.id}>
            <label className="wtg-region-label">
              <Check checked={hasAll(regionAreas)} mixed={hasSome(regionAreas)} onChange={() => onSelect(regionAreas)} />
              <span>{region.name}</span>
            </label>

            <div className="wtg-sections">
              {regionSections.map(section => {
                const options = regionAreas.filter(area => area.sectionId === section.id)
                if (!options.length) return null

                return (
                  <div className="wtg-section" key={section.id}>
                    <label className="wtg-section-check">
                      <Check checked={hasAll(options)} mixed={hasSome(options)} onChange={() => onSelect(options)} />
                      <span>{section.name}</span>
                    </label>
                    <details>
                      <summary aria-label={'Vis områder i ' + section.name}>
                        <span>{options.length}</span><PiCaretDown aria-hidden="true" />
                      </summary>
                      <div className="wtg-area-options">
                        {options.map(area => (
                          <label key={area.id}>
                            <Check checked={selected.has(area.id)} onChange={() => onSelect([area])} />
                            {area.name}
                          </label>
                        ))}
                      </div>
                    </details>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </fieldset>
  )
}
