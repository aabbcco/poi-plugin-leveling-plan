import React, { Component } from 'react'
import { Button, ButtonGroup, NonIdealState } from '@blueprintjs/core'
import { connect } from 'react-redux'
import PlanItem from './plan-item'
import { PlanCardGrid } from './ui-styles'
import {
  allPlanDetailsSelector,
  activePlanDetailsSelector,
  completedPlanDetailsSelector,
  $shipsSelector,
  $equipmentsSelector,
  equipInventorySelector,
  kaisouMaterialsSelector,
  planSettingsSelector,
} from '../../utils/selectors'
import type {
  KaisouMaterialsMap,
  MasterEquipmentMap,
  MasterShipMap,
  PlanColumns,
  PlanDetail,
  PoiRootState,
  ProjectedEquipInventoryMap,
  UseItemMap,
} from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']
const EMPTY_ARRAY: number[] = []
const EMPTY_OBJECT: Record<string, never> = {}

type PlanFilter = 'active' | 'completed' | 'all'

interface PlanListOwnProps {
  onEdit: (planId: string) => void
  onDelete: (planId: string) => void
  onComplete: (planId: string) => void
}

interface PlanListStateProps {
  allPlans: PlanDetail[]
  activePlans: PlanDetail[]
  completedPlans: PlanDetail[]
  $ships: MasterShipMap
  resources: ReadonlyArray<number>
  useitems: UseItemMap
  equips: ProjectedEquipInventoryMap
  $equips: MasterEquipmentMap
  kaisouMaterials: KaisouMaterialsMap | null
  showShipAvatar: boolean
  planColumns?: PlanColumns
}

type PlanListProps = PlanListOwnProps & PlanListStateProps

interface PlanListState {
  activeFilter: PlanFilter
}

class PlanList extends Component<PlanListProps, PlanListState> {
  state: PlanListState = {
    activeFilter: 'active',
  }

  handleFilterSelect = (activeFilter: PlanFilter): void => {
    this.setState({ activeFilter })
  }

  render(): React.ReactNode {
    const { activeFilter } = this.state
    const {
      allPlans,
      activePlans,
      completedPlans,
      onEdit,
      onDelete,
      onComplete,
      $ships,
      resources,
      useitems,
      equips,
      $equips,
      kaisouMaterials,
      showShipAvatar,
      planColumns = 'double',
    } = this.props

    const displayPlans = activeFilter === 'all'
      ? allPlans
      : (activeFilter === 'completed' ? completedPlans : activePlans)

    return (
      <div>
        <div style={{ marginBottom: 10, maxWidth: '100%', overflowX: 'auto' }}>
          <ButtonGroup>
            <Button
              active={activeFilter === 'active'}
              onClick={() => this.handleFilterSelect('active')}
            >
              {__('Active')} ({activePlans.length})
            </Button>
            <Button
              active={activeFilter === 'completed'}
              onClick={() => this.handleFilterSelect('completed')}
            >
              {__('Completed')} ({completedPlans.length})
            </Button>
            <Button
              active={activeFilter === 'all'}
              onClick={() => this.handleFilterSelect('all')}
            >
              {__('All')} ({allPlans.length})
            </Button>
          </ButtonGroup>
        </div>

        {displayPlans.length === 0 ? (
          <NonIdealState
            icon="clipboard"
            title={__('No plans yet')}
            className="lp-empty-state"
          />
        ) : (
          <PlanCardGrid $columns={planColumns}>
            {displayPlans.map(plan => (
              <PlanItem
                key={plan.id}
                planDetail={plan}
                onEdit={onEdit}
                onDelete={onDelete}
                onComplete={onComplete}
                $ships={$ships}
                resources={resources}
                useitems={useitems}
                equips={equips}
                $equips={$equips}
                kaisouMaterials={kaisouMaterials}
                showShipAvatar={showShipAvatar}
              />
            ))}
          </PlanCardGrid>
        )}
      </div>
    )
  }
}

const mapStateToProps = (state: PoiRootState): PlanListStateProps => ({
  allPlans: allPlanDetailsSelector(state),
  activePlans: activePlanDetailsSelector(state),
  completedPlans: completedPlanDetailsSelector(state),
  $ships: $shipsSelector(state),
  resources: state.info?.resources ?? EMPTY_ARRAY,
  useitems: state.info?.useitems ?? EMPTY_OBJECT,
  equips: equipInventorySelector(state),
  $equips: $equipmentsSelector(state),
  kaisouMaterials: kaisouMaterialsSelector(state),
  showShipAvatar: planSettingsSelector(state).showShipAvatar,
  planColumns: planSettingsSelector(state).planColumns,
})

export default connect(mapStateToProps)(PlanList)
