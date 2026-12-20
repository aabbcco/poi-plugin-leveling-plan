import React from 'react'
import { NonIdealState } from '@blueprintjs/core'
import { connect } from 'react-redux'
import { FarmingPlanItem } from './plan-item'
import { farmingPlanDetailsSelector, planSettingsSelector } from '../../utils/selectors'

const { __ } = window.i18n['poi-plugin-leveling-plan']

const FarmingPlanList = ({ plans, showShipAvatar, onEdit, onDelete }) => (
  <div>
    {plans.length === 0 ? (
      <NonIdealState
        icon="grid-view"
        title={__('No farming plans yet')}
      />
    ) : (
      plans.map(plan => (
        <FarmingPlanItem
          key={plan.id}
          planDetail={plan}
          showShipAvatar={showShipAvatar}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))
    )}
  </div>
)

const mapStateToProps = (state) => ({
  plans: farmingPlanDetailsSelector(state),
  showShipAvatar: planSettingsSelector(state).showShipAvatar,
})

export default connect(mapStateToProps)(FarmingPlanList)
