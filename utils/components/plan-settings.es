import React, { Component } from 'react'
import {
  FormGroup,
  HTMLSelect,
  Switch,
  Button,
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
} from '../../utils/selectors'
import { DEFAULT_SETTINGS } from '../../utils/config-helper'
import { expLevel, expPercent, EXP_BY_POI_DB } from '../../utils/constants'
import { getMapExp } from '../../utils/exp-calculator'
import { formatMapName } from '../../utils/plan-helpers'
import { SectionCard, SyncGrid } from './ui-styles'

const { __ } = window.i18n['poi-plugin-leveling-plan']

const MapExperienceOverview = ({ personalStats }) => {
  const [search, setSearch] = React.useState('')
  const [personalOnly, setPersonalOnly] = React.useState(false)

  const mapIds = React.useMemo(
    () => Object.keys(EXP_BY_POI_DB).sort((a, b) => Number(a) - Number(b)),
    [],
  )

  const query = search.trim().toLowerCase()
  const allRows = React.useMemo(() => mapIds.map(mapId => {
    const personalStat = personalStats[mapId]
    const mapExpData = getMapExp(mapId, personalStats, 30)
    const presetExp = EXP_BY_POI_DB[mapId] || 0
    const isPersonal = mapExpData.source === 'personal'
    const hasPersonalData = mapExpData.count > 0 && personalStat && typeof personalStat.average === 'number'
    const personalExp = hasPersonalData ? Math.floor(personalStat.average) : null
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
        <strong style={{ fontSize: 13 }}>{__('Map Experience Overview')}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <Switch
            checked={personalOnly}
            onChange={e => setPersonalOnly(e.target.checked)}
            label={__('Personal only')}
            style={{ marginBottom: 0 }}
          />
          <InputGroup
            size="small"
            leftIcon="search"
            placeholder={__('Search map')}
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: 150 }}
          />
        </div>
      </div>

      <div style={{ maxHeight: 360, overflowY: 'auto' }}>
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
                <td style={{ textAlign: 'right', color: 'var(--lp-text-muted)' }}>{row.presetExp}</td>
                <td style={{ textAlign: 'right', color: row.isPersonal ? 'var(--lp-warning)' : 'var(--lp-text-subtle)', fontWeight: row.isPersonal ? 600 : 400 }}>
                  {row.hasPersonalData ? row.personalExp : __('No personal data')}
                </td>
                <td style={{ textAlign: 'right', color: row.samplesInsufficient ? 'var(--lp-danger)' : 'var(--lp-text-muted)' }}>
                  {row.count}
                  {row.samplesInsufficient && (
                    <span style={{ fontSize: 11 }}> ({__('Samples Insufficient')})</span>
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
      </div>
    </div>
  )
}

const formatTime = (ts) => {
  if (!ts) return __('No data yet')
  try {
    return new Date(ts).toLocaleString()
  } catch (e) {
    return ts
  }
}

const SyncCard = ({ title, meta: propsMeta, syncFnName, stats }) => {
  const [syncing, setSyncing] = React.useState(false)
  const [meta, setMeta] = React.useState(propsMeta)
  const [result, setResult] = React.useState(null)

  React.useEffect(() => {
    setMeta(propsMeta)
  }, [propsMeta])

  const handleSync = async () => {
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
      setResult({ success: false, error: e.message })
    } finally {
      setSyncing(false)
    }
  }

  let statusTag = null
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
        <strong style={{ fontSize: 13 }}>{title}</strong>
        {statusTag}
      </div>
      <div className="lp-tabular" style={{ fontSize: 12, color: 'var(--lp-text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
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
        <div style={{ fontSize: 12, color: 'var(--lp-danger)' }}>{result.error}</div>
      )}
      <div style={{ marginTop: 'auto', paddingTop: 2 }}>
        <Button size="small" icon="refresh" loading={syncing} onClick={handleSync}>
          {syncing ? __('Syncing...') : __('Sync Now')}
        </Button>
      </div>
    </SectionCard>
  )
}

class PlanSettings extends Component {
  constructor(props) {
    super(props)
    const { settings } = props
    this.state = {
      defaultRank: settings.defaultRank,
      defaultIsFlagship: settings.defaultIsFlagship,
      defaultIsMVP: settings.defaultIsMVP,
      showShipAvatar: settings.showShipAvatar,
      savedNotice: false,
    }
    this.savedTimer = null
  }

  componentWillUnmount() {
    if (this.savedTimer) {
      clearTimeout(this.savedTimer)
      this.savedTimer = null
    }
  }

  handleRankChange = (e) => {
    this.setState({ defaultRank: parseInt(e.target.value, 10) })
  }

  handleFlagshipChange = (e) => {
    this.setState({ defaultIsFlagship: e.target.checked })
  }

  handleMVPChange = (e) => {
    this.setState({ defaultIsMVP: e.target.checked })
  }

  handleAvatarToggle = (e) => {
    this.setState({ showShipAvatar: e.target.checked })
  }

  handleSave = () => {
    const { defaultRank, defaultIsFlagship, defaultIsMVP, showShipAvatar } = this.state
    this.props.onSave({
      defaultRank,
      defaultIsFlagship,
      defaultIsMVP,
      showShipAvatar,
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

  handleReset = () => {
    if (this.savedTimer) {
      clearTimeout(this.savedTimer)
      this.savedTimer = null
    }
    this.setState({ ...DEFAULT_SETTINGS, savedNotice: false })
  }

  render() {
    const { defaultRank, defaultIsFlagship, defaultIsMVP, showShipAvatar, savedNotice } = this.state
    const { personalStats, equipSyncMeta, kaisouSyncMeta } = this.props

    const totalMultiplier = (expPercent[defaultRank] || 1)
      * (defaultIsFlagship ? 1.5 : 1)
      * (defaultIsMVP ? 2.0 : 1)

    return (
      <div>
        <SectionCard elevation={0}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 12 }}>
            <div>
              <strong style={{ fontSize: 13 }}>{__('Default Battle Conditions')}</strong>
              <div style={{ fontSize: 12, color: 'var(--lp-text-subtle)', marginTop: 2 }}>
                {__('These settings affect sortie calculations for all plans')}
              </div>
            </div>
            <Tag minimal intent={Intent.PRIMARY} className="lp-tabular">
              {__('EXP Multiplier')} ×{totalMultiplier.toFixed(2)}
            </Tag>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, alignItems: 'end' }}>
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

          <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--lp-divider)' }}>
            <Switch
              checked={showShipAvatar}
              onChange={this.handleAvatarToggle}
              label={__('Show Ship Avatar Banner')}
              style={{ marginBottom: 0 }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--lp-divider)' }}>
            {savedNotice && (
              <Tag minimal intent={Intent.SUCCESS} icon="tick">{__('Saved')}</Tag>
            )}
            <Button size="small" onClick={this.handleReset}>
              {__('Reset to Default')}
            </Button>
            <Button size="small" intent={Intent.PRIMARY} onClick={this.handleSave}>
              {__('Save Settings')}
            </Button>
          </div>
        </SectionCard>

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
  [planSettingsSelector, personalStatsSelector, equipSyncMetaSelector, kaisouSyncMetaSelector],
  (settings, personalStats, equipSyncMeta, kaisouSyncMeta) => ({
    settings,
    personalStats,
    equipSyncMeta,
    kaisouSyncMeta,
  })
)

export default connect(mapStateToProps)(PlanSettings)
