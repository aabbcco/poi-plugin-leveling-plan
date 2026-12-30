import React, { Component } from 'react'
import {
  Dialog,
  DialogBody,
  DialogFooter,
  Button,
  Tag,
  Icon,
  Intent,
} from '@blueprintjs/core'
import { ShipAvatarBanner } from './ship-avatar-banner'
import {
  RemodelCostDisplay,
  hasRemodelCost,
  buildCostSummaryItems,
  CostSummaryGrid,
  RemodelStatusTag,
  FLEET_LABEL_KEYS,
} from './plan-item'
import { calcExpToLevel } from '../../utils/exp-calculator'
import { exp as expTable } from '../../utils/constants'
import {
  RemodelChainRow,
  ChainNodeBox,
  ChainEdge,
  StepDetailRow,
  FONT_SIZE,
} from './ui-styles'
import type {
  DockRemodelableShip,
  EquipInventoryMap,
  MasterEquipmentMap,
  RemodelTreeNode,
  RemodelTreeStep,
  UseItemMap,
} from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

export interface QuickAddPlanPrefill {
  shipId: number
  startLevel: number
  targetLevel: number
}

interface RemodelDetailDialogProps {
  ship?: DockRemodelableShip | null
  onClose: () => void
  onQuickAddPlan?: (prefill: QuickAddPlanPrefill) => void
  onQuickEditPlan?: (planId: string, targetLevel: number) => void
  resources?: ReadonlyArray<number>
  useitems?: UseItemMap
  equips?: EquipInventoryMap
  $equips?: MasterEquipmentMap
  showShipAvatar?: boolean
}

interface RemodelDetailDialogState {
  highlighted: { shipId: number; toId: number } | null
}

class RemodelDetailDialog extends Component<RemodelDetailDialogProps, RemodelDetailDialogState> {
  state: RemodelDetailDialogState = {
    highlighted: null,
  }

  getHighlightedToId = (): number | null => {
    const { ship } = this.props
    const { highlighted } = this.state
    if (!ship || !highlighted || highlighted.shipId !== ship.shipId) return null
    return highlighted.toId
  }

  handleNodeClick = (node: RemodelTreeNode): void => {
    const { ship } = this.props
    if (!ship || node.role === 'past' || node.role === 'current') return
    this.setState(prev => {
      const same = prev.highlighted
        && prev.highlighted.shipId === ship.shipId
        && prev.highlighted.toId === node.masterId
      return {
        highlighted: same ? null : { shipId: ship.shipId, toId: node.masterId },
      }
    })
  }

  handleQuickAdd = (step: RemodelTreeStep): void => {
    const { ship, onQuickAddPlan, onClose } = this.props
    if (!ship || !onQuickAddPlan) return
    onClose()
    onQuickAddPlan({
      shipId: ship.shipId,
      startLevel: ship.currentLv,
      targetLevel: step.level,
    })
  }

  handleQuickEdit = (step: RemodelTreeStep): void => {
    const { ship, onQuickEditPlan, onClose } = this.props
    if (!ship || !onQuickEditPlan || !ship.activePlanId) return
    onClose()
    onQuickEditPlan(ship.activePlanId, step.level)
  }

  renderChain(ship: DockRemodelableShip): React.ReactElement {
    const highlightedToId = this.getHighlightedToId()
    const { nodes = [], cycleStartIdx = -1, cycleSteps = [] } = ship
    const hasCycle = cycleStartIdx !== -1 && nodes.length > cycleStartIdx
    const closingTarget = hasCycle ? (nodes[cycleStartIdx] ?? null) : null
    const closingStep = hasCycle && cycleSteps.length > 0
      ? (cycleSteps[cycleSteps.length - 1] ?? null)
      : null

    return (
      <RemodelChainRow>
        {nodes.map((node, i) => {
          const isClickable = node.role === 'ready' || node.role === 'upcoming' || node.role === 'cycle'
          const isCycleEdge = cycleStartIdx !== -1 && i > cycleStartIdx
          const edgeReady = node.role === 'ready' || node.role === 'cycle'
          const roleLabel = node.role === 'past'
            ? __('Done')
            : (node.role === 'current'
              ? `${__('Current')} Lv.${ship.currentLv}`
              : (node.role === 'ready'
                ? __('Ready')
                : (node.role === 'cycle' ? __('Reversible') : '')))

          return (
            <React.Fragment key={node.masterId}>
              {i > 0 && (
                <ChainEdge $ready={edgeReady}>
                  {node.remodelLvFromPrev !== null && (
                    <span>Lv.{node.remodelLvFromPrev}</span>
                  )}
                  <Icon icon={isCycleEdge ? 'exchange' : 'arrow-right'} size={12} />
                </ChainEdge>
              )}
              <ChainNodeBox
                $role={node.role}
                $clickable={isClickable}
                $highlighted={highlightedToId === node.masterId}
                role={isClickable ? 'button' : undefined}
                tabIndex={isClickable ? 0 : undefined}
                onClick={() => this.handleNodeClick(node)}
                onKeyDown={isClickable ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    this.handleNodeClick(node)
                  }
                } : undefined}
              >
                <span>
                  {node.role === 'past' && '✓ '}
                  {node.role === 'current' && '★ '}
                  {node.name}
                </span>
                {roleLabel && (
                  <span style={{ fontSize: FONT_SIZE.caption, color: 'var(--lp-text-subtle)' }}>
                    {roleLabel}
                  </span>
                )}
              </ChainNodeBox>
            </React.Fragment>
          )
        })}
        {hasCycle && closingTarget && (
          <Tag minimal intent={Intent.WARNING} icon="repeat" style={{ marginLeft: 4 }}>
            {closingStep && closingStep.level > 0 ? `Lv.${closingStep.level} ` : ''}
            {closingTarget.name} ({__('Reversible cycle')})
          </Tag>
        )}
      </RemodelChainRow>
    )
  }

  renderStepRow(ship: DockRemodelableShip, step: RemodelTreeStep, index: number): React.ReactElement {
    const { resources, useitems, equips = {}, $equips = {}, onQuickAddPlan, onQuickEditPlan } = this.props
    const highlightedToId = this.getHighlightedToId()
    const canAddPlan = !step.isReady && step.level > ship.currentLv
    const requiredExp = canAddPlan
      ? calcExpToLevel(ship.currentLv, ship.currentExp, step.level, expTable)
      : 0

    let actionNode: React.ReactNode = null
    if (canAddPlan) {
      if (!ship.activePlanId) {
        if (onQuickAddPlan) {
          actionNode = (
            <Button
              intent={Intent.PRIMARY}
              icon="plus"
              onClick={() => this.handleQuickAdd(step)}
            >
              {__('Add to Plan')}
            </Button>
          )
        }
      } else if (ship.activePlanTargetLv && ship.activePlanTargetLv >= step.level) {
        actionNode = (
          <Tag minimal intent={Intent.PRIMARY} className="lp-tabular">
            {__('Covered by plan')} (Lv.{ship.activePlanTargetLv})
          </Tag>
        )
      } else if (onQuickEditPlan) {
        actionNode = (
          <Button
            intent={Intent.PRIMARY}
            icon="edit"
            onClick={() => this.handleQuickEdit(step)}
          >
            {__('Update target to')} Lv.{step.level}
          </Button>
        )
      }
    }

    return (
      <StepDetailRow
        key={`${step.fromId}-${step.toId}-${index}`}
        $highlighted={highlightedToId === step.toId}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 160 }}>
          <span style={{ fontWeight: 600, fontSize: FONT_SIZE.body }}>
            {step.isReversible && '⇄ '}
            {step.fromName} → {step.toName}
          </span>
          <span className="lp-tabular" style={{ fontSize: FONT_SIZE.meta, color: 'var(--lp-text-muted)' }}>
            Lv.{step.level}
            {' · '}
            {step.isReady ? (
              <span style={{ color: 'var(--lp-success)' }}>{__('Ready')}</span>
            ) : (
              <span>
                {__('Lv. gap')}: {step.levelGap}
                {' · '}
                {__('Required EXP')}: {requiredExp.toLocaleString()}
              </span>
            )}
            {step.isReversible && (
              <>
                {' · '}
                <span style={{ color: 'var(--lp-warning)' }}>{__('Reversible')}</span>
              </>
            )}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <RemodelCostDisplay
            cost={step.stepCost}
            resources={resources}
            useitems={useitems}
            equips={equips}
            $equips={$equips}
            scope="detail"
          />
          {actionNode}
        </div>
      </StepDetailRow>
    )
  }

  render(): React.ReactNode {
    const {
      ship,
      onClose,
      resources,
      useitems,
      equips = {},
      $equips = {},
      showShipAvatar = true,
    } = this.props
    if (!ship) {
      return null
    }

    const remainingSteps = ship.remainingSteps || []
    const cycleSteps = ship.cycleSteps || []
    const remainingKeys = new Set(remainingSteps.map(s => `${s.fromId}-${s.toId}`))
    const extraCycleSteps = cycleSteps.filter(s => !remainingKeys.has(`${s.fromId}-${s.toId}`))
    const showCycleSection = (ship.status === 'convertible' || ship.isInCycle) && extraCycleSteps.length > 0
    const showRemainingTotal = remainingSteps.length > 0 && hasRemodelCost(ship.remainingTotalCost)
    const summaryItems = showRemainingTotal
      ? buildCostSummaryItems(ship.remainingTotalCost, resources, useitems, equips, $equips, 'aggregate')
      : []
    const fleetLabelKey = FLEET_LABEL_KEYS[ship.fleetIndex]

    return (
      <Dialog
        isOpen
        onClose={onClose}
        title={`${ship.shipName} · ${__('Remodel Details')}`}
        className="lp-dialog"
        style={{ width: '94vw', maxWidth: 640 }}
      >
        <DialogBody>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <ShipAvatarBanner
              shipMasterId={ship.shipMasterId}
              enabled={showShipAvatar}
              variant="mini"
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <strong style={{ fontSize: FONT_SIZE.title }}>{ship.shipName}</strong>
                <span className="lp-tabular" style={{ fontSize: FONT_SIZE.meta, color: 'var(--lp-text-muted)' }}>
                  Lv.{ship.currentLv}
                </span>
                {ship.stypeName && <Tag minimal>{ship.stypeName}</Tag>}
                <RemodelStatusTag ship={ship} />
                {ship.isLocked && <Tag minimal icon="lock">{__('Locked')}</Tag>}
                {fleetLabelKey && (
                  <Tag minimal className="lp-tabular">
                    {__(fleetLabelKey)}
                  </Tag>
                )}
                {ship.activePlanId && (
                  <Tag minimal intent={Intent.PRIMARY}>{__('In Plan')}</Tag>
                )}
              </div>
              <div style={{ fontSize: FONT_SIZE.caption, color: 'var(--lp-text-subtle)' }}>
                {remainingSteps.length > 0
                  ? `${__('Remaining remodel steps')}: ${remainingSteps.length}`
                  : __('Reversible cycle')}
              </div>
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: FONT_SIZE.meta, fontWeight: 600, color: 'var(--lp-text-muted)', marginBottom: 6 }}>
              {__('Remodel Chain')}
            </div>
            {this.renderChain(ship)}
          </div>

          {remainingSteps.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: FONT_SIZE.meta, fontWeight: 600, color: 'var(--lp-text-muted)', marginBottom: 6 }}>
                {__('Remodel Steps & Costs')}
              </div>
              {remainingSteps.map((step, i) => this.renderStepRow(ship, step, i))}
            </div>
          )}

          {showCycleSection && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: FONT_SIZE.meta, fontWeight: 600, color: 'var(--lp-text-muted)', marginBottom: 6 }}>
                {__('Reversible Conversions')}
              </div>
              {extraCycleSteps.map((step, i) => this.renderStepRow(ship, step, i))}
            </div>
          )}

          {showRemainingTotal && (
            <div>
              <div style={{ fontSize: FONT_SIZE.meta, fontWeight: 600, color: 'var(--lp-text-muted)', marginBottom: 6 }}>
                {__('Total Remaining Remodel Cost')}
              </div>
              <CostSummaryGrid items={summaryItems} />
            </div>
          )}
        </DialogBody>
        <DialogFooter
          actions={(
            <Button onClick={onClose}>{__('Close')}</Button>
          )}
        />
      </Dialog>
    )
  }
}

export default RemodelDetailDialog
