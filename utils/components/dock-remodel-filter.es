import React from 'react'
import PropTypes from 'prop-types'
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

const { __ } = window.i18n['poi-plugin-leveling-plan']

const FLEET_OPTIONS = [
  { key: 'all', label: 'All' },
  { key: '0', label: 'Fleet 1' },
  { key: '1', label: 'Fleet 2' },
  { key: '2', label: 'Fleet 3' },
  { key: '3', label: 'Fleet 4' },
  { key: 'none', label: 'Not in Fleet' },
]

const PLAN_OPTIONS = [
  { key: 'all', label: 'All' },
  { key: 'inPlan', label: 'In Plan' },
  { key: 'notInPlan', label: 'Not in Plan' },
]

const MATERIAL_OPTIONS = [
  { key: 'all', label: 'All' },
  { key: 'basic', label: 'Basic Resources Only' },
  { key: 'blueprint', label: 'Needs Blueprint' },
  { key: 'rare', label: 'Needs Rare Materials / Equipment' },
]

const getArrayInclusion = (selectedIds, subIds) => (
  subIds.length > 0 && subIds.every(id => selectedIds.includes(id))
)

export const getAllStypeIds = ($shipTypes) => (
  Object.keys($shipTypes || {})
    .map(id => Number(id))
    .filter(id => id > 0)
    .sort((a, b) => a - b)
)

const normalizeNextStypes = (nextIds, allIds) => (
  allIds.length > 0 && allIds.every(id => nextIds.includes(id))
    ? null
    : nextIds
)

export const toggleAllStypes = (selectedStypes) => (
  selectedStypes === null ? [] : null
)

export const toggleSuperType = (selectedStypes, subIds, allIds) => {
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

export const toggleSingleStype = (selectedStypes, stypeId, allIds) => {
  const current = selectedStypes === null ? allIds : selectedStypes
  const next = current.includes(stypeId)
    ? current.filter(id => id !== stypeId)
    : [...current, stypeId]
  return normalizeNextStypes(next, allIds)
}

export const soloStypes = (ids, allIds) => normalizeNextStypes(ids.slice(), allIds)

export const toggleLockedOption = (lockedFilter, index) => {
  const next = [lockedFilter[0], lockedFilter[1]]
  next[index] = !next[index]
  return next
}

const OptionGroup = ({ title, options, value, onChange }) => (
  <div>
    <FilterSectionTitle><span>{title}</span></FilterSectionTitle>
    <FilterCardGrid>
      {options.map(opt => {
        const isChecked = value === opt.key
        return (
          <FilterCardButton
            key={opt.key}
            type="button"
            $compact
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

export const DockRemodelSuperTypeBar = ({
  $shipTypes,
  selectedStypes,
  onStypesChange,
  compact = true,
}) => {
  const allIds = getAllStypeIds($shipTypes)
  const effective = selectedStypes === null ? allIds : selectedStypes
  const allChecked = selectedStypes === null

  return (
    <FilterCardGrid>
      <FilterCardButton
        type="button"
        $compact={compact}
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
            $compact={compact}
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

DockRemodelSuperTypeBar.propTypes = {
  $shipTypes: PropTypes.object,
  selectedStypes: PropTypes.array,
  onStypesChange: PropTypes.func.isRequired,
  compact: PropTypes.bool,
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
}) => {
  const allIds = getAllStypeIds($shipTypes)
  const effective = selectedStypes === null ? allIds : selectedStypes

  const content = (
    <FilterPopoverBody>
      <div>
        <FilterSectionTitle>
          <span>{__('Ship Type Categories')}</span>
          <Button size="small" variant="minimal" intent={Intent.WARNING} onClick={onResetAll}>
            {__('Reset Filters')}
          </Button>
        </FilterSectionTitle>
        <DockRemodelSuperTypeBar
          $shipTypes={$shipTypes}
          selectedStypes={selectedStypes}
          onStypesChange={onStypesChange}
          compact={false}
        />
      </div>

      {allIds.length > 0 && (
        <div>
          <FilterSectionTitle>
            <span>{__('Ship Types')}</span>
          </FilterSectionTitle>
          <FilterCardGrid>
            {allIds.map(id => {
              const stype = $shipTypes[id]
              const label = stype && stype.api_name ? stype.api_name : `#${id}`
              const isChecked = effective.includes(id)
              return (
                <FilterCardButton
                  key={id}
                  type="button"
                  $compact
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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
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
              $compact
              $checked={lockedFilter[0]}
              aria-pressed={lockedFilter[0]}
              onClick={() => onLockedFilterChange(toggleLockedOption(lockedFilter, 0))}
            >
              {__('Locked')}
            </FilterCardButton>
            <FilterCardButton
              type="button"
              $compact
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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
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
            onChange={e => onShowConvertibleChange(e.target.checked)}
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
      <Button size="small" icon="filter">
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

DockRemodelFilterPopover.propTypes = {
  $shipTypes: PropTypes.object,
  selectedStypes: PropTypes.array,
  fleetFilter: PropTypes.string.isRequired,
  planFilter: PropTypes.string.isRequired,
  materialFilter: PropTypes.string.isRequired,
  lockedFilter: PropTypes.array.isRequired,
  showConvertible: PropTypes.bool.isRequired,
  convertibleCount: PropTypes.number.isRequired,
  activeAdvancedFilterCount: PropTypes.number.isRequired,
  onStypesChange: PropTypes.func.isRequired,
  onFleetFilterChange: PropTypes.func.isRequired,
  onPlanFilterChange: PropTypes.func.isRequired,
  onMaterialFilterChange: PropTypes.func.isRequired,
  onLockedFilterChange: PropTypes.func.isRequired,
  onShowConvertibleChange: PropTypes.func.isRequired,
  onResetAll: PropTypes.func.isRequired,
}

export default DockRemodelFilterPopover
