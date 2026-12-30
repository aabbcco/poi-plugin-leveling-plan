import React from 'react'
import {
  Button,
  Checkbox,
  Popover,
  Tag,
  Intent,
} from '@blueprintjs/core'
import { shipCat } from '../../utils/constants'
import {
  FilterCardButton,
  FilterPopoverBody,
  FilterSectionTitle,
  FilterCardGrid,
} from './ui-styles'
import type { MasterShipTypeMap } from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

export type DockFleetFilter = 'all' | '0' | '1' | '2' | '3' | 'none'
export type DockPlanFilter = 'all' | 'inPlan' | 'notInPlan'
export type DockMaterialFilter = 'all' | 'basic' | 'blueprint' | 'rare'

interface FilterOption<T extends string> {
  key: T
  label: string
}

const FLEET_OPTIONS: ReadonlyArray<FilterOption<DockFleetFilter>> = [
  { key: 'all', label: 'All' },
  { key: '0', label: 'Fleet 1' },
  { key: '1', label: 'Fleet 2' },
  { key: '2', label: 'Fleet 3' },
  { key: '3', label: 'Fleet 4' },
  { key: 'none', label: 'Not in Fleet' },
]

const PLAN_OPTIONS: ReadonlyArray<FilterOption<DockPlanFilter>> = [
  { key: 'all', label: 'All' },
  { key: 'inPlan', label: 'In Plan' },
  { key: 'notInPlan', label: 'Not in Plan' },
]

const MATERIAL_OPTIONS: ReadonlyArray<FilterOption<DockMaterialFilter>> = [
  { key: 'all', label: 'All' },
  { key: 'basic', label: 'Basic Resources Only' },
  { key: 'blueprint', label: 'Needs Blueprint' },
  { key: 'rare', label: 'Needs Rare Materials / Equipment' },
]

const getArrayInclusion = (selectedIds: ReadonlyArray<number>, subIds: ReadonlyArray<number>): boolean => (
  subIds.length > 0 && subIds.every(id => selectedIds.includes(id))
)

export const getAllStypeIds = ($shipTypes?: MasterShipTypeMap | null): number[] => (
  Object.keys($shipTypes || {})
    .map(id => Number(id))
    .filter(id => id > 0)
    .sort((a, b) => a - b)
)

const normalizeNextStypes = (nextIds: number[], allIds: ReadonlyArray<number>): number[] | null => (
  allIds.length > 0 && allIds.every(id => nextIds.includes(id))
    ? null
    : nextIds
)

export const toggleAllStypes = (selectedStypes: ReadonlyArray<number> | null): number[] | null => (
  selectedStypes === null ? [] : null
)

export const toggleSuperType = (
  selectedStypes: number[] | null,
  subIds: ReadonlyArray<number>,
  allIds: number[],
): number[] | null => {
  const validSubIds = allIds.length > 0
    ? subIds.filter(id => allIds.includes(id))
    : subIds
  if (validSubIds.length === 0) return selectedStypes
  const current = selectedStypes === null ? allIds : selectedStypes
  const next = getArrayInclusion(current, validSubIds)
    ? current.filter(id => !validSubIds.includes(id))
    : Array.from(new Set([...current, ...validSubIds]))
  return normalizeNextStypes(next, allIds)
}

export const toggleSingleStype = (
  selectedStypes: number[] | null,
  stypeId: number,
  allIds: number[],
): number[] | null => {
  const current = selectedStypes === null ? allIds : selectedStypes
  const next = current.includes(stypeId)
    ? current.filter(id => id !== stypeId)
    : [...current, stypeId]
  return normalizeNextStypes(next, allIds)
}

export const soloStypes = (ids: ReadonlyArray<number>, allIds: ReadonlyArray<number>): number[] | null => (
  normalizeNextStypes(ids.slice(), allIds)
)

export const toggleLockedOption = (
  lockedFilter: [boolean, boolean],
  index: 0 | 1,
): [boolean, boolean] => (
  index === 0
    ? [!lockedFilter[0], lockedFilter[1]]
    : [lockedFilter[0], !lockedFilter[1]]
)

interface OptionGroupProps<T extends string> {
  title: string
  options: ReadonlyArray<FilterOption<T>>
  value: T
  onChange: (next: T) => void
}

const OptionGroup = <T extends string>({
  title,
  options,
  value,
  onChange,
}: OptionGroupProps<T>): React.ReactElement => (
  <div>
    <FilterSectionTitle><span>{title}</span></FilterSectionTitle>
    <FilterCardGrid>
      {options.map(opt => {
        const isChecked = value === opt.key
        return (
          <FilterCardButton
            key={opt.key}
            type="button"
            $checked={isChecked}
            aria-pressed={isChecked}
            onClick={() => onChange(opt.key)}
          >
            {__(opt.label)}
          </FilterCardButton>
        )
      })}
    </FilterCardGrid>
  </div>
)

export interface DockRemodelSuperTypeBarProps {
  $shipTypes?: MasterShipTypeMap
  selectedStypes: number[] | null
  onStypesChange: (next: number[] | null) => void
}

export const DockRemodelSuperTypeBar = ({
  $shipTypes,
  selectedStypes,
  onStypesChange,
}: DockRemodelSuperTypeBarProps): React.ReactElement => {
  const allIds = getAllStypeIds($shipTypes)
  const effective = selectedStypes === null ? allIds : selectedStypes
  const allChecked = selectedStypes === null

  return (
    <FilterCardGrid>
      <FilterCardButton
        type="button"
        $checked={allChecked}
        aria-pressed={allChecked}
        onClick={() => onStypesChange(toggleAllStypes(selectedStypes))}
      >
        {__('All')}
      </FilterCardButton>
      {shipCat.map(cat => {
        const isChecked = getArrayInclusion(effective, cat.id)
        return (
          <FilterCardButton
            key={cat.name}
            type="button"
            $checked={isChecked}
            aria-pressed={isChecked}
            onClick={() => onStypesChange(toggleSuperType(selectedStypes, cat.id, allIds))}
            onContextMenu={e => {
              e.preventDefault()
              onStypesChange(soloStypes(cat.id, allIds))
            }}
          >
            {cat.name === 'Others' ? __('Auxiliary') : cat.name}
          </FilterCardButton>
        )
      })}
    </FilterCardGrid>
  )
}

export interface DockRemodelFilterPopoverProps {
  $shipTypes?: MasterShipTypeMap
  selectedStypes: number[] | null
  fleetFilter: DockFleetFilter
  planFilter: DockPlanFilter
  materialFilter: DockMaterialFilter
  lockedFilter: [boolean, boolean]
  showConvertible: boolean
  convertibleCount: number
  activeAdvancedFilterCount: number
  onStypesChange: (next: number[] | null) => void
  onFleetFilterChange: (next: DockFleetFilter) => void
  onPlanFilterChange: (next: DockPlanFilter) => void
  onMaterialFilterChange: (next: DockMaterialFilter) => void
  onLockedFilterChange: (next: [boolean, boolean]) => void
  onShowConvertibleChange: (next: boolean) => void
  onResetAll: () => void
}

export const DockRemodelFilterPopover = ({
  $shipTypes,
  selectedStypes,
  fleetFilter,
  planFilter,
  materialFilter,
  lockedFilter,
  showConvertible,
  convertibleCount,
  activeAdvancedFilterCount,
  onStypesChange,
  onFleetFilterChange,
  onPlanFilterChange,
  onMaterialFilterChange,
  onLockedFilterChange,
  onShowConvertibleChange,
  onResetAll,
}: DockRemodelFilterPopoverProps): React.ReactElement => {
  const allIds = getAllStypeIds($shipTypes)
  const effective = selectedStypes === null ? allIds : selectedStypes

  const content = (
    <FilterPopoverBody>
      <div>
        <FilterSectionTitle>
          <span>{__('Ship Type Categories')}</span>
          <Button variant="minimal" intent={Intent.WARNING} onClick={onResetAll}>
            {__('Reset Filters')}
          </Button>
        </FilterSectionTitle>
        <DockRemodelSuperTypeBar
          $shipTypes={$shipTypes}
          selectedStypes={selectedStypes}
          onStypesChange={onStypesChange}
        />
      </div>

      {allIds.length > 0 && (
        <div>
          <FilterSectionTitle>
            <span>{__('Ship Types')}</span>
          </FilterSectionTitle>
          <FilterCardGrid>
            {allIds.map(id => {
              const label = $shipTypes?.[id]?.api_name || `#${id}`
              const isChecked = effective.includes(id)
              return (
                <FilterCardButton
                  key={id}
                  type="button"
                  $checked={isChecked}
                  aria-pressed={isChecked}
                  onClick={() => onStypesChange(toggleSingleStype(selectedStypes, id, allIds))}
                  onContextMenu={e => {
                    e.preventDefault()
                    onStypesChange(soloStypes([id], allIds))
                  }}
                >
                  {label}
                </FilterCardButton>
              )
            })}
          </FilterCardGrid>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 12 }}>
        <OptionGroup
          title={__('Fleet')}
          options={FLEET_OPTIONS}
          value={fleetFilter}
          onChange={onFleetFilterChange}
        />

        <div>
          <FilterSectionTitle><span>{__('Lock Status')}</span></FilterSectionTitle>
          <FilterCardGrid>
            <FilterCardButton
              type="button"
              $checked={lockedFilter[0]}
              aria-pressed={lockedFilter[0]}
              onClick={() => onLockedFilterChange(toggleLockedOption(lockedFilter, 0))}
            >
              {__('Locked')}
            </FilterCardButton>
            <FilterCardButton
              type="button"
              $checked={lockedFilter[1]}
              aria-pressed={lockedFilter[1]}
              onClick={() => onLockedFilterChange(toggleLockedOption(lockedFilter, 1))}
            >
              {__('Unlocked')}
            </FilterCardButton>
          </FilterCardGrid>
        </div>

        <OptionGroup
          title={__('Plan Status')}
          options={PLAN_OPTIONS}
          value={planFilter}
          onChange={onPlanFilterChange}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12 }}>
        <OptionGroup
          title={__('Material Filter')}
          options={MATERIAL_OPTIONS}
          value={materialFilter}
          onChange={onMaterialFilterChange}
        />

        <div>
          <FilterSectionTitle><span>{__('Reversible Remodels')}</span></FilterSectionTitle>
          <Checkbox
            checked={showConvertible}
            onChange={(e: React.FormEvent<HTMLInputElement>) => {
              const checked = e.target && 'checked' in e.target && typeof e.target.checked === 'boolean'
                ? e.target.checked
                : e.currentTarget.checked
              onShowConvertibleChange(checked)
            }}
            label={`${__('Show reversible conversions')} (${convertibleCount})`}
            style={{ marginBottom: 0 }}
          />
        </div>
      </div>
    </FilterPopoverBody>
  )

  return (
    <Popover
      content={content}
      placement="bottom-end"
      popoverClassName="lp-popover"
    >
      <Button icon="filter">
        {__('Filters')}
        {activeAdvancedFilterCount > 0 && (
          <Tag minimal round intent={Intent.PRIMARY} className="lp-tabular" style={{ marginLeft: 4 }}>
            {activeAdvancedFilterCount}
          </Tag>
        )}
      </Button>
    </Popover>
  )
}

export default DockRemodelFilterPopover
