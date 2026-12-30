import React, { Component } from 'react'
import { connect } from 'react-redux'
import { createSelector } from 'reselect'
import {
  Card,
  Button,
  InputGroup,
  NumericInput,
  Checkbox,
  Tag,
  Collapse,
  Classes,
  Icon,
  Intent,
} from '@blueprintjs/core'
import { SlotitemIcon } from 'views/components/etc/icon'
import Fuse from 'fuse.js'
import { equipListSelector, $equipTypesSelector } from '../../utils/selectors'
import { FONT_SIZE } from './ui-styles'
import { MAX_LEVEL } from '../../utils/constants'
import type {
  ComposedEquipmentItem,
  FarmingTarget,
  FarmingTargetDraft,
  MasterEquipTypeMap,
} from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

interface ShipLookupEntry {
  shipName: string
  providerId: number
  providerName: string
}

interface EquipTargetEntry {
  shipMasterId: number
  shipName: string
  providerId: number
  providerName: string
  targetLevel: number | ''
}

interface AvailableEquipType {
  id: number
  name: string
  iconId: number
}

interface GroupedEquipmentResult {
  groups: Record<string, ComposedEquipmentItem[]>
  sortedTypeIds: string[]
}

interface EquipShipSelectorOwnProps {
  selectedTargets?: ReadonlyArray<FarmingTarget | FarmingTargetDraft>
  onChange?: (targets: FarmingTargetDraft[]) => void
}

interface EquipShipSelectorStateProps {
  equipList: ComposedEquipmentItem[]
  $equipTypes: MasterEquipTypeMap
}

type EquipShipSelectorProps = EquipShipSelectorOwnProps & EquipShipSelectorStateProps

interface EquipShipSelectorState {
  search: string
  selectedTypeIds: Set<number>
  expandedEquipIds: Set<number>
  targets: Record<number, EquipTargetEntry>
  batchLevel: string
}

class EquipShipSelector extends Component<EquipShipSelectorProps, EquipShipSelectorState> {
  fuse: Fuse<ComposedEquipmentItem>

  _typesCache: {
    equipList: ComposedEquipmentItem[]
    $equipTypes: MasterEquipTypeMap
    result: AvailableEquipType[]
  } | null

  _groupsCache: {
    equipList: ComposedEquipmentItem[]
    search: string
    selectedTypeIds: Set<number>
    result: GroupedEquipmentResult
  } | null

  constructor(props: EquipShipSelectorProps) {
    super(props)
    const targetsMap = this.buildTargetsMap(props.selectedTargets, props.equipList)

    this.state = {
      search: '',
      selectedTypeIds: new Set<number>(),
      expandedEquipIds: new Set<number>(),
      targets: targetsMap,
      batchLevel: '',
    }

    this.fuse = new Fuse<ComposedEquipmentItem>([], {
      keys: ['name', 'typeName'],
      shouldSort: true,
      threshold: 0.4,
      ignoreLocation: true,
    })
    this._typesCache = null
    this._groupsCache = null
  }

  buildShipLookup(equipList?: ReadonlyArray<ComposedEquipmentItem>): Record<number, ShipLookupEntry> {
    const lookup: Record<number, ShipLookupEntry> = {}
    if (!equipList) return lookup
    equipList.forEach(eq => {
      eq.ships.forEach(s => {
        if (!lookup[s.shipId]) {
          lookup[s.shipId] = { shipName: s.shipName, providerId: s.providerId, providerName: s.providerName }
        }
      })
    })
    return lookup
  }

  buildTargetsMap(
    selectedTargets?: ReadonlyArray<FarmingTarget | FarmingTargetDraft>,
    equipList?: ReadonlyArray<ComposedEquipmentItem>,
  ): Record<number, EquipTargetEntry> {
    const map: Record<number, EquipTargetEntry> = {}
    if (!selectedTargets || !selectedTargets.length) return map
    const shipLookup = this.buildShipLookup(equipList)
    selectedTargets.forEach(t => {
      const s = shipLookup[t.shipMasterId]
      map[t.shipMasterId] = {
        shipMasterId: t.shipMasterId,
        shipName: s ? s.shipName : `Ship#${t.shipMasterId}`,
        providerId: s ? s.providerId : t.shipMasterId,
        providerName: s ? s.providerName : '',
        targetLevel: t.targetLevel || 50,
      }
    })
    return map
  }

  componentDidMount(): void {
    this.updateFuseCollection(this.props.equipList)
  }

  componentDidUpdate(prevProps: EquipShipSelectorProps): void {
    if (this.props.equipList !== prevProps.equipList) {
      this.updateFuseCollection(this.props.equipList)
    }

    const equipLoaded = this.props.equipList.length > 0
    const prevLoaded = prevProps.equipList.length > 0

    if (!prevLoaded && equipLoaded) {
      const targetsMap = this.buildTargetsMap(this.props.selectedTargets, this.props.equipList)
      this.setState(prev => {
        const merged: Record<number, EquipTargetEntry> = { ...prev.targets }
        Object.entries(targetsMap).forEach(([idStr, t]) => {
          const id = Number(idStr)
          const existing = merged[id]
          if (!existing) {
            merged[id] = t
          } else {
            merged[id] = { ...existing, shipName: t.shipName, providerName: t.providerName }
          }
        })
        return { targets: merged }
      })
    }
  }

  updateFuseCollection = (equipList: ComposedEquipmentItem[]): void => {
    this.fuse.setCollection(equipList)
  }

  getAvailableTypes(
    equipList: ComposedEquipmentItem[],
    $equipTypes: MasterEquipTypeMap,
  ): AvailableEquipType[] {
    if (
      this._typesCache &&
      this._typesCache.equipList === equipList &&
      this._typesCache.$equipTypes === $equipTypes
    ) {
      return this._typesCache.result
    }

    const availableTypesMap: Record<number, AvailableEquipType> = {}
    equipList.forEach(eq => {
      const tId = eq.typeId || 999
      if (!availableTypesMap[tId]) {
        const typeInfo = $equipTypes[tId]
        availableTypesMap[tId] = {
          id: tId,
          name: typeInfo?.api_name || 'Others',
          iconId: eq.iconId,
        }
      }
    })
    const result = Object.values(availableTypesMap).sort((a, b) => a.id - b.id)
    this._typesCache = { equipList, $equipTypes, result }
    return result
  }

  getGroupedEquipment(
    equipList: ComposedEquipmentItem[],
    search: string,
    selectedTypeIds: Set<number>,
  ): GroupedEquipmentResult {
    if (
      this._groupsCache &&
      this._groupsCache.equipList === equipList &&
      this._groupsCache.search === search &&
      this._groupsCache.selectedTypeIds === selectedTypeIds
    ) {
      return this._groupsCache.result
    }

    let filtered = equipList
    if (search) {
      filtered = this.fuse.search(search).map(r => r.item)
    }

    if (selectedTypeIds.size > 0) {
      filtered = filtered.filter(eq => selectedTypeIds.has(eq.typeId || 999))
    }

    const groups: Record<string, ComposedEquipmentItem[]> = {}
    filtered.forEach(eq => {
      const typeId = eq.typeId || 999
      const key = String(typeId)
      let bucket = groups[key]
      if (!bucket) {
        bucket = []
        groups[key] = bucket
      }
      bucket.push(eq)
    })
    const sortedTypeIds = Object.keys(groups).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))

    const result: GroupedEquipmentResult = { groups, sortedTypeIds }
    this._groupsCache = { equipList, search, selectedTypeIds, result }
    return result
  }

  handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    this.setState({ search: e.target.value })
  }

  handleTypeToggle = (typeId: number): void => {
    this.setState(prev => {
      const next = new Set(prev.selectedTypeIds)
      if (next.has(typeId)) {
        next.delete(typeId)
      } else {
        next.add(typeId)
      }
      return { selectedTypeIds: next }
    })
  }

  handleExpandToggle = (equipId: number): void => {
    this.setState(prev => {
      const next = new Set(prev.expandedEquipIds)
      if (next.has(equipId)) {
        next.delete(equipId)
      } else {
        next.add(equipId)
      }
      return { expandedEquipIds: next }
    })
  }

  handleCheckShip = (
    shipMasterId: number,
    shipName: string,
    providerId: number,
    providerName: string,
  ): void => {
    const { targets, batchLevel } = this.state
    const nextTargets: Record<number, EquipTargetEntry> = { ...targets }
    if (nextTargets[shipMasterId]) {
      delete nextTargets[shipMasterId]
    } else {
      nextTargets[shipMasterId] = {
        shipMasterId,
        shipName,
        providerId,
        providerName,
        targetLevel: parseInt(batchLevel, 10) || 50,
      }
    }
    this.setState({ targets: nextTargets })
    this.notifyChange(nextTargets)
  }

  handleTargetLevelChange = (shipMasterId: number, value: string): void => {
    const { targets } = this.state
    const existing = targets[shipMasterId]
    if (!existing) return
    const trimmed = value.trim()
    const level = trimmed === '' ? '' : parseInt(trimmed, 10)
    const nextTargets: Record<number, EquipTargetEntry> = {
      ...targets,
      [shipMasterId]: {
        ...existing,
        targetLevel: trimmed === '' || Number.isNaN(level) ? '' : level,
      },
    }
    this.setState({ targets: nextTargets })
    this.notifyChange(nextTargets)
  }

  handleRemoveTarget = (shipMasterId: number): void => {
    const { targets } = this.state
    if (!targets[shipMasterId]) return
    const nextTargets: Record<number, EquipTargetEntry> = { ...targets }
    delete nextTargets[shipMasterId]
    this.setState({ targets: nextTargets })
    this.notifyChange(nextTargets)
  }

  handleApplyBatchLevel = (): void => {
    const { batchLevel, targets } = this.state
    const level = parseInt(batchLevel, 10)
    if (!level || level < 1 || level > MAX_LEVEL) {
      this.setState({ batchLevel: '' })
      return
    }
    const nextTargets: Record<number, EquipTargetEntry> = {}
    Object.values(targets).forEach(t => {
      nextTargets[t.shipMasterId] = { ...t, targetLevel: level }
    })
    this.setState({ targets: nextTargets })
    this.notifyChange(nextTargets)
  }

  notifyChange = (targets: Record<number, EquipTargetEntry>): void => {
    const { onChange } = this.props
    if (onChange) {
      onChange(Object.values(targets).map(t => ({
        shipMasterId: t.shipMasterId,
        targetLevel: t.targetLevel,
      })))
    }
  }

  render(): React.ReactNode {
    const { equipList, $equipTypes } = this.props
    const { search, selectedTypeIds, expandedEquipIds, targets, batchLevel } = this.state

    if (equipList.length === 0) {
      return (
        <div className={Classes.TEXT_MUTED} style={{ padding: 12, textAlign: 'center' }}>
          {__('No equipment data. Try syncing in Settings.')}
        </div>
      )
    }

    const availableTypes = this.getAvailableTypes(equipList, $equipTypes)
    const { groups, sortedTypeIds } = this.getGroupedEquipment(equipList, search, selectedTypeIds)
    const selectedTargetList = Object.values(targets)

    return (
      <div className="equip-ship-selector" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ flexShrink: 0, marginBottom: 8 }}>
          <InputGroup
            leftIcon="search"
            placeholder={__('Search equipment...')}
            value={search}
            onChange={this.handleSearchChange}
            style={{ marginBottom: 8 }}
          />
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(60px, 1fr))',
              gap: 4,
              maxHeight: 64,
              overflowY: 'auto',
            }}
          >
            {availableTypes.map(t => {
              const isSelected = selectedTypeIds.has(t.id)
              return (
                <div
                  key={t.id}
                  title={t.name}
                  onClick={() => this.handleTypeToggle(t.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2,
                    padding: '2px 4px',
                    borderRadius: 3,
                    cursor: 'pointer',
                    border: `1px solid ${isSelected ? 'var(--lp-primary)' : 'transparent'}`,
                    background: isSelected ? 'var(--lp-primary-soft)' : 'transparent',
                    opacity: isSelected ? 1 : 0.65,
                  }}
                >
                  <Checkbox
                    checked={isSelected}
                    onClick={e => e.stopPropagation()}
                    onChange={() => this.handleTypeToggle(t.id)}
                    style={{ margin: 0, minHeight: 0 }}
                  />
                  <div
                    className="equip-icon-wrapper"
                    style={{ width: 28, height: 28 }}
                  >
                    <SlotitemIcon slotitemId={t.iconId} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', minHeight: 80, marginBottom: 8 }}>
          {sortedTypeIds.map(typeId => (
            <div key={typeId}>
              {(groups[typeId] || []).map(eq => {
                const isExpanded = expandedEquipIds.has(eq.id)
                return (
                  <Card key={eq.id} elevation={0} style={{ marginBottom: 4, padding: 6 }}>
                    <div
                      style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', gap: 8 }}
                      onClick={() => this.handleExpandToggle(eq.id)}
                    >
                      <div className="equip-icon-wrapper" style={{ width: 32, height: 32 }}>
                        <SlotitemIcon slotitemId={eq.iconId} />
                      </div>
                      <span style={{ flex: 1, fontSize: FONT_SIZE.body }}>{eq.name}</span>
                      <Tag minimal round>{eq.ships.length}</Tag>
                      <Icon icon={isExpanded ? 'chevron-up' : 'chevron-down'} />
                    </div>
                    <Collapse isOpen={isExpanded}>
                      <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--lp-divider)' }}>
                        {eq.ships.map(s => {
                          const target = targets[s.shipId]
                          const isChecked = Boolean(target)
                          return (
                            <div
                              key={`${s.shipId}-${s.providerId}`}
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                minHeight: 36,
                                padding: '3px 6px',
                                marginBottom: 2,
                                background: isChecked ? 'var(--lp-primary-soft)' : 'transparent',
                                borderRadius: 3,
                                gap: 6,
                              }}
                            >
                              <Checkbox
                                checked={isChecked}
                                onChange={() => this.handleCheckShip(
                                  s.shipId, s.shipName, s.providerId, s.providerName
                                )}
                                label={s.shipName || s.providerName}
                                style={{ flex: '1 1 120px', minWidth: 0, margin: 0, fontSize: FONT_SIZE.meta }}
                              />
                              <Tag minimal className="lp-tabular">Lv.{s.level}</Tag>
                              {isChecked && (
                                <div style={{ width: 68, flexShrink: 0 }}>
                                  <NumericInput
                                    fill
                                    buttonPosition="none"
                                    value={target && target.targetLevel !== '' ? String(target.targetLevel) : ''}
                                    onValueChange={(_, valueAsString) => this.handleTargetLevelChange(s.shipId, valueAsString)}
                                    min={1}
                                    max={MAX_LEVEL}
                                  />
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </Collapse>
                  </Card>
                )
              })}
            </div>
          ))}
          {sortedTypeIds.length === 0 && (
            <div className={Classes.TEXT_MUTED} style={{ textAlign: 'center', padding: 20 }}>
              {__('No equipment matches filter.')}
            </div>
          )}
        </div>

        {selectedTargetList.length > 0 && (
          <div style={{ flexShrink: 0, borderTop: '1px solid var(--lp-divider)', paddingTop: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', marginBottom: 6, gap: 6 }}>
              <strong style={{ fontSize: FONT_SIZE.meta }}>
                {__('Selected')} ({selectedTargetList.length}):
              </strong>
              <div style={{ width: 104, flexShrink: 0 }}>
                <NumericInput
                  fill
                  buttonPosition="none"
                  value={batchLevel}
                  onValueChange={(_, valueAsString) => this.setState({ batchLevel: valueAsString })}
                  placeholder={__('Target Level')}
                  min={1}
                  max={MAX_LEVEL}
                />
              </div>
              <Button onClick={this.handleApplyBatchLevel} disabled={!batchLevel}>
                {__('Apply All')}
              </Button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxHeight: 56, overflowY: 'auto' }}>
              {selectedTargetList.map(t => (
                <Tag
                  key={t.shipMasterId}
                  minimal
                  intent={Intent.PRIMARY}
                  onRemove={() => this.handleRemoveTarget(t.shipMasterId)}
                >
                  {t.shipName} → Lv.{t.targetLevel}
                </Tag>
              ))}
            </div>
          </div>
        )}
      </div>
    )
  }
}

const mapStateToProps = createSelector(
  [equipListSelector, $equipTypesSelector],
  (equipList, $equipTypes): EquipShipSelectorStateProps => ({
    equipList,
    $equipTypes,
  }),
)

export default connect(mapStateToProps)(EquipShipSelector)
