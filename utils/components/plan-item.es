import React from 'react'
import { Button, ProgressBar, Tag, Tooltip, Intent, Icon } from '@blueprintjs/core'
import { MaterialIcon } from 'views/components/etc/icon'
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
  FarmingHideSm,
} from './ui-styles'
import { getShipRemodelCost, calcAllShortages } from '../../utils/kaisou-cost'
import _ from 'lodash'

const { __ } = window.i18n['poi-plugin-leveling-plan']

export const MATERIAL_ICON_ID = { 1: 6, 2: 5, 3: 7, 4: 8 }

export const hasRemodelCost = cost => (
  cost && (cost.ammo > 0 || cost.steel > 0 || Object.keys(cost.consumable || {}).length > 0)
)

export const RemodelCostDisplay = React.memo(({ cost, resources, useitems }) => {
  if (!hasRemodelCost(cost)) {
    return <span style={{ color: 'var(--lp-text-subtle)' }}>{__('No remodel required')}</span>
  }

  const shortages = calcAllShortages(cost, resources, useitems || {}, {})

  return (
    <span className="lp-tabular" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      {cost.ammo > 0 && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: shortages.ammo?.gap > 0 ? 'var(--lp-danger)' : 'var(--lp-text-muted)' }}>
          <MaterialIcon materialId={2} className="material-icon-sm" />
          <span>{cost.ammo.toLocaleString()}</span>
          {shortages.ammo?.gap > 0 && (
            <Tag minimal intent={Intent.DANGER}>-{shortages.ammo.gap.toLocaleString()}</Tag>
          )}
        </span>
      )}
      {cost.steel > 0 && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: shortages.steel?.gap > 0 ? 'var(--lp-danger)' : 'var(--lp-text-muted)' }}>
          <MaterialIcon materialId={3} className="material-icon-sm" />
          <span>{cost.steel.toLocaleString()}</span>
          {shortages.steel?.gap > 0 && (
            <Tag minimal intent={Intent.DANGER}>-{shortages.steel.gap.toLocaleString()}</Tag>
          )}
        </span>
      )}
      {Object.entries(cost.consumable || {}).map(([itemId, count]) => {
        const shortage = _.get(shortages, ['consumable', itemId, 'gap'], 0)
        const numId = Number(itemId)
        const isMaterial = numId >= 1 && numId <= 4
        return (
          <span
            key={itemId}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              color: shortage > 0 ? 'var(--lp-danger)' : 'var(--lp-text-muted)',
            }}
          >
            {isMaterial
              ? <MaterialIcon materialId={MATERIAL_ICON_ID[numId]} className="material-icon-sm" />
              : <UseitemIcon useitemId={numId} className="useitem-icon-sm" />
            }
            <span>{count}</span>
            {shortage > 0 && (
              <Tag minimal intent={Intent.DANGER}>-{shortage}</Tag>
            )}
          </span>
        )
      })}
    </span>
  )
})

export const PlanItem = React.memo(({
  planDetail,
  onEdit,
  onDelete,
  onComplete,
  $ships,
  resources,
  useitems,
  kaisouMaterials,
  showShipAvatar = true,
}) => {
  if (!planDetail) return null

  const {
    id,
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
  } = planDetail

  const remodelCost = (!completed && $ships && shipMasterId && currentLv && targetLv)
    ? getShipRemodelCost(shipMasterId, currentLv, targetLv, $ships, kaisouMaterials)
    : null

  const showStartTag = startLv !== undefined && startLv !== currentLv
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
              <Tooltip content={__('Edit')}>
                <Button variant="minimal" size="small" icon="edit" onClick={() => onEdit(id)} aria-label={__('Edit')} />
              </Tooltip>
              <Tooltip content={__('Complete')}>
                <Button variant="minimal" size="small" intent={Intent.SUCCESS} icon="tick" onClick={() => onComplete(id)} aria-label={__('Complete')} />
              </Tooltip>
            </>
          )}
          <Tooltip content={__('Delete Plan')}>
            <Button variant="minimal" size="small" intent={Intent.DANGER} icon="trash" onClick={() => onDelete(id)} aria-label={__('Delete Plan')} />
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
                <span style={{ color: 'var(--lp-text-subtle)' }}>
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
                    <Tooltip content={`${__('Personal Stats')}: ${map.mapExpCount} ${__('sorties')}`}>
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
              <RemodelCostDisplay cost={remodelCost} resources={resources} useitems={useitems} />
            </CostStrip>
          )}
      </PlanCardMain>
    </PlanCard>
  )
})

const FarmingInstanceRow = ({ inst }) => (
  <FarmingGrid style={{ padding: '6px 0' }}>
    <span style={{ textAlign: 'right', fontWeight: 500 }}>Lv.{inst.currentLv}</span>
    <ProgressBar
      value={Math.max(0, Math.min(1, inst.progress / 100))}
      intent={Intent.PRIMARY}
      stripes={false}
      animate={false}
    />
    <span style={{ textAlign: 'right', color: 'var(--lp-text-muted)' }}>
      {inst.progress.toFixed(1)}%
    </span>
    <FarmingHideSm style={{ textAlign: 'right', color: 'var(--lp-text-muted)' }}>
      {inst.requiredExp.toLocaleString()}
    </FarmingHideSm>
    <FarmingHideSm>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {(inst.mapDetails || []).map(map => (
          <Tag key={map.mapId} minimal intent={Intent.PRIMARY}>
            {map.mapName} ×{map.sortiesNeeded.toLocaleString()}
          </Tag>
        ))}
      </div>
    </FarmingHideSm>
  </FarmingGrid>
)

const FarmingHeaderRow = () => (
  <FarmingGrid
    style={{
      padding: '2px 0 6px',
      color: 'var(--lp-text-subtle)',
      borderBottom: '1px solid var(--lp-divider)',
    }}
  >
    <span style={{ textAlign: 'right' }}>Lv</span>
    <span>{__('Progress')}</span>
    <span style={{ textAlign: 'right' }}>%</span>
    <FarmingHideSm style={{ textAlign: 'right' }}>{__('EXP')}</FarmingHideSm>
    <FarmingHideSm>{__('Maps')}</FarmingHideSm>
  </FarmingGrid>
)

export const FarmingPlanItem = React.memo(({ planDetail, showShipAvatar = true, onEdit, onDelete }) => {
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
          <span style={{ fontWeight: 600, fontSize: 14 }}>{displayTitle}</span>
          <Tag
            minimal
            intent={totalBelow > 0 ? Intent.WARNING : Intent.SUCCESS}
            className="lp-tabular"
          >
            {__('Below target')}: {totalBelow} / {__('Total')}: {totalOwned} {__('ships')}
          </Tag>
        </CardTitleGroup>
        <ActionGroup>
          <Tooltip content={__('Edit')}>
            <Button variant="minimal" size="small" icon="edit" onClick={() => onEdit(id)} aria-label={__('Edit')} />
          </Tooltip>
          <Tooltip content={__('Delete Plan')}>
            <Button variant="minimal" size="small" intent={Intent.DANGER} icon="trash" onClick={() => onDelete(id)} aria-label={__('Delete Plan')} />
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
              <span style={{ fontWeight: 600, fontSize: 13 }}>
                {target.shipName} → Lv.{target.targetLv}
              </span>
              <Tag minimal round className="lp-tabular">
                {target.totalInstancesBelowTarget}/{target.totalInstancesOwned}
              </Tag>
            </div>
            {target.instances.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--lp-text-subtle)', padding: '6px 0' }}>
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
