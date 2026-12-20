import React, { Component } from 'react'
import { Tag, Tooltip, NonIdealState, Intent } from '@blueprintjs/core'
import { connect } from 'react-redux'
import _ from 'lodash'
import { MaterialIcon } from 'views/components/etc/icon'
import { UseitemIcon } from './useitem-icon'
import { activePlanDetailsSelector, remodelCostsSummarySelector } from '../../utils/selectors'
import { calcAllShortages } from '../../utils/kaisou-cost'
import { RemodelCostDisplay, MATERIAL_ICON_ID } from './plan-item'
import { SectionCard, ResourceGrid, ResourceTile } from './ui-styles'

const { __ } = window.i18n['poi-plugin-leveling-plan']
const EMPTY_ARRAY = []
const EMPTY_OBJECT = {}

const buildSummaryItems = (totalCost, resources, useitems) => {
  const shortages = calcAllShortages(totalCost, resources, useitems || {}, {})
  const items = []

  if (totalCost.ammo > 0) {
    items.push({
      key: 'ammo',
      icon: <MaterialIcon materialId={2} className="material-icon-sm" />,
      count: totalCost.ammo,
      gap: shortages.ammo?.gap || 0,
    })
  }
  if (totalCost.steel > 0) {
    items.push({
      key: 'steel',
      icon: <MaterialIcon materialId={3} className="material-icon-sm" />,
      count: totalCost.steel,
      gap: shortages.steel?.gap || 0,
    })
  }

  Object.entries(totalCost.consumable || {}).forEach(([itemId, count]) => {
    const numId = Number(itemId)
    const isMaterial = numId >= 1 && numId <= 4
    items.push({
      key: `c-${itemId}`,
      icon: isMaterial
        ? <MaterialIcon materialId={MATERIAL_ICON_ID[numId]} className="material-icon-sm" />
        : <UseitemIcon useitemId={numId} className="useitem-icon-sm" />,
      count,
      gap: _.get(shortages, ['consumable', itemId, 'gap'], 0),
    })
  })

  return items
}

class RemodelCosts extends Component {
  render() {
    const { hasActivePlans, planCosts, totalCost, hasAnyCost, resources, useitems } = this.props

    if (!hasActivePlans) {
      return (
        <NonIdealState
          icon="wrench"
          title={__('No active plans')}
        />
      )
    }

    const summaryItems = hasAnyCost ? buildSummaryItems(totalCost, resources, useitems) : []
    const shortCount = summaryItems.filter(item => item.gap > 0).length

    return (
      <div>
        <SectionCard elevation={0}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <strong style={{ fontSize: 13 }}>{__('Total Remodel Cost')}</strong>
            {shortCount > 0 && (
              <Tag minimal intent={Intent.DANGER} className="lp-tabular">
                {__('Shortage')}: {shortCount}
              </Tag>
            )}
          </div>
          {hasAnyCost ? (
            <ResourceGrid>
              {summaryItems.map(item => (
                <ResourceTile key={item.key} $short={item.gap > 0}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {item.icon}
                    <strong style={{ fontSize: 13 }}>{item.count.toLocaleString()}</strong>
                  </span>
                  {item.gap > 0 && (
                    <Tag minimal intent={Intent.DANGER}>
                      -{item.gap.toLocaleString()}
                    </Tag>
                  )}
                </ResourceTile>
              ))}
            </ResourceGrid>
          ) : (
            <span style={{ color: 'var(--lp-text-subtle)', fontSize: 12 }}>
              {__('No remodel required')}
            </span>
          )}
        </SectionCard>

        {planCosts.map(pc => (
          <SectionCard key={pc.id} elevation={0} style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 14 }}>{pc.shipName}</strong>
                <span className="lp-tabular" style={{ fontSize: 12, color: 'var(--lp-text-muted)' }}>
                  Lv.{pc.currentLv} → Lv.{pc.targetLv}
                </span>
              </span>
              <RemodelCostDisplay cost={pc.totalCost} resources={resources} useitems={useitems} />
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
                  <Tooltip key={i} content={__('Delayed remodel')}>
                    {tag}
                  </Tooltip>
                ) : tag
              })}
            </div>
          </SectionCard>
        ))}
      </div>
    )
  }
}

const mapStateToProps = (state) => {
  const activePlans = activePlanDetailsSelector(state)
  const { planCosts, totalCost, hasAnyCost } = remodelCostsSummarySelector(state)
  return {
    hasActivePlans: activePlans.length > 0,
    planCosts,
    totalCost,
    hasAnyCost,
    resources: _.get(state, 'info.resources', EMPTY_ARRAY),
    useitems: _.get(state, 'info.useitems', EMPTY_OBJECT),
  }
}

export default connect(mapStateToProps)(RemodelCosts)
