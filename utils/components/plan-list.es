import React, { Component } from 'react'
import { Button, ButtonGroup, NonIdealState } from '@blueprintjs/core'
import { connect } from 'react-redux'
import _ from 'lodash'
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

const { __ } = window.i18n['poi-plugin-leveling-plan']
const EMPTY_ARRAY = []
const EMPTY_OBJECT = {}

class PlanList extends Component {
  state = {
    activeFilter: 'active',
  }

  handleFilterSelect = (activeFilter) => {
    this.setState({ activeFilter })
  }

  render() {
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

const mapStateToProps = (state) => ({
  allPlans: allPlanDetailsSelector(state),
  activePlans: activePlanDetailsSelector(state),
  completedPlans: completedPlanDetailsSelector(state),
  $ships: $shipsSelector(state),
  resources: _.get(state, 'info.resources', EMPTY_ARRAY),
  useitems: _.get(state, 'info.useitems', EMPTY_OBJECT),
  equips: equipInventorySelector(state),
  $equips: $equipmentsSelector(state),
  kaisouMaterials: kaisouMaterialsSelector(state),
  showShipAvatar: planSettingsSelector(state).showShipAvatar,
  planColumns: planSettingsSelector(state).planColumns,
})

export default connect(mapStateToProps)(PlanList)
