import React, { Component } from 'react'
import { connect } from 'react-redux'
import {
  Button,
  ButtonGroup,
  Checkbox,
  Collapse,
  HTMLSelect,
  Icon,
  InputGroup,
  NonIdealState,
  Tag,
  Tooltip,
  Intent,
} from '@blueprintjs/core'
import Fuse from 'fuse.js'
import {
  dockRemodelableShipsSelector,
  $shipTypesSelector,
  $equipmentsSelector,
  equipInventorySelector,
  dockRemodelPrefsSelector,
  planSettingsSelector,
} from '../../utils/selectors'
import { updateDockRemodelPrefs } from '../../utils/config-helper'
import { addCost, emptyCost, calcAllShortages, hasEquipmentInCost } from '../../utils/kaisou-cost'
import { ShipAvatarBanner } from './ship-avatar-banner'
import {
  DockRemodelSuperTypeBar,
  DockRemodelFilterPopover,
} from './dock-remodel-filter'
import type {
  DockFleetFilter,
  DockMaterialFilter,
  DockPlanFilter,
} from './dock-remodel-filter'
import RemodelDetailDialog from './remodel-detail-dialog'
import type { QuickAddPlanPrefill } from './remodel-detail-dialog'
import {
  hasRemodelCost,
  buildCostSummaryItems,
  CostSummaryGrid,
  RemodelStatusTag,
  FLEET_LABEL_KEYS,
} from './plan-item'
import type { CostSummaryItem } from './plan-item'
import {
  SectionCard,
  FilterBar,
  FilterRow,
  DockShipGrid,
  DockShipCard,
  FONT_SIZE,
} from './ui-styles'
import type {
  DockRemodelableShip,
  DockRemodelPrefs,
  DockSortBy,
  EquipInventoryMap,
  MasterEquipmentMap,
  MasterShipTypeMap,
  PoiRootState,
  RemodelStatus,
  SummaryScope,
  UseItemMap,
} from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']
const EMPTY_ARRAY: number[] = []
const EMPTY_OBJECT: Record<string, never> = {}
const PAGE_SIZE = 50

const STATUS_RANK: Record<RemodelStatus, number> = {
  ready: 0,
  upcoming: 1,
  convertible: 2,
  maxed: 3,
}

type DockStatusFilter = 'all' | 'ready' | 'upcoming'

const isDockSortBy = (val: string): val is DockSortBy => {
  switch (val) {
    case 'status':
    case 'levelGap':
    case 'levelDesc':
    case 'rareFirst':
      return true
    default:
      return false
  }
}

const isSummaryScope = (val: string): val is SummaryScope => {
  switch (val) {
    case 'next':
    case 'all':
    case 'selected':
      return true
    default:
      return false
  }
}

const getSortComparator = (
  sortBy: DockSortBy,
): ((a: DockRemodelableShip, b: DockRemodelableShip) => number) => {
  switch (sortBy) {
    case 'levelGap':
      return (a, b) => (
        (a.nextStep ? a.nextStep.levelGap : 999) - (b.nextStep ? b.nextStep.levelGap : 999)
        || b.currentLv - a.currentLv
        || a.shipId - b.shipId
      )
    case 'levelDesc':
      return (a, b) => b.currentLv - a.currentLv || a.shipId - b.shipId
    case 'rareFirst':
      return (a, b) => (
        Number(b.hasAnyRareMaterial) - Number(a.hasAnyRareMaterial)
        || Number(b.hasAnyBlueprint) - Number(a.hasAnyBlueprint)
        || STATUS_RANK[a.status] - STATUS_RANK[b.status]
        || b.currentLv - a.currentLv
      )
    case 'status':
    default:
      return (a, b) => (
        STATUS_RANK[a.status] - STATUS_RANK[b.status]
        || (a.nextStep ? a.nextStep.levelGap : 999) - (b.nextStep ? b.nextStep.levelGap : 999)
        || b.currentLv - a.currentLv
        || a.shipId - b.shipId
      )
  }
}

interface FilteredShipsResult {
  convertibleCount: number
  allCount: number
  readyCount: number
  upcomingCount: number
  filtered: DockRemodelableShip[]
}

interface BudgetSummaryResult {
  targetCount: number
  selectedCount: number
  totalSelectedCount: number
  hasAnyCost: boolean
  items: CostSummaryItem[]
  shortCount: number
}

interface DockRemodelListOwnProps {
  onQuickAddPlan?: (prefill: QuickAddPlanPrefill) => void
  onQuickEditPlan?: (planId: string, targetLevel: number) => void
}

interface DockRemodelListStateProps {
  ships: DockRemodelableShip[]
  $shipTypes: MasterShipTypeMap
  prefs: DockRemodelPrefs
  resources: ReadonlyArray<number>
  useitems: UseItemMap
  equips: EquipInventoryMap
  $equips: MasterEquipmentMap
  showShipAvatar: boolean
}

type DockRemodelListProps = DockRemodelListOwnProps & DockRemodelListStateProps

interface DockRemodelListState {
  statusFilter: DockStatusFilter
  selectedStypes: number[] | null
  fleetFilter: DockFleetFilter
  planFilter: DockPlanFilter
  materialFilter: DockMaterialFilter
  query: string
  selectedShipIds: Record<number, boolean>
  summaryOpen: boolean
  visibleLimit: number
  detailShipId: number | null
}

class DockRemodelList extends Component<DockRemodelListProps, DockRemodelListState> {
  fuseShips: DockRemodelableShip[]

  fuse: Fuse<DockRemodelableShip>

  filterCache: {
    key: readonly unknown[]
    value: FilteredShipsResult
  } | null

  constructor(props: DockRemodelListProps) {
    super(props)
    this.state = {
      statusFilter: 'all',
      selectedStypes: null, // null = all
      fleetFilter: 'all',
      planFilter: 'all',
      materialFilter: 'all',
      query: '',
      selectedShipIds: {},
      summaryOpen: false,
      visibleLimit: PAGE_SIZE,
      detailShipId: null,
    }
    this.fuseShips = props.ships
    this.fuse = new Fuse<DockRemodelableShip>(this.fuseShips, {
      keys: ['shipName', 'shipYomi', 'searchableNames'],
      threshold: 0.3,
      ignoreLocation: true,
    })
    this.filterCache = null
  }

  componentDidUpdate(prevProps: DockRemodelListProps): void {
    if (this.props.ships !== prevProps.ships) {
      this.syncFuseCollection(this.props.ships)
    }
  }

  syncFuseCollection = (ships: DockRemodelableShip[]): void => {
    if (this.fuseShips !== ships) {
      this.fuseShips = ships
      this.fuse.setCollection(ships)
    }
  }

  updateFilterState = (patch: Partial<DockRemodelListState>): void => {
    this.setState(prev => ({
      ...prev,
      ...patch,
      visibleLimit: PAGE_SIZE,
    }))
  }

  handleLockedPrefChange = (next: [boolean, boolean]): void => {
    updateDockRemodelPrefs({ locked: next })
    this.setState({ visibleLimit: PAGE_SIZE })
  }

  handleShowConvertiblePrefChange = (next: boolean): void => {
    updateDockRemodelPrefs({ showConvertible: next })
    this.setState({ visibleLimit: PAGE_SIZE })
  }

  handleResetAllFilters = (): void => {
    this.setState({
      statusFilter: 'all',
      selectedStypes: null,
      fleetFilter: 'all',
      planFilter: 'all',
      materialFilter: 'all',
      query: '',
      visibleLimit: PAGE_SIZE,
    })
    updateDockRemodelPrefs({
      showConvertible: false,
      locked: [true, true],
    })
  }

  handleToggleSelectShip = (shipId: number) => (e: React.FormEvent<HTMLInputElement>): void => {
    e.stopPropagation()
    this.setState(prev => {
      const next: Record<number, boolean> = { ...prev.selectedShipIds }
      if (next[shipId]) {
        delete next[shipId]
      } else {
        next[shipId] = true
      }
      return { selectedShipIds: next }
    })
  }

  handleClearSelectedShips = (): void => {
    this.setState({ selectedShipIds: {} })
  }

  handleOpenDetail = (shipId: number): void => {
    this.setState({ detailShipId: shipId })
  }

  handleCloseDetail = (): void => {
    this.setState({ detailShipId: null })
  }

  handleLoadMore = (): void => {
    this.setState(prev => ({ visibleLimit: prev.visibleLimit + PAGE_SIZE }))
  }

  computeFilteredShips(): FilteredShipsResult {
    const { ships, prefs } = this.props
    const {
      statusFilter,
      selectedStypes,
      fleetFilter,
      planFilter,
      materialFilter,
      query,
    } = this.state

    const cacheKey: readonly unknown[] = [
      ships,
      prefs.showConvertible,
      prefs.locked[0],
      prefs.locked[1],
      prefs.sortBy,
      statusFilter,
      selectedStypes,
      fleetFilter,
      planFilter,
      materialFilter,
      query,
    ]
    if (
      this.filterCache
      && this.filterCache.key.every((val, i) => val === cacheKey[i])
    ) {
      return this.filterCache.value
    }

    this.syncFuseCollection(ships)

    const trimmedQuery = query.trim()
    let rankMap: Map<number, number> | null = null
    if (trimmedQuery) {
      const map = new Map<number, number>()
      this.fuse.search(trimmedQuery).forEach((result, idx) => {
        map.set(result.item.shipId, idx)
      })
      rankMap = map
    }

    const convertibleCount = ships.filter(s => s.status === 'convertible').length

    const baseFiltered = ships.filter(ship => {
      if (!prefs.showConvertible && ship.status === 'convertible') return false
      if (selectedStypes !== null && !selectedStypes.includes(ship.stype)) return false

      const [lockedYes, lockedNo] = prefs.locked
      if (ship.isLocked && !lockedYes) return false
      if (!ship.isLocked && !lockedNo) return false

      if (fleetFilter === 'none') {
        if (ship.fleetIndex >= 0) return false
      } else if (fleetFilter !== 'all') {
        if (ship.fleetIndex !== Number(fleetFilter)) return false
      }

      if (planFilter === 'inPlan' && !ship.activePlanId) return false
      if (planFilter === 'notInPlan' && ship.activePlanId) return false

      if (materialFilter === 'basic' && ship.hasAnyRareMaterial) return false
      if (materialFilter === 'blueprint' && !ship.hasAnyBlueprint) return false
      if (materialFilter === 'rare' && !ship.hasAnyRareMaterial) return false

      if (rankMap && !rankMap.has(ship.shipId)) return false
      return true
    })

    const readyCount = baseFiltered.filter(s => s.status === 'ready').length
    const upcomingCount = baseFiltered.filter(s => s.status === 'upcoming').length

    const statusFiltered = statusFilter === 'all'
      ? baseFiltered
      : baseFiltered.filter(s => s.status === statusFilter)

    const comparator = getSortComparator(prefs.sortBy)
    const sorted = statusFiltered.slice().sort((a, b) => {
      if (rankMap) {
        const diff = (rankMap.get(a.shipId) ?? 0) - (rankMap.get(b.shipId) ?? 0)
        if (diff !== 0) return diff
      }
      return comparator(a, b)
    })

    const value: FilteredShipsResult = {
      convertibleCount,
      allCount: baseFiltered.length,
      readyCount,
      upcomingCount,
      filtered: sorted,
    }
    this.filterCache = { key: cacheKey, value }
    return value
  }

  getActiveAdvancedFilterCount(): number {
    const { prefs } = this.props
    const {
      selectedStypes,
      fleetFilter,
      planFilter,
      materialFilter,
    } = this.state

    let count = 0
    if (selectedStypes !== null) count += 1
    if (fleetFilter !== 'all') count += 1
    if (planFilter !== 'all') count += 1
    if (materialFilter !== 'all') count += 1
    if (!prefs.locked[0] || !prefs.locked[1]) count += 1
    if (prefs.showConvertible) count += 1
    return count
  }

  computeBudgetSummary(filteredShips: DockRemodelableShip[]): BudgetSummaryResult {
    const {
      ships,
      prefs,
      resources,
      useitems,
      equips = EMPTY_OBJECT,
      $equips = EMPTY_OBJECT,
    } = this.props
    const { selectedShipIds } = this.state

    const validShipIds = new Set(ships.map(s => s.shipId))
    const totalSelectedCount = Object.keys(selectedShipIds)
      .filter(id => validShipIds.has(Number(id)))
      .length
    const selectedList = filteredShips.filter(s => selectedShipIds[s.shipId])
    const targetShips = prefs.summaryScope === 'selected' ? selectedList : filteredShips

    let totalCost = emptyCost()
    targetShips.forEach(ship => {
      if (prefs.summaryScope === 'all') {
        const cost = ship.remainingSteps.length > 0
          ? ship.remainingTotalCost
          : (ship.nextStep ? ship.nextStep.stepCost : emptyCost())
        totalCost = addCost(totalCost, cost)
      } else if (ship.nextStep) {
        totalCost = addCost(totalCost, ship.nextStep.stepCost)
      }
    })

    const costPresent = hasRemodelCost(totalCost)
    const items = costPresent
      ? buildCostSummaryItems(totalCost, resources, useitems, equips, $equips, 'aggregate')
      : []
    const shortCount = items.filter(item => item.gap > 0).length

    return {
      targetCount: targetShips.length,
      selectedCount: selectedList.length,
      totalSelectedCount,
      hasAnyCost: costPresent,
      items,
      shortCount,
    }
  }

  render(): React.ReactNode {
    const {
      ships,
      prefs,
      $shipTypes = EMPTY_OBJECT,
      resources = EMPTY_ARRAY,
      useitems = EMPTY_OBJECT,
      equips = EMPTY_OBJECT,
      $equips = EMPTY_OBJECT,
      showShipAvatar = true,
      onQuickAddPlan,
      onQuickEditPlan,
    } = this.props
    const {
      statusFilter,
      selectedStypes,
      fleetFilter,
      planFilter,
      materialFilter,
      query,
      selectedShipIds,
      summaryOpen,
      visibleLimit,
      detailShipId,
    } = this.state

    if (ships.length === 0) {
      return (
        <NonIdealState
          icon="wrench"
          title={__('No remodelable ships in dock')}
        />
      )
    }

    const {
      convertibleCount,
      allCount,
      readyCount,
      upcomingCount,
      filtered,
    } = this.computeFilteredShips()

    const visibleShips = filtered.slice(0, visibleLimit)
    const hasMore = filtered.length > visibleLimit
    const activeAdvancedFilterCount = this.getActiveAdvancedFilterCount()
    const budget = this.computeBudgetSummary(filtered)
    const detailShip = detailShipId !== null
      ? (ships.find(s => s.shipId === detailShipId) || null)
      : null

    return (
      <div>
        <FilterBar>
          <FilterRow style={{ justifyContent: 'space-between' }}>
            <div style={{ maxWidth: '100%', overflowX: 'auto' }}>
              <ButtonGroup>
                <Button
                  active={statusFilter === 'all'}
                  onClick={() => this.updateFilterState({ statusFilter: 'all' })}
                >
                  {__('All')} ({allCount})
                </Button>
                <Button
                  active={statusFilter === 'ready'}
                  intent={statusFilter === 'ready' ? Intent.SUCCESS : Intent.NONE}
                  onClick={() => this.updateFilterState({ statusFilter: 'ready' })}
                >
                  {__('Ready')} ({readyCount})
                </Button>
                <Button
                  active={statusFilter === 'upcoming'}
                  intent={statusFilter === 'upcoming' ? Intent.PRIMARY : Intent.NONE}
                  onClick={() => this.updateFilterState({ statusFilter: 'upcoming' })}
                >
                  {__('Upcoming')} ({upcomingCount})
                </Button>
              </ButtonGroup>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, flex: '1 1 200px', justifyContent: 'flex-end', minWidth: 0 }}>
              <InputGroup
                leftIcon="search"
                value={query}
                placeholder={__('Search ship name or remodel...')}
                onChange={e => this.updateFilterState({ query: e.target.value })}
                style={{ maxWidth: 220, flex: '1 1 140px' }}
                rightElement={query ? (
                  <Button
                    variant="minimal"
                    icon="cross"
                    aria-label={__('Reset Filters')}
                    onClick={() => this.updateFilterState({ query: '' })}
                  />
                ) : undefined}
              />
              <DockRemodelFilterPopover
                $shipTypes={$shipTypes}
                selectedStypes={selectedStypes}
                fleetFilter={fleetFilter}
                planFilter={planFilter}
                materialFilter={materialFilter}
                lockedFilter={prefs.locked}
                showConvertible={prefs.showConvertible}
                convertibleCount={convertibleCount}
                activeAdvancedFilterCount={activeAdvancedFilterCount}
                onStypesChange={next => this.updateFilterState({ selectedStypes: next })}
                onFleetFilterChange={next => this.updateFilterState({ fleetFilter: next })}
                onPlanFilterChange={next => this.updateFilterState({ planFilter: next })}
                onMaterialFilterChange={next => this.updateFilterState({ materialFilter: next })}
                onLockedFilterChange={this.handleLockedPrefChange}
                onShowConvertibleChange={this.handleShowConvertiblePrefChange}
                onResetAll={this.handleResetAllFilters}
              />
            </div>
          </FilterRow>

          <FilterRow style={{ justifyContent: 'space-between' }}>
            <DockRemodelSuperTypeBar
              $shipTypes={$shipTypes}
              selectedStypes={selectedStypes}
              onStypesChange={next => this.updateFilterState({ selectedStypes: next })}
            />

            <HTMLSelect
              minimal
              value={prefs.sortBy}
              onChange={e => {
                if (isDockSortBy(e.target.value)) {
                  updateDockRemodelPrefs({ sortBy: e.target.value })
                }
              }}
            >
              <option value="status">{__('Sort: Ready First')}</option>
              <option value="levelGap">{__('Sort: Level Gap')}</option>
              <option value="levelDesc">{__('Sort: Level Desc')}</option>
              <option value="rareFirst">{__('Sort: Rare Materials')}</option>
            </HTMLSelect>
          </FilterRow>
        </FilterBar>

        <SectionCard elevation={0} style={{ padding: '8px 12px', marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <Button
              variant="minimal"
              icon={summaryOpen ? 'chevron-down' : 'chevron-right'}
              onClick={() => this.setState(prev => ({ summaryOpen: !prev.summaryOpen }))}
            >
              <strong>{__('Cost Summary')}</strong>
              <span className="lp-tabular" style={{ marginLeft: 6, color: 'var(--lp-text-muted)', fontSize: FONT_SIZE.caption }}>
                ({budget.targetCount} {__('ships')})
              </span>
            </Button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {budget.shortCount > 0 && (
                <Tag minimal intent={Intent.DANGER} className="lp-tabular">
                  {__('Shortage')}: {budget.shortCount}
                </Tag>
              )}
              {budget.totalSelectedCount > 0 && (
                <Button
                  variant="minimal"
                  onClick={this.handleClearSelectedShips}
                >
                  {__('Clear Selection')} ({budget.totalSelectedCount})
                </Button>
              )}
              <HTMLSelect
                minimal
                value={prefs.summaryScope}
                onChange={e => {
                  if (isSummaryScope(e.target.value)) {
                    updateDockRemodelPrefs({ summaryScope: e.target.value })
                  }
                }}
              >
                <option value="next">{__('Next Remodel')}</option>
                <option value="all">{__('All Remaining')}</option>
                <option value="selected">{__('Selected Only')}</option>
              </HTMLSelect>
            </div>
          </div>

          <Collapse isOpen={summaryOpen}>
            <div style={{ marginTop: 10 }}>
              {budget.hasAnyCost ? (
                <CostSummaryGrid items={budget.items} />
              ) : (
                <span style={{ color: 'var(--lp-text-subtle)', fontSize: FONT_SIZE.caption }}>
                  {prefs.summaryScope === 'selected' && budget.selectedCount === 0
                    ? __('No ships selected')
                    : __('No remodel required')}
                </span>
              )}
            </div>
          </Collapse>
        </SectionCard>

        {filtered.length === 0 ? (
          <NonIdealState
            icon="search"
            title={__('No ships match current filters')}
            action={(
              <Button onClick={this.handleResetAllFilters}>
                {__('Reset Filters')}
              </Button>
            )}
          />
        ) : (
          <>
            <DockShipGrid>
              {visibleShips.map(ship => {
                const fleetLabelKey = FLEET_LABEL_KEYS[ship.fleetIndex]
                let hasReadyEquipShortage = false
                if (ship.status === 'ready' && ship.nextStep && hasEquipmentInCost(ship.nextStep.stepCost)) {
                  const eqShortages = calcAllShortages(ship.nextStep.stepCost, [], {}, equips)
                  hasReadyEquipShortage = Object.values(eqShortages.equipment).some(g => g.gapTotal > 0)
                }
                return (
                  <DockShipCard
                    key={ship.shipId}
                    elevation={0}
                    $status={ship.status}
                    role="button"
                    tabIndex={0}
                    onClick={() => this.handleOpenDetail(ship.shipId)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        this.handleOpenDetail(ship.shipId)
                      }
                    }}
                  >
                    <div
                      onClick={e => e.stopPropagation()}
                      onKeyDown={e => e.stopPropagation()}
                      style={{ flexShrink: 0 }}
                    >
                      <Checkbox
                        checked={Boolean(selectedShipIds[ship.shipId])}
                        aria-label={ship.shipName}
                        onChange={this.handleToggleSelectShip(ship.shipId)}
                        style={{ margin: '3px 0 0' }}
                      />
                    </div>
                    <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <ShipAvatarBanner
                          shipMasterId={ship.shipMasterId}
                          enabled={showShipAvatar}
                          variant="mini"
                        />
                        <span
                          style={{
                            fontWeight: 600,
                            fontSize: FONT_SIZE.body,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            flex: 1,
                            minWidth: 0,
                          }}
                        >
                          {ship.shipName}
                        </span>
                        <span className="lp-tabular" style={{ fontSize: FONT_SIZE.meta, color: 'var(--lp-text-muted)', flexShrink: 0 }}>
                          Lv.{ship.currentLv}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                        {ship.stypeName && <Tag minimal>{ship.stypeName}</Tag>}
                        <RemodelStatusTag ship={ship} showGap />
                        {hasReadyEquipShortage && (
                          <Tooltip content={__('Equipment shortage for next remodel')} popoverClassName="lp-popover lp-tooltip">
                            <Icon icon="warning-sign" size={12} intent={Intent.WARNING} />
                          </Tooltip>
                        )}
                        {ship.isLocked && <Icon icon="lock" size={11} style={{ color: 'var(--lp-text-subtle)' }} />}
                        {fleetLabelKey && (
                          <Tag minimal className="lp-tabular">
                            {__(fleetLabelKey)}
                          </Tag>
                        )}
                        {ship.activePlanId && (
                          <Tag minimal intent={Intent.PRIMARY}>
                            {__('In Plan')}
                          </Tag>
                        )}
                      </div>
                    </div>
                  </DockShipCard>
                )
              })}
            </DockShipGrid>

            {hasMore && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
                <Button onClick={this.handleLoadMore}>
                  {__('Show More')} ({visibleShips.length} / {filtered.length})
                </Button>
              </div>
            )}
          </>
        )}

        <RemodelDetailDialog
          ship={detailShip}
          onClose={this.handleCloseDetail}
          onQuickAddPlan={onQuickAddPlan}
          onQuickEditPlan={onQuickEditPlan}
          resources={resources}
          useitems={useitems}
          equips={equips}
          $equips={$equips}
          showShipAvatar={showShipAvatar}
        />
      </div>
    )
  }
}

const mapStateToProps = (state: PoiRootState): DockRemodelListStateProps => ({
  ships: dockRemodelableShipsSelector(state),
  $shipTypes: $shipTypesSelector(state),
  prefs: dockRemodelPrefsSelector(state),
  resources: state.info?.resources ?? EMPTY_ARRAY,
  useitems: state.info?.useitems ?? EMPTY_OBJECT,
  equips: equipInventorySelector(state),
  $equips: $equipmentsSelector(state),
  showShipAvatar: planSettingsSelector(state).showShipAvatar,
})

export default connect(mapStateToProps)(DockRemodelList)
