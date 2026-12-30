import React from 'react'
import { Button, ProgressBar, Tag, Tooltip, Intent, Icon } from '@blueprintjs/core'
import { MaterialIcon, SlotitemIcon } from 'views/components/etc/icon'
import { UseitemIcon } from './useitem-icon'
import { ShipAvatarBanner } from './ship-avatar-banner'
import {
  PlanCard,
  PlanCardHeader,
  PlanCardHeaderLeft,
  PlanCardMain,
  CardTitleGroup,
  ShipTitle,
  LevelSpan,
  ActionGroup,
  ProgressMeta,
  MapChipsRow,
  MapChip,
  CostStrip,
  FarmingGrid,
  FarmingHeaderGrid,
  FarmingDetailGroup,
  FarmingMobileLabel,
  ResourceGrid,
  ResourceTile,
  FONT_SIZE,
} from './ui-styles'
import {
  getShipRemodelCost,
  calcAllShortages,
  hasAnyCost,
  hasEquipmentInCost,
  groupEquipmentById,
} from '../../utils/kaisou-cost'
import type {
  DockRemodelableShip,
  EquipEntry,
  EquipInventoryMap,
  EquipShortageRow,
  FarmingInstanceDetail,
  FarmingPlanDetail,
  KaisouMaterialsMap,
  MasterEquipmentMap,
  MasterShipMap,
  PartialRemodelCost,
  PlanDetail,
  RawEquipInput,
  UseItemMap,
} from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

export const MATERIAL_ICON_ID: Record<number, number> = { 1: 6, 2: 5, 3: 7, 4: 8 }
export const FLEET_LABEL_KEYS: readonly string[] = ['Fleet 1', 'Fleet 2', 'Fleet 3', 'Fleet 4']

export interface FormattedEquipDemand {
  id: number
  name: string
  iconId: number
  rows: Array<{ stars: number; count: number }>
  tiersText: string
  displayText: string
}

export interface ResourceCostSummaryItem {
  key: string
  type: 'resource'
  icon: React.ReactNode
  count: number
  gap: number
}

export interface ConsumableCostSummaryItem {
  key: string
  type: 'consumable'
  icon: React.ReactNode
  count: number
  gap: number
}

export interface EquipmentCostSummaryItem {
  key: string
  type: 'equipment'
  equipId: number
  name: string
  icon: React.ReactNode
  count: number
  tiersText: string
  displayText: string
  rows: EquipShortageRow[]
  gap: number
  tooltip: string
}

export type CostSummaryItem =
  | ResourceCostSummaryItem
  | ConsumableCostSummaryItem
  | EquipmentCostSummaryItem

export type CostSummaryDisplayItem =
  | {
    key: string
    icon: React.ReactNode
    count: number
    gap?: number
    displayText?: string
    tooltip?: string
  }
  | {
    key: string
    icon: React.ReactNode
    count?: number
    gap?: number
    displayText: string
    tooltip?: string
  }

export interface CostSummaryGridProps {
  items: ReadonlyArray<CostSummaryDisplayItem>
}

export interface RemodelStatusTagProps {
  ship: Pick<DockRemodelableShip, 'status' | 'nextStep'>
  showGap?: boolean
}

export interface RemodelCostDisplayProps {
  cost: PartialRemodelCost | null | undefined
  resources?: ReadonlyArray<number>
  useitems?: UseItemMap
  equips?: EquipInventoryMap
  $equips?: MasterEquipmentMap
  scope?: 'aggregate' | 'detail'
}

export interface PlanItemProps {
  planDetail: PlanDetail | null | undefined
  onEdit: (planId: string) => void
  onDelete: (planId: string) => void
  onComplete: (planId: string) => void
  $ships?: MasterShipMap
  resources?: ReadonlyArray<number>
  useitems?: UseItemMap
  equips?: EquipInventoryMap
  $equips?: MasterEquipmentMap
  kaisouMaterials?: KaisouMaterialsMap | null
  showShipAvatar?: boolean
}

export interface FarmingPlanItemProps {
  planDetail: FarmingPlanDetail | null | undefined
  showShipAvatar?: boolean
  onEdit: (planId: string) => void
  onDelete: (planId: string) => void
}

export const formatEquipStars = (stars?: number | null): string => {
  const num = stars ?? 0
  if (num >= 10) return __('★max')
  if (num > 0) return `★+${num}`
  return ''
}

const formatEquipTiersText = (
  rows: ReadonlyArray<{ stars: number; count?: number; required?: number }>,
): string => (
  rows.map(r => {
    const req = r.required ?? r.count
    const starLabel = formatEquipStars(r.stars)
    return starLabel ? `${starLabel} ×${req}` : `×${req}`
  }).join(', ')
)

const resolveEquipMeta = (
  equipId: number,
  $equips?: MasterEquipmentMap,
): { name: string; iconId: number } => {
  const master = $equips?.[equipId]
  const name = master && master.api_name ? master.api_name : `Equip#${equipId}`
  const rawIcon = master && Array.isArray(master.api_type) ? Number(master.api_type[3]) : 0
  const iconId = rawIcon > 0 ? rawIcon : 0
  return { name, iconId }
}

export const formatEquipDemandList = (
  equipment: ReadonlyArray<EquipEntry | RawEquipInput> | null | undefined,
  $equips: MasterEquipmentMap = {},
): FormattedEquipDemand[] => (
  groupEquipmentById(equipment).map(({ id, rows }) => {
    const { name, iconId } = resolveEquipMeta(id, $equips)
    const tiersText = formatEquipTiersText(rows)
    return {
      id,
      name,
      iconId,
      rows,
      tiersText,
      displayText: `${name} ${tiersText}`,
    }
  })
)

export const hasRemodelCost = hasAnyCost

export const buildCostSummaryItems = (
  totalCost: PartialRemodelCost | null | undefined,
  resources: ReadonlyArray<number> | null | undefined,
  useitems: UseItemMap | null | undefined,
  equipInventory: EquipInventoryMap = {},
  $equips: MasterEquipmentMap = {},
  scope: 'aggregate' | 'detail' = 'aggregate',
): CostSummaryItem[] => {
  const safeCost: PartialRemodelCost = totalCost || {}
  const shortages = calcAllShortages(safeCost, resources, useitems, equipInventory)
  const items: CostSummaryItem[] = []

  if (safeCost.ammo && safeCost.ammo > 0) {
    items.push({
      key: 'ammo',
      type: 'resource',
      icon: <MaterialIcon materialId={2} className="material-icon-sm" />,
      count: safeCost.ammo,
      gap: shortages.ammo.gap,
    })
  }
  if (safeCost.steel && safeCost.steel > 0) {
    items.push({
      key: 'steel',
      type: 'resource',
      icon: <MaterialIcon materialId={3} className="material-icon-sm" />,
      count: safeCost.steel,
      gap: shortages.steel.gap,
    })
  }

  Object.entries(safeCost.consumable || {}).forEach(([itemId, count]) => {
    const numId = Number(itemId)
    const isMaterial = numId >= 1 && numId <= 4
    const materialId = isMaterial ? MATERIAL_ICON_ID[numId] : undefined
    items.push({
      key: `c-${itemId}`,
      type: 'consumable',
      icon: materialId !== undefined
        ? <MaterialIcon materialId={materialId} className="material-icon-sm" />
        : <UseitemIcon useitemId={numId} className="useitem-icon-sm" />,
      count,
      gap: shortages.consumable[itemId]?.gap ?? 0,
    })
  })

  Object.keys(shortages.equipment)
    .sort((a, b) => Number(a) - Number(b))
    .forEach(equipIdStr => {
      const equipId = Number(equipIdStr)
      const group = shortages.equipment[equipIdStr]
      if (!group) return
      const { name, iconId } = resolveEquipMeta(equipId, $equips)
      const tiersText = formatEquipTiersText(group.rows)
      const displayText = `${name} ${tiersText}`
      const gap = scope === 'detail' ? 0 : group.gapTotal

      const invEntry = equipInventory[equipId]
      const tooltipParts = [displayText]
      if (scope === 'detail') {
        tooltipParts.push(__('Shared inventory across plans'))
      } else if (invEntry) {
        if ((invEntry.equippedCount ?? 0) > 0) {
          tooltipParts.push(`${__('Equipped (excluded)')}: ${invEntry.equippedCount}`)
        }
        if ((invEntry.lockedCount ?? 0) > 0) {
          tooltipParts.push(`${__('Locked (excluded)')}: ${invEntry.lockedCount}`)
        }
      }
      tooltipParts.push(__('Inventory may lag after consumption'))

      items.push({
        key: `e-${equipIdStr}`,
        type: 'equipment',
        equipId,
        name,
        icon: iconId > 0
          ? (
            <span className="slotitem-icon-sm">
              <SlotitemIcon slotitemId={iconId} />
            </span>
          )
          : null,
        count: group.requiredTotal,
        tiersText,
        displayText,
        rows: group.rows,
        gap,
        tooltip: tooltipParts.join(' · '),
      })
    })

  return items
}

export const CostSummaryGrid = ({ items }: CostSummaryGridProps): React.ReactElement => (
  <ResourceGrid>
    {items.map(item => {
      const displayText = 'displayText' in item ? item.displayText : undefined
      const tooltip = 'tooltip' in item ? item.tooltip : undefined
      const gap = item.gap ?? 0
      const labelNode = (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          {item.icon}
          <strong style={{ fontSize: displayText ? FONT_SIZE.caption : FONT_SIZE.meta, wordBreak: 'break-word' }}>
            {displayText ? displayText : (item.count ?? 0).toLocaleString()}
          </strong>
        </span>
      )
      return (
        <ResourceTile key={item.key} $short={gap > 0}>
          {tooltip ? (
            <Tooltip content={tooltip} popoverClassName="lp-popover lp-tooltip">
              {labelNode}
            </Tooltip>
          ) : labelNode}
          {gap > 0 && (
            <Tag minimal intent={Intent.DANGER} style={{ flexShrink: 0 }}>
              -{gap.toLocaleString()}
            </Tag>
          )}
        </ResourceTile>
      )
    })}
  </ResourceGrid>
)

export const RemodelStatusTag = ({ ship, showGap = false }: RemodelStatusTagProps): React.ReactElement => {
  if (ship.status === 'ready') {
    return (
      <Tag minimal intent={Intent.SUCCESS}>
        {__('Ready')}
      </Tag>
    )
  }
  if (ship.status === 'convertible') {
    return (
      <Tag minimal intent={Intent.WARNING}>
        {__('Reversible')}
      </Tag>
    )
  }
  const gap = ship.nextStep ? ship.nextStep.levelGap : 0
  return (
    <Tag minimal intent={Intent.PRIMARY} className="lp-tabular">
      {showGap ? `-${gap} Lv` : __('Upcoming')}
    </Tag>
  )
}

export const RemodelCostDisplay = React.memo(({
  cost,
  resources,
  useitems,
  equips = {},
  $equips = {},
  scope = 'aggregate',
}: RemodelCostDisplayProps) => {
  if (!hasRemodelCost(cost)) {
    return <span style={{ color: 'var(--lp-text-subtle)' }}>{__('No remodel required')}</span>
  }

  const items = buildCostSummaryItems(cost, resources, useitems, equips, $equips, scope)

  return (
    <span className="lp-tabular" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      {items.map(item => {
        const isResource = item.type === 'resource'
        const isEquip = item.type === 'equipment'
        const tooltip = isEquip ? item.tooltip : undefined
        const label = isEquip
          ? item.displayText
          : (isResource ? item.count.toLocaleString() : item.count)
        const gapText = isResource ? item.gap.toLocaleString() : item.gap
        const node = (
          <span
            key={tooltip ? undefined : item.key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              color: item.gap > 0 ? 'var(--lp-danger)' : 'var(--lp-text-muted)',
            }}
          >
            {item.icon}
            <span>{label}</span>
            {item.gap > 0 && (
              <Tag minimal intent={Intent.DANGER}>-{gapText}</Tag>
            )}
          </span>
        )
        return tooltip ? (
          <Tooltip key={item.key} content={tooltip} popoverClassName="lp-popover lp-tooltip">
            {node}
          </Tooltip>
        ) : node
      })}
    </span>
  )
})

const translateMissingReason = (key?: string): string => {
  switch (key) {
    case 'Ship does not match dock':
      return __('Ship does not match dock')
    case 'Ship master data not found':
      return __('Ship master data not found')
    case 'Ship not found in dock':
    default:
      return __('Ship not found in dock')
  }
}

export const PlanItem = React.memo(({
  planDetail,
  onEdit,
  onDelete,
  onComplete,
  $ships,
  resources,
  useitems,
  equips = {},
  $equips = {},
  kaisouMaterials,
  showShipAvatar = true,
}: PlanItemProps) => {
  if (!planDetail) return null

  const {
    id,
    shipId,
    shipMasterId,
    shipName,
    startLv,
    currentLv,
    currentExp,
    targetLv,
    targetTotalExp,
    requiredExp,
    progress,
    mapDetails,
    completed,
    shipNotFound = false,
  } = planDetail

  if (shipNotFound) {
    const showMissingStartTag = startLv !== undefined && startLv !== null
    return (
      <PlanCard elevation={0} $completed={completed} $missing>
        <PlanCardHeader>
          <PlanCardHeaderLeft>
            <ShipAvatarBanner
              shipMasterId={shipMasterId}
              enabled={showShipAvatar}
              variant="card"
            />
            <CardTitleGroup>
              <ShipTitle>{shipName}</ShipTitle>
              <LevelSpan>→ Lv.{targetLv}</LevelSpan>
              {showMissingStartTag && (
                <Tag minimal className="lp-tabular" style={{ color: 'var(--lp-text-subtle)' }}>
                  {__('From Lv.')}{startLv}
                </Tag>
              )}
              <Tag minimal intent={Intent.WARNING} icon="warning-sign">
                {__('Ship not found')}
              </Tag>
              {completed && (
                <Tag minimal intent={Intent.SUCCESS}>{__('Completed')}</Tag>
              )}
            </CardTitleGroup>
          </PlanCardHeaderLeft>
          <ActionGroup>
            <Tooltip content={__('Delete Plan')} popoverClassName="lp-popover lp-tooltip">
              <Button variant="minimal" intent={Intent.DANGER} icon="trash" onClick={() => onDelete(id)} aria-label={__('Delete Plan')} />
            </Tooltip>
          </ActionGroup>
        </PlanCardHeader>
        <PlanCardMain>
          <div style={{ fontSize: FONT_SIZE.meta, color: 'var(--lp-text-muted)' }}>
            {translateMissingReason(planDetail.shipNotFound ? planDetail.reasonKey : undefined)}
            {shipId !== undefined && shipId !== null && (
              <span className="lp-tabular" style={{ color: 'var(--lp-text-subtle)', marginLeft: 8 }}>
                ID: {shipId}
              </span>
            )}
          </div>
          {mapDetails && mapDetails.length > 0 && (
            <MapChipsRow>
              {mapDetails.map(map => (
                <MapChip key={map.mapId}>
                  <strong>{map.mapName}</strong>
                </MapChip>
              ))}
            </MapChipsRow>
          )}
        </PlanCardMain>
      </PlanCard>
    )
  }

  const remodelCost = (!completed && $ships && shipMasterId && currentLv && targetLv)
    ? getShipRemodelCost(shipMasterId, currentLv, targetLv, $ships, kaisouMaterials)
    : null

  const showStartTag = startLv !== currentLv
  const statusIntent = completed ? Intent.SUCCESS : Intent.PRIMARY
  const statusColor = completed ? 'var(--lp-success)' : 'var(--lp-primary)'

  return (
    <PlanCard elevation={0} $completed={completed}>
      <PlanCardHeader>
        <PlanCardHeaderLeft>
          <ShipAvatarBanner
            shipMasterId={shipMasterId}
            enabled={showShipAvatar}
            variant="card"
          />
          <CardTitleGroup>
            <ShipTitle>{shipName}</ShipTitle>
            <LevelSpan>Lv.{currentLv} → Lv.{targetLv}</LevelSpan>
            {showStartTag && (
              <Tag minimal className="lp-tabular" style={{ color: 'var(--lp-text-subtle)' }}>
                {__('From Lv.')}{startLv}
              </Tag>
            )}
            {completed && (
              <Tag minimal intent={Intent.SUCCESS}>{__('Completed')}</Tag>
            )}
          </CardTitleGroup>
        </PlanCardHeaderLeft>
        <ActionGroup>
          {!completed && (
            <>
              <Tooltip content={__('Edit')} popoverClassName="lp-popover lp-tooltip">
                <Button variant="minimal" icon="edit" onClick={() => onEdit(id)} aria-label={__('Edit')} />
              </Tooltip>
              <Tooltip content={__('Complete')} popoverClassName="lp-popover lp-tooltip">
                <Button variant="minimal" intent={Intent.SUCCESS} icon="tick" onClick={() => onComplete(id)} aria-label={__('Complete')} />
              </Tooltip>
            </>
          )}
          <Tooltip content={__('Delete Plan')} popoverClassName="lp-popover lp-tooltip">
            <Button variant="minimal" intent={Intent.DANGER} icon="trash" onClick={() => onDelete(id)} aria-label={__('Delete Plan')} />
          </Tooltip>
        </ActionGroup>
      </PlanCardHeader>
      <PlanCardMain>

          <ProgressMeta>
            <span>
              {__('Current EXP')}: {currentExp.toLocaleString()} / {targetTotalExp.toLocaleString()}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 10 }}>
              {!completed && (
                <span style={{ color: 'var(--lp-text-muted)' }}>
                  {__('Required EXP')}: {requiredExp.toLocaleString()}
                </span>
              )}
              <strong style={{ color: statusColor }}>{progress.toFixed(1)}%</strong>
            </span>
          </ProgressMeta>
          <ProgressBar
            value={Math.max(0, Math.min(1, progress / 100))}
            intent={statusIntent}
            stripes={false}
            animate={false}
          />

          <MapChipsRow>
            {completed ? (
              <Tag minimal intent={Intent.SUCCESS} icon="tick">{__('Completed')}</Tag>
            ) : (
              mapDetails.map(map => (
                <MapChip key={map.mapId}>
                  <strong>{map.mapName}</strong>
                  <span style={{ fontWeight: 600, color: 'var(--lp-primary)' }}>
                    ×{map.sortiesNeeded.toLocaleString()}
                  </span>
                  <span style={{ color: 'var(--lp-text-subtle)' }}>
                    {map.expPerSortie.toLocaleString()}
                  </span>
                  {map.mapExpSource === 'personal' && (
                    <Tooltip content={`${__('Personal Stats')}: ${map.mapExpCount} ${__('sorties')}`} popoverClassName="lp-popover lp-tooltip">
                      <Icon icon="star" size={11} style={{ color: 'var(--lp-warning)' }} />
                    </Tooltip>
                  )}
                </MapChip>
              ))
            )}
          </MapChipsRow>

          {!completed && hasRemodelCost(remodelCost) && (
            <CostStrip>
              <span style={{ color: 'var(--lp-text-subtle)' }}>{__('Remodel Costs')}</span>
              <RemodelCostDisplay
                cost={remodelCost}
                resources={resources}
                useitems={useitems}
                equips={equips}
                $equips={$equips}
                scope="detail"
              />
            </CostStrip>
          )}
          {!completed && hasEquipmentInCost(remodelCost) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginTop: 6,
                fontSize: FONT_SIZE.caption,
                color: 'var(--lp-warning)',
              }}
            >
              <Icon icon="warning-sign" size={12} intent={Intent.WARNING} />
              <span>
                {__('Equipment consumed by this plan')}
                {' · '}
                {__('The plugin will NOT consume equipment automatically')}
              </span>
            </div>
          )}
      </PlanCardMain>
    </PlanCard>
  )
})

const FarmingInstanceRow = ({ inst }: { inst: FarmingInstanceDetail }): React.ReactElement => (
  <FarmingGrid style={{ padding: '6px 0' }}>
    <span style={{ textAlign: 'right', fontWeight: 500 }}>Lv.{inst.currentLv}</span>
    <ProgressBar
      value={Math.max(0, Math.min(1, inst.progress / 100))}
      intent={Intent.PRIMARY}
      stripes={false}
      animate={false}
    />
    <span style={{ textAlign: 'right', color: 'var(--lp-text-muted)', fontWeight: 500 }}>
      {inst.progress.toFixed(1)}%
    </span>
    <FarmingDetailGroup>
      <span style={{ textAlign: 'right', color: 'var(--lp-text-muted)', fontWeight: 500, whiteSpace: 'nowrap' }}>
        <FarmingMobileLabel>{__('EXP')}: </FarmingMobileLabel>
        {inst.requiredExp.toLocaleString()}
      </span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, minWidth: 0, maxWidth: '100%' }}>
        {inst.mapDetails.map(map => (
          <Tag key={map.mapId} minimal intent={Intent.PRIMARY}>
            {map.mapName} ×{map.sortiesNeeded.toLocaleString()}
          </Tag>
        ))}
      </div>
    </FarmingDetailGroup>
  </FarmingGrid>
)

const FarmingHeaderRow = (): React.ReactElement => (
  <FarmingHeaderGrid
    style={{
      padding: '2px 0 6px',
      color: 'var(--lp-text-subtle)',
      borderBottom: '1px solid var(--lp-divider)',
    }}
  >
    <span style={{ textAlign: 'right' }}>Lv</span>
    <span>{__('Progress')}</span>
    <span style={{ textAlign: 'right' }}>%</span>
    <span style={{ textAlign: 'right' }}>{__('EXP')}</span>
    <span>{__('Maps')}</span>
  </FarmingHeaderGrid>
)

export const FarmingPlanItem = React.memo(({
  planDetail,
  showShipAvatar = true,
  onEdit,
  onDelete,
}: FarmingPlanItemProps) => {
  if (!planDetail || planDetail.type !== 'farming') return null

  const { id, displayTitle, targets } = planDetail
  const totalBelow = targets.reduce((sum, t) => sum + t.totalInstancesBelowTarget, 0)
  const totalOwned = targets.reduce((sum, t) => sum + t.totalInstancesOwned, 0)

  return (
    <PlanCard elevation={0}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          borderBottom: '1px solid var(--lp-divider)',
          background: 'var(--lp-surface-subtle)',
        }}
      >
        <CardTitleGroup>
          <span style={{ fontWeight: 600, fontSize: FONT_SIZE.body }}>{displayTitle}</span>
          <Tag
            minimal
            intent={totalBelow > 0 ? Intent.WARNING : Intent.SUCCESS}
            className="lp-tabular"
          >
            {__('Below target')}: {totalBelow} / {__('Total')}: {totalOwned} {__('ships')}
          </Tag>
        </CardTitleGroup>
        <ActionGroup>
          <Tooltip content={__('Edit')} popoverClassName="lp-popover lp-tooltip">
            <Button variant="minimal" icon="edit" onClick={() => onEdit(id)} aria-label={__('Edit')} />
          </Tooltip>
          <Tooltip content={__('Delete Plan')} popoverClassName="lp-popover lp-tooltip">
            <Button variant="minimal" intent={Intent.DANGER} icon="trash" onClick={() => onDelete(id)} aria-label={__('Delete Plan')} />
          </Tooltip>
        </ActionGroup>
      </div>

      <div style={{ padding: '10px 14px' }}>
        {targets.map((target, ti) => (
          <div
            key={target.shipMasterId}
            style={{
              marginTop: ti > 0 ? 12 : 0,
              paddingTop: ti > 0 ? 12 : 0,
              borderTop: ti > 0 ? '1px dashed var(--lp-divider)' : 'none',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <ShipAvatarBanner
                shipMasterId={target.shipMasterId}
                enabled={showShipAvatar}
                variant="mini"
              />
              <span style={{ fontWeight: 600, fontSize: FONT_SIZE.body }}>
                {target.shipName} → Lv.{target.targetLv}
              </span>
              <Tag minimal round className="lp-tabular">
                {target.totalInstancesBelowTarget}/{target.totalInstancesOwned}
              </Tag>
            </div>
            {target.instances.length === 0 ? (
              <div style={{ fontSize: FONT_SIZE.caption, color: 'var(--lp-text-subtle)', padding: '6px 0' }}>
                {__('All ships have reached the target level')}
              </div>
            ) : (
              <>
                <FarmingHeaderRow />
                {target.instances.map((inst, i) => (
                  <div
                    key={inst.shipId}
                    style={{ borderTop: i > 0 ? '1px solid var(--lp-divider)' : 'none' }}
                  >
                    <FarmingInstanceRow inst={inst} />
                  </div>
                ))}
              </>
            )}
          </div>
        ))}
      </div>
    </PlanCard>
  )
})

export default PlanItem
