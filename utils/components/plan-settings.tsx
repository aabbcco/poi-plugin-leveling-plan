import React, { Component } from 'react'
import {
  Alert,
  Collapse,
  FormGroup,
  HTMLSelect,
  Switch,
  Button,
  ButtonGroup,
  HTMLTable,
  InputGroup,
  Tag,
  Intent,
  Icon,
} from '@blueprintjs/core'
import { connect } from 'react-redux'
import { createSelector } from 'reselect'
import {
  planSettingsSelector,
  personalStatsSelector,
  equipSyncMetaSelector,
  kaisouSyncMetaSelector,
  plansSelector,
  orphanPlansSelector,
} from '../../utils/selectors'
import { DEFAULT_SETTINGS, deletePlans } from '../../utils/config-helper'
import { expLevel, expPercent, EXP_BY_POI_DB } from '../../utils/constants'
import { getMapExp } from '../../utils/exp-calculator'
import { formatMapName } from '../../utils/plan-helpers'
import { SectionCard, SyncGrid, TableWrap, FONT_SIZE } from './ui-styles'
import type {
  EquipSyncMeta,
  KaisouMeta,
  OrphanPlansResult,
  PersonalStatsMap,
  PlanColumns,
  PlanSettings as PlanSettingsConfig,
  PlansMap,
  SyncIndexMeta,
  SyncResult,
} from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

interface MapOverviewRow {
  mapId: string
  mapName: string
  presetExp: number
  isPersonal: boolean
  hasPersonalData: boolean
  personalExp: number | null
  samplesInsufficient: boolean
  count: number
}

const readChecked = (e: React.FormEvent<HTMLInputElement>): boolean => (
  e.target && 'checked' in e.target && typeof e.target.checked === 'boolean'
    ? e.target.checked
    : e.currentTarget.checked
)

const MapExperienceOverview = ({ personalStats }: { personalStats: PersonalStatsMap }): React.ReactElement => {
  const [search, setSearch] = React.useState('')
  const [personalOnly, setPersonalOnly] = React.useState(false)

  const mapIds = React.useMemo(
    () => Object.keys(EXP_BY_POI_DB).sort((a, b) => Number(a) - Number(b)),
    [],
  )

  const query = search.trim().toLowerCase()
  const allRows = React.useMemo<MapOverviewRow[]>(() => mapIds.map(mapId => {
    const personalStat = personalStats[mapId]
    const mapExpData = getMapExp(mapId, personalStats, 30)
    const presetExp = EXP_BY_POI_DB[mapId] || 0
    const isPersonal = mapExpData.source === 'personal'
    const hasPersonalData = Boolean(
      mapExpData.count > 0 && personalStat && typeof personalStat.average === 'number',
    )
    const personalExp = hasPersonalData && personalStat ? Math.floor(personalStat.average) : null
    const samplesInsufficient = hasPersonalData && !isPersonal
    return {
      mapId,
      mapName: formatMapName(mapId),
      presetExp,
      isPersonal,
      hasPersonalData,
      personalExp,
      samplesInsufficient,
      count: mapExpData.count,
    }
  }), [mapIds, personalStats])

  const rows = React.useMemo(() => allRows.filter(row => {
    if (personalOnly && !row.isPersonal) return false
    if (query && !row.mapName.toLowerCase().includes(query) && !row.mapId.includes(query)) return false
    return true
  }), [allRows, personalOnly, query])

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
        <strong style={{ fontSize: FONT_SIZE.body }}>{__('Map Experience Overview')}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <Switch
            checked={personalOnly}
            onChange={(e: React.FormEvent<HTMLInputElement>) => setPersonalOnly(readChecked(e))}
            label={__('Personal only')}
            style={{ marginBottom: 0 }}
          />
          <InputGroup
            leftIcon="search"
            placeholder={__('Search map')}
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: 150, maxWidth: '100%' }}
          />
        </div>
      </div>

      <TableWrap style={{ maxHeight: 360 }} tabIndex={0} role="region" aria-label={__('Map Experience Overview')}>
        <HTMLTable compact striped interactive style={{ width: '100%' }} className="lp-tabular">
          <thead>
            <tr>
              <th>{__('Map')}</th>
              <th style={{ textAlign: 'right' }}>{__('Preset Value')}</th>
              <th style={{ textAlign: 'right' }}>{__('Personal Value')}</th>
              <th style={{ textAlign: 'right' }}>{__('Sample Count')}</th>
              <th style={{ textAlign: 'center' }}>{__('Currently Used')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 16, color: 'var(--lp-text-subtle)' }}>
                  {__('No results')}
                </td>
              </tr>
            ) : rows.map(row => (
              <tr key={row.mapId}>
                <td><strong>{row.mapName}</strong></td>
                <td style={{ textAlign: 'right', color: 'var(--lp-text-muted)' }}>
                  <span className="lp-nowrap">{row.presetExp}</span>
                </td>
                <td style={{ textAlign: 'right', color: row.isPersonal ? 'var(--lp-warning)' : 'var(--lp-text-subtle)', fontWeight: row.isPersonal ? 600 : 400 }}>
                  {row.hasPersonalData ? <span className="lp-nowrap">{row.personalExp}</span> : __('No personal data')}
                </td>
                <td style={{ textAlign: 'right', color: row.samplesInsufficient ? 'var(--lp-danger)' : 'var(--lp-text-muted)' }}>
                  <span className="lp-nowrap">{row.count}</span>
                  {row.samplesInsufficient && (
                    <span style={{ fontSize: FONT_SIZE.caption }}> ({__('Samples Insufficient')})</span>
                  )}
                </td>
                <td style={{ textAlign: 'center' }}>
                  {row.isPersonal ? (
                    <Tag minimal intent={Intent.WARNING} icon={<Icon icon="star" size={11} />}>
                      {__('Personal')}
                    </Tag>
                  ) : (
                    <Tag minimal>{__('Preset')}</Tag>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
      </TableWrap>
    </div>
  )
}

const formatTime = (ts?: string | null): string => {
  if (!ts) return __('No data yet')
  try {
    return new Date(ts).toLocaleString()
  } catch {
    return ts
  }
}

type SyncFnName = 'manualEquipSync' | 'manualKaisouSync'
type SyncStatKey = 'equip_count' | 'ship_entry_count' | 'kaisou_count'

interface SyncCardProps {
  title: string
  meta?: SyncIndexMeta | null
  syncFnName: SyncFnName
  stats: ReadonlyArray<{ label: string; key: SyncStatKey }>
}

const SyncCard = ({ title, meta: propsMeta, syncFnName, stats }: SyncCardProps): React.ReactElement => {
  const [syncing, setSyncing] = React.useState(false)
  const [meta, setMeta] = React.useState<SyncIndexMeta | null | undefined>(propsMeta)
  const [result, setResult] = React.useState<SyncResult | null>(null)

  React.useEffect(() => {
    setMeta(propsMeta)
  }, [propsMeta])

  const handleSync = async (): Promise<void> => {
    setSyncing(true)
    setResult(null)
    try {
      const mod = await import('../../services/sync-service')
      const res = await mod[syncFnName]()
      setResult(res)
      if (res.success && res.meta) {
        setMeta(res.meta)
      }
    } catch (e) {
      setResult({ success: false, error: e instanceof Error ? e.message : String(e) })
    } finally {
      setSyncing(false)
    }
  }

  let statusTag: React.ReactNode = null
  if (result && result.success && result.unchanged) {
    statusTag = <Tag minimal intent={Intent.SUCCESS}>{__('Already up to date')}</Tag>
  } else if (result && result.success) {
    statusTag = <Tag minimal intent={Intent.SUCCESS}>{__('Sync completed')}</Tag>
  } else if (result && !result.success) {
    statusTag = <Tag minimal intent={Intent.DANGER}>{__('Sync failed')}</Tag>
  }

  return (
    <SectionCard elevation={0} style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: FONT_SIZE.body }}>{title}</strong>
        {statusTag}
      </div>
      <div className="lp-tabular" style={{ fontSize: FONT_SIZE.meta, color: 'var(--lp-text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div>{__('Last sync')}: {formatTime(meta ? meta.updated_at : null)}</div>
        <div>
          {stats.map(({ label, key }, idx) => (
            <span key={key}>
              {idx > 0 ? ' · ' : ''}
              {label}: {meta && meta[key] != null ? meta[key] : '-'}
            </span>
          ))}
        </div>
      </div>
      {result && !result.success && result.error && (
        <div style={{ fontSize: FONT_SIZE.meta, color: 'var(--lp-danger)' }}>{result.error}</div>
      )}
      <div style={{ marginTop: 'auto', paddingTop: 2 }}>
        <Button icon="refresh" loading={syncing} onClick={handleSync}>
          {syncing ? __('Syncing...') : __('Sync Now')}
        </Button>
      </div>
    </SectionCard>
  )
}

const EMPTY_ORPHAN_INFO: OrphanPlansResult = { dockLoaded: false, orphanPlans: [] }

const translateOrphanReason = (key?: string | null): string => {
  switch (key) {
    case 'Ship not found in dock':
      return __('Ship not found in dock')
    case 'Ship does not match dock':
      return __('Ship does not match dock')
    case 'Ship master data not found':
      return __('Ship master data not found')
    default:
      return key || ''
  }
}

interface PlanSettingsOwnProps {
  onSave: (settings: PlanSettingsConfig) => void
  onOpenTransfer?: (tab: 'export' | 'import') => void
}

interface PlanSettingsStateProps {
  settings: PlanSettingsConfig
  personalStats: PersonalStatsMap
  equipSyncMeta: EquipSyncMeta | null
  kaisouSyncMeta: KaisouMeta | null
  plans: PlansMap
  orphanInfo: OrphanPlansResult
}

type PlanSettingsProps = PlanSettingsOwnProps & PlanSettingsStateProps

interface PlanSettingsState {
  defaultRank: number
  defaultIsFlagship: boolean
  defaultIsMVP: boolean
  showShipAvatar: boolean
  planColumns: PlanColumns
  savedNotice: boolean
  showOrphanDetails: boolean
  showCleanupAlert: boolean
  pendingCleanupIds: string[]
  cleanedNotice: number | null
}

class PlanSettings extends Component<PlanSettingsProps, PlanSettingsState> {
  savedTimer: ReturnType<typeof setTimeout> | null

  cleanedTimer: ReturnType<typeof setTimeout> | null

  constructor(props: PlanSettingsProps) {
    super(props)
    const { settings } = props
    this.state = {
      defaultRank: settings.defaultRank,
      defaultIsFlagship: settings.defaultIsFlagship,
      defaultIsMVP: settings.defaultIsMVP,
      showShipAvatar: settings.showShipAvatar,
      planColumns: settings.planColumns || DEFAULT_SETTINGS.planColumns,
      savedNotice: false,
      showOrphanDetails: false,
      showCleanupAlert: false,
      pendingCleanupIds: [],
      cleanedNotice: null,
    }
    this.savedTimer = null
    this.cleanedTimer = null
  }

  componentWillUnmount(): void {
    if (this.savedTimer) {
      clearTimeout(this.savedTimer)
      this.savedTimer = null
    }
    if (this.cleanedTimer) {
      clearTimeout(this.cleanedTimer)
      this.cleanedTimer = null
    }
  }

  handleRankChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
    this.setState({ defaultRank: parseInt(e.target.value, 10) })
  }

  handleFlagshipChange = (e: React.FormEvent<HTMLInputElement>): void => {
    this.setState({ defaultIsFlagship: readChecked(e) })
  }

  handleMVPChange = (e: React.FormEvent<HTMLInputElement>): void => {
    this.setState({ defaultIsMVP: readChecked(e) })
  }

  handleAvatarToggle = (e: React.FormEvent<HTMLInputElement>): void => {
    this.setState({ showShipAvatar: readChecked(e) })
  }

  handlePlanColumnsChange = (planColumns: PlanColumns): void => {
    this.setState({ planColumns })
  }

  handleSave = (): void => {
    const { defaultRank, defaultIsFlagship, defaultIsMVP, showShipAvatar, planColumns } = this.state
    this.props.onSave({
      defaultRank,
      defaultIsFlagship,
      defaultIsMVP,
      showShipAvatar,
      planColumns,
    })
    if (this.savedTimer) {
      clearTimeout(this.savedTimer)
    }
    this.setState({ savedNotice: true })
    this.savedTimer = setTimeout(() => {
      this.savedTimer = null
      this.setState({ savedNotice: false })
    }, 1500)
  }

  handleReset = (): void => {
    if (this.savedTimer) {
      clearTimeout(this.savedTimer)
      this.savedTimer = null
    }
    this.setState({ ...DEFAULT_SETTINGS, savedNotice: false })
  }

  handleToggleOrphanDetails = (): void => {
    this.setState(prev => ({ showOrphanDetails: !prev.showOrphanDetails }))
  }

  handleRequestCleanup = (): void => {
    const orphanInfo = this.props.orphanInfo || EMPTY_ORPHAN_INFO
    const ids = (orphanInfo.orphanPlans || []).map(p => p.id)
    if (!orphanInfo.dockLoaded || ids.length === 0) {
      return
    }
    this.setState({ showCleanupAlert: true, pendingCleanupIds: ids })
  }

  handleCancelCleanup = (): void => {
    this.setState({ showCleanupAlert: false, pendingCleanupIds: [] })
  }

  handleConfirmCleanup = (): void => {
    const orphanInfo = this.props.orphanInfo || EMPTY_ORPHAN_INFO
    const ids = this.state.pendingCleanupIds.length > 0
      ? this.state.pendingCleanupIds
      : (orphanInfo.orphanPlans || []).map(p => p.id)
    this.setState({ showCleanupAlert: false, pendingCleanupIds: [] })
    if (!orphanInfo.dockLoaded || ids.length === 0) return

    try {
      const removed = deletePlans(ids)
      this.setState({ showOrphanDetails: false, cleanedNotice: removed > 0 ? removed : null })
      if (this.cleanedTimer) {
        clearTimeout(this.cleanedTimer)
        this.cleanedTimer = null
      }
      if (removed > 0) {
        this.cleanedTimer = setTimeout(() => {
          this.cleanedTimer = null
          this.setState({ cleanedNotice: null })
        }, 2500)
        if (typeof window.toast === 'function') {
          window.toast(`${__('Missing-ship plans cleaned')}: ${removed}`, { type: 'success' })
        }
      }
    } catch (error) {
      console.error('[LevelingPlan] Error cleaning up orphan plans:', error)
      if (typeof window.toast === 'function') {
        window.toast(__('Failed to clean up plans. Please try again.'), { type: 'danger' })
      }
    }
  }

  getPlanSummaryCounts = (): { active: number; completed: number; farming: number; total: number } => {
    const plans = this.props.plans || {}
    let active = 0
    let completed = 0
    let farming = 0
    Object.values(plans).forEach(plan => {
      if (!plan) return
      if (plan.type === 'farming') {
        farming += 1
      } else if (plan.completed) {
        completed += 1
      } else {
        active += 1
      }
    })
    return { active, completed, farming, total: active + completed + farming }
  }

  render(): React.ReactNode {
    const {
      defaultRank,
      defaultIsFlagship,
      defaultIsMVP,
      showShipAvatar,
      planColumns,
      savedNotice,
      showOrphanDetails,
      showCleanupAlert,
      cleanedNotice,
    } = this.state
    const { personalStats, equipSyncMeta, kaisouSyncMeta } = this.props
    const orphanInfo = this.props.orphanInfo || EMPTY_ORPHAN_INFO
    const orphanPlans = orphanInfo.orphanPlans || []
    const planCounts = this.getPlanSummaryCounts()
    const canCleanup = orphanInfo.dockLoaded && orphanPlans.length > 0

    const totalMultiplier = (expPercent[defaultRank] || 1)
      * (defaultIsFlagship ? 1.5 : 1)
      * (defaultIsMVP ? 2.0 : 1)

    return (
      <div>
        <SectionCard elevation={0}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 12 }}>
            <div>
              <strong style={{ fontSize: FONT_SIZE.body }}>{__('Default Battle Conditions')}</strong>
              <div style={{ fontSize: FONT_SIZE.caption, color: 'var(--lp-text-subtle)', marginTop: 2 }}>
                {__('These settings affect sortie calculations for all plans')}
              </div>
            </div>
            <Tag minimal intent={Intent.PRIMARY} className="lp-tabular">
              {__('EXP Multiplier')} ×{totalMultiplier.toFixed(2)}
            </Tag>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: 12, alignItems: 'end' }}>
            <FormGroup label={__('Battle Result')} style={{ marginBottom: 0 }}>
              <HTMLSelect
                fill
                value={defaultRank}
                onChange={this.handleRankChange}
                options={expLevel.map((level, index) => ({
                  value: index,
                  label: `${level} (×${(expPercent[index] || 1).toFixed(1)})`,
                }))}
              />
            </FormGroup>
            <Switch
              checked={defaultIsFlagship}
              onChange={this.handleFlagshipChange}
              label={`${__('Flagship Position')} (×1.5)`}
              style={{ marginBottom: 6 }}
            />
            <Switch
              checked={defaultIsMVP}
              onChange={this.handleMVPChange}
              label={`${__('MVP')} (×2.0)`}
              style={{ marginBottom: 6 }}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--lp-divider)' }}>
            <Switch
              checked={showShipAvatar}
              onChange={this.handleAvatarToggle}
              label={__('Show Ship Avatar Banner')}
              style={{ marginBottom: 0 }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, maxWidth: '100%' }}>
              <span style={{ fontSize: FONT_SIZE.meta, color: 'var(--lp-text-muted)' }}>{__('Plan Layout')}</span>
              <div style={{ maxWidth: '100%', overflowX: 'auto' }}>
                <ButtonGroup>
                  <Button
                    active={planColumns === 'single'}
                    intent={planColumns === 'single' ? Intent.PRIMARY : Intent.NONE}
                    onClick={() => this.handlePlanColumnsChange('single')}
                  >
                    {__('Single Column')}
                  </Button>
                  <Button
                    active={planColumns === 'double'}
                    intent={planColumns === 'double' ? Intent.PRIMARY : Intent.NONE}
                    onClick={() => this.handlePlanColumnsChange('double')}
                  >
                    {__('Two Columns')}
                  </Button>
                </ButtonGroup>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--lp-divider)' }}>
            {savedNotice && (
              <Tag minimal intent={Intent.SUCCESS} icon="tick">{__('Saved')}</Tag>
            )}
            <Button onClick={this.handleReset}>
              {__('Reset to Default')}
            </Button>
            <Button intent={Intent.PRIMARY} onClick={this.handleSave}>
              {__('Save Settings')}
            </Button>
          </div>
        </SectionCard>

        <SectionCard elevation={0}>
          <div style={{ marginBottom: 10 }}>
            <strong style={{ fontSize: FONT_SIZE.body }}>{__('Plan Data Management')}</strong>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: FONT_SIZE.meta, fontWeight: 600 }}>{__('Import & Export Plans (JSON)')}</div>
              <div style={{ fontSize: FONT_SIZE.caption, color: 'var(--lp-text-subtle)' }}>
                {__('Export or import leveling and farming plans as JSON')}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                <Tag minimal className="lp-tabular">{__('Active')}: {planCounts.active}</Tag>
                <Tag minimal className="lp-tabular">{__('Completed')}: {planCounts.completed}</Tag>
                <Tag minimal className="lp-tabular">{__('Farming')}: {planCounts.farming}</Tag>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <Button
                icon="export"
                onClick={() => this.props.onOpenTransfer && this.props.onOpenTransfer('export')}
              >
                {__('Export JSON')}
              </Button>
              <Button
                icon="import"
                onClick={() => this.props.onOpenTransfer && this.props.onOpenTransfer('import')}
              >
                {__('Import JSON')}
              </Button>
            </div>
          </div>

          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--lp-divider)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: FONT_SIZE.meta, fontWeight: 600 }}>{__('Clean Up Missing-Ship Plans')}</span>
                  {!orphanInfo.dockLoaded && (
                    <Tag minimal>{__('Waiting for dock data')}</Tag>
                  )}
                  {orphanInfo.dockLoaded && orphanPlans.length === 0 && (
                    <Tag minimal intent={Intent.SUCCESS} icon="tick">{__('All valid')}</Tag>
                  )}
                  {orphanInfo.dockLoaded && orphanPlans.length > 0 && (
                    <Tag minimal intent={Intent.WARNING} className="lp-tabular">
                      {__('Missing-ship plans')}: {orphanPlans.length}
                    </Tag>
                  )}
                  {cleanedNotice !== null && (
                    <Tag minimal intent={Intent.SUCCESS} icon="tick" className="lp-tabular">
                      {__('Missing-ship plans cleaned')}: {cleanedNotice}
                    </Tag>
                  )}
                </div>
                <div style={{ fontSize: FONT_SIZE.caption, color: 'var(--lp-text-subtle)' }}>
                  {__('Remove plans whose target ship is no longer in your dock')}
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                {canCleanup && (
                  <Button
                    icon={showOrphanDetails ? 'chevron-up' : 'chevron-down'}
                    onClick={this.handleToggleOrphanDetails}
                  >
                    {showOrphanDetails ? __('Hide Details') : __('View Details')}
                  </Button>
                )}
                <Button
                  intent={Intent.DANGER}
                  icon="trash"
                  disabled={!canCleanup}
                  onClick={this.handleRequestCleanup}
                >
                  {__('Clean Up')}
                </Button>
              </div>
            </div>

            <Collapse isOpen={showOrphanDetails && canCleanup}>
              <TableWrap
                style={{ marginTop: 10, maxHeight: 220, border: '1px solid var(--lp-border)', borderRadius: 3 }}
                tabIndex={0}
                role="region"
                aria-label={__('Clean Up Missing-Ship Plans')}
              >
                <HTMLTable compact striped style={{ width: '100%' }} className="lp-tabular">
                  <thead>
                    <tr>
                      <th>{__('Ship')}</th>
                      <th>{__('Target Level')}</th>
                      <th>{__('Maps')}</th>
                      <th>{__('Reason')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orphanPlans.map(item => (
                      <tr key={item.id}>
                        <td>
                          <span style={{ fontWeight: 500 }}>
                            {item.shipName || (item.shipMasterId ? `#${item.shipMasterId}` : item.id)}
                          </span>
                          {item.shipId !== null && (
                            <span style={{ fontSize: FONT_SIZE.caption, color: 'var(--lp-text-subtle)', marginLeft: 6 }}>
                              ID: {item.shipId}
                            </span>
                          )}
                          {item.completed && (
                            <Tag minimal style={{ marginLeft: 6 }}>{__('Completed')}</Tag>
                          )}
                          {item.type === 'farming' && (
                            <Tag minimal style={{ marginLeft: 6 }}>{__('Farming')}</Tag>
                          )}
                        </td>
                        <td>{item.targetLevel !== null ? <span className="lp-nowrap">Lv.{item.targetLevel}</span> : '-'}</td>
                        <td style={{ color: 'var(--lp-text-muted)' }}>
                          {(item.maps || []).map(formatMapName).join(', ') || '-'}
                        </td>
                        <td style={{ color: 'var(--lp-warning)' }}>
                          {translateOrphanReason(item.reasonKey)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </HTMLTable>
              </TableWrap>
            </Collapse>
          </div>
        </SectionCard>

        <Alert
          className="lp-dialog lp-alert"
          isOpen={showCleanupAlert}
          icon="trash"
          intent={Intent.DANGER}
          cancelButtonText={__('Cancel')}
          confirmButtonText={__('Clean Up')}
          canEscapeKeyCancel
          canOutsideClickCancel
          onCancel={this.handleCancelCleanup}
          onConfirm={this.handleConfirmCleanup}
        >
          <p style={{ margin: 0 }}>
            {__('Are you sure you want to remove all plans whose target ship cannot be found?')}
          </p>
        </Alert>

        <SyncGrid>
          <SyncCard
            title={__('Equipment-Ship Data Sync')}
            meta={equipSyncMeta}
            syncFnName="manualEquipSync"
            stats={[
              { label: __('Equipment entries'), key: 'equip_count' },
              { label: __('Ship entries'), key: 'ship_entry_count' },
            ]}
          />
          <SyncCard
            title={__('Kaisou Materials Sync')}
            meta={kaisouSyncMeta}
            syncFnName="manualKaisouSync"
            stats={[
              { label: __('Ship remodel entries'), key: 'kaisou_count' },
            ]}
          />
        </SyncGrid>

        <SectionCard elevation={0}>
          <MapExperienceOverview personalStats={personalStats} />
        </SectionCard>
      </div>
    )
  }
}

const mapStateToProps = createSelector(
  [
    planSettingsSelector,
    personalStatsSelector,
    equipSyncMetaSelector,
    kaisouSyncMetaSelector,
    plansSelector,
    orphanPlansSelector,
  ],
  (settings, personalStats, equipSyncMeta, kaisouSyncMeta, plans, orphanInfo): PlanSettingsStateProps => ({
    settings,
    personalStats,
    equipSyncMeta,
    kaisouSyncMeta,
    plans,
    orphanInfo,
  }),
)

export default connect(mapStateToProps)(PlanSettings)
