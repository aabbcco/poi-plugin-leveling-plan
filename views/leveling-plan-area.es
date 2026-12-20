import React, { Component } from 'react'
import PropTypes from 'prop-types'
import { connect } from 'react-redux'
import { Tabs, Tab, Button, Tag, Alert, Intent } from '@blueprintjs/core'
import { join } from 'path'
import PlanList from '../utils/components/plan-list'
import FarmingPlanList from '../utils/components/farming-plan-list'
import RemodelCosts from '../utils/components/remodel-costs'
import PlanForm from '../utils/components/plan-form'
import PlanSettings from '../utils/components/plan-settings'
import { PluginRoot, TopBar, ContentScroll } from '../utils/components/ui-styles'
import {
  plansSelector,
  activePlanDetailsSelector,
  farmingPlanDetailsSelector,
} from '../utils/selectors'
import { addPlan, updatePlan, deletePlan, completePlan, updateSettings } from '../utils/config-helper'

const { __ } = window.i18n['poi-plugin-leveling-plan']

const TabLabel = ({ label, count, intent }) => (
  <>
    <span>{label}</span>
    {count > 0 && (
      <Tag minimal round intent={intent} className="lp-tabular">
        {count}
      </Tag>
    )}
  </>
)

export const LevelingPlanArea = connect(state => ({
  plans: plansSelector(state),
  activePlansCount: activePlanDetailsSelector(state).length,
  farmingPlansCount: farmingPlanDetailsSelector(state).length,
}))(class levelingPlanArea extends Component {
  static propTypes = {
    plans: PropTypes.object,
    activePlansCount: PropTypes.number,
    farmingPlansCount: PropTypes.number,
  }

  state = {
    activeTab: 'plans',
    showPlanForm: false,
    editingPlanId: null,
    planType: 'normal',
    pendingDeleteId: null,
  }

  handleTabChange = activeTab => {
    this.setState({ activeTab })
  }

  handleAddPlan = () => {
    this.setState({
      showPlanForm: true,
      editingPlanId: null,
      planType: 'normal',
    })
  }

  handleAddFarmingPlan = () => {
    this.setState({
      showPlanForm: true,
      editingPlanId: null,
      planType: 'farming',
    })
  }

  handleEditPlan = (planId) => {
    const { plans } = this.props
    const plan = plans[planId]
    this.setState({
      showPlanForm: true,
      editingPlanId: planId,
      planType: plan ? (plan.type || 'normal') : 'normal',
    })
  }

  handleClosePlanForm = () => {
    this.setState({
      showPlanForm: false,
      editingPlanId: null,
      planType: 'normal',
    })
  }

  handleSavePlan = (plan) => {
    const { editingPlanId } = this.state

    if (editingPlanId) {
      const updates = {
        maps: plan.maps,
      }
      if (plan.targets) {
        updates.targets = plan.targets
        updates.shipMasterId = null
        updates.targetLevel = null
      } else {
        updates.targets = null
        updates.targetLevel = plan.targetLevel
        updates.shipMasterId = plan.shipMasterId
        if (plan.startLevel !== undefined) {
          updates.startLevel = plan.startLevel
        }
      }
      updatePlan(editingPlanId, updates)
    } else {
      addPlan(plan)
    }

    this.handleClosePlanForm()
  }

  handleRequestDelete = (planId) => {
    this.setState({ pendingDeleteId: planId })
  }

  handleCancelDelete = () => {
    this.setState({ pendingDeleteId: null })
  }

  handleConfirmDelete = () => {
    const { pendingDeleteId } = this.state
    this.setState({ pendingDeleteId: null })
    if (!pendingDeleteId) return
    try {
      deletePlan(pendingDeleteId)
    } catch (error) {
      console.error('[LevelingPlan] Error deleting plan:', error)
      if (typeof window.toast === 'function') {
        window.toast(__('Failed to delete plan. Please try again.'), { type: 'danger' })
      }
    }
  }

  handleCompletePlan = (planId) => {
    completePlan(planId)
  }

  handleSaveSettings = (settings) => {
    updateSettings(settings)
  }

  render() {
    const {
      activeTab,
      showPlanForm,
      editingPlanId,
      planType,
      pendingDeleteId,
    } = this.state
    const { plans, activePlansCount, farmingPlansCount } = this.props

    const editingPlan = editingPlanId ? plans[editingPlanId] : null

    return (
      <div id="leveling-plan">
        <PluginRoot>
          <link rel="stylesheet" href={join(__dirname, '..', 'assets', 'main.css')} />

          <TopBar>
            <Tabs
              id="leveling-plan-main-tabs"
              selectedTabId={activeTab}
              onChange={this.handleTabChange}
              renderActiveTabPanelOnly
            >
              <Tab
                id="plans"
                title={<TabLabel label={__('Plans')} count={activePlansCount} intent={Intent.PRIMARY} />}
              />
              <Tab
                id="farming"
                title={<TabLabel label={__('Farming')} count={farmingPlansCount} />}
              />
              <Tab id="remodel" title={__('Remodel Costs')} />
              <Tab id="settings" title={__('Settings')} />
            </Tabs>
            {activeTab === 'plans' && (
              <Button size="small" intent={Intent.PRIMARY} icon="plus" onClick={this.handleAddPlan} style={{ flexShrink: 0 }}>
                {__('Add Plan')}
              </Button>
            )}
            {activeTab === 'farming' && (
              <Button size="small" intent={Intent.PRIMARY} icon="plus" onClick={this.handleAddFarmingPlan} style={{ flexShrink: 0 }}>
                {__('Add Farming Plan')}
              </Button>
            )}
          </TopBar>

          <ContentScroll>
            {activeTab === 'plans' && (
              <PlanList
                onEdit={this.handleEditPlan}
                onDelete={this.handleRequestDelete}
                onComplete={this.handleCompletePlan}
              />
            )}
            {activeTab === 'farming' && (
              <FarmingPlanList
                onEdit={this.handleEditPlan}
                onDelete={this.handleRequestDelete}
              />
            )}
            {activeTab === 'remodel' && (
              <RemodelCosts />
            )}
            {activeTab === 'settings' && (
              <PlanSettings
                onSave={this.handleSaveSettings}
              />
            )}
          </ContentScroll>

          <PlanForm
            key={editingPlanId || 'new'}
            show={showPlanForm}
            onHide={this.handleClosePlanForm}
            onSave={this.handleSavePlan}
            editingPlan={editingPlan}
            planType={planType}
          />

          <Alert
            isOpen={pendingDeleteId !== null}
            icon="trash"
            intent={Intent.DANGER}
            cancelButtonText={__('Cancel')}
            confirmButtonText={__('Delete')}
            canEscapeKeyCancel
            canOutsideClickCancel
            onCancel={this.handleCancelDelete}
            onConfirm={this.handleConfirmDelete}
          >
            <p style={{ margin: 0 }}>{__('Are you sure you want to delete this plan?')}</p>
          </Alert>
        </PluginRoot>
      </div>
    )
  }
})
