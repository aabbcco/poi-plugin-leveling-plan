import React from 'react'
import { NonIdealState } from '@blueprintjs/core'
import { connect } from 'react-redux'
import { FarmingPlanItem } from './plan-item'
import { farmingPlanDetailsSelector, planSettingsSelector } from '../../utils/selectors'
import type { FarmingPlanDetail, PoiRootState } from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

interface FarmingPlanListOwnProps {
  onEdit: (planId: string) => void
  onDelete: (planId: string) => void
}

interface FarmingPlanListStateProps {
  plans: FarmingPlanDetail[]
  showShipAvatar: boolean
}

type FarmingPlanListProps = FarmingPlanListOwnProps & FarmingPlanListStateProps

const FarmingPlanList: React.FC<FarmingPlanListProps> = ({
  plans,
  showShipAvatar,
  onEdit,
  onDelete,
}) => (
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

const mapStateToProps = (state: PoiRootState): FarmingPlanListStateProps => ({
  plans: farmingPlanDetailsSelector(state),
  showShipAvatar: planSettingsSelector(state).showShipAvatar,
})

export default connect(mapStateToProps)(FarmingPlanList)
