import React, { Component } from 'react'
import { Tag, Tooltip, NonIdealState, Intent } from '@blueprintjs/core'
import { connect } from 'react-redux'
import {
  activePlanDetailsSelector,
  remodelCostsSummarySelector,
  equipInventorySelector,
  $equipmentsSelector,
  planSettingsSelector,
} from '../../utils/selectors'
import { RemodelCostDisplay, buildCostSummaryItems, CostSummaryGrid } from './plan-item'
import { SectionCard, PlanCardGrid, FONT_SIZE } from './ui-styles'
import type {
  MasterEquipmentMap,
  PlanColumns,
  PlanRemodelCostEntry,
  PoiRootState,
  ProjectedEquipInventoryMap,
  RemodelCost,
  UseItemMap,
} from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']
const EMPTY_ARRAY: number[] = []
const EMPTY_OBJECT: Record<string, never> = {}

interface RemodelCostsStateProps {
  hasActivePlans: boolean
  planCosts: PlanRemodelCostEntry[]
  totalCost: RemodelCost | null
  hasAnyCost: boolean
  resources: ReadonlyArray<number>
  useitems: UseItemMap
  equips?: ProjectedEquipInventoryMap
  $equips?: MasterEquipmentMap
  planColumns?: PlanColumns
}

class RemodelCosts extends Component<RemodelCostsStateProps> {
  render(): React.ReactNode {
    const {
      hasActivePlans,
      planCosts,
      totalCost,
      hasAnyCost,
      resources,
      useitems,
      equips = EMPTY_OBJECT,
      $equips = EMPTY_OBJECT,
      planColumns = 'double',
    } = this.props

    if (!hasActivePlans) {
      return (
        <NonIdealState
          icon="wrench"
          title={__('No active plans')}
        />
      )
    }

    const summaryItems = hasAnyCost
      ? buildCostSummaryItems(totalCost, resources, useitems, equips, $equips, 'aggregate')
      : []
    const shortCount = summaryItems.filter(item => item.gap > 0).length

    return (
      <div>
        <SectionCard elevation={0}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <strong style={{ fontSize: FONT_SIZE.body }}>{__('Total Remodel Cost')}</strong>
            {shortCount > 0 && (
              <Tag minimal intent={Intent.DANGER} className="lp-tabular">
                {__('Shortage')}: {shortCount}
              </Tag>
            )}
          </div>
          {hasAnyCost ? (
            <CostSummaryGrid items={summaryItems} />
          ) : (
            <span style={{ color: 'var(--lp-text-subtle)', fontSize: FONT_SIZE.caption }}>
              {__('No remodel required')}
            </span>
          )}
        </SectionCard>

        <PlanCardGrid $columns={planColumns}>
          {planCosts.map(pc => (
            <SectionCard key={pc.id} elevation={0}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: FONT_SIZE.body }}>{pc.shipName}</strong>
                  <span className="lp-tabular" style={{ fontSize: FONT_SIZE.meta, color: 'var(--lp-text-muted)' }}>
                    Lv.{pc.currentLv} → Lv.{pc.targetLv}
                  </span>
                </span>
                <RemodelCostDisplay
                  cost={pc.totalCost}
                  resources={resources}
                  useitems={useitems}
                  equips={equips}
                  $equips={$equips}
                  scope="detail"
                />
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {pc.steps.map((step, i) => {
                  const tag = (
                    <Tag
                      key={i}
                      minimal
                      intent={step.isDelayed ? Intent.WARNING : Intent.NONE}
                      className="lp-tabular"
                    >
                      Lv.{step.level} → {step.toName}{step.isDelayed ? ' *' : ''}
                    </Tag>
                  )
                  return step.isDelayed ? (
                    <Tooltip key={i} content={__('Delayed remodel')} popoverClassName="lp-popover lp-tooltip">
                      {tag}
                    </Tooltip>
                  ) : tag
                })}
              </div>
            </SectionCard>
          ))}
        </PlanCardGrid>
      </div>
    )
  }
}

const mapStateToProps = (state: PoiRootState): RemodelCostsStateProps => {
  const activePlans = activePlanDetailsSelector(state).filter(plan => !plan.shipNotFound)
  const { planCosts, totalCost, hasAnyCost } = remodelCostsSummarySelector(state)
  return {
    hasActivePlans: activePlans.length > 0,
    planCosts,
    totalCost,
    hasAnyCost,
    resources: state.info?.resources ?? EMPTY_ARRAY,
    useitems: state.info?.useitems ?? EMPTY_OBJECT,
    equips: equipInventorySelector(state),
    $equips: $equipmentsSelector(state),
    planColumns: planSettingsSelector(state).planColumns,
  }
}

export default connect(mapStateToProps)(RemodelCosts)
