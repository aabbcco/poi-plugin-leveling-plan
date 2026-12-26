import React, { Component } from 'react'
import PropTypes from 'prop-types'
import { connect } from 'react-redux'
import { Tabs, Tab, Button, Tag, Alert, Intent } from '@blueprintjs/core'
import { join } from 'path'
import PlanList from '../utils/components/plan-list'
import FarmingPlanList from '../utils/components/farming-plan-list'
import RemodelCosts from '../utils/components/remodel-costs'
import DockRemodelList from '../utils/components/dock-remodel-list'
import PlanForm from '../utils/components/plan-form'
import PlanSettings from '../utils/components/plan-settings'
import PlanTransferDialog from '../utils/components/plan-transfer-dialog'
import { PluginRoot, TopBar, ContentScroll } from '../utils/components/ui-styles'
import {
  plansSelector,
  activePlanDetailsSelector,
  farmingPlanDetailsSelector,
  dockReadyRemodelCountSelector,
} from '../utils/selectors'
import { addPlan, updatePlan, deletePlan, completePlan, updateSettings } from '../utils/config-helper'

const { __ } = window.i18n['poi-plugin-leveling-plan']

const findDetachedPluginWindow = (rootEl) => {
  if (typeof process === 'undefined' || process.platform !== 'darwin') return null
  const view = rootEl && rootEl.ownerDocument && rootEl.ownerDocument.defaultView
  if (!view || !view.isWindowMode) return null
  try {
    /* eslint-disable-next-line global-require */
    const remote = require('@electron/remote')
    const BrowserWindow = remote && remote.BrowserWindow
    if (!BrowserWindow || typeof BrowserWindow.getAllWindows !== 'function') return null
    return BrowserWindow.getAllWindows().find((win) => (
      win
      && (typeof win.isDestroyed !== 'function' || !win.isDestroyed())
      && win.webContents
      && typeof win.webContents.getURL === 'function'
      && win.webContents.getURL().endsWith('poi-plugin-leveling-plan')
    )) || null
  } catch (error) {
    return null
  }
}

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
  dockReadyCount: dockReadyRemodelCountSelector(state),
}))(class levelingPlanArea extends Component {
  static propTypes = {
    plans: PropTypes.object,
    activePlansCount: PropTypes.number,
    farmingPlansCount: PropTypes.number,
    dockReadyCount: PropTypes.number,
  }

  state = {
    activeTab: 'plans',
    showPlanForm: false,
    editingPlanId: null,
    editingPlanSnapshot: null,
    planType: 'normal',
    pendingDeleteId: null,
    prefillPlan: null,
    editTargetLevelOverride: null,
    transferDialogTab: null,
    isFullScreen: false,
  }

  rootEl = null

  _detachedWindow = null

  setRootRef = (el) => {
    this.rootEl = el
  }

  handleEnterFullScreen = () => {
    this.setState({ isFullScreen: true })
  }

  handleLeaveFullScreen = () => {
    this.setState({ isFullScreen: false })
  }

  componentDidMount() {
    const bw = findDetachedPluginWindow(this.rootEl)
    if (!bw) return
    this._detachedWindow = bw
    const initialFullScreen = Boolean(
      (typeof bw.isFullScreen === 'function' && bw.isFullScreen())
      || (typeof bw.isSimpleFullScreen === 'function' && bw.isSimpleFullScreen())
    )
    if (initialFullScreen !== this.state.isFullScreen) {
      this.setState({ isFullScreen: initialFullScreen })
    }
    if (typeof bw.on === 'function') {
      bw.on('enter-full-screen', this.handleEnterFullScreen)
      bw.on('leave-full-screen', this.handleLeaveFullScreen)
    }
  }

  componentWillUnmount() {
    const bw = this._detachedWindow
    this._detachedWindow = null
    if (!bw || (typeof bw.isDestroyed === 'function' && bw.isDestroyed())) return
    const detach = typeof bw.removeListener === 'function'
      ? bw.removeListener.bind(bw)
      : (typeof bw.off === 'function' ? bw.off.bind(bw) : null)
    if (detach) {
      detach('enter-full-screen', this.handleEnterFullScreen)
      detach('leave-full-screen', this.handleLeaveFullScreen)
    }
  }

  handleTabChange = activeTab => {
    this.setState({ activeTab })
  }

  handleAddPlan = () => {
    this.setState({
      showPlanForm: true,
      editingPlanId: null,
      editingPlanSnapshot: null,
      planType: 'normal',
      prefillPlan: null,
      editTargetLevelOverride: null,
    })
  }

  handleAddFarmingPlan = () => {
    this.setState({
      showPlanForm: true,
      editingPlanId: null,
      editingPlanSnapshot: null,
      planType: 'farming',
      prefillPlan: null,
      editTargetLevelOverride: null,
    })
  }

  handleQuickAddPlan = (prefill) => {
    this.setState({
      showPlanForm: true,
      editingPlanId: null,
      editingPlanSnapshot: null,
      planType: 'normal',
      prefillPlan: prefill || null,
      editTargetLevelOverride: null,
    })
  }

  handleQuickEditPlan = (planId, targetLevel) => {
    const { plans } = this.props
    const plan = plans && plans[planId]
    if (!plan || (plan.type !== 'farming' && plan.completed)) return
    this.setState({
      showPlanForm: true,
      editingPlanId: planId,
      editingPlanSnapshot: plan,
      planType: plan.type || 'normal',
      prefillPlan: null,
      editTargetLevelOverride: targetLevel !== undefined && targetLevel !== null ? targetLevel : null,
    })
  }

  handleEditPlan = (planId) => {
    const { plans } = this.props
    const plan = plans && plans[planId]
    if (!plan || (plan.type !== 'farming' && plan.completed)) return
    this.setState({
      showPlanForm: true,
      editingPlanId: planId,
      editingPlanSnapshot: plan,
      planType: plan.type || 'normal',
      prefillPlan: null,
      editTargetLevelOverride: null,
    })
  }

  handleClosePlanForm = () => {
    this.setState({
      showPlanForm: false,
      editingPlanId: null,
      editingPlanSnapshot: null,
      planType: 'normal',
      prefillPlan: null,
      editTargetLevelOverride: null,
    })
  }

  handleSavePlan = (plan, saveContext = null) => {
    const { editingPlanId } = this.state
    const { plans } = this.props

    if (editingPlanId) {
      const existingPlan = plans && plans[editingPlanId]
      if (!existingPlan || (existingPlan.type !== 'farming' && existingPlan.completed)) {
        if (typeof window.toast === 'function') {
          window.toast(__('This plan is no longer editable'), { type: 'warning' })
        }
        return { ok: false, reason: 'not-editable' }
      }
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
      this.handleClosePlanForm()
      return { ok: true }
    }

    const addResult = addPlan(plan, saveContext)
    if (!addResult.ok) {
      return addResult
    }

    this.handleClosePlanForm()
    return addResult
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

  handleOpenTransfer = (tab = 'export') => {
    this.setState({ transferDialogTab: tab === 'import' ? 'import' : 'export' })
  }

  handleCloseTransfer = () => {
    this.setState({ transferDialogTab: null })
  }

  render() {
    const {
      activeTab,
      showPlanForm,
      editingPlanId,
      editingPlanSnapshot,
      planType,
      pendingDeleteId,
      prefillPlan,
      editTargetLevelOverride,
      transferDialogTab,
      isFullScreen,
    } = this.state
    const { plans, activePlansCount, farmingPlansCount, dockReadyCount } = this.props

    const editingPlan = editingPlanId ? (plans[editingPlanId] || editingPlanSnapshot) : null
    const planFormKey = editingPlanId
      ? JSON.stringify(['edit', editingPlanId, editTargetLevelOverride])
      : (prefillPlan ? JSON.stringify(['prefill', prefillPlan.shipId, prefillPlan.targetLevel]) : 'new')

    return (
      <div id="leveling-plan" ref={this.setRootRef} className={isFullScreen ? 'lp-fullscreen' : undefined}>
        <PluginRoot>
          <link rel="stylesheet" href={join(__dirname, '..', 'assets', 'main.css')} />

          <TopBar className="lp-topbar">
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
              <Tab
                id="dock-remodel"
                title={<TabLabel label={__('Remodelable')} count={dockReadyCount} intent={Intent.SUCCESS} />}
              />
              <Tab id="settings" title={__('Settings')} />
            </Tabs>
            {activeTab === 'plans' && (
              <Button intent={Intent.PRIMARY} icon="plus" onClick={this.handleAddPlan} style={{ flexShrink: 0 }}>
                {__('Add Plan')}
              </Button>
            )}
            {activeTab === 'farming' && (
              <Button intent={Intent.PRIMARY} icon="plus" onClick={this.handleAddFarmingPlan} style={{ flexShrink: 0 }}>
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
            {activeTab === 'dock-remodel' && (
              <DockRemodelList
                onQuickAddPlan={this.handleQuickAddPlan}
                onQuickEditPlan={this.handleQuickEditPlan}
              />
            )}
            {activeTab === 'settings' && (
              <PlanSettings
                onSave={this.handleSaveSettings}
                onOpenTransfer={this.handleOpenTransfer}
              />
            )}
          </ContentScroll>

          <PlanForm
            key={planFormKey}
            show={showPlanForm}
            onHide={this.handleClosePlanForm}
            onSave={this.handleSavePlan}
            editingPlan={editingPlan}
            planType={planType}
            prefill={prefillPlan}
            targetLevelOverride={editTargetLevelOverride}
            onSwitchToEdit={this.handleQuickEditPlan}
          />

          <PlanTransferDialog
            isOpen={transferDialogTab !== null}
            initialTab={transferDialogTab || 'export'}
            onClose={this.handleCloseTransfer}
          />

          <Alert
            className="lp-dialog lp-alert"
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
