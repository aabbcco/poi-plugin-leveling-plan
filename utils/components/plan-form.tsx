import React, { Component } from 'react'
import {
  Dialog,
  DialogBody,
  DialogFooter,
  Button,
  ButtonGroup,
  FormGroup,
  NumericInput,
  Tag,
  Callout,
  Intent,
} from '@blueprintjs/core'
import { connect } from 'react-redux'
import { createSelector } from 'reselect'
import ShipSelector, { MasterShipSelector } from './ship-selector'
import MapSelector from './map-selector'
import EquipShipSelector from './equip-ship-selector'
import {
  ourShipsSelector,
  $shipsSelector,
  $equipmentsSelector,
  kaisouMaterialsSelector,
  plansSelector,
  shipUniqueMapSelector,
} from '../../utils/selectors'
import { createPlan, updatePlan, validatePlan, findDuplicateActivePlan } from '../../utils/plan-helpers'
import {
  getRemodelLevelsForShip,
  getShipRemodelDetail,
  hasEquipmentInCost,
} from '../../utils/kaisou-cost'
import { formatEquipDemandList } from './plan-item'
import type { FormattedEquipDemand } from './plan-item'
import { FONT_SIZE } from './ui-styles'
import { MAX_LEVEL } from '../../utils/constants'
import type {
  DuplicatePlanContext,
  FarmingTarget,
  FarmingTargetDraft,
  KaisouMaterialsMap,
  MasterEquipmentMap,
  MasterShipMap,
  Plan,
  PlansMap,
  PlanType,
  ShipInstance,
  ShipMap,
  ShipUniqueMap,
} from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

type SelectionMode = 'shipName' | 'equipment'

export interface PlanFormPrefill {
  shipId?: number
  startLevel?: number | null
  targetLevel?: number | null
}

type PlanSaveResult =
  | void
  | {
    ok?: boolean
    duplicatePlanId?: string | null
    reason?: string
  }

interface PlanFormOwnProps {
  show: boolean
  onHide: () => void
  onSave: (plan: Plan, context: DuplicatePlanContext) => PlanSaveResult
  editingPlan?: Plan | null
  planType?: PlanType
  prefill?: PlanFormPrefill | null
  targetLevelOverride?: number | null
  onSwitchToEdit?: (planId: string, targetLevel: number | null) => void
}

interface PlanFormStateProps {
  ships: ShipMap
  $ships: MasterShipMap
  $equips: MasterEquipmentMap
  kaisouMaterials: KaisouMaterialsMap | null
  plans: PlansMap
  shipUniqueMap: ShipUniqueMap
}

type PlanFormProps = PlanFormOwnProps & PlanFormStateProps

interface PlanFormState {
  shipId: number | string
  startLevel: string
  targetLevel: string
  maps: string[]
  errors: string[]
  duplicatePlanId: string | null
  duplicateFromConfig: boolean
  selectionMode: SelectionMode
  selectedTargets: FarmingTargetDraft[]
}

class PlanForm extends Component<PlanFormProps, PlanFormState> {
  constructor(props: PlanFormProps) {
    super(props)
    this.state = this.buildInitialState(props)
  }

  buildInitialState = (props: PlanFormProps): PlanFormState => {
    const { editingPlan, prefill, targetLevelOverride } = props
    const isFarming = props.planType === 'farming' || (editingPlan && editingPlan.type === 'farming')

    let selectionMode: SelectionMode = 'shipName'
    let selectedTargets: FarmingTargetDraft[] = []
    if (editingPlan && editingPlan.type === 'farming' && editingPlan.targets) {
      selectionMode = 'equipment'
      selectedTargets = editingPlan.targets
    }

    const usePrefill = !editingPlan && !isFarming && prefill && prefill.shipId
    const hasEditTargetOverride = editingPlan
      && !isFarming
      && targetLevelOverride !== undefined
      && targetLevelOverride !== null

    let shipId: number | string = ''
    let startLevel = '1'
    let targetLevel = ''

    if (editingPlan) {
      if (editingPlan.type === 'farming') {
        shipId = editingPlan.targets ? '' : editingPlan.shipMasterId
        targetLevel = editingPlan.targets ? '' : String(editingPlan.targetLevel)
        startLevel = ''
      } else {
        shipId = editingPlan.shipId
        startLevel = editingPlan.startLevel !== undefined && editingPlan.startLevel !== null
          ? String(editingPlan.startLevel)
          : ''
        targetLevel = hasEditTargetOverride
          ? String(targetLevelOverride)
          : String(editingPlan.targetLevel)
      }
    } else if (usePrefill && prefill) {
      shipId = prefill.shipId ?? ''
      startLevel = prefill.startLevel !== undefined && prefill.startLevel !== null
        ? String(prefill.startLevel)
        : '1'
      targetLevel = prefill.targetLevel !== undefined && prefill.targetLevel !== null
        ? String(prefill.targetLevel)
        : ''
    }

    return {
      shipId,
      startLevel,
      targetLevel,
      maps: editingPlan ? editingPlan.maps : [],
      errors: [],
      duplicatePlanId: null,
      duplicateFromConfig: false,
      selectionMode,
      selectedTargets,
    }
  }

  shouldComponentUpdate(nextProps: PlanFormProps): boolean {
    if (!this.props.show && !nextProps.show) {
      return false
    }
    return true
  }

  componentDidUpdate(prevProps: PlanFormProps): void {
    if (!prevProps.show && this.props.show) {
      this.setState(this.buildInitialState(this.props))
    }
  }

  handleShipChange = (shipId: number | string): void => {
    this.setState({
      shipId,
      duplicatePlanId: null,
      duplicateFromConfig: false,
    })
    const { planType, editingPlan, ships } = this.props
    const isFarming = planType === 'farming' || (editingPlan && editingPlan.type === 'farming')
    if (!isFarming && shipId) {
      const found = ships[parseInt(String(shipId), 10)]
      this.setState({ startLevel: found ? String(found.api_lv) : '1' })
    }
  }

  handleMapsChange = (maps: string[]): void => {
    this.setState({ maps })
  }

  handleSwitchToExistingPlan = (duplicatePlanId: string): void => {
    const { onSwitchToEdit, ships } = this.props
    const { shipId, targetLevel } = this.state
    if (!onSwitchToEdit || !duplicatePlanId) return
    const selectedShip = shipId ? ships[parseInt(String(shipId), 10)] : null
    const trimmedTarget = targetLevel.trim()
    let validDraftTarget: number | null = null
    if (selectedShip && /^\d+$/.test(trimmedTarget)) {
      const parsed = Number(trimmedTarget)
      if (Number.isSafeInteger(parsed) && parsed > selectedShip.api_lv && parsed <= MAX_LEVEL) {
        validDraftTarget = parsed
      }
    }
    onSwitchToEdit(duplicatePlanId, validDraftTarget)
  }

  commitPlan = (plan: Plan, ship: ShipInstance | null = null): void => {
    const { editingPlan, plans, shipUniqueMap, $ships } = this.props
    const validation = validatePlan(plan, ship)
    const duplicatePlan = (!editingPlan && plan.type !== 'farming')
      ? findDuplicateActivePlan(plans, plan.shipId, { ship, shipUniqueMap, $ships })
      : null
    if (!validation.valid || duplicatePlan) {
      this.setState({
        errors: validation.errors,
        duplicatePlanId: duplicatePlan ? duplicatePlan.id : null,
        duplicateFromConfig: false,
      })
      return
    }
    this.setState({ errors: [], duplicatePlanId: null, duplicateFromConfig: false })
    const saveResult = this.props.onSave(plan, { ship, shipUniqueMap, $ships })
    if (saveResult && typeof saveResult === 'object' && saveResult.ok === false && saveResult.duplicatePlanId) {
      this.setState({
        errors: [],
        duplicatePlanId: saveResult.duplicatePlanId,
        duplicateFromConfig: true,
      })
    }
  }

  handleSubmit = (): void => {
    const { shipId, targetLevel, startLevel, maps, selectionMode, selectedTargets } = this.state
    const { editingPlan, ships, $ships, planType } = this.props
    const isFarming = planType === 'farming' || (editingPlan && editingPlan.type === 'farming')

    if (isFarming) {
      if (selectionMode === 'equipment') {
        const normalizedTargets: FarmingTarget[] = selectedTargets.map(t => ({
          shipMasterId: t.shipMasterId,
          targetLevel: t.targetLevel === '' ? Number.NaN : t.targetLevel,
        }))
        const plan = editingPlan
          ? updatePlan(editingPlan, {
            targets: normalizedTargets,
            shipMasterId: null,
            targetLevel: null,
            maps,
          })
          : createPlan(null, null, null, null, maps, 'farming', normalizedTargets)
        this.commitPlan(plan)
        return
      }

      const masterShipId = parseInt(String(shipId), 10)
      if (!$ships[masterShipId]) {
        this.setState({ errors: ['Ship master data not found'], duplicatePlanId: null, duplicateFromConfig: false })
        return
      }

      const parsedTarget = parseInt(targetLevel, 10)
      const plan = editingPlan
        ? updatePlan(editingPlan, {
          targets: null,
          shipMasterId: masterShipId,
          targetLevel: parsedTarget,
          maps,
        })
        : createPlan(null, masterShipId, null, parsedTarget, maps, 'farming')
      this.commitPlan(plan)
      return
    }

    const effectiveShipId = editingPlan && editingPlan.type !== 'farming'
      ? editingPlan.shipId
      : parseInt(String(shipId), 10)
    const ship = ships[effectiveShipId]
    if (!ship) {
      this.setState({ errors: ['Ship not found'], duplicatePlanId: null, duplicateFromConfig: false })
      return
    }

    if (!$ships[ship.api_ship_id]) {
      this.setState({ errors: ['Ship master data not found'], duplicatePlanId: null, duplicateFromConfig: false })
      return
    }

    const parsedStartLevel = startLevel === ''
      ? ship.api_lv
      : parseInt(startLevel, 10)
    const parsedTargetLevel = parseInt(targetLevel, 10)

    const plan = editingPlan
      ? updatePlan(editingPlan, {
        shipMasterId: ship.api_ship_id,
        targetLevel: parsedTargetLevel,
        startLevel: parsedStartLevel,
        maps,
      })
      : createPlan(ship.api_id, ship.api_ship_id, parsedStartLevel, parsedTargetLevel, maps, 'normal')
    this.commitPlan(plan, ship)
  }

  render(): React.ReactNode {
    const {
      show,
      onHide,
      editingPlan,
      ships,
      $ships,
      $equips = {},
      kaisouMaterials = null,
      plans = {},
      planType,
      onSwitchToEdit,
    } = this.props
    const {
      shipId,
      startLevel,
      targetLevel,
      maps,
      errors,
      duplicatePlanId,
      duplicateFromConfig,
      selectionMode,
      selectedTargets,
    } = this.state
    const isFarming = planType === 'farming' || (editingPlan && editingPlan.type === 'farming')
    const planInProps = duplicatePlanId ? plans[duplicatePlanId] : null
    const hasActiveDuplicate = Boolean(
      duplicatePlanId
      && onSwitchToEdit
      && (
        planInProps
          ? (planInProps.type !== 'farming' && !planInProps.completed)
          : duplicateFromConfig
      )
    )

    const selectedShip = !isFarming && shipId ? ships[parseInt(String(shipId), 10)] : null
    const currentLevel = selectedShip ? selectedShip.api_lv : 0

    const title = isFarming
      ? (editingPlan ? __('Edit Farming Plan') : __('Add Farming Plan'))
      : (editingPlan ? __('Edit Plan') : __('Add Plan'))

    const shipMasterIdForRemodel = isFarming
      ? parseInt(String(shipId), 10)
      : (selectedShip ? selectedShip.api_ship_id : null)
    const startLvNum = isFarming ? 0 : Math.max(currentLevel, parseInt(startLevel, 10) || 0)
    const remodelLevels = getRemodelLevelsForShip(shipMasterIdForRemodel, $ships)
      .filter(lv => lv > startLvNum)

    const parsedTargetLv = parseInt(targetLevel, 10)
    let equipPreviewList: FormattedEquipDemand[] = []
    if (!isFarming && selectedShip && parsedTargetLv > currentLevel) {
      const detail = getShipRemodelDetail(
        selectedShip.api_ship_id,
        currentLevel,
        parsedTargetLv,
        $ships,
        kaisouMaterials,
      )
      if (hasEquipmentInCost(detail.totalCost)) {
        equipPreviewList = formatEquipDemandList(detail.totalCost.equipment, $equips)
      }
    }

    return (
      <Dialog
        isOpen={show}
        onClose={onHide}
        title={title}
        className="lp-dialog"
        style={{ width: '94vw', maxWidth: 640 }}
      >
        <DialogBody>
          {hasActiveDuplicate && duplicatePlanId && (
            <Callout intent={Intent.DANGER} style={{ marginBottom: 12 }}>
              <div>{__('This ship already has an active plan')}</div>
              <div style={{ marginTop: 8 }}>
                <Button
                  intent={Intent.PRIMARY}
                  icon="edit"
                  onClick={() => this.handleSwitchToExistingPlan(duplicatePlanId)}
                >
                  {__('Edit existing plan')}
                </Button>
              </div>
            </Callout>
          )}
          {errors.length > 0 && (
            <Callout intent={Intent.DANGER} style={{ marginBottom: 12 }}>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {errors.map((error, index) => (
                  <li key={index}>{error}</li>
                ))}
              </ul>
            </Callout>
          )}

          <FormGroup
            label={isFarming ? __('Ship Type') : __('Ship')}
            helperText={editingPlan && !isFarming ? __('Cannot change ship in existing plan') : null}
          >
            {isFarming && (
              <div style={{ marginBottom: 8, maxWidth: '100%', overflowX: 'auto' }}>
                <ButtonGroup>
                  <Button
                    active={selectionMode === 'shipName'}
                    intent={selectionMode === 'shipName' ? Intent.PRIMARY : Intent.NONE}
                    onClick={() => this.setState({ selectionMode: 'shipName' })}
                  >
                    {__('By Ship Name')}
                  </Button>
                  <Button
                    active={selectionMode === 'equipment'}
                    intent={selectionMode === 'equipment' ? Intent.PRIMARY : Intent.NONE}
                    onClick={() => this.setState({ selectionMode: 'equipment' })}
                  >
                    {__('By Equipment')}
                  </Button>
                </ButtonGroup>
              </div>
            )}
            {isFarming && selectionMode === 'shipName' && (
              <MasterShipSelector
                value={shipId}
                onChange={this.handleShipChange}
              />
            )}
            {isFarming && selectionMode === 'equipment' && (
              <div style={{ height: 'clamp(340px, 50vh, 380px)', overflowY: 'auto' }}>
                <EquipShipSelector
                  selectedTargets={selectedTargets}
                  onChange={targets => this.setState({ selectedTargets: targets })}
                />
              </div>
            )}
            {!isFarming && (
              <ShipSelector
                value={shipId}
                onChange={this.handleShipChange}
                disabled={Boolean(editingPlan)}
              />
            )}
          </FormGroup>

          {!isFarming && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12 }}>
              <FormGroup label={__('Start Level')}>
                <NumericInput
                  fill
                  value={startLevel}
                  onValueChange={(_, valueAsString) => this.setState({ startLevel: valueAsString })}
                  min={1}
                  max={MAX_LEVEL}
                  placeholder={__('Enter Start level')}
                />
              </FormGroup>
              <FormGroup
                label={__('Target Level')}
                helperText={selectedShip ? `${__('Current level')}: ${currentLevel}` : null}
              >
                <NumericInput
                  fill
                  value={targetLevel}
                  onValueChange={(_, valueAsString) => this.setState({ targetLevel: valueAsString })}
                  min={currentLevel + 1}
                  max={MAX_LEVEL}
                  placeholder={__('Enter target level')}
                />
              </FormGroup>
            </div>
          )}

          {isFarming && selectionMode === 'shipName' && (
            <FormGroup label={__('Target Level')}>
              <NumericInput
                fill
                value={targetLevel}
                onValueChange={(_, valueAsString) => this.setState({ targetLevel: valueAsString })}
                min={1}
                max={MAX_LEVEL}
                placeholder={__('Enter target level')}
              />
            </FormGroup>
          )}

          {(!isFarming || selectionMode === 'shipName') && remodelLevels.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: -8, marginBottom: 12 }}>
              {remodelLevels.map(lv => {
                const isActive = parseInt(targetLevel, 10) === lv
                return (
                  <Tag
                    key={lv}
                    interactive
                    minimal={!isActive}
                    intent={isActive ? Intent.PRIMARY : Intent.NONE}
                    className="lp-tabular"
                    onClick={() => this.setState({ targetLevel: String(lv) })}
                  >
                    Lv.{lv}
                  </Tag>
                )
              })}
            </div>
          )}

          {equipPreviewList.length > 0 && (
            <Callout intent={Intent.WARNING} icon="warning-sign" style={{ marginBottom: 12 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                {__('Planned remodel will consume the following equipment')}
              </div>
              <div style={{ fontSize: FONT_SIZE.caption, marginBottom: 4 }}>
                {equipPreviewList.map(eq => eq.displayText).join(', ')}
              </div>
              <div style={{ fontSize: FONT_SIZE.caption, color: 'var(--lp-text-muted)' }}>
                {__('The plugin will NOT consume equipment automatically')}
              </div>
            </Callout>
          )}

          <FormGroup label={__('Maps')} style={{ marginBottom: 0 }}>
            <MapSelector<string>
              value={maps}
              onChange={this.handleMapsChange}
            />
          </FormGroup>
        </DialogBody>
        <DialogFooter
          actions={(
            <>
              <Button onClick={onHide}>{__('Cancel')}</Button>
              <Button intent={Intent.PRIMARY} onClick={this.handleSubmit}>
                {__('Save')}
              </Button>
            </>
          )}
        />
      </Dialog>
    )
  }
}

const mapStateToProps = createSelector(
  [ourShipsSelector, $shipsSelector, $equipmentsSelector, kaisouMaterialsSelector, plansSelector, shipUniqueMapSelector],
  (ships, $ships, $equips, kaisouMaterials, plans, shipUniqueMap): PlanFormStateProps => ({
    ships,
    $ships,
    $equips,
    kaisouMaterials,
    plans,
    shipUniqueMap,
  }),
)

export default connect(mapStateToProps)(PlanForm)
